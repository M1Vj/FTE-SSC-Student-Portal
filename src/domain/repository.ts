import {
  ADMIN_RECORDS,
  EXPENSES,
  FINANCE_DOCUMENTS,
  FIXTURE_VERSION,
  FUNDS,
  MEETINGS,
  MESSAGES,
  OFFICERS,
  OFFICER_MEETINGS,
  OFFICIAL_RECORDS,
  ORG,
  PROJECTS,
  REPORTS,
  type AttendanceStatus,
  type DocumentRecord,
  type Expense,
  type FinanceDocument,
  type Message,
  type Officer,
  type Project,
} from "./fixture";
import { PUBLIC_BOARD_FIXTURE } from "./public-board-fixture";
import {
  currentPublishedTerm,
  publicationBackedTerms,
  resolveProjectStory,
  resolvePublicBoard,
  type AcademicTerm,
  type PublicBoardDataset,
  type PublicBoardResult,
  type PublicEventBoardResult,
  type PublicEventResult,
  type ProjectStoryResult,
} from "./public-board";
import type { PublicSiteActivity } from "./site-activity";

export const EXPECTED_FIXTURE_VERSION = "2026.09.1";
export function assertFixtureVersion(version: string = FIXTURE_VERSION): void {
  if (version !== EXPECTED_FIXTURE_VERSION) {
    throw new Error(
      `Fixture version mismatch: repository expects "${EXPECTED_FIXTURE_VERSION}" but loaded "${version}". Refresh the fixture or update the repository contract.`,
    );
  }
}

export type TransparencyRepository = {
  getOrg: () => Promise<typeof ORG>;
  getFunds: () => Promise<typeof FUNDS>;
  listExpenses: () => Promise<readonly Expense[]>;
  listProjects: () => Promise<readonly Project[]>;
  listFinanceDocuments: () => Promise<readonly FinanceDocument[]>;
  listOfficers: () => Promise<readonly Officer[]>;
  getOfficerMeetings: () => Promise<Readonly<Record<string, readonly AttendanceStatus[]>>>;
  listOfficialRecords: () => Promise<readonly DocumentRecord[]>;
  listReports: () => Promise<readonly DocumentRecord[]>;
  listAdminRecords: () => Promise<readonly DocumentRecord[]>;
  listMessages: () => Promise<readonly Message[]>;
  listMeetings: () => Promise<typeof MEETINGS>;
  getPublishedTerms: () => Promise<readonly AcademicTerm[]>;
  getCurrentPublishedTerm: () => Promise<AcademicTerm | undefined>;
  getPublicBoard: (termSlug?: string) => Promise<PublicBoardResult>;
  getProjectStory: (projectSlug: string, termSlug?: string) => Promise<ProjectStoryResult>;
};

export type PublicBoardRepository = Pick<
  TransparencyRepository,
  "getPublishedTerms" | "getCurrentPublishedTerm" | "getPublicBoard" | "getProjectStory"
> & {
  getPublicEvents: (termSlug?: string) => Promise<PublicEventBoardResult>;
  getPublicEvent: (eventSlug: string, termSlug?: string) => Promise<PublicEventResult>;
  /** Footer freshness stamps; loaders never throw — failures collapse to null stamps. */
  getPublicSiteActivity: () => Promise<PublicSiteActivity>;
};

/** The boundary a future Supabase adapter must implement. No credentials are read here. */
export function createTransparencyRepository(
  dataset: PublicBoardDataset = PUBLIC_BOARD_FIXTURE,
): TransparencyRepository {
  assertFixtureVersion();
  const legacy = {
    async getOrg() {
      return ORG;
    },
    async getFunds() {
      return FUNDS;
    },
    async listExpenses() {
      return EXPENSES;
    },
    async listProjects() {
      return PROJECTS;
    },
    async listFinanceDocuments() {
      return FINANCE_DOCUMENTS;
    },
    async listOfficers() {
      return OFFICERS;
    },
    async getOfficerMeetings(): Promise<Readonly<Record<string, readonly AttendanceStatus[]>>> {
      const copy: Record<string, AttendanceStatus[]> = {};
      for (const [id, rows] of Object.entries(OFFICER_MEETINGS)) copy[id] = [...rows];
      for (const rows of Object.values(copy)) Object.freeze(rows);
      return Object.freeze(copy);
    },
    async listOfficialRecords() {
      return OFFICIAL_RECORDS;
    },
    async listReports() {
      return REPORTS;
    },
    async listAdminRecords() {
      return ADMIN_RECORDS;
    },
    async listMessages() {
      return MESSAGES;
    },
  };

  const boardTerms = (): readonly AcademicTerm[] => publicationBackedTerms(dataset);

  return {
    ...legacy,
    async listMeetings() {
      return MEETINGS;
    },
    async getPublishedTerms() {
      return boardTerms();
    },
    async getCurrentPublishedTerm() {
      return currentPublishedTerm(dataset);
    },
    async getPublicBoard(termSlug?: string) {
      return resolvePublicBoard(dataset, termSlug);
    },
    async getProjectStory(projectSlug: string, termSlug?: string) {
      return resolveProjectStory(dataset, projectSlug, termSlug);
    },
  };
}

export const fixtureRepository: TransparencyRepository = createTransparencyRepository();
