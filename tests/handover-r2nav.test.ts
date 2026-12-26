import { readFileSync } from "node:fs";
import { act, createElement, createRef, Fragment } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { confirmTermDeparture, termChangeHref } from "@/components/public/public-shell";
import {
  RouteLoadingFallback,
  RoutePendingIndicator,
  type SemesterNavigation,
} from "@/components/public/route-pending-overlay";
import { PUBLIC_TERMS } from "@/domain/public-board-fixture";
import { storyTermLabel } from "@/domain/project-story-label";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

it("retains native links and menu geometry before hydration at 390 and 820px", () => {
  const css = readFileSync("styles/public-service-navigation.css", "utf8");
  const shell = readFileSync("src/components/public/public-shell.tsx", "utf8");
  expect(css).toMatch(
    /@media \(max-width: 1120px\) and \(scripting: enabled\)[^{]*\{[^}]*:not\(\[data-public-shell-ready="true"\]\) \.public-nav\s*\{[^}]*display: flex;[^}]*position: absolute;[^}]*overflow-x: auto;/,
  );
  expect(css).toMatch(/\.public-nav a\s*\{[^}]*flex: none;[^}]*min-height: 44px;/);
  expect(shell).toMatch(/className="public-menu-placeholder"[^>]*visibility: "hidden"/);
  expect(shell).toMatch(
    /className="public-menu-trigger"[^>]*isInteractive \? undefined : \{ visibility: "hidden"/,
  );
});

it("returns semester changes from event and project articles to their indexes", () => {
  expect(termChangeHref(new URL("/events/civic-forum", "https://synthetic.invalid"), "next")).toBe(
    "/events?term=next",
  );
  expect(
    termChangeHref(new URL("/projects/project-basa", "https://synthetic.invalid"), "next"),
  ).toBe("/projects?term=next");
});

it("keeps hydrated phone navigation native until the menu is ready", () => {
  const css = readFileSync("app/(site)/(public)/static-navigation.css", "utf8");
  expect(css).toMatch(/@media \(max-width: 1120px\) and \(scripting: enabled\)/);
  expect(css).toContain(':not([data-public-shell-ready="true"])');
  expect(css).toContain(".public-nav");
  expect(css).toContain("display: flex;");
  expect(css).toContain(".public-menu-trigger, .public-menu-placeholder");
  expect(css).toContain("display: none;");
});

const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("semester recovery in a mounted public shell", () => {
  let win: Window & typeof globalThis;
  let root: Root;
  const navigation = createRef<SemesterNavigation>();
  const term = PUBLIC_TERMS[0]!;
  const label = storyTermLabel(term);
  const href = `/?term=${term.slug}#projects`;
  const overlay = () => document.querySelector(".public-loader--portal");
  const dialog = () => document.querySelector<HTMLDialogElement>("dialog[open]");
  const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

  beforeEach(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    win = new JSDOM("<main data-public-main></main><div id='root'></div>", {
      url: "https://synthetic.invalid/pay/example",
    }).window;
    vi.stubGlobal("window", win);
    vi.stubGlobal("document", win.document);
    vi.stubGlobal("Event", win.Event);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    win.matchMedia = () => ({ matches: true }) as MediaQueryList;
    win.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    win.HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    const { createRoot } = await import("react-dom/client");
    root = createRoot(document.getElementById("root")!);
    vi.useFakeTimers();
  });

  afterEach(() => {
    act(() => root.unmount());
    win.close();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  function render(fallback = false) {
    act(() => {
      root.render(
        createElement(
          Fragment,
          null,
          fallback && createElement(RouteLoadingFallback),
          createElement(RoutePendingIndicator, {
            semesterNavigation: navigation,
            terms: [
              ...PUBLIC_TERMS.map((item) => ({ ...item, isCurrent: item.slug === term.slug })),
              { ...term, slug: "hidden", publicationStatus: "archived", isCurrent: false },
            ],
          }),
        ),
      );
    });
  }

  function retry() {
    // JSDOM's Location is non-configurable. Intercept only the synchronous browser handoff.
    const location = { href: win.location.href, assign: vi.fn(), reload: vi.fn() };
    vi.stubGlobal("window", { location });
    try {
      dialog()!.querySelector("button")!.click();
    } finally {
      vi.stubGlobal("window", win);
    }
    return location;
  }

  it.each(["/pay/example", "/attend/example/excuse"])("guards departure from %s", (path) => {
    const url = new URL(path, win.location.origin);
    expect(termChangeHref(url, term.slug, term.slug)).toBeNull();
    win.confirm = vi.fn(() => false);
    expect(confirmTermDeparture(path, label)).toBe(true);
    document.querySelector("main")!.innerHTML = '<form><input value="unsaved"></form>';
    expect(confirmTermDeparture("/attendance", label)).toBe(true);
    expect(win.confirm).not.toHaveBeenCalled();
    expect(confirmTermDeparture(path, label)).toBe(false);
    expect(win.confirm).toHaveBeenCalledWith(expect.stringContaining(label));
    expect(document.querySelector("input")!.value).toBe("unsaved");
    win.confirm = () => true;
    expect(confirmTermDeparture(path, label)).toBe(true);
  });

  const past = PUBLIC_TERMS[1].slug;
  it.each([
    [`/events?term=${past}&mode=example#agenda`, "Back", `/?term=${past}`],
    [`/projects?term=${past}`, "Escape", `/?term=${past}`],
    [`/publication/${past}/events?term=${term.slug}`, "Back", `/?term=${past}`],
    [`/publication/%ZZ/events?term=${past}`, "Back", "/"],
    [`/events?term=${term.slug}`, "Escape", "/"],
    [`/events?term=${past}&term=${past}`, "Back", "/"],
    ["/events?term=hidden", "Escape", "/"],
    ["/events?term=unknown&next=//other.invalid", "Back", "/"],
    ["/events", "Back", "/"],
  ])("recovers a committed first entry at %s via %s", (path, action, expected) => {
    win.history.replaceState(null, "", path);
    expect(win.history.length).toBe(1);
    render(true);
    tick(150);
    tick(8_000);
    const modal = dialog()!;
    const replace = vi.fn();
    vi.stubGlobal("window", {
      history: win.history,
      location: { href: win.location.href, replace },
    });
    try {
      if (action === "Escape") {
        const cancel = new win.Event("cancel", { cancelable: true });
        act(() => void modal.dispatchEvent(cancel));
        expect(cancel.defaultPrevented).toBe(true);
      } else {
        act(() => modal.querySelectorAll("button")[1]!.click());
      }
    } finally {
      vi.stubGlobal("window", win);
    }
    expect(replace).toHaveBeenCalledExactlyOnceWith(expected);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("lets Escape supersede an uncommitted semester change without leaving the form", () => {
    win.history.replaceState(null, "", `/attendance?term=${past}`);
    render();
    act(() => navigation.current!(href, label));
    tick(150);
    tick(8_000);
    act(() => void dialog()!.dispatchEvent(new win.Event("cancel", { cancelable: true })));
    expect(router.replace).toHaveBeenCalledExactlyOnceWith(win.location.href, { scroll: false });
    expect(overlay()).toBeNull();
  });

  it("keeps only the latest request and lets Back interrupt an uncommitted push", () => {
    render();
    const back = vi.spyOn(win.history, "back");
    act(() => navigation.current!("/?term=old", "Previous semester"));
    tick(150);
    expect(overlay()?.textContent).toContain("Previous semester");
    tick(7_000);
    act(() => navigation.current!(href, label));
    tick(1_000);
    expect(dialog()).toBeNull();
    expect(overlay()?.querySelector('[role="status"]')?.textContent).toContain(label);
    tick(20_000);
    expect(dialog()?.textContent).toContain(label);
    expect(dialog()?.textContent).toContain("Retry");
    expect(retry().assign).toHaveBeenCalledWith(href);
    act(() => dialog()!.querySelectorAll("button")[1]!.click());
    expect(router.replace).toHaveBeenCalledWith(win.location.href, { scroll: false });
    expect(back).not.toHaveBeenCalled();
    expect(overlay()).toBeNull();
  });

  it("keeps recovery across commit until the last streamed fallback resolves", () => {
    render();
    act(() => navigation.current!(href, label));
    tick(150);
    tick(6_000);
    win.history.pushState(null, "", href);
    render(true);
    tick(2_000);
    expect(dialog()?.textContent).toContain(label);
    expect(dialog()?.textContent).toContain("Retry");
    expect(retry().reload).toHaveBeenCalledOnce();
    const back = vi.spyOn(win.history, "back").mockImplementation(() => {});
    act(() => dialog()!.querySelectorAll("button")[1]!.click());
    expect(back).toHaveBeenCalledOnce();
    render();
    expect(overlay()).toBeNull();
    expect(document.body.dataset.routeLoaderOpen).toBeUndefined();
  });

  it("recovers the semester from a new layout and clears on fast arrival", () => {
    win.history.pushState(null, "", href);
    render(true);
    tick(150);
    tick(8_000);
    expect(dialog()?.textContent).toContain(label);
    render();
    act(() => navigation.current!("/?term=next", "Next semester"));
    win.history.pushState(null, "", "/?term=next");
    render();
    tick(10_000);
    expect(overlay()).toBeNull();
  });
});
