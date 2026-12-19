import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const carouselCss = readFileSync(
  resolve(process.cwd(), "styles/reference-projects-carousel.css"),
  "utf8",
);

const allProjectsSectionStart = carouselCss.indexOf(
  ".reference-shell.reference-shell .all-projects-page",
);
const allProjectsCss =
  allProjectsSectionStart >= 0 ? carouselCss.slice(allProjectsSectionStart) : "";

function extractBlock(source: string, selectorPattern: RegExp): string {
  const match = source.match(selectorPattern);
  expect(match, `Expected CSS block matching ${selectorPattern}`).not.toBeNull();
  return match![1];
}

function extractMediaBlock(source: string, query: string): string {
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matches = [
    ...source.matchAll(new RegExp(`@media\\s*${escaped}\\s*\\{([\\s\\S]*?)\\n\\}`, "g")),
  ];
  const relevant = matches.find((match) => match[1].includes(".all-projects-"));
  expect(relevant, `Expected @media ${query} block containing .all-projects- rules`).toBeDefined();
  return relevant![1];
}

describe("public /projects featured leading card layout (Q12)", () => {
  it("adds breathing room below the .all-projects-grid filter divider while preserving align-items: start", () => {
    expect(allProjectsSectionStart).toBeGreaterThan(-1);

    const gridRule = extractBlock(
      allProjectsCss,
      /(?:^|\n)\.reference-shell \.all-projects-grid\s*\{([^}]*)\}/,
    );

    expect(gridRule).toMatch(/border-top:\s*1px solid/);
    expect(gridRule).toMatch(/align-items:\s*start;/);

    const paddingMatch = gridRule.match(/padding(?:-top)?:\s*(\d+)px/);
    expect(paddingMatch).not.toBeNull();
    const desktopTopGap = Number(paddingMatch![1]);
    expect(desktopTopGap).toBeGreaterThanOrEqual(20);
    expect(desktopTopGap).toBeLessThanOrEqual(28);

    const mobileBlock = extractMediaBlock(allProjectsCss, "(max-width: 620px)");
    const mobileGridRule = extractBlock(
      mobileBlock,
      /\.reference-shell \.all-projects-grid\s*\{([^}]*)\}/,
    );
    const mobilePaddingMatch = mobileGridRule.match(/padding-top:\s*(\d+)px/);
    expect(mobilePaddingMatch).not.toBeNull();
    const mobileTopGap = Number(mobilePaddingMatch![1]);
    expect(mobileTopGap).toBeGreaterThanOrEqual(16);
    expect(mobileTopGap).toBeLessThanOrEqual(20);
  });

  it("stretches the featured project image full-height with object-fit: cover and zero bottom dead strip on desktop", () => {
    const featuredCardRule = extractBlock(
      allProjectsCss,
      /\n\n\.reference-shell \.all-projects-card\[data-featured="true"\]\s*\{([^}]*)\}/,
    );
    expect(featuredCardRule).toMatch(/align-items:\s*stretch;/);
    expect(featuredCardRule).toMatch(/padding:\s*0;/);
    expect(featuredCardRule).toMatch(/overflow:\s*hidden;/);

    const featuredImageRule = extractBlock(
      allProjectsCss,
      /(?:^|\n)\.reference-shell \.all-projects-card\[data-featured="true"\] \.all-projects-image\s*\{([^}]*)\}/,
    );
    expect(featuredImageRule).toMatch(/align-self:\s*stretch;/);
    expect(featuredImageRule).toMatch(/width:\s*100%;/);
    expect(featuredImageRule).toMatch(/height:\s*100%;/);
    expect(featuredImageRule).toMatch(/aspect-ratio:\s*auto;/);

    const imageImgRule = extractBlock(
      allProjectsCss,
      /(?:^|\n)\.reference-shell \.all-projects-image img\s*\{([^}]*)\}/,
    );
    expect(imageImgRule).toMatch(/width:\s*100%;/);
    expect(imageImgRule).toMatch(/height:\s*100%;/);
    expect(imageImgRule).toMatch(/object-fit:\s*cover;/);
    expect(imageImgRule).toMatch(/display:\s*block;/);
  });

  it("keeps featured card body vertically balanced without auto-margin voids and handles unavailable leading projects", () => {
    const featuredBodyRule = extractBlock(
      allProjectsCss,
      /(?:^|\n)\.reference-shell \.all-projects-card\[data-featured="true"\] \.all-projects-card-body\s*\{([^}]*)\}/,
    );
    expect(featuredBodyRule).toMatch(/align-self:\s*stretch;/);
    expect(featuredBodyRule).toMatch(/justify-content:\s*center;/);

    const featuredCtaRule = extractBlock(
      allProjectsCss,
      /\.reference-shell \.all-projects-card\[data-featured="true"\] \.all-projects-link,\s*\.reference-shell \.all-projects-card\[data-featured="true"\] \.all-projects-soon\s*\{([^}]*)\}/,
    );
    expect(featuredCtaRule).toMatch(/margin-top:\s*0;/);

    const emptySdgsRule = extractBlock(
      allProjectsCss,
      /\.reference-shell \.all-projects-card\[data-featured="true"\] \.all-projects-sdgs:empty\s*\{([^}]*)\}/,
    );
    expect(emptySdgsRule).toMatch(/display:\s*none;/);

    // Non-featured cards keep their bottom-anchored link margin-top: auto.
    const regularLinkRule = extractBlock(
      allProjectsCss,
      /(?:^|\n)\.reference-shell \.all-projects-card \.all-projects-link\s*\{([^}]*)\}/,
    );
    expect(regularLinkRule).toMatch(/margin-top:\s*auto;/);
  });

  it("falls back cleanly to a flush top-photo stacked layout on tablet/mobile viewports", () => {
    const tabletBlock = extractMediaBlock(allProjectsCss, "(max-width: 900px)");
    expect(tabletBlock).toMatch(
      /\.reference-shell \.all-projects-card\[data-featured="true"\]\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/,
    );

    const tabletFeaturedImage = extractBlock(
      tabletBlock,
      /\.reference-shell \.all-projects-card\[data-featured="true"\] \.all-projects-image\s*\{([^}]*)\}/,
    );
    expect(tabletFeaturedImage).toMatch(/align-self:\s*auto;/);
    expect(tabletFeaturedImage).toMatch(/width:\s*100%;/);
    expect(tabletFeaturedImage).toMatch(/height:\s*auto;/);
    expect(tabletFeaturedImage).toMatch(/min-height:\s*0;/);
    expect(tabletFeaturedImage).toMatch(/aspect-ratio:\s*16\s*\/\s*10;/);

    const mobileBlock = extractMediaBlock(allProjectsCss, "(max-width: 620px)");
    expect(mobileBlock).toMatch(
      /\.reference-shell \.all-projects-card\[data-featured="true"\] \.all-projects-image\s*\{[^}]*aspect-ratio:\s*16\s*\/\s*9;/,
    );
    expect(mobileBlock).toMatch(
      /\.reference-shell \.all-projects-card\[data-featured="true"\] \.all-projects-card-body\s*\{[^}]*padding:\s*20px;/,
    );
  });

  it("preserves dark theme and non-public featured card surface overrides", () => {
    expect(allProjectsCss).toMatch(
      /\[data-theme="dark"\] \.reference-shell \.all-projects-card\[data-featured="true"\]\s*\{[^}]*background:\s*#11243b;/,
    );
    expect(allProjectsCss).toMatch(
      /\[data-theme="dark"\]\s+\.reference-shell\s+\.all-projects-card\[data-featured="true"\]\[data-details-public="false"\]:hover\s*\{[^}]*background:\s*#11243b;/,
    );
  });
});
