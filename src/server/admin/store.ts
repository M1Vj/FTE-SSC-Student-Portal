import type { HardDeleteInput, HardDeleteKind, HardDeleteResult } from "./hard-delete";
import "server-only";
import type { AdminEvent, CreateEventInput, EventPatch } from "@/domain/events";

import { optionValues, type OptionListUsage } from "@/domain/site-settings";
import type { Message, MessageStatus, Project } from "@/domain/fixture";
import type {
  AdminAttendanceOption,
  AdminAttendanceStatus,
  AdminExpense,
  AdminFundsSummary,
  AdminMeeting,
  AdminMessage,
  AdminOfficer,
  AdminProject,
  AdminRecord,
  AdminRecordStatus,
} from "@/domain/admin-data";
import type { SiteSettings } from "@/domain/site-settings";
import {
  manilaTodayISO,
  type AdminTerm,
  type CreateTermInput,
  type TermPatch,
} from "@/domain/terms";
import { fail, type AdminMode, type AdminResult } from "./result";
import type {
  CreateExpenseInput,
  CreateMeetingInput,
  CreateOfficerInput,
  CreateProjectInput,
  CreateRecordInput,
  ExpensePatch,
  MeetingPatch,
  OfficerPatch,
  ProjectPatch,
  RecordPatch,
} from "./validation";

import type { PublicFundsEdit, PublicFundsEditor } from "@/domain/public-funds";

export type VersionedAdminOfficer = AdminOfficer & { updatedAt?: string };

export type MutationCtx = {
  actor: string;
  requestId: string;
  reason?: string;
  expectedUpdatedAt?: string;
  /** Required by the expense and record create actions, absent on internal writes. */
  expectedTermId?: string;
  /** Stable create attempt key used to recover a committed insert. */
  creationKey?: string;
};

/** Only the guarded record action derives these identifiers. */
export type RecordCreationCtx = MutationCtx & { creationId: string; expectedTermId: string };

export type ExpenseCreationCtx = MutationCtx & { expectedTermId: string };

export function expenseCreationConflict() {
  return fail(
    "conflict",
    "This attempt could not be matched to the original expense. Review Finances before logging it again.",
  );
}

export function recordCreationConflict() {
  return fail(
    "conflict",
    "This save does not match the original draft. Review Records before starting another draft.",
  );
}

export function creationTermConflict(ctx: MutationCtx, currentTermId: string) {
  if (ctx.expectedTermId !== undefined && ctx.expectedTermId !== currentTermId)
    return fail(
      "conflict",
      "The academic term changed. Nothing was saved. Copy your draft, then reload and review the new term.",
    );
}

/** Public feedback payload stored by submitFeedback (DAL3b). */
export type FeedbackInput = {
  name?: string;
  email?: string;
  topic: string;
  message: string;
};

export const EXPENSE_CATEGORIES = optionValues(undefined, "financeCategories");
export const RECORD_TYPES = optionValues(undefined, "documentTypes");

export function meetingStatus(date: string, now = new Date()): "Upcoming" | "Today" | "Held" {
  const today = manilaTodayISO(now);
  if (date > today) return "Upcoming";
  if (date === today) return "Today";
  return "Held";
}

export type AuditEntry = {
  id: string;
  occurredAt: string;
  tombstoneLabel?: string;
  actor: string;
  action: string;
  entityType: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  requestId: string;
  reason: string | null;
};

export type AdminSettingsValue = {
  allowCorrections: boolean;
};

/** Council email settings for notifications and replies (DAL3b). */
export type EmailSettingsValue = {
  emailFrom: string;
  emailNotifyTo: readonly string[];
  notifyOnFeedback: boolean;
  allowEmailReplies: boolean;
  askEmailOnFeedback: boolean;
};

export type EmailSettingsPatch = {
  emailFrom?: string;
  emailNotifyTo?: string[];
  notifyOnFeedback?: boolean;
  allowEmailReplies?: boolean;
  askEmailOnFeedback?: boolean;
};

/** What the UI may know about the stored provider key: never the key. */
export type EmailKeyStatus = {
  configured: boolean;
  last4: string;
};

/** Email delivery test status (DAL3c #17), persisted in admin_settings. */
export type EmailTestState =
  "not_configured" | "configured_untested" | "test_succeeded" | "test_failed";

export type EmailTestStatus = {
  state: EmailTestState;
  at: string | null;
  detail: string | null;
};

export type AdminSettingsPatch = {
  allowCorrections?: boolean;
};

export type CorrectionKind = "expense" | "record" | "meeting" | "message" | "project";

export type DeletableKind = "expense" | "record" | "meeting" | "project" | "officer";

/** History kinds, including the DAL3b officer-access ("account") ledger. */
export type HistoryKind = CorrectionKind | "event" | "officer" | "account" | "settings" | "term";

/** Internal read scope; caller authorization chooses it, never client input. */
export type HistoryReadScope = "all" | "site_text";

export type CorrectedEntity =
  AdminExpense | AdminRecord | AdminMeeting | AdminMessage | AdminProject;

export type HistoryEvent = {
  id: string;
  label: string;
  actor: string;
  /** Human-readable actor (DAL3c #18); "Unknown admin" when unresolvable. */
  actorDisplayName: string;
  /** ISO timestamp; the UI formats it in Asia/Manila. */
  at: string;
  reason: string | null;
};

/** Paged history options (DAL3c #18): newest first, 10 per page by default. */
export type HistoryPageOptions = {
  limit?: number;
  scope?: HistoryReadScope;
  /**
   * Cursor: return events older than this ISO timestamp. The live store
   * interpolates it into a PostgREST predicate, so only strict ISO stamps
   * and allowlisted ids are accepted (validated in the action via
   * parseHistoryCursor); anything else is refused before a store is reached.
   */
  before?: string;
  /**
   * Tie-breaker for the cursor (lane DAL4): the id of the last event already
   * seen. Events sharing the `before` timestamp with an id at or after this
   * value are skipped, so a page boundary inside one timestamp drops nothing.
   * Omit it to keep the legacy timestamp-only behaviour.
   */
  beforeId?: string;
};

export type HistoryPage = {
  events: readonly HistoryEvent[];
  /**
   * True when older events may exist. The page carries at most `limit`
   * events: callers must keep paging on the cursor while this is true, and
   * render the unavailable/Retry state (never "no changes") when the read
   * itself fails instead of returning a page.
   *
   * When the live walk hits its batch cap with no visible event to anchor
   * the next cursor on, the store supplies `resumeCursor` (the last row
   * examined) so the pager can still continue; it is absent otherwise.
   */
  hasOlder: boolean;
  resumeCursor?: string | null;
};

export interface AdminStore {
  listEvents(termId?: string): Promise<readonly AdminEvent[]>;
  listPublicEvents(termId: string): Promise<readonly AdminEvent[]>;
  getAdminEvent(id: string): Promise<AdminEvent | null>;
  createEvent(input: CreateEventInput, ctx: MutationCtx): Promise<AdminResult<AdminEvent>>;
  updateEvent(id: string, patch: EventPatch, ctx: MutationCtx): Promise<AdminResult<AdminEvent>>;
  setEventPublished(
    id: string,
    published: boolean,
    ctx: MutationCtx,
  ): Promise<AdminResult<AdminEvent>>;
  deleteEvent(id: string, ctx: MutationCtx): Promise<AdminResult<{ id: string }>>;
  listMessages(): Promise<readonly AdminMessage[]>;
  setMessageStatus(
    id: string,
    status: MessageStatus,
    ctx: MutationCtx,
  ): Promise<AdminResult<AdminMessage>>;
  listProjects(): Promise<readonly (Project & { updatedAt?: string })[]>;
  getProject(slug: string): Promise<Project | null>;
  getAdminProject(slug: string): Promise<AdminProject | null>;
  createProject(input: CreateProjectInput, ctx: MutationCtx): Promise<AdminResult<AdminProject>>;
  updateProject(
    id: string,
    patch: ProjectPatch,
    ctx: MutationCtx,
  ): Promise<AdminResult<AdminProject>>;
  updateProjectVisibility(
    id: string,
    input: { detailsPublic?: boolean; cardMetaPublic?: boolean },
    ctx: MutationCtx,
  ): Promise<AdminResult<Project & { updatedAt?: string }>>;
  getSiteSettings(): Promise<SiteSettings>;
  getOptionListUsage(): Promise<OptionListUsage>;
  saveSiteSettings(input: SiteSettings, ctx: MutationCtx): Promise<AdminResult<SiteSettings>>;
  listExpenses(includeVoided?: boolean, termId?: string): Promise<readonly AdminExpense[]>;
  checkExpenseCreation(ctx: ExpenseCreationCtx): Promise<AdminResult<{ receipt: string } | null>>;
  getExpenseByReceipt(termId: string, receipt: string): Promise<AdminExpense | null>;
  getFundsSummary(termId?: string): Promise<AdminFundsSummary>;
  getPublicFunds(termId: string): Promise<PublicFundsEditor>;
  setPublicFunds(input: PublicFundsEdit, ctx: MutationCtx): Promise<AdminResult<PublicFundsEditor>>;
  createExpense(input: CreateExpenseInput, ctx: MutationCtx): Promise<AdminResult<AdminExpense>>;
  updateExpense(
    receipt: string,
    patch: ExpensePatch,
    ctx: MutationCtx,
  ): Promise<AdminResult<AdminExpense>>;
  publishExpense(receipt: string, ctx: MutationCtx): Promise<AdminResult<AdminExpense>>;
  voidExpense(
    receipt: string,
    reason: string,
    ctx: MutationCtx,
  ): Promise<AdminResult<AdminExpense>>;
  listRecords(termId?: string): Promise<readonly AdminRecord[]>;
  checkRecordCreation(
    input: CreateRecordInput,
    ctx: RecordCreationCtx,
  ): Promise<AdminResult<AdminRecord | null>>;
  createRecord(
    input: CreateRecordInput,
    ctx: MutationCtx | RecordCreationCtx,
  ): Promise<AdminResult<AdminRecord>>;
  updateRecord(id: string, patch: RecordPatch, ctx: MutationCtx): Promise<AdminResult<AdminRecord>>;
  setRecordStatus(
    id: string,
    status: AdminRecordStatus,
    ctx: MutationCtx,
  ): Promise<AdminResult<AdminRecord>>;
  listMeetings(): Promise<readonly AdminMeeting[]>;
  createMeeting(input: CreateMeetingInput, ctx: MutationCtx): Promise<AdminResult<AdminMeeting>>;
  updateMeeting(
    id: string,
    patch: MeetingPatch,
    ctx: MutationCtx,
  ): Promise<AdminResult<AdminMeeting>>;
  setAttendance(
    meetingId: string,
    officerId: string,
    status: AdminAttendanceStatus,
    ctx: MutationCtx,
  ): Promise<AdminResult<AdminMeeting>>;
  listOfficers(): Promise<readonly VersionedAdminOfficer[]>;
  reorderOfficers(
    expectedIds: readonly string[],
    orderedIds: readonly string[],
    ctx: MutationCtx,
  ): Promise<AdminResult<readonly VersionedAdminOfficer[]>>;
  setOfficerPortrait(
    id: string,
    path: string | null,
    expectedPath: string | null,
    ctx: MutationCtx,
  ): Promise<AdminResult<VersionedAdminOfficer>>;
  listAttendanceOptions(): Promise<readonly AdminAttendanceOption[]>;
  createOfficer(
    input: CreateOfficerInput,
    ctx: MutationCtx,
  ): Promise<AdminResult<VersionedAdminOfficer>>;
  updateOfficer(
    id: string,
    patch: OfficerPatch,
    ctx: MutationCtx,
  ): Promise<AdminResult<VersionedAdminOfficer>>;
  setOfficerActive(
    id: string,
    active: boolean,
    ctx: MutationCtx,
  ): Promise<AdminResult<VersionedAdminOfficer>>;
  addMessageNote(id: string, note: string, ctx: MutationCtx): Promise<AdminResult<AdminMessage>>;
  listAudit(limit: number, includeTombstones?: boolean): Promise<readonly AuditEntry[]>;
  listTerms(): Promise<readonly AdminTerm[]>;
  getCurrentTerm(): Promise<AdminTerm>;
  createTerm(input: CreateTermInput, ctx: MutationCtx): Promise<AdminResult<AdminTerm>>;
  updateTerm(id: string, patch: TermPatch, ctx: MutationCtx): Promise<AdminResult<AdminTerm>>;
  setCurrentTerm(id: string, ctx: MutationCtx): Promise<AdminResult<AdminTerm>>;
  publishTerm(id: string, ctx: MutationCtx): Promise<AdminResult<AdminTerm>>;
  archiveTerm(id: string, reason: string, ctx: MutationCtx): Promise<AdminResult<AdminTerm>>;
  restoreTerm(id: string, ctx: MutationCtx): Promise<AdminResult<AdminTerm>>;
  getAdminSettings(options?: { requireCorrectionsFlag?: boolean }): Promise<AdminSettingsValue>;
  saveAdminSettings(
    patch: AdminSettingsPatch,
    ctx: MutationCtx,
  ): Promise<AdminResult<AdminSettingsValue>>;
  correctEntity(
    kind: CorrectionKind,
    id: string,
    patch: Record<string, unknown>,
    ctx: MutationCtx,
  ): Promise<AdminResult<CorrectedEntity>>;
  deleteEntity(
    kind: DeletableKind,
    id: string,
    ctx: MutationCtx,
  ): Promise<AdminResult<{ id: string }>>;
  hardDelete(
    kind: HardDeleteKind,
    id: string,
    input: HardDeleteInput,
    ctx: MutationCtx,
  ): Promise<AdminResult<HardDeleteResult>>;
  listEntityHistory(
    kind: HistoryKind,
    id: string,
    limit?: number,
    scope?: HistoryReadScope,
  ): Promise<readonly HistoryEvent[]>;
  listEntityHistoryPage(
    kind: HistoryKind,
    id: string,
    options?: HistoryPageOptions,
  ): Promise<HistoryPage>;
  /**
   * Same page read, but a live transport failure is reported instead of
   * collapsing to an empty page (lesson 11: a load failure must render the
   * unavailable/Retry state, never "no changes yet"). The sandbox
   * implementation always succeeds; the array-shaped readers above keep
   * their legacy empty-page behaviour.
   */
  listEntityHistoryPageResult(
    kind: HistoryKind,
    id: string,
    options?: HistoryPageOptions,
  ): Promise<AdminResult<HistoryPage>>;
  /**
   * Appends one audit entry for writers that live outside the two store
   * classes (DAL3b officer access and email), so their history still shows in
   * listEntityHistory. Sandbox appends to shared state; live inserts.
   */
  appendAudit(
    action: string,
    entityType: string,
    entityId: string | null,
    before: unknown,
    after: unknown,
    ctx: MutationCtx,
  ): Promise<void>;
  /**
   * Stores one public feedback message as New (DAL3b POST /api/feedback).
   * Implemented by both stores so listMessages() includes it everywhere.
   */
  submitFeedback(input: FeedbackInput): Promise<AdminResult<Message>>;
  readonly mode: AdminMode;
}
