import { publicPublication } from "../../src/domain/amount-masking";
import type { AcademicTerm, TermDocumentRecord } from "../../src/domain/public-board";

// Test-only metadata. No file is published, uploaded, fetched, or restored.
export const actionFixtureTerm: AcademicTerm = {
  id: "hyd-synthetic-term",
  councilId: "hyd-synthetic-council",
  slug: "ay-2026-2027-first-semester",
  academicYear: "2026-2027",
  name: "First Semester",
  startsOn: "2026-08-01",
  endsOn: "2026-12-31",
  publicationStatus: "published",
  isCurrent: true,
};
export const actionFixtureRecord: TermDocumentRecord = {
  id: "HYD-SYNTHETIC-EXTERNAL",
  termId: actionFixtureTerm.id,
  title: "Synthetic external document action fixture",
  type: "Memorandum",
  date: "2026-11-10",
  status: "Published",
  filePath: "https://documents.example.invalid/synthetic-action.pdf",
};
export const actionFixturePublication = publicPublication({
  id: "hyd-synthetic-publication",
  councilId: actionFixtureTerm.councilId,
  termId: actionFixtureTerm.id,
  revision: 1,
  schemaVersion: 1,
  publishedAt: "2026-11-10T00:00:00.000Z",
  funds: {
    currency: "PHP",
    termId: actionFixtureTerm.id,
    openingCents: null,
    inflowCents: null,
    outflowCents: null,
    committedCents: null,
    availableCents: null,
  },
  records: [actionFixtureRecord],
  reports: [],
  financeDocuments: [],
  expenses: [],
  projects: [],
  people: [],
  appointments: [],
  meetings: [],
  attendance: [],
});
