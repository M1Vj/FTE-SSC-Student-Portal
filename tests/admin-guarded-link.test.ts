import { act, createElement, type ComponentProps, type MouseEvent } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const routerState = vi.hoisted(() => ({
  pushed: [] as string[],
  replaced: [] as string[],
  router: {
    push(href: string) {
      routerState.pushed.push(href);
    },
    replace(href: string) {
      routerState.replaced.push(href);
    },
    refresh() {},
  },
}));

function isModifiedClick(event: MouseEvent<HTMLAnchorElement>) {
  const target = event.currentTarget.getAttribute("target");
  return (
    (Boolean(target) && target !== "_self") ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  );
}

vi.mock("next/navigation", () => ({
  useRouter: () => routerState.router,
}));
vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    onClick,
    onNavigate,
    replace,
    prefetch: _prefetch,
    scroll: _scroll,
    ...props
  }: Omit<ComponentProps<"a">, "href"> & {
    href: string;
    onNavigate?: (event: { preventDefault(): void }) => void;
    replace?: boolean;
    prefetch?: boolean | null;
    scroll?: boolean;
  }) => {
    void _prefetch;
    void _scroll;
    return createElement(
      "a",
      {
        ...props,
        href,
        onClick: (event: MouseEvent<HTMLAnchorElement>) => {
          onClick?.(event);
          if (event.defaultPrevented || isModifiedClick(event)) return;
          event.preventDefault();
          let navigationPrevented = false;
          onNavigate?.({
            preventDefault() {
              navigationPrevented = true;
            },
          });
          if (navigationPrevented) return;
          if (replace) routerState.router.replace(href);
          else routerState.router.push(href);
        },
      },
      children,
    );
  },
}));

type GuardedLinkModule = typeof import("@/components/admin/ui/guarded-link");

const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("GuardedLink onNavigationAccepted and onLeave semantics", () => {
  let dom: { window: Window & typeof globalThis };
  let root: Root;
  let container: HTMLDivElement;
  let createRoot: typeof import("react-dom/client").createRoot;
  let GuardedLink: GuardedLinkModule["GuardedLink"];
  let UnsavedChangesProvider: GuardedLinkModule["UnsavedChangesProvider"];
  let useUnsavedChangesGuard: GuardedLinkModule["useUnsavedChangesGuard"];
  let syncUnsavedChangesCommittedHistory: GuardedLinkModule["syncUnsavedChangesCommittedHistory"];

  const button = (label: string) =>
    Array.from(container.querySelectorAll("button")).find(
      (element) => element.textContent?.trim() === label,
    );

  async function flushCloseTimer() {
    await act(async () => {
      vi.advanceTimersByTime(0);
    });
  }

  beforeAll(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://synthetic.invalid/admin/records",
    });
    const win = dom.window as Window & typeof globalThis;
    win.matchMedia = ((query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    })) as typeof win.matchMedia;
    if (win.HTMLDialogElement && !win.HTMLDialogElement.prototype.showModal) {
      win.HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
        this.open = true;
        this.setAttribute("open", "");
      };
      win.HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
        this.open = false;
        this.removeAttribute("open");
        this.dispatchEvent(new win.Event("close"));
      };
    }
    for (const key of [
      "window",
      "document",
      "navigator",
      "Node",
      "Element",
      "HTMLElement",
      "HTMLAnchorElement",
      "HTMLDialogElement",
      "Event",
      "MouseEvent",
      "KeyboardEvent",
      "PopStateEvent",
    ] as const) {
      vi.stubGlobal(key, key === "window" ? win : win[key]);
    }
    vi.stubGlobal("getComputedStyle", win.getComputedStyle.bind(win));
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    ({ createRoot } = await import("react-dom/client"));
    const guardedLink = await import("@/components/admin/ui/guarded-link");
    GuardedLink = guardedLink.GuardedLink;
    UnsavedChangesProvider = guardedLink.UnsavedChangesProvider;
    useUnsavedChangesGuard = guardedLink.useUnsavedChangesGuard;
    syncUnsavedChangesCommittedHistory = guardedLink.syncUnsavedChangesCommittedHistory;
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    dom.window.setTimeout = ((...args: Parameters<typeof setTimeout>) =>
      globalThis.setTimeout(...args)) as typeof dom.window.setTimeout;
    dom.window.clearTimeout = ((id?: number) =>
      globalThis.clearTimeout(id)) as typeof dom.window.clearTimeout;
    routerState.pushed = [];
    routerState.replaced = [];
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  afterAll(() => {
    dom.window.close();
    vi.unstubAllGlobals();
  });

  it("fires onNavigationAccepted on clean click while keeping onLeave dirty-only", async () => {
    const onAccepted = vi.fn();
    const onLeave = vi.fn();
    const linkProps = {
      href: "/admin/records?id=REC-1",
      onLeave,
      onNavigationAccepted: onAccepted,
      children: "Open record",
    };
    await act(async () => {
      root.render(
        createElement(UnsavedChangesProvider, null, createElement(GuardedLink, linkProps)),
      );
    });

    const link = container.querySelector("a")!;
    expect(link.textContent).toBe("Open record");
    await act(async () => {
      link.click();
    });

    expect(onAccepted).toHaveBeenCalledTimes(1);
    expect(onLeave).not.toHaveBeenCalled();
    expect(routerState.pushed).toEqual(["/admin/records?id=REC-1"]);
  });

  it("skips callbacks when onNavigate or onClick prevents or click is modified", async () => {
    const onAccepted = vi.fn();
    const onLeave = vi.fn();
    const preventedProps = {
      href: "/admin/records?id=REC-1",
      onNavigate: (event: { preventDefault: () => void }) => event.preventDefault(),
      onLeave,
      onNavigationAccepted: onAccepted,
      children: "Prevented link",
    };
    const dirtyPreventedProps = {
      href: "/admin/records?id=REC-1b",
      isDirty: true,
      onNavigate: (event: { preventDefault: () => void }) => event.preventDefault(),
      onLeave,
      onNavigationAccepted: onAccepted,
      children: "Dirty prevented link",
    };
    const clickPreventedProps = {
      href: "/admin/records?id=REC-2",
      onClick: (event: { preventDefault: () => void }) => event.preventDefault(),
      onLeave,
      onNavigationAccepted: onAccepted,
      children: "Click-prevented link",
    };
    const plainProps = {
      href: "/admin/records?id=REC-3",
      onLeave,
      onNavigationAccepted: onAccepted,
      children: "Plain link",
    };
    await act(async () => {
      root.render(
        createElement(
          UnsavedChangesProvider,
          null,
          createElement(GuardedLink, preventedProps),
          createElement(GuardedLink, dirtyPreventedProps),
          createElement(GuardedLink, clickPreventedProps),
          createElement(GuardedLink, plainProps),
        ),
      );
    });

    const links = Array.from(container.querySelectorAll("a"));
    await act(async () => {
      links[0]!.click();
      links[1]!.click();
      links[2]!.click();
      links[3]!.dispatchEvent(
        new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }),
      );
      links[3]!.dispatchEvent(
        new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true }),
      );
      links[3]!.dispatchEvent(
        new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, button: 1 }),
      );
    });

    expect(container.querySelector("dialog[open]")).toBeNull();
    expect(onAccepted).not.toHaveBeenCalled();
    expect(onLeave).not.toHaveBeenCalled();
    expect(routerState.pushed).toEqual([]);
  });

  it("fires onLeave and onNavigationAccepted only after Leave with provider guard", async () => {
    const events: string[] = [];
    function DirtyChild() {
      useUnsavedChangesGuard(true);
      const linkProps = {
        href: "/admin/records?id=REC-9",
        onLeave: () => events.push("leave"),
        onNavigationAccepted: () => events.push("accepted"),
        children: "Guarded record",
      };
      return createElement(GuardedLink, linkProps);
    }

    await act(async () => {
      root.render(createElement(UnsavedChangesProvider, null, createElement(DirtyChild)));
    });

    await act(async () => {
      container.querySelector("a")!.click();
    });
    expect(container.querySelector("dialog[open]")?.textContent).toContain("Leave without saving?");
    expect(events).toEqual([]);
    expect(routerState.pushed).toEqual([]);

    await act(async () => {
      button("Stay")!.click();
    });
    await flushCloseTimer();
    expect(container.querySelector("dialog[open]")).toBeNull();
    expect(events).toEqual([]);
    expect(routerState.pushed).toEqual([]);

    await act(async () => {
      container.querySelector("a")!.click();
    });
    await act(async () => {
      button("Leave")!.click();
    });
    await flushCloseTimer();

    expect(events).toEqual(["leave", "accepted"]);
    expect(routerState.pushed).toEqual(["https://synthetic.invalid/admin/records?id=REC-9"]);
  });

  it("fires onLeave and onNavigationAccepted only after Leave with local isDirty", async () => {
    const events: string[] = [];
    const linkProps = {
      href: "/admin/records?id=REC-10",
      isDirty: true,
      onLeave: () => events.push("leave"),
      onNavigationAccepted: () => events.push("accepted"),
      children: "Local guarded record",
    };
    await act(async () => {
      root.render(createElement(GuardedLink, linkProps));
    });

    await act(async () => {
      container.querySelector("a")!.click();
    });
    expect(container.querySelector("dialog[open]")?.textContent).toContain("Leave without saving?");
    expect(events).toEqual([]);

    await act(async () => {
      button("Stay")!.click();
    });
    await flushCloseTimer();
    expect(events).toEqual([]);
    expect(routerState.pushed).toEqual([]);

    await act(async () => {
      container.querySelector("a")!.click();
    });
    await act(async () => {
      button("Leave")!.click();
    });
    await flushCloseTimer();

    expect(events).toEqual(["leave", "accepted"]);
    expect(routerState.pushed).toEqual(["https://synthetic.invalid/admin/records?id=REC-10"]);
  });

  it("syncs dirty committed history strictly and excludes mismatches, popstate and restoration", async () => {
    const listUrl = "https://synthetic.invalid/admin/records";
    const detailUrl = "https://synthetic.invalid/admin/records?id=REC-1";
    const listState = { key: "list-1" };
    const detailState = { key: "detail-2" };

    const nativeReplace = dom.window.history.replaceState.bind(dom.window.history);
    const entries: Array<{ href: string; state: unknown }> = [{ href: listUrl, state: listState }];
    let index = 0;
    const pendingRestores: Array<() => void> = [];
    let asyncRestore = false;
    nativeReplace(listState, "", listUrl);

    vi.spyOn(dom.window.history, "replaceState").mockImplementation(
      (state: unknown, unused: string, url?: string | URL | null) => {
        nativeReplace(state, unused, url);
        entries[index] = { href: dom.window.location.href, state };
      },
    );
    vi.spyOn(dom.window.history, "pushState").mockImplementation(
      (state: unknown, unused: string, url?: string | URL | null) => {
        nativeReplace(state, unused, url);
        entries.splice(index + 1);
        entries.push({ href: dom.window.location.href, state });
        index = entries.length - 1;
      },
    );
    const runDelta = (delta: number) => {
      const next = index + delta;
      if (next < 0 || next >= entries.length) return;
      index = next;
      const target = entries[index]!;
      nativeReplace(target.state, "", target.href);
      dom.window.dispatchEvent(new dom.window.PopStateEvent("popstate", { state: target.state }));
    };
    vi.spyOn(dom.window.history, "go").mockImplementation((delta?: number) => {
      const step = delta ?? 0;
      if (asyncRestore && step > 0) {
        pendingRestores.push(() => runDelta(step));
        return;
      }
      runDelta(step);
    });
    const backSpy = vi.spyOn(dom.window.history, "back").mockImplementation(() => runDelta(-1));

    function DirtyChild({ dirty }: { dirty: boolean }) {
      useUnsavedChangesGuard(dirty);
      return createElement("div", null, "Record");
    }

    try {
      // Clean state ignores sync calls.
      await act(async () => {
        root.render(
          createElement(UnsavedChangesProvider, null, createElement(DirtyChild, { dirty: false })),
        );
      });
      syncUnsavedChangesCommittedHistory({
        priorEntries: [{ href: listUrl, state: listState }],
        targetHref: detailUrl,
      });

      // Dirty captured at listUrl, then rejected calls must not alter target.
      await act(async () => {
        root.render(
          createElement(UnsavedChangesProvider, null, createElement(DirtyChild, { dirty: true })),
        );
      });
      dom.window.history.pushState(detailState, "", detailUrl);
      const rejectedCalls: Array<[Array<{ href: string; state: unknown }>, string]> = [
        [[{ href: listUrl, state: { key: "wrong-key" } }], detailUrl],
        [[{ href: listUrl, state: null }], detailUrl],
        [[{ href: "https://synthetic.invalid/admin/other", state: listState }], detailUrl],
        [[{ href: listUrl, state: listState }], "https://synthetic.invalid/admin/records?id=OTHER"],
        [[], detailUrl],
      ];
      for (const [priorEntries, targetHref] of rejectedCalls) {
        syncUnsavedChangesCommittedHistory({ priorEntries, targetHref });
      }

      // Cross-pathname push is also rejected.
      dom.window.history.replaceState(detailState, "", "https://synthetic.invalid/admin/other");
      syncUnsavedChangesCommittedHistory({
        priorEntries: [{ href: listUrl, state: listState }],
        targetHref: "https://synthetic.invalid/admin/other",
      });
      dom.window.history.replaceState(detailState, "", detailUrl);

      // Matching sync during active Back restoration / pending confirmation is ignored.
      asyncRestore = true;
      await act(async () => {
        dom.window.history.go(-1);
      });
      expect(button("Leave")?.disabled).toBe(true);
      syncUnsavedChangesCommittedHistory({
        priorEntries: [{ href: listUrl, state: listState }],
        targetHref: detailUrl,
      });
      await act(async () => {
        while (pendingRestores.length > 0) pendingRestores.shift()!();
      });
      // Still trying to restore listUrl -> mismatch -> 1500ms fallback fires and overwrites detailUrl.
      await act(async () => {
        vi.advanceTimersByTime(1500);
      });
      expect(container.textContent).toContain("Browser history could not return to this form");
      expect(dom.window.location.href).toBe(listUrl);
      await act(async () => {
        button("Stay")!.click();
      });
      await flushCloseTimer();

      // Valid accepted-history sync updates dirty target from listUrl to detailUrl cleanly.
      asyncRestore = false;
      dom.window.history.replaceState(detailState, "", detailUrl);
      syncUnsavedChangesCommittedHistory({
        priorEntries: [{ href: listUrl, state: listState }],
        targetHref: detailUrl,
      });
      await act(async () => {
        dom.window.history.go(-1);
      });
      await act(async () => {
        vi.advanceTimersByTime(1600);
      });
      expect(container.textContent).not.toContain("Browser history could not return to this form");
      expect(button("Leave")?.disabled).toBe(false);
      expect(dom.window.location.href).toBe(detailUrl);
      await act(async () => {
        button("Stay")!.click();
      });
      await flushCloseTimer();

      await act(async () => {
        dom.window.history.go(-1);
      });
      await act(async () => {
        button("Leave")!.click();
      });
      await flushCloseTimer();
      expect(backSpy).toHaveBeenCalledTimes(1);
      expect(routerState.pushed).toEqual([]);
      expect(dom.window.location.href).toBe(listUrl);
      expect(index).toBe(0);
    } finally {
      vi.restoreAllMocks();
      nativeReplace(null, "", listUrl);
    }
  });
});
