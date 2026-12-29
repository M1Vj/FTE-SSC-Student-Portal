import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  CURRENT_TERM_SLUG as current,
  HISTORICAL_TERM_SLUG as historical,
  PUBLIC_TERMS,
} from "@/domain/public-board-fixture";
import { chooseDesktopMenuCloseFocusTarget, PublicShell } from "@/components/public/public-shell";
import { PublicThemeProvider } from "@/components/public/theme-provider";

const route = vi.hoisted(() => ({ pathname: "/", query: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
  useSearchParams: () => {
    if (route.query === "pending") throw new Promise(() => {});
    return new URLSearchParams(route.query);
  },
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));

const terms = PUBLIC_TERMS.map((term) => ({ ...term, isCurrent: term.slug === current }));
const currentTerm = terms.find((term) => term.isCurrent);
const historicalPath = `/publication/${historical}`;
const encodedHistoricalPath = `/publication/%61${historical.slice(1)}`;
const shellProps: Omit<ComponentProps<typeof PublicShell>, "children"> = { terms, currentTerm };

function renderShell(
  overrides?: Partial<Omit<ComponentProps<typeof PublicShell>, "children">>,
): string {
  const shell = createElement(
    PublicShell,
    { ...shellProps, ...overrides } as ComponentProps<typeof PublicShell>,
    "Events",
  );
  return renderToStaticMarkup(createElement(PublicThemeProvider, null, shell));
}

describe("semester links in the public shell", () => {
  it.each(["pending", ""])("leaves historical terms unselected during a date gap (%s)", (query) => {
    route.pathname = "/";
    route.query = query;
    const markup = renderShell({
      terms: terms.filter((term) => term.slug === historical),
      currentTerm: undefined,
    });
    expect(markup).toContain("No semester selected");
    expect(markup).toContain('href="/#projects"');
    expect(markup).not.toContain(`?term=${historical}`);
  });

  it("keeps historical links and Attendance term while navigation is loading", () => {
    route.pathname = `${historicalPath}/events`;
    route.query = "pending";
    const markup = renderShell();
    expect(markup).toContain("Loading portal navigation");
    expect(markup).toContain(`href="/?term=${historical}#main-content"`);
    expect(markup).toContain(`href="/?term=${historical}#projects"`);
    expect(markup).toContain(`href="/attendance?term=${historical}"`);
    expect(markup).toContain('class="term-selector-name-token">Second Semester</span>');
  });

  it("omits ?term= on Home, section, footer, and Attendance links when no published terms exist", () => {
    route.pathname = "/contact";

    route.query = "pending";
    const fallbackMarkup = renderShell({ terms: [], currentTerm: undefined });
    expect(fallbackMarkup).toContain("Loading portal navigation");
    expect(fallbackMarkup).toContain('href="/#main-content"');
    expect(fallbackMarkup).toContain('href="/#projects"');
    expect(fallbackMarkup).toContain('href="/#documents"');
    expect(fallbackMarkup).toContain('href="/attendance"');
    expect(fallbackMarkup).not.toContain("?term=");

    route.query = "";
    const hydratedMarkup = renderShell({ terms: [], currentTerm: undefined });
    const anchors = hydratedMarkup.match(/<a\b[^>]*>/g) ?? [];
    for (const brand of ["public-brand", "public-footer-brand"]) {
      const link = anchors.find((tag) => tag.includes(`class="${brand}"`));
      expect(link).toContain('href="/"');
    }
    expect(hydratedMarkup).toContain('href="/#projects"');
    expect(hydratedMarkup).toContain('href="/#documents"');
    expect(hydratedMarkup).toContain('href="/privacy"');
    expect(hydratedMarkup).toContain('href="/terms"');
    expect(hydratedMarkup).toContain('href="/contact"');
    expect(hydratedMarkup).toContain('href="/attendance"');
    expect(hydratedMarkup).not.toContain("?term=");
  });

  it.each([
    [historicalPath, `term=${current}`, historical],
    [`${historicalPath}/events`, `term=${current}`, historical],
    [`${historicalPath}/events/civic-forum`, "", historical],
    [`${historicalPath}/projects`, `term=${current}&term=${current}`, historical],
    [`${historicalPath}/projects/project-basa`, `term=${current}`, historical],
    [`${historicalPath}/privacy`, `term=${current}`, historical],
    [`${historicalPath}/contact`, `term=${current}`, historical],
    [`${historicalPath}/terms`, `term=${current}`, historical],
    [`${encodedHistoricalPath}/events`, `term=${current}`, historical],
    ["/publication/%ZZ/events", `term=${historical}`, current],
    ["/publication/__multiple/events", `term=${historical}`, current],
    ["/events", `term=${historical}`, historical],
    ["/events", "", current],
    ["/events", `term=${historical}&term=${historical}`, current],
    ["/", `term=${historical}&term=${current}`, current],
  ])("keeps the picker and links together for %s?%s", (pathname, query, expected) => {
    route.pathname = pathname;
    route.query = query;
    const markup = renderShell();
    const label = expected === historical ? "Second Semester" : "First Semester";
    const expectedAttendanceHref =
      expected === historical ? `/attendance?term=${historical}` : "/attendance";
    expect(markup).toContain(`href="/?term=${expected}#projects"`);
    expect(markup).toContain(`href="${expectedAttendanceHref}"`);
    expect(markup).toContain(`href="/privacy?term=${expected}"`);
    expect(markup).toContain(`href="/terms?term=${expected}"`);
    expect(markup).toContain(`href="/contact?term=${expected}"`);
    const picker = markup.match(/<button\b[^>]*aria-haspopup="listbox"[^>]*>.*?<\/button>/s);
    expect(picker?.[0]).toContain(`class="term-selector-name-token">${label}</span>`);
    const anchors = markup.match(/<a\b[^>]*>/g) ?? [];
    for (const brand of ["public-brand", "public-footer-brand"]) {
      const link = anchors.find((tag) => tag.includes(`class="${brand}"`));
      expect(link).toContain(`href="/?term=${expected}"`);
    }
  });
});

const jsdomModule = process.env.FTE_JSDOM_MODULE;

describe.skipIf(!jsdomModule)("desktop resize focus transfer from closing mobile menu", () => {
  async function createHeaderDom() {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    const dom = new JSDOM(`
      <header class="public-site-header">
        <a class="public-brand" href="/?term=2025">FTE-SSC</a>
        <nav class="public-nav">
          <a href="/?term=2025#projects">Projects</a>
          <a href="/?term=2025#funds">Finance</a>
          <a href="/attendance?term=2025">Attendance</a>
        </nav>
        <div class="public-header-actions">
          <button type="button" class="public-header-admin">Admin login</button>
          <button type="button" class="public-menu-trigger" aria-label="Menu">Menu</button>
        </div>
        <div id="public-mobile-menu">
          <nav>
            <a id="m-finance" href="/?term=2025#funds">Finance</a>
            <a id="m-orphan" href="/?term=2025#missing">Orphan</a>
            <button id="m-admin" type="button" class="public-mobile-admin-trigger">Admin login</button>
          </nav>
        </div>
      </header>
    `);
    const win = dom.window as Window & typeof globalThis;
    vi.stubGlobal("HTMLElement", win.HTMLElement);
    // Stub getClientRects so visible desktop targets qualify in jsdom.
    for (const el of win.document.querySelectorAll(
      ".public-brand, .public-nav a, .public-header-admin",
    )) {
      (el as HTMLElement).getClientRects = () => [{} as DOMRect] as unknown as DOMRectList;
    }
    return {
      dom,
      win,
      header: win.document.querySelector<HTMLElement>("header")!,
      menu: win.document.getElementById("public-mobile-menu")!,
      trigger: win.document.querySelector<HTMLElement>(".public-menu-trigger")!,
      brand: win.document.querySelector<HTMLElement>(".public-brand")!,
      desktopFinance: win.document.querySelector<HTMLElement>(
        '.public-nav a[href="/?term=2025#funds"]',
      )!,
      desktopAdmin: win.document.querySelector<HTMLElement>(".public-header-admin")!,
      mobileFinance: win.document.getElementById("m-finance")!,
      mobileOrphan: win.document.getElementById("m-orphan")!,
      mobileAdmin: win.document.getElementById("m-admin")!,
    };
  }

  it("transfers focus to the matching desktop nav link, admin trigger, or brand fallback, and leaves outside focus untouched", async () => {
    const h = await createHeaderDom();
    try {
      expect(
        chooseDesktopMenuCloseFocusTarget({
          activeElement: h.mobileFinance,
          menu: h.menu,
          menuTrigger: h.trigger,
          header: h.header,
        }),
      ).toBe(h.desktopFinance);

      expect(
        chooseDesktopMenuCloseFocusTarget({
          activeElement: h.mobileAdmin,
          menu: h.menu,
          menuTrigger: h.trigger,
          header: h.header,
        }),
      ).toBe(h.desktopAdmin);

      expect(
        chooseDesktopMenuCloseFocusTarget({
          activeElement: h.mobileOrphan,
          menu: h.menu,
          menuTrigger: h.trigger,
          header: h.header,
        }),
      ).toBe(h.brand);

      expect(
        chooseDesktopMenuCloseFocusTarget({
          activeElement: h.trigger,
          menu: h.menu,
          menuTrigger: h.trigger,
          header: h.header,
        }),
      ).toBe(h.brand);

      expect(
        chooseDesktopMenuCloseFocusTarget({
          activeElement: h.brand,
          menu: h.menu,
          menuTrigger: h.trigger,
          header: h.header,
        }),
      ).toBeNull();
    } finally {
      h.win.close();
      vi.unstubAllGlobals();
    }
  });
});
