import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => state.toast }));
// Exercise actual dialog/request/draft logic; animation timing is a separate browser gate.
vi.mock("@/components/public/morph-dialog", () => ({
  morphPublicDialog: (_dialog: unknown, _trigger: unknown, _open: boolean, done?: () => void) =>
    done?.(),
  disposePublicDialogMotion: vi.fn(),
  usePublicPickerMotion: vi.fn(),
}));
const jsdomModule = process.env.FTE_JSDOM_MODULE;
// Opt in to an existing JSDOM installation. No browser or live feedback endpoint is used.
describe.skipIf(!jsdomModule)("mounted public feedback request lifecycle", () => {
  let dom: { window: Window & typeof globalThis };
  let root: Root | null = null;
  let container: HTMLDivElement;
  let createRoot: typeof import("react-dom/client").createRoot;
  let FeedbackDialog: typeof import("@/components/public/feedback-dialog").FeedbackDialog;
  let send: ReturnType<typeof vi.fn<typeof fetch>>;
  beforeAll(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://synthetic.invalid",
    });
    for (const key of [
      "window",
      "document",
      "navigator",
      "HTMLElement",
      "HTMLDialogElement",
      "HTMLFormElement",
      "HTMLInputElement",
      "HTMLTextAreaElement",
      "Event",
      "MouseEvent",
      "KeyboardEvent",
    ] as const)
      vi.stubGlobal(key, key === "window" ? dom.window : dom.window[key]);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    dom.window.matchMedia = () =>
      ({
        matches: false,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList;
    dom.window.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    dom.window.HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new dom.window.Event("close"));
    };
    ({ createRoot } = await import("react-dom/client"));
    ({ FeedbackDialog } = await import("@/components/public/feedback-dialog"));
  });
  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement("div");
    document.body.appendChild(container);
    send = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", send);
    dom.window.HTMLFormElement.prototype.reportValidity = () => true;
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
  const dialog = () => container.querySelector("dialog")!;
  const message = () => container.querySelector<HTMLTextAreaElement>("#feedbackMessage")!;
  const status = () => container.querySelector('[role="status"]')!.textContent;
  async function click(selector: string) {
    await act(async () => container.querySelector<HTMLElement>(selector)!.click());
  }
  async function open() {
    await click('[aria-label="Suggestions & feedback"]');
  }
  async function close() {
    await click('[aria-label="Close"]');
  }
  async function mount() {
    root = createRoot(container);
    await act(async () => root!.render(createElement(FeedbackDialog)));
    await open();
  }
  async function type(value: string, id = "#feedbackMessage") {
    await act(async () => {
      const field = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(id)!;
      const proto =
        field.tagName === "TEXTAREA"
          ? dom.window.HTMLTextAreaElement.prototype
          : dom.window.HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(field, value);
      field.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  }
  async function submit() {
    await act(async () => {
      container
        .querySelector("form")!
        .dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    });
  }
  function pending() {
    let resolve!: (value: Response) => void, reject!: (value: Error) => void;
    send.mockReturnValueOnce(
      new Promise((yes, no) => {
        resolve = yes;
        reject = no;
      }),
    );
    return {
      resolve: async (ok: boolean) => {
        await act(async () => resolve(new Response(null, { status: ok ? 200 : 503 })));
      },
      reject: async () => {
        await act(async () => reject(new Error("Synthetic offline")));
      },
    };
  }
  it("keeps one POST guarded through rapid submits and closing/reopening", async () => {
    const request = pending();
    await mount();
    await type("Original synthetic feedback");
    await submit();
    await submit();
    await close();
    await open();
    await submit();
    expect(send).toHaveBeenCalledTimes(1);
    expect(container.querySelector<HTMLButtonElement>('[type="submit"]')!.disabled).toBe(true);
    await request.resolve(true);
    expect(dialog().open).toBe(true);
    expect(message().value).toBe("");
    expect(status()).toContain("Your feedback was sent to the council.");
    expect(state.toast).not.toHaveBeenCalled();
  });
  it.each([false, true])(
    "preserves an edited draft after earlier success, reopened=%s",
    async (reopen) => {
      const request = pending();
      await mount();
      await type("Original synthetic feedback");
      await submit();
      if (reopen) {
        await close();
        await open();
      }
      await type("Newer unsent feedback");
      await type("Synthetic New Name", "#feedbackName");
      await request.resolve(true);
      expect(dialog().open).toBe(true);
      expect(message().value).toBe("Newer unsent feedback");
      expect(container.querySelector<HTMLInputElement>("#feedbackName")!.value).toBe(
        "Synthetic New Name",
      );
      expect(status()).toContain("This edited draft has not been sent.");
      expect(state.toast).not.toHaveBeenCalled();
      const payload = JSON.parse(send.mock.calls[0][1]!.body as string);
      expect(payload.message).toBe("Original synthetic feedback");
      expect(payload.name).toBe("");
      expect(send).toHaveBeenCalledTimes(1);
    },
  );
  it.each(["http", "network"])(
    "retains the current draft after %s failure without automatic replay",
    async (failure) => {
      const request = pending();
      await mount();
      await type("Submitted feedback");
      await submit();
      await type("Edited pending feedback");
      if (failure === "http") await request.resolve(false);
      else await request.reject();
      expect(dialog().open).toBe(true);
      expect(message().value).toBe("Edited pending feedback");
      expect(status()).toContain("couldn't confirm");
      expect(send).toHaveBeenCalledTimes(1);
      expect(state.toast).not.toHaveBeenCalled();
      const next = pending();
      await submit();
      expect(send).toHaveBeenCalledTimes(2);
      await next.resolve(false);
      expect(message().value).toBe("Edited pending feedback");
    },
  );
  it("keeps the draft after a 429 and clears retry guidance on a different failure", async () => {
    send.mockResolvedValueOnce(new Response("private response", { status: 429 }));
    await mount();
    await type("Synthetic feedback");
    await submit();
    expect(status()).toBe(
      "Too many attempts. Wait a minute before trying again. Your draft is still here.",
    );
    expect(message().value).toBe("Synthetic feedback");
    expect(send).toHaveBeenCalledTimes(1);
    expect(container.querySelector<HTMLButtonElement>('[type="submit"]')!.disabled).toBe(false);

    send.mockResolvedValueOnce(new Response("429 Too many attempts", { status: 503 }));
    await type("Edited after rate limit");
    await submit();
    expect(status()).toBe("We couldn't confirm your message was sent. Your draft is still here.");
    expect(message().value).toBe("Edited after rate limit");
    expect(send).toHaveBeenCalledTimes(2);
    expect(state.toast).not.toHaveBeenCalled();
  });
  it("resets and closes only the unchanged successful draft and restores the opener", async () => {
    const request = pending();
    await mount();
    const opener = container.querySelector<HTMLButtonElement>(
      '[aria-label="Suggestions & feedback"]',
    )!;
    await type("Submitted feedback");
    await submit();
    await request.resolve(true);
    expect(dialog().open).toBe(false);
    expect(message().value).toBe("");
    expect(state.toast).toHaveBeenCalledExactlyOnceWith("Your feedback was sent to the council.");
    expect(document.activeElement).toBe(opener);
    await open();
    await type("Brand new draft");
    await act(async () => {
      dialog().dispatchEvent(new dom.window.Event("close"));
    });
    expect(message().value).toBe("Brand new draft");
  });
  it("clears the previous sent confirmation when a new unsent draft is edited", async () => {
    const request = pending();
    await mount();
    await type("Submitted feedback");
    await submit();
    await close();
    await open();
    await request.resolve(true);
    expect(status()).toContain("Your feedback was sent to the council.");
    await type("A completely new unsent draft");
    expect(message().value).toBe("A completely new unsent draft");
    expect(status()).toBe("");
    expect(send).toHaveBeenCalledTimes(1);
    expect(state.toast).not.toHaveBeenCalled();
  });

  it("ignores a late completion after unmount", async () => {
    const request = pending();
    await mount();
    await type("Submitted feedback");
    await submit();
    await act(async () => root!.unmount());
    root = null;
    await request.resolve(true);
    expect(container.textContent).toBe("");
    expect(state.toast).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("does not send an invalid form", async () => {
    await mount();
    dom.window.HTMLFormElement.prototype.reportValidity = () => false;
    await submit();
    expect(send).not.toHaveBeenCalled();
  });
});
