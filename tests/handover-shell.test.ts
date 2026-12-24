import { readFileSync } from "node:fs";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PublicCopyProvider } from "@/components/public/public-copy";
import { PublicServiceFrame } from "@/components/public/public-service-frame";
import { PublicServiceLinks } from "@/components/public/public-service-links";
import {
  PublicShell,
  termChangeHref,
  watchMobileMenuDismissal,
} from "@/components/public/public-shell";
import { PublishedDocumentRows } from "@/components/public/published-document-uploads";
import {
  createRoutePendingController,
  shouldStartRoutePending,
  type RoutePendingPhase,
} from "@/components/public/route-pending-overlay";
import { StudentServices } from "@/components/public/student-services";
import { PublicThemeProvider } from "@/components/public/theme-provider";
import {
  CURRENT_TERM_SLUG as current,
  HISTORICAL_TERM_SLUG as past,
  PUBLIC_TERMS,
} from "@/domain/public-board-fixture";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";

const route = vi.hoisted(() => ({ pathname: "/", query: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
  useSearchParams: () => new URLSearchParams(route.query),
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
}));

const terms = PUBLIC_TERMS.map((term) => ({ ...term, isCurrent: term.slug === current }));
function shell(
  pathname: string,
  query = "",
  props: Partial<ComponentProps<typeof PublicShell>> = {},
  services = true,
) {
  Object.assign(route, { pathname, query });
  const { children, ...overrides } = props;
  return renderToStaticMarkup(
    createElement(
      PublicThemeProvider,
      null,
      createElement(
        PublicCopyProvider,
        {
          settings: { ...DEFAULT_SITE_SETTINGS, showAttendance: services, showPayments: services },
        },
        createElement(
          PublicShell,
          { terms, currentTerm: terms[0], ...overrides } as ComponentProps<typeof PublicShell>,
          children,
        ),
      ),
    ),
  );
}

describe("public wayfinding", () => {
  it("keeps the compact pre-hydration row scrollable for native navigation", () => {
    const css = readFileSync("styles/public-service-navigation.css", "utf8");
    expect(css).toMatch(
      /@media \(max-width: 1120px\) and \(scripting: enabled\)\s*\{\s*\.reference-shell \.public-site-header:not\(\[data-public-shell-ready="true"\]\) \.public-nav\s*\{[^}]*display: flex;[^}]*overflow-x: auto;/,
    );
    const markup = shell("/attendance", `term=${past}`);
    const initialNav = markup.split('class="public-nav"')[1]?.split("</nav>")[0];
    expect(initialNav).toContain(`href="/?term=${past}#projects"`);
    expect(initialNav).toContain(`href="/attendance?term=${past}"`);
  });

  it("keeps Escape local to the semester listbox and protects its keyboard outline", () => {
    const picker = readFileSync("src/components/public/term-selector.tsx", "utf8");
    expect(picker).toMatch(
      /case "Escape":\s*event.stopPropagation\(\);\s*closeMenu\(\{ restoreFocus: true \}\)/,
    );
    expect(readFileSync("styles/public-service-navigation.css", "utf8")).toContain(
      '.term-selector-menu:focus-visible .term-selector-option[data-active="true"]',
    );
  });

  it("leaves published file downloads and same-page links outside the page loader", () => {
    const markup = renderToStaticMarkup(
      createElement(PublishedDocumentRows, {
        section: "meetings",
        documents: [
          {
            id: "12345678-1234-1234-1234-123456789012",
            name: "Minutes",
            type: "application/pdf",
            bytes: 100,
          },
        ],
      }),
    );
    const href = markup.match(/href="([^"]+)"/)?.[1];
    expect(href).toMatch(/^\/api\/documents\/meetings\//);
    const from = new URL("https://example.test/?q=one%20two");
    expect(shouldStartRoutePending(href!, from)).toBe(false);
    expect(shouldStartRoutePending("/?q=one+two#projects", from)).toBe(false);
    expect(shouldStartRoutePending("/attendance", from)).toBe(true);
    expect(shouldStartRoutePending("/?term=next", from)).toBe(true);
  });

  it("dismisses on keyboard exit and Back without stealing a new focus target", () => {
    const frame: FrameRequestCallback[] = [];
    const doc = Object.assign(new EventTarget(), {
      activeElement: new EventTarget(),
      body: new EventTarget(),
    });
    const win = Object.assign(new EventTarget(), {
      requestAnimationFrame: (fn: FrameRequestCallback) => frame.push(fn),
    });
    const link = doc.activeElement;
    const menu = { contains: (target: EventTarget) => target === link };
    const trigger = { isConnected: true, contains: () => false, focus: vi.fn() };
    const close = vi.fn();
    vi.stubGlobal("Node", EventTarget);
    vi.stubGlobal("document", doc);
    vi.stubGlobal("window", win);
    try {
      const dispose = watchMobileMenuDismissal(
        menu as unknown as HTMLElement,
        trigger as unknown as HTMLElement,
        close,
      );
      doc.dispatchEvent(new Event("pointerdown"));
      doc.activeElement = doc;
      frame.shift()!(0);
      expect(trigger.focus).not.toHaveBeenCalled();
      doc.dispatchEvent(new Event("focusin"));
      expect(close).toHaveBeenCalledTimes(2);
      expect(frame).toHaveLength(0);
      doc.activeElement = link;
      doc.dispatchEvent(new Event("pointerdown"));
      doc.activeElement = doc.body;
      frame.shift()!(0);
      expect(trigger.focus).toHaveBeenCalledWith({ preventScroll: true });
      win.dispatchEvent(new Event("popstate"));
      dispose();
      doc.dispatchEvent(new Event("focusin"));
      win.dispatchEvent(new Event("popstate"));
      expect(close).toHaveBeenCalledTimes(4);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("omits empty groups from the compact menu while keeping login reachable", () => {
    const menu = shell("/", "", { sections: [] }, false).split('id="public-mobile-menu"')[1]!;
    expect(menu).toContain("Admin login");
    expect(menu).not.toMatch(/>Explore<|>Student services</);
  });

  it.each([
    [true, false, "Pay council fees", "event pass"],
    [false, true, "Get your event pass", "council fees"],
  ] as const)(
    "describes only enabled actions for payment=%s attendance=%s",
    (pay, attend, yes, no) => {
      const markup = renderToStaticMarkup(
        createElement(StudentServices, {
          state: {
            showPayments: pay,
            showAttendance: attend,
            paymentOpen: false,
            attendanceHref: null,
          },
        }),
      );
      expect(markup).toContain(yes);
      expect(markup).not.toContain(no);
    },
  );

  it("does not mark unrelated route prefixes as current", () => {
    for (const pathname of ["/payroll", "/attendees"]) {
      route.pathname = pathname;
      expect(renderToStaticMarkup(createElement(PublicServiceLinks))).not.toContain("aria-current");
    }
  });

  it("keeps the historical Attendance breadcrumb aligned with the brand", () => {
    const markup = shell("/attendance", `term=${past}&mode=example`, {
      children: createElement(PublicServiceFrame, { service: "attendance" }),
    });
    expect(markup).toContain(`href="/?term=${past}">Home</a>`);
    expect(markup).not.toContain("mode=example");
  });

  it.each(["term=unpublished", `term=${past}&term=${current}`, ""])(
    "does not copy an unresolved semester from %s into Home",
    (query) => {
      const markup = shell("/attendance", query, {
        children: createElement(PublicServiceFrame, { service: "attendance" }),
      });
      expect(markup).toContain('href="/">Home</a>');
    },
  );

  it("keeps the current footer destination marked on publication pages", () => {
    const footer = shell(`/publication/${past}/contact`).split("<footer")[1]!;
    expect(footer.match(/aria-current="page"/g)).toHaveLength(1);
    expect(footer).toMatch(/<a [^>]*aria-current="page"[^>]*>Contact<\/a>/);
  });

  it("uses the same published fallback in links and the picker when the current read fails", () => {
    const markup = shell("/", "", {
      terms: [terms[1]!, terms[0]!].map((term) => ({ ...term, isCurrent: false })),
      currentTerm: undefined,
    });
    expect(markup).toContain('class="term-selector-name-token">First Semester</span>');
    expect(markup).toContain(`href="/?term=${current}#projects"`);
    expect(markup).toContain('href="/attendance"');
  });

  it("keeps home deep links but drops route-specific fields when changing semester elsewhere", () => {
    const url = (path: string) => new URL(path, "https://example.test");
    expect(termChangeHref(url("/?term=bad&term=other#documents"), past)).toBe(
      `/?term=${past}#documents`,
    );
    expect(termChangeHref(url("/pay/status?mode=example#details"), past)).toBe(`/?term=${past}`);
    expect(termChangeHref(url("/pay/status?mode=example#details"), current, current)).toBeNull();
    expect(termChangeHref(url("/attend/example/excuse"), current, current)).toBeNull();
    expect(termChangeHref(url(`/publication/${past}/events`), current, past)).toBe(
      `/events?term=${current}`,
    );
    for (const section of ["events", "projects"]) {
      expect(termChangeHref(url(`/${section}`), current, current)).toBeNull();
      expect(termChangeHref(url(`/${section}/example`), current, past)).toBe(
        `/${section}?term=${current}`,
      );
    }
    expect(termChangeHref(url("/attendance?term=bad&term=other"), past)).toBe(
      `/attendance?term=${past}`,
    );
  });
});

it("releases a stalled click, keeps a real fallback, and allows a fresh retry", () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  let phase: RoutePendingPhase = "hidden";
  let fallbacks = 0;
  const controller = createRoutePendingController({
    getFallbackCount: () => fallbacks,
    reducedMotion: () => true,
    setPhase: (next) => {
      phase = typeof next === "function" ? next(phase) : next;
    },
  });
  try {
    controller.start("/");
    vi.advanceTimersByTime(150);
    expect(phase).toBe("visible");
    vi.advanceTimersByTime(30_000);
    expect(phase).toBe("hidden");
    controller.start("/");
    fallbacks = 1;
    controller.fallbackChange();
    vi.advanceTimersByTime(30_000);
    expect(phase).toBe("visible");
    fallbacks = 0;
    controller.fallbackChange();
    expect(phase).toBe("hidden");
    controller.start("/");
    vi.advanceTimersByTime(150);
    expect(phase).toBe("visible");
    controller.arrive("/attendance");
    expect(phase).toBe("hidden");
    controller.dispose();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    controller.dispose();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
