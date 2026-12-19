import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProjectDetails } from "@/components/public/project-details";
import { SamplePreviewProvider } from "@/components/ui/sample-preview";

describe("editorial project evidence", () => {
  it.each(
    (["Completed", "Ongoing", "Proposed"] as const).flatMap((status) => [
      { status, photos: [], documents: [] },
      {
        status,
        photos: ["Reading circle"],
        documents: [{ id: "DOC-TEST", label: "Delivery report" }],
      },
      {
        status,
        photos: ["Bookshelf"],
        documents: [
          { id: "DOC-TEST", label: "Delivery report" },
          { id: "DOC-TEST-2", label: "Completion report" },
        ],
      },
    ]),
  )("keeps $status verification accurate with $documents", ({ status, photos, documents }) => {
    const projectDetails = createElement(ProjectDetails, {
      publicationId: "PUB-TEST",
      termSlug: "historical-term",
      project: {
        id: "PROJ-TEST",
        slug: "test-story",
        name: "Reading circles",
        status,
        details: {
          description: "Small group reading support.",
          owner: "Education Committee",
          objectives: ["Support readers"],
          budgetPlannedCents: 10000,
          budgetSpentCents: 5000,
          linkedReceipt: "OR-TEST",
          timeline: "01 Aug 2026–31 Aug 2026",
          sdgs: "SDG 4 · Quality Education",
          currentStatus: `${status} · 50%`,
          accomplishment: [],
          photos,
          documents,
        },
      },
    } satisfies ComponentProps<typeof ProjectDetails>);
    const markup = renderToStaticMarkup(createElement(SamplePreviewProvider, null, projectDetails));

    expect(markup).toMatch(/<details[^>]*class="public-project-verification-disclosure"/);
    expect(markup).not.toMatch(/<details[^>]*\sopen(?:[\s=>])/);
    expect(markup).toContain("<summary>Verification details</summary>");
    expect(markup).toContain("PROJ-TEST");
    expect(markup).toContain("PUB-TEST");
    expect(markup).toContain("Education Committee");
    expect(markup).toContain(`${status} · 50%`);
    expect(markup).toContain('aria-label="50% reported progress"');
    expect(markup).toContain('stroke-dasharray="50 100"');
    const disclosure = markup.match(
      /<details[^>]*class="public-project-verification-disclosure"[^>]*>([\s\S]*?)<\/details>/,
    )?.[1];
    expect(disclosure).toBeDefined();
    const countLabel = (count: number, kind: string) =>
      `${count} ${kind} reference${count === 1 ? "" : "s"}`;
    expect(disclosure).toContain(
      `${countLabel(photos.length, "photo")} · ${countLabel(documents.length, "document")}.`,
    );
    for (const document of documents) {
      expect(disclosure).toContain(`<dt>${document.label}</dt>`);
      expect(disclosure).toContain(`<dd>${document.id}</dd>`);
    }
    expect(markup).not.toContain("No photo references are published.");
    expect(markup).not.toContain("No document references are published.");
    expect(markup).not.toContain("Documents available via in-site viewer.");
    const guidance =
      "Under Evidence, choose View document for details and any available file links.";
    if (documents.length) {
      expect(disclosure).toContain(guidance);
    } else {
      expect(disclosure).not.toContain(guidance);
    }
  });
});
