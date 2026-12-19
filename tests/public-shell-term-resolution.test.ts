import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  CURRENT_TERM_SLUG as current,
  HISTORICAL_TERM_SLUG as historical,
  PUBLIC_TERMS,
} from "@/domain/public-board-fixture";
import { PublicShell } from "@/components/public/public-shell";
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

function renderShell(): string {
  const shell = createElement(
    PublicShell,
    shellProps as ComponentProps<typeof PublicShell>,
    "Events",
  );
  return renderToStaticMarkup(createElement(PublicThemeProvider, null, shell));
}

describe("semester links in the public shell", () => {
  it("keeps historical links while navigation is loading", () => {
    route.pathname = `${historicalPath}/events`;
    route.query = "pending";
    const markup = renderShell();
    expect(markup).toContain("Loading portal navigation");
    expect(markup).toContain(`href="/?term=${historical}#main-content"`);
    expect(markup).toContain(`href="/?term=${historical}#projects"`);
    expect(markup).toContain('class="term-selector-name-token">Second Semester</span>');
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
    expect(markup).toContain(`href="/?term=${expected}#projects"`);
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
