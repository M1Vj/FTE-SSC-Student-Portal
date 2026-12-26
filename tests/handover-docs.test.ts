import { act, createElement, StrictMode, useState } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  buildRecordsHref,
  createRecordHistoryPager,
  parseRecordTypes,
  recordsPageHref,
} from "@/components/admin/records/records-helpers";
import { documentItemsForView, type LibraryDocument } from "@/components/public/documents-library";
import { formatPublicDate } from "@/lib/public-format";
import { readRawMultiParam } from "@/components/admin/finances/finances-lib";

const actions = vi.hoisted(() => ({
  create: vi.fn(),
  createRecord: vi.fn(),
  checkRecord: vi.fn(),
  checkExpense: vi.fn(),
  publish: vi.fn(),
  update: vi.fn(),
  history: vi.fn(),
  refresh: vi.fn(),
  notify: vi.fn(),
}));
vi.mock("server-only", () => ({}));
const identity = vi.hoisted(() => ({ accountId: "officer:synthetic@example.test" }));
vi.mock("@/components/admin/ui/admin-identity", async (original) => ({
  ...(await original<object>()),
  useAdminIdentity: () => identity,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: actions.refresh }) }));
vi.mock("@/server/admin/actions/records", () => ({
  createRecordAction: actions.createRecord,
  checkRecordCreationAction: actions.checkRecord,
  updateRecordAction: vi.fn(),
}));
vi.mock("@/server/admin/actions/expenses", () => ({
  createExpenseAction: actions.create,
  checkExpenseReceiptAction: actions.checkExpense,
  publishExpenseAction: actions.publish,
  updateExpenseAction: actions.update,
  voidExpenseAction: vi.fn(),
}));
vi.mock("@/server/admin/actions/public-funds", () => ({ savePublicFundsAction: vi.fn() }));
vi.mock("@/server/admin/actions/history", () => ({
  loadEntityHistoryPageAction: actions.history,
  loadEntityHistoryAction: vi.fn().mockResolvedValue({ ok: true, data: [] }),
}));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<object>()),
  useToast: () => actions.notify,
}));

it("keeps custom types with commas, percent signs and unrelated URL state through pagination", () => {
  const known = ["Minutes", "Travel, meals", "Tax 5%", "Travel", "meals"];
  const types = known.slice(0, 3);
  expect(parseRecordTypes("Travel, meals", types)).toEqual(["Travel, meals"]);
  const query = new URL(buildRecordsHref({ types }), "https://example.invalid").searchParams;
  expect(parseRecordTypes(query.get("type"), known)).toEqual(types);
  const href = recordsPageHref(new URLSearchParams("term=old&id=1"), { types, page: 2 });
  const next = new URL(href, "https://example.invalid").searchParams;
  expect(parseRecordTypes(next.get("type"), known)).toEqual(types);
  expect([next.get("term"), next.get("id"), next.get("page")]).toEqual(["old", "1", "2"]);
});

it("ignores the previous history snapshot when a record is reopened during a slow load", async () => {
  let finish!: (events: string[]) => void;
  const old = new Promise<string[]>((resolve) => {
    finish = resolve;
  });
  const fresh = Array.from({ length: 13 }, (_, index) => "new-" + index);
  const load = vi.fn().mockReturnValueOnce(old).mockResolvedValue(fresh);
  const pager = createRecordHistoryPager<string>(load);
  const previous = pager();
  pager.reset();
  expect((await pager()).events).toEqual(fresh.slice(0, 10));
  finish(["old"]);
  await previous;
  expect((await pager()).events).toEqual(fresh.slice(10));
  expect(load).toHaveBeenCalledTimes(2);
});

it("keeps comma-containing finance categories intact alongside repeated filter keys", () => {
  const params = new URLSearchParams();
  params.append("category", "Travel, meals");
  params.append("category", "Training");
  expect(readRawMultiParam(params, "category", ["Travel, meals", "Training", "Travel"])).toEqual([
    "Travel, meals",
    "Training",
  ]);
});

it("matches historical labels and the dates shown on financial evidence without crossing scopes", () => {
  const item: LibraryDocument = {
    id: "OR-1",
    title: "Bus fare",
    prefix: "receipts",
    kind: "finance",
    type: "Transport",
    storedType: "Travel",
    date: "2026-08-09",
    transacted: "2026-07-31",
    status: "Published",
  };
  for (const query of ["Travel", "Transport", formatPublicDate(item.date), "2026-07-31"]) {
    expect(documentItemsForView([item], query, "financial-records")).toEqual([item]);
    expect(documentItemsForView([item], query, "reports")).toEqual([]);
  }
  expect(documentItemsForView([{ ...item, storedType: "Minutes" }], "", "minutes")).toEqual([]);
});

const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("officer handover and document recovery", () => {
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
  const button = (name: string) =>
    Array.from(document.querySelectorAll("button")).find((item) => item.textContent === name)!;
  const doubleClick = (name: string) =>
    act(async () => {
      const target = button(name);
      target.click();
      target.click();
    });

  async function recordDraft(key = 1, id = "term-a") {
    const { RecordFormDialog } = await import("@/components/admin/records/record-form-dialog");
    const saved = vi.fn();
    await act(async () =>
      root.render(
        createElement(RecordFormDialog, {
          key,
          open: true,
          record: null,
          term: { id, label: id },
          types: ["Minutes"],
          today: "2026-10-01",
          onSaved: saved,
          onOpenChange: vi.fn(),
        }),
      ),
    );
    await vi.waitFor(() =>
      expect(document.body.textContent).not.toContain("Checking for a previous save"),
    );
    return saved;
  }

  it("closes Add record after one successful create under StrictMode", async () => {
    const { RecordFormDialog } = await import("@/components/admin/records/record-form-dialog");
    const saved = vi.fn();
    function AddRecord() {
      const [open, setOpen] = useState(true);
      return open
        ? createElement(RecordFormDialog, {
            open,
            record: null,
            term: { id: "term-a", label: "First semester" },
            types: ["Minutes"],
            today: "2026-10-01",
            onOpenChange: setOpen,
            onSaved: () => {
              saved();
              setOpen(false);
            },
          })
        : null;
    }

    actions.createRecord.mockResolvedValueOnce({
      ok: true,
      mode: "live",
      data: { id: "REC-saved" },
    });
    mount();
    await act(async () => root.render(createElement(StrictMode, null, createElement(AddRecord))));
    await vi.waitFor(() => expect(button("Save record").disabled).toBe(false));
    await fill("#record-title", "Committee minutes");
    await act(async () => button("Save record").click());
    expect(actions.createRecord).toHaveBeenCalledOnce();
    expect(actions.checkRecord).not.toHaveBeenCalled();
    expect(saved).toHaveBeenCalledOnce();
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(window.sessionStorage.length).toBe(0);
    expect(actions.notify).toHaveBeenCalledExactlyOnceWith("Saved", { tone: "success" });
  });

  it.each(["thrown", "upstream"])(
    "requires an exact read after a record save error (%s)",
    async (kind) => {
      if (kind === "thrown") actions.createRecord.mockRejectedValueOnce(new Error("lost"));
      else
        actions.createRecord.mockResolvedValueOnce({
          ok: false,
          error: { code: "upstream_error", message: "Unknown" },
        });
      actions.checkRecord
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValueOnce({ ok: true, mode: "live", data: null });
      mount();
      await recordDraft();
      await fill("#record-title", "Committee supplies");
      await doubleClick("Save record");
      const submit = () =>
        act(async () => document.querySelector<HTMLFormElement>("#record-form")!.requestSubmit());
      await submit();
      expect(actions.createRecord).toHaveBeenCalledOnce();
      const first = actions.createRecord.mock.calls[0]![1] as FormData;
      const sent = [...first];
      expect(Object.fromEntries(sent)).toMatchObject({
        title: "Committee supplies",
        docDate: "2026-10-01",
        type: "Minutes",
        expectedTermId: "term-a",
      });
      expect(first.get("creationKey")).toMatch(/^[0-9a-f-]{36}$/);
      expect(window.sessionStorage.length).toBe(1);
      expect(JSON.parse(window.sessionStorage.getItem(window.sessionStorage.key(0)!)!)).toEqual({
        key: first.get("creationKey"),
        termId: "term-a",
      });
      expect(JSON.stringify(window.sessionStorage)).not.toMatch(/Committee|Minutes|@/);
      const saved = await recordDraft(1, "term-a");
      expect(document.querySelector<HTMLInputElement>("#record-title")!.disabled).toBe(true);
      expect(document.body.textContent).toMatch(/could not confirm|could not be confirmed/i);
      await doubleClick("Check save");
      await submit();
      expect(actions.createRecord).toHaveBeenCalledOnce();
      expect(actions.checkRecord).toHaveBeenCalledOnce();
      await doubleClick("Check save");
      expect(actions.checkRecord).toHaveBeenCalledTimes(2);
      expect([...actions.checkRecord.mock.calls[1]![0]]).toEqual(sent);
      expect(actions.createRecord).toHaveBeenCalledOnce();
      expect(saved).not.toHaveBeenCalled();
      actions.createRecord.mockResolvedValueOnce({
        ok: false,
        error: { code: "conflict", message: "Late conflict" },
      });
      await doubleClick("Retry save");
      await submit();
      expect(actions.createRecord).toHaveBeenCalledTimes(2);
      expect([...actions.createRecord.mock.calls[1]![1]]).toEqual(sent);
      expect(button("Check save")).toBeDefined();
      expect(document.body.textContent).toContain("did not confirm the original save");
      expect(saved).not.toHaveBeenCalled();
    },
  );

  it("focuses the active recovery notice after a no-match check and after clearing", async () => {
    actions.createRecord.mockRejectedValueOnce(new Error("lost"));
    const absent = { ok: true, mode: "live" as const, data: null };
    actions.checkRecord.mockResolvedValueOnce(absent).mockResolvedValueOnce(absent);
    mount();
    const saved = await recordDraft();
    await fill("#record-title", "Original minutes");
    await doubleClick("Save record");
    await recordDraft(2);
    await fill("#record-title", "Original minutes");
    await doubleClick("Check save");

    const dialog = document.querySelector<HTMLDialogElement>("dialog[open]");
    const reviewStatus = document.querySelector<HTMLParagraphElement>('p[role="status"]');
    expect(dialog).not.toBeNull();
    expect(reviewStatus?.textContent).toContain("No matching save was found");
    expect(dialog?.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(reviewStatus);
    const reviewed = document.querySelector<HTMLInputElement>("#record-reviewed")!;
    expect(reviewed.checked).toBe(false);
    expect(button("Recheck and clear reminder").disabled).toBe(true);

    await act(async () => reviewed.click());
    await doubleClick("Recheck and clear reminder");
    await vi.waitFor(() => expect(document.body.textContent).toContain("Reminder cleared"));
    const clearedStatus = document.querySelector<HTMLParagraphElement>('p[role="status"]');
    expect(clearedStatus?.textContent).toContain("Reminder cleared");
    expect(dialog?.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(clearedStatus);
    expect(actions.createRecord).toHaveBeenCalledOnce();
    expect(actions.checkRecord).toHaveBeenCalledTimes(2);
    expect(saved).not.toHaveBeenCalled();
    expect(window.sessionStorage.length).toBe(0);
  });

  it.each(["absent", "late", "offline"])(
    "rechecks only the reviewed original record attempt after reload (%s)",
    async (outcome) => {
      actions.createRecord.mockRejectedValueOnce(new Error("lost"));
      const absent = { ok: true, mode: "live", data: null };
      actions.checkRecord
        .mockResolvedValueOnce(absent)
        .mockResolvedValueOnce(absent)
        .mockResolvedValueOnce(absent);
      mount();
      await recordDraft();
      await fill("#record-title", "Original minutes");
      await doubleClick("Save record");
      const original = actions.createRecord.mock.calls[0]![1] as FormData;
      const saved = await recordDraft(2);
      await fill("#record-title", "Original minutes");
      await doubleClick("Check save");
      await doubleClick("Check save");
      expect(window.sessionStorage.length).toBe(1);
      const review = () => document.querySelector<HTMLInputElement>("#record-reviewed");
      expect(button("Recheck and clear reminder")?.disabled).toBe(true);
      await act(async () => review()!.click());
      await fill("#record-title", "Original minutes corrected");
      expect(button("Recheck and clear reminder")).toBeUndefined();
      await fill("#record-title", "Original minutes");
      await doubleClick("Check save");
      expect(review()?.checked).toBe(false);
      await act(async () => review()!.click());
      if (outcome === "absent") actions.checkRecord.mockResolvedValueOnce(absent);
      if (outcome === "late")
        actions.checkRecord.mockResolvedValueOnce({
          ok: true,
          mode: "live",
          data: { id: "REC-found" },
        });
      if (outcome === "offline") actions.checkRecord.mockRejectedValueOnce(new Error("offline"));
      await doubleClick("Recheck and clear reminder");
      expect(actions.checkRecord).toHaveBeenCalledTimes(4);
      for (const [data] of actions.checkRecord.mock.calls) expect([...data]).toEqual([...original]);
      expect(actions.createRecord).toHaveBeenCalledOnce();
      expect(saved).toHaveBeenCalledTimes(outcome === "late" ? 1 : 0);
      expect(window.sessionStorage.length).toBe(outcome === "offline" ? 1 : 0);
      if (outcome === "offline") expect(button("Check save")).toBeDefined();
      if (outcome === "absent") {
        expect(document.body.textContent).toContain("Reminder cleared");
        await recordDraft(3);
        expect(button("Save record")).toBeDefined();
      }
    },
  );

  it("withdraws a reviewed record check when the term or signed-in officer changes", async () => {
    const owner = identity.accountId;
    try {
      actions.createRecord.mockRejectedValueOnce(new Error("lost"));
      actions.checkRecord.mockResolvedValueOnce({ ok: true, mode: "live", data: null });
      mount();
      await recordDraft();
      await fill("#record-title", "Private minutes");
      await doubleClick("Save record");
      await recordDraft(2);
      await fill("#record-title", "Private minutes");
      await doubleClick("Check save");
      await act(async () => document.querySelector<HTMLInputElement>("#record-reviewed")!.click());
      await recordDraft(2, "term-b");
      expect(button("Recheck and clear reminder")).toBeUndefined();
      expect(button("Check save")).toBeDefined();
      let finish!: () => void;
      actions.checkRecord.mockReturnValueOnce(
        new Promise((resolve) => {
          finish = () => resolve({ ok: true, mode: "live", data: { id: "REC-found" } });
        }),
      );
      await doubleClick("Check save");
      identity.accountId = "officer:other";
      await recordDraft(2, "term-b");
      await act(async () => finish());
      expect(button("Check save")).toBeUndefined();
      expect(document.querySelector<HTMLInputElement>("#record-title")!.value).toBe("");
      expect(document.body.textContent).not.toContain("term-a");
      expect(window.sessionStorage.length).toBe(1);
      expect(actions.createRecord).toHaveBeenCalledOnce();
    } finally {
      identity.accountId = owner;
    }
  });

  async function reviewedReminder() {
    actions.createRecord.mockRejectedValueOnce(new Error("lost"));
    actions.checkRecord.mockResolvedValueOnce({ ok: true, mode: "live", data: null });
    mount();
    await recordDraft();
    await fill("#record-title", "A minutes");
    await doubleClick("Save record");
    await recordDraft(2);
    await fill("#record-title", "A minutes");
    await doubleClick("Check save");
    const reviewed = document.querySelector<HTMLInputElement>("#record-reviewed")!;
    await act(async () => reviewed.click());
    expect(reviewed.checked).toBe(true);
    return JSON.stringify(window.sessionStorage);
  }

  it("withdraws consent without discarding the draft when term A returns after B", async () => {
    const reminder = await reviewedReminder();
    const title = document.querySelector<HTMLInputElement>("#record-title")!;
    await recordDraft(2, "term-b");
    expect(button("Recheck and clear reminder")).toBeUndefined();
    await recordDraft(2, "term-a");
    expect(document.querySelector("#record-title")).toBe(title);
    expect(title.value).toBe("A minutes");
    expect(document.querySelector<HTMLInputElement>("#record-reviewed")?.checked).toBe(false);
    expect(button("Recheck and clear reminder").disabled).toBe(true);
    expect(JSON.stringify(window.sessionStorage)).toBe(reminder);
  });

  it.each(["term", "officer", "same-term refresh"])(
    "binds a pending reminder recheck to its context (%s)",
    async (change) => {
      const owner = identity.accountId;
      const reminder = await reviewedReminder();
      const title = document.querySelector<HTMLInputElement>("#record-title")!;
      let finish!: () => void;
      actions.checkRecord.mockReturnValueOnce(
        new Promise((resolve) => {
          finish = () => resolve({ ok: true, mode: "live", data: null });
        }),
      );
      await doubleClick("Recheck and clear reminder");
      expect(actions.checkRecord).toHaveBeenCalledTimes(2);
      expect(actions.checkRecord.mock.calls[1]![0]).toBe(actions.checkRecord.mock.calls[0]![0]);
      try {
        if (change === "officer") identity.accountId = "officer:other";
        if (change !== "same-term refresh") await recordDraft(2, "term-b");
        if (change === "officer") {
          expect(document.querySelector<HTMLInputElement>("#record-title")!.value).toBe("");
          expect(button("Check save")).toBeUndefined();
        }
      } finally {
        identity.accountId = owner;
      }
      const saved = await recordDraft(2, "term-a");
      if (change === "same-term refresh") {
        // Fresh props for the same officer, term and form key preserve the pending review.
        expect(document.querySelector("#record-title")).toBe(title);
        expect(title.value).toBe("A minutes");
        expect(JSON.stringify(window.sessionStorage)).toBe(reminder);
      }
      await act(async () => finish());
      expect(saved).not.toHaveBeenCalled();
      expect(actions.createRecord).toHaveBeenCalledOnce();
      if (change === "same-term refresh") {
        expect(window.sessionStorage.length).toBe(0);
        expect(document.body.textContent).toContain("Reminder cleared");
        return;
      }
      expect(JSON.stringify(window.sessionStorage)).toBe(reminder);
      expect(button("Recheck and clear reminder")).toBeUndefined();
      expect(button("Check save").disabled).toBe(false);
      if (change === "term") {
        expect(document.querySelector<HTMLInputElement>("#record-title")!.value).toBe("A minutes");
        actions.checkRecord.mockResolvedValueOnce({
          ok: true,
          mode: "live",
          data: { id: "REC-found" },
        });
        await doubleClick("Check save");
        expect(saved).toHaveBeenCalledOnce();
        expect(window.sessionStorage.length).toBe(0);
      }
    },
  );

  it("requires a fresh check when the term changes during a frozen draft lookup", async () => {
    actions.createRecord.mockRejectedValueOnce(new Error("lost"));
    let finish!: () => void;
    actions.checkRecord.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = () => resolve({ ok: true, mode: "live", data: null });
      }),
    );
    mount();
    await recordDraft();
    await fill("#record-title", "A minutes");
    await doubleClick("Save record");
    await doubleClick("Check save");
    await recordDraft(1, "term-b");
    const saved = await recordDraft(1, "term-a");
    await act(async () => finish());
    expect(button("Retry save")).toBeUndefined();
    expect(button("Check save").disabled).toBe(false);
    expect(document.querySelector<HTMLInputElement>("#record-title")!.value).toBe("A minutes");
    expect(window.sessionStorage.length).toBe(1);
    actions.checkRecord.mockResolvedValueOnce({ ok: true, mode: "live", data: { id: "found" } });
    await doubleClick("Check save");
    expect(actions.createRecord).toHaveBeenCalledOnce();
    expect(actions.checkRecord.mock.calls[1]![0]).toBe(actions.createRecord.mock.calls[0]![1]);
    expect(saved).toHaveBeenCalledOnce();
    expect(window.sessionStorage.length).toBe(0);
  });

  it("keeps an officer's reminder if the original create resolves after switching accounts", async () => {
    const owner = identity.accountId;
    let finish!: () => void;
    actions.createRecord.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = () => resolve({ ok: true, mode: "live", data: { id: "late" } });
      }),
    );
    mount();
    await recordDraft();
    await fill("#record-title", "A minutes");
    await doubleClick("Save record");
    const reminder = JSON.stringify(window.sessionStorage);
    expect(window.sessionStorage.length).toBe(1);
    try {
      identity.accountId = "officer:other";
      await recordDraft();
      expect(button("Check save")).toBeUndefined();
      expect(document.querySelector<HTMLInputElement>("#record-title")!.value).toBe("");
    } finally {
      identity.accountId = owner;
    }
    const saved = await recordDraft();
    await act(async () => finish());
    expect(JSON.stringify(window.sessionStorage)).toBe(reminder);
    expect(button("Check save")).toBeDefined();
    expect(saved).not.toHaveBeenCalled();
  });

  it("checks a pending UUID after remount without a second insert and clears it on confirmation", async () => {
    actions.createRecord.mockRejectedValueOnce(new Error("response lost"));
    mount();
    await recordDraft();
    await fill("#record-title", "Committee supplies");
    await doubleClick("Save record");
    const saved = await recordDraft(2);
    await fill("#record-title", "Committee supplies");
    actions.checkRecord.mockResolvedValueOnce({
      ok: true,
      mode: "live",
      data: { id: "REC-found" },
    });
    await act(async () => document.querySelector<HTMLFormElement>("#record-form")!.requestSubmit());
    expect(actions.createRecord).toHaveBeenCalledOnce();
    expect(actions.checkRecord).toHaveBeenCalledOnce();
    expect([...actions.checkRecord.mock.calls[0]![0]]).toEqual([
      ...actions.createRecord.mock.calls[0]![1],
    ]);
    expect(saved).toHaveBeenCalledOnce();
    expect(window.sessionStorage.length).toBe(0);
  });

  it("checks the original submission in place when tab storage is disabled", async () => {
    const storage = vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new Error("blocked");
    });
    try {
      mount();
      const saved = await recordDraft();
      actions.createRecord.mockRejectedValueOnce(new Error("lost"));
      actions.checkRecord.mockResolvedValueOnce({
        ok: true,
        mode: "live",
        data: { id: "REC-confirmed" },
      });
      await fill("#record-title", "Original draft");
      await doubleClick("Save record");
      await doubleClick("Check save");
      expect(actions.createRecord).toHaveBeenCalledOnce();
      expect(actions.checkRecord.mock.calls[0]![0]).toBe(actions.createRecord.mock.calls[0]![1]);
      expect(saved).toHaveBeenCalledOnce();
    } finally {
      storage.mockRestore();
    }
  });
  it("keeps a record attempt through a valid typo, discard and term rollover", async () => {
    actions.createRecord.mockRejectedValueOnce(new Error("lost"));
    mount();
    await recordDraft();
    await fill("#record-title", "Original draft");
    await doubleClick("Save record");
    const original = actions.createRecord.mock.calls[0]![1] as FormData;
    const saved = await recordDraft(2);
    expect(document.body.textContent).not.toContain("Original draft");
    await fill("#record-title", "Original drat");
    actions.checkRecord.mockResolvedValueOnce({
      ok: false,
      error: { code: "conflict", message: "Review Records." },
    });
    await doubleClick("Check save");
    expect(saved).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLInputElement>("#record-title")!.disabled).toBe(false);
    await act(async () => button("Cancel").click());
    expect(document.body.textContent).toContain("may already be saved");
    await act(async () => button("Discard").click());
    expect(window.sessionStorage.length).toBe(1);
    const confirmed = await recordDraft(3, "term-b");
    expect(document.body.textContent).toContain("term-a");
    expect(button("Save record")).toBeUndefined();
    await fill("#record-title", "Original drat");
    actions.checkRecord.mockResolvedValueOnce({
      ok: false,
      error: { code: "conflict", message: "Review Records." },
    });
    await doubleClick("Check save");
    await fill("#record-title", "Original draft");
    actions.checkRecord.mockResolvedValueOnce({
      ok: true,
      mode: "live",
      data: { id: "REC-found" },
    });
    await doubleClick("Check save");
    expect(actions.checkRecord).toHaveBeenCalledTimes(3);
    for (const [data] of actions.checkRecord.mock.calls) {
      expect(data.get("creationKey")).toBe(original.get("creationKey"));
      expect(data.get("expectedTermId")).toBe("term-a");
    }
    expect([...actions.checkRecord.mock.calls[2]![0]]).toEqual([...original]);
    expect(confirmed).toHaveBeenCalledOnce();
    expect(actions.createRecord).toHaveBeenCalledOnce();
    expect(window.sessionStorage.length).toBe(0);
  });

  const purchase = {
    receipt: "OR-2026-456",
    description: "Paper",
    category: "Operations",
    amountCents: 100,
    status: "Approved" as const,
    transactedOn: "2026-10-01",
    postedOn: null,
    voidedAt: null,
    voidReason: null,
    updatedAt: "v1",
  };
  async function expenseDetail(termId = "term-a", updatedAt = "v1") {
    const { ExpenseDetailDialog } = await import("@/components/admin/finances/expense-sheets");
    const close = vi.fn();
    await act(async () =>
      root.render(
        createElement(ExpenseDetailDialog, {
          expense: { ...purchase, updatedAt },
          termId,
          projectTitle: null,
          categories: ["Operations"],
          allowCorrections: false,
          onClose: close,
          onEdit: vi.fn(),
          onVoidRequest: vi.fn(),
        }),
      ),
    );
    return close;
  }
  it.each(["thrown", "upstream"])(
    "checks standalone publication before another write (%s)",
    async (kind) => {
      actions.checkExpense.mockRejectedValueOnce(new Error("first read offline"));
      if (kind === "thrown") actions.publish.mockRejectedValueOnce(new Error("lost"));
      else
        actions.publish.mockResolvedValueOnce({
          ok: false,
          error: { code: "upstream_error", message: "unknown" },
        });
      mount();
      const close = await expenseDetail();
      await act(async () => button("Publish").click());
      await doubleClick("Publish");
      expect(actions.publish).toHaveBeenCalledOnce();
      expect(document.body.textContent).toMatch(/could not be confirmed/i);
      expect(document.body.textContent).toMatch(/check.*receipt/i);
      expect(document.body.textContent).not.toMatch(/try again/i);
      expect(button("Publish")?.disabled ?? true).toBe(true);
      const sent = actions.publish.mock.calls[0]![1] as FormData;
      expect(Object.fromEntries(sent)).toEqual({
        receipt: purchase.receipt,
        expectedUpdatedAt: "v1",
        expectedTermId: "term-a",
      });
      expect(close).not.toHaveBeenCalled();
      expect(actions.notify).not.toHaveBeenCalled();
      actions.checkExpense.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({
        ok: true,
        data: { ...purchase, status: "Published", updatedAt: "v2" },
      });
      await doubleClick("Check receipt");
      expect(actions.checkExpense).toHaveBeenCalledTimes(2);
      expect(button("Publish")?.disabled ?? true).toBe(true);
      await doubleClick("Check receipt");
      expect(actions.checkExpense).toHaveBeenLastCalledWith(purchase.receipt, "term-a");
      expect(actions.publish).toHaveBeenCalledOnce();
      expect(document.body.textContent).toMatch(/already published/i);
      expect(button("Publish")?.disabled ?? true).toBe(true);
    },
  );
  it.each([
    null,
    { ...purchase, updatedAt: "v2" },
    { ...purchase, status: "Voided" },
    { ...purchase, receipt: "OR-2026-457" },
  ])("does not republish a missing, changed or mismatched receipt (%#)", async (data) => {
    actions.publish.mockRejectedValueOnce(new Error("lost"));
    actions.checkExpense.mockResolvedValueOnce({ ok: true, data });
    mount();
    await expenseDetail();
    await act(async () => button("Publish").click());
    await doubleClick("Publish");
    expect(button("Publish")).toBeUndefined();
    expect(button("Close and reload")).toBeDefined();
    expect(actions.publish).toHaveBeenCalledOnce();
    expect(actions.notify).not.toHaveBeenCalled();
  });
  it("retries an unchanged, checked Approved receipt only by explicit request", async () => {
    actions.publish.mockRejectedValueOnce(new Error("lost")).mockResolvedValueOnce({
      ok: true,
      mode: "live",
      data: { ...purchase, status: "Published" },
    });
    actions.checkExpense.mockResolvedValueOnce({ ok: true, data: purchase });
    mount();
    const close = await expenseDetail();
    await act(async () => button("Publish").click());
    await doubleClick("Publish");
    expect(actions.checkExpense).toHaveBeenCalledOnce();
    expect(document.body.textContent).toContain("could not be completed");
    expect(actions.publish).toHaveBeenCalledOnce();
    await doubleClick("Publish");
    expect(actions.publish).toHaveBeenCalledTimes(2);
    expect([...actions.publish.mock.calls[1]![1]]).toEqual([...actions.publish.mock.calls[0]![1]]);
    expect(close).toHaveBeenCalledOnce();
  });
  it.each([
    ["term-b", "v1"],
    ["term-a", "v2"],
  ])("never retargets a publication confirmation after refresh to %s / %s", async (term, stamp) => {
    mount();
    await expenseDetail();
    await act(async () => button("Publish").click());
    await expenseDetail(term, stamp);
    await act(async () => button("Publish")?.click());
    expect(actions.publish).not.toHaveBeenCalled();
  });
  it.each(["expense", "record"])(
    "keeps an open %s draft on its reviewed term after refresh",
    async (kind) => {
      const { ExpenseFormDialog } = await import("@/components/admin/finances/expense-sheets");
      const { RecordFormDialog } = await import("@/components/admin/records/record-form-dialog");
      const action = kind === "expense" ? actions.create : actions.createRecord;
      const message = "The academic term changed. Nothing was saved.";
      action.mockResolvedValueOnce({ ok: false, error: { code: "conflict", message } });
      const close = vi.fn();
      const saved = vi.fn();
      mount();
      const render = (term: { id: string; label: string }, key = 1) => {
        const props = { key, term, open: true, onOpenChange: close, today: "2026-12-01" };
        return act(async () =>
          root.render(
            kind === "expense"
              ? createElement(ExpenseFormDialog, {
                  ...props,
                  mode: { kind: "log" },
                  expense: null,
                  suggestedReceipt: "OR-2026-001",
                  categories: ["Operations"],
                })
              : createElement(RecordFormDialog, {
                  ...props,
                  record: null,
                  types: ["Minutes"],
                  onSaved: saved,
                }),
          ),
        );
      };
      const original = { id: "term-a", label: "First semester" };
      const next = { id: "term-b", label: "Second semester" };
      await render(original);
      await vi.waitFor(() =>
        expect(document.body.textContent).not.toContain("Checking for a previous save"),
      );
      const field = kind === "expense" ? "#fin-expense-description" : "#record-title";
      await fill(field, "Committee supplies");
      if (kind === "expense") {
        await fill("#fin-expense-category", "Operations");
        await fill("#fin-expense-amount", "10");
      }
      await render(next);
      expect(document.body.textContent).toContain(original.label);
      expect(document.body.textContent).not.toContain(next.label);
      await act(async () => document.querySelector<HTMLFormElement>("form")!.requestSubmit());
      expect(action).toHaveBeenCalledOnce();
      expect(action.mock.calls[0][1].getAll("expectedTermId")).toEqual([original.id]);
      expect(document.body.textContent).toContain(message);
      expect(document.querySelector<HTMLInputElement>(field)!.value).toBe("Committee supplies");
      expect(close).not.toHaveBeenCalled();
      expect(saved).not.toHaveBeenCalled();
      expect(actions.publish).not.toHaveBeenCalled();
      await render(next, 2);
      await vi.waitFor(() =>
        expect(document.body.textContent).not.toContain("Checking for a previous save"),
      );
      expect(document.body.textContent).toContain(next.label);
      expect(document.querySelector<HTMLInputElement>(field)!.value).toBe("");
    },
  );
  it("keeps the officer's edit and accepts concurrent changes only after explicit review", async () => {
    const { ExpenseFormDialog } = await import("@/components/admin/finances/expense-sheets");
    const original = {
      receipt: "OR-2026-001",
      updatedAt: "v1",
      description: "Old description",
      amountCents: 100,
      category: "Operations",
      status: "Approved" as const,
      transactedOn: "2026-08-01",
      postedOn: null,
      voidedAt: null,
      voidReason: null,
    };
    actions.update.mockResolvedValue({
      ok: false,
      error: { code: "conflict", message: "Reload and review." },
    });
    mount();
    const render = (expense: typeof original) =>
      act(async () =>
        root.render(
          createElement(ExpenseFormDialog, {
            open: true,
            mode: { kind: "edit", receipt: original.receipt },
            expense,
            suggestedReceipt: null,
            today: "2026-12-01",
            categories: ["Operations"],
            onOpenChange: vi.fn(),
          }),
        ),
      );
    await render(original);
    await fill("#fin-expense-description", "My revision");
    const submit = () =>
      act(async () =>
        document.querySelector<HTMLFormElement>("#fin-expense-form")!.requestSubmit(),
      );
    await submit();
    await render({ ...original, updatedAt: "v2", amountCents: 525, description: "Their revision" });
    expect(document.querySelector<HTMLInputElement>("#fin-expense-amount")!.value).toBe("1.00");
    const review = Array.from(document.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Use reviewed version"),
    );
    await act(async () => review!.click());
    await submit();
    const form = actions.update.mock.calls[1][1] as FormData;
    expect(form.get("amount")).toBe("5.25");
    expect(form.get("description")).toBe("My revision");
    expect(form.get("expectedUpdatedAt")).toBe("v2");
  });
  it("can retry a failed PDF check in place without navigating away from the record", async () => {
    const { DocumentViewerDialog } = await import("@/components/public/document-viewer-dialog");
    const check = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(
        new Response(null, { headers: { "Content-Type": "application/pdf" } }),
      );
    vi.stubGlobal("fetch", check);
    mount();
    await act(async () =>
      root.render(
        createElement(DocumentViewerDialog, {
          document: { id: "A", title: "Notes", filePath: "/documents/notes.pdf" },
          open: true,
          onOpenChange: vi.fn(),
        }),
      ),
    );
    expect(document.body.textContent).toContain("Preview unavailable");
    const retry = Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent === "Retry preview",
    );
    expect(retry).toBeDefined();
    await act(async () => retry!.click());
    expect(check).toHaveBeenCalledTimes(2);
    expect(check).toHaveBeenLastCalledWith(
      "/documents/notes.pdf",
      expect.objectContaining({ method: "HEAD", redirect: "error" }),
    );
    expect(document.body.textContent).not.toContain("Preview unavailable");
    expect(document.querySelector("a[download]")?.getAttribute("href")).toBe(
      "/documents/notes.pdf",
    );
  });
  it.each(["offline", "rejected"])(
    "never presents another create action after logging succeeds and publishing fails (%s)",
    async (failure) => {
      const { ExpenseFormDialog } = await import("@/components/admin/finances/expense-sheets");
      actions.create.mockResolvedValue({
        ok: true,
        data: { receipt: "OR-2026-001", updatedAt: "v1" },
      });
      if (failure === "offline") actions.publish.mockRejectedValueOnce(new Error("offline"));
      else
        actions.publish.mockResolvedValueOnce({
          ok: false,
          error: { message: "Permission changed." },
        });
      mount();
      const close = vi.fn();
      await act(async () =>
        root.render(
          createElement(ExpenseFormDialog, {
            open: true,
            mode: { kind: "log" },
            expense: null,
            suggestedReceipt: "OR-2026-001",
            today: "2026-12-01",
            categories: ["Operations"],
            onOpenChange: close,
          }),
        ),
      );
      await vi.waitFor(() =>
        expect(document.body.textContent).not.toContain("Checking for a previous save"),
      );
      await fill("#fin-expense-description", "Paper supplies");
      await fill("#fin-expense-category", "Operations");
      await fill("#fin-expense-amount", "10");
      await act(async () =>
        document.querySelector<HTMLInputElement>("#fin-expense-publish")!.click(),
      );
      await act(async () =>
        document.querySelector<HTMLFormElement>("#fin-expense-form")!.requestSubmit(),
      );
      expect(actions.create).toHaveBeenCalledOnce();
      expect(actions.publish).toHaveBeenCalledOnce();
      expect(document.body.textContent).toContain("OR-2026-001");
      expect(document.querySelector("#fin-expense-form")).toBeNull();
      expect(close).not.toHaveBeenCalled();
      const done = Array.from(document.querySelectorAll("button")).find(
        (button) => button.textContent === "Close",
      );
      await act(async () => done!.click());
      expect(close).toHaveBeenCalledWith(false);
      expect(actions.refresh).toHaveBeenCalledOnce();
      expect(actions.create).toHaveBeenCalledOnce();
    },
  );
  it("reflects a same-term funds refresh without overwriting a dirty editor", async () => {
    const { PublicFundsPanel } = await import("@/components/admin/finances/public-funds-panel");
    mount();
    const render = (openingCents: number) =>
      act(async () =>
        root.render(
          createElement(PublicFundsPanel, {
            termLabel: "Historical term",
            funds: {
              termId: "term",
              updatedAt: String(openingCents),
              openingCents,
              inflowCents: 0,
              committedCents: 0,
              spentOverrideCents: null,
              spentNote: null,
              publishedSpentCents: 0,
            },
          }),
        ),
      );
    await render(100);
    await render(200);
    await act(async () =>
      document.querySelector<HTMLButtonElement>("button[aria-expanded]")!.click(),
    );
    const opening = () => document.querySelector<HTMLInputElement>('input[name="openingCents"]')!;
    expect(opening().value).toBe("2.00");
    await fill('input[name="openingCents"]', "3.50");
    await render(400);
    expect(opening().value).toBe("3.50");
    expect(document.querySelector<HTMLInputElement>('input[name="updatedAt"]')!.value).toBe("200");
    expect(document.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
  });
  it("retries older expense events with the same server cursor and retains the first page", async () => {
    const { ExpenseDetailDialog } = await import("@/components/admin/finances/expense-sheets");
    const event = {
      id: "first",
      label: "First event",
      actor: "Officer",
      at: "2026-11-01T00:00:00Z",
    };
    actions.history
      .mockResolvedValueOnce({
        ok: true,
        data: { events: [event], hasOlder: true, cursor: "cursor-1" },
      })
      .mockResolvedValueOnce({ ok: false, error: { message: "Unavailable" } })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          events: [{ ...event, id: "next", label: "Older change" }],
          hasOlder: false,
          cursor: null,
        },
      });
    mount();
    await act(async () =>
      root.render(
        createElement(ExpenseDetailDialog, {
          expense: {
            receipt: "OR-2026-123",
            description: "Paper supplies",
            category: "Operations",
            amountCents: 100,
            status: "Published",
            transactedOn: "2026-11-01",
            postedOn: "2026-11-01",
            voidedAt: null,
            voidReason: null,
          },
          projectTitle: null,
          categories: ["Operations"],
          allowCorrections: false,
          onClose: vi.fn(),
          onEdit: vi.fn(),
          onVoidRequest: vi.fn(),
        }),
      ),
    );
    const click = (label: string) =>
      act(async () =>
        Array.from(document.querySelectorAll("button"))
          .find((b) => b.textContent === label)!
          .click(),
      );
    await click("History");
    expect(document.body.textContent).toContain("First event");
    await click("Older events");
    expect(document.body.textContent).toContain("First event");
    await click("Retry older events");
    expect(document.body.textContent).toContain("Older change");
    expect(actions.history.mock.calls.map((args) => args[3])).toEqual([
      undefined,
      "cursor-1",
      "cursor-1",
    ]);
  });
  it.each(["pointerdown", "wheel", "PageDown"])(
    "cancels pending category travel before the list moves on %s",
    async (input) => {
      const { FundsOverview } = await import("@/components/public/funds-overview");
      const { CURRENT_PUBLICATION, PUBLIC_TERMS } = await import("@/domain/public-board-fixture");
      const { publicPublication } = await import("@/domain/amount-masking");
      const media = window.matchMedia;
      window.matchMedia = () =>
        ({
          matches: false,
          addEventListener() {},
          removeEventListener() {},
        }) as unknown as MediaQueryList;
      const frames = new Map<number, FrameRequestCallback>();
      let id = 0;
      const request = (callback: FrameRequestCallback) => {
        frames.set(++id, callback);
        return id;
      };
      const cancel = (frame: number) => {
        frames.delete(frame);
      };
      const flush = () =>
        act(async () => {
          const pending = Array.from(frames.values());
          frames.clear();
          for (const callback of pending) callback(performance.now());
        });
      vi.stubGlobal("requestAnimationFrame", request);
      vi.stubGlobal("cancelAnimationFrame", cancel);
      window.requestAnimationFrame = request;
      window.cancelAnimationFrame = cancel;
      mount();
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div id="documents"><div class="public-documents-list-region"><button class="record-row linked">Receipt</button></div></div>',
      );
      const linked = document.querySelector<HTMLButtonElement>(".linked")!;
      const list = linked.parentElement!;
      list.scrollTop = 100;
      await act(async () =>
        root.render(
          createElement(FundsOverview, {
            publication: publicPublication(CURRENT_PUBLICATION, "off"),
            term: { ...PUBLIC_TERMS[0], isCurrent: true },
          }),
        ),
      );
      await flush();
      const category = document.querySelector<HTMLButtonElement>(
        ".folder-toggle[data-funds-category]",
      )!;
      category.focus();
      await act(async () => category.click());
      await flush();
      await flush();
      await flush();
      expect(document.querySelector(".funds-travel-lock.active")).toBeNull();
      expect(list.scrollTop).toBe(100);
      expect(document.activeElement).toBe(category);
      await act(async () =>
        document.querySelector<HTMLInputElement>('#funds input[type="checkbox"]')!.click(),
      );
      await act(async () => category.click());
      expect(document.querySelector(".funds-travel-lock.active")).not.toBeNull();
      expect(document.activeElement).toBe(category);
      expect(document.querySelector(".funds-travel-status")!.hasAttribute("tabindex")).toBe(false);
      await act(async () => {
        if (input === "PageDown")
          window.dispatchEvent(new KeyboardEvent("keydown", { key: input }));
        else linked.dispatchEvent(new Event(input, { bubbles: true }));
        if (input === "pointerdown") linked.focus();
      });
      await flush();
      await flush();
      await flush();
      expect(list.scrollTop).toBe(100);
      expect(document.activeElement).toBe(input === "pointerdown" ? linked : category);
      expect(document.querySelector(".funds-travel-lock.active")).toBeNull();
      window.matchMedia = media;
    },
  );
});
