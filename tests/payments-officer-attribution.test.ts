import { act, createElement, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { paymentFixtures } from "@/domain/payments-fixture";
import { prepareSubmission } from "@/domain/payments";
import { sectionReport } from "@/domain/payments-up1";
import { PayableDetail } from "@/components/admin/payments/payable-detail";
import { ClassCash } from "@/components/admin/payments/class-cash";
import { SectionReport } from "@/components/admin/payments/section-report";
import { Closeout } from "@/components/admin/payments/closeout";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/server/admin/actions/payment-settings-roster", () => ({
  importSettingsRoster: vi.fn(),
  loadSettingsRoster: vi.fn(),
  loadSettingsRosterSummary: vi.fn(),
}));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui")>()),
  usePageTitle: vi.fn(),
  useAnnounce: () => vi.fn(),
  PageToolbar: () => null,
  ReasonDialog: ({
    open,
    onConfirm,
    confirmLabel,
  }: {
    open: boolean;
    onConfirm: (reason: string) => Promise<unknown>;
    confirmLabel: string;
  }) =>
    open
      ? createElement("button", { onClick: () => void onConfirm("Synthetic reason") }, confirmLabel)
      : null,
}));

const payable = { ...paymentFixtures()[0], allowHalfPayment: true };
const identity = { studentId: "S-01", name: "Alpha", program: "BSIT", year: "2" };
const saved = {
  ...prepareSubmission(
    payable,
    {
      identity,
      consent: true,
      methodId: "cash",
      transactionReference: "OR-101",
      lines: [{ variantId: "S-Polo", quantity: 1 }],
      paidCents: 45000,
    },
    [],
    true,
  ),
  id: "one",
  reference: "PAY-0000-0001",
  proofPath: "",
  audit: [],
};
const request = vi.fn();
let win: Window & typeof globalThis;
let host: HTMLElement;
let root: Root;
beforeAll(async () => {
  const { JSDOM } = await import(/* @vite-ignore */ process.env.FTE_JSDOM_MODULE!);
  win = new JSDOM("<!doctype html><body></body>", { url: "https://example.invalid/" }).window;
  vi.stubGlobal("window", win);
  vi.stubGlobal("self", win);
  for (const key of [
    "document",
    "Element",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
    "HTMLSelectElement",
    "FormData",
    "Event",
    "File",
    "navigator",
    "getComputedStyle",
  ] as const)
    vi.stubGlobal(key, win[key]);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", request);
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => fn());
  win.HTMLElement.prototype.scrollIntoView = vi.fn();
  win.matchMedia = vi
    .fn()
    .mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  win.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  win.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
beforeEach(async () => {
  request.mockReset();
  win.sessionStorage.clear();
  host = document.body.appendChild(document.createElement("div"));
  root = (await import("react-dom/client")).createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});
afterAll(() => {
  win.close();
  vi.unstubAllGlobals();
});
const mount = (node: ReactNode) => act(async () => root.render(node));
const button = (text: string) =>
  Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.trim() === text)!;
const click = (text: string) => act(async () => button(text).click());
const field = (name: string) => host.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const submit = () =>
  act(async () => {
    field("consent").form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
const escape = () =>
  act(async () => {
    host.querySelector("dialog[open]")!.dispatchEvent(new Event("cancel", { cancelable: true }));
  });
function mountDetail(collection = payable) {
  return mount(
    createElement(PayableDetail, {
      payable: collection,
      submissions: [],
      totalRows: 0,
      filters: { query: "", status: "", fulfilment: "", page: 1 },
    }),
  );
}
async function openCash() {
  await mountDetail();
  await click("Record cash");
  for (const [key, value] of Object.entries(identity)) field("identity-" + key).value = value;
  field("transactionReference").value = "OR-101";
  await act(async () => field("consent").click());
}
it("keeps the originating receipt pending across Escape and binds the late PAY to that payer only", async () => {
  let finish!: (response: Response) => void;
  request.mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      finish = resolve;
    }),
  );
  await openCash();
  await submit();
  await escape();
  await click("Record cash");
  expect(host.querySelector("dialog[open]")).toBeNull();
  expect(host.textContent).toContain("OR-101");
  expect(button("Class cash list").disabled).toBe(true);
  await act(async () => finish(Response.json({ submission: saved })));
  const result = Array.from(host.querySelectorAll('[role="status"]')).find((el) =>
    el.textContent?.includes(saved.reference),
  );
  expect(result?.textContent).toContain(identity.studentId);
  expect(result?.textContent).toContain("OR-101");
  await click("Record cash");
  expect(field("identity-studentId").value).toBe("");
  expect(host.textContent).not.toContain(saved.reference);
  expect(request).toHaveBeenCalledOnce();
});
it("keeps a lost OR visible until a complete read resolves it and never replays a POST", async () => {
  let reject!: (reason: Error) => void;
  request.mockReturnValueOnce(
    new Promise<Response>((_, fail) => {
      reject = fail;
    }),
  );
  await openCash();
  await submit();
  await escape();
  await act(async () => reject(new Error("lost")));
  expect(host.textContent).toMatch(/unconfirmed/i);
  expect(host.textContent).toContain("OR-101");
  expect(host.textContent).toContain(identity.studentId);
  for (const reply of [
    { total: 1, submissions: [{ ...saved, identity: { studentId: "S-02" } }] },
    { total: 2, submissions: [saved] },
    { total: 2, submissions: [saved, saved] },
    { total: 1, submissions: [saved] },
  ]) {
    expect(button("Record cash").disabled).toBe(true);
    expect(button("Class cash list").disabled).toBe(true);
    request.mockResolvedValueOnce(Response.json(reply));
    await click("Check receipt");
    const [url, options] = request.mock.calls.at(-1)!;
    expect(new URL(url, "https://example.invalid").searchParams.get("query")).toBe("OR-101");
    expect(options.cache).toBe("no-store");
  }
  expect(host.textContent).toContain(saved.reference);
  expect(button("Record cash").disabled).toBe(false);
  expect(request.mock.calls.filter(([, opts]) => opts.method === "POST")).toHaveLength(1);
});
it("a late reply cannot close a new payable’s form or write its PAY beside a new payer", async () => {
  let finish!: (response: Response) => void;
  request.mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      finish = resolve;
    }),
  );
  await openCash();
  await submit();
  await escape();
  await mountDetail({ ...payable, id: "other", slug: "other" });
  await click("Record cash");
  field("identity-studentId").value = "S-02";
  await act(async () => finish(Response.json({ submission: saved })));
  expect(field("identity-studentId").value).toBe("S-02");
  expect(host.textContent).not.toContain(saved.reference);
});

it.each(["form", "class list"])(
  "leaves a private check reminder when the %s is left during a write",
  async (mode) => {
    let finish!: (response: Response) => void;
    request.mockReturnValueOnce(
      new Promise<Response>((done) => {
        finish = done;
      }),
    );
    if (mode === "form") {
      await openCash();
      await submit();
    } else await batch(true);
    await mount(null);
    const stored = JSON.stringify(win.sessionStorage);
    expect(stored).not.toMatch(/OR-101|Alpha|S-01|45000|PAY-/);
    await act(async () => finish(Response.json({ submission: saved })));
    expect(request.mock.calls.filter(([, opts]) => opts.method === "POST")).toHaveLength(1);
    await mountDetail({ ...payable, id: "another", slug: "another" });
    expect(button("Record cash").disabled).toBe(false);
    await mountDetail();
    expect(host.textContent).toContain("Check the last cash receipt");
    expect(button("Record cash").disabled).toBe(true);
    expect(button("Class cash list").disabled).toBe(true);
    await click("I checked the original receipt with the treasurer");
    expect(button("Record cash").disabled).toBe(false);
    await mount(null);
    await mountDetail();
    expect(host.textContent).not.toContain("Check the last cash receipt");
  },
);

it("clears the reminder after confirmed cash and keeps no payer data in storage", async () => {
  request.mockResolvedValueOnce(Response.json({ submission: saved }));
  await openCash();
  await submit();
  expect(host.textContent).toContain(saved.reference);
  await mount(null);
  await mountDetail();
  expect(button("Record cash").disabled).toBe(false);
  expect(JSON.stringify(win.sessionStorage)).not.toMatch(/OR-101|Alpha|S-01|45000|PAY-/);
});

it("requires a successful empty lookup and officer confirmation before allowing a retry", async () => {
  request
    .mockRejectedValueOnce(new Error("lost"))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(Response.json({ error: "Unavailable", total: 0, submissions: [] }))
    .mockResolvedValueOnce(Response.json({ total: 0, submissions: [] }));
  await openCash();
  await submit();
  const confirm = "I confirmed this receipt was not recorded";
  for (let i = 0; i < 3; i++) {
    expect(button(confirm)).toBeUndefined();
    await click("Check receipt");
    expect(button("Record cash").disabled).toBe(true);
  }
  await click(confirm);
  expect(button("Record cash").disabled).toBe(false);
  expect(request.mock.calls.map(([, opts]) => opts.method ?? "GET")).toEqual([
    "POST",
    "GET",
    "GET",
    "GET",
  ]);
});

it("preserves the original receipt if a refresh closes the collection during the POST", async () => {
  let fail!: (error: Error) => void;
  request.mockReturnValueOnce(
    new Promise<Response>((_, reject) => {
      fail = reject;
    }),
  );
  await openCash();
  await submit();
  await escape();
  await mountDetail({ ...payable, closedOutAt: "2026-01-01T00:00:00Z" });
  await act(async () => fail(new Error("lost")));
  expect(host.textContent).toContain("OR-101");
  expect(button("Check receipt")).toBeDefined();
  expect(button("Record cash")).toBeUndefined();
});
it("permits correcting a definite rejection", async () => {
  request
    .mockResolvedValueOnce(Response.json({ error: "Invalid OR" }, { status: 400 }))
    .mockResolvedValueOnce(Response.json({ submission: saved }));
  await openCash();
  await submit();
  expect(host.textContent).toContain("Invalid OR");
  await submit();
  expect(host.textContent).toContain(saved.reference);
  expect(request).toHaveBeenCalledTimes(2);
});

async function fill(selector: string, value: string) {
  const input = host.querySelector<HTMLInputElement>(selector)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function batch(inDetail = false) {
  if (inDetail) await mountDetail();
  else await mount(createElement(ClassCash, { payable, onRecorded: vi.fn() }));
  await click("Class cash list");
  await fill("dialog[open] textarea", "S-01,Alpha,BSIT,2\nS-02,Beta,BSIT,2");
  await click("Check list");
  for (const input of host.querySelectorAll<HTMLInputElement>(
    'dialog[open] input[type="checkbox"]',
  ))
    await act(async () => input.click());
  await fill('input[aria-label^="OR / receipt number for Alpha"]', "OR-101");
  await fill('input[aria-label^="OR / receipt number for Beta"]', "OR-102");
  await click("Record 2 cash payments");
}
it.each([
  ["missing name", { identity: { studentId: "S-01" } }],
  ["payer", { identity: { ...identity, studentId: "S-02" } }],
  ["program", { identity: { ...identity, program: "Other" } }],
  ["name", { identity: { ...identity, name: "Beta" } }],
  ["amount", { paidCents: 45001 }],
  ["order value", { totalCents: 1 }],
  ["line", { lines: [{ ...saved.lines[0], variantId: "M-Polo" }] }],
  ["unit", { lines: [{ ...saved.lines[0], unitCents: 1 }] }],
  ["line quantity", { lines: [{ ...saved.lines[0], quantity: 2 }] }],
  ["line value", { lines: [{ ...saved.lines[0], totalCents: 1 }] }],
  ["extra line", { lines: [...saved.lines, ...saved.lines] }],
  ["quantity", { quantity: 2 }],
  ["OR", { transactionReference: "OR102" }],
  ["version", { payableVersion: 2 }],
  ["method", { method: { ...saved.method, id: "other" } }],
  ["plan", { paymentPlan: "half" }],
  ["PAY", { reference: "pay-0000-0001" }],
] as const)("pauses on a 201 with mismatched %s before the next class write", async (_, patch) => {
  request.mockResolvedValueOnce(
    Response.json({ submission: { ...saved, ...patch } }, { status: 201 }),
  );
  await batch();
  expect(request).toHaveBeenCalledOnce();
  expect(host.textContent).toContain("1 not attempted");
  expect(button("Download recorded list (CSV)")).toBeUndefined();
  expect(host.querySelector<HTMLInputElement>("tbody input")!.disabled).toBe(true);
});
const second = {
  ...saved,
  id: "two",
  reference: "PAY-0000-0002",
  identity: { ...identity, studentId: "S-02", name: "Beta" },
  transactionReference: "OR102",
};
it("rejects a PAY code reused on another class row, including during recovery", async () => {
  const duplicate = { ...second, reference: saved.reference };
  request
    .mockResolvedValueOnce(Response.json({ submission: saved }))
    .mockResolvedValueOnce(Response.json({ submission: duplicate }))
    .mockResolvedValueOnce(Response.json({ total: 1, submissions: [duplicate] }))
    .mockResolvedValueOnce(Response.json({ total: 1, submissions: [second] }));
  await batch(true);
  expect(host.querySelector("dialog[open] tbody tr:last-child")?.textContent).toMatch(
    /unconfirmed/i,
  );
  await escape();
  await click("Check receipt");
  expect(button("Record cash").disabled).toBe(true);
  await click("Check receipt");
  expect(button("Record cash").disabled).toBe(false);
  await click("Class cash list");
  expect(host.querySelector("dialog[open] tbody tr:last-child")?.textContent).toContain(
    second.reference,
  );
});
it("records both rows with their own PAY codes on complete matching replies", async () => {
  request
    .mockResolvedValueOnce(Response.json({ submission: saved }))
    .mockResolvedValueOnce(Response.json({ submission: second }));
  await batch();
  expect(host.querySelector("tbody tr:first-child")?.textContent).toContain(saved.reference);
  expect(host.querySelector("tbody tr:last-child")?.textContent).toContain("PAY-0000-0002");
  expect(button("Download recorded list (CSV)")).toBeDefined();
});

it("keeps a paused class receipt visible after Escape and reconciles just that row", async () => {
  request
    .mockResolvedValueOnce(Response.json({ submission: { ...saved, quantity: 2 } }))
    .mockResolvedValueOnce(Response.json({ total: 1, submissions: [saved] }));
  await batch(true);
  expect(button("Use another list").disabled).toBe(true);
  expect(button("Record 1 cash payment").disabled).toBe(true);
  await escape();
  expect(button("Record cash").disabled).toBe(true);
  expect(host.querySelector('.pay-detail-actions > [role="alert"]')?.textContent).toContain(
    "OR-101",
  );
  await click("Check receipt");
  await click("Class cash list");
  expect(host.querySelector("dialog[open] tbody tr:first-child")?.textContent).toContain(
    saved.reference,
  );
  expect(host.querySelector("dialog[open] tbody tr:last-child")?.textContent).not.toContain(
    saved.reference,
  );
  expect(host.querySelector("dialog[open]")?.textContent).not.toMatch(/unconfirmed/i);
  expect(button("Record 1 cash payment").disabled).toBe(false);
  expect(request).toHaveBeenCalledTimes(2);
});

const half = {
  ...saved,
  totalCents: 22500,
  paidCents: 22500,
  paymentPlan: "half" as const,
  fullTotalCents: 45000,
};
const snapshot = {
  payable,
  version: 1,
  roster: [identity],
  audit: [],
  remittances: [],
  remittanceCorrections: [],
  verifiedCents: 22500,
  remittedCents: 0,
  varianceCents: 22500,
  pendingCount: 0,
  report: sectionReport([identity], [half]),
};
it("offers Retry on a failed first report read and explains verified half payments", async () => {
  request
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(Response.json(snapshot));
  await mount(createElement(SectionReport, { payableId: payable.id }));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Retry");
  await click("Retry");
  expect(host.textContent).toMatch(/half payment/i);
  expect(host.textContent).toMatch(/paid in full/i);
  expect(host.textContent).not.toMatch(/paid share|100% paid/i);
  expect(request).toHaveBeenCalledTimes(2);
});
it("separates the immutable close audit from later turnover after a lost response", async () => {
  const onClosed = vi.fn();
  request
    .mockResolvedValueOnce(Response.json(snapshot))
    .mockResolvedValueOnce(Response.json(snapshot))
    .mockRejectedValueOnce(new Error("lost"))
    .mockResolvedValueOnce(
      Response.json({
        ...snapshot,
        version: 3,
        payable: { ...payable, status: "closed", closedOutAt: "2026-01-02T00:00:00Z" },
        audit: [
          {
            action: "close",
            verifiedCents: 22500,
            remittedCents: 0,
            varianceCents: 22500,
            reason: "Synthetic reason",
          },
          { action: "remittance" },
        ],
        remittedCents: 20000,
        varianceCents: 2500,
      }),
    );
  await mount(
    createElement(Closeout, {
      payableId: payable.id,
      closedOut: false,
      title: payable.title,
      onClosed,
    }),
  );
  await click("Close out collection…");
  await click("Close out collection");
  expect(onClosed).toHaveBeenCalledOnce();
  expect(request.mock.calls.map(([, init]) => init.method ?? "GET")).toEqual([
    "GET",
    "GET",
    "POST",
    "GET",
  ]);
  const atClose = host.querySelector('[aria-label="Close-out snapshot"]')?.textContent;
  expect(atClose).toContain("225.00");
  expect(atClose).toContain("0.00");
  expect(atClose).toContain("Synthetic reason");
  expect(atClose).not.toContain("200.00");
  expect(host.textContent).toMatch(/current totals/i);
  expect(host.textContent).toContain("200.00");
});
it("distinguishes the form-set transfer amount from evidence of settlement", async () => {
  const payment = { ...saved, method: payable.methods[0], paymentStatus: "pending" as const };
  request.mockResolvedValueOnce(Response.json({ delivery: null, emailSetup: "ready" }));
  await mount(
    createElement(PayableDetail, {
      payable,
      submissions: [payment],
      totalRows: 1,
      filters: { query: "", status: "", fulfilment: "", page: 1 },
    }),
  );
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[aria-label="Review PAY-0000-0001"]')!.click(),
  );
  expect(host.querySelector("dialog[open]")?.textContent).toMatch(/set by the form/i);
  expect(host.textContent).not.toContain("Payer says they sent");
  expect(button("Verify payment").disabled).toBe(true);
});
