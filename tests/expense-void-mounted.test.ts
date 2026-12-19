import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminExpense } from "@/domain/admin-data";

// Run with an existing JSDOM installation; no browser, live server, or network.
// FTE_JSDOM_MODULE=/absolute/path/to/jsdom/lib/api.js pnpm exec vitest run tests/expense-void-mounted.test.ts
const jsdomModule = process.env.FTE_JSDOM_MODULE;
const state = vi.hoisted(() => ({
  action: vi.fn(),
  refresh: vi.fn(),
  notify: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: state.refresh }),
}));
vi.mock("@/server/admin/actions/expenses", () => ({
  voidExpenseAction: state.action,
  createExpenseAction: vi.fn(),
  publishExpenseAction: vi.fn(),
  updateExpenseAction: vi.fn(),
}));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<object>()),
  useToast: () => state.notify,
}));

const expense = {
  receipt: "OR-TEST-001",
  description: "Synthetic expense",
  amountCents: 100,
  status: "Published",
  updatedAt: "2026-11-09T00:00:00Z",
} as AdminExpense;
const reason = "  Synthetic reason with preserved spaces.  ";

describe.skipIf(!jsdomModule)("mounted expense void retry contract", () => {
  let dom: { window: Window & typeof globalThis };
  let root: Root | null = null;
  let container: HTMLDivElement;
  let createRoot: typeof import("react-dom/client").createRoot;
  let ExpenseVoidDialog: typeof import("@/components/admin/finances/expense-sheets").ExpenseVoidDialog;

  beforeAll(async () => {
    const { JSDOM } = (await import(/* @vite-ignore */ jsdomModule!)) as {
      JSDOM: new (html: string, options: { url: string }) => typeof dom;
    };
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://synthetic.invalid/",
    });
    for (const key of [
      "window",
      "document",
      "navigator",
      "HTMLElement",
      "HTMLInputElement",
      "HTMLTextAreaElement",
      "HTMLDialogElement",
      "Element",
      "Node",
      "Event",
      "MouseEvent",
      "KeyboardEvent",
    ] as const) {
      vi.stubGlobal(key, key === "window" ? dom.window : dom.window[key]);
    }
    vi.stubGlobal("getComputedStyle", dom.window.getComputedStyle.bind(dom.window));
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    // JSDOM lacks native modal APIs. App dismissal guards remain real.
    dom.window.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    dom.window.HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new dom.window.Event("close"));
    };
    // Import after DOM setup so React uses real textarea input event handling.
    ({ createRoot } = await import("react-dom/client"));
    ({ ExpenseVoidDialog } = await import("@/components/admin/finances/expense-sheets"));
  });
  beforeEach(() => {
    vi.resetAllMocks();
    container = document.createElement("div");
    document.body.appendChild(container);
  });
  afterEach(async () => {
    if (root) await act(async () => root!.unmount());
    root = null;
    container.remove();
  });
  afterAll(() => {
    dom.window.close();
    vi.unstubAllGlobals();
  });

  function field() {
    return container.querySelector("textarea")!;
  }
  function button(label: string) {
    const found = Array.from(container.querySelectorAll("button")).find((node) => {
      const copy = node.cloneNode(true) as HTMLButtonElement;
      copy.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove());
      return copy.textContent?.trim() === label;
    });
    if (!found) throw new Error(`Missing button: ${label}`);
    return found;
  }
  async function mount() {
    const onOpenChange = vi.fn();
    const onVoided = vi.fn();
    root = createRoot(container);
    await act(async () =>
      root!.render(
        createElement(ExpenseVoidDialog, {
          expense,
          open: true,
          onOpenChange,
          onVoided,
        }),
      ),
    );
    return { onOpenChange, onVoided };
  }
  async function type(value = reason) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, "value")!.set!.call(
        field(),
        value,
      );
      field().dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  }
  async function submit() {
    await act(async () => button("Void expense").click());
  }
  function assertRetained(message: string) {
    expect(field().value).toBe(reason);
    expect(field().getAttribute("aria-invalid")).toBe("true");
    const errorId = field().getAttribute("aria-describedby")!.split(" ").at(-1)!;
    expect(document.getElementById(errorId)?.textContent).toContain(message);
    expect(document.activeElement).toBe(field());
    expect(state.notify).not.toHaveBeenCalled();
    expect(state.refresh).not.toHaveBeenCalled();
  }

  it.each([
    {
      name: "version conflict",
      result: {
        ok: false,
        error: { message: "Reload the expense to review a newer version" },
      },
      message: "Reload the expense to review a newer version",
    },
    {
      name: "permission refusal",
      result: { ok: false, error: { message: "Permission denied" } },
      message: "Permission denied",
    },
    {
      name: "reason field refusal",
      result: {
        ok: false,
        error: {
          message: "Validation failed",
          fieldErrors: { reason: "Please make the reason specific" },
        },
      },
      message: "Please make the reason specific",
    },
  ])("retains the exact draft and focuses the field after $name", async ({ result, message }) => {
    state.action.mockResolvedValueOnce(result);
    const { onVoided, onOpenChange } = await mount();
    await type();
    await submit();
    assertRetained(message);
    expect(onVoided).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(state.action).toHaveBeenCalledTimes(1);
    const payload = state.action.mock.calls[0][1] as FormData;
    expect(payload.get("receipt")).toBe(expense.receipt);
    expect(payload.get("reason")).toBe(reason.trim());
    expect(payload.get("expectedUpdatedAt")).toBe(expense.updatedAt);
  });

  it("retains a network-uncertain draft until an explicit later confirmation succeeds", async () => {
    state.action.mockRejectedValueOnce(new Error("Synthetic transport failure"));
    const { onVoided } = await mount();
    await type();
    await submit();
    assertRetained("Reload to check its status before trying again");
    expect(onVoided).not.toHaveBeenCalled();
    // This later click tests guard recovery, not safe retry without status review.
    await act(async () => {
      await Promise.resolve();
    });
    expect(state.action).toHaveBeenCalledTimes(1);
    state.action.mockResolvedValueOnce({ ok: true, mode: "sandbox" });
    await submit();
    expect(state.action).toHaveBeenCalledTimes(2);
    expect(field().value).toBe("");
    expect(field().getAttribute("aria-invalid")).toBeNull();
    expect(onVoided).toHaveBeenCalledTimes(1);
    expect(state.refresh).toHaveBeenCalledTimes(1);
    expect(state.notify).toHaveBeenCalledTimes(1);
  });

  it("suppresses rapid clicks and blocks Cancel, Close, Escape and backdrop while pending", async () => {
    let resolve!: (value: unknown) => void;
    state.action.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const { onVoided, onOpenChange } = await mount();
    await type();
    await act(async () => {
      const confirm = button("Void expense");
      confirm.click();
      confirm.click();
      // Same render turn, before parent pending is committed.
      button("Cancel").click();
    });
    expect(state.action).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(field().value).toBe(reason);
    expect(button("Void expense").getAttribute("aria-disabled")).toBe("true");
    await act(async () => {
      button("Cancel").click();
      container.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
      const dialog = container.querySelector("dialog")!;
      dialog.dispatchEvent(new dom.window.Event("cancel", { bubbles: false, cancelable: true }));
      dialog.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onVoided).not.toHaveBeenCalled();
    expect(container.querySelector("dialog")!.open).toBe(true);
    await act(async () => resolve({ ok: false, error: { message: "Still not saved" } }));
    assertRetained("Still not saved");
    expect(button("Void expense").getAttribute("aria-disabled")).toBeNull();
    await act(async () => button("Cancel").click());
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("clears the draft only after confirmed server success", async () => {
    let resolve!: (value: unknown) => void;
    state.action.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const { onVoided } = await mount();
    await type();
    await submit();
    expect(field().value).toBe(reason);
    expect(onVoided).not.toHaveBeenCalled();
    await act(async () => resolve({ ok: true, mode: "sandbox" }));
    expect(field().value).toBe("");
    expect(field().getAttribute("aria-invalid")).toBeNull();
    expect(onVoided).toHaveBeenCalledTimes(1);
    expect(state.notify).toHaveBeenCalledTimes(1);
    expect(state.refresh).toHaveBeenCalledTimes(1);
  });

  it.each(["short", "x".repeat(201)])(
    "retains invalid local input and makes no server request",
    async (value) => {
      const { onVoided } = await mount();
      await type(value);
      await submit();
      expect(field().value).toBe(value);
      expect(document.activeElement).toBe(field());
      expect(field().getAttribute("aria-invalid")).toBe("true");
      expect(state.action).not.toHaveBeenCalled();
      expect(onVoided).not.toHaveBeenCalled();
    },
  );
});
