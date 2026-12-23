import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const publicExperienceCss = readFileSync(
  resolve(process.cwd(), "styles/public-experience.css"),
  "utf8",
);

function projectReducedMotionBlock(): string {
  const marker = "/* Reduced motion for public project imagery:";
  const markerIndex = publicExperienceCss.indexOf(marker);
  if (markerIndex < 0) return "";

  const block = publicExperienceCss.slice(markerIndex);
  return block.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/)?.[1] ?? "";
}

describe("public project image reduced-motion contract", () => {
  it("removes image and card transforms while preserving the interactive surface", () => {
    const block = projectReducedMotionBlock();

    expect(block).toContain(".public-project-showcase-card");
    expect(block).toContain(".public-project-card-image");
    expect(block).toContain(".public-project-photo-frame img");
    expect(block).toContain("transition: none;");
    expect(block).toContain("transform: none !important;");
    expect(block).not.toMatch(/transform:\s*scale\(/);
  });
});

describe("hero handoff animation properties", () => {
  it("keeps all nine event copy and image keyframes on transform and opacity", () => {
    const css = readFileSync(resolve(process.cwd(), "styles/reference-hero-handoff.css"), "utf8");
    const keyframes = [
      ...css.matchAll(/@keyframes reference-event-(?:copy|image)-[\w-]+ \{([\s\S]*?)\n\}/g),
    ];
    expect(keyframes).toHaveLength(9);
    for (const [, body] of keyframes) {
      const properties = [...body.matchAll(/([a-z-]+)\s*:/g)].map((match) => match[1]);
      expect(properties.length).toBeGreaterThan(0);
      expect(properties.every((property) => ["transform", "opacity"].includes(property))).toBe(
        true,
      );
    }
  });
});

// Round 18 additive pins: reduced-motion coverage for hero / officer /
// hash-scroll / documents / abstract surfaces. Static source/CSS pins only
// (smoke-only static-pin); animated-behavior verification needs runtime
// (see fixme notes).
// r53 tag note: every describe below is a smoke-only static pin (vitest has no
// tag runner here); animated-behavior proof lives in runtime e2e, never in
// these static pins.

// smoke-only static-pin (r18 fixme): hero reduced-motion wiring only.
describe("round-18 hero reduced-motion pin", () => {
  const eventsCss = readFileSync(resolve(process.cwd(), "src/design-system/events.css"), "utf8");
  const eventHeroSource = readFileSync(
    resolve(process.cwd(), "src/components/public/event-hero.tsx"),
    "utf8",
  );

  it("freezes hero controls and hides the outgoing image under reduced motion", () => {
    expect(eventsCss).toContain(".event-hero-image[data-outgoing");
    expect(eventsCss).toContain("visibility: hidden");
    expect(eventsCss).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.event-hero-controls button/,
    );
    expect(eventHeroSource).toContain('window.matchMedia("(prefers-reduced-motion: reduce)"');
    // fixme(r18): rotation actually stopping + outgoing-image swap timing need
    // runtime (canRotateEventHero gates); static pins cover CSS + gate wiring only.
  });
});

// Static source/CSS pin for the vertical officer deck. Scroll timing and
// transform values still need a browser runtime check.
describe("reference officer deck reduced-motion pin", () => {
  const officersCss = ["styles/reference-officers-base.css", "styles/reference-officers.css"]
    .map((path) => readFileSync(resolve(process.cwd(), path), "utf8"))
    .join("\n");
  const officerEngineSource = readFileSync(
    resolve(process.cwd(), "src/components/public/officers/officers.engine.ts"),
    "utf8",
  );

  it("uses immediate deck progress and disables officer motion under reduced motion", () => {
    expect(officersCss).toContain("@media (prefers-reduced-motion: reduce)");
    expect(officersCss).toContain(".public-officers-section *");
    expect(officersCss).toContain("scroll-behavior: auto !important");
    expect(officersCss).toContain("animation-duration: 0.01ms !important");
    expect(officersCss).toContain("transition-duration: 0.01ms !important");
    expect(officersCss).toContain(".public-officers-section .attendance-row");
    expect(officersCss).toContain(".public-officers-section .attendance-stacked-bar");
    expect(officerEngineSource).toContain(
      'const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");',
    );
    expect(officerEngineSource).toMatch(
      /if \(reduced \|\| drag\) \{\s*visualProgress = targetProgress;/,
    );
    expect(officerEngineSource).not.toContain("window.scrollTo(0, targetY)");
  });
});

// smoke-only static-pin (r18 fixme): hash/to-top scroll branching only.
describe("round-18 hash-scroll reduced-motion pin", () => {
  const shellSource = readFileSync(
    resolve(process.cwd(), "src/components/public/public-shell.tsx"),
    "utf8",
  );
  const globalsCss = readFileSync(resolve(process.cwd(), "styles/globals.css"), "utf8");

  it("uses instant jumps for hash scroll under reduced motion (to-top removed by owner)", () => {
    expect(shellSource).toMatch(
      /!window\.matchMedia\("\(prefers-reduced-motion: reduce\)"\)\.matches\s*\?\s*"smooth"\s*:\s*"instant"/,
    );
    expect(shellSource).not.toContain("ScrollToTopButton");
    expect(globalsCss).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?scroll-behavior: auto/,
    );
    // fixme(r18): actual smooth-vs-auto scroll behavior needs a browser;
    // static pins cover the branching source only.
  });
});

// smoke-only static-pin (r18 fixme): documents reduce blocks only.
describe("round-18 documents reduced-motion pin", () => {
  const documentsCss = readFileSync(
    resolve(process.cwd(), "src/design-system/reference-documents.css"),
    "utf8",
  );

  it("removes row motion and forces instant tabpanel scrolling", () => {
    expect(documentsCss).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.public-document-library-row \{[\s\S]*?transition: none/,
    );
    expect(documentsCss).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?scroll-behavior: auto/,
    );
    // fixme(r18): animated tabpanel transitions need runtime; static pins
    // cover the reduce blocks only.
  });
});

// smoke-only static-pin (r18 fixme): abstract canvas wiring only.
describe("round-18 abstract reduced-motion pin", () => {
  const abstractSource = readFileSync(
    resolve(process.cwd(), "src/components/public/abstract-background.tsx"),
    "utf8",
  );
  const shellCss = readFileSync(
    resolve(process.cwd(), "src/design-system/reference-shell.css"),
    "utf8",
  );

  it("paints the abstract canvas still and freezes ambient drift", () => {
    expect(abstractSource).toContain('window.matchMedia("(prefers-reduced-motion: reduce)"');
    expect(abstractSource).toContain("paintStill()");
    expect(shellCss).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.reference-ambient/,
    );
    // fixme(r18): canvas rAF actually stopping + still-frame paint need
    // runtime; static pins cover the media-query wiring only.
  });
});

describe("fluid background reduced-motion pin", () => {
  const fluidSource = readFileSync(
    resolve(process.cwd(), "src/components/public/fluid-background.tsx"),
    "utf8",
  );

  it("paints the fluid canvas still and cancels continuous rAF loop under reduced motion", () => {
    expect(fluidSource).toContain('window.matchMedia("(prefers-reduced-motion: reduce)"');
    expect(fluidSource).toContain("paintStill()");
    expect(fluidSource).toContain("cancelAnimationFrame(raf)");
  });
});

describe("reference shell transition scoping and reduced-motion pin", () => {
  const shellCss = readFileSync(
    resolve(process.cwd(), "src/design-system/reference-shell.css"),
    "utf8",
  );

  it("lets transform-only WAAPI morph without a CSS paint transition or permanent layer hint", () => {
    expect(shellCss).not.toContain(
      ".public-site-header:not(.public-navigation-fallback) {\n  --public-shell-header-height: 88px;\n  --public-header-height-scrolled: 58px;\n  width: min(var(--reference-shell-width), calc(100% - 2 * var(--reference-shell-gutter)));\n  min-height: 88px;\n  height: auto;\n  max-height: none;\n  margin-inline: auto;\n  top: 12px;\n  border: 1px solid transparent;\n  border-radius: 28px;\n  background: transparent;\n  box-shadow: none;\n  backdrop-filter: none;\n  -webkit-backdrop-filter: none;\n  transition: all 0.45s",
    );
    expect(shellCss).toMatch(
      /\.public-site-header:not\(\.public-navigation-fallback\)[\s\S]*?transition:\s*none/,
    );
    expect(shellCss).not.toContain("will-change: width, top, height, border-radius, transform");
    expect(shellCss).toMatch(/\.public-header-inner[\s\S]*?transition:\s*none/);
  });

  it("disables all transitions and transforms under prefers-reduced-motion: reduce", () => {
    const reduceBlockMatch = shellCss.match(
      /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/,
    );
    expect(reduceBlockMatch).not.toBeNull();
    const block = reduceBlockMatch![1];
    expect(block).toContain(".public-site-header:not(.public-navigation-fallback)");
    expect(block).toContain(".public-header-inner");
    expect(block).toContain(".feedback-fab");
    expect(block).toContain("transition: none !important;");
    expect(block).toContain("transform: none !important;");
  });
});
