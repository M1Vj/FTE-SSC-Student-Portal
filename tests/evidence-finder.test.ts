import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  buildEvidenceIndex,
  evidenceSearchIsActive,
  filterEvidence,
  EvidenceFinder,
} from "../src/components/public/evidence-finder";
import { CURRENT_PUBLICATION, PUBLIC_TERMS } from "../src/domain/public-board-fixture";

const term = { ...PUBLIC_TERMS[0], isCurrent: true };

describe("evidence finder index", () => {
  const items = buildEvidenceIndex(CURRENT_PUBLICATION, term);

  it("keeps projects, records, and reports in one term-owned index", () => {
    expect(items).toHaveLength(
      CURRENT_PUBLICATION.projects.length +
        CURRENT_PUBLICATION.records.length +
        CURRENT_PUBLICATION.reports.length,
    );
    expect(new Set(items.map((item) => item.kind))).toEqual(
      new Set(["project", "record", "report"]),
    );
    expect(items.every((item) => item.termId === term.id)).toBe(true);
  });

  it("matches IDs, titles, summaries, and document types without changing item order", () => {
    expect(filterEvidence(items, "PROJ-2026-001", "all").map((item) => item.id)).toEqual([
      "PROJ-2026-001",
    ]);
    expect(filterEvidence(items, "minutes", "record").every((item) => item.kind === "record")).toBe(
      true,
    );
    const reportMatches = filterEvidence(items, "Annual Report", "all");
    expect(reportMatches.length).toBeGreaterThan(0);
    expect(reportMatches.every((item) => item.kind === "report")).toBe(true);
    expect(filterEvidence(items, "", "project").map((item) => item.id)).toEqual(
      CURRENT_PUBLICATION.projects.map((project) => project.id),
    );
  });

  it("returns no results for an unmatched query", () => {
    expect(filterEvidence(items, "does-not-exist", "all")).toEqual([]);
  });

  it("only activates the result catalog for a query or explicit type filter", () => {
    expect(evidenceSearchIsActive("", "all")).toBe(false);
    expect(evidenceSearchIsActive("   ", "all")).toBe(false);
    expect(evidenceSearchIsActive("funds", "all")).toBe(true);
    expect(evidenceSearchIsActive("", "project")).toBe(true);
  });

  it("builds one stable section hash for every document result", () => {
    const documentItems = items.filter((item) => item.kind !== "project");

    expect(documentItems.length).toBeGreaterThan(0);
    expect(documentItems.every((item) => item.href.split("#").length === 2)).toBe(true);
    expect(documentItems.every((item) => !item.href.includes("#evidence#"))).toBe(true);
    expect(
      documentItems.every((item) => item.href.startsWith("/?term=") && item.href.includes("#")),
    ).toBe(true);
  });
});

describe("EvidenceFinder markup contract", () => {
  it("exposes an accessible search and type filters", () => {
    const markup = renderToStaticMarkup(
      createElement(EvidenceFinder, { publication: CURRENT_PUBLICATION, term }),
    );

    expect(markup).toContain('data-evidence-finder="true"');
    expect(markup).toContain('type="search"');
    expect(markup).toContain('aria-label="Search published evidence"');
    expect(markup).toContain('role="group"');
    expect(markup).toContain('aria-label="Filter evidence by type"');
    expect(markup).toContain('aria-label="Search published evidence"');
    expect(markup).not.toContain("mock");
    expect(markup).not.toContain("updated");
  });

  it("keeps the initial search compact without rendering the result catalog", () => {
    const markup = renderToStaticMarkup(
      createElement(EvidenceFinder, { publication: CURRENT_PUBLICATION, term }),
    );

    expect(markup).not.toContain("Search to explore published evidence");
    expect(markup).not.toContain("Close results");
    expect(markup).not.toContain('href="/projects/project-basa?term=ay-2026-2027-first-semester"');
    expect(markup).not.toContain("Read published evidence");
  });
});
