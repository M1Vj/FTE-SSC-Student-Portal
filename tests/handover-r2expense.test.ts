import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SupabaseAdminStore } from "@/server/admin/supabase-store";
import { SandboxAdminStore } from "@/server/admin/sandbox-store";
import { checkExpenseReceiptAction, publishExpenseAction } from "@/server/admin/actions/expenses";

const store = vi.hoisted(() => ({
  mode: "sandbox",
  createExpense: vi.fn(),
  publishExpense: vi.fn(),
  getCurrentTerm: vi.fn(async () => ({ id: "term-a" })),
  getExpenseByReceipt: vi.fn(),
  checkExpenseCreation: vi.fn(async () => ({ ok: true, data: null as null | { receipt: string } })),
}));
const guard = vi.hoisted(() => vi.fn());
const access = vi.hoisted(() => vi.fn(async () => ({ sections: ["finances"] })));
vi.mock("@/server/admin/permissions", () => ({ getAdminAccess: access }));
const refresh = vi.hoisted(() => vi.fn());
const notify = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
const identity = vi.hoisted(() => ({ accountId: "officer:synthetic@example.test" }));
vi.mock("@/components/admin/ui/admin-identity", async (original) => ({
  ...(await original<object>()),
  useAdminIdentity: () => identity,
}));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: () => store }));
vi.mock("@/server/admin/guard", () => ({ guardMutation: guard }));
vi.mock("@/server/admin/revalidate", () => ({ revalidateAfterAdminChange: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<object>()),
  useToast: () => notify,
}));

const receipt = "OR-2026-001";
const next = "OR-2026-002";
const expense = {
  receipt,
  description: "Paper supplies",
  category: "Operations",
  amountCents: 1000,
  transactedOn: "2026-09-01",
  status: "Approved",
};
guard.mockResolvedValue({ ok: true, data: {} });

const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("expense creation recovery", () => {
  let dom: { window: Window & typeof globalThis };
  let createRoot: typeof import("react-dom/client").createRoot;
  let root: Root;
  beforeAll(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://synthetic.invalid/",
      pretendToBeVisual: true,
    });
    for (const key of [
      "window",
      "document",
      "navigator",
      "HTMLElement",
      "HTMLInputElement",
      "HTMLDialogElement",
      "HTMLFormElement",
      "Element",
      "Node",
      "Event",
      "MouseEvent",
      "KeyboardEvent",
      "MutationObserver",
      "CustomEvent",
      "FormData",
    ] as const) {
      vi.stubGlobal(key, key === "window" ? dom.window : dom.window[key]);
    }
    vi.stubGlobal("getComputedStyle", dom.window.getComputedStyle.bind(dom.window));
    vi.stubGlobal("requestAnimationFrame", dom.window.requestAnimationFrame.bind(dom.window));
    vi.stubGlobal("cancelAnimationFrame", dom.window.cancelAnimationFrame.bind(dom.window));
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    dom.window.matchMedia = () =>
      ({
        matches: true,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList;
    vi.stubGlobal("matchMedia", dom.window.matchMedia);
    dom.window.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    dom.window.HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    dom.window.HTMLElement.prototype.getAnimations = () => [];
    dom.window.HTMLElement.prototype.animate = () =>
      ({ finished: Promise.resolve(), cancel() {} }) as unknown as Animation;
    dom.window.scrollTo = () => {};
    ({ createRoot } = await import("react-dom/client"));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    document.body.replaceChildren();
    window.sessionStorage.clear();
    store.createExpense.mockReset();
    store.getExpenseByReceipt.mockReset();
    store.publishExpense.mockReset();
    vi.clearAllMocks();
  });
  afterAll(() => {
    dom.window.close();
    vi.unstubAllGlobals();
  });
  function mount() {
    root = createRoot(document.body.appendChild(document.createElement("div")));
  }
  async function fill(selector: string, value: string) {
    const input = document.querySelector<HTMLInputElement>(selector)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(
        input,
        value,
      );
      input.dispatchEvent(
        new Event(input.tagName === "SELECT" ? "change" : "input", { bubbles: true }),
      );
    });
  }

  const field = (name: string) => document.querySelector<HTMLInputElement>("#fin-expense-" + name)!;
  const submit = () =>
    act(async () => document.querySelector<HTMLFormElement>("#fin-expense-form")!.requestSubmit());
  const check = () =>
    act(async () =>
      Array.from(document.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("Check receipt"))!
        .click(),
    );
  async function render(suggestedReceipt = receipt, id = "term-a") {
    const { ExpenseFormDialog } = await import("@/components/admin/finances/expense-sheets");
    await act(async () =>
      root.render(
        createElement(ExpenseFormDialog, {
          open: true,
          mode: { kind: "log" },
          expense: null,
          term: { id, label: id === "term-a" ? "First semester" : "Second semester" },
          suggestedReceipt,
          today: expense.transactedOn,
          categories: [expense.category],
          onOpenChange: vi.fn(),
        }),
      ),
    );
    await vi.waitFor(() =>
      expect(document.body.textContent).not.toContain("Checking for a previous save"),
    );
  }
  async function draft() {
    mount();
    await render();
    await fill("#fin-expense-description", expense.description);
    await fill("#fin-expense-category", expense.category);
    await fill("#fin-expense-amount", "10");
  }

  it("retains only an opaque expense attempt after closure and reload across terms", async () => {
    store.createExpense.mockRejectedValueOnce(new Error("lost"));
    await draft();
    await act(async () => field("publish").click());
    await submit();
    const click = (name: string) =>
      act(async () =>
        Array.from(document.querySelectorAll("button"))
          .find((b) => b.textContent === name)!
          .click(),
      );
    await click("Cancel");
    await click("Discard");
    await act(async () => root.unmount());
    mount();
    await render(next, "term-b");
    expect(document.body.textContent).toContain("Check receipt");
    expect(document.body.textContent).toContain("term-a");
    expect(document.body.textContent).not.toContain(next);
    expect(window.sessionStorage.length).toBe(1);
    expect(JSON.stringify(window.sessionStorage)).not.toMatch(
      /OR-|Paper|Operations|@|description|amount/,
    );
    store.checkExpenseCreation.mockRejectedValueOnce(new Error("offline"));
    await check();
    expect(document.body.textContent).toContain("Connection lost");
    expect(window.sessionStorage.length).toBe(1);
    store.checkExpenseCreation.mockResolvedValueOnce({ ok: true, data: { receipt } });
    await check();
    expect(store.checkExpenseCreation).toHaveBeenLastCalledWith(
      store.createExpense.mock.calls[0]![1],
    );
    expect(document.body.textContent).toContain(receipt);
    expect(document.body.textContent).toContain("Do not log it again");
    expect(window.sessionStorage.length).toBe(0);
    expect(store.getExpenseByReceipt).not.toHaveBeenCalled();
    expect(store.createExpense).toHaveBeenCalledOnce();
    expect(store.publishExpense).not.toHaveBeenCalled();
  });

  it.each(["absent", "late", "offline"])(
    "rechecks a reviewed reminder without writing after reload (%s)",
    async (outcome) => {
      store.createExpense.mockRejectedValueOnce(new Error("lost"));
      await draft();
      await submit();
      await act(async () => root.unmount());
      mount();
      await render(next);
      await check();
      await check();
      expect(window.sessionStorage.length).toBe(1);
      expect(document.querySelector("#fin-expense-form")).toBeNull();
      const clear = Array.from(document.querySelectorAll("button")).find(
        (button) => button.textContent === "Recheck and clear reminder",
      );
      expect(clear?.disabled).toBe(true);
      await act(async () => field("reviewed").click());
      if (outcome === "late")
        store.checkExpenseCreation.mockResolvedValueOnce({ ok: true, data: { receipt } });
      if (outcome === "offline")
        store.checkExpenseCreation.mockRejectedValueOnce(new Error("offline"));
      await act(async () => {
        clear!.click();
        clear!.click();
      });
      expect(store.checkExpenseCreation).toHaveBeenCalledTimes(4);
      for (const args of store.checkExpenseCreation.mock.calls)
        expect(args).toEqual([store.createExpense.mock.calls[0]![1]]);
      expect(store.createExpense).toHaveBeenCalledOnce();
      expect(store.publishExpense).not.toHaveBeenCalled();
      expect(store.getExpenseByReceipt).not.toHaveBeenCalled();
      expect(window.sessionStorage.length).toBe(outcome === "offline" ? 1 : 0);
      if (outcome === "late") expect(document.body.textContent).toContain(receipt);
      if (outcome === "offline") expect(document.body.textContent).toContain("Connection lost");
      if (outcome === "absent") {
        expect(document.body.textContent).toContain("Reminder cleared");
        await act(async () => root.unmount());
        mount();
        await render(next);
        expect(field("receipt").value).toBe(next);
      }
    },
  );

  it("isolates a late check from another officer in the same open dialog", async () => {
    const owner = identity.accountId;
    try {
      store.createExpense.mockRejectedValueOnce(new Error("lost"));
      await draft();
      await submit();
      await act(async () => root.unmount());
      mount();
      await render(next, "term-b");
      await check();
      expect(document.body.textContent).toContain("term-a");
      let finish!: () => void;
      store.checkExpenseCreation.mockReturnValueOnce(
        new Promise((resolve) => {
          finish = () => resolve({ ok: true, data: { receipt } });
        }),
      );
      await check();
      identity.accountId = "officer:other";
      await render(next, "term-b");
      await act(async () => finish());
      expect(document.body.textContent).not.toContain(receipt);
      expect(document.body.textContent).not.toContain("term-a");
      expect(field("receipt").value).toBe(next);
      expect(window.sessionStorage.length).toBe(1);
      expect(refresh).not.toHaveBeenCalled();
      identity.accountId = owner;
      await render(next, "term-b");
      expect(document.body.textContent).toContain("Check receipt");
      expect(document.body.textContent).toContain("term-a");
      expect(store.checkExpenseCreation).toHaveBeenLastCalledWith(
        store.createExpense.mock.calls[0]![1],
      );
      expect(store.createExpense).toHaveBeenCalledOnce();
    } finally {
      identity.accountId = owner;
    }
  });

  it("keeps recovery scoped to one account with unavailable storage and a pending read", async () => {
    const storage = vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new Error("blocked");
    });
    const owner = identity.accountId;
    try {
      store.createExpense.mockRejectedValueOnce(new Error("lost"));
      await draft();
      await submit();
      expect(document.body.textContent).toContain("storage is unavailable");
      await act(async () => root.unmount());
      identity.accountId = "officer:other";
      mount();
      await render(next);
      expect(document.body.textContent).not.toContain("Check receipt");
      await act(async () => root.unmount());
      identity.accountId = owner;
      mount();
      await render(next);
      let finish!: () => void;
      store.checkExpenseCreation.mockReturnValueOnce(
        new Promise((resolve) => {
          finish = () => resolve({ ok: true, data: { receipt } });
        }),
      );
      const button = Array.from(document.querySelectorAll("button")).find(
        (b) => b.textContent === "Check receipt",
      )!;
      await act(async () => {
        button.click();
        button.click();
      });
      expect(button.disabled).toBe(true);
      expect(store.checkExpenseCreation).toHaveBeenCalledTimes(2); // preflight, then one read
      expect(document.querySelector("#fin-expense-form")).toBeNull();
      await act(async () => finish());
      expect(document.body.textContent).toContain(receipt);
      expect(store.createExpense).toHaveBeenCalledOnce();
      expect(store.publishExpense).not.toHaveBeenCalled();
    } finally {
      identity.accountId = owner;
      storage.mockRestore();
    }
  });

  it("compares a same-term collision without confirming another attempt or enabling retries", async () => {
    store.createExpense.mockRejectedValueOnce(new Error("lost"));
    await draft();
    await submit();
    store.getExpenseByReceipt.mockResolvedValueOnce({ ...expense, description: "Other purchase" });
    await check();
    expect(store.getExpenseByReceipt).toHaveBeenCalledWith("term-a", receipt);
    expect(document.body.textContent).toContain("Other purchase");
    expect(field("description").value).toBe(expense.description);
    expect(window.sessionStorage.length).toBe(1);
    await submit();
    expect(store.createExpense).toHaveBeenCalledOnce();
  });

  it.each(["lost", "upstream"])(
    "pins the submitted receipt through refresh and blocks repeat submit after %s acknowledgement",
    async (failure) => {
      if (failure === "lost") store.createExpense.mockRejectedValueOnce(new Error("offline"));
      else
        store.createExpense.mockResolvedValueOnce({
          ok: false,
          error: { code: "upstream_error", message: "Could not verify." },
        });
      await draft();
      await act(async () => field("publish").click());
      await submit();
      await render(next, "term-b");
      expect(field("receipt").value).toBe(receipt);
      expect(field("description").value).toBe(expense.description);
      expect(document.body.textContent).toContain("First semester");
      expect(document.body.textContent).toContain(receipt);
      await submit();
      expect(store.createExpense).toHaveBeenCalledOnce();
      await check();
      expect(store.getExpenseByReceipt).not.toHaveBeenCalled();
      expect(store.checkExpenseCreation).toHaveBeenCalledWith(
        store.createExpense.mock.calls[0]![1],
      );
      expect(document.body.textContent).toContain("original term");
      expect(field("description").value).toBe(expense.description);
      await submit();
      expect(store.createExpense).toHaveBeenCalledOnce();
      expect(store.publishExpense).not.toHaveBeenCalled();
      expect(notify).not.toHaveBeenCalled();
    },
  );

  it("permits only an explicit same-receipt retry after verified absence, even on a late conflict", async () => {
    store.createExpense.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({
      ok: false,
      error: { code: "conflict", message: "That receipt number is already in use." },
    });
    await draft();
    await submit();
    store.getExpenseByReceipt
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(null);
    await check();
    await submit();
    expect(store.createExpense).toHaveBeenCalledOnce();
    await check();
    await render(next);
    expect(store.createExpense).toHaveBeenCalledOnce();
    expect(field("receipt").disabled).toBe(true);
    await submit();
    expect(store.createExpense).toHaveBeenCalledTimes(2);
    expect(store.createExpense.mock.calls[1]).toEqual(store.createExpense.mock.calls[0]);
    await render(next);
    await submit();
    expect(store.createExpense).toHaveBeenCalledTimes(2);
    expect(field("receipt").value).toBe(receipt);
  });

  it("never publishes or retries a recovered entry, even with identical details", async () => {
    store.createExpense.mockRejectedValueOnce(new Error("offline"));
    await draft();
    await act(async () => field("publish").click());
    await submit();
    store.checkExpenseCreation.mockResolvedValueOnce({ ok: true, data: { receipt } });
    await check();
    expect(document.body.textContent).toContain("Do not log it again");
    expect(document.body.textContent).not.toContain("Check receipt");
    expect(document.querySelector("#fin-expense-form")).toBeNull();
    expect(store.createExpense).toHaveBeenCalledOnce();
    expect(store.publishExpense).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("discloses publication on retry and publishes only a confirmed new insert", async () => {
    store.createExpense.mockRejectedValueOnce(new Error("lost")).mockResolvedValueOnce({
      ok: true,
      data: { ...expense, updatedAt: "v2" },
    });
    store.getExpenseByReceipt.mockResolvedValueOnce(null);
    store.publishExpense.mockResolvedValueOnce({ ok: true, data: expense });
    await draft();
    await act(async () => field("publish").click());
    await submit();
    await check();
    expect(document.querySelector("button[type=submit]")?.textContent).toContain("and publish");
    expect(store.publishExpense).not.toHaveBeenCalled();
    await submit();
    expect(store.createExpense).toHaveBeenCalledTimes(2);
    expect(store.publishExpense).toHaveBeenCalledExactlyOnceWith(receipt, {
      expectedUpdatedAt: "v2",
      expectedTermId: "term-a",
    });
    expect(notify).toHaveBeenCalledOnce();
  });

  it("uses the submitted term for immediate publication", async () => {
    store.createExpense.mockResolvedValueOnce({ ok: true, data: { ...expense, updatedAt: "v1" } });
    store.publishExpense.mockResolvedValueOnce({ ok: false, error: { message: "Term changed." } });
    await draft();
    await act(async () => field("publish").click());
    await submit();
    expect(store.publishExpense).toHaveBeenCalledWith(receipt, {
      expectedUpdatedAt: "v1",
      expectedTermId: "term-a",
    });
    expect(document.body.textContent).toContain("First semester");
    expect(document.querySelector("#fin-expense-form")).toBeNull();
  });

  it("holds the submitted number while pending and focuses recovery after a lost response", async () => {
    let lose!: () => void;
    store.createExpense.mockReturnValueOnce(
      new Promise((_, reject) => {
        lose = () => reject(new Error("offline"));
      }),
    );
    await draft();
    await render(next);
    expect(field("receipt").value).toBe(next);
    await submit();
    await render("OR-2026-003");
    expect(field("receipt").value).toBe(next);
    await submit();
    await act(async () => lose());
    expect(document.activeElement?.getAttribute("role")).toBe("alert");
    expect(document.activeElement?.textContent).toContain(next);
    expect(store.createExpense).toHaveBeenCalledOnce();
  });

  it("keeps a known collision editable without silently renumbering it", async () => {
    store.createExpense.mockResolvedValueOnce({
      ok: false,
      error: { code: "conflict", message: "That receipt number is already in use." },
    });
    await draft();
    await submit();
    await render(next);
    expect(document.body.textContent).toContain("already in use");
    expect(field("receipt").value).toBe(receipt);
    expect(field("receipt").disabled).toBe(false);
    expect(field("description").value).toBe(expense.description);
    expect(refresh).toHaveBeenCalledOnce();
  });
});

it("rejects a malformed publish term and stops a late rollover before writing either ledger", async () => {
  const data = new FormData();
  data.set("receipt", receipt);
  data.set("expectedUpdatedAt", "v1");
  data.set("expectedTermId", "bad,term");
  expect(await publishExpenseAction(null, data)).toMatchObject({
    error: { code: "invalid_input" },
  });
  expect(store.publishExpense).not.toHaveBeenCalled();
  const sandbox = new SandboxAdminStore();
  const current = await sandbox.getCurrentTerm();
  const row = (await sandbox.listExpenses())[0]!;
  expect(await sandbox.getExpenseByReceipt(current.id, row.receipt)).toEqual(row);
  const ctx = {
    actor: "test",
    requestId: "test",
    expectedTermId: "old-term",
    expectedUpdatedAt: "v1",
  };
  expect(await sandbox.publishExpense(receipt, ctx)).toMatchObject({
    error: { code: "conflict", message: expect.stringMatching(/term/i) },
  });
  const live = new SupabaseAdminStore("https://expenses.invalid", "synthetic");
  const fetch = vi.fn().mockResolvedValue(
    Response.json([
      {
        id: "new-term",
        academic_year: "2026-2027",
        name: "First Semester",
        starts_on: "2026-08-01",
        ends_on: "2026-12-31",
        publication_status: "published",
        is_current: true,
        opening_cents: 0,
      },
    ]),
  );
  vi.stubGlobal("fetch", fetch);
  try {
    expect(await live.publishExpense(receipt, ctx)).toMatchObject({
      error: { code: "conflict", message: expect.stringMatching(/term/i) },
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0]![1].method).toBe("GET");
  } finally {
    vi.unstubAllGlobals();
  }
});

it("requires finance access and the reviewed term before checking a valid receipt", async () => {
  expect((await checkExpenseReceiptAction("bad", "term-a")).ok).toBe(false);
  access.mockResolvedValueOnce({ sections: [] });
  expect((await checkExpenseReceiptAction(receipt, "term-a")).ok).toBe(false);
  expect(access).toHaveBeenCalledOnce();
  expect((await checkExpenseReceiptAction(receipt, "term-b")).ok).toBe(false);
  expect(store.getExpenseByReceipt).not.toHaveBeenCalled();
});

it("reads only the exact term and receipt, including voids, and rejects ambiguous responses", async () => {
  const live = new SupabaseAdminStore("https://expenses.invalid", "synthetic");
  const row = {
    ...expense,
    term_id: "term-a",
    transacted_on: expense.transactedOn,
    amount_cents: 1000,
    posted_on: null,
    status: "Voided",
  };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json([row]))
    .mockResolvedValueOnce(Response.json([]));
  vi.stubGlobal("fetch", fetch);
  try {
    const read = () => live.getExpenseByReceipt("term-a", receipt);
    expect(await read()).toMatchObject({ receipt, status: "Voided" });
    const [url, init] = fetch.mock.calls[0]!;
    expect(init.method).toBe("GET");
    const params = new URL(url).searchParams;
    expect(params.get("term_id")).toBe("eq.term-a");
    expect(params.get("receipt")).toBe("eq." + receipt);
    expect(params.has("status")).toBe(false);
    expect(await read()).toBeNull();
    fetch.mockResolvedValueOnce(Response.json([], { status: 503 }));
    await expect(read()).rejects.toThrow();
    for (const data of [
      [{ ...row, term_id: "term-b" }],
      [{ ...row, receipt: next }],
      [row, row],
      [{}],
      {},
    ]) {
      fetch.mockResolvedValueOnce(Response.json(data));
      await expect(read()).rejects.toThrow();
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

it("treats a mismatched insert receipt or term as unconfirmed", async () => {
  const live = new SupabaseAdminStore("https://expenses.invalid", "synthetic");
  const replies = [{ receipt: next }, { term_id: "term-b" }];
  const fetch = vi.fn(async (input: string, init: RequestInit) => {
    if (init.method === "POST")
      return Response.json([{ ...JSON.parse(String(init.body)), ...replies.shift() }]);
    if (new URL(input).pathname.endsWith("/academic_terms"))
      return Response.json([
        {
          id: "term-a",
          academic_year: "2026-2027",
          name: "First Semester",
          starts_on: "2026-08-01",
          ends_on: "2026-12-31",
          publication_status: "published",
          is_current: true,
          opening_cents: 0,
        },
      ]);
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetch);
  try {
    const input = {
      receipt,
      description: expense.description,
      category: expense.category,
      transactedOn: expense.transactedOn,
      amountCents: 1000,
    };
    for (let i = 0; i < 2; i++) {
      expect(
        await live.createExpense(input, {
          actor: "test",
          requestId: "test",
          expectedTermId: "term-a",
        }),
      ).toMatchObject({ ok: false, error: { code: "upstream_error" } });
    }
    expect(replies).toHaveLength(0);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("publishes only the reviewed version and treats a mismatched PATCH reply as unconfirmed", async () => {
  const live = new SupabaseAdminStore("https://expenses.invalid", "synthetic");
  const ctx = {
    actor: "test",
    requestId: "test",
    expectedTermId: "term-a",
    expectedUpdatedAt: "v1",
  };
  const replies = [{ receipt: next }, { term_id: "term-b" }, { status: "Approved" }, {}];
  const writes: URLSearchParams[] = [];
  vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
    if (init.method === "GET")
      return Response.json([
        {
          id: "term-a",
          is_current: true,
          publication_status: "published",
          starts_on: "2026-08-01",
          ends_on: "2026-12-31",
        },
      ]);
    if (init.method !== "PATCH") throw new Error("Unexpected write");
    writes.push(new URL(input).searchParams);
    return Response.json([
      {
        ...expense,
        term_id: "term-a",
        transacted_on: expense.transactedOn,
        amount_cents: 1000,
        ...JSON.parse(String(init.body)),
        ...replies.shift(),
      },
    ]);
  });
  try {
    for (let i = 0; i < 3; i++) {
      expect(await live.publishExpense(receipt, ctx)).toMatchObject({
        ok: false,
        error: { code: "upstream_error" },
      });
    }
    expect(await live.publishExpense(receipt, ctx)).toMatchObject({
      ok: true,
      data: { status: "Published", receipt },
    });
    expect(writes).toHaveLength(4);
    for (const params of writes)
      expect(Object.fromEntries(params)).toMatchObject({
        receipt: "eq." + receipt,
        term_id: "eq.term-a",
        updated_at: "eq.v1",
        status: "eq.Approved",
      });
  } finally {
    vi.unstubAllGlobals();
  }
});
