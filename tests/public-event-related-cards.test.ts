import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (filePath: string) => readFileSync(resolve(root, filePath), "utf8");

const pageSource = read("app/(site)/(public-details)/events/[slug]/page.tsx");
const pageEventsCss = read("styles/events.css");
const dsEventsCss = read("src/design-system/events.css");

describe("event article related event cards (Q13)", () => {
  it("renders date and title inside the clickable related-event link with no standalone arrow button", () => {
    const relatedBlock = pageSource.match(
      /<nav className="event-article-related"[\s\S]*?<\/nav>/,
    )?.[0];

    expect(relatedBlock).toBeDefined();
    expect(relatedBlock).toContain('className="event-article-related-image"');
    expect(relatedBlock).toContain('className="event-article-related-copy"');
    expect(relatedBlock).toContain('className="event-article-related-date"');
    expect(relatedBlock).toContain('className="event-article-related-title"');
    expect(relatedBlock).toContain("{eventDateLabel(item.date)}");
    expect(relatedBlock).toContain("{item.title}");
    expect(relatedBlock).not.toContain("↗");
    expect(relatedBlock).not.toMatch(/<span\s+aria-hidden="true">/);
  });

  it.each([
    ["styles/events.css", pageEventsCss],
    ["src/design-system/events.css", dsEventsCss],
  ])(
    "%s overlays related-card copy inside the image with a protective scrim and no 44px arrow column",
    (_label, css) => {
      expect(css).toContain(".reference-shell .event-article-related-grid > a");
      expect(css).toContain(".reference-shell .event-article-related-image::after");
      expect(css).toContain(
        "linear-gradient(\n    180deg,\n    transparent 22%,\n    rgb(6 17 38 / 55%) 58%,\n    rgb(6 17 38 / 92%) 100%\n  )",
      );
      expect(css).toContain("linear-gradient(155deg, #132c5c 0%, #0b1936 100%)");
      expect(css).toContain(".reference-shell .event-article-related-copy");
      expect(css).toContain("z-index: 2;");
      expect(css).toContain("color: rgba(226, 236, 252, 0.92);");
      expect(css).toContain("color: #ffffff;");
      expect(css).toContain("transform: scale(1.03);");

      expect(css).not.toContain("event-article-related a > :last-child");
      expect(css).not.toContain("event-article-related a > span:last-child");
      expect(css).not.toContain("event-article-related a > :nth-child(2)");
      expect(css).not.toContain("event-article-related a > span:nth-child(2)");
      expect(css).not.toMatch(
        /\.event-article-related(?:-grid >)?\s*a\s*\{[^}]*grid-template-columns\s*:/,
      );
      expect(css).not.toMatch(/\.event-article-related(?:-grid >)?\s*a\s*\{[^}]*border-bottom\s*:/);
      expect(css).not.toMatch(
        /\.event-article-related(?:-grid >)?\s*a\s*\{[^}]*padding-bottom:\s*16px/,
      );
    },
  );

  it("keeps reduced-motion guards and responsive 1-column mobile stack in place", () => {
    expect(pageEventsCss).toMatch(
      /@media \(max-width: 700px\)\s*\{[\s\S]*?event-article-related-grid/,
    );
    expect(dsEventsCss).toMatch(
      /@media \(max-width: 700px\)\s*\{[\s\S]*?event-article-related-grid/,
    );
    expect(dsEventsCss).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?event-article-related-image img[\s\S]*?transform:\s*none/,
    );
    expect(pageEventsCss).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.event-article img/,
    );
  });
});
