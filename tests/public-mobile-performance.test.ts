import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OfficerDirectory } from "@/components/public/officer-directory";
import { CURRENT_PUBLICATION, PUBLIC_TERMS } from "@/domain/public-board-fixture";
import { ToastProvider } from "@/components/ui/toast";

const root = process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

describe("mobile performance optimization contracts", () => {
  const mobileMemoryCss = read("styles/public-mobile-memory.css");
  const publicServicesCss = read("styles/public-services.css");
  const designPolishCss = read("styles/public-design-polish.css");
  const adminFoundationCss = read("styles/admin-foundation.css");
  const officersEngine = read("src/components/public/officers/officers.engine.ts");
  const publicShell = read("src/components/public/public-shell.tsx");
  const feedbackDialog = read("src/components/public/feedback-dialog.tsx");
  const fundsOverview = read("src/components/public/funds-overview.tsx");
  const documentsLibrary = read("src/components/public/documents-library.tsx");

  it("disables scroll-driven view() animations and hero clip-path inside the mobile media query only", () => {
    expect(mobileMemoryCss).toContain(
      "@media (hover: none), (pointer: coarse), (max-width: 767px)",
    );
    expect(mobileMemoryCss).toContain(".home-hero .event-hero");
    expect(mobileMemoryCss).toContain(".home-hero .home-hero-copy");
    expect(mobileMemoryCss).toContain(".project-showcase-rail > .project-showcase-card");
    expect(mobileMemoryCss).toContain(".all-projects-card");
    expect(mobileMemoryCss).toContain("animation: none !important;");
    expect(mobileMemoryCss).toContain("animation-timeline: auto !important;");
    expect(mobileMemoryCss).toContain("clip-path: none !important;");
    expect(mobileMemoryCss).not.toMatch(/\*\s*\{[^}]*animation:\s*none/);
  });

  it("caps decorative and surface mobile box-shadows and removes dark-mode 100vmax spreads", () => {
    expect(mobileMemoryCss).toMatch(
      /\.home-hero \.event-hero::after\s*\{\s*box-shadow:\s*none !important;/,
    );
    // The footer is a flat band and the header shadow belongs to the pill, not its box.
    expect(read("styles/public-footer.css")).not.toMatch(/box-shadow|background-image|::after/);
    expect(mobileMemoryCss).not.toMatch(
      /\.public-site-header,\s*\.reference-shell[^{]*\{\s*box-shadow/,
    );
    expect(mobileMemoryCss).toContain('[data-theme="dark"] .reference-shell .event-index');
    expect(mobileMemoryCss).toContain("box-shadow: none;");
    expect(publicServicesCss).toMatch(
      /\[data-theme="dark"\] \.reference-shell\.reference-shell \.event-index\.public-service-page\s*\{[^}]*box-shadow:\s*none;/s,
    );
  });

  it("renders every officer portrait in the server markup and leaves loading order to the browser", () => {
    const people = Array.from({ length: 6 }, (_, index) => ({
      ...CURRENT_PUBLICATION.people[0],
      id: `person-${index}`,
      name: `Officer ${index + 1}`,
      portraitPath: `/images/officers/officer-${index + 1}.webp`,
    }));
    const appointments = people.map((person, index) => ({
      ...CURRENT_PUBLICATION.appointments[0],
      id: `appt-${index}`,
      personId: person.id,
      sortOrder: index,
    }));
    const markup = renderToStaticMarkup(
      createElement(
        ToastProvider,
        null,
        createElement(OfficerDirectory, {
          publication: { ...CURRENT_PUBLICATION, people, appointments },
          term: { ...PUBLIC_TERMS[0], isCurrent: true },
        }),
      ),
    );
    const srcs = markup.match(/ src="\/images\/officers\/officer-\d+\.webp"/g) ?? [];
    const cardImages = markup.match(/<img[^>]*alt="Portrait of [^>]*>/g) ?? [];
    expect(srcs).toHaveLength(6);
    expect(cardImages).toHaveLength(6);
    for (const image of cardImages) {
      expect(image).toContain('loading="lazy"');
      expect(image).toContain('decoding="async"');
    }
    expect(markup).not.toContain("data-deferred-src");
    // Nothing runs per frame for the grid itself.
    expect(officersEngine).not.toMatch(/addEventListener\("(?:scroll|pointermove)"/);
  });

  it("guards mobile scroll/resize listeners and replaces quadratic document anchor filtering", () => {
    expect(publicShell).toContain("isSectionNavVisible");
    expect(publicShell).toContain("if (viewport && nextWidth === viewport) return;");
    expect(feedbackDialog).toContain("cachedEndThreshold");
    expect(feedbackDialog).toContain("new ResizeObserver(refreshEndThreshold)");
    // The spending panel has no scripted layout, so it needs no scroll listener.
    expect(fundsOverview).not.toMatch(/addEventListener\("scroll"/);
    expect(documentsLibrary).toContain("filteredAnchorSet");
    expect(documentsLibrary).not.toContain("!filteredItems.some(");
  });

  it("keeps a single scroll container on the mobile feedback dialog and strips admin mobile backdrop-filter", () => {
    expect(designPolishCss).toMatch(
      /:root \.public-feedback-dialog \.feedback-form\s*\{[^}]*overflow:\s*hidden;/s,
    );
    expect(adminFoundationCss).toMatch(
      /@media \(hover: none\), \(pointer: coarse\), \(max-width: 767\.98px\)\s*\{[\s\S]*?\.admin-mobile-nav,[\s\S]*?\.admin-kpi,[\s\S]*?\.admin-panel,[\s\S]*?backdrop-filter:\s*none !important;/,
    );
  });
});
