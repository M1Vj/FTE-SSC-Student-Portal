import { act, createElement } from "react";
import { renderToString } from "react-dom/server";
import type { Root } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { PublicServiceFrame } from "@/components/public/public-service-frame";
import { PublicServiceTerms } from "@/components/public/public-service-links";
import {
  ordinaryRouteRequest,
  RoutePendingIndicator,
} from "@/components/public/route-pending-overlay";
import type { AcademicTerm } from "@/domain/public-board";

const state = vi.hoisted(() => ({
  replace: vi.fn(),
  pendingQuery: false,
  pathname: "/attendance",
  query: "term=archive",
}));
vi.mock("next/navigation", () => ({
  usePathname: () => state.pathname,
  useRouter: () => ({ replace: state.replace }),
  useSearchParams: () => {
    if (state.pendingQuery) throw new Promise<never>(() => {});
    return new URLSearchParams(state.query);
  },
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: string }) =>
    createElement("a", { href }, children),
}));

it("pins an ordinary route retry to the exact local query and fragment", () => {
  const from = new URL("https://synthetic.invalid/?term=archive");
  expect(ordinaryRouteRequest("/events?term=archive#agenda", from)).toEqual({
    href: "https://synthetic.invalid/events?term=archive#agenda",
    target: "/events?term=archive",
  });
  for (const href of ["/?term=archive#projects", "/api/documents/example", "//other.invalid/"]) {
    expect(ordinaryRouteRequest(href, from)).toBeNull();
  }
});

it("does not send archive visitors to the default Home while the term is unresolved", () => {
  const terms = [{ slug: "archive", publicationStatus: "published", isCurrent: false }];
  const frame = createElement(
    PublicServiceTerms.Provider,
    { value: terms as AcademicTerm[] },
    createElement(PublicServiceFrame, { service: "attendance" }),
  );
  state.pendingQuery = true;
  try {
    const fallback = renderToString(frame);
    expect(fallback).toContain('aria-current="page">Attendance');
    expect(fallback).not.toContain(">Home</a>");
  } finally {
    state.pendingQuery = false;
  }
  expect(renderToString(frame)).toContain('href="/?term=archive">Home</a>');
  state.query = "term=archive&term=duplicate";
  try {
    expect(renderToString(frame)).toContain('href="/">Home</a>');
  } finally {
    state.query = "term=archive";
  }
});

const jsdomModule = process.env.FTE_JSDOM_MODULE;
it.skipIf(!jsdomModule)("offers Retry and Back when an ordinary link never commits", async () => {
  const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
  const origin = "https://synthetic.invalid/attendance?term=archive";
  const href = "/events?term=archive#agenda";
  const win = new JSDOM(`<a href="${href}">Events</a><div id="root"></div>`, { url: origin })
    .window as Window & typeof globalThis;
  let root: Root | undefined;
  vi.useFakeTimers();
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", win.document);
  vi.stubGlobal("Event", win.Event);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  try {
    win.matchMedia = () => ({ matches: true }) as MediaQueryList;
    win.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    win.HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    const back = vi.spyOn(win.history, "back");
    const { createRoot } = await import("react-dom/client");
    root = createRoot(document.getElementById("root")!);
    act(() => root!.render(createElement(RoutePendingIndicator, {})));
    // Play the capture path but suppress JSDOM's unimplemented native navigation.
    document.addEventListener("click", (event) => event.preventDefault(), { once: true });
    act(() => document.querySelector("a")!.click());
    act(() => void vi.advanceTimersByTime(150));
    act(() => void vi.advanceTimersByTime(8_000));
    const dialog = document.querySelector<HTMLDialogElement>("dialog[open]")!;
    expect(dialog.textContent).toContain("taking longer than usual");
    const [retry, returnButton] = [...dialog.querySelectorAll("button")];
    const assign = vi.fn();
    vi.stubGlobal("window", { location: { href: origin, assign } });
    try {
      act(() => retry!.click());
    } finally {
      vi.stubGlobal("window", win);
    }
    expect(assign).toHaveBeenCalledWith(new URL(href, origin).href);
    act(() => returnButton!.click());
    expect(state.replace).toHaveBeenCalledWith(origin, { scroll: false });
    expect(back).not.toHaveBeenCalled();
    expect(document.querySelector("dialog[open]")).toBeNull();
  } finally {
    if (root) act(() => root!.unmount());
    win.close();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.clearAllMocks();
  }
});
