import type {
  AttendanceStatus,
  DocumentRecord,
  Expense,
  FinanceDocument,
  Officer,
  Project,
  ProjectDetails,
  ProjectStatus,
} from "./fixture";
import { validateEvent, type CouncilEvent } from "./events";
import type { PublicSiteActivity } from "./site-activity";
import { projectWithPublicSections } from "./project-public-details";
import { readProjectReceipts } from "./project-receipts";
import { isPublicSpentNote } from "./public-funds";

export type TermPublicationStatus = "published" | "archived";
export type TermOwned = Readonly<{ termId: string }>;

export type AcademicTermName = "First Semester" | "Second Semester" | "Midyear";

/** Input and durable term fields; `isCurrent` is deliberately not stored here. */
export type AcademicTermInput = Readonly<{
  id: string;
  councilId: string;
  slug: string;
  academicYear: string;
  name: AcademicTermName;
  startsOn: string;
  endsOn: string;
  publicationStatus: TermPublicationStatus;
}>;

/** A public term is scoped to one council; `isCurrent` is resolver output. */
export type AcademicTerm = Readonly<
  AcademicTermInput & {
    isCurrent: boolean;
  }
>;

/** Published finance categories; null means the category is unavailable, never zero. */
export type FundsSnapshot = Readonly<{
  currency: "PHP";
  openingCents: number | null;
  inflowCents: number | null;
  outflowCents: number | null;
  spentOverrideCents?: number;
  spentNote?: string;
  committedCents: number | null;
  availableCents: number | null;
  termId: string;
}>;

export type TermExpense = Readonly<
  Omit<Expense, "status"> & {
    termId: string;
    status: "Published";
  }
>;

export type TermFinanceDocument = Readonly<FinanceDocument & { termId: string }>;

export type TermProjectPublication = Readonly<
  Project & {
    termId: string;
    /** Whether /projects/<slug> renders for visitors. Resolved, never undefined. */
    detailsPublic: boolean;
    cardMetaPublic: boolean;
    /** SQL-computed published spend for card-only projects whose receipts are omitted. */
    cardBudgetSpentCents?: number;
    /** A presentation-friendly alias for durable project names. */
    title?: string;
  }
>;
export type ProjectPublication = TermProjectPublication;

/** Status-based default: only Completed projects expose their detail page. */
export function defaultProjectDetailsPublic(status: ProjectStatus): boolean {
  return status === "Completed";
}

/**
 * Effective detail-page visibility. An explicit boolean (the stored
 * `details_public` value) always wins; null/undefined/absent values fall
 * back to the status default so Ongoing and Proposed stay hidden.
 */
export function resolveProjectDetailsPublic(status: ProjectStatus, raw: unknown): boolean {
  return typeof raw === "boolean" ? raw : defaultProjectDetailsPublic(status);
}

export function resolveProjectCardMetaPublic(raw: unknown): boolean {
  return typeof raw === "boolean" ? raw : true;
}

export type PublicPerson = Readonly<
  Pick<Officer, "id" | "name" | "email" | "officeHours"> & { portraitPath?: string }
>;

export type OfficerAppointment = Readonly<{
  id: string;
  termId: string;
  personId: string;
  position: string;
  committee: string;
  sortOrder?: number;
}>;

export type TermMeeting = Readonly<{
  id: string;
  termId: string;
  date: string;
  type?: string;
  title?: string;
}>;
export type Meeting = TermMeeting;

export type TermAttendance = Readonly<{
  id: string;
  termId: string;
  meetingId: string;
  personId: string;
  status: AttendanceStatus | undefined;
}>;
export type AttendanceRecord = TermAttendance;

export type TermDocumentRecord = Readonly<DocumentRecord & { termId: string }>;
export type PublicRecord = TermDocumentRecord;
export type TransparencyReport = TermDocumentRecord;

/** Immutable-shaped, term-owned public evidence for one publication revision. */
export type TermPublication = Readonly<{
  id: string;
  councilId: string;
  termId: string;
  revision: number;
  schemaVersion: number;
  publishedAt: string;
  funds: FundsSnapshot;
  expenses: readonly TermExpense[];
  financeDocuments: readonly TermFinanceDocument[];
  projects: readonly TermProjectPublication[];
  events?: readonly CouncilEvent[];
  people: readonly PublicPerson[];
  appointments: readonly OfficerAppointment[];
  meetings: readonly TermMeeting[];
  attendance: readonly TermAttendance[];
  /** Successful full collection, including an empty or all-unrecorded result. */
  officerAttendanceDetailsAvailable?: boolean;
  /** Published totals remain available when the sanitized meeting projection is unavailable. */
  officerAttendance?: readonly Readonly<{
    personId: string;
    heldCount: number;
    attendedCount: number;
  }>[];
  records: readonly TermDocumentRecord[];
  reports: readonly TermDocumentRecord[];
}>;

/** Durable project identity that is safe to show when a term has no evidence. */
export type DurableProjectIdentity = Readonly<{
  id: string;
  slug: string;
  title: string;
  /** Resolved detail-page visibility, so routes can exclude hidden slugs. */
  detailsPublic: boolean;
  cardMetaPublic: boolean;
}>;

export type PublicBoardDataset = Readonly<{
  councilId: string;
  terms: readonly AcademicTermInput[];
  publications: readonly TermPublication[];
  /** Explicit configuration is the sole source of the derived current presentation flag. */
  currentTermId?: string;
  projectIdentities?: readonly DurableProjectIdentity[];
}>;

export type ValidatedPublicBoardDataset = Readonly<{
  councilId: string;
  terms: readonly AcademicTerm[];
  publications: readonly TermPublication[];
  projectIdentities: readonly DurableProjectIdentity[];
  currentTermId?: string;
}>;

export type PublicBoardReady = Readonly<{
  state: "ready";
  councilId: string;
  requestedTermSlug?: string;
  requestedTermFound: boolean;
  term: AcademicTerm;
  terms: readonly AcademicTerm[];
  publication: TermPublication;
}>;

export type PublicBoardNoCurrentPublication = Readonly<{
  state: "no-current-publication";
  councilId: string;
  requestedTermSlug?: string;
  terms: readonly AcademicTerm[];
}>;
export type PublicBoardNoCurrent = PublicBoardNoCurrentPublication;

/** Missing connection configuration is not evidence that publication has not begun. */
export type PublicBoardUnavailable = Readonly<{
  state: "unavailable";
  councilId: string;
  requestedTermSlug?: string;
  terms: readonly AcademicTerm[];
}>;

export type PublicBoardResult =
  PublicBoardReady | PublicBoardNoCurrentPublication | PublicBoardUnavailable;

/** Lean event-only publication payload for public event routes; never invents finance state. */
export type PublicEventsPublication = Readonly<{
  events: readonly CouncilEvent[];
}>;

export type PublicEventBoardReady = Readonly<{
  state: "ready";
  councilId: string;
  requestedTermSlug?: string;
  requestedTermFound: boolean;
  term: AcademicTerm;
  terms: readonly AcademicTerm[];
  publication: PublicEventsPublication;
}>;

export type PublicEventBoardResult =
  PublicEventBoardReady | PublicBoardNoCurrentPublication | PublicBoardUnavailable;

export type PublicEventReady = PublicEventBoardReady &
  Readonly<{
    event?: CouncilEvent;
  }>;

export type PublicEventResult =
  PublicEventReady | PublicBoardNoCurrentPublication | PublicBoardUnavailable;

export type ProjectStoryReady = Readonly<{
  state: "ready";
  councilId: string;
  publicationId: string;
  publicationRevision: number;
  term: AcademicTerm;
  terms: readonly AcademicTerm[];
  project: TermProjectPublication;
}>;

export type ProjectStoryUnavailable = Readonly<{
  state: "unavailable-for-term";
  councilId: string;
  term: AcademicTerm;
  terms: readonly AcademicTerm[];
  project: DurableProjectIdentity;
}>;

export type ProjectStoryResult = ProjectStoryReady | ProjectStoryUnavailable | undefined;

export type ProjectDetailsPublicUpdate = Readonly<{
  id?: string;
  slug?: string;
  detailsPublic: boolean;
}>;

export type ProjectVisibilityUpdate = Readonly<{
  id: string;
  detailsPublic?: boolean;
  cardMetaPublic?: boolean;
}>;

export type ProjectVisibilityValidation =
  | Readonly<{ ok: true; value: ProjectVisibilityUpdate }>
  | Readonly<{ ok: false; errors: readonly string[] }>;

export function validateProjectVisibilityInput(body: unknown): ProjectVisibilityValidation {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, errors: ["Body must be a JSON object."] };
  }
  const record = body as Record<string, unknown>;
  const errors: string[] = [];
  const id = typeof record.id === "string" ? record.id.trim() : "";
  if (!id) errors.push("Provide the project id.");
  if (Object.hasOwn(record, "slug"))
    errors.push("Use the project id; slugs can repeat across terms.");
  const hasDetailsPublic = Object.hasOwn(record, "detailsPublic");
  const hasCardMetaPublic = Object.hasOwn(record, "cardMetaPublic");
  if (!hasDetailsPublic && !hasCardMetaPublic) {
    errors.push("Provide detailsPublic or cardMetaPublic.");
  }
  if (hasDetailsPublic && typeof record.detailsPublic !== "boolean") {
    errors.push("detailsPublic must be a boolean.");
  }
  if (hasCardMetaPublic && typeof record.cardMetaPublic !== "boolean") {
    errors.push("cardMetaPublic must be a boolean.");
  }
  if (
    Object.keys(record).some(
      (key) => !["id", "slug", "detailsPublic", "cardMetaPublic"].includes(key),
    )
  ) {
    errors.push("Unexpected project visibility field.");
  }
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      id,
      ...(hasDetailsPublic ? { detailsPublic: record.detailsPublic as boolean } : {}),
      ...(hasCardMetaPublic ? { cardMetaPublic: record.cardMetaPublic as boolean } : {}),
    },
  };
}

export type ProjectDetailsPublicValidation =
  | Readonly<{ ok: true; value: ProjectDetailsPublicUpdate }>
  | Readonly<{ ok: false; errors: readonly string[] }>;

/**
 * Server-side validation for the admin detail-visibility write. Accepts
 * exactly one project key (id or slug) plus a boolean toggle. Mirrors the
 * strict shape-first style of validateSiteSettings.
 */
export function validateProjectDetailsPublicInput(body: unknown): ProjectDetailsPublicValidation {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, errors: ["Body must be a JSON object."] };
  }
  const record = body as Record<string, unknown>;
  const errors: string[] = [];
  const id = typeof record.id === "string" ? record.id.trim() : "";
  const slug = typeof record.slug === "string" ? record.slug.trim() : "";
  if (id && slug) {
    errors.push("Provide either id or slug, not both.");
  } else if (!id && !slug) {
    errors.push("Provide the project id or slug.");
  } else if (slug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    errors.push("Slug must use lowercase letters, numbers, and hyphens only.");
  }
  if (typeof record.detailsPublic !== "boolean") {
    errors.push("detailsPublic must be a boolean.");
  }
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      ...(id ? { id } : { slug }),
      detailsPublic: record.detailsPublic as boolean,
    },
  };
}
export type PublicBoardRepository = Readonly<{
  getPublishedTerms: () => Promise<readonly AcademicTerm[]>;
  getCurrentPublishedTerm: () => Promise<AcademicTerm | undefined>;
  getPublicBoard: (termSlug?: string) => Promise<PublicBoardResult>;
  getPublicEvents: (termSlug?: string) => Promise<PublicEventBoardResult>;
  getPublicEvent: (eventSlug: string, termSlug?: string) => Promise<PublicEventResult>;
  getProjectStory: (projectSlug: string, termSlug?: string) => Promise<ProjectStoryResult>;
  /** Footer freshness stamps; loaders never throw — failures collapse to null stamps. */
  getPublicSiteActivity: () => Promise<PublicSiteActivity>;
}>;

function freezeDeep<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (!Object.isFrozen(value)) Object.freeze(value);
  for (const child of Object.values(value as Record<string, unknown>)) freezeDeep(child);
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function publicationForTerm(
  dataset: Pick<ValidatedPublicBoardDataset, "publications">,
  councilId: string,
  termId: string,
): TermPublication | undefined {
  return dataset.publications
    .filter((publication) => publication.councilId === councilId && publication.termId === termId)
    .sort((left, right) => right.revision - left.revision)[0];
}

function selectPublicationBackedTerms(
  dataset: Pick<ValidatedPublicBoardDataset, "councilId" | "terms" | "publications">,
): readonly AcademicTerm[] {
  const publicationTermIds = new Set(
    dataset.publications
      .filter((publication) => publication.councilId === dataset.councilId)
      .map((publication) => publication.termId),
  );
  return freezeDeep(
    dataset.terms.filter(
      (term) => term.publicationStatus === "published" && publicationTermIds.has(term.id),
    ),
  );
}

function assertIntegerCents(value: number | null, label: string): void {
  if (value === null) return;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer number of centavos`);
  }
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function assertTermOwned(
  publication: TermPublication,
  collection: string,
  values: readonly unknown[],
): void {
  for (const value of values) {
    if (!isRecord(value) || value.termId !== publication.termId) {
      throw new Error(`${collection} item must match publication term`);
    }
  }
}

function assertUniqueCollectionKeys(
  collection: string,
  values: readonly unknown[],
  key: "id" | "receipt" | "slug",
): void {
  const keys = new Set<string>();
  for (const value of values) {
    if (!isRecord(value) || typeof value[key] !== "string" || !value[key]) {
      throw new Error(`${collection} item requires ${key}`);
    }
    const itemKey = value[key];
    if (keys.has(itemKey)) throw new Error(`duplicate ${collection} ${key}: ${itemKey}`);
    keys.add(itemKey);
  }
}

const EVIDENCE_MONTHS: Readonly<Record<string, number>> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

type EvidenceTermWindow = Pick<AcademicTermInput, "startsOn" | "endsOn">;

function termWindow(term: EvidenceTermWindow): Readonly<{ start: number; end: number }> {
  return {
    start: Date.parse(`${term.startsOn}T00:00:00.000Z`),
    end: Date.parse(`${term.endsOn}T23:59:59.999Z`),
  };
}

function parseEvidenceDate(value: string, term: EvidenceTermWindow, label: string): number {
  if (typeof value !== "string") {
    throw new Error(`${label} has an unsupported evidence date format`);
  }
  const match = /^(\d{1,2})\s+([A-Za-z]{3,9})(?:\s+(\d{4}))?$/.exec(value.trim());
  if (!match) throw new Error(`${label} has an unsupported evidence date format`);

  const monthToken = match[2].toLowerCase();
  const month = Object.hasOwn(EVIDENCE_MONTHS, monthToken)
    ? EVIDENCE_MONTHS[monthToken]
    : undefined;
  const year = Number(match[3] ?? term.startsOn.slice(0, 4));
  const day = Number(match[1]);
  if (!Number.isInteger(month) || !Number.isInteger(year) || !Number.isInteger(day)) {
    throw new Error(`${label} has an unsupported evidence date format`);
  }

  const timestamp = Date.UTC(year, month, day);
  const parsed = new Date(timestamp);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month ||
    parsed.getUTCDate() !== day
  ) {
    throw new Error(`${label} has an invalid evidence date`);
  }
  return timestamp;
}

function assertEvidenceDateWithinTerm(
  value: string,
  term: EvidenceTermWindow,
  label: string,
): number {
  const timestamp = parseEvidenceDate(value, term, label);
  const window = termWindow(term);
  if (timestamp < window.start || timestamp > window.end) {
    throw new Error(`${label} falls outside its owning term`);
  }
  return timestamp;
}

function parseProjectTimeline(
  value: string,
  term: EvidenceTermWindow,
  label: string,
): readonly [number, number] {
  if (typeof value !== "string") {
    throw new Error(`${label} has an unsupported project timeline format`);
  }
  const match =
    /^(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})\s*[–−-]\s*(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})$/.exec(
      value.trim(),
    );
  if (!match) throw new Error(`${label} has an unsupported project timeline format`);
  const start = assertEvidenceDateWithinTerm(match[1], term, `${label} start`);
  const end = assertEvidenceDateWithinTerm(match[2], term, `${label} end`);
  if (start > end) throw new Error(`${label} starts after it ends`);
  return [start, end];
}

function parsePublicationTimestamp(value: string, label: string): number {
  if (typeof value !== "string") {
    throw new Error(`${label} requires an ISO-8601 UTC timestamp`);
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    throw new Error(`${label} requires an ISO-8601 UTC timestamp`);
  }
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== value) {
    throw new Error(`${label} has an invalid timestamp`);
  }
  return timestamp;
}

function assertPublication(
  publication: TermPublication,
  councilId: string,
  term: EvidenceTermWindow,
): void {
  if (publication.councilId !== councilId) {
    throw new Error(`publication ${publication.id} council does not match dataset council`);
  }
  if (!Number.isInteger(publication.revision) || publication.revision <= 0) {
    throw new Error(`publication ${publication.id} revision must be positive`);
  }
  if (!Number.isInteger(publication.schemaVersion) || publication.schemaVersion <= 0) {
    throw new Error(`publication ${publication.id} requires schemaVersion and publishedAt`);
  }
  const publishedAtTimestamp = parsePublicationTimestamp(
    publication.publishedAt,
    `publication ${publication.id} publishedAt`,
  );
  if (publication.funds.currency !== "PHP") {
    throw new Error(`publication ${publication.id} funds currency must be PHP`);
  }
  if (publication.funds.termId !== publication.termId) {
    throw new Error(`publication ${publication.id} funds term does not match publication term`);
  }

  const {
    openingCents,
    inflowCents,
    outflowCents,
    committedCents,
    availableCents,
    spentOverrideCents,
    spentNote,
  } = publication.funds;
  if (
    spentOverrideCents === undefined
      ? spentNote !== undefined
      : spentOverrideCents !== outflowCents || !isPublicSpentNote(spentNote)
  ) {
    throw new Error(`publication ${publication.id} has an invalid Spent override`);
  }
  for (const [label, value] of [
    ["openingCents", openingCents],
    ["inflowCents", inflowCents],
    ["outflowCents", outflowCents],
    ["committedCents", committedCents],
    ["availableCents", availableCents],
  ] as const) {
    assertIntegerCents(value, `funds.${label}`);
  }
  const hasCompleteFunds = [
    openingCents,
    inflowCents,
    outflowCents,
    committedCents,
    availableCents,
  ].every((value) => value !== null);
  if (
    hasCompleteFunds &&
    openingCents !== null &&
    inflowCents !== null &&
    outflowCents !== null &&
    committedCents !== null &&
    availableCents !== null &&
    openingCents + inflowCents !== outflowCents + committedCents + availableCents
  ) {
    throw new Error(`publication ${publication.id} funds equation does not reconcile`);
  }

  assertTermOwned(publication, "expenses", publication.expenses);
  assertTermOwned(publication, "financeDocuments", publication.financeDocuments);
  assertTermOwned(publication, "projects", publication.projects);
  assertTermOwned(publication, "events", publication.events ?? []);
  assertUniqueCollectionKeys("events", publication.events ?? [], "id");
  assertUniqueCollectionKeys("events", publication.events ?? [], "slug");
  assertTermOwned(publication, "appointments", publication.appointments);
  assertTermOwned(publication, "meetings", publication.meetings);
  assertTermOwned(publication, "attendance", publication.attendance);
  assertTermOwned(publication, "records", publication.records);
  assertTermOwned(publication, "reports", publication.reports);

  assertUniqueCollectionKeys("expenses", publication.expenses, "receipt");
  assertUniqueCollectionKeys("financeDocuments", publication.financeDocuments, "id");
  assertUniqueCollectionKeys("projects", publication.projects, "id");
  assertUniqueCollectionKeys("projects", publication.projects, "slug");
  assertUniqueCollectionKeys("people", publication.people, "id");
  assertUniqueCollectionKeys("appointments", publication.appointments, "id");
  assertUniqueCollectionKeys("meetings", publication.meetings, "id");
  assertUniqueCollectionKeys("attendance", publication.attendance, "id");
  assertUniqueCollectionKeys("records", publication.records, "id");
  assertUniqueCollectionKeys("reports", publication.reports, "id");

  const peopleIds = new Set(publication.people.map((person) => person.id));
  const meetingIds = new Set(publication.meetings.map((meeting) => meeting.id));
  const appointedPeopleIds = new Set<string>();
  const attendancePairs = new Set<string>();
  const attendanceStatuses = new Set<AttendanceStatus>(["Present", "Late", "Excused", "Unexcused"]);
  for (const appointment of publication.appointments) {
    if (!peopleIds.has(appointment.personId)) {
      throw new Error(`appointment ${appointment.id} person does not exist in people`);
    }
    appointedPeopleIds.add(appointment.personId);
  }
  for (const attendance of publication.attendance) {
    if (attendance.status !== undefined && !attendanceStatuses.has(attendance.status)) {
      throw new Error(`attendance ${attendance.id} has an invalid status`);
    }
    if (!peopleIds.has(attendance.personId)) {
      throw new Error(`attendance ${attendance.id} person does not exist in people`);
    }
    if (!meetingIds.has(attendance.meetingId)) {
      throw new Error(`attendance ${attendance.id} meeting does not exist in meetings`);
    }
    if (!appointedPeopleIds.has(attendance.personId)) {
      throw new Error(`attendance ${attendance.id} person is not appointed`);
    }
    const pair = `${attendance.meetingId}:${attendance.personId}`;
    if (attendancePairs.has(pair)) {
      throw new Error(`duplicate attendance meeting/person pair: ${pair}`);
    }
    attendancePairs.add(pair);
  }

  for (const expense of publication.expenses) {
    if (expense.status !== "Published") {
      throw new Error(`expense ${expense.receipt} status must be Published`);
    }
    assertIntegerCents(expense.amountCents, `expense ${expense.receipt} amountCents`);
  }

  for (const [documentType, documents] of [
    ["finance document", publication.financeDocuments],
    ["record", publication.records],
    ["report", publication.reports],
  ] as const) {
    for (const document of documents) {
      if (document.status !== "Published" && document.status !== "Archived") {
        throw new Error(`${documentType} ${document.id} status must be Published or Archived`);
      }
    }
  }

  const expenseByReceipt = new Map(
    publication.expenses.map((expense) => [expense.receipt, expense]),
  );
  const evidenceIds = new Set([
    ...publication.expenses.map((expense) => expense.receipt),
    ...publication.financeDocuments.map((document) => document.id),
    ...publication.records.map((record) => record.id),
    ...publication.reports.map((report) => report.id),
  ]);
  let latestEvidenceTimestamp = Number.NEGATIVE_INFINITY;
  const includeEvidenceDate = (value: string, label: string): void => {
    latestEvidenceTimestamp = Math.max(
      latestEvidenceTimestamp,
      assertEvidenceDateWithinTerm(value, term, label),
    );
  };
  for (const expense of publication.expenses) {
    includeEvidenceDate(expense.transacted, `expense ${expense.receipt} transacted`);
    includeEvidenceDate(expense.posted, `expense ${expense.receipt} posted`);
  }
  for (const event of publication.events ?? []) {
    validateEvent(event);
    const timestamp = Date.parse(`${event.date}T00:00:00Z`);
    if (event.date < term.startsOn || event.date > term.endsOn) {
      throw new Error(`event ${event.id} date is outside its term`);
    }
    latestEvidenceTimestamp = Math.max(latestEvidenceTimestamp, timestamp);
  }
  for (const document of publication.financeDocuments) {
    includeEvidenceDate(document.date, `finance document ${document.id}`);
  }
  for (const meeting of publication.meetings) {
    includeEvidenceDate(meeting.date, `meeting ${meeting.id}`);
  }
  for (const record of [...publication.records, ...publication.reports]) {
    includeEvidenceDate(record.date, `${record.type} ${record.id}`);
  }
  for (const project of publication.projects) {
    if (project.cardBudgetSpentCents !== undefined) {
      assertIntegerCents(
        project.cardBudgetSpentCents,
        `project ${project.id} cardBudgetSpentCents`,
      );
    }
    if (project.details) {
      let spent = 0;
      for (const receipt of readProjectReceipts(project.details)) {
        const expense = expenseByReceipt.get(receipt);
        if (!expense) {
          throw new Error(
            `project ${project.id} linkedReceipts includes an expense outside the term`,
          );
        }
        spent += expense.amountCents;
      }
      if (!Number.isSafeInteger(spent) || project.details.budgetSpentCents !== spent) {
        throw new Error(`project ${project.id} budgetSpentCents does not match linked receipts`);
      }
    }
    for (const document of project.details?.documents ?? []) {
      if (!evidenceIds.has(document.id)) {
        throw new Error(`project ${project.id} document ${document.id} is not same-term evidence`);
      }
    }
    if (project.details?.timeline) {
      const [timelineStart, timelineEnd] = parseProjectTimeline(
        project.details.timeline,
        term,
        `project ${project.id} timeline`,
      );
      latestEvidenceTimestamp = Math.max(latestEvidenceTimestamp, timelineStart, timelineEnd);
    }
  }

  if (
    latestEvidenceTimestamp !== Number.NEGATIVE_INFINITY &&
    publishedAtTimestamp < latestEvidenceTimestamp
  ) {
    throw new Error(`publication ${publication.id} publishedAt precedes included evidence`);
  }

  // Regression-fix r44: a fully unavailable ledger (all funds null) stays lenient
  // even with published expense rows; the strict outflow check applies only
  // when the ledger is partially available.
  const isFullyUnavailableLedger =
    openingCents === null &&
    inflowCents === null &&
    outflowCents === null &&
    committedCents === null &&
    availableCents === null;
  if (outflowCents === null) {
    if (publication.expenses.length > 0 && !isFullyUnavailableLedger) {
      throw new Error(
        `publication ${publication.id} cannot verify published expenses without outflow`,
      );
    }
  } else if (spentOverrideCents === undefined) {
    const publishedOutflow = publication.expenses.reduce(
      (total, expense) => total + expense.amountCents,
      0,
    );
    if (publishedOutflow !== outflowCents) {
      throw new Error(`publication ${publication.id} published expenses do not equal outflow`);
    }
  }
}

/**
 * Validates and normalizes a dataset. No wall-clock date is consulted: current is explicit
 * configuration (`currentTermId`).
 */
export function validatePublicBoardDataset(
  dataset: PublicBoardDataset,
): ValidatedPublicBoardDataset {
  if (!dataset.councilId) throw new Error("public board dataset requires councilId");

  const termsById = new Set<string>();
  const slugsByCouncil = new Set<string>();
  for (const term of dataset.terms) {
    if (!term.id || termsById.has(term.id)) throw new Error(`duplicate term id: ${term.id}`);
    termsById.add(term.id);
    if (term.councilId !== dataset.councilId) {
      throw new Error(`term ${term.id} council does not match dataset council`);
    }
    const scopedSlug = `${term.councilId}:${term.slug}`;
    if (slugsByCouncil.has(scopedSlug)) throw new Error(`duplicate term slug: ${term.slug}`);
    slugsByCouncil.add(scopedSlug);
    if (!term.slug || !term.academicYear || !term.name || !term.startsOn || !term.endsOn) {
      throw new Error(`term ${term.id} is incomplete`);
    }
    if (
      term.name !== "First Semester" &&
      term.name !== "Second Semester" &&
      term.name !== "Midyear"
    ) {
      throw new Error(`term ${term.id} has an invalid semester name`);
    }
    if (!isIsoDate(term.startsOn) || !isIsoDate(term.endsOn)) {
      throw new Error(`term ${term.id} has invalid semester dates`);
    }
    if (term.startsOn > term.endsOn) {
      throw new Error(`term ${term.id} starts after it ends`);
    }
    if (term.publicationStatus !== "published" && term.publicationStatus !== "archived") {
      throw new Error(`term ${term.id} has an invalid publication status`);
    }
  }

  const configuredCurrentId = dataset.currentTermId;
  if (configuredCurrentId !== undefined) {
    if (!termsById.has(configuredCurrentId)) {
      throw new Error(`configured current term ${configuredCurrentId} does not exist`);
    }
  }

  const terms = dataset.terms.map((term) => ({
    ...term,
    isCurrent: configuredCurrentId === term.id,
  }));

  const publicationIds = new Set<string>();
  const publicationVersions = new Set<string>();
  for (const publication of dataset.publications) {
    if (publicationIds.has(publication.id))
      throw new Error(`duplicate publication id: ${publication.id}`);
    publicationIds.add(publication.id);
    if (!termsById.has(publication.termId)) {
      throw new Error(`publication ${publication.id} references an unknown term`);
    }
    const publicationTerm = dataset.terms.find((term) => term.id === publication.termId);
    if (!publicationTerm) {
      throw new Error(`publication ${publication.id} references an unknown term`);
    }
    assertPublication(publication, dataset.councilId, publicationTerm);
    const versionKey = `${publication.termId}:${publication.revision}`;
    if (publicationVersions.has(versionKey)) {
      throw new Error(
        `duplicate publication revision ${publication.revision} for term ${publication.termId}`,
      );
    }
    publicationVersions.add(versionKey);
  }

  if (configuredCurrentId !== undefined) {
    const current = terms.find((term) => term.id === configuredCurrentId);
    if (!current || current.publicationStatus !== "published") {
      throw new Error("current term must be published");
    }
    if (
      !publicationForTerm(
        { publications: dataset.publications },
        dataset.councilId,
        configuredCurrentId,
      )
    ) {
      throw new Error("current term requires a matching published publication");
    }
  }

  const projectIdentities = [
    ...(dataset.projectIdentities ?? []),
    ...dataset.publications.flatMap((publication) =>
      publication.projects.map((project) => ({
        id: project.id,
        slug: project.slug,
        title: project.title ?? project.name,
        detailsPublic: project.detailsPublic,
        cardMetaPublic: project.cardMetaPublic,
      })),
    ),
  ];
  const projectIdentitiesBySlug = new Map<string, DurableProjectIdentity>();
  const projectIdsById = new Map<string, DurableProjectIdentity>();
  for (const project of projectIdentities) {
    const existingSlug = projectIdentitiesBySlug.get(project.slug);
    if (existingSlug && existingSlug.id !== project.id) {
      throw new Error(`project slug ${project.slug} maps to multiple project ids`);
    }
    const existingId = projectIdsById.get(project.id);
    if (existingId && existingId.slug !== project.slug) {
      throw new Error(`project id ${project.id} maps to multiple project slugs`);
    }
    projectIdentitiesBySlug.set(project.slug, project);
    projectIdsById.set(project.id, project);
  }
  const uniqueProjectIdentities = Array.from(projectIdentitiesBySlug.values());

  return freezeDeep({
    councilId: dataset.councilId,
    currentTermId: configuredCurrentId,
    terms: freezeDeep(terms),
    publications: dataset.publications,
    projectIdentities: freezeDeep(uniqueProjectIdentities),
  });
}

/** Return only terms that have a validated publication available to the public boundary. */
export function publicationBackedTerms(dataset: PublicBoardDataset): readonly AcademicTerm[] {
  return selectPublicationBackedTerms(validatePublicBoardDataset(dataset));
}

/** Resolve a public board using explicit term configuration and publication evidence. */
export function resolvePublicBoard(
  dataset: PublicBoardDataset,
  requestedTermSlug?: string,
): PublicBoardResult {
  const validated = validatePublicBoardDataset(dataset);
  const availableTerms = selectPublicationBackedTerms(validated);
  const requested = requestedTermSlug
    ? availableTerms.find((term) => term.slug === requestedTermSlug)
    : undefined;

  // A valid explicitly requested publication remains resolvable even without a current pointer.
  const requestedPublication = requested
    ? publicationForTerm(validated, validated.councilId, requested.id)
    : undefined;
  const current = validated.terms.find((term) => term.isCurrent);
  const currentPublication = current
    ? publicationForTerm(validated, validated.councilId, current.id)
    : undefined;
  const term = requestedPublication ? requested : current;
  const publication = requestedPublication ?? currentPublication;

  if (!term || !publication) {
    return {
      state: "no-current-publication",
      councilId: validated.councilId,
      ...(requestedTermSlug === undefined ? {} : { requestedTermSlug }),
      terms: availableTerms,
    };
  }

  return freezeDeep({
    state: "ready",
    councilId: validated.councilId,
    ...(requestedTermSlug === undefined ? {} : { requestedTermSlug }),
    requestedTermFound: requestedTermSlug === undefined ? true : requestedPublication !== undefined,
    term,
    terms: availableTerms,
    publication: { ...publication, projects: publication.projects.map(projectWithPublicSections) },
  });
}

export function resolvePublicEvents(
  dataset: PublicBoardDataset,
  requestedTermSlug?: string,
): PublicEventBoardResult {
  const result = resolvePublicBoard(dataset, requestedTermSlug);
  if (result.state !== "ready") return result;
  return freezeDeep({
    state: "ready",
    councilId: result.councilId,
    ...(result.requestedTermSlug === undefined
      ? {}
      : { requestedTermSlug: result.requestedTermSlug }),
    requestedTermFound: result.requestedTermFound,
    term: result.term,
    terms: result.terms,
    publication: { events: result.publication.events ?? [] },
  });
}

export function resolvePublicEvent(
  dataset: PublicBoardDataset,
  eventSlug: string,
  requestedTermSlug?: string,
): PublicEventResult {
  const result = resolvePublicEvents(dataset, requestedTermSlug);
  if (result.state !== "ready") return result;
  const event = result.publication.events.find(
    (candidate) => candidate.slug === eventSlug && candidate.published !== false,
  );
  return freezeDeep({
    ...result,
    ...(event ? { event } : {}),
  });
}

function identityForProject(
  dataset: ValidatedPublicBoardDataset,
  slug: string,
): DurableProjectIdentity | undefined {
  return dataset.projectIdentities.find((project) => project.slug === slug);
}

/** Resolve project evidence only from the selected term; unavailable terms never leak evidence. */
export function resolveProjectStory(
  dataset: PublicBoardDataset,
  slug: string,
  requestedTermSlug?: string,
): ProjectStoryResult {
  const validated = validatePublicBoardDataset(dataset);
  const requestedTerm = requestedTermSlug
    ? validated.terms.find(
        (term) => term.slug === requestedTermSlug && term.publicationStatus === "published",
      )
    : undefined;
  const requestedPublication = requestedTerm
    ? publicationForTerm(validated, validated.councilId, requestedTerm.id)
    : undefined;
  if (requestedTerm && !requestedPublication) {
    const identity = identityForProject(validated, slug);
    return identity
      ? freezeDeep({
          state: "unavailable-for-term",
          councilId: validated.councilId,
          term: requestedTerm,
          terms: selectPublicationBackedTerms(validated),
          project: identity,
        })
      : undefined;
  }

  const board = resolvePublicBoard(dataset, requestedTermSlug);
  if (board.state !== "ready") return undefined;

  const publication = board.publication;
  const project = publication?.projects.find((candidate) => candidate.slug === slug);
  if (publication && project && project.published && project.details) {
    return freezeDeep({
      state: "ready",
      councilId: board.councilId,
      publicationId: publication.id,
      publicationRevision: publication.revision,
      term: board.term,
      terms: board.terms,
      project,
    });
  }

  const identity = identityForProject(validated, slug);
  if (!identity) return undefined;
  return freezeDeep({
    state: "unavailable-for-term",
    councilId: board.councilId,
    term: board.term,
    terms: board.terms,
    project: identity,
  });
}

export function currentPublishedTerm(dataset: PublicBoardDataset): AcademicTerm | undefined {
  const validated = validatePublicBoardDataset(dataset);
  const current = validated.terms.find((term) => term.isCurrent);
  if (
    !current ||
    current.publicationStatus !== "published" ||
    !publicationForTerm(validated, validated.councilId, current.id)
  )
    return undefined;
  return current;
}

/** Utility kept public for adapters that need immutable publication values at their boundary. */
export { freezeDeep as freezePublicBoardValue };

// Keep imported type names available to consumers that build adapters from this module.
export type { ProjectDetails, ProjectStatus };
