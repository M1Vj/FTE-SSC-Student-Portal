import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DocumentViewerDialog } from "../src/components/public/document-viewer-dialog";
import { SamplePreviewProvider } from "@/components/ui/sample-preview";
import {
  ProjectDetails,
  formatBudgetVariance,
  formatPercent,
  formatCurrentStatus,
  projectDocumentPreviewRecord,
  projectPhotoSrc,
} from "@/components/public/project-details";

const baseProject = {
  id: "PROJ-TEST-001",
  slug: "peer-tutoring-circles",
  name: "Peer Tutoring Circles",
  status: "Ongoing" as const,
  details: {
    description: "A shared tutoring series.",
    objectives: ["Run tutoring circles"],
    owner: "Student Support Committee",
    budgetPlannedCents: 100_000,
    budgetSpentCents: 125_000,
    linkedReceipt: "OR-TEST-001",
    timeline: "01 Aug 2026–31 Aug 2026",
    sdgs: "SDG 4 · Quality Education",
    currentStatus: "Ongoing · 70%",
    accomplishment: [{ value: "2", label: "circles" }],
    photos: ["Tutor orientation"],
    documents: [],
  },
};

describe("approved project structure", () => {
  it.each(["01 Jan 2025–31 Jan 2025", baseProject.details.timeline])(
    "reports stored timeline and receipt without asserting unverified checks: %s",
    (timeline) => {
      const markup = renderToStaticMarkup(
        createElement(ProjectDetails, {
          project: { ...baseProject, details: { ...baseProject.details, timeline } },
        }),
      );
      expect(markup).not.toContain("falls within this publication");
      expect(markup).not.toContain("Recorded spend equals");
      expect(markup).toContain("OR-TEST-001");
      for (const date of timeline.split("–")) {
        expect(markup).toContain(date.replace(/^01 /, "1 "));
      }
    },
  );
  it.each([undefined, "ay 2026/2027"])(
    "renders mobile chapter links and a final index link with term %s without JavaScript",
    (termSlug) => {
      const markup = renderToStaticMarkup(
        createElement(ProjectDetails, { project: baseProject, termSlug }),
      );
      expect(markup).toContain('aria-label="Project sections"');
      expect(markup.indexOf('aria-label="Project sections"')).toBeLessThan(
        markup.indexOf('<h2 id="project-challenge-title"'),
      );
      expect(markup).toContain(
        `href="/projects${termSlug ? `?term=${encodeURIComponent(termSlug)}` : ""}"`,
      );
      expect(markup).toContain("← All projects");
      expect(markup.indexOf("← All projects")).toBeGreaterThan(
        markup.indexOf('<h2 id="project-verification-title"'),
      );
    },
  );

  it.each(["Completed", "Ongoing", "Proposed"] as const)(
    "publishes %s chapters without duplicate overview or metric cards",
    (status) => {
      const markup = renderToStaticMarkup(
        createElement(ProjectDetails, { project: { ...baseProject, status } }),
      );
      const headings = Array.from(
        markup.matchAll(/<h2 id="project-[^"]*"[^>]*>(.*?)<\/h2>/g),
        (match) => match[1],
      );
      expect(headings).toEqual([
        "Rationale",
        "Objectives",
        "Status",
        "Timeline",
        "Budget",
        status === "Proposed"
          ? "Expected results"
          : status === "Ongoing"
            ? "Progress reported"
            : "Reported results",
        "Evidence",
        "Record details",
      ]);
      expect(markup.match(/<dt>Budget planned<\/dt>/g)).toHaveLength(1);
      expect(
        markup.match(/<dt>(Reported spend|Progress spend|Planning spend)<\/dt>/g),
      ).toHaveLength(1);
      expect(markup).toContain("Student Support Committee");
      expect(markup).toContain("Verification details");
    },
  );
});

describe("project detail budget presentation", () => {
  it("keeps over-budget percentages above 100 instead of clamping them", () => {
    expect(formatPercent(125_000, 100_000)).toBe("125.0%");
  });

  it("names the over-budget amount and percentage in the rendered budget facts", () => {
    const markup = renderToStaticMarkup(createElement(ProjectDetails, { project: baseProject }));

    expect(markup).toContain("125.0%");
    expect(markup).toContain("Over planned allocation");
    expect(markup).toContain("₱250.00 over");
  });

  it("reports a zero-plan overrun without inventing a percentage", () => {
    expect(formatBudgetVariance(0, 25_000)).toBe("₱250.00 over planned allocation");
  });

  it("distinguishes a proposal’s planned budget from recorded planning spend (#437)", () => {
    const markup = renderToStaticMarkup(
      createElement(ProjectDetails, {
        project: {
          ...baseProject,
          status: "Proposed",
          details: {
            ...baseProject.details,
            budgetPlannedCents: 100_000,
            budgetSpentCents: 0,
            linkedReceipt: undefined,
            linkedReceipts: [],
          },
        },
      }),
    );

    expect(markup).toContain("<dt>Budget planned</dt><dd>₱1,000.00</dd>");
    expect(markup).toContain("<dt>Planning spend</dt><dd>₱0.00</dd>");
    expect(markup).toContain("<dt>Planning spend share</dt><dd>0.0%</dd>");
    expect(markup).toContain("<dt>Linked receipts</dt><dd>Not published</dd>");
    expect(markup).not.toContain("<dt>Planning allocation</dt>");
  });
});

describe("project detail verification upload count (#439)", () => {
  const sampleUploads = [
    {
      id: "11111111-1111-1111-1111-111111111111",
      name: "Attendance Sheet.pdf",
      type: "application/pdf" as const,
      bytes: 120_000,
    },
    {
      id: "22222222-2222-2222-2222-222222222222",
      name: "Event Photo.jpg",
      type: "image/jpeg" as const,
      bytes: 240_000,
    },
  ];

  it("preserves legacy reference counts when no uploaded documents are supplied", () => {
    const markup = renderToStaticMarkup(
      createElement(ProjectDetails, { project: baseProject, uploadedDocuments: [] }),
    );
    expect(markup).toContain("1 photo reference · 0 document references.");
    expect(markup).not.toContain("uploaded document");
  });

  it("reports singular and plural uploaded document counts without counting them as legacy references", () => {
    const oneMarkup = renderToStaticMarkup(
      createElement(ProjectDetails, {
        project: baseProject,
        uploadedDocuments: sampleUploads.slice(0, 1),
      }),
    );
    expect(oneMarkup).toContain(
      'href="/api/documents/projects/11111111-1111-1111-1111-111111111111"',
    );
    expect(oneMarkup).toContain("1 photo reference · 0 document references · 1 uploaded document.");

    const twoMarkup = renderToStaticMarkup(
      createElement(ProjectDetails, {
        project: baseProject,
        uploadedDocuments: sampleUploads,
      }),
    );
    expect(twoMarkup).toContain(
      "1 photo reference · 0 document references · 2 uploaded documents.",
    );
  });

  it("shows legacy references alongside uploaded documents separately", () => {
    const markup = renderToStaticMarkup(
      createElement(
        SamplePreviewProvider,
        null,
        createElement(ProjectDetails, {
          project: {
            ...baseProject,
            details: {
              ...baseProject.details,
              documents: [{ id: "RS-001", label: "Resolution 001" }],
            },
          },
          uploadedDocuments: sampleUploads.slice(0, 1),
        }),
      ),
    );
    expect(markup).toContain("1 photo reference · 1 document reference · 1 uploaded document.");
  });

  it("does not reveal an uploaded document count when Evidence is hidden, and follows each Evidence flag", () => {
    const hiddenMarkup = renderToStaticMarkup(
      createElement(ProjectDetails, {
        project: {
          ...baseProject,
          details: {
            ...baseProject.details,
            publicSections: { overview: true, results: true, evidence: false, documents: false },
          },
        },
        uploadedDocuments: sampleUploads.slice(0, 1),
      }),
    );
    expect(hiddenMarkup).not.toContain("uploaded document");
    expect(hiddenMarkup).not.toContain("/api/documents/projects/");
    expect(hiddenMarkup).toContain("1 photo reference · 0 document references.");

    for (const publicSections of [
      { overview: true, results: true, evidence: false, documents: true },
      { overview: true, results: true, evidence: true, documents: false },
    ]) {
      const visibleMarkup = renderToStaticMarkup(
        createElement(ProjectDetails, {
          project: {
            ...baseProject,
            details: { ...baseProject.details, publicSections },
          },
          uploadedDocuments: sampleUploads.slice(0, 1),
        }),
      );
      expect(visibleMarkup).toContain(
        "/api/documents/projects/11111111-1111-1111-1111-111111111111",
      );
      expect(visibleMarkup).toContain(
        "1 photo reference · 0 document references · 1 uploaded document.",
      );
    }
  });
});

describe("project detail status presentation", () => {
  it("removes completed report dates while preserving the status and progress", () => {
    expect(formatCurrentStatus("Completed · 100% · Reported 04 Sep 2026")).toBe("Completed · 100%");
  });

  it("removes ongoing update dates while preserving the status and progress", () => {
    expect(formatCurrentStatus("Ongoing · 66% · Update 30 Oct 2026")).toBe("Ongoing · 66%");
  });

  it("removes dates from planning review notes without leaving punctuation residue", () => {
    expect(
      formatCurrentStatus("Proposed · planning spend recorded · Review scheduled 12 Sep 2026"),
    ).toBe("Proposed · planning spend recorded · Review scheduled");
    expect(formatCurrentStatus("Proposed · review scheduled 29 Jul 2026")).toBe(
      "Proposed · review scheduled",
    );
    expect(
      formatCurrentStatus("Proposed · planning spend recorded · Committee review 16 May 2026"),
    ).toBe("Proposed · planning spend recorded · Committee review");
  });

  it.each([
    ["Completed · 100% · Reported 31 Jul 2026", "Completed · 100%"],
    ["Ongoing · 68% · Update 31 Jul 2026", "Ongoing · 68%"],
    ["Proposed · review scheduled 29 Jul 2026", "Proposed · review scheduled"],
  ])("removes date-bearing status fragments from %s", (input, expected) => {
    expect(formatCurrentStatus(input)).toBe(expected);
  });

  it("renders no updated-date residue in the project implementation copy", () => {
    const markup = renderToStaticMarkup(
      createElement(ProjectDetails, {
        project: {
          ...baseProject,
          status: "Completed",
          details: {
            ...baseProject.details,
            currentStatus: "Completed · 100% · Reported 04 Sep 2026",
          },
        },
      }),
    );

    expect(markup).toContain("Completed · 100%");
    expect(markup).not.toMatch(/Reported\s+\d{1,2}\s+[A-Za-z]{3}\s+\d{4}/i);
    expect(markup).not.toMatch(/Update\s+\d{1,2}\s+[A-Za-z]{3}\s+\d{4}/i);
  });
});

describe("project detail photo assets", () => {
  it("uses the explicit source when a publication supplies one", () => {
    expect(
      projectPhotoSrc("future-project", 0, {
        label: "Field visit",
        src: "/images/projects/future-project-field.jpg",
      }),
    ).toBe("/images/projects/future-project-field.jpg");
  });

  it("resolves numbered assets by photo index for projects with a photo set", () => {
    expect(projectPhotoSrc("project-basa", 0)).toBe("/images/projects/project-basa-1.jpg");
    expect(projectPhotoSrc("project-basa", 5)).toBe("/images/projects/project-basa-6.jpg");
  });

  it("falls back to a project's cover for cover-only and unknown projects", () => {
    expect(projectPhotoSrc("community-reading-caravan", 0)).toBe(
      "/images/projects/community-reading-caravan-cover.jpg",
    );
    expect(projectPhotoSrc("future-project", 2)).toBe("/images/projects/future-project-cover.jpg");
  });
});

describe("project detail timeline separators (loop-robust-r9)", () => {
  it.each([["01 Aug 2026-31 Aug 2026"], ["01 Aug 2026–31 Aug 2026"], ["01 Aug 2026—31 Aug 2026"]])(
    "renders a two-node timeline rail for %s",
    (timeline) => {
      const markup = renderToStaticMarkup(
        createElement(ProjectDetails, {
          project: { ...baseProject, details: { ...baseProject.details, timeline } },
        }),
      );

      expect(markup).toContain("public-project-timeline-rail");
      expect(markup).toContain("1 Aug 2026");
      expect(markup).toContain("31 Aug 2026");
    },
  );

  it("renders a single date as plain text when no separator is present", () => {
    const markup = renderToStaticMarkup(
      createElement(ProjectDetails, {
        project: {
          ...baseProject,
          details: { ...baseProject.details, timeline: "August 2026" },
        },
      }),
    );

    expect(markup).not.toContain("public-project-timeline-rail");
    expect(markup).toContain("public-project-timeline-date");
  });
});

describe("project document preview guard (loop-producer-r11)", () => {
  it("keeps a withheld reference as metadata so the viewer can explain it", () => {
    expect(
      projectDocumentPreviewRecord({
        id: "OR-2026-041",
        label: "Receipt OR-2026-041",
        filePath: "/documents/OR-2026-041.pdf",
      }).filePath,
    ).toBe("/documents/OR-2026-041.pdf");
  });

  it("emits no preview path for a synthesized id without a real file", () => {
    const record = projectDocumentPreviewRecord({
      id: "GHOST-DOC-999",
      label: "Ghost document GHOST-DOC-999",
    });

    expect(record.filePath).toBeUndefined();
  });

  it("rejects an unsafe file path instead of forwarding it", () => {
    expect(
      projectDocumentPreviewRecord({
        id: "OR-2026-041",
        label: "Receipt OR-2026-041",
        filePath: "javascript:alert(document.domain)",
      }).filePath,
    ).toBeUndefined();
  });

  it("renders a file-less producer record as metadata-only, not an iframe src", () => {
    const record = projectDocumentPreviewRecord({
      id: "GHOST-DOC-999",
      label: "Ghost document GHOST-DOC-999",
    });
    const markup = renderToStaticMarkup(
      createElement(DocumentViewerDialog, {
        open: true,
        onOpenChange: () => undefined,
        title: "Document preview",
        document: {
          id: record.id ?? "DOC",
          title: record.title,
          filePath: record.filePath,
        },
      }),
    );

    expect(markup).not.toContain("/documents/GHOST-DOC-999.pdf");
    expect(markup).not.toContain("<iframe");
    expect(markup).not.toContain("<a ");
    expect(markup).toContain("Document preview unavailable.");
  });
});
