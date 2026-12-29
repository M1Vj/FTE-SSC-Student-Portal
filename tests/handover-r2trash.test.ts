import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TrashItem } from "@/server/admin/trash-types";

const api = vi.hoisted(() => ({
  router: { refresh: vi.fn() },
  prepare: vi.fn(),
  empty: vi.fn(),
  list: vi.fn(),
  notify: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ ...api.router }) }));
vi.mock("@/server/admin/actions/trash", () => ({
  prepareEmptyTrashAction: api.prepare,
  emptyTrashAction: api.empty,
  listTrash: api.list,
  restoreTrashAction: vi.fn(),
  purgeTrashAction: vi.fn(),
}));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui")>()),
  usePageTitle: vi.fn(),
  useToast: () => api.notify,
  useAnnounce: () => vi.fn(),
}));

const item = {
  id: "trash-1",
  label: "Budget",
  kind: "project",
  reason: "Duplicate entry",
  actor: "Admin",
  deletedAt: "2026-12-01T00:00:00Z",
  expiresAt: "2099-12-08T00:12:34Z",
  termId: "old",
  termLabel: "Fall",
  status: "trashed",
} as TrashItem;
const batch = {
  confirmationId: "original",
  itemIds: [item.id],
  itemCount: 1,
  totalEligible: 1,
  hasMore: false,
  expiresAt: "2099-12-01T00:15:00Z",
};
const jsdomModule = process.env.FTE_JSDOM_MODULE;
let root: Root;
let dom: { window: Window & typeof globalThis };

function button(label: string) {
  const scope = document.querySelector("dialog[open]") ?? document;
  const found = [...scope.querySelectorAll("button")].find((b) => b.textContent === label);
  if (!found) throw new Error("Missing button " + label);
  return found;
}
async function click(label: string) {
  await act(async () => button(label).click());
}
async function typeEmpty() {
  const input = document.querySelector<HTMLInputElement>("dialog input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "EMPTY",
    );
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
}
async function render(initialItems: TrashItem[] | null) {
  const { TrashClient } = await import("@/components/admin/trash/trash-client");
  await act(async () => root.render(createElement(TrashClient, { initialItems })));
}

describe.skipIf(!jsdomModule)("Empty Trash and pagination", () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    dom = new JSDOM("<!doctype html><div class='admin-shell'><main></main></div>", {
      url: "https://example.invalid/admin/trash",
      pretendToBeVisual: true,
    });
    for (const key of [
      "window",
      "document",
      "HTMLElement",
      "HTMLInputElement",
      "Node",
      "Element",
      "navigator",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "getComputedStyle",
    ] as const)
      vi.stubGlobal(key, dom.window[key]);
    vi.stubGlobal("self", window);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    window.matchMedia = vi.fn(
      () =>
        ({
          matches: false,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }) as unknown as MediaQueryList,
    );
    window.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    window.HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    const { createRoot } = await import("react-dom/client");
    root = createRoot(document.querySelector("main")!);
    api.prepare.mockResolvedValue({ ok: true, data: batch });
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    vi.unstubAllGlobals();
  });

  it.each(["lost response", "incomplete cleanup"])(
    "retries only the original batch after %s",
    async (failure) => {
      if (failure === "lost response") api.empty.mockRejectedValueOnce(new Error("private detail"));
      else
        api.empty.mockResolvedValueOnce({
          ok: false,
          error: { code: "upstream_error", mutationApplied: true, message: "Cleanup incomplete." },
        });
      api.empty.mockResolvedValueOnce({ ok: true, data: { purgedIds: [item.id], keptPaths: [] } });
      await render([item]);
      await click("Empty Trash");
      expect(button("Empty Trash").disabled).toBe(true);
      api.prepare.mockResolvedValue({
        ok: true,
        data: { ...batch, confirmationId: "wrong-batch" },
      });
      await typeEmpty();
      await click("Empty Trash");
      expect(document.body.textContent).not.toContain("private detail");
      await render([{ ...item, id: "later", label: "New arrival" }]);
      expect(button("Retry this batch").disabled).toBe(true);
      await typeEmpty();
      await click("Retry this batch");
      expect(api.prepare).toHaveBeenCalledTimes(1);
      expect(api.empty.mock.calls).toEqual([["original"], ["original"]]);
      expect(document.querySelector("dialog[open]")).toBeNull();
      expect(document.body.textContent).toContain("New arrival");
      expect(api.notify.mock.calls[0][0]).not.toContain("Trash emptied");
    },
  );

  it("requires a fresh review and typed confirmation after a changed set", async () => {
    api.empty.mockResolvedValueOnce({
      ok: false,
      error: { code: "conflict", message: "Trash changed." },
    });
    await render([item]);
    await click("Empty Trash");
    await typeEmpty();
    await click("Empty Trash");
    api.prepare.mockResolvedValueOnce({ ok: true, data: { ...batch, confirmationId: "updated" } });
    await click("Review updated list");
    expect(api.prepare).toHaveBeenCalledTimes(2);
    expect(button("Empty Trash").disabled).toBe(true);
    expect(api.empty.mock.calls).toEqual([["original"]]);
  });

  it("retains the receipt on close and a failed refresh even after the initial deadline", async () => {
    api.empty.mockResolvedValueOnce({
      ok: false,
      error: { code: "upstream_error", message: "Unconfirmed." },
    });
    api.empty.mockResolvedValueOnce({ ok: true, data: { purgedIds: [item.id], keptPaths: [] } });
    await render([item]);
    await click("Empty Trash");
    await typeEmpty();
    await click("Empty Trash");
    await render(null);
    await click("Cancel");
    await click("Review last batch");
    expect(button("Retry this batch").disabled).toBe(true);
    await typeEmpty();
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse(batch.expiresAt) + 1);
    try {
      await click("Retry this batch");
    } finally {
      clock.mockRestore();
    }
    expect(api.prepare).toHaveBeenCalledTimes(1);
    expect(api.empty.mock.calls).toEqual([["original"], ["original"]]);
  });

  it("requires review if an unsubmitted confirmation expires", async () => {
    api.prepare.mockResolvedValueOnce({
      ok: true,
      data: { ...batch, expiresAt: "2001-01-01T00:00:00Z" },
    });
    await render([item]);
    await click("Empty Trash");
    await typeEmpty();
    await click("Empty Trash");
    expect(api.empty).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("expired");
    expect(button("Review updated list").disabled).toBe(false);
  });

  it("blocks confirmation when a newly prepared ID cannot be identified", async () => {
    api.prepare.mockResolvedValueOnce({ ok: true, data: { ...batch, itemIds: ["missing"] } });
    api.list.mockResolvedValueOnce([item]);
    await render([item]);
    await click("Empty Trash");
    expect(api.list).toHaveBeenCalledWith({ limit: 200 });
    expect(button("Empty Trash").disabled).toBe(true);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      "could not be verified",
    );
    expect(api.empty).not.toHaveBeenCalled();
  });

  it("never submits twice while waiting and keeps a mismatched receipt unverified", async () => {
    let resolve!: (value: unknown) => void;
    api.empty.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    await render([item]);
    await click("Empty Trash");
    await typeEmpty();
    const form = document.querySelector("dialog form")!;
    await act(async () => {
      form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(api.empty).toHaveBeenCalledTimes(1);
    expect(button("Cancel").disabled).toBe(true);
    await act(async () => resolve({ ok: true, data: { purgedIds: ["different"] } }));
    expect(api.notify).not.toHaveBeenCalled();
    expect(button("Retry this batch").disabled).toBe(true);
  });

  it("shows exact Manila deadlines, readable reasons and only confirmed batch identities", async () => {
    await render([item, { ...item, id: "later", label: "New arrival" }]);
    expect(document.querySelector("time")?.dateTime).toBe(item.expiresAt);
    expect(document.querySelector("time")?.textContent).toMatch(/2099.*8:12:34.*Manila/);
    expect(document.querySelector("li details")?.textContent).toContain(item.reason);
    await click("Empty Trash");
    const dialog = document.querySelector("dialog[open]")!;
    expect(dialog.querySelector("time")?.dateTime).toBe(batch.expiresAt);
    expect(dialog.textContent).toContain("Budget");
    expect(dialog.textContent).toContain(item.id);
    expect(dialog.textContent).not.toContain("New arrival");
    expect(dialog.textContent).toContain("unshared");
  });

  it("disables Restore at the deadline between minute ticks", async () => {
    const deadline = Date.parse(item.expiresAt);
    const clock = vi.spyOn(Date, "now").mockReturnValue(deadline - 1234);
    const timers = vi.spyOn(window, "setTimeout");
    try {
      await render([item]);
      expect(button("Restore").disabled).toBe(false);
      const callback = timers.mock.calls.find(([, delay]) => delay === 1234)?.[0];
      if (typeof callback !== "function") throw new Error("Missing deadline timer");
      clock.mockReturnValue(deadline);
      await act(async () => {
        callback();
      });
      expect(button("Restore").disabled).toBe(true);
    } finally {
      timers.mockRestore();
      clock.mockRestore();
    }
  });

  it("reviews a new arrival by its confirmed ID even when the old list has the same label", async () => {
    api.prepare.mockResolvedValueOnce({
      ok: true,
      data: { ...batch, itemIds: ["arrival"], hasMore: true, totalEligible: 2 },
    });
    api.list.mockResolvedValueOnce([{ ...item, id: "arrival", termLabel: "Spring" }, item]);
    await render([item]);
    await click("Empty Trash");
    const preview = document.querySelector("dialog details")!;
    expect(preview.textContent).toContain("Spring");
    expect(preview.textContent).toContain("arrival");
    expect(preview.textContent).not.toContain("Fall");
    expect(document.querySelector("dialog")?.textContent).toContain("separate review");
  });

  it("restarts from the first page if removal shifts a previously unseen item across the boundary", async () => {
    const rows = Array.from({ length: 202 }, (_, i) => ({
      ...item,
      id: String(i),
      label: "Row " + i,
    }));
    await render(rows.slice(0, 200));
    rows.shift();
    api.list.mockImplementation(({ offset, limit }) => rows.slice(offset, offset + limit));
    await click("Load more items");
    expect(document.body.textContent).toContain("Row 200");
    expect(document.body.textContent).not.toContain("Row 0");
    await click("Load more items");
    expect(document.body.textContent).toContain("Row 201");
    expect(document.querySelectorAll("li h2")).toHaveLength(201);
  });
});
