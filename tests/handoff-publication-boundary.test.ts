import { describe, expect, it } from "vitest";
import { CURRENT_PUBLICATION, PUBLIC_BOARD_FIXTURE } from "@/domain/public-board-fixture";
import {
  resolveProjectStory,
  resolvePublicBoard,
  validatePublicBoardDataset,
  type PublicBoardDataset,
  type TermPublication,
} from "@/domain/public-board";

type DocumentCollection = "financeDocuments" | "records" | "reports";

function replaceCurrentPublication(publication: unknown): PublicBoardDataset {
  return {
    ...PUBLIC_BOARD_FIXTURE,
    publications: PUBLIC_BOARD_FIXTURE.publications.map((candidate) =>
      candidate.id === CURRENT_PUBLICATION.id ? (publication as TermPublication) : candidate,
    ),
  };
}

function withDraftDocument(publication: TermPublication, collection: DocumentCollection): unknown {
  if (collection === "financeDocuments") {
    return {
      ...publication,
      financeDocuments: publication.financeDocuments.map((document, index) =>
        index === 0 ? { ...document, status: "Draft" } : document,
      ),
    };
  }
  if (collection === "records") {
    return {
      ...publication,
      records: publication.records.map((document, index) =>
        index === 0 ? { ...document, status: "Draft" } : document,
      ),
    };
  }
  return {
    ...publication,
    reports: publication.reports.map((document, index) =>
      index === 0 ? { ...document, status: "Draft" } : document,
    ),
  };
}

describe("public publication boundary", () => {
  it.each(["financeDocuments", "records", "reports"] as const)(
    "rejects Draft %s during validation and ready board resolution",
    (collection) => {
      const dataset = replaceCurrentPublication(withDraftDocument(CURRENT_PUBLICATION, collection));

      expect(() => validatePublicBoardDataset(dataset)).toThrow(/status/i);
      expect(() => resolvePublicBoard(dataset)).toThrow(/status/i);
    },
  );

  it("rejects a linked Draft record before a project story can become ready", () => {
    const record = CURRENT_PUBLICATION.records[0];
    const project = CURRENT_PUBLICATION.projects.find((candidate) => candidate.details);
    if (!record || !project?.details) throw new Error("publication evidence fixture is incomplete");

    const publication = {
      ...CURRENT_PUBLICATION,
      records: CURRENT_PUBLICATION.records.map((candidate) =>
        candidate.id === record.id ? { ...candidate, status: "Draft" } : candidate,
      ),
      projects: CURRENT_PUBLICATION.projects.map((candidate) =>
        candidate.id === project.id && candidate.details
          ? {
              ...candidate,
              details: {
                ...candidate.details,
                documents: [...candidate.details.documents, { id: record.id, label: record.title }],
              },
            }
          : candidate,
      ),
    };
    const dataset = replaceCurrentPublication(publication);

    expect(() => resolveProjectStory(dataset, project.slug)).toThrow(/status/i);
  });

  it("keeps Published and Archived records, reports, and finance documents resolvable", () => {
    const publication = {
      ...CURRENT_PUBLICATION,
      financeDocuments: CURRENT_PUBLICATION.financeDocuments.map((document, index) =>
        index === 0 ? { ...document, status: "Archived" } : document,
      ),
      records: CURRENT_PUBLICATION.records.map((document, index) =>
        index === 0 ? { ...document, status: "Archived" } : document,
      ),
      reports: CURRENT_PUBLICATION.reports.map((document, index) =>
        index === 0 ? { ...document, status: "Archived" } : document,
      ),
    };

    const result = resolvePublicBoard(replaceCurrentPublication(publication));
    expect(result.state).toBe("ready");
    if (result.state !== "ready") return;

    expect(result.publication.financeDocuments[0]?.status).toBe("Archived");
    expect(result.publication.records[0]?.status).toBe("Archived");
    expect(result.publication.reports[0]?.status).toBe("Archived");
  });

  it("preserves same-publication references from project evidence", () => {
    const project = CURRENT_PUBLICATION.projects.find((candidate) => candidate.details);
    if (!project?.details) throw new Error("publication project fixture is incomplete");

    const publication = {
      ...CURRENT_PUBLICATION,
      projects: CURRENT_PUBLICATION.projects.map((candidate) =>
        candidate.id === project.id && candidate.details
          ? {
              ...candidate,
              details: {
                ...candidate.details,
                documents: [
                  ...candidate.details.documents,
                  { id: "MISSING-EVIDENCE", label: "Missing evidence" },
                ],
              },
            }
          : candidate,
      ),
    };

    expect(() => validatePublicBoardDataset(replaceCurrentPublication(publication))).toThrow(
      /same-term evidence/i,
    );
  });
});
