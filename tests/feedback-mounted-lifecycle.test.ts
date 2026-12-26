import { act, createElement } from "react";
import { FeedbackDialogTrigger } from "../app/(site)/(public)/feedback/feedback-client";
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
    vi.restoreAllMocks();
    vi.useRealTimers();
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
        await act(async () =>
          resolve(
            ok ? Response.json({ ok: true }, { status: 201 }) : new Response(null, { status: 503 }),
          ),
        );
      },
      reject: async () => {
        await act(async () => reject(new Error("Synthetic offline")));
      },
    };
  }
  it.each([
    new Response(null, { status: 200 }),
    new Response(null, { status: 201 }),
    new Response("{", { status: 201, headers: { "content-type": "application/json" } }),
    new Response('{"ok":true}', { status: 201, headers: { "content-type": "text/html" } }),
    Response.json({ ok: "true" }, { status: 201 }),
    Response.json({ ok: true, error: "private response" }, { status: 201 }),
    Response.json({ ok: true }, { status: 202 }),
  ])("keeps an ambiguous receipt in the same draft without replay %#", async (response) => {
    send.mockResolvedValueOnce(response);
    await mount();
    await type("Synthetic sender", "#feedbackName");
    await type("Private draft");
    await submit();
    expect(dialog().open).toBe(true);
    expect(status()).toContain("couldn't confirm");
    expect(status()).not.toContain("private response");
    expect(status()).toContain("Check with the council");
    await close();
    await open();
    expect(message().value).toBe("Private draft");
    expect(container.querySelector<HTMLInputElement>("#feedbackName")!.value).toBe(
      "Synthetic sender",
    );
    expect(container.querySelector('[type="submit"]')?.getAttribute("aria-describedby")).toBe(
      "feedbackRetry",
    );
    expect(container.querySelector("#feedbackRetry")?.textContent).toContain("duplicate");
    expect(send).toHaveBeenCalledOnce();
    expect(state.toast).not.toHaveBeenCalled();
  });

  it("accepts the retry journey's explicit JSON 200 receipt", async () => {
    send.mockResolvedValueOnce(Response.json({ ok: true }, { status: 200 }));
    await mount();
    await type("Synthetic feedback");
    await submit();
    expect(dialog().open).toBe(false);
    expect(message().value).toBe("");
    expect(state.toast).toHaveBeenCalledExactlyOnceWith("Your feedback was sent to the council.");
  });

  it("keeps delivery uncertain after a later rate limit expires", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    send
      .mockRejectedValueOnce(Error("lost reply"))
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "1" } }));
    await mount();
    await type("Private draft");
    await submit();
    await submit();
    expect(status()).toContain("1 second");
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(status()).toContain("may have arrived");
    expect(status()).not.toContain("try sending again");
    expect(message().value).toBe("Private draft");
    expect(send).toHaveBeenCalledTimes(2);
  });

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
    send.mockResolvedValueOnce(
      new Response("private response", { status: 429, headers: { "Retry-After": "60" } }),
    );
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
    expect(status()).toContain("service is unavailable");
    expect(status()).toContain("couldn't confirm");
    expect(status()).not.toContain("Too many attempts");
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
    expect(status()).toBe("Your feedback was sent to the council.");
    await type("Brand new draft");
    await act(async () => {
      dialog().dispatchEvent(new dom.window.Event("close"));
    });
    expect(message().value).toBe("Brand new draft");
  });
  it.each([
    ["3300", "55 minutes"],
    ["61", "a minute and 1 second"],
    ["18", "18 seconds"],
    ["invalid", "try again later"],
    [null, "try again later"],
  ] as const)("uses only valid server delay hints (%s)", async (delay, hint) => {
    send.mockResolvedValueOnce(
      new Response("private response", {
        status: 429,
        headers: delay ? { "Retry-After": delay } : {},
      }),
    );
    await mount();
    await type("Draft");
    await submit();
    expect(status()?.toLowerCase()).toContain(hint);
    expect(status()).not.toContain("private response");
    expect(message().value).toBe("Draft");
  });

  it("expires a delay without replaying or overwriting a newer result", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const limited = () => new Response(null, { status: 429, headers: { "Retry-After": "1" } });
    send.mockResolvedValueOnce(limited()).mockResolvedValueOnce(limited());
    await mount();
    await type("Private draft");
    await submit();
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(status()).toContain("try sending again now");
    expect(send).toHaveBeenCalledOnce();
    await submit();
    send.mockResolvedValueOnce(Response.json({ ok: true }, { status: 201 }));
    await submit();
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(status()).toBe("Your feedback was sent to the council.");
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("warns on cancellable same-document Back and keeps anonymous drafts out of storage", async () => {
    const navigation = new dom.window.EventTarget();
    Object.defineProperty(window, "navigation", { configurable: true, value: navigation });
    const back = (hashChange = false) =>
      navigation.dispatchEvent(
        Object.assign(new dom.window.Event("navigate", { cancelable: true }), {
          navigationType: "traverse",
          destination: { sameDocument: true },
          hashChange,
        }),
      );
    try {
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      await mount();
      expect(back()).toBe(true);
      await click("#anonymousFeedback");
      await type("Anonymous draft");
      await close();
      expect(back()).toBe(false);
      expect(back(true)).toBe(true);
      confirm.mockReturnValue(true);
      expect(back()).toBe(true);
      expect(confirm).toHaveBeenCalledTimes(2);
      expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
      await open();
      expect(message().value).toBe("Anonymous draft");
      await type("");
      expect(back()).toBe(true);
      expect(confirm).toHaveBeenCalledTimes(2);
    } finally {
      Reflect.deleteProperty(window, "navigation");
    }
  });

  it("guards a closed draft and pending outcome on portal navigation, then releases on success", async () => {
    const request = pending();
    await mount();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const link = document.createElement("a");
    container.appendChild(link);
    const navigate = (href: string, metaKey = false) => {
      link.href = href;
      const event = new dom.window.MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        metaKey,
      });
      link.addEventListener("click", (e) => e.preventDefault(), { once: true });
      const reached = vi.fn();
      link.addEventListener("click", reached, { once: true });
      link.dispatchEvent(event);
      return reached.mock.calls.length;
    };
    await type("Confidential draft");
    await close();
    expect(navigate("/projects")).toBe(0);
    expect(navigate("#officers")).toBe(1);
    expect(navigate("/projects", true)).toBe(1);
    expect(confirm).toHaveBeenCalledOnce();
    await open();
    await submit();
    await type("");
    await close();
    expect(navigate("/projects")).toBe(0);
    expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining("delivery"));
    await request.resolve(true);
    expect(navigate("/projects")).toBe(1);
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
  });

  it("keeps the page receipt after a toast and opens Contact separately with only the term", async () => {
    root = createRoot(container);
    await act(async () =>
      root!.render(
        createElement(
          "div",
          null,
          createElement(FeedbackDialogTrigger, { termQuery: "?term=archived" }),
          createElement(FeedbackDialog, { hideTrigger: true }),
        ),
      ),
    );
    const trigger = '[data-testid="feedback-page-open-dialog"]';
    await click(trigger);
    await type("Confidential draft");
    send.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await submit();
    const help = dialog().querySelector("a")!;
    expect(help.getAttribute("href")).toBe("/contact?term=archived");
    expect(help.target).toBe("_blank");
    expect(help.rel).toContain("noreferrer");
    await close();
    const receipt = () => container.querySelector("#feedback-page-status")?.textContent;
    expect(receipt()).toContain("service is unavailable");
    expect(receipt()).not.toContain("Confidential");
    await click(trigger);
    send.mockResolvedValueOnce(Response.json({ ok: true }, { status: 201 }));
    await submit();
    expect(dialog().open).toBe(false);
    expect(receipt()).toBe("Your feedback was sent to the council.");
    expect(document.activeElement).toBe(container.querySelector(trigger));
    await click(trigger);
    await type("Next draft");
    expect(receipt()).toBeFalsy();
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
