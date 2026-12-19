import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EvidenceFinder, normalizeEvidenceText } from "../src/components/public/evidence-finder";
import { ProjectsShowcase } from "../src/components/public/projects-showcase";
import { TermSelector } from "../src/components/public/term-selector";
import { CURRENT_PUBLICATION, PUBLIC_TERMS } from "../src/domain/public-board-fixture";

const currentTerm = { ...PUBLIC_TERMS[0], isCurrent: true };

describe("public term and interaction accessibility contracts", () => {
  it("keeps Semester in the selector accessible name even when its visual label is hidden", () => {
    const markup = renderToStaticMarkup(
      createElement(TermSelector, {
        terms: PUBLIC_TERMS.map((candidate) => ({
          ...candidate,
          isCurrent: candidate.slug === currentTerm.slug,
        })),
        currentTerm,
        value: currentTerm.slug,
        onChange: () => undefined,
      }),
    );

    // Round-3 review: aria-labelledby wins over aria-label, so shipping both
    // made the aria-label dead code. The trigger must name itself through
    // labelledby (label + value), and a hidden visual label still contributes
    // its text to the accessible name.
    expect(markup).not.toMatch(/aria-label="Semester:/u);
    const labelledBy = markup.match(/aria-labelledby="([^"]+)"/u)?.[1]?.split(" ");
    expect(labelledBy).toHaveLength(2);
    for (const id of labelledBy ?? []) {
      expect(markup, `labelledby target ${id}`).toContain(`id="${id}"`);
    }
    expect(markup).toMatch(/id="[^"]*-value" class="term-selector-value"/u);
    expect(markup).toContain("First Semester");
    expect(markup).toContain('class="term-selector-label"');
    expect(markup).toContain("Semester");
  });

  it("renders an atomic polite status region for project selection changes", () => {
    const markup = renderToStaticMarkup(
      createElement(ProjectsShowcase, { publication: CURRENT_PUBLICATION, term: currentTerm }),
    );

    expect(markup).toContain('data-project-selection-announcement="true"');
    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-live="polite"');
    expect(markup).toContain('aria-atomic="true"');
  });

  it("normalizes evidence search text with locale-invariant lowercase", () => {
    expect(normalizeEvidenceText("TITLE ID · FIRST SEMESTER")).toBe("title id · first semester");
  });

  it("keeps the finder bound to the selected publication term", () => {
    const markup = renderToStaticMarkup(
      createElement(EvidenceFinder, { publication: CURRENT_PUBLICATION, term: currentTerm }),
    );

    expect(markup).toContain(`data-term="${currentTerm.slug}"`);
    expect(markup).toContain("Search published projects, records, and reports.");
  });

  it("stays in bounds when the term list shrinks to a single option (loop-robust-r9)", () => {
    const onlyTerm = { ...PUBLIC_TERMS[0], isCurrent: true };
    const markup = renderToStaticMarkup(
      createElement(TermSelector, {
        terms: [onlyTerm],
        currentTerm: onlyTerm,
        value: onlyTerm.slug,
        onChange: () => undefined,
      }),
    );

    expect(markup).toContain("-option-0");
    expect(markup).not.toContain("-option-1");
    expect(markup).not.toMatch(/aria-label="Semester:/u);
    expect(markup).toMatch(/aria-labelledby="[^"]*-value"/u);
    expect(markup).toMatch(/id="[^"]*-value" class="term-selector-value"/u);
    expect(markup).toContain("First Semester");
    // The activeIndex clamp itself is a client-side effect (sortedTerms.length);
    // static markup covers the bounded render — keyboard interaction is
    // covered by tests/e2e/term-state-resets.spec.ts.
  });

  it("keeps the semester trigger on the unified button contract (E-BI)", () => {
    const markup = renderToStaticMarkup(
      createElement(TermSelector, {
        terms: PUBLIC_TERMS.map((candidate) => ({
          ...candidate,
          isCurrent: candidate.slug === currentTerm.slug,
        })),
        currentTerm,
        value: currentTerm.slug,
        onChange: () => undefined,
      }),
    );

    expect(markup).toContain('type="button"');
    expect(markup).toContain('class="term-selector-trigger"');
    expect(markup).toContain('aria-haspopup="listbox"');
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain("aria-controls=");
    expect(markup).not.toContain("disabled");
  });

  it("disables the semester trigger when no semesters are available (E-BI)", () => {
    const markup = renderToStaticMarkup(
      createElement(TermSelector, {
        terms: [],
        currentTerm: undefined,
        value: "",
        onChange: () => undefined,
      }),
    );

    expect(markup).toContain('type="button"');
    expect(markup).toContain("disabled");
    expect(markup).toContain("No semester selected");
  });
});
