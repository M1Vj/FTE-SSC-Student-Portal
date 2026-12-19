import { act, createElement, type ComponentProps } from "react";
import { expect, it, vi } from "vitest";
import AdminError from "../app/(admin)/admin/error";

vi.mock("next/navigation", () => ({ usePathname: () => "/admin/records" }));
vi.mock("@/components/admin/ui", () => ({
  Button: ({ children, onClick, type }: ComponentProps<"button">) =>
    createElement("button", { onClick, type }, children),
  ButtonLink: ({ children, href }: ComponentProps<"a">) => createElement("a", { href }, children),
}));

const jsdomModule = process.env.FTE_JSDOM_MODULE;
const notice = "This page couldn’t load. Try again or use the recovery link.";
const dialogs =
  '<dialog open id="dialog-one"><button id="initial-focus">First dialog action</button></dialog>' +
  '<dialog open id="dialog-two"><button>Second dialog action</button></dialog>';
const popover =
  '<div class="adm-popover__panel"><button id="initial-focus">Account menu item</button></div>';

type Fixture = {
  doc: Document;
  win: Window & typeof globalThis;
  status: HTMLElement;
  reset: () => void;
  retry: () => void;
  frames: Map<number, FrameRequestCallback>;
  flushFrame: () => void;
  replaceBoundary: () => void;
  originalFocus: HTMLElement | null;
};
async function withBoundary(
  overlay: string,
  check: (fixture: Fixture) => Promise<void>,
  resetOnly = false,
) {
  const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
  const dom = new JSDOM(
    '<h1 tabindex="-1" id="admin-page-title">Records</h1>' +
      '<button id="shell-action">Account</button>' +
      overlay +
      '<div id="route"></div>',
    { url: "https://example.invalid/admin/records" },
  );
  const win = dom.window as Window & typeof globalThis;
  const doc = win.document;
  const frames = new Map<number, FrameRequestCallback>();
  let frameId = 0;
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("MutationObserver", win.MutationObserver);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++frameId, callback);
    return frameId;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(doc.getElementById("route")!);
  const reset = vi.fn();
  const retry = vi.fn();
  const originalFocus = doc.getElementById("initial-focus");
  originalFocus?.focus();

  try {
    await act(async () =>
      root.render(
        createElement(AdminError, {
          error: new Error("Synthetic private error"),
          reset,
          retry: resetOnly ? undefined : retry,
        }),
      ),
    );
    const status = doc.querySelector<HTMLElement>("#route [role=status]")!;
    expect(status).not.toBeNull();
    await check({
      doc,
      win,
      status,
      reset,
      retry,
      frames,
      originalFocus,
      replaceBoundary: () => root.render(createElement("p", null, "Recovered route")),
      flushFrame: () => {
        const callbacks = [...frames.values()];
        frames.clear();
        for (const callback of callbacks) callback(0);
      },
    });
  } finally {
    await act(async () => root.unmount());
    win.close();
    vi.unstubAllGlobals();
  }
}

it.skipIf(!jsdomModule)(
  "admin error focuses its heading without a second announcement",
  async () => {
    await withBoundary("", async ({ doc, status }) => {
      expect(doc.activeElement).toBe(doc.getElementById("admin-error-title"));
      expect(status.textContent).toBe("");
    });
  },
);

it.skipIf(!jsdomModule)(
  "admin error preserves popover focus and uses neutral recovery wording",
  async () => {
    await withBoundary(popover, async ({ doc, status, originalFocus }) => {
      expect(doc.activeElement).toBe(originalFocus);
      expect(status.textContent).toBe(notice);
      const account = doc.getElementById("shell-action")!;
      doc.querySelector(".adm-popover__panel")!.remove();
      account.focus();
      expect(status.textContent).toBe(notice);
      expect(doc.activeElement).toBe(account);
    });
  },
);

it.skipIf(!jsdomModule)("admin recovery notice waits until the final dialog is gone", async () => {
  await withBoundary(dialogs, async ({ doc, status, originalFocus, frames, flushFrame }) => {
    expect(doc.activeElement).toBe(originalFocus);
    expect(status.textContent).toBe("");
    await act(async () => doc.getElementById("dialog-one")!.remove());
    flushFrame();
    expect(status.textContent).toBe("");
    await act(async () => doc.getElementById("dialog-two")!.remove());
    expect(frames.size).toBe(1);
    const account = doc.getElementById("shell-action")!;
    account.focus();
    flushFrame();
    expect(status.textContent).toBe(notice);
    expect(doc.querySelector("#route [role=status]")).toBe(status);
    expect(doc.activeElement).toBe(account);
  });
});

it.skipIf(!jsdomModule)(
  "admin recovery cancels a pending notice when the boundary unmounts",
  async () => {
    await withBoundary(dialogs, async ({ doc, status, frames, flushFrame, replaceBoundary }) => {
      await act(async () => {
        doc.getElementById("dialog-one")!.remove();
        doc.getElementById("dialog-two")!.remove();
      });
      expect(frames.size).toBe(1);
      await act(async () => replaceBoundary());
      expect(frames.size).toBe(0);
      flushFrame();
      expect(status.isConnected).toBe(false);
      expect(status.textContent).toBe("");
    });
  },
);

it.skipIf(!jsdomModule).each([
  { label: "fresh retry", resetOnly: false, routeChanged: false },
  { label: "legacy reset", resetOnly: true, routeChanged: false },
  { label: "route changed during retry", resetOnly: false, routeChanged: true },
])("admin recovery focus: $label", async ({ resetOnly, routeChanged }) => {
  await withBoundary(
    "",
    async ({ doc, win, retry, reset, flushFrame, replaceBoundary }) => {
      const button = doc.querySelector<HTMLButtonElement>("#route button")!;
      button.focus();
      await act(async () => button.click());
      expect(retry).toHaveBeenCalledTimes(resetOnly ? 0 : 1);
      expect(reset).toHaveBeenCalledTimes(resetOnly ? 1 : 0);
      if (routeChanged) win.history.pushState({}, "", "/admin/payments");
      await act(async () => replaceBoundary());
      flushFrame();
      expect(doc.activeElement).toBe(
        routeChanged ? doc.body : doc.getElementById("admin-page-title"),
      );
    },
    resetOnly,
  );
});

it.skipIf(!jsdomModule)("admin Reload requests one full page reload on activation", async () => {
  await withBoundary("", async ({ doc, win, retry, reset }) => {
    const button = [...doc.querySelectorAll<HTMLButtonElement>("#route button")].find(
      (candidate) => candidate.textContent === "Reload this page",
    )!;
    expect(button).toBeDefined();
    const reload = vi.fn();
    vi.stubGlobal("window", { location: { reload } });
    try {
      await act(async () => button.click());
    } finally {
      vi.stubGlobal("window", win);
    }
    expect(reload).toHaveBeenCalledExactlyOnceWith();
    expect(retry).not.toHaveBeenCalled();
    expect(reset).not.toHaveBeenCalled();
  });
});
