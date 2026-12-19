import { publicPublication } from "../src/domain/amount-masking";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: vi.fn() }) }));
import { OfficerDirectory } from "../src/components/public/officer-directory";
import { AbstractHero } from "../src/components/public/abstract-hero";
import { ProjectsShowcase } from "../src/components/public/projects-showcase";
import { FundsOverview } from "../src/components/public/funds-overview";
import { CURRENT_PUBLICATION, PUBLIC_TERMS } from "../src/domain/public-board-fixture";

const term = { ...PUBLIC_TERMS[0], isCurrent: true };
const officerEngineSource = readFileSync(
  resolve(process.cwd(), "src/components/public/officers/officers.engine.ts"),
  "utf8",
);

describe("adaptive public design", () => {
  it("keeps the council opener content-sized while retaining fixed standalone heroes", () => {
    const css = readFileSync(resolve(process.cwd(), "styles/globals.css"), "utf8");
    const baseHeroRule = css.match(/(?:^|\n)\.hero\s*\{([^}]*)\}/)?.[1];

    expect(baseHeroRule).toBeDefined();
    expect(baseHeroRule).not.toMatch(/(?:^|\n)\s*(?:min-)?height\s*:/);
    expect(css).toMatch(
      /\.hero:not\(\.council-opening\):not\(\.project-showcase-heading\)\s*\{[^}]*\bheight:\s*360px;[^}]*\bmin-height:\s*360px;/,
    );
  });

  it.each([0, 1, 2, 5, 13])("renders every appointment in a %i-officer publication", (count) => {
    const people = Array.from({ length: count }, (_, index) => ({
      id: `person-${index}`,
      name: `Officer ${index}`,
      email: "",
      officeHours: "",
    }));
    const publication = {
      ...CURRENT_PUBLICATION,
      people,
      appointments: people.map((person) => ({
        id: `appointment-${person.id}`,
        personId: person.id,
        termId: term.id,
        position: "Representative for Student Welfare and Community Partnerships",
        committee: "",
      })),
      meetings: [],
      attendance: [],
      officerAttendance: [],
    };
    const markup = renderToStaticMarkup(createElement(OfficerDirectory, { publication, term }));
    expect(markup.match(/data-officer-card="true"/g)?.length ?? 0).toBe(count);
    expect(markup).not.toContain("/mock/officers/");
    expect(markup).not.toContain("0%");
    expect(markup).not.toContain('class="attendance-row"');
    if (count) {
      expect(markup).toContain(
        'id="dialogBreakdown" role="group" aria-label="Attendance status totals"',
      );
      expect(markup).toContain("0 held meetings");
      expect(officerEngineSource).toContain(
        'dialogAttendanceCount.textContent = `${breakdown.total} held ${breakdown.total === 1 ? "meeting" : "meetings"}`;',
      );
      expect(officerEngineSource).toContain(
        'dialogEmail.textContent = person.email || "Not published";',
      );
      expect(officerEngineSource).toContain(
        'dialogHours.textContent = person.officeHours || "Not published";',
      );
    } else expect(markup).toContain("No officers published for this semester.");
  });

  it("does not assign another person's portrait when people reorder", () => {
    const publication = {
      ...CURRENT_PUBLICATION,
      people: [...CURRENT_PUBLICATION.people].reverse(),
    };
    const markup = renderToStaticMarkup(createElement(OfficerDirectory, { publication, term }));
    expect(markup).toMatch(/data-officer-id="A"[\s\S]*?officer-1/);
    expect(markup).not.toContain("officer-5");
  });

  it("renders a placeholder avatar for empty or space-only names (loop-robust-r9)", () => {
    const people = [
      { id: "person-empty", name: "", email: "", officeHours: "" },
      { id: "person-spacey", name: "   ", email: "", officeHours: "" },
      { id: "person-padded", name: "  Ana   Santos  ", email: "", officeHours: "" },
    ];
    const publication = {
      ...CURRENT_PUBLICATION,
      people,
      appointments: people.map((person) => ({
        id: `appointment-${person.id}`,
        personId: person.id,
        termId: term.id,
        position: "Representative",
        committee: "",
      })),
      meetings: [],
      attendance: [],
    };
    const markup = renderToStaticMarkup(createElement(OfficerDirectory, { publication, term }));

    expect(markup.match(/class="officer-initials" aria-hidden="true"/g)).toHaveLength(3);
    expect(markup).toContain('aria-hidden="true">AS</span>');
    expect(markup.match(/class="officer-initials" aria-hidden="true">\?/g)).toHaveLength(2);
  });

  it.each([0, 1, 8, 20])("keeps the opening independent of %i projects", (count) => {
    const projects = Array.from({ length: count }, (_, index) => ({
      ...CURRENT_PUBLICATION.projects[0],
      id: `project-${index}`,
    }));
    const publication = { ...CURRENT_PUBLICATION, projects };
    const markup = renderToStaticMarkup(
      createElement(AbstractHero, { publication, term, historical: false }),
    );
    expect(markup).not.toContain("data-hero-projects");
    expect(markup).toContain('aria-roledescription="carousel"');
    expect(markup).toContain("data-event-hero");
    expect(markup).not.toContain("data-overview-financial-pulse");
  });

  it("distinguishes unpublished finances from zero without abbreviating large amounts", () => {
    const publication = {
      ...CURRENT_PUBLICATION,
      funds: {
        ...CURRENT_PUBLICATION.funds,
        outflowCents: null,
        committedCents: 0,
        availableCents: 123456789012,
      },
    };
    const markup = renderToStaticMarkup(
      createElement(FundsOverview, { publication: publicPublication(publication), term }),
    );
    expect(markup).toContain("Unavailable");
    expect(markup).toContain("₱0<span");
    expect(markup).toContain("₱1,***,***,***<span");
  });

  it.each([0, 1, 2, 8, 20])("adapts the project composition to %i published projects", (count) => {
    const projects = Array.from({ length: count }, (_, index) => ({
      ...CURRENT_PUBLICATION.projects[0],
      id: `project-${index}`,
    }));
    const markup = renderToStaticMarkup(
      createElement(ProjectsShowcase, {
        publication: { ...CURRENT_PUBLICATION, projects },
        term,
      }),
    );
    // r44: dual-class contract (public-* stable hook + fte-* theme) —
    // match the token inside class="...", not an exact single-class string.
    expect(markup.match(/class="[^"]*\bpublic-project-gallery-card\b[^"]*"/g)?.length ?? 0).toBe(
      Math.min(count, 3),
    );
    expect(markup.match(/data-featured-project="true"/g)?.length ?? 0).toBe(count ? 1 : 0);
    if (count > 3) expect(markup).toContain(`View all ${count} projects`);
    if (count === 0) expect(markup).toContain("No project evidence is published for this term.");
  });

  // smoke-only static-pin (r18 fixme, r53 tag note): single-visible-officer
  // mobile CSS contract only; swipe/dot/arrow sync needs a touch runtime
  // (see fixme below). No behavior assertions — CSS contract only.
  // Round 18 additive pin: single-visible-officer mobile contract — one
  // officer per viewport driven by full-width pitch + snap, never by hiding
  // siblings (scroll position and activeIndex stay in sync).
  it("shows one officer per viewport on mobile without hiding siblings", () => {
    const css = readFileSync(resolve(process.cwd(), "src/design-system/patterns.css"), "utf8");

    // Full-width pitch + centered snap stop per card.
    expect(css).toMatch(
      /@media \(max-width: 640px\)[\s\S]*?\.council-roster--scrollable \{[\s\S]*?--officer-pitch: calc\(100% \+ 16px\)/,
    );
    expect(css).toMatch(
      /@media \(max-width: 640px\)[\s\S]*?\.council-roster--scrollable \.council-person \{[\s\S]*?flex: 0 0 100%;[\s\S]*?scroll-snap-align: center;[\s\S]*?scroll-snap-stop: always;/,
    );
    // No absolute hiding: siblings stay visible so scroll + activeIndex sync.
    expect(css).toMatch(
      /@media \(max-width: 640px\)[\s\S]*?\.council-roster--scrollable \.council-person:not\(\.is-mobile-active\) \{[\s\S]*?visibility: visible;/,
    );
    // r44: block-scoped (no sibling hiding inside the :not rule itself).
    // [^}]* keeps the check inside the rule block so unrelated later
    // `display: none` rules (desktop dots, details marker) can't false-match.
    expect(css).not.toMatch(
      /@media \(max-width: 640px\)[\s\S]*?\.council-person:not\(\.is-mobile-active\) \{[^}]*display:\s*none/,
    );
    // fixme(r18): one-card-per-swipe behavior + dot/arrow sync need a touch
    // runtime; static pins cover the CSS contract only.
  });
});
