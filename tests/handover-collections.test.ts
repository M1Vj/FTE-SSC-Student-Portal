import { act, createElement, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newPayable } from "@/domain/payments-fixture";
import { ClassCash } from "@/components/admin/payments/class-cash";
import { Closeout } from "@/components/admin/payments/closeout";
import { SectionReport } from "@/components/admin/payments/section-report";
import { ReceiptEmailCard } from "@/components/admin/payments/receipt-email";
import { paymentAction, paymentRead } from "@/components/admin/payments/api";
import { collectionAction } from "@/components/admin/payments/collection-data";

afterEach(() => vi.unstubAllGlobals());

vi.mock("@/server/admin/actions/payment-settings-roster", () => ({
  importSettingsRoster: vi.fn(),
  loadSettingsRoster: vi.fn(),
  loadSettingsRosterSummary: vi.fn(),
}));

const correction = { correctsId: "turnover", amountCents: 0, notes: "", reason: "Duplicate entry" };
const records = {
  version: 3,
  audit: [{ action: "correct_remittance", correctsId: "turnover" }],
  remittanceCorrections: [correction],
};
const changed = { payable: { id: "fee" }, records };
const correct = () => collectionAction("fee", 2, "correct_remittance", { correction });

it.each([
  () => new Response("truncated"),
  () => Response.json({}),
  () => Response.json({ ...changed, payable: { id: "other" } }),
  () => Response.json({ ...changed, records: { ...records, version: 2 } }),
  () => Response.json({ ...changed, records: { ...records, audit: [{ action: "close" }] } }),
  () => Response.json({ ...changed, records: { ...records, remittanceCorrections: [] } }),
  () => Response.json({ error: "Try again." }, { status: 503 }),
  () => Response.json({ error: "Timed out." }, { status: 408 }),
  () => Promise.reject(new TypeError("Failed to fetch")),
])(
  "Given an ambiguous correction response %#, then require review without replay",
  async (reply) => {
    const fetch = vi.fn(async () => reply());
    vi.stubGlobal("fetch", fetch);
    await expect(correct()).rejects.toThrow(/could not be confirmed/i);
    expect(fetch).toHaveBeenCalledOnce();
  },
);

it("Given a recorded reversal, then accept zero and preserve explicit validation errors", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(Response.json(changed))
      .mockResolvedValueOnce(Response.json({ error: "Give a reason." }, { status: 400 })),
  );
  await expect(correct()).resolves.toEqual(changed);
  await expect(correct()).rejects.toThrow("Give a reason.");
});

it("Given a roster removal or close, then a version bump alone cannot confirm the outcome", async () => {
  for (const action of ["roster", "close"] as const) {
    const result = { ...changed, records: { version: 3, audit: [{ action }], roster: [{}] } };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json(result)));
    await expect(collectionAction("fee", 2, action, { roster: [] })).rejects.toThrow(/confirmed/i);
  }
});

const cash = {
  action: "cash",
  payableId: "fee",
  details: { transactionReference: "OR-01", paidCents: 2000 },
} as const;
const submission = {
  id: "payment",
  payableId: "fee",
  reference: "PAY-0000-0001",
  paymentStatus: "verified",
  transactionReference: "OR01",
  paidCents: 2000,
  version: 2,
  identity: {},
  method: { kind: "cash" },
  lines: [],
  audit: [],
};
it("Given class cash, then require the matching receipt, amount and PAY code before counting it", async () => {
  for (const patch of [
    { reference: "" },
    { transactionReference: "OTHER" },
    { paidCents: 1 },
    { paymentStatus: "pending" },
  ]) {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(Response.json({ submission: { ...submission, ...patch } })),
    );
    await expect(paymentAction(cash)).rejects.toThrow(/confirmed/i);
  }
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ submission })));
  await expect(paymentAction(cash)).resolves.toEqual({ submission });
});

it("Given a decision or reload, then refuse stale, wrong-record or wrong-state confirmations", async () => {
  for (const patch of [{ id: "other" }, { version: 1 }, { paymentStatus: "pending" }]) {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(Response.json({ submission: { ...submission, ...patch } })),
    );
    await expect(
      paymentAction({
        action: "update",
        id: "payment",
        change: { version: 1, action: "verified" },
      }),
    ).rejects.toThrow(/confirmed/i);
  }
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ submission })));
  await expect(paymentRead(new URLSearchParams({ id: "other" }))).rejects.toThrow(/reload/i);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ submission })));
  await expect(
    paymentAction({ action: "update", id: "payment", change: { version: 1, action: "verified" } }),
  ).resolves.toEqual({ submission });
});

const uiOptions = vi.hoisted(() => ({ realScrollTable: false }));

vi.mock("@/components/admin/ui", async (original) => {
  const ui = await original<typeof import("@/components/admin/ui")>();
  type Content = { children: ReactNode; footer?: ReactNode; open?: boolean };
  const box = ({ children, footer, open }: Content) =>
    open === false ? null : createElement("section", null, children, footer);
  return {
    ...ui,
    useAnnounce: () => vi.fn(),
    FormActions: box,
    Card: ({ actions, children }: Content & { actions?: ReactNode }) =>
      createElement("section", null, actions, children),
    PageToolbar: () => null,
    ConfirmDialog: ({ open, onConfirm, children }: Content & { onConfirm: () => Promise<void> }) =>
      open
        ? createElement(
            "section",
            null,
            children,
            createElement("button", { onClick: () => void onConfirm() }, "Confirm removal"),
          )
        : null,
    Surface: ({ header, children }: { header: { end: ReactNode }; children: ReactNode }) =>
      createElement("section", null, header.end, children),
    ScrollTable: (props: { rows: unknown[]; onRowOpen?: (row: unknown) => void }) =>
      uiOptions.realScrollTable
        ? createElement(
            ui.ScrollTable as unknown as (props: Record<string, unknown>) => ReactNode,
            props,
          )
        : props.rows.length
          ? createElement("button", { onClick: () => props.onRowOpen?.(props.rows[0]) }, "Open row")
          : null,
    Dialog: ({ destructive, ...props }: Content & { destructive?: ReactNode }) =>
      props.open === false
        ? null
        : createElement("section", null, props.children, props.footer, destructive),
    ReasonDialog: ({
      open,
      summary,
      onConfirm,
      confirmLabel,
    }: {
      open: boolean;
      summary: ReactNode;
      onConfirm: (reason: string) => Promise<unknown>;
      confirmLabel: string;
    }) =>
      open
        ? createElement(
            "section",
            null,
            summary,
            createElement(
              "button",
              { onClick: () => void onConfirm("Synthetic reason") },
              confirmLabel,
            ),
          )
        : null,
  };
});

const jsdom = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdom)("officer recovery in a synthetic DOM", () => {
  function createMockLocks() {
    const queues = new Map<string, Promise<void>>();
    const calls: string[] = [];
    const pending: Promise<unknown>[] = [];
    const locks = {
      request: <T>(name: string, callback: () => T | Promise<T>): Promise<T> => {
        calls.push(name);
        const previous = queues.get(name) ?? Promise.resolve();
        let release!: () => void;
        const next = new Promise<void>((resolve) => {
          release = resolve;
        });
        queues.set(name, next);
        const result = previous.then(async () => {
          try {
            return await callback();
          } finally {
            release();
          }
        });
        pending.push(result);
        return result;
      },
    };
    return { locks, calls, pending };
  }

  let root: Root;
  let createRoot: typeof import("react-dom/client").createRoot;
  let host: HTMLElement;
  let dom: Window;
  let previousNavigator: typeof globalThis.navigator;
  let mockLocks: ReturnType<typeof createMockLocks>;
  const snapshot = {
    remittanceScope: "a".repeat(64),
    ...records,
    payable: changed.payable,
    roster: [],
    remittances: [],
    remittanceCorrections: [],
    report: { students: [], groups: [] },
    pendingCount: 0,
    verifiedCents: 1000,
    remittedCents: 0,
    varianceCents: 1000,
  };
  const button = (text: string) =>
    Array.from(host.querySelectorAll("button")).find((el) => el.textContent?.trim() === text)!;
  const click = (label: string) => act(async () => button(label).click());
  async function fill(selector: string, value: string) {
    const input = host.querySelector<HTMLInputElement>(selector)!;
    await act(async () => {
      input.focus();
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(
        input,
        value,
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => input.blur());
  }
  beforeEach(async () => {
    previousNavigator = globalThis.navigator;
    mockLocks = createMockLocks();
    const { JSDOM } = await import(/* @vite-ignore */ jsdom!);
    const win = new JSDOM("<!doctype html><body></body>", { url: "https://example.invalid/" })
      .window;
    dom = win;
    vi.stubGlobal("window", win);
    vi.stubGlobal("navigator", {
      userAgent: win.navigator.userAgent,
      locks: mockLocks.locks,
    });
    for (const key of [
      "document",
      "Event",
      "HTMLElement",
      "HTMLInputElement",
      "HTMLTextAreaElement",
    ])
      vi.stubGlobal(key, win[key]);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("requestAnimationFrame", (fn: () => void) => fn());
    ({ createRoot } = await import("react-dom/client"));
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
  });
  afterEach(async () => {
    uiOptions.realScrollTable = false;
    await act(async () => root.unmount());
    vi.stubGlobal("navigator", previousNavigator);
    vi.useRealTimers();
    dom.close();
  });
  const mountCloseout = () =>
    act(async () =>
      root.render(
        createElement(Closeout, {
          payableId: "fee",
          title: "Fees",
          closedOut: false,
          onClosed: vi.fn(),
        }),
      ),
    );

  it("Given a lost roster removal response, then display uncertainty instead of claiming no change", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ ...snapshot, roster: [{ studentId: "01" }] }))
      .mockRejectedValueOnce(new Error("lost"));
    vi.stubGlobal("fetch", fetch);
    await act(async () => root.render(createElement(SectionReport, { payableId: "fee" })));
    await click("Remove roster");
    await click("Confirm removal");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("could not be confirmed");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("Given overlapping report reads, then an older response cannot replace newer figures", async () => {
    let finish!: (value: Response) => void;
    const fetch = vi
      .fn()
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
      )
      .mockResolvedValueOnce(Response.json({ ...snapshot, roster: [{ studentId: "01" }] }));
    vi.stubGlobal("fetch", fetch);
    const render = (refresh: number) =>
      act(async () => root.render(createElement(SectionReport, { payableId: "fee", refresh })));
    await render(0);
    await render(1);
    await act(async () => finish(Response.json(snapshot)));
    expect(button("Replace roster")).toBeDefined();
    expect(button("Import roster")).toBeUndefined();
  });

  it("Given a changed verified total with the same collection version, then close-out stops for review", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json(snapshot))
      .mockResolvedValueOnce(
        Response.json({ ...snapshot, verifiedCents: 2100, varianceCents: 2100 }),
      );
    vi.stubGlobal("fetch", fetch);
    await mountCloseout();
    await click("Close out collection…");
    await click("Close out collection");
    expect(fetch.mock.calls.map(([, init]) => init.method ?? "GET")).toEqual(["GET", "GET"]);
    expect(host.textContent).toContain("21.00");
  });

  it("Given valid then invalid pesos, then Save cannot send the last valid amount", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(snapshot));
    vi.stubGlobal("fetch", fetch);
    await mountCloseout();
    await click("Add remittance");
    await fill('[data-remit-field="from"] input', "A");
    await fill('[data-remit-field="to"] input', "B");
    await fill('[data-remit-field="at"] input', "2025-01-01T01:00");
    await fill('[data-remit-field="amountCents"] input', "12");
    await fill('[data-remit-field="amountCents"] input', "12.345");
    await click("Save record");
    expect(fetch).toHaveBeenCalledOnce();
    expect(host.textContent).toContain("Fix the highlighted fields");
  });

  it("Given an invalid correction after a valid edit, then no correction is sent and zero remains a valid reversal", async () => {
    const row = {
      id: "turnover",
      amountCents: 1000,
      from: "A",
      to: "B",
      at: "2025-01-01T01:00Z",
      recordedAt: "2025-01-01T01:00Z",
      actor: "test",
      notes: "",
    };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ ...snapshot, remittances: [row] }))
      .mockResolvedValueOnce(Response.json({ error: "Synthetic rejection" }, { status: 400 }));
    vi.stubGlobal("fetch", fetch);
    await mountCloseout();
    await click("Open row");
    await click("Correct record…");
    await fill('input[type="number"]', "5");
    await fill('input[type="number"]', "-1");
    await click("Save correction");
    expect(fetch).toHaveBeenCalledOnce();
    await fill('input[type="number"]', "0");
    await click("Save correction");
    expect(JSON.parse(fetch.mock.calls[1][1].body).correction.amountCents).toBe(0);
  });

  async function fillHandover() {
    await click("Add remittance");
    await fill('[data-remit-field="from"] input', "Synthetic giver");
    await fill('[data-remit-field="to"] input', "Synthetic recipient");
    await fill('[data-remit-field="at"] input', "2025-01-01T01:00");
    await fill('[data-remit-field="amountCents"] input', "12");
    await fill('[data-remit-field="notes"] textarea', "Synthetic private note");
  }
  async function leave() {
    await act(async () => root.render(null));
  }

  it.each(["committed", "pending", "unrelated", "no commit"])(
    "durable remittance recovery after remount (%s)",
    async (result) => {
      let finish!: (value: Response) => void;
      let body!: { remittanceKey: string; version: number; remittance: Record<string, unknown> };
      let stored = "";
      let current: unknown = snapshot;
      const fetch = vi.fn(async (_url: string, init: RequestInit) => {
        if (init.method !== "POST") return Response.json(current);
        body = JSON.parse(String(init.body));
        stored = JSON.stringify(dom.localStorage);
        if (result === "pending")
          return new Promise<Response>((resolve) => {
            finish = resolve;
          });
        throw new TypeError("lost");
      });
      vi.stubGlobal("fetch", fetch);
      await mountCloseout();
      await fillHandover();
      await click("Save record");
      await leave();
      const advanced = {
        ...snapshot,
        version: 4,
        audit: [{ action: "remittance" }],
        remittances: [
          { ...body.remittance, id: result === "unrelated" ? "distinct" : body.remittanceKey },
        ],
        remittedCents: 1200,
        varianceCents: -200,
      };
      if (result === "committed" || result === "unrelated") current = advanced;
      await mountCloseout();
      expect(button("Add remittance")?.disabled ?? true).toBe(true);
      expect(button("Check original remittance")).toBeDefined();
      expect(stored).toContain(body.remittanceKey);
      expect(stored).not.toMatch(/Synthetic|2025-|@|credentials/i);
      expect(dom.localStorage.key(0)).toMatch(/^fte:remit:v1:[a-f0-9]{64}$/);
      expect(Object.keys(dom.localStorage)).toHaveLength(1);
      expect(JSON.parse(dom.localStorage.getItem(dom.localStorage.key(0)!)!)).toEqual({
        key: body.remittanceKey,
        version: 3,
      });
      if (result === "pending") {
        current = advanced;
        await act(async () =>
          finish(Response.json({ payable: changed.payable, records: advanced })),
        );
        expect(dom.localStorage.length).toBe(1);
      }
      await click("Check original remittance");
      expect(fetch.mock.calls.map(([, init]) => init.method ?? "GET")).toEqual([
        "GET",
        "POST",
        "GET",
        "GET",
      ]);
      if (result === "committed" || result === "pending") {
        expect(host.textContent).toMatch(/matching remittance/i);
        expect(dom.localStorage.length).toBe(0);
        expect(button("Add remittance").disabled).toBe(false);
      } else if (result === "unrelated") {
        expect(host.textContent).not.toMatch(/matching remittance was found/i);
        expect(button("Add remittance")?.disabled ?? true).toBe(true);
        await click("I reviewed the other records");
        expect(button("Add remittance").disabled).toBe(false);
      } else {
        expect(button("Add remittance").disabled).toBe(false);
        await fillHandover();
        const original = body.remittanceKey;
        await click("Save record");
        expect(body.remittanceKey).toBe(original);
        expect(body.version).toBe(3);
        expect(fetch.mock.calls.filter(([, init]) => init.method === "POST")).toHaveLength(2);
      }
    },
  );

  it("durable remittance recovery isolates accounts and cannot retire a newer marker", async () => {
    let finish!: (value: Response) => void;
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json(snapshot))
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
      )
      .mockResolvedValueOnce(Response.json({ ...snapshot, remittanceScope: "b".repeat(64) }))
      .mockResolvedValueOnce(Response.json(snapshot));
    vi.stubGlobal("fetch", fetch);
    await mountCloseout();
    await fillHandover();
    await click("Save record");
    await leave();
    await mountCloseout();
    expect(button("Add remittance").disabled).toBe(false);
    expect(button("Check original remittance")).toBeUndefined();
    await leave();
    await mountCloseout();
    expect(button("Check original remittance")).toBeDefined();
    const slot = dom.localStorage.key(0)!;
    const newer = JSON.stringify({ key: crypto.randomUUID(), version: 4 });
    dom.localStorage.setItem(slot, newer);
    await act(async () => finish(Response.json({ error: "rejected" }, { status: 400 })));
    expect(dom.localStorage.getItem(slot)).toBe(newer);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("durable remittance recovery blocks a write when storage refuses the marker", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json(snapshot))
      .mockRejectedValueOnce(new Error("unexpected write"));
    vi.stubGlobal("fetch", fetch);
    await mountCloseout();
    await fillHandover();
    const blocked = vi
      .spyOn(Object.getPrototypeOf(dom.localStorage), "setItem")
      .mockImplementation(() => {
        throw new Error("blocked");
      });
    try {
      await click("Save record");
      expect(fetch).toHaveBeenCalledOnce();
      expect(host.textContent).toMatch(/storage/i);
    } finally {
      blocked.mockRestore();
    }
  });

  it.each(["desktop", "mobile"] as const)(
    "returns focus to the exact newly recorded row via data-row-key for identical-amount handovers in the same minute (%s)",
    async (layout) => {
      uiOptions.realScrollTable = true;
      const originalOffsetParent = Object.getOwnPropertyDescriptor(
        HTMLElement.prototype,
        "offsetParent",
      );
      const visibleSelector = layout === "desktop" ? ".adm-scroll-table" : ".adm-scroll-list";
      Object.defineProperty(HTMLElement.prototype, "offsetParent", {
        configurable: true,
        get() {
          return (this as HTMLElement).closest(visibleSelector) ? document.body : null;
        },
      });
      const existingId = "11111111-1111-4111-8111-111111111111";
      const existingRow = {
        id: existingId,
        from: "First giver",
        to: "First recipient",
        at: "2025-01-01T01:00:00+08:00",
        recordedAt: "2025-01-01T01:00:00+08:00",
        actor: "officer",
        amountCents: 1200,
        notes: "",
      };
      const initial = {
        ...snapshot,
        verifiedCents: 5000,
        remittedCents: 1200,
        varianceCents: 3800,
        remittances: [existingRow],
      };
      let secondKey = "";
      let latest: unknown = initial;
      const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method !== "POST") return Response.json(latest);
        const body = JSON.parse(String(init.body));
        secondKey = body.remittanceKey;
        const created = {
          ...body.remittance,
          id: secondKey,
          recordedAt: "2025-01-01T01:00:30+08:00",
          actor: "officer",
        };
        // Return newest-first on GET refresh so the older identical-label row is last in DOM order.
        const updated = {
          ...initial,
          version: 4,
          audit: [{ action: "remittance" }],
          remittances: [created, existingRow],
          remittedCents: 2400,
          varianceCents: 2600,
        };
        latest = updated;
        return Response.json({
          payable: changed.payable,
          records: {
            ...updated,
            remittances: [existingRow, created],
          },
        });
      });
      vi.stubGlobal("fetch", fetch);
      const frames: (() => void)[] = [];
      vi.stubGlobal("requestAnimationFrame", (fn: () => void) => {
        frames.push(fn);
        return frames.length;
      });
      try {
        await mountCloseout();
        await fillHandover();
        await click("Save record");
        await act(async () => {
          for (const fn of frames.splice(0)) fn();
        });
        expect(secondKey).toBeTruthy();
        expect(secondKey).not.toBe(existingId);
        const visibleOpeners = [
          ...host.querySelectorAll<HTMLElement>(`${visibleSelector} [data-row-key]`),
        ];
        expect(visibleOpeners).toHaveLength(2);
        expect(new Set(visibleOpeners.map((el) => el.getAttribute("aria-label"))).size).toBe(1);
        const targetOpener = visibleOpeners.find(
          (el) => el.getAttribute("data-row-key") === secondKey,
        );
        expect(targetOpener).toBeDefined();
        expect(document.activeElement).toBe(targetOpener);
      } finally {
        if (originalOffsetParent) {
          Object.defineProperty(HTMLElement.prototype, "offsetParent", originalOffsetParent);
        } else {
          delete (HTMLElement.prototype as { offsetParent?: unknown }).offsetParent;
        }
        uiOptions.realScrollTable = false;
      }
    },
  );

  it("serializes two concurrent tabs claiming an empty slot via navigator.locks and reconciles the winner after reload", async () => {
    const posts: { remittanceKey: string; remittance: Record<string, unknown> }[] = [];
    let current: unknown = snapshot;
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== "POST") return Response.json(current);
      const body = JSON.parse(String(init.body));
      posts.push(body);
      current = {
        ...snapshot,
        version: 4,
        audit: [{ action: "remittance" }],
        remittances: [{ ...body.remittance, id: body.remittanceKey }],
        remittedCents: 1200,
        varianceCents: -200,
      };
      throw new TypeError("lost");
    });
    vi.stubGlobal("fetch", fetch);

    const host2 = document.body.appendChild(document.createElement("div"));
    const root2 = createRoot(host2);
    let root2Mounted = true;
    const unmountTab2 = async () => {
      if (!root2Mounted) return;
      root2Mounted = false;
      await act(async () => root2.unmount());
    };
    const buttonIn = (container: HTMLElement, text: string) =>
      Array.from(container.querySelectorAll("button")).find(
        (el) => el.textContent?.trim() === text,
      )!;
    const fillIn = async (container: HTMLElement, selector: string, value: string) => {
      const input = container.querySelector<HTMLInputElement>(selector)!;
      await act(async () => {
        input.focus();
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(
          input,
          value,
        );
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => input.blur());
    };
    const fillHandoverIn = async (container: HTMLElement, giver: string) => {
      await act(async () => buttonIn(container, "Add remittance").click());
      await fillIn(container, '[data-remit-field="from"] input', giver);
      await fillIn(container, '[data-remit-field="to"] input', "Synthetic recipient");
      await fillIn(container, '[data-remit-field="at"] input', "2025-01-01T01:00");
      await fillIn(container, '[data-remit-field="amountCents"] input', "12");
    };
    try {
      await mountCloseout();
      await act(async () =>
        root2.render(
          createElement(Closeout, {
            payableId: "fee",
            title: "Fees",
            closedOut: false,
            onClosed: vi.fn(),
          }),
        ),
      );
      await fillHandoverIn(host, "Tab one giver");
      await fillHandoverIn(host2, "Tab two giver");

      const save1 = buttonIn(host, "Save record");
      const save2 = buttonIn(host2, "Save record");
      await act(async () => {
        save1.click();
        save2.click();
        await Promise.all(mockLocks.pending);
      });

      expect(mockLocks.calls).toHaveLength(2);
      expect(posts).toHaveLength(1);
      const winningKey = posts[0]!.remittanceKey;
      const slot = dom.localStorage.key(0)!;
      expect(JSON.parse(dom.localStorage.getItem(slot)!)).toEqual({
        key: winningKey,
        version: 3,
      });
      await vi.waitFor(() =>
        expect(host2.textContent).toContain(
          "Another window changed this handover. Check the original remittance first.",
        ),
      );

      await unmountTab2();
      await leave();
      await mountCloseout();
      expect(button("Check original remittance")).toBeDefined();
      await click("Check original remittance");
      expect(host.textContent).toMatch(/matching remittance/i);
      expect(dom.localStorage.length).toBe(0);
      expect(posts).toHaveLength(1);
    } finally {
      await unmountTab2();
      host2.remove();
    }
  });

  it("aborts a queued remittance lock claim after unmounting without writing storage or posting", async () => {
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== "POST") return Response.json(snapshot);
      throw new Error("unexpected POST");
    });
    vi.stubGlobal("fetch", fetch);
    await mountCloseout();
    await fillHandover();

    const slot = `fte:remit:v1:${snapshot.remittanceScope}`;
    let releaseExternalLock!: () => void;
    const externalLock = mockLocks.locks.request(
      slot,
      () =>
        new Promise<void>((resolve) => {
          releaseExternalLock = resolve;
        }),
    );
    await act(async () => {
      await Promise.resolve();
    });

    await click("Save record");
    expect(mockLocks.calls).toEqual([slot, slot]);
    expect(dom.localStorage.length).toBe(0);

    await leave();
    await act(async () => {
      releaseExternalLock();
      await externalLock;
      await Promise.all(mockLocks.pending);
    });

    expect(dom.localStorage.length).toBe(0);
    expect(fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  });

  it("blocks new remittance writes when Web Locks are unavailable while keeping read-only recovery enabled", async () => {
    vi.stubGlobal("navigator", { userAgent: dom.navigator.userAgent });
    const existingKey = crypto.randomUUID();
    let current: unknown = snapshot;
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== "POST") return Response.json(current);
      throw new Error("unexpected POST");
    });
    vi.stubGlobal("fetch", fetch);

    await mountCloseout();
    expect(host.textContent).toContain(
      "This browser context cannot coordinate remittance recovery across tabs. Use a supported secure browser or check the original remittance before recording.",
    );
    expect(button("Add remittance").disabled).toBe(true);
    expect(fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);

    await leave();
    const slot = `fte:remit:v1:${snapshot.remittanceScope}`;
    dom.localStorage.setItem(slot, JSON.stringify({ key: existingKey, version: 3 }));
    current = snapshot;

    await mountCloseout();
    const check = button("Check original remittance");
    expect(check).toBeDefined();
    expect(check.disabled).toBe(false);
    expect(check.getAttribute("aria-disabled")).not.toBe("true");
    expect(button("Add remittance").disabled).toBe(true);

    await click("Check original remittance");
    expect(host.textContent).toContain(
      "The records are unchanged. Check the original remittance again or reconcile with the treasurer before recording in a supported browser.",
    );
    const repeatCheck = button("Check original remittance");
    expect(repeatCheck).toBeDefined();
    expect(repeatCheck.disabled).toBe(false);
    expect(repeatCheck.getAttribute("aria-disabled")).not.toBe("true");
    expect(button("Add remittance").disabled).toBe(true);
    expect(dom.localStorage.length).toBe(1);

    current = {
      ...snapshot,
      version: 4,
      audit: [{ action: "remittance" }],
      remittances: [
        {
          id: existingKey,
          from: "Synthetic giver",
          to: "Synthetic recipient",
          at: "2025-01-01T01:00:00+08:00",
          recordedAt: "2025-01-01T01:00:30+08:00",
          actor: "officer",
          amountCents: 1200,
          notes: "",
        },
      ],
      remittedCents: 1200,
      varianceCents: -200,
    };

    await click("Check original remittance");
    expect(host.textContent).toMatch(/matching remittance/i);
    expect(dom.localStorage.length).toBe(0);
    expect(button("Add remittance").disabled).toBe(true);
    expect(fetch.mock.calls.map(([, init]) => init?.method ?? "GET")).toEqual([
      "GET",
      "GET",
      "GET",
      "GET",
    ]);
    expect(fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  });

  it.each(["matched", "absent", "unavailable", "different", "preexisting", "ambiguous"])(
    "checks the original remittance before permitting a repeat after a lost save (%s)",
    async (result) => {
      const row = {
        id: "saved",
        from: "A",
        to: "B",
        at: "2025-01-01T01:00:00+08:00",
        amountCents: 1200,
        notes: "",
      };
      const next = {
        ...snapshot,
        version: 4,
        audit: [{ action: "remittance" }],
        remittances:
          result === "ambiguous"
            ? [row, { ...row, id: "second" }]
            : [{ ...row, to: result === "different" ? "C" : row.to }],
        remittedCents: 1200,
        varianceCents: -200,
      };
      let finish!: (value: Response) => void;
      const fetch = vi
        .fn()
        .mockResolvedValueOnce(
          Response.json(result === "preexisting" ? { ...next, version: 3 } : snapshot),
        )
        .mockRejectedValueOnce(new TypeError("lost"))
        .mockReturnValueOnce(
          new Promise<Response>((resolve) => {
            finish = resolve;
          }),
        );
      vi.stubGlobal("fetch", fetch);
      await mountCloseout();
      await click("Add remittance");
      await fill('[data-remit-field="from"] input', "A");
      await fill('[data-remit-field="to"] input', "B");
      await fill('[data-remit-field="at"] input', "2025-01-01T01:00");
      await fill('[data-remit-field="amountCents"] input', "12");
      const save = button("Save record");
      save.focus();
      await act(async () => {
        save.click();
        if (result !== "matched") save.click();
      });
      expect(fetch).toHaveBeenCalledTimes(2);
      if (result === "matched")
        next.remittances[0].id = JSON.parse(fetch.mock.calls[1][1].body).remittanceKey;
      expect(host.textContent).toMatch(/could not be confirmed/i);
      expect(button("Save record")?.disabled ?? true).toBe(true);
      const check = button("Check original remittance");
      expect(check).toBeDefined();
      expect(document.activeElement).toBe(check);
      await act(async () => {
        check.click();
        check.click();
      });
      expect(document.activeElement).toBe(check);
      await act(async () =>
        finish(
          result === "unavailable"
            ? Response.json({}, { status: 503 })
            : Response.json(result === "absent" ? snapshot : next),
        ),
      );
      expect(fetch.mock.calls.map(([, init]) => init.method ?? "GET")).toEqual([
        "GET",
        "POST",
        "GET",
      ]);
      if (result === "matched") {
        expect(host.textContent).toMatch(/matching remittance/i);
        expect(document.activeElement).toBe(button("Add remittance"));
        expect(button("Save record")).toBeUndefined();
        expect(button("Open row")).toBeDefined();
      } else if (result === "absent") {
        expect(button("Save record").disabled).toBe(false);
        expect(host.textContent).toMatch(/review/i);
      } else {
        expect(host.textContent).not.toMatch(/matching remittance found|recorded\./i);
        expect(button("Save record")?.disabled ?? true).toBe(true);
        expect(button("Check original remittance")).toBeDefined();
      }
    },
  );

  it.each([true, false])(
    "keeps focus through remittance retry unless moved away (%s)",
    async (leave) => {
      let finish!: (value: Response) => void;
      const fetch = vi
        .fn()
        .mockRejectedValueOnce(new Error("offline"))
        .mockReturnValueOnce(
          new Promise<Response>((resolve) => {
            finish = resolve;
          }),
        );
      vi.stubGlobal("fetch", fetch);
      await mountCloseout();
      const outside = document.body.appendChild(document.createElement("button"));
      const retry = button("Retry");
      retry.focus();
      await act(async () => {
        retry.click();
        retry.click();
      });
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(document.activeElement).toBe(retry);
      expect(retry.getAttribute("aria-disabled")).toBe("true");
      if (leave) outside.focus();
      await act(async () => finish(Response.json(snapshot)));
      expect(document.activeElement).toBe(leave ? outside : button("Add remittance"));
    },
  );

  it("times out initial and preflight totals reads, ignoring late data without a write", async () => {
    vi.useFakeTimers();
    let finish!: (value: Response) => void;
    const fetch = vi
      .fn()
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
      )
      .mockResolvedValueOnce(Response.json(snapshot))
      .mockResolvedValueOnce({ ok: true, status: 200, json: () => new Promise(() => {}) });
    vi.stubGlobal("fetch", fetch);
    await mountCloseout();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(host.textContent).toMatch(/could not load/i);
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
    await click("Retry");
    await act(async () =>
      finish(Response.json({ ...snapshot, verifiedCents: 9900, varianceCents: 9900 })),
    );
    expect(host.textContent).not.toContain("99.00");
    await click("Close out collection…");
    await click("Close out collection");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(fetch.mock.calls[2][1].signal.aborted).toBe(true);
    expect(button("Add remittance").disabled).toBe(true);
    expect(fetch.mock.calls.map(([, init]) => init.method ?? "GET")).toEqual(["GET", "GET", "GET"]);
  });

  it.each(["stale", "stalled"])(
    "Given a confirmed write followed by %s data, then Retry refreshes the snapshot without replaying the write",
    async (kind) => {
      vi.useFakeTimers();
      const row = {
        id: "saved",
        amountCents: 1200,
        from: "A",
        to: "B",
        at: "2025-01-01T01:00:00+08:00",
        notes: "",
      };
      const next = {
        ...snapshot,
        version: 4,
        audit: [{ action: "remittance" }],
        remittances: [row],
        remittedCents: 1200,
        varianceCents: -200,
      };
      const fetch = vi
        .fn()
        .mockResolvedValueOnce(Response.json(snapshot))
        .mockImplementationOnce(async (_url, init) => {
          row.id = JSON.parse(init.body).remittanceKey;
          return Response.json({ payable: changed.payable, records: next });
        })
        .mockResolvedValueOnce(
          kind === "stale"
            ? Response.json(snapshot)
            : { ok: true, status: 200, json: () => new Promise(() => {}) },
        )
        .mockImplementationOnce(async () => Response.json(next));
      vi.stubGlobal("fetch", fetch);
      await mountCloseout();
      await click("Add remittance");
      await fill('[data-remit-field="from"] input', "A");
      await fill('[data-remit-field="to"] input', "B");
      await fill('[data-remit-field="at"] input', "2025-01-01T01:00");
      await fill('[data-remit-field="amountCents"] input', "12");
      await click("Save record");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(host.textContent).toContain("12.00 recorded.");
      expect(button("Add remittance").disabled).toBe(true);
      await click("Retry");
      expect(button("Add remittance").disabled).toBe(false);
      expect(fetch.mock.calls.map(([, init]) => init.method ?? "GET")).toEqual([
        "GET",
        "POST",
        "GET",
        "GET",
      ]);
    },
  );

  it("Given an interrupted receipt POST, then warn about duplicate delivery and offer a read-only check", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ delivery: null, emailSetup: "ready" }))
      .mockRejectedValueOnce(new Error("lost"))
      .mockResolvedValueOnce(Response.json({ delivery: null, emailSetup: "ready" }));
    vi.stubGlobal("fetch", fetch);
    const card = createElement(ReceiptEmailCard, {
      interruptedReceipts: { current: new Set<string>() },
      submission: {
        id: "one",
        version: 1,
        paymentStatus: "verified",
        receiptEmailConsent: true,
        identity: { email: "demo@example.invalid" },
      },
    });
    await act(async () => root.render(card));
    await click("Send receipt now");
    expect(host.textContent).toContain("may already have been sent");
    await click("Check email status again");
    expect(button("Send receipt now")).toBeUndefined();
    await click("Send another copy");
    expect(host.textContent).toContain("may email the student twice");
    expect(fetch.mock.calls.map(([, init]) => init.method ?? "GET")).toEqual([
      "GET",
      "POST",
      "GET",
    ]);
    await act(async () => root.render(null));
    fetch.mockResolvedValueOnce(Response.json({ delivery: null, emailSetup: "ready" }));
    await act(async () => root.render(card));
    expect(button("Send receipt now")).toBeUndefined();
    expect(button("Send another copy")).toBeDefined();
  });

  it("Given a lost cash acknowledgement, then pause, label phone rows and exclude that receipt from subsequent writes", async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error("lost"))
      .mockResolvedValueOnce(Response.json({ error: "Rejected" }, { status: 400 }));
    vi.stubGlobal("fetch", fetch);
    await act(async () =>
      root.render(
        createElement(ClassCash, { payable: { ...newPayable(), id: "fee" }, onRecorded: vi.fn() }),
      ),
    );
    await click("Class cash list");
    await fill("textarea", "S-01,Alpha,BSIT,2\nS-02,Beta,BSIT,2");
    await click("Check list");
    const rows = host.querySelectorAll("tbody tr");
    expect(rows).toHaveLength(2);
    for (const [index, row] of rows.entries()) {
      await act(async () => row.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
      await fill(`tbody tr:nth-child(${index + 1}) input[aria-label^="OR"]`, `OR-${index + 1}`);
    }
    await act(async () =>
      Array.from(host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).at(-1)!.click(),
    );
    await click("Record 2 cash payments");
    expect(fetch).toHaveBeenCalledOnce();
    expect(host.textContent).toContain("1 not attempted");
    expect(rows[0].querySelector("td:not([data-label])")).toBeNull();
    expect(rows[0].querySelector<HTMLInputElement>("input")!.disabled).toBe(true);
    await click("Record 1 cash payment");
    expect(
      fetch.mock.calls.map(([, init]) => JSON.parse(init.body).details.transactionReference),
    ).toEqual(["OR-1", "OR-2"]);
  });
});
