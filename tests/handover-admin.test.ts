import {
  act,
  createElement as h,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
} from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminShell } from "@/components/admin/admin-shell";
import { RecentChanges } from "@/components/admin/dashboard/recent-changes";
import { Dialog } from "@/components/admin/ui/dialogs";
import { useUnsavedChangesGuard } from "@/components/admin/ui/guarded-link";
import { LoadError, LoadingRegion } from "@/components/admin/ui/states";

const route = vi.hoisted(() => ({ path: "/admin", router: { prefetch: vi.fn() } }));
vi.mock("next/navigation", () => ({
  usePathname: () => route.path,
  useRouter: () => route.router,
}));
vi.mock("next/link", () => ({
  default: ({
    onClick,
    onNavigate,
    prefetch,
    ...props
  }: ComponentProps<"a"> & {
    prefetch?: boolean;
    onNavigate?: (event: { preventDefault(): void }) => void;
  }) => {
    void prefetch;
    return h("a", {
      ...props,
      onClick(event: MouseEvent<HTMLAnchorElement>) {
        onClick?.(event);
        if (!event.defaultPrevented && !event.metaKey) onNavigate?.(event);
        event.preventDefault();
      },
    });
  },
}));
vi.mock("../app/(site)/(public)/access/actions", () => ({ logout: vi.fn() }));
vi.mock("@/components/public/theme-provider", () => ({
  usePublicTheme: () => ({ resolved: "light", toggle: vi.fn() }),
}));
vi.mock("@/components/admin/help/tour", () => ({
  TourProvider: ({ children }: { children: ReactNode }) => children,
  useTour: () => ({ available: false }),
}));

const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("admin keyboard and route handover", () => {
  let root: Root;
  let win: Window & typeof globalThis;
  const resize = new Map<Element, () => void>();
  const find = (selector: string) => document.querySelector<HTMLElement>(selector)!;
  const render = (children: ReactNode) =>
    act(async () => root.render(h(AdminShell, { identity: "Officer", children })));

  beforeEach(async () => {
    route.path = "/admin";
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    win = new JSDOM('<div id="root"></div>', { url: "https://example.invalid/admin" }).window;
    for (const key of [
      "window",
      "document",
      "history",
      "Event",
      "CustomEvent",
      "HTMLElement",
      "HTMLInputElement",
      "MutationObserver",
      "getComputedStyle",
    ] as const) {
      vi.stubGlobal(key, win[key]);
    }
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private callback: () => void) {}
        observe(element: Element) {
          resize.set(element, this.callback);
        }
        disconnect() {}
      },
    );
    win.matchMedia = (query) => ({ matches: query.includes("reduced-motion") }) as MediaQueryList;
    win.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    // Native close events are queued. A test can deliver one after a rapid reopen.
    win.HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    const { createRoot } = await import("react-dom/client");
    root = createRoot(find("#root"));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    resize.clear();
    win.close();
    vi.unstubAllGlobals();
  });

  it("keeps the focused rail link visible on resize, then tracks the current page on blur", async () => {
    await render(null);
    const nav = find("#admin-nav");
    const current = find('#admin-nav [aria-current="page"]');
    const other = find('#admin-nav [href="/admin/settings"]');
    Object.defineProperties(nav, {
      clientHeight: { value: 100 },
      clientWidth: { value: 200 },
      scrollHeight: { value: 500 },
    });
    nav.getBoundingClientRect = () => new win.DOMRect(0, 0, 200, 100);
    current.getBoundingClientRect = () => new win.DOMRect(0, -200, 200, 44);
    other.getBoundingClientRect = () => new win.DOMRect(0, 70, 200, 44);
    other.focus();
    nav.scrollTop = 200;
    resize.get(nav)!();
    expect(nav.scrollTop).toBeGreaterThan(200);
    other.blur();
    resize.get(nav)!();
    expect(nav.scrollTop).toBeLessThan(200);
  });

  it("keeps More open for a new tab and closes it for same-tab navigation", async () => {
    await render(null);
    const more = find(".admin-tabbar button");
    await act(async () => more.click());
    const link = find('.admin-more-list a[href="/admin/messages"]');
    await act(async () => {
      link.dispatchEvent(
        new win.MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }),
      );
    });
    expect(document.querySelector("dialog[open]")).toBeTruthy();
    expect(more.getAttribute("aria-expanded")).toBe("true");
    await act(async () => link.click());
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector("dialog[open]")).toBeNull();
  });

  it("hands More to the unsaved-changes dialog and returns to the trigger on Stay", async () => {
    function Draft() {
      useUnsavedChangesGuard(true);
      return h("input", { defaultValue: "Draft" });
    }
    await render(h(Draft));
    const more = find(".admin-tabbar button");
    more.focus();
    await act(async () => more.click());
    const link = find('.admin-more-list a[href="/admin/messages"]');
    link.focus();
    await act(async () => link.click());
    // The More sheet remains mounted behind the unsaved-changes dialog so a
    // Stay choice preserves the menu the officer was using.
    expect(document.querySelectorAll("dialog[open]")).toHaveLength(2);
    const stay = find("dialog[open] [data-dialog-cancel]");
    expect(stay.textContent).toBe("Stay");
    await act(async () => stay.click());
    expect(document.activeElement).toBe(link);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect((find("main input") as HTMLInputElement).value).toBe("Draft");
  });

  it("does not reopen a stale sheet on a round trip or steal destination focus", async () => {
    await render(null);
    await act(async () => find(".admin-tabbar button").click());
    route.path = "/admin/records";
    await render(h("input", { autoFocus: true }));
    expect(document.activeElement).toBe(find("main input"));
    route.path = "/admin";
    await render(null);
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(document.activeElement).toBe(find("#admin-page-title"));
  });

  it("returns to the current sidebar destination when both mobile triggers disappear", async () => {
    await render(null);
    const more = find(".admin-tabbar button");
    more.focus();
    await act(async () => more.click());
    const current = find('#admin-nav [aria-current="page"]');
    current.getClientRects = () => [new win.DOMRect(0, 0, 44, 44)] as unknown as DOMRectList;
    await act(async () => find(".adm-dialog--menu .adm-dialog__close").click());
    expect(document.activeElement).toBe(current);
  });

  it("preserves a destination dialog and its input through a slow update", async () => {
    await render(null);
    route.path = "/admin/records";
    const update = () =>
      render(
        h(Dialog, {
          open: true,
          title: "Record",
          onOpenChange: vi.fn(),
          focusView: "record",
          scrollOffsets: new Map(),
          children: h("input"),
        }),
      );
    await update();
    expect(document.activeElement).toBe(find("main dialog h2"));
    const field = find("main input");
    field.focus();
    await update();
    expect(document.activeElement).toBe(field);
  });

  it("announces loading, offers retry on failure, then removes View all for empty activity", async () => {
    const retry = vi.fn();
    await render(h(LoadingRegion, { label: "Recent activity" }));
    expect(find('main [role="status"]').getAttribute("aria-label")).toBe("Recent activity");
    await render(h(LoadError, { what: "recent activity", onRetry: retry }));
    await act(async () => find('main [role="alert"] button').click());
    expect(retry).toHaveBeenCalledOnce();
    await render(h(RecentChanges, { rows: [], all: [] }));
    expect(find('main [role="status"]').textContent).toContain("No recent activity");
    expect(document.querySelector(".dash-head-link")).toBeNull();
  });

  it("wraps Shift+Tab from the dialog heading and ignores a stale close after reopening", async () => {
    const change = vi.fn();
    const show = (open: boolean) =>
      render(
        h(Dialog, {
          open,
          onOpenChange: change,
          title: "Review",
          children: h("button", null, "Last"),
        }),
      );
    await show(true);
    const dialog = find("main dialog");
    const last = find("main dialog .adm-dialog__body button");
    for (const control of dialog.querySelectorAll("button")) {
      control.getClientRects = () => [new win.DOMRect(0, 0, 44, 44)] as unknown as DOMRectList;
    }
    expect(document.activeElement).toBe(find("main dialog h2"));
    const key = new win.KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      key: "Tab",
      shiftKey: true,
    });
    document.activeElement!.dispatchEvent(key);
    expect(key.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);
    last.dispatchEvent(new win.KeyboardEvent("keydown", { bubbles: true, key: "Tab" }));
    expect(document.activeElement).toBe(find("main .adm-dialog__close"));
    await show(false);
    await show(true);
    await act(async () => {
      dialog.dispatchEvent(new win.Event("close"));
    });
    expect(change).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(find("main dialog h2"));
  });

  it("returns to View all even when a pointer opens activity without focusing its button", async () => {
    const rows = [{ key: "one", text: "Published", meta: "Today" }];
    await render(h(RecentChanges, { rows, all: rows }));
    const button = find(".dash-head-link");
    await act(async () => button.click());
    await act(async () => find("main .adm-dialog__close").click());
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
  });
});
