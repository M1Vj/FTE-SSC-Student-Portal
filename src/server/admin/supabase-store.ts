import {
  optionValues,
  allOptions,
  optionListChangeError,
  OPTION_LIST_KEYS,
  type OptionListKey,
  type OptionListUsage,
} from "@/domain/site-settings";
import "server-only";
import { readProjectReceipts } from "@/domain/project-receipts";
import { normalizePublicProjectDetails } from "@/domain/project-public-details";
import { isOfficerPortraitPath } from "@/domain/officer-portrait";
import type { PublicFundsEdit, PublicFundsEditor } from "@/domain/public-funds";
import { negativePublicBalance, publicFundsConflict, publicFundsInputErrors } from "./public-funds";
import {
  parseTermCreation,
  parseTermEdit,
  termReasonFailure,
  termVersionFailure,
} from "./term-management";

import { logger } from "@/lib/logger";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { AdminEvent, CreateEventInput, EventPatch } from "@/domain/events";
import { parseAdminEventRow } from "./event-row";
import { parseCreateEvent, parseEventPatch } from "./validation";
import {
  parseSiteSettings,
  siteSettingsToRow,
  validateSiteSettings,
  DEFAULT_SITE_SETTINGS,
  type SiteSettings,
} from "@/domain/site-settings";
import {
  parseSupabaseProjectCardMetaPublic,
  parseSupabaseProjectDetailsPublic,
  supabaseProjectDetailsPublicUpdate,
  type SupabaseProjectRow,
} from "@/domain/supabase-board-repository";
import {
  type Message,
  type MessageStatus,
  type Project,
  type ProjectStatus,
} from "@/domain/fixture";
import type {
  AdminAttendanceOption,
  AdminAttendanceStatus,
  AdminExpense,
  AdminExpenseStatus,
  AdminFundsSummary,
  AdminMeeting,
  AdminMeetingType,
  AdminMessage,
  AdminProject,
  AdminProjectDetails,
  AdminRecord,
  AdminRecordStatus,
} from "@/domain/admin-data";
import { fail, failAfterMutation, ok, type AdminResult } from "./result";
import {
  creationTermConflict,
  expenseCreationConflict,
  type ExpenseCreationCtx,
  recordCreationConflict,
  type RecordCreationCtx,
  meetingStatus,
  type AdminStore,
  type AuditEntry,
  type MutationCtx,
} from "./store";
import type {
  AdminSettingsPatch,
  AdminSettingsValue,
  CorrectionKind,
  DeletableKind,
  FeedbackInput,
  HistoryEvent,
  HistoryKind,
  HistoryPage,
  HistoryPageOptions,
  VersionedAdminOfficer as AdminOfficer,
} from "./store";
import { describeAuditEntry, historyEntityTypes } from "./history";
import { encodeHistoryCursor } from "./history-cursor";
import { messageCorrectionError, messageTransitionError } from "./message-transitions";
import { deletePolicy, EXPENSE_DELETE_MESSAGE } from "./delete-policy";
import {
  HARD_DELETE_TARGETS,
  hardDeleteConfirmationError,
  hardDeleteVersionError,
  isStageTwoHardDeleteKind,
  type HardDeleteInput,
  type HardDeleteKind,
  type HardDeleteResult,
} from "./hard-delete";
import {
  TERM_SEMESTERS,
  manilaTodayISO,
  termLabel,
  termId,
  pickCurrentTerm,
  type AdminTerm,
  type CreateTermInput,
  type TermPatch,
} from "@/domain/terms";
import { resolveSupabaseCurrentTermId } from "@/domain/supabase-board-repository";
import {
  hasFields,
  isEntityVersionStamp,
  isProjectVisibilityVersion,
  normalizeExpectedUpdatedAt,
  parseActive,
  parseAdminSettingsPatch,
  parseAttendanceStatus,
  parseCreateExpense,
  parseCreateMeeting,
  parseCreateOfficer,
  parseCreateProject,
  parseCreateRecord,
  parseExpensePatch,
  parseFeedbackInput,
  parseId,
  parseMeetingPatch,
  MESSAGE_NOTE_LIMIT_MESSAGE,
  parseMessageNote,
  parseMessageStatus,
  parseOfficerPatch,
  parseProjectPatch,
  parseReasonText,
  parseRecordPatch,
  parseRecordStatus,
  parseVoidExpenseInput,
  parseVisibilityInput,
  REASON_MAX_LENGTH,
} from "./validation";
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

type RestResult = { ok: boolean; status: number; data: unknown };
type UnknownRecord = Record<string, unknown>;
type RestRequest =
  | { path: string; method: "GET" }
  | {
      path: string;
      method: "PATCH" | "POST" | "DELETE";
      body?: unknown;
      prefer?: string;
      ctx: MutationCtx;
    };

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// M3: conditional-write version predicate. Corrections and deletes REQUIRE
// ctx.expectedUpdatedAt and send it as an updated_at equality filter so two
// instances conflict instead of last-write-wins. Zero rows means conflict.
function withVersionPredicate(path: string, ctx: MutationCtx): string {
  const expected = normalizeExpectedUpdatedAt(ctx.expectedUpdatedAt);
  if (expected === undefined) return path;
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}updated_at=eq.${encodeURIComponent(expected)}`;
}

// M3: zero rows with a version predicate means a concurrent write won.
function isVersionConflict(data: unknown, ctx: MutationCtx): boolean {
  return (
    normalizeExpectedUpdatedAt(ctx.expectedUpdatedAt) !== undefined &&
    Array.isArray(data) &&
    data.length === 0
  );
}

// Lane DAL2 item V4: every compare-and-swap write requires the stamp the
// writer rendered. A missing stamp and an empty stamp both fail the same way,
// so a missing version never falls back to a freshly re-read stamp.
function versionProvided(ctx: MutationCtx): boolean {
  return normalizeExpectedUpdatedAt(ctx.expectedUpdatedAt) !== undefined;
}

function missingVersion(): ReturnType<typeof fail> {
  return fail("invalid_input", "This item changed. Reload and review before saving.", {
    version: "Reload and review before saving.",
  });
}

// M8: single shared mapping from a validated meeting patch to the row
// columns, used by both direct edits and the atomic correction RPC.
function meetingDetailsBody(value: MeetingPatch): Record<string, unknown> {
  return {
    ...(value.title !== undefined ? { title: value.title, label: value.title } : {}),
    ...(value.date !== undefined ? { meeting_date: value.date } : {}),
    ...(value.timeLabel !== undefined ? { time_label: value.timeLabel } : {}),
    ...(value.location !== undefined ? { location: value.location } : {}),
    ...(value.meetingType !== undefined ? { meeting_type: value.meetingType } : {}),
    ...(value.agenda !== undefined ? { agenda: value.agenda } : {}),
  };
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

function sanitizeActor(actor: string): string {
  return Array.from(actor.replace(/\p{Cc}/gu, ""))
    .slice(0, 254)
    .join("");
}

// --- REST error-taxonomy helpers ---
// PostgREST surfaces not_found as 200 + empty array, conflict as 409, and
// everything else as 4xx/5xx/0. These helpers collapse that into AdminErrorCode
// so API routes can map conflict->409 and not_found->404 without ever leaking
// upstream detail to clients. Retryable (rate_limited, upstream_error) stays
// fatal-neutral: callers retry; 400/404/409 are final for that payload.
export type MappedRestFailure = "not_found" | "conflict" | "upstream_error";

export function mapRestStatusToAdminCode(status: number): MappedRestFailure {
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  return "upstream_error";
}

// TODO(idempotency): mutations still mint a fresh requestId per attempt and have
// no replay ledger, so a retried save can apply twice. Groundwork in place:
// MutationCtx may carry an optional idempotencyKey (see actor.ts
// withIdempotencyKey); request() should forward it as an `Idempotency-Key`
// header and a future migration should add a keyed mutation ledger so replays
// return the original result instead of re-applying. Do not invent the ledger
// here — it needs a migration plus a cross-instance store.

function parseAdminProjectDetails(value: unknown): AdminProjectDetails | null {
  if (!isRecord(value)) return null;
  const details: AdminProjectDetails = {};
  for (const field of ["description", "owner", "timeline", "currentStatus"] as const) {
    if (typeof value[field] === "string") details[field] = value[field];
  }
  if (isStringArray(value.linkedReceipts) || typeof value.linkedReceipt === "string")
    details.linkedReceipts = readProjectReceipts(value);
  if (isStringArray(value.objectives)) details.objectives = value.objectives;
  if (isStringArray(value.photos)) details.photos = value.photos;
  if (
    typeof value.budgetPlannedCents === "number" &&
    Number.isSafeInteger(value.budgetPlannedCents)
  )
    details.budgetPlannedCents = value.budgetPlannedCents;
  if (typeof value.budgetSpentCents === "number" && Number.isSafeInteger(value.budgetSpentCents))
    details.budgetSpentCents = value.budgetSpentCents;
  if (Array.isArray(value.sdgs)) {
    const sdgs = value.sdgs.filter(
      (entry): entry is number =>
        typeof entry === "number" && Number.isInteger(entry) && entry >= 1 && entry <= 17,
    );
    if (sdgs.length <= 5 && new Set(sdgs).size === sdgs.length) details.sdgs = sdgs;
  } else if (typeof value.sdgs === "string") {
    details.sdgs = Array.from(value.sdgs.matchAll(/SDG\s+(\d{1,2})/gi), (match) => Number(match[1]))
      .filter((entry) => entry >= 1 && entry <= 17)
      .slice(0, 5);
  }
  if (Array.isArray(value.milestones) && value.milestones.length <= 20) {
    const milestones = value.milestones.flatMap((entry) =>
      isRecord(entry) && typeof entry.label === "string" && typeof entry.date === "string"
        ? [{ label: entry.label, date: entry.date }]
        : [],
    );
    if (milestones.length === value.milestones.length) details.milestones = milestones;
  }
  if (isRecord(value.publicSections)) {
    const sections = value.publicSections;
    if (
      [sections.overview, sections.results, sections.evidence, sections.documents].every(
        (entry) => typeof entry === "boolean",
      )
    ) {
      details.publicSections = {
        overview: sections.overview as boolean,
        results: sections.results as boolean,
        evidence: sections.evidence as boolean,
        documents: sections.documents as boolean,
      };
    }
  }
  if (
    Array.isArray(value.accomplishment) &&
    value.accomplishment.every(
      (entry) =>
        isRecord(entry) && typeof entry.value === "string" && typeof entry.label === "string",
    )
  ) {
    details.accomplishment = value.accomplishment.map((entry) => ({
      value: String((entry as UnknownRecord).value),
      label: String((entry as UnknownRecord).label),
    }));
  }
  if (
    Array.isArray(value.documents) &&
    value.documents.every(
      (entry) => isRecord(entry) && typeof entry.id === "string" && typeof entry.label === "string",
    )
  ) {
    details.documents = value.documents.map((entry) => ({
      id: String((entry as UnknownRecord).id),
      label: String((entry as UnknownRecord).label),
      ...(typeof (entry as UnknownRecord).filePath === "string"
        ? { filePath: String((entry as UnknownRecord).filePath) }
        : {}),
    }));
  }
  return details;
}

function parseAdminProject(value: unknown): (AdminProject & { updatedAt?: string }) | null {
  if (!isRecord(value)) return null;
  const base = parseProject({ ...value, details: undefined });
  const details = parseAdminProjectDetails(value.details ?? {});
  if (!base || !details) return null;
  // M3 fix round 2: preserve the CAS stamp so editors can send it back.
  const updatedAt: { updatedAt?: string } =
    typeof value.updated_at === "string" ? { updatedAt: value.updated_at } : {};
  return { ...base, details, ...updatedAt };
}

function parseExpenseRow(value: unknown): AdminExpense | null {
  if (!isRecord(value)) return null;
  const status = value.status;
  if (
    typeof value.receipt !== "string" ||
    typeof value.description !== "string" ||
    typeof value.category !== "string" ||
    typeof value.transacted_on !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value.transacted_on) ||
    (value.posted_on !== null && typeof value.posted_on !== "string") ||
    (typeof value.amount_cents !== "number" && typeof value.amount_cents !== "string") ||
    !["Approved", "Published", "Voided"].includes(String(status)) ||
    (value.file_path !== null &&
      value.file_path !== undefined &&
      typeof value.file_path !== "string") ||
    (value.void_reason !== null &&
      value.void_reason !== undefined &&
      typeof value.void_reason !== "string") ||
    (value.voided_at !== null &&
      value.voided_at !== undefined &&
      typeof value.voided_at !== "string")
  )
    return null;
  const amountCents = Number(value.amount_cents);
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) return null;
  return {
    receipt: value.receipt,
    description: value.description,
    category: value.category,
    transactedOn: value.transacted_on,
    postedOn: typeof value.posted_on === "string" ? value.posted_on : null,
    amountCents,
    status: status as AdminExpenseStatus,
    ...(typeof value.file_path === "string" ? { filePath: value.file_path } : {}),
    voidReason: typeof value.void_reason === "string" ? value.void_reason : null,
    voidedAt: typeof value.voided_at === "string" ? value.voided_at : null,
    // Lane DAL2 item E1: carry the CAS stamp so editors can send it back.
    ...(typeof value.updated_at === "string" ? { updatedAt: value.updated_at } : {}),
  };
}

function recordInsert(id: string, termId: string, input: CreateRecordInput) {
  return {
    id,
    council_id: "fte-ssc",
    term_id: termId,
    title: input.title,
    type: input.type,
    doc_date: input.docDate,
    status: "Draft",
    file_path: input.filePath ?? null,
  };
}

function matchesRecordInsert(row: UnknownRecord, expected: ReturnType<typeof recordInsert>) {
  return Object.entries(expected).every(([column, value]) => row[column] === value);
}

function parseRecordRow(value: unknown): AdminRecord | null {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.title !== "string" ||
    typeof value.type !== "string" ||
    typeof value.doc_date !== "string"
  )
    return null;
  if (!["Published", "Archived", "Draft", "Needs review"].includes(String(value.status)))
    return null;
  if (
    value.file_path !== null &&
    value.file_path !== undefined &&
    typeof value.file_path !== "string"
  )
    return null;
  return {
    id: value.id,
    title: value.title,
    type: value.type,
    docDate: value.doc_date,
    status: value.status as AdminRecordStatus,
    ...(typeof value.file_path === "string" ? { filePath: value.file_path } : {}),
    // Lane DAL2 item R3: carry the CAS stamp so editors can send it back.
    ...(typeof value.updated_at === "string" ? { updatedAt: value.updated_at } : {}),
  };
}

function parseAgenda(value: unknown): { time: string; label: string }[] | null {
  if (!Array.isArray(value)) return null;
  const parsed = value.flatMap((entry) =>
    isRecord(entry) && typeof entry.time === "string" && typeof entry.label === "string"
      ? [{ time: entry.time, label: entry.label }]
      : [],
  );
  return parsed.length === value.length ? parsed : null;
}

function parseMeetingRow(
  value: unknown,
): (Omit<AdminMeeting, "status" | "attendance"> & { updatedAt?: string }) | null {
  if (!isRecord(value)) return null;
  const agenda = parseAgenda(value.agenda);
  const type = value.meeting_type;
  if (
    typeof value.id !== "string" ||
    typeof value.title !== "string" ||
    typeof value.meeting_date !== "string" ||
    typeof value.time_label !== "string" ||
    typeof value.location !== "string" ||
    typeof type !== "string" ||
    !type.trim() ||
    !agenda
  )
    return null;
  // M3 fix round 2: preserve the CAS stamp so editors can send it back.
  const updatedAt: { updatedAt?: string } =
    typeof value.updated_at === "string" ? { updatedAt: value.updated_at } : {};
  return {
    id: value.id,
    title: value.title,
    date: value.meeting_date,
    timeLabel: value.time_label,
    location: value.location,
    meetingType: type as AdminMeetingType,
    agenda,
    ...updatedAt,
  };
}

function parseOfficerRow(value: unknown): AdminOfficer | null {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    typeof value.position !== "string" ||
    typeof value.committee !== "string"
  )
    return null;
  if (
    typeof value.email !== "string" ||
    typeof value.office_hours !== "string" ||
    typeof value.active !== "boolean"
  )
    return null;
  return {
    id: value.id,
    name: value.name,
    position: value.position,
    committee: value.committee,
    email: value.email || undefined,
    officeHours: value.office_hours,
    ...(isOfficerPortraitPath(value.portrait_path, value.id)
      ? { portraitPath: value.portrait_path }
      : {}),
    active: value.active,
    sortOrder: typeof value.sort_order === "number" ? value.sort_order : 0,
    ...(typeof value.updated_at === "string" ? { updatedAt: value.updated_at } : {}),
    present: 0,
    late: 0,
    excused: 0,
    unexcused: 0,
    attended: 0,
    total: 0,
    percentage: 0,
  };
}

function parseAttendanceRow(
  value: unknown,
): { meetingId: string; officerId: string; status: AdminAttendanceStatus } | null {
  if (
    !isRecord(value) ||
    typeof value.meeting_id !== "string" ||
    typeof value.officer_id !== "string"
  )
    return null;
  if (value.status === "Absent")
    return { meetingId: value.meeting_id, officerId: value.officer_id, status: "Unexcused" };
  const status = parseAttendanceStatus(value.status);
  return status.ok
    ? { meetingId: value.meeting_id, officerId: value.officer_id, status: status.value }
    : null;
}

function recordTransition(current: AdminRecordStatus, next: AdminRecordStatus): string | null {
  const allowed: Readonly<Record<AdminRecordStatus, readonly AdminRecordStatus[]>> = {
    Draft: ["Needs review", "Published", "Archived"],
    "Needs review": ["Draft", "Published"],
    // Lane DAL2 item R2: publishing is reversible through the reasoned unpublish flow.
    Published: ["Archived", "Draft"],
    Archived: ["Draft"],
  };
  if (allowed[current].includes(next)) return null;
  if (current === "Published") return "A published record can only be archived or unpublished.";
  return `A ${current.toLowerCase()} record cannot move to ${next}.`;
}

function parseTermRow(value: unknown): AdminTerm | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || typeof value.academic_year !== "string") return null;
  if (typeof value.starts_on !== "string" || typeof value.ends_on !== "string") return null;
  const semester = value.name;
  if (semester !== "First Semester" && semester !== "Second Semester" && semester !== "Midyear")
    return null;
  if (!TERM_SEMESTERS.includes(semester)) return null;
  const opening =
    typeof value.opening_cents === "number" &&
    Number.isInteger(value.opening_cents) &&
    value.opening_cents >= 0
      ? value.opening_cents
      : 0;
  return {
    id: value.id,
    academicYear: value.academic_year,
    label: typeof value.label === "string" ? value.label : undefined,
    updatedAt: typeof value.updated_at === "string" ? value.updated_at : undefined,
    publicationStatus:
      value.publication_status === "draft"
        ? "draft"
        : value.publication_status === "published"
          ? "published"
          : "archived",
    semester,
    startsOn: value.starts_on,
    endsOn: value.ends_on,
    openingCents: opening,
    isCurrent: value.is_current === true,
    isPublished: value.publication_status === "published",
  };
}

function parseMessage(value: unknown): Message | null {
  if (!isRecord(value)) return null;
  const status = parseMessageStatus(value.status);
  if (
    typeof value.id !== "string" ||
    typeof value.sender !== "string" ||
    typeof value.topic !== "string" ||
    typeof value.message !== "string" ||
    typeof value.created_at !== "string" ||
    !status.ok
  )
    return null;
  return {
    id: value.id,
    sender: value.sender,
    topic: value.topic,
    message: value.message,
    status: status.value,
    date: value.created_at,
  };
}

function parseAdminMessage(value: unknown): AdminMessage | null {
  const message = parseMessage(value);
  if (!message || !isRecord(value)) return null;
  const rawNotes = value.internal_notes ?? [];
  if (!Array.isArray(rawNotes) || rawNotes.some((entry) => typeof entry !== "string")) return null;
  const internalNotes: string[] = [];
  for (const entry of rawNotes as unknown[]) {
    if (typeof entry !== "string") return null;
    internalNotes.push(entry);
  }
  return { ...message, internalNotes, ...updatedStamp(value) };
}

function updatedStamp(value: UnknownRecord): { updatedAt?: string } {
  return typeof value.updated_at === "string" ? { updatedAt: value.updated_at } : {};
}

function parseProject(value: unknown): (Project & { updatedAt?: string }) | null {
  if (!isRecord(value)) return null;
  const allowedStatuses: readonly ProjectStatus[] = ["Completed", "Ongoing", "Proposed"];
  if (
    typeof value.id !== "string" ||
    typeof value.slug !== "string" ||
    typeof value.name !== "string" ||
    typeof value.status !== "string" ||
    !allowedStatuses.includes(value.status as ProjectStatus) ||
    typeof value.published !== "boolean" ||
    typeof value.summary !== "string"
  )
    return null;
  if (value.details !== undefined && !isRecord(value.details)) return null;

  const row: SupabaseProjectRow = {
    id: value.id,
    slug: value.slug,
    status: value.status,
    details_public: value.details_public,
    card_meta_public: value.card_meta_public,
  };
  const details =
    isRecord(value.details) && Object.keys(value.details).length > 0
      ? normalizePublicProjectDetails(value.details)
      : undefined;
  // M3 fix round 2: preserve the CAS stamp so editors can send it back.
  const updatedAt: { updatedAt?: string } =
    typeof value.updated_at === "string" ? { updatedAt: value.updated_at } : {};
  return {
    id: value.id,
    slug: value.slug,
    name: value.name,
    status: value.status as ProjectStatus,
    published: value.published,
    summary: value.summary,
    detailsPublic: parseSupabaseProjectDetailsPublic(row),
    cardMetaPublic: parseSupabaseProjectCardMetaPublic(row),
    ...(details ? { details } : {}),
    ...updatedAt,
  };
}

function oneRow(value: unknown): UnknownRecord | null {
  if (!Array.isArray(value) || value.length !== 1) return null;
  return isRecord(value[0]) ? value[0] : null;
}

function parsePublicFunds(value: unknown, termId: string): PublicFundsEditor | null {
  if (!isRecord(value) || value.termId !== termId) return null;
  const funds = value as PublicFundsEditor;
  if (
    Object.keys(publicFundsInputErrors(funds)).length ||
    !Number.isSafeInteger(funds.publishedSpentCents) ||
    funds.publishedSpentCents < 0
  )
    return null;
  return funds;
}

// Comparable key for the (occurred_at, id) keyset: one string so the anchor
// comparison cannot mix a timestamp-only tie-break with an id one.
function historyRowKey(at: string, id: string): string {
  return `${at}\u0000${id}`;
}

// PostgREST `like.` becomes SQL LIKE, where `%`, `_` (and the backslash
// itself) are wildcards. Escape them with the default backslash escape so a
// meeting id containing `_` cannot match `:`-suffixed attendance rows of a
// different meeting.
function escapePostgrestLike(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

function matchesSiteSettingsRow(row: UnknownRecord, expected: Record<string, unknown>): boolean {
  return Object.entries(expected).every(([column, value]) => {
    if (!Object.hasOwn(row, column)) return false;
    return isDeepStrictEqual(row[column], value);
  });
}

export class SupabaseAdminStore implements AdminStore {
  readonly mode = "live" as const;
  private readonly baseUrl: string;

  constructor(
    url: string,
    private readonly serviceRoleKey: string,
  ) {
    this.baseUrl = url.replace(/\/+$/, "");
  }

  private async currentTermRow(): Promise<UnknownRecord | null> {
    const result = await this.request({
      path: "academic_terms?council_id=eq.fte-ssc&select=*&order=starts_on.desc",
      method: "GET",
    });
    if (!result.ok || !Array.isArray(result.data)) return null;
    const id = resolveSupabaseCurrentTermId(result.data, manilaTodayISO());
    return result.data.find((row): row is UnknownRecord => isRecord(row) && row.id === id) ?? null;
  }

  private async currentTermId(): Promise<string | null> {
    const row = await this.currentTermRow();
    return row && typeof row.id === "string" ? row.id : null;
  }

  private async requiredCurrentTermId(): Promise<string> {
    const termId = await this.currentTermId();
    if (!termId)
      throw new Error(
        "Admin data is unavailable because the current academic term could not be read.",
      );
    return termId;
  }

  private async request(
    request: RestRequest & { reviewedTermId?: string },
    signal?: AbortSignal,
  ): Promise<RestResult> {
    const body = request.method === "GET" ? undefined : request.body;
    // M3: conditional writes carry the updated_at predicate so concurrent
    // writers conflict instead of overwriting each other.
    const path =
      request.method === "PATCH" || request.method === "DELETE"
        ? withVersionPredicate(request.path, request.ctx)
        : request.path;
    const reason =
      request.method === "GET" || !("ctx" in request) || typeof request.ctx.reason !== "string"
        ? null
        : request.ctx.reason.trim();
    const headers: Record<string, string> = {
      apikey: this.serviceRoleKey,
      Authorization: `Bearer ${this.serviceRoleKey}`,
      ...(request.method !== "GET"
        ? {
            "x-admin-actor": sanitizeActor(request.ctx.actor),
            "x-request-id": request.ctx.requestId,
            ...(request.reviewedTermId !== undefined
              ? { "x-admin-current-term": request.reviewedTermId }
              : {}),
            ...(request.path.startsWith("rpc/admin_hard_delete")
              ? { "x-admin-storage-origin": new URL(this.baseUrl).origin }
              : {}),
          }
        : {}),
      ...(reason ? { "x-admin-reason-b64": Buffer.from(reason, "utf8").toString("base64") } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(request.method !== "GET" && request.prefer ? { Prefer: request.prefer } : {}),
    };
    try {
      const response = await fetch(`${this.baseUrl}/rest/v1/${path}`, {
        method: request.method,
        ...(signal ? { signal } : {}),
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        cache: "no-store",
        redirect: "error",
      });
      let data: unknown = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }
      return { ok: response.ok, status: response.status, data };
    } catch {
      return { ok: false, status: 0, data: null };
    }
  }

  async listMessages(): Promise<readonly AdminMessage[]> {
    const result = await this.request({
      path: "messages?council_id=eq.fte-ssc&select=id,sender,topic,message,status,created_at,internal_notes,updated_at&order=created_at.desc",
      method: "GET",
    });
    if (!result.ok || !Array.isArray(result.data))
      throw new Error("Messages are unavailable. Contact the administrator.");
    const messages = result.data.map(parseAdminMessage);
    if (messages.some((message) => message === null))
      throw new Error("Messages are unavailable. Contact the administrator.");
    return messages.filter((message): message is AdminMessage => message !== null);
  }

  async setMessageStatus(id: string, status: MessageStatus, ctx: MutationCtx) {
    const checkedId = parseId(id);
    if (!checkedId.ok)
      return fail("invalid_input", "Message ID is invalid.", checkedId.fieldErrors);
    const checkedStatus = parseMessageStatus(status);
    if (!checkedStatus.ok)
      return fail(
        "invalid_input",
        "Status must be New, In review or Resolved.",
        checkedStatus.fieldErrors,
      );
    // Read the current row first so a locked Resolved message, a missing row,
    // and a stale stamp fail with the same error taxonomy as records.
    const current = await this.readMessageStatus(checkedId.value);
    if (!current.ok)
      return fail(current.error.code, current.error.message, current.error.fieldErrors);
    const transitionError = messageTransitionError(current.data, checkedStatus.value);
    if (transitionError) return fail("conflict", transitionError);
    return this.writeMessageStatus(checkedId.value, checkedStatus.value, current.data, ctx);
  }

  /**
   * Reads the live status of one message. Returns the parsed status or the
   * not_found/upstream failure the caller must return.
   */
  private async readMessageStatus(id: string): Promise<AdminResult<MessageStatus>> {
    const currentResult = await this.request({
      path: `messages?id=eq.${encodeURIComponent(id)}&council_id=eq.fte-ssc&select=id,status&limit=1`,
      method: "GET",
    });
    if (!currentResult.ok || !Array.isArray(currentResult.data))
      return fail(
        "upstream_error",
        "Message could not be checked before updating its status. Contact the administrator.",
      );
    if (currentResult.data.length === 0) return fail("not_found", "Message was not found.");
    const currentRow = oneRow(currentResult.data);
    const currentStatus = currentRow ? parseMessageStatus(currentRow.status) : null;
    if (!currentStatus || !currentStatus.ok)
      return fail("upstream_error", "Message data is unavailable. Contact the administrator.");
    return ok(this.mode, currentStatus.value);
  }

  /**
   * Applies one message status write with compare-and-swap (lane DAL4). The
   * rendered version is REQUIRED; the PATCH carries both the status and the
   * updated_at equality predicates, mirroring setRecordStatus, so a
   * concurrent write conflicts instead of overwriting. The reason travels in
   * ctx for the audit trigger; corrections callers supply it, direct status
   * callers never reach a locked move.
   */
  private async writeMessageStatus(
    id: string,
    next: MessageStatus,
    current: MessageStatus,
    ctx: MutationCtx,
  ) {
    // The stamp is interpolated into a PostgREST equality predicate below,
    // and encodeURIComponent is not PostgREST quoting, so only a strict ISO
    // stamp is accepted: anything else fails here instead of reaching the
    // query string. Lengths count code points, matching the database.
    if (!isEntityVersionStamp(ctx.expectedUpdatedAt)) {
      return fail("invalid_input", "This item changed. Reload and review before saving.", {
        version: "Reload and review before saving.",
      });
    }
    // Same 500-character audit-reason contract as the sandbox store and the
    // action: reject before the PATCH so live accepts exactly what the
    // sandbox accepts.
    if (
      typeof ctx.reason === "string" &&
      Array.from(ctx.reason.trim()).length > REASON_MAX_LENGTH
    ) {
      return fail("invalid_input", "Reason must be at most 500 characters.", {
        reason: "Keep the reason under 500 characters.",
      });
    }
    const result = await this.request({
      path: `messages?id=eq.${encodeURIComponent(id)}&council_id=eq.fte-ssc&status=eq.${encodeURIComponent(current)}&select=id,sender,topic,message,status,created_at,internal_notes,updated_at`,
      method: "PATCH",
      // The version predicate (request()) is the CAS guard. The body stamp
      // is required: where the bump trigger is absent the row keeps the
      // sent value, and where the trigger is present it overwrites it with
      // its own clock (verified by read-back below, which returns the
      // trigger's stamp, not this one).
      body: { status: next, updated_at: new Date().toISOString() },
      prefer: "return=representation",
      ctx,
    });
    if (!result.ok)
      return fail(
        "upstream_error",
        "The message status could not be saved. Contact the administrator.",
      );
    const row = oneRow(result.data);
    if (!row) {
      if (isVersionConflict(result.data, ctx)) {
        return fail("conflict", "Someone changed this item. Reload and review.");
      }
      return Array.isArray(result.data) && result.data.length === 0
        ? fail(
            "conflict",
            "The message changed before its status could be saved. Reload and try again.",
          )
        : fail(
            "upstream_error",
            "The updated message could not be read. Contact the administrator.",
          );
    }
    const updated = parseAdminMessage(row);
    if (!updated || updated.id !== id || updated.status !== next) {
      return fail(
        "upstream_error",
        "The updated message could not be verified. Contact the administrator.",
      );
    }
    return ok(this.mode, updated);
  }

  async listEvents(termId?: string): Promise<readonly AdminEvent[]> {
    if (termId !== undefined && !parseId(termId, 128).ok) throw new Error("Term is invalid.");
    const result = await this.request({
      method: "GET",
      path: `events?council_id=eq.fte-ssc${termId ? `&term_id=eq.${encodeURIComponent(termId)}` : ""}&select=*,event_images(*)&order=event_date.desc,id.asc`,
    });
    if (!result.ok || !Array.isArray(result.data))
      throw new Error("Events are unavailable. Reload and retry.");
    const events = result.data.map(parseAdminEventRow);
    if (events.some((event) => !event))
      throw new Error("Event data is unavailable. Reload and retry.");
    return events.filter((event): event is AdminEvent => event !== null);
  }

  async listPublicEvents(termId: string): Promise<readonly AdminEvent[]> {
    if (!parseId(termId, 128).ok) return [];
    const terms = await this.request({
      method: "GET",
      path: `academic_terms?id=eq.${encodeURIComponent(termId)}&council_id=eq.fte-ssc&publication_status=eq.published&select=id`,
    });
    if (!terms.ok || !Array.isArray(terms.data)) throw new Error("Term is unavailable.");
    if (!terms.data.length) return [];
    return (await this.listEvents(termId)).filter((event) => event.published);
  }

  async getAdminEvent(id: string): Promise<AdminEvent | null> {
    if (!parseId(id, 128).ok) return null;
    const result = await this.request({
      method: "GET",
      path: `events?council_id=eq.fte-ssc&id=eq.${encodeURIComponent(id)}&select=*,event_images(*)&limit=1`,
    });
    if (!result.ok || !Array.isArray(result.data))
      throw new Error("Event data is unavailable. Reload and retry.");
    if (!result.data.length) return null;
    const event = parseAdminEventRow(oneRow(result.data));
    if (!event) throw new Error("Event data is unavailable. Reload and retry.");
    return event;
  }

  private async mutateEvent(
    operation: string,
    id: string,
    payload: unknown,
    ctx: MutationCtx,
  ): Promise<AdminResult<AdminEvent | { id: string }>> {
    if (!parseId(id, 128).ok) return fail("invalid_input", "Event ID is invalid.");
    if (
      operation !== "create" &&
      (!versionProvided(ctx) || !isEntityVersionStamp(ctx.expectedUpdatedAt))
    )
      return missingVersion();
    if (
      ctx.reason !== undefined &&
      (typeof ctx.reason !== "string" || Array.from(ctx.reason.trim()).length > 500)
    )
      return fail("invalid_input", "Keep the reason to 500 characters or fewer.", {
        reason: "Use 10–500 characters.",
      });
    const result = await this.request({
      path: "rpc/admin_mutate_event",
      method: "POST",
      ctx,
      body: {
        p_operation: operation,
        p_id: id,
        p_expected_updated_at: normalizeExpectedUpdatedAt(ctx.expectedUpdatedAt) ?? null,
        p_payload: payload,
      },
    });
    if (!result.ok)
      return fail(
        result.status === 409
          ? "conflict"
          : result.status === 400
            ? "invalid_input"
            : "upstream_error",
        "The event could not be saved. Reload and review before trying again.",
      );
    if (!isRecord(result.data))
      return failAfterMutation(
        "upstream_error",
        "The event result could not be verified. Reload and review.",
      );
    if (result.data.ok === false) {
      const code = result.data.code;
      if (
        code === "invalid_input" ||
        code === "conflict" ||
        code === "not_found" ||
        code === "forbidden"
      )
        return fail(
          code,
          typeof result.data.message === "string"
            ? result.data.message
            : "Event could not be saved.",
        );
      return fail("upstream_error", "The event could not be saved.");
    }
    if (result.data.ok !== true || result.data.id !== id)
      return failAfterMutation(
        "upstream_error",
        "The event result could not be verified. Reload and review.",
      );
    if (operation === "delete") return ok(this.mode, { id });
    const event = parseAdminEventRow(result.data.event);
    return event && event.id === id
      ? ok(this.mode, event)
      : failAfterMutation(
          "upstream_error",
          "The saved event could not be read. Reload and review.",
        );
  }

  private async eventWrite(
    operation: string,
    id: string,
    payload: unknown,
    ctx: MutationCtx,
  ): Promise<AdminResult<AdminEvent>> {
    const result = await this.mutateEvent(operation, id, payload, ctx);
    if (!result.ok) return result;
    if (!("updatedAt" in result.data))
      return failAfterMutation(
        "upstream_error",
        "The event result could not be read. Reload and review.",
      );
    return ok(this.mode, result.data);
  }

  async createEvent(input: CreateEventInput, ctx: MutationCtx): Promise<AdminResult<AdminEvent>> {
    const checked = parseCreateEvent(input);
    if (!checked.ok) return fail("invalid_input", "Event input is invalid.", checked.fieldErrors);
    return this.eventWrite("create", `EVT-${randomUUID()}`, checked.value, ctx);
  }

  async updateEvent(
    id: string,
    patch: EventPatch,
    ctx: MutationCtx,
  ): Promise<AdminResult<AdminEvent>> {
    const checked = parseEventPatch(patch);
    if (!checked.ok) return fail("invalid_input", "Event input is invalid.", checked.fieldErrors);
    return this.eventWrite("update", id, checked.value, ctx);
  }

  async setEventPublished(
    id: string,
    published: boolean,
    ctx: MutationCtx,
  ): Promise<AdminResult<AdminEvent>> {
    if (typeof published !== "boolean")
      return fail("invalid_input", "Choose a publication status.");
    if (!published) {
      const reason = parseReasonText(ctx.reason);
      if (!reason.ok)
        return fail("invalid_input", "An unpublish reason is required.", reason.fieldErrors);
    }
    return this.eventWrite(published ? "publish" : "unpublish", id, {}, ctx);
  }

  async deleteEvent(id: string, ctx: MutationCtx): Promise<AdminResult<{ id: string }>> {
    const reason = parseReasonText(ctx.reason);
    if (!reason.ok)
      return fail("invalid_input", "A deletion reason is required.", reason.fieldErrors);
    const result = await this.mutateEvent("delete", id, {}, { ...ctx, reason: reason.value });
    return result.ok ? ok(this.mode, { id: result.data.id }) : result;
  }

  async listProjects(): Promise<readonly (Project & { updatedAt?: string })[]> {
    const termId = await this.requiredCurrentTermId();
    const result = await this.request({
      path: `projects?term_id=eq.${encodeURIComponent(termId)}&select=*&order=id.asc`,
      method: "GET",
    });
    if (!result.ok || !Array.isArray(result.data))
      throw new Error("Projects are unavailable. Contact the administrator.");
    const projects = result.data.map(parseProject);
    if (projects.some((project) => project === null))
      throw new Error("Projects are unavailable. Contact the administrator.");
    return projects.filter((project): project is Project => project !== null);
  }

  async getProject(slug: string): Promise<Project | null> {
    const termId = await this.requiredCurrentTermId();
    const result = await this.request({
      path: `projects?term_id=eq.${encodeURIComponent(termId)}&slug=eq.${encodeURIComponent(slug)}&select=*&limit=1`,
      method: "GET",
    });
    if (!result.ok || !Array.isArray(result.data))
      throw new Error("Project data is unavailable. Contact the administrator.");
    if (result.data.length === 0) return null;
    const row = oneRow(result.data);
    const project = row ? parseProject(row) : null;
    if (!project) throw new Error("Project data is unavailable. Contact the administrator.");
    return project;
  }

  async getAdminProject(slug: string): Promise<AdminProject | null> {
    const termId = await this.requiredCurrentTermId();
    const result = await this.request({
      path: `projects?term_id=eq.${encodeURIComponent(termId)}&slug=eq.${encodeURIComponent(slug)}&select=*&limit=1`,
      method: "GET",
    });
    if (!result.ok || !Array.isArray(result.data))
      throw new Error("Project data is unavailable. Contact the administrator.");
    if (result.data.length === 0) return null;
    const row = oneRow(result.data);
    const project = row ? parseAdminProject(row) : null;
    if (!project) throw new Error("Project data is unavailable. Contact the administrator.");
    return project;
  }

  async createProject(input: CreateProjectInput, ctx: MutationCtx) {
    const checked = parseCreateProject(input);
    if (!checked.ok) return fail("invalid_input", "Project input is invalid.", checked.fieldErrors);
    const termId = await this.currentTermId();
    if (!termId) return fail("upstream_error", "The current academic term could not be read.");
    if (creationTermConflict(ctx, termId))
      return fail(
        "conflict",
        "The academic term changed. Check Projects before starting another draft.",
      );
    const prefix = /^project:[0-9a-f-]{36}:/.exec(ctx.requestId)?.[0];
    const reconcile = async () => {
      if (!prefix) return null;
      const audit = await this.request({
        path: `admin_audit_log?entity_type=eq.projects&action=eq.projects.insert&request_id=like.${encodeURIComponent(prefix)}*&select=request_id,entity_id,after&limit=2`,
        method: "GET",
      });
      const unknown = fail(
        "upstream_error",
        "We couldn’t verify this request. Retry here with the same details.",
      );
      if (!audit.ok || !Array.isArray(audit.data)) return unknown;
      if (audit.data.length === 0) return null;
      const entry = oneRow(audit.data);
      const original = entry?.after;
      const conflict = fail(
        "conflict",
        "This request already created a project. Check Projects before starting another draft.",
      );
      if (
        !entry ||
        entry.request_id !== ctx.requestId ||
        !isRecord(original) ||
        original.term_id !== termId ||
        original.id !== entry.entity_id ||
        typeof original.created_at !== "string" ||
        typeof original.id !== "string" ||
        !parseId(original.id, 128).ok
      )
        return conflict;
      const saved = await this.request({
        path: `projects?term_id=eq.${encodeURIComponent(termId)}&id=eq.${encodeURIComponent(original.id)}&select=*&limit=1`,
        method: "GET",
      });
      if (!saved.ok || !Array.isArray(saved.data)) return unknown;
      const row = oneRow(saved.data);
      if (
        !row ||
        row.id !== original.id ||
        row.term_id !== termId ||
        row.created_at !== original.created_at
      )
        return conflict;
      const project = parseAdminProject(row);
      return project ? ok(this.mode, project) : unknown;
    };
    const year = manilaTodayISO().slice(0, 4);
    const [projectIds, termProjects] = await Promise.all([
      this.request({
        path: `projects?select=id&id=like.${encodeURIComponent(`PROJ-${year}-*`)}&order=id.desc&limit=999`,
        method: "GET",
      }),
      this.request({
        path: `projects?term_id=eq.${encodeURIComponent(termId)}&select=slug`,
        method: "GET",
      }),
    ]);
    if (
      !projectIds.ok ||
      !Array.isArray(projectIds.data) ||
      projectIds.data.some((row) => !isRecord(row) || typeof row.id !== "string")
    ) {
      return fail("upstream_error", "Project IDs could not be checked before saving.");
    }
    if (
      !termProjects.ok ||
      !Array.isArray(termProjects.data) ||
      termProjects.data.some((row) => !isRecord(row) || typeof row.slug !== "string")
    ) {
      return fail("upstream_error", "Project slugs could not be checked before saving.");
    }
    // Read the receipt after allocation reads. Overlapping retries that saw the
    // same free ID or slug are also fenced by the existing unique constraints.
    const replay = await reconcile();
    if (replay) return replay;
    const ids = projectIds.data.filter(isRecord);
    const slugs = termProjects.data.filter(isRecord);
    const baseSlug =
      checked.value.slug ??
      checked.value.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60)
        .replace(/-+$/g, "");
    let slug = baseSlug;
    let suffix = 1;
    while (slugs.some((row) => row.slug === slug)) {
      suffix += 1;
      const ending = `-${suffix}`;
      slug = `${baseSlug.slice(0, Math.max(1, 60 - ending.length)).replace(/-+$/g, "")}${ending}`;
    }
    const nextNumber =
      ids.reduce((max, row) => {
        if (!isRecord(row) || typeof row.id !== "string") return max;
        const match = new RegExp(`^PROJ-${year}-(\\d+)$`).exec(row.id);
        return match ? Math.max(max, Number(match[1])) : max;
      }, 0) + 1;
    if (nextNumber > 999) return fail("conflict", "The project ID sequence is full for this year.");
    const id = `PROJ-${year}-${String(nextNumber).padStart(3, "0")}`;
    const result = await this.request({
      path: "projects?select=*",
      method: "POST",
      body: {
        id,
        council_id: "fte-ssc",
        term_id: termId,
        slug,
        name: checked.value.name,
        status: checked.value.status,
        published: checked.value.published,
        summary: checked.value.summary,
        details: {},
      },
      prefer: "return=representation",
      ctx,
      reviewedTermId: ctx.expectedTermId,
    });
    const row = result.ok ? oneRow(result.data) : null;
    const project =
      row && (!prefix || (row.id === id && row.term_id === termId && row.slug === slug))
        ? parseAdminProject(row)
        : null;
    if (project) return ok(this.mode, project);
    const recovered = await reconcile();
    if (recovered) return recovered;
    return this.creationFailure(
      result,
      "That project ID or slug is already in use.",
      "We couldn’t confirm the save. Retry here with the same details.",
    );
  }

  async updateProject(id: string, patch: ProjectPatch, ctx: MutationCtx) {
    return this.writeProject(id, patch, { ...ctx, reason: undefined });
  }

  private async writeProject(id: string, patch: ProjectPatch, ctx: MutationCtx) {
    // M3 fix round 2: direct edits carry the version they loaded; a missing
    // version fails instead of silently overwriting.
    const checkedId = parseId(id, 128);
    if (!checkedId.ok)
      return fail("invalid_input", "Project ID is invalid.", checkedId.fieldErrors);
    const checked = parseProjectPatch(patch);
    if (!checked.ok) return fail("invalid_input", "Project input is invalid.", checked.fieldErrors);
    const termId = await this.currentTermId();
    if (!termId) return fail("upstream_error", "The current academic term could not be read.");
    const { name, slug, status, summary, published, ...detailsPatch } = checked.value;
    const patchBody = {
      ...(name !== undefined ? { name } : {}),
      ...(slug !== undefined ? { slug } : {}),
      ...(status !== undefined ? { status } : {}),
      ...(summary !== undefined ? { summary } : {}),
      ...(published !== undefined ? { published } : {}),
      ...(Object.keys(detailsPatch).length ? { details: detailsPatch } : {}),
    };
    const result = await this.request({
      path: "rpc/admin_update_project",
      method: "POST",
      // Lane DAL2 item V4: the rendered version rides into the RPC so a cold
      // process or a second instance conflicts instead of silently
      // overwriting. A missing version never reaches the RPC: updateProject
      // rejects it above, so the SQL check always has a stamp to enforce.
      // Fix round 1 item 2.3: send the normalized stamp (trimmed; ""/blank
      // already rejected above) so the gate and the RPC never disagree.
      body: {
        p_project_id: checkedId.value,
        p_term_id: termId,
        p_patch: patchBody,
        p_expected_updated_at: normalizeExpectedUpdatedAt(ctx.expectedUpdatedAt) ?? null,
      },
      ctx,
    });
    if (
      !result.ok &&
      result.status === 422 &&
      isRecord(result.data) &&
      result.data.code === "PT422" &&
      result.data.hint === "linkedReceipts" &&
      typeof result.data.message === "string"
    ) {
      return fail("invalid_input", "Project input is invalid.", {
        linkedReceipts: result.data.message,
      });
    }
    if (
      !result.ok &&
      result.status === 403 &&
      isRecord(result.data) &&
      result.data.code === "PT403" &&
      result.data.hint === "project_correction" &&
      typeof result.data.message === "string"
    ) {
      return fail("forbidden", result.data.message);
    }
    if (!result.ok)
      return result.status === 409
        ? fail("conflict", "Project name or slug is already in use.")
        : fail("upstream_error", "Project could not be saved. Contact the administrator.");
    const row = oneRow(result.data);
    if (!row) {
      if (isVersionConflict(result.data, ctx)) {
        return fail("conflict", "Someone changed this item. Reload and review.");
      }
      return Array.isArray(result.data) && result.data.length === 0
        ? fail("not_found", "Project was not found.")
        : fail("upstream_error", "The saved project could not be read. Contact the administrator.");
    }
    const project = parseAdminProject(row);
    return project
      ? ok(this.mode, project)
      : fail("upstream_error", "The saved project could not be verified.");
  }

  async updateProjectVisibility(
    id: string,
    input: { detailsPublic?: boolean; cardMetaPublic?: boolean },
    ctx: MutationCtx,
  ) {
    const expectedUpdatedAt = ctx.expectedUpdatedAt;
    if (!isProjectVisibilityVersion(expectedUpdatedAt) || expectedUpdatedAt.includes("#")) {
      return missingVersion();
    }
    const checkedId = parseId(id, 128);
    if (!checkedId.ok)
      return fail("invalid_input", "Project ID is invalid.", checkedId.fieldErrors);
    const checked = parseVisibilityInput({ id: checkedId.value, ...input });
    if (!checked.ok)
      return fail("invalid_input", "Project visibility input is invalid.", checked.fieldErrors);

    let auditedCtx = ctx;
    if (checked.value.detailsPublic === false || checked.value.cardMetaPublic === false) {
      const currentResult = await this.request({
        path: `projects?id=eq.${encodeURIComponent(checkedId.value)}&select=id,details_public,card_meta_public,updated_at&limit=1`,
        method: "GET",
      });
      if (!currentResult.ok || !Array.isArray(currentResult.data))
        return fail(
          "upstream_error",
          "Project could not be checked before saving. Contact the administrator.",
        );
      if (currentResult.data.length === 0) return fail("not_found", "Project was not found.");
      const currentRow = oneRow(currentResult.data);
      if (currentRow?.updated_at !== expectedUpdatedAt) {
        return fail("conflict", "Someone changed this item. Reload and review.");
      }
      const turningOff =
        (checked.value.detailsPublic === false && currentRow.details_public !== false) ||
        (checked.value.cardMetaPublic === false && currentRow.card_meta_public !== false);
      if (turningOff) {
        const reason = parseReasonText(ctx.reason);
        if (!reason.ok)
          return fail(
            "invalid_input",
            "A reason is required to hide public details.",
            reason.fieldErrors,
          );
        auditedCtx = { ...ctx, reason: reason.value };
      } else if (typeof ctx.reason === "string" && ctx.reason.trim()) {
        auditedCtx = { ...ctx, reason: ctx.reason.trim() };
      }
    }
    const result = await this.request({
      path: `projects?id=eq.${encodeURIComponent(checkedId.value)}&select=*`,
      method: "PATCH",
      body: supabaseProjectDetailsPublicUpdate(checked.value),
      prefer: "return=representation",
      ctx: auditedCtx,
    });
    if (!result.ok)
      return fail(
        "upstream_error",
        "Project visibility could not be saved. Contact the administrator.",
      );
    if (isVersionConflict(result.data, ctx)) {
      const current = await this.request({
        path: `projects?id=eq.${encodeURIComponent(checkedId.value)}&select=id&limit=1`,
        method: "GET",
      });
      if (current.ok && Array.isArray(current.data) && current.data.length === 0) {
        return fail("not_found", "Project was not found.");
      }
      return fail("conflict", "Someone changed this item. Reload and review.");
    }
    const row = oneRow(result.data);
    const updated = row && parseProject(row);
    if (!row || !updated)
      return fail(
        "upstream_error",
        "The saved project could not be read. Contact the administrator.",
      );
    if (
      (typeof checked.value.detailsPublic === "boolean" &&
        (!Object.hasOwn(row, "details_public") ||
          row.details_public !== checked.value.detailsPublic)) ||
      (typeof checked.value.cardMetaPublic === "boolean" &&
        (!Object.hasOwn(row, "card_meta_public") ||
          row.card_meta_public !== checked.value.cardMetaPublic))
    ) {
      return fail(
        "upstream_error",
        "The saved project could not be verified. Contact the administrator.",
      );
    }
    return ok(this.mode, updated);
  }

  async checkExpenseCreation(ctx: ExpenseCreationCtx) {
    const audit = await this.request({
      path: `admin_audit_log?entity_type=eq.expenses&action=eq.expenses.insert&request_id=eq.${encodeURIComponent(ctx.requestId)}&select=actor,request_id,entity_id,after&limit=2`,
      method: "GET",
    });
    const unknown = fail(
      "upstream_error",
      "The receipt could not be checked. Try the check again.",
    );
    if (!audit.ok || !Array.isArray(audit.data)) return unknown;
    if (!audit.data.length) return ok(this.mode, null);
    const entry = oneRow(audit.data);
    const original = entry?.after;
    if (
      !entry ||
      entry.actor !== sanitizeActor(ctx.actor) ||
      entry.request_id !== ctx.requestId ||
      !isRecord(original) ||
      original.term_id !== ctx.expectedTermId ||
      original.council_id !== "fte-ssc" ||
      typeof original.receipt !== "string" ||
      !/^OR-\d{4}-\d{3}$/.test(original.receipt) ||
      original.receipt !== entry.entity_id ||
      typeof original.created_at !== "string" ||
      !original.created_at ||
      original.status !== "Approved" ||
      !parseExpenseRow(original)
    )
      return expenseCreationConflict();
    const saved = await this.request({
      path: `expenses?term_id=eq.${encodeURIComponent(ctx.expectedTermId)}&receipt=eq.${original.receipt}&select=*&limit=2`,
      method: "GET",
    });
    if (!saved.ok || !Array.isArray(saved.data)) return unknown;
    const row = oneRow(saved.data);
    if (
      !row ||
      row.term_id !== ctx.expectedTermId ||
      row.council_id !== "fte-ssc" ||
      row.created_at !== original.created_at ||
      !isDeepStrictEqual(parseExpenseRow(row), parseExpenseRow(original))
    )
      return expenseCreationConflict();
    return ok(this.mode, { receipt: original.receipt });
  }

  async getExpenseByReceipt(termId: string, receipt: string) {
    const result = await this.request({
      path: `expenses?term_id=eq.${encodeURIComponent(termId)}&receipt=eq.${encodeURIComponent(receipt)}&select=*&limit=2`,
      method: "GET",
    });
    if (result.ok && Array.isArray(result.data) && result.data.length === 0) return null;
    const row = result.ok ? oneRow(result.data) : null;
    const expense = row?.term_id === termId ? parseExpenseRow(row) : null;
    if (!expense || expense.receipt !== receipt) throw new Error("Receipt could not be checked.");
    return expense;
  }

  async listExpenses(includeVoided = true, termId?: string): Promise<readonly AdminExpense[]> {
    termId ??= await this.requiredCurrentTermId();
    return this.listExpensesForTerm(termId, includeVoided);
  }

  private async listExpensesForTerm(
    termId: string,
    includeVoided: boolean,
  ): Promise<readonly AdminExpense[]> {
    const statusFilter = includeVoided ? "" : "&status=neq.Voided";
    const expenses: AdminExpense[] = [];
    const receipts = new Set<string>();
    // Confirm exhaustion even when the API caps responses below our page size.
    // Bound malfunctioning transports/oversized ledgers; never return partial totals.
    for (let page = 0; page < 1000; page++) {
      const result = await this.request({
        path: `expenses?term_id=eq.${encodeURIComponent(termId)}&select=*&order=transacted_on.desc,receipt.desc${statusFilter}&limit=1000&offset=${expenses.length}`,
        method: "GET",
      });
      if (!result.ok || !Array.isArray(result.data)) break;
      if (result.data.length === 0) return expenses;
      for (const row of result.data) {
        const expense = parseExpenseRow(row);
        if (!expense || receipts.has(expense.receipt) || expenses.length >= 100_000)
          throw new Error("Expenses are unavailable. Contact the administrator.");
        receipts.add(expense.receipt);
        expenses.push(expense);
      }
    }
    throw new Error("Expenses are unavailable. Contact the administrator.");
  }

  async getFundsSummary(termId?: string): Promise<AdminFundsSummary> {
    // Resolve once so a concurrent term switch cannot mix two ledgers.
    const term =
      termId === undefined
        ? await this.currentTermRow()
        : await this.request({
            path: `academic_terms?council_id=eq.fte-ssc&id=eq.${encodeURIComponent(termId)}&select=*`,
            method: "GET",
          }).then((result) => (result.ok ? oneRow(result.data) : null));
    if (!term || typeof term.id !== "string")
      throw new Error(
        "Admin data is unavailable because the current academic term could not be read.",
      );
    const [expenses, fundsResult] = await Promise.all([
      this.listExpensesForTerm(term.id, true),
      this.request({
        path: `term_funds?term_id=eq.${encodeURIComponent(term.id)}&select=inflow_cents,committed_cents`,
        method: "GET",
      }),
    ]);
    if (!fundsResult.ok || !Array.isArray(fundsResult.data))
      throw new Error("Funds are unavailable. Contact the administrator.");
    const funds = oneRow(fundsResult.data);
    const inflowCents = funds?.inflow_cents ?? 0;
    const committedCents = funds?.committed_cents ?? 0;
    if (
      typeof inflowCents !== "number" ||
      !Number.isInteger(inflowCents) ||
      inflowCents < 0 ||
      typeof committedCents !== "number" ||
      !Number.isInteger(committedCents) ||
      committedCents < 0
    )
      throw new Error("Funds are unavailable. Contact the administrator.");
    const opening = term.opening_cents;
    const openingCents =
      typeof opening === "number" && Number.isInteger(opening) && opening >= 0 ? opening : 0;
    const spentCents = expenses.reduce(
      (total, expense) => total + (expense.status === "Voided" ? 0 : expense.amountCents),
      0,
    );
    return {
      currency: "PHP",
      openingCents,
      inflowCents,
      spentCents,
      committedCents,
      availableCents: openingCents + inflowCents - spentCents - committedCents,
    };
  }

  async getPublicFunds(termId: string): Promise<PublicFundsEditor> {
    const result = await this.request({
      path: `rpc/admin_get_public_funds?p_term_id=${encodeURIComponent(termId)}`,
      method: "GET",
    });
    const funds = result.ok ? parsePublicFunds(result.data, termId) : null;
    if (!funds) throw new Error("Public funds are unavailable. Reload Finances to retry.");
    return funds;
  }

  async setPublicFunds(input: PublicFundsEdit, ctx: MutationCtx) {
    const fieldErrors = publicFundsInputErrors(input);
    if (input.updatedAt?.includes("#")) fieldErrors.updatedAt = "Reload Finances before saving.";
    if (Object.keys(fieldErrors).length)
      return fail("invalid_input", "Check the public funds fields.", fieldErrors);
    const result = await this.request({
      path: "rpc/admin_set_public_funds",
      method: "POST",
      ctx,
      body: {
        p_term_id: input.termId,
        p_expected_updated_at: input.updatedAt,
        p_opening_cents: input.openingCents,
        p_inflow_cents: input.inflowCents,
        p_committed_cents: input.committedCents,
        p_spent_override_cents: input.spentOverrideCents,
        p_spent_note: input.spentNote?.trim() ?? null,
      },
    });
    if (!result.ok && isRecord(result.data)) {
      if (result.data.code === "PT409") return publicFundsConflict();
      if (result.data.code === "P0002")
        return fail("not_found", "The academic term was not found.");
      if (result.data.code === "22023" && result.data.message === "negative_public_balance")
        return negativePublicBalance();
      if (result.data.code === "22023")
        return fail("invalid_input", "Check the public funds fields.");
    }
    const funds = result.ok ? parsePublicFunds(result.data, input.termId) : null;
    return funds
      ? ok("live", funds)
      : fail(
          "upstream_error",
          "Public funds could not be confirmed. Reload Finances before trying again.",
        );
  }

  private creationFailure(result: RestResult, duplicate: string, unavailable: string) {
    if (result.status === 409 && isRecord(result.data)) {
      if (result.data.code === "PT409" && result.data.message === "creation_term_changed")
        return fail(
          "conflict",
          "The academic term changed. Nothing was saved. Copy your draft, then reload and review the new term.",
        );
      if (result.data.code === "23505") return fail("conflict", duplicate);
    }
    return fail("upstream_error", unavailable);
  }

  async createExpense(input: CreateExpenseInput, ctx: MutationCtx) {
    const checked = parseCreateExpense(
      input,
      await this.optionValuesFor("financeCategories", undefined),
    );
    if (!checked.ok) return fail("invalid_input", "Expense input is invalid.", checked.fieldErrors);
    const termId = await this.currentTermId();
    if (!termId) return fail("upstream_error", "The current academic term could not be read.");
    const conflict = creationTermConflict(ctx, termId);
    if (conflict) return conflict;
    const result = await this.request({
      path: "expenses?select=*",
      method: "POST",
      reviewedTermId: termId,
      body: {
        receipt: checked.value.receipt,
        council_id: "fte-ssc",
        term_id: termId,
        description: checked.value.description,
        category: checked.value.category,
        transacted_on: checked.value.transactedOn,
        posted_on: null,
        amount_cents: checked.value.amountCents,
        status: "Approved",
        file_path: checked.value.filePath ?? null,
      },
      prefer: "return=representation",
      ctx,
    });
    if (!result.ok)
      return this.creationFailure(
        result,
        "That receipt number is already in use.",
        "Expense could not be saved. Contact the administrator.",
      );
    const row = oneRow(result.data);
    const expense = row?.term_id === termId ? parseExpenseRow(row) : null;
    return expense && expense.receipt === checked.value.receipt
      ? ok(this.mode, expense)
      : fail("upstream_error", "The saved expense could not be verified.");
  }

  async updateExpense(receipt: string, patch: ExpensePatch, ctx: MutationCtx) {
    const checkedReceipt = parseId(receipt, 11);
    if (!checkedReceipt.ok || !/^OR-\d{4}-\d{3}$/.test(checkedReceipt.value))
      return fail("invalid_input", "Receipt number is invalid.", {
        receipt: "Use a receipt number like OR-2026-041.",
      });
    const checked = parseExpensePatch(
      patch,
      await this.optionValuesFor("financeCategories", receipt),
      true,
    );
    if (!checked.ok) return fail("invalid_input", "Expense input is invalid.", checked.fieldErrors);
    const termId = await this.currentTermId();
    if (!termId) return fail("upstream_error", "The current academic term could not be read.");
    const currentResult = await this.request({
      path: `expenses?term_id=eq.${encodeURIComponent(termId)}&receipt=eq.${encodeURIComponent(checkedReceipt.value)}&select=*&limit=1`,
      method: "GET",
    });
    if (!currentResult.ok || !Array.isArray(currentResult.data))
      return fail(
        "upstream_error",
        "Expense could not be checked before saving. Contact the administrator.",
      );
    if (currentResult.data.length === 0) return fail("not_found", "Expense was not found.");
    const currentRow = oneRow(currentResult.data);
    const current = currentRow ? parseExpenseRow(currentRow) : null;
    if (!current)
      return fail("upstream_error", "Expense data is unavailable. Contact the administrator.");
    if (current.status === "Published")
      return fail("conflict", "Published expenses can't be edited; void and re-enter instead.");
    if (current.status === "Voided") return fail("conflict", "Voided expenses can't be edited.");
    const rename = checked.value.receipt !== undefined && checked.value.receipt !== current.receipt;
    if (rename && current.postedOn)
      return fail("conflict", "Only draft receipt numbers can be changed.");
    // Lane DAL2 item E1: edits carry the rendered version so a stale edit
    // conflicts instead of overwriting.
    const body = {
      ...(rename ? { receipt: checked.value.receipt } : {}),
      ...(checked.value.description !== undefined
        ? { description: checked.value.description }
        : {}),
      ...(checked.value.category !== undefined ? { category: checked.value.category } : {}),
      ...(checked.value.transactedOn !== undefined
        ? { transacted_on: checked.value.transactedOn }
        : {}),
      ...(checked.value.amountCents !== undefined
        ? { amount_cents: checked.value.amountCents }
        : {}),
    };
    const result = await this.request({
      path: `expenses?term_id=eq.${encodeURIComponent(termId)}&receipt=eq.${encodeURIComponent(checkedReceipt.value)}&status=eq.Approved&select=*`,
      method: "PATCH",
      body,
      prefer: "return=representation",
      ctx,
    });
    if (!result.ok) {
      if (rename && isRecord(result.data) && result.data.code === "23505")
        return fail("conflict", "That receipt number is already in use.", {
          receipt: "That receipt number is already in use.",
        });
      return fail("upstream_error", "Expense could not be saved. Contact the administrator.");
    }
    const row = oneRow(result.data);
    if (!row) {
      if (isVersionConflict(result.data, ctx)) {
        return fail("conflict", "Someone changed this item. Reload and review.");
      }
      return Array.isArray(result.data) && result.data.length === 0
        ? fail("conflict", "The expense changed before it could be saved. Reload and try again.")
        : fail("upstream_error", "The saved expense could not be read. Contact the administrator.");
    }
    const expense = parseExpenseRow(row);
    return expense
      ? ok(this.mode, expense)
      : fail("upstream_error", "The saved expense could not be verified.");
  }

  async publishExpense(receipt: string, ctx: MutationCtx) {
    const checkedReceipt = parseId(receipt, 11);
    if (!checkedReceipt.ok || !/^OR-\d{4}-\d{3}$/.test(checkedReceipt.value))
      return fail("invalid_input", "Receipt number is invalid.", {
        receipt: "Use a receipt number like OR-2026-041.",
      });
    const termId = await this.currentTermId();
    if (!termId) return fail("upstream_error", "The current academic term could not be read.");
    const termConflict = () =>
      fail("conflict", "The academic term changed. Reload and review before publishing.");
    if (ctx.expectedTermId !== undefined && ctx.expectedTermId !== termId) return termConflict();
    // Lane DAL2 item E1: publishing carries the rendered version so a stale
    // publish conflicts instead of overwriting.
    const result = await this.request({
      path: `expenses?term_id=eq.${encodeURIComponent(termId)}&receipt=eq.${encodeURIComponent(checkedReceipt.value)}&status=eq.Approved&select=*`,
      method: "PATCH",
      reviewedTermId: termId,
      body: { status: "Published", posted_on: manilaTodayISO() },
      prefer: "return=representation",
      ctx,
    });
    if (!result.ok) {
      if (
        result.status === 409 &&
        isRecord(result.data) &&
        result.data.code === "PT409" &&
        result.data.message === "creation_term_changed"
      )
        return termConflict();
      return fail("upstream_error", "Expense could not be published. Contact the administrator.");
    }
    const row = oneRow(result.data);
    if (!row) {
      if (isVersionConflict(result.data, ctx)) {
        return fail("conflict", "Someone changed this item. Reload and review.");
      }
      return Array.isArray(result.data) && result.data.length === 0
        ? fail("conflict", "Only Approved expenses can be published.")
        : fail(
            "upstream_error",
            "The published expense could not be read. Contact the administrator.",
          );
    }
    const expense = parseExpenseRow(row);
    return expense?.receipt === checkedReceipt.value &&
      expense.status === "Published" &&
      (ctx.expectedTermId === undefined || row.term_id === termId)
      ? ok(this.mode, expense)
      : fail("upstream_error", "The published expense could not be verified.");
  }

  async voidExpense(receipt: string, reason: string, ctx: MutationCtx) {
    const checked = parseVoidExpenseInput({ receipt, reason });
    if (!checked.ok)
      return fail("invalid_input", "Expense void input is invalid.", checked.fieldErrors);
    const termId = await this.currentTermId();
    if (!termId) return fail("upstream_error", "The current academic term could not be read.");
    const current = await this.request({
      path: `expenses?term_id=eq.${encodeURIComponent(termId)}&receipt=eq.${encodeURIComponent(checked.value.receipt)}&select=*&limit=1`,
      method: "GET",
    });
    if (!current.ok || !Array.isArray(current.data))
      return fail(
        "upstream_error",
        "Expense could not be checked before voiding. Contact the administrator.",
      );
    if (current.data.length === 0) return fail("not_found", "Expense was not found.");
    const row = oneRow(current.data);
    const expense = row ? parseExpenseRow(row) : null;
    if (!expense)
      return fail("upstream_error", "Expense data is unavailable. Contact the administrator.");
    if (expense.status === "Voided")
      return fail("conflict", "This expense has already been voided.");
    // Lane DAL2 item E1: voiding carries the rendered version so a stale
    // void conflicts instead of overwriting.
    const auditedCtx = { ...ctx, reason: checked.value.reason };
    const result = await this.request({
      path: `expenses?term_id=eq.${encodeURIComponent(termId)}&receipt=eq.${encodeURIComponent(checked.value.receipt)}&status=in.(Approved,Published)&select=*`,
      method: "PATCH",
      body: {
        status: "Voided",
        void_reason: checked.value.reason,
        voided_at: new Date().toISOString(),
      },
      prefer: "return=representation",
      ctx: auditedCtx,
    });
    if (!result.ok)
      return fail("upstream_error", "Expense could not be voided. Contact the administrator.");
    const updatedRow = oneRow(result.data);
    if (!updatedRow) {
      if (isVersionConflict(result.data, auditedCtx)) {
        return fail("conflict", "Someone changed this item. Reload and review.");
      }
      return Array.isArray(result.data) && result.data.length === 0
        ? fail("conflict", "The expense changed before it could be voided. Reload and try again.")
        : fail(
            "upstream_error",
            "The voided expense could not be read. Contact the administrator.",
          );
    }
    const updated = parseExpenseRow(updatedRow);
    return updated
      ? ok(this.mode, updated)
      : fail("upstream_error", "The voided expense could not be verified.");
  }

  async listRecords(termId?: string): Promise<readonly AdminRecord[]> {
    termId ??= await this.requiredCurrentTermId();
    const result = await this.request({
      path: `official_records?term_id=eq.${encodeURIComponent(termId)}&select=*&order=doc_date.desc,id.asc`,
      method: "GET",
    });
    if (!result.ok || !Array.isArray(result.data))
      throw new Error("Official records are unavailable. Contact the administrator.");
    const records = result.data.map(parseRecordRow);
    if (records.some((record) => record === null))
      throw new Error("Official records are unavailable. Contact the administrator.");
    return records.filter((record): record is AdminRecord => record !== null);
  }

  private async recordAttempt(input: CreateRecordInput, ctx: RecordCreationCtx) {
    const id = encodeURIComponent(ctx.creationId);
    const readAudit = async () => {
      const result = await this.request({
        path: `admin_audit_log?entity_type=eq.official_records&action=eq.official_records.insert&entity_id=eq.${id}&select=actor,request_id,entity_id,after&limit=2`,
        method: "GET",
      });
      return result.ok && Array.isArray(result.data) ? result.data : null;
    };
    const unknown = fail(
      "upstream_error",
      "The save could not be checked. Check again before retrying.",
    );
    let audit = await readAudit();
    if (!audit) return unknown;
    const saved = await this.request({
      path: `official_records?term_id=eq.${encodeURIComponent(ctx.expectedTermId)}&id=eq.${id}&select=*&limit=2`,
      method: "GET",
    });
    if (!saved.ok || !Array.isArray(saved.data)) return unknown;
    if (!audit.length && !saved.data.length) {
      // A hard delete removes the original audit row as well as the draft.
      const deleted = await this.request({
        path: `admin_tombstones?entity_kind=eq.record&entity_id=eq.${id}&select=entity_id&limit=1`,
        method: "GET",
      });
      if (!deleted.ok || !Array.isArray(deleted.data)) return unknown;
      return deleted.data.length ? recordCreationConflict() : null;
    }
    // Another request may have committed between the two reads.
    if (!audit.length) {
      audit = await readAudit();
      if (!audit) return unknown;
    }
    const entry = oneRow(audit);
    const original = entry?.after;
    const row = oneRow(saved.data);
    const expected = recordInsert(ctx.creationId, ctx.expectedTermId, input);
    if (
      !entry ||
      entry.entity_id !== ctx.creationId ||
      entry.actor !== sanitizeActor(ctx.actor) ||
      entry.request_id !== ctx.requestId ||
      !isRecord(original) ||
      !matchesRecordInsert(original, expected) ||
      typeof original.created_at !== "string" ||
      !original.created_at ||
      !row ||
      row.created_at !== original.created_at ||
      !matchesRecordInsert(row, expected)
    )
      return recordCreationConflict();
    const record = parseRecordRow(row);
    return record ? ok(this.mode, record) : unknown;
  }

  async checkRecordCreation(input: CreateRecordInput, ctx: RecordCreationCtx) {
    const match = await this.recordAttempt(input, ctx);
    if (match) return match;
    const termId = await this.currentTermId();
    if (!termId) return fail("upstream_error", "The current academic term could not be read.");
    if (termId !== ctx.expectedTermId)
      return fail("conflict", "The academic term changed. Check Records in the original term.");
    return ok(this.mode, null);
  }

  async createRecord(input: CreateRecordInput, ctx: MutationCtx | RecordCreationCtx) {
    const checked = parseCreateRecord(
      input,
      await this.optionValuesFor("documentTypes", undefined),
    );
    if (!checked.ok) return fail("invalid_input", "Record input is invalid.", checked.fieldErrors);
    const termId = await this.currentTermId();
    if (!termId) return fail("upstream_error", "The current academic term could not be read.");
    const conflict = creationTermConflict(ctx, termId);
    if (conflict) return conflict;
    const attempt = "creationId" in ctx ? ctx : null;
    if (attempt) {
      const prior = await this.recordAttempt(checked.value, attempt);
      if (prior) return prior;
    }
    const id =
      attempt?.creationId ?? `REC-${manilaTodayISO().slice(0, 4)}-${randomUUID().slice(0, 8)}`;
    const body = recordInsert(id, termId, checked.value);
    const result = await this.request({
      path: "official_records?select=*",
      method: "POST",
      reviewedTermId: termId,
      body,
      prefer: "return=representation",
      ctx,
    });
    if (!result.ok) {
      // A competing insert can commit after both reads. Never upsert or
      // allocate another ID on a unique violation.
      if (attempt && result.status === 409 && isRecord(result.data) && result.data.code === "23505")
        return (await this.recordAttempt(checked.value, attempt)) ?? recordCreationConflict();
      return this.creationFailure(
        result,
        "The record could not be created because its ID is already in use.",
        "Record could not be saved. Contact the administrator.",
      );
    }
    const row = oneRow(result.data);
    const record = row && matchesRecordInsert(row, body) ? parseRecordRow(row) : null;
    return record
      ? ok(this.mode, record)
      : fail("upstream_error", "The saved record could not be verified.");
  }

  async updateRecord(id: string, patch: RecordPatch, ctx: MutationCtx) {
    const checkedId = parseId(id, 128);
    if (!checkedId.ok) return fail("invalid_input", "Record ID is invalid.", checkedId.fieldErrors);
    const checked = parseRecordPatch(patch, await this.optionValuesFor("documentTypes", id));
    if (!checked.ok) return fail("invalid_input", "Record input is invalid.", checked.fieldErrors);
    const termId = await this.currentTermId();
    if (!termId) return fail("upstream_error", "The current academic term could not be read.");
    const currentResult = await this.request({
      path: `official_records?id=eq.${encodeURIComponent(checkedId.value)}&term_id=eq.${encodeURIComponent(termId)}&select=*&limit=1`,
      method: "GET",
    });
    if (!currentResult.ok || !Array.isArray(currentResult.data))
      return fail(
        "upstream_error",
        "Record could not be checked before saving. Contact the administrator.",
      );
    if (currentResult.data.length === 0) return fail("not_found", "Record was not found.");
    const currentRow = oneRow(currentResult.data);
    const current = currentRow ? parseRecordRow(currentRow) : null;
    if (!current)
      return fail("upstream_error", "Record data is unavailable. Contact the administrator.");
    // Lane DAL2 item R1: ordinary edits never touch locked records. A
    // Published or Archived record changes only through the authorized
    // correction flow (corrections on, a valid reason, and the rendered
    // version); correctEntity owns that flow.
    if (
      (current.status === "Published" || current.status === "Archived") &&
      Object.keys(checked.value).length > 0
    ) {
      const settings = await this.getAdminSettings();
      const reason = parseReasonText(ctx.reason);
      if (!settings.allowCorrections || !reason.ok || !versionProvided(ctx)) {
        return fail(
          "invalid_input",
          "Published and archived records change only through a correction with a reason. Use Correct instead of Edit.",
          {
            ...(reason.ok ? {} : reason.fieldErrors),
            ...(!settings.allowCorrections
              ? { corrections: "Turn on corrections in Settings to correct this record." }
              : {}),
            ...(versionProvided(ctx) ? {} : { version: "Reload and review before saving." }),
          },
        );
      }
    }
    // Lane DAL2 item R3: edits carry the rendered version so a stale edit
    // conflicts instead of overwriting.
    const body = {
      ...(checked.value.title !== undefined ? { title: checked.value.title } : {}),
      ...(checked.value.type !== undefined ? { type: checked.value.type } : {}),
      ...(checked.value.docDate !== undefined ? { doc_date: checked.value.docDate } : {}),
    };
    // Fix round 1 item 2.1: the PATCH predicates on the observed status as
    // well as the version, so a concurrent Draft->Published between the
    // pre-read and the PATCH matches zero rows instead of landing an
    // ordinary (reason-less) edit on a now-locked record. Zero rows with a
    // provided version is a conflict (re-read, then retry through Correct),
    // mirroring setRecordStatus below.
    const result = await this.request({
      path: `official_records?id=eq.${encodeURIComponent(checkedId.value)}&term_id=eq.${encodeURIComponent(termId)}&status=eq.${encodeURIComponent(current.status)}&select=*`,
      method: "PATCH",
      body,
      prefer: "return=representation",
      ctx,
    });
    if (!result.ok)
      return fail("upstream_error", "Record could not be saved. Contact the administrator.");
    const row = oneRow(result.data);
    if (!row) {
      if (isVersionConflict(result.data, ctx)) {
        return fail("conflict", "Someone changed this item. Reload and review.");
      }
      return Array.isArray(result.data) && result.data.length === 0
        ? fail("conflict", "The record changed before it could be saved. Reload and try again.")
        : fail("not_found", "Record was not found.");
    }
    const record = parseRecordRow(row);
    return record
      ? ok(this.mode, record)
      : fail("upstream_error", "The saved record could not be verified.");
  }

  async setRecordStatus(id: string, status: AdminRecordStatus, ctx: MutationCtx) {
    const checkedId = parseId(id, 128);
    if (!checkedId.ok) return fail("invalid_input", "Record ID is invalid.", checkedId.fieldErrors);
    const checkedStatus = parseRecordStatus(status);
    if (!checkedStatus.ok)
      return fail("invalid_input", "Record status is invalid.", checkedStatus.fieldErrors);
    const termId = await this.currentTermId();
    if (!termId) return fail("upstream_error", "The current academic term could not be read.");
    const currentResult = await this.request({
      path: `official_records?id=eq.${encodeURIComponent(checkedId.value)}&term_id=eq.${encodeURIComponent(termId)}&select=*&limit=1`,
      method: "GET",
    });
    if (!currentResult.ok || !Array.isArray(currentResult.data))
      return fail(
        "upstream_error",
        "Record could not be checked before updating its status. Contact the administrator.",
      );
    if (currentResult.data.length === 0) return fail("not_found", "Record was not found.");
    const currentRow = oneRow(currentResult.data);
    const current = currentRow ? parseRecordRow(currentRow) : null;
    if (!current)
      return fail("upstream_error", "Record data is unavailable. Contact the administrator.");
    const transitionError = recordTransition(current.status, checkedStatus.value);
    if (transitionError) return fail("conflict", transitionError);
    if (
      checkedStatus.value === "Archived" ||
      (current.status === "Published" && checkedStatus.value === "Draft")
    ) {
      const reason = parseReasonText(ctx.reason);
      if (!reason.ok)
        return fail(
          "invalid_input",
          "A reason is required to archive or unpublish.",
          reason.fieldErrors,
        );
    }
    // Lane DAL2 items R2/R3: status changes carry the rendered version so a
    // stale unpublish or publish conflicts instead of overwriting.
    const auditedCtx =
      typeof ctx.reason === "string" && ctx.reason.trim()
        ? { ...ctx, reason: ctx.reason.trim() }
        : ctx;
    const result = await this.request({
      path: `official_records?id=eq.${encodeURIComponent(checkedId.value)}&term_id=eq.${encodeURIComponent(termId)}&status=eq.${encodeURIComponent(current.status)}&select=*`,
      method: "PATCH",
      body: { status: checkedStatus.value },
      prefer: "return=representation",
      ctx: auditedCtx,
      reviewedTermId: checkedStatus.value === "Published" ? termId : undefined,
    });
    if (!result.ok) {
      if (
        result.status === 409 &&
        isRecord(result.data) &&
        result.data.code === "PT409" &&
        result.data.message === "creation_term_changed"
      )
        return fail(
          "conflict",
          "The academic term changed. Nothing was saved. Reload and review the new term.",
        );
      return fail("upstream_error", "Record status could not be saved. Contact the administrator.");
    }
    const row = oneRow(result.data);
    if (!row) {
      if (isVersionConflict(result.data, auditedCtx)) {
        return fail("conflict", "Someone changed this item. Reload and review.");
      }
      return Array.isArray(result.data) && result.data.length === 0
        ? fail(
            "conflict",
            "The record changed before its status could be saved. Reload and try again.",
          )
        : fail(
            "upstream_error",
            "The updated record could not be read. Contact the administrator.",
          );
    }
    const record = parseRecordRow(row);
    return record
      ? ok(this.mode, record)
      : fail("upstream_error", "The updated record could not be verified.");
  }

  private async listTermMeetingAttendance(termId: string) {
    const attendance = new Map<string, Map<string, AdminAttendanceStatus>>();
    const unavailable = "Meeting attendance is unavailable. Contact the administrator.";
    const quote = (value: string) => `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
    let cursor: { meetingId: string; officerId: string } | null = null;
    for (let pageIndex = 0; pageIndex < 50; pageIndex += 1) {
      const seek = cursor
        ? `&or=(meeting_id.gt.${encodeURIComponent(quote(cursor.meetingId))},and(meeting_id.eq.${encodeURIComponent(quote(cursor.meetingId))},officer_id.gt.${encodeURIComponent(quote(cursor.officerId))}))`
        : "";
      const page = await this.request({
        path: `meeting_attendance?term_id=eq.${encodeURIComponent(termId)}&select=meeting_id,officer_id,status&order=meeting_id.asc,officer_id.asc&limit=1000${seek}`,
        method: "GET",
      });
      if (!page.ok || !Array.isArray(page.data)) throw new Error(unavailable);
      if (page.data.length === 0) return attendance;
      let last: { meetingId: string; officerId: string } | null = null;
      for (const row of page.data) {
        const entry = parseAttendanceRow(row);
        if (!entry) throw new Error(unavailable);
        const statuses =
          attendance.get(entry.officerId) ?? new Map<string, AdminAttendanceStatus>();
        // Repeating a primary-key pair across pages proves the cursor failed to advance.
        if (statuses.has(entry.meetingId)) throw new Error(unavailable);
        statuses.set(entry.meetingId, entry.status);
        attendance.set(entry.officerId, statuses);
        last = { meetingId: entry.meetingId, officerId: entry.officerId };
      }
      if (!last) return attendance;
      cursor = last;
    }
    // Exhausting the page bound before an empty page cannot prove completeness.
    throw new Error(unavailable);
  }

  async listMeetings(): Promise<readonly AdminMeeting[]> {
    const termId = await this.requiredCurrentTermId();
    const [meetingResult, officerResult, attendance] = await Promise.all([
      this.request({
        path: `meetings?term_id=eq.${encodeURIComponent(termId)}&select=*&order=meeting_date.desc,id.asc`,
        method: "GET",
      }),
      this.request({
        path: `officers?term_id=eq.${encodeURIComponent(termId)}&select=id,name,position,committee,email,office_hours,active,updated_at,sort_order&order=sort_order.asc,name.asc,id.asc`,
        method: "GET",
      }),
      this.listTermMeetingAttendance(termId),
    ]);
    if (!meetingResult.ok || !Array.isArray(meetingResult.data))
      throw new Error("Meetings are unavailable. Contact the administrator.");
    if (!officerResult.ok || !Array.isArray(officerResult.data))
      throw new Error("Meeting attendance is unavailable. Contact the administrator.");
    const officers = officerResult.data.map(parseOfficerRow);
    const meetings = meetingResult.data.map(parseMeetingRow);
    if (
      officers.some((officer) => officer === null) ||
      meetings.some((meeting) => meeting === null)
    ) {
      throw new Error("Meeting attendance is unavailable. Contact the administrator.");
    }
    const validOfficers = officers.filter((officer): officer is AdminOfficer => officer !== null);
    const validMeetings = meetings.filter(
      (meeting): meeting is NonNullable<typeof meeting> => meeting !== null,
    );
    return validMeetings.map((meeting) => ({
      ...meeting,
      status: meetingStatus(meeting.date),
      attendance: validOfficers.map((officer) => ({
        officerId: officer.id,
        name: officer.name,
        status: attendance.get(officer.id)?.get(meeting.id) ?? "Not recorded",
      })),
    }));
  }

  private async refreshedMeetingResult(
    id: string,
    written?: { updatedAt?: string },
  ): Promise<AdminResult<AdminMeeting>> {
    if (written && !written.updatedAt)
      return failAfterMutation(
        "upstream_error",
        "Meeting was saved, but its write version could not be confirmed. Reload before trying again.",
      );
    try {
      const meeting = (await this.listMeetings()).find((entry) => entry.id === id);
      if (meeting && written && meeting.updatedAt !== written.updatedAt)
        return failAfterMutation(
          "conflict",
          "Meeting was saved, but someone changed it again. Reload and review before saving.",
        );
      if (meeting) return ok(this.mode, meeting);
    } catch {
      return failAfterMutation(
        "upstream_error",
        "Meeting was saved, but its full attendance roster could not be confirmed. Reload before trying again.",
      );
    }
    return failAfterMutation(
      "upstream_error",
      "Meeting was saved, but its full attendance roster could not be confirmed. Reload before trying again.",
    );
  }

  private async findCreationReplay(
    table: "meetings" | "officers",
    prefix: string,
    termId: string,
    ctx: MutationCtx,
  ): Promise<AdminResult<UnknownRecord> | null> {
    const audit = await this.request({
      path: `admin_audit_log?entity_type=eq.${table}&action=eq.${table}.insert&request_id=like.${encodeURIComponent(prefix)}*&select=request_id,entity_id,actor,after&limit=2`,
      method: "GET",
    });
    const unknown = fail(
      "upstream_error",
      table === "meetings"
        ? "We couldn’t verify this request. Check Meetings before adding again."
        : "We couldn’t verify this request. Check Officers before adding again.",
    );
    if (!audit.ok || !Array.isArray(audit.data)) return unknown;
    if (!audit.data.length) return null;
    const conflict = fail(
      "conflict",
      table === "meetings"
        ? "This request already created a meeting. Check Meetings before adding another."
        : "This request already created an officer. Check Officers before adding another.",
    );
    const entry = oneRow(audit.data);
    const original = entry?.after;
    if (
      !entry ||
      entry.request_id !== ctx.requestId ||
      entry.actor !== sanitizeActor(ctx.actor) ||
      typeof entry.entity_id !== "string" ||
      !parseId(entry.entity_id, 128).ok ||
      (original != null &&
        (!isRecord(original) ||
          ("term_id" in original && original.term_id !== termId) ||
          ("id" in original && original.id !== entry.entity_id)))
    )
      return conflict;
    const saved = await this.request({
      path: `${table}?term_id=eq.${encodeURIComponent(termId)}&id=eq.${encodeURIComponent(entry.entity_id)}&select=*&limit=2`,
      method: "GET",
    });
    if (!saved.ok || !Array.isArray(saved.data)) return unknown;
    const row = oneRow(saved.data);
    if (
      !row ||
      row.id !== entry.entity_id ||
      row.term_id !== termId ||
      (isRecord(original) &&
        typeof original.created_at === "string" &&
        typeof row.created_at === "string" &&
        row.created_at !== original.created_at)
    )
      return conflict;
    return ok(this.mode, row);
  }

  async createMeeting(input: CreateMeetingInput, ctx: MutationCtx) {
    const checked = parseCreateMeeting(
      input,
      await this.optionValuesFor("meetingTypes", undefined),
    );
    if (!checked.ok) return fail("invalid_input", "Meeting input is invalid.", checked.fieldErrors);
    const termId = await this.currentTermId();
    if (!termId) return fail("upstream_error", "The current academic term could not be read.");
    if (creationTermConflict(ctx, termId)) return creationTermConflict(ctx, termId)!;
    const id = ctx.creationKey
      ? `MEET-${ctx.creationKey}`
      : `MEET-${manilaTodayISO().slice(0, 4)}-${randomUUID().slice(0, 8)}`;
    const prefix = /^meeting:[0-9a-f-]{36}:/.exec(ctx.requestId)?.[0];
    if (prefix) {
      const saved = await this.findCreationReplay("meetings", prefix, termId, ctx);
      if (saved) {
        if (!saved.ok) return saved;
        const replay = parseMeetingRow(saved.data);
        return replay
          ? this.refreshedMeetingResult(replay.id)
          : fail("upstream_error", "The saved meeting could not be verified.");
      }
    }
    const result = await this.request({
      path: "meetings?select=*",
      method: "POST",
      body: {
        id,
        council_id: "fte-ssc",
        term_id: termId,
        meeting_date: checked.value.date,
        title: checked.value.title,
        label: checked.value.title,
        time_label: checked.value.timeLabel,
        location: checked.value.location,
        meeting_type: checked.value.meetingType,
        agenda: [],
      },
      prefer: "return=representation",
      ctx,
      reviewedTermId: ctx.expectedTermId,
    });
    if (!result.ok)
      return this.creationFailure(
        result,
        "The meeting could not be created because its ID is already in use.",
        "Meeting could not be saved. Contact the administrator.",
      );
    const row = oneRow(result.data);
    const meeting = row ? parseMeetingRow(row) : null;
    if (!meeting)
      return failAfterMutation(
        "upstream_error",
        "The meeting save succeeded, but its details could not be confirmed. Refresh before retrying.",
      );
    return this.refreshedMeetingResult(meeting.id);
  }

  async updateMeeting(id: string, patch: MeetingPatch, ctx: MutationCtx) {
    // M3 fix round 2: direct meeting edits carry the version they loaded.
    const checkedId = parseId(id, 128);
    if (!checkedId.ok)
      return fail("invalid_input", "Meeting ID is invalid.", checkedId.fieldErrors);
    const checked = parseMeetingPatch(patch, await this.optionValuesFor("meetingTypes", id));
    if (!checked.ok) return fail("invalid_input", "Meeting input is invalid.", checked.fieldErrors);
    const termId = await this.currentTermId();
    if (!termId) return fail("upstream_error", "The current academic term could not be read.");
    const body = meetingDetailsBody(checked.value);
    const result = await this.request({
      path: `meetings?id=eq.${encodeURIComponent(checkedId.value)}&term_id=eq.${encodeURIComponent(termId)}&select=*`,
      method: "PATCH",
      body,
      prefer: "return=representation",
      ctx,
    });
    if (!result.ok)
      return fail("upstream_error", "Meeting could not be saved. Contact the administrator.");
    const row = oneRow(result.data);
    if (!row) {
      if (isVersionConflict(result.data, ctx)) {
        return fail("conflict", "Someone changed this item. Reload and review.");
      }
      if (Array.isArray(result.data) && result.data.length === 0)
        return fail("not_found", "Meeting was not found.");
      return failAfterMutation(
        "upstream_error",
        "The meeting save succeeded, but its details could not be confirmed. Refresh before retrying.",
      );
    }
    const meeting = parseMeetingRow(row);
    if (!meeting)
      return failAfterMutation(
        "upstream_error",
        "The meeting save succeeded, but its details could not be confirmed. Refresh before retrying.",
      );
    return this.refreshedMeetingResult(meeting.id);
  }

  async setAttendance(
    meetingId: string,
    officerId: string,
    status: AdminAttendanceStatus,
    ctx: MutationCtx,
  ) {
    const checkedMeetingId = parseId(meetingId, 128);
    if (!checkedMeetingId.ok)
      return fail("invalid_input", "Meeting ID is invalid.", checkedMeetingId.fieldErrors);
    const checkedOfficerId = parseId(officerId, 128);
    if (!checkedOfficerId.ok)
      return fail("invalid_input", "Officer ID is invalid.", checkedOfficerId.fieldErrors);
    const checkedStatus = parseAttendanceStatus(status);
    if (!checkedStatus.ok)
      return fail("invalid_input", "Attendance status is invalid.", checkedStatus.fieldErrors);
    const termId = await this.currentTermId();
    if (!termId) return fail("upstream_error", "The current academic term could not be read.");
    const [meetingResult, officerResult] = await Promise.all([
      this.request({
        path: `meetings?id=eq.${encodeURIComponent(checkedMeetingId.value)}&term_id=eq.${encodeURIComponent(termId)}&select=*&limit=1`,
        method: "GET",
      }),
      this.request({
        path: `officers?id=eq.${encodeURIComponent(checkedOfficerId.value)}&term_id=eq.${encodeURIComponent(termId)}&select=id,name,position,committee,email,office_hours,active,updated_at,sort_order&limit=1`,
        method: "GET",
      }),
    ]);
    if (!meetingResult.ok || !Array.isArray(meetingResult.data))
      return fail("upstream_error", "Meeting data is unavailable. Contact the administrator.");
    const meetingRow = oneRow(meetingResult.data);
    if (!meetingRow) return fail("not_found", "Meeting was not found.");
    const meeting = parseMeetingRow(meetingRow);
    if (!meeting)
      return fail("upstream_error", "Meeting data is unavailable. Contact the administrator.");
    if (!officerResult.ok || !Array.isArray(officerResult.data))
      return fail("upstream_error", "Officer data is unavailable. Contact the administrator.");
    const officerRow = oneRow(officerResult.data);
    if (!officerRow) return fail("not_found", "Officer was not found.");
    const officer = parseOfficerRow(officerRow);
    if (!officer)
      return fail("upstream_error", "Officer data is unavailable. Contact the administrator.");
    if (!officer.active)
      return fail("conflict", "Inactive officers cannot be added to meeting attendance.");
    if (meetingStatus(meeting.date) === "Held") {
      const supplied = normalizeExpectedUpdatedAt(ctx.expectedUpdatedAt);
      if (supplied === undefined) {
        return fail("invalid_input", "This item changed. Reload and review before saving.", {
          version: "Reload and review before saving.",
        });
      }
      if (typeof meeting.updatedAt !== "string" || meeting.updatedAt !== supplied) {
        return fail("conflict", "Someone changed this item. Reload and review.");
      }
      const existing = await this.request({
        path: `meeting_attendance?meeting_id=eq.${encodeURIComponent(checkedMeetingId.value)}&officer_id=eq.${encodeURIComponent(checkedOfficerId.value)}&term_id=eq.${encodeURIComponent(termId)}&select=meeting_id,officer_id,status&limit=1`,
        method: "GET",
      });
      if (!existing.ok || !Array.isArray(existing.data)) {
        return fail(
          "upstream_error",
          "Meeting attendance is unavailable. Contact the administrator.",
        );
      }
      if (existing.data.length === 0) {
        // This existing RPC compares the version under the meeting lock.
        // The ordinary upsert RPC cannot protect a concurrent first entry.
        const saved = await this.request({
          path: "rpc/admin_correct_meeting",
          method: "POST",
          body: {
            p_meeting_id: checkedMeetingId.value,
            p_term_id: termId,
            p_patch: null,
            p_attendance: [{ officer_id: checkedOfficerId.value, status: checkedStatus.value }],
            p_expected_updated_at: supplied,
            p_actor: ctx.actor,
            p_request_id: ctx.requestId,
            p_reason: ctx.reason?.trim() || null,
          },
          ctx,
        });
        if (!saved.ok) {
          if (saved.status === 409)
            return fail("conflict", "Someone changed this item. Reload and review.");
          const message =
            isRecord(saved.data) && typeof saved.data.message === "string"
              ? saved.data.message
              : "";
          if (message.includes("Officer was not found"))
            return fail("not_found", "Officer was not found.");
          return fail(
            "upstream_error",
            "Attendance could not be saved. Contact the administrator.",
          );
        }
        if (Array.isArray(saved.data) && saved.data.length === 0)
          return fail("conflict", "Someone changed this item. Reload and review.");
        const row = oneRow(saved.data);
        const written = row ? parseMeetingRow(row) : null;
        if (!written)
          return failAfterMutation(
            "upstream_error",
            "Attendance was saved, but its details could not be confirmed. Refresh before retrying.",
          );
        return this.refreshedMeetingResult(checkedMeetingId.value, written);
      }
      const settings = await this.getAdminSettings();
      const reason = parseReasonText(ctx.reason);
      if (!settings.allowCorrections || !reason.ok) {
        return fail(
          "invalid_input",
          "Past meetings change only through a correction with a reason. Use Correct instead of editing directly.",
          {
            ...(reason.ok ? {} : reason.fieldErrors),
            ...(!settings.allowCorrections
              ? { corrections: "Turn on corrections in Settings to correct this meeting." }
              : {}),
          },
        );
      }
      // The ordinary four-argument attendance RPC locks the meeting but has
      // no expected-version input. A pre-read check alone can race another
      // writer. Reuse the existing atomic correction RPC, which compares the
      // loaded version under the parent-row lock and records the reason.
      const corrected = await this.correctEntity(
        "meeting",
        checkedMeetingId.value,
        { attendance: [{ officerId: checkedOfficerId.value, status: checkedStatus.value }] },
        ctx,
      );
      if (!corrected.ok) return corrected;
      if (!("attendance" in corrected.data)) {
        return fail("upstream_error", "Meeting data is unavailable. Contact the administrator.");
      }
      return ok(this.mode, corrected.data);
    }
    const result = await this.request({
      path: "rpc/admin_set_meeting_attendance",
      method: "POST",
      body: {
        p_meeting_id: checkedMeetingId.value,
        p_officer_id: checkedOfficerId.value,
        p_term_id: termId,
        p_status: checkedStatus.value,
      },
      ctx,
    });
    if (!result.ok) {
      if (result.status === 409)
        return fail(
          "conflict",
          "Attendance could not be saved for that meeting. Reload and review.",
        );
      const message =
        isRecord(result.data) && typeof result.data.message === "string" ? result.data.message : "";
      return message.includes("Inactive officers")
        ? fail("conflict", "Inactive officers cannot be added to meeting attendance.")
        : fail("upstream_error", "Attendance could not be saved. Contact the administrator.");
    }
    const row = oneRow(result.data);
    if (!row)
      return Array.isArray(result.data) && result.data.length === 0
        ? fail("not_found", "Meeting or officer was not found.")
        : failAfterMutation(
            "upstream_error",
            "Attendance was saved, but its details could not be confirmed. Refresh before retrying.",
          );
    const updatedAttendance = parseAttendanceRow(row);
    if (!updatedAttendance || updatedAttendance.status !== checkedStatus.value) {
      return failAfterMutation(
        "upstream_error",
        "Attendance was saved, but its details could not be confirmed. Refresh before retrying.",
      );
    }
    return this.refreshedMeetingResult(checkedMeetingId.value);
  }

  async listOfficers(): Promise<readonly AdminOfficer[]> {
    const termId = await this.requiredCurrentTermId();
    const [officerResult, attendance] = await Promise.all([
      this.request({
        path: `officers?term_id=eq.${encodeURIComponent(termId)}&select=id,name,position,committee,email,office_hours,active,portrait_path,updated_at,sort_order&order=sort_order.asc,name.asc,id.asc`,
        method: "GET",
      }),
      this.listTermMeetingAttendance(termId).catch((cause: unknown) => {
        throw new Error("Officer attendance is unavailable. Contact the administrator.", { cause });
      }),
    ]);
    if (!officerResult.ok || !Array.isArray(officerResult.data))
      throw new Error("Officers are unavailable. Contact the administrator.");
    const officers = officerResult.data.map(parseOfficerRow);
    if (officers.some((officer) => officer === null)) {
      throw new Error("Officer attendance is unavailable. Contact the administrator.");
    }
    return officers
      .filter((officer): officer is AdminOfficer => officer !== null)
      .map((officer) => {
        const statuses = Array.from(attendance.get(officer.id)?.values() ?? []);
        const present = statuses.filter((value) => value === "Present").length;
        const late = statuses.filter((value) => value === "Late").length;
        const excused = statuses.filter((value) => value === "Excused").length;
        const unexcused = statuses.filter((value) => value === "Unexcused").length;
        const total = statuses.length;
        const attended = present + late;
        return {
          ...officer,
          present,
          late,
          excused,
          unexcused,
          attended,
          total,
          percentage: total ? Math.round((attended / total) * 100) : 0,
        };
      });
  }

  async listAttendanceOptions(): Promise<readonly AdminAttendanceOption[]> {
    return (await this.listOfficers())
      .filter((officer) => officer.active)
      .map(({ id, name, position, committee }) => ({ id, name, position, committee }));
  }

  async reorderOfficers(
    expectedIds: readonly string[],
    orderedIds: readonly string[],
    ctx: MutationCtx,
  ) {
    const termId = await this.currentTermId();
    if (!termId) return fail("upstream_error", "The current academic term could not be read.");
    const result = await this.request({
      path: "rpc/admin_reorder_officers",
      method: "POST",
      body: { p_term_id: termId, p_expected_ids: expectedIds, p_ordered_ids: orderedIds },
      ctx,
    });
    if (!result.ok) {
      const code = isRecord(result.data) ? result.data.code : null;
      if (result.status === 404 || code === "PGRST202")
        return fail(
          "upstream_error",
          "Officer ranking needs the latest database update. Contact the administrator.",
        );
      if (code === "PT409")
        return fail(
          "conflict",
          "Another officer changed the order. Reload to see the latest order.",
        );
      if (code === "PT400")
        return fail("invalid_input", "The order must include each officer exactly once.");
      if (result.status === 0 || result.status >= 500)
        return failAfterMutation(
          "upstream_error",
          "Officer order could not be confirmed. Reload before retrying.",
        );
      return fail("upstream_error", "Officer order could not be saved. Contact the administrator.");
    }
    const officers = Array.isArray(result.data) ? result.data.map(parseOfficerRow) : [];
    if (
      officers.length !== orderedIds.length ||
      !officers.every(
        (officer, index) => officer?.id === orderedIds[index] && officer.sortOrder === index + 1,
      )
    ) {
      return failAfterMutation(
        "upstream_error",
        "Officer order could not be confirmed. Reload before retrying.",
      );
    }
    return ok(
      this.mode,
      officers.filter((officer): officer is AdminOfficer => officer !== null),
    );
  }

  async setOfficerPortrait(
    id: string,
    path: string | null,
    expectedPath: string | null,
    ctx: MutationCtx,
  ) {
    const checkedId = parseId(id, 128);
    if (!checkedId.ok || (path !== null && !isOfficerPortraitPath(path, id)))
      return fail("invalid_input", "Photo path is invalid.");
    const termId = await this.currentTermId();
    if (!termId) return fail("upstream_error", "The current academic term could not be read.");
    // A successful write must retire the same portrait that the caller read.
    const priorPortrait =
      expectedPath === null ? "is.null" : `eq.${encodeURIComponent(expectedPath)}`;
    const result = await this.request({
      path: `officers?id=eq.${encodeURIComponent(id)}&term_id=eq.${encodeURIComponent(termId)}&portrait_path=${priorPortrait}&select=*`,
      method: "PATCH",
      body: { portrait_path: path },
      prefer: "return=representation",
      ctx,
    });
    if (!result.ok)
      return result.status === 0 || result.status >= 500
        ? failAfterMutation(
            "upstream_error",
            "Photo save could not be confirmed. Refresh before retrying.",
          )
        : fail("upstream_error", "Photo could not be saved. Try again.");
    const row = oneRow(result.data);
    if (!row) {
      if (Array.isArray(result.data) && result.data.length === 0)
        return fail("conflict", "Officer photo changed. Refresh before retrying.");
      return failAfterMutation(
        "upstream_error",
        "Photo save could not be confirmed. Refresh before retrying.",
      );
    }
    const officer = parseOfficerRow(row);
    return officer
      ? ok(this.mode, officer)
      : failAfterMutation(
          "upstream_error",
          "Photo was saved, but could not be verified. Refresh before retrying.",
        );
  }

  async createOfficer(input: CreateOfficerInput, ctx: MutationCtx & { officerCreateKey?: string }) {
    const checked = parseCreateOfficer(input);
    if (!checked.ok) return fail("invalid_input", "Officer input is invalid.", checked.fieldErrors);
    const termId = await this.currentTermId();
    if (!termId) return fail("upstream_error", "The current academic term could not be read.");
    if (creationTermConflict(ctx, termId)) return creationTermConflict(ctx, termId)!;
    const ranking = await this.request({
      path: `officers?term_id=eq.${encodeURIComponent(termId)}&select=sort_order&order=sort_order.desc&limit=1`,
      method: "GET",
    });
    if (!ranking.ok || !Array.isArray(ranking.data))
      return fail("upstream_error", "Officer order could not be read.");
    const highest = oneRow(ranking.data)?.sort_order;
    if (ranking.data.length > 0 && (typeof highest !== "number" || !Number.isInteger(highest)))
      return fail("upstream_error", "Officer order could not be read.");
    // The primary key covers (term_id, id). Replaying a lost response must
    // address the same row, even if the rank or calendar year has changed.
    const id = ctx.officerCreateKey
      ? `OFF-${ctx.officerCreateKey}`
      : `OFF-${manilaTodayISO().slice(0, 4)}-${randomUUID().slice(0, 8)}`;
    const prefix = /^officer:[0-9a-f-]{36}:/.exec(ctx.requestId)?.[0];
    if (prefix) {
      const saved = await this.findCreationReplay("officers", prefix, termId, ctx);
      if (saved) {
        if (!saved.ok) return saved;
        const replay = parseOfficerRow(saved.data);
        return replay
          ? ok(this.mode, replay)
          : fail("upstream_error", "The saved officer could not be verified.");
      }
    }
    const result = await this.request({
      path: "officers?select=*",
      method: "POST",
      body: {
        id,
        council_id: "fte-ssc",
        term_id: termId,
        name: checked.value.name,
        position: checked.value.position,
        committee: checked.value.committee,
        email: checked.value.email ?? "",
        office_hours: checked.value.officeHours,
        active: true,
        sort_order: (typeof highest === "number" ? highest : 0) + 1,
      },
      prefer: "return=representation",
      ctx,
      reviewedTermId: ctx.expectedTermId,
    });
    if (!result.ok) {
      if (result.status === 0 || result.status >= 500)
        return fail(
          "upstream_error",
          "The new officer could not be confirmed. Check the directory before adding again.",
        );
      return this.creationFailure(
        result,
        "This officer may already exist. Check the directory before adding again.",
        "Officer could not be saved. Contact the administrator.",
      );
    }
    const row = oneRow(result.data);
    const officer = row ? parseOfficerRow(row) : null;
    return officer && (!ctx.officerCreateKey || officer.id === id)
      ? ok(this.mode, officer)
      : failAfterMutation("upstream_error", "The saved officer could not be verified.");
  }

  async updateOfficer(id: string, patch: OfficerPatch, ctx: MutationCtx) {
    const checkedId = parseId(id, 128);
    if (!checkedId.ok)
      return fail("invalid_input", "Officer ID is invalid.", checkedId.fieldErrors);
    const checked = parseOfficerPatch(patch);
    if (!checked.ok) return fail("invalid_input", "Officer input is invalid.", checked.fieldErrors);
    // Internal single-field commands still support unversioned updates.
    if (
      (Object.keys(checked.value).length > 1 || ctx.expectedUpdatedAt !== undefined) &&
      (!isProjectVisibilityVersion(ctx.expectedUpdatedAt) || ctx.expectedUpdatedAt.includes("#"))
    )
      return missingVersion();
    const termId = await this.currentTermId();
    if (!termId) return fail("upstream_error", "The current academic term could not be read.");
    const body = {
      ...(checked.value.name !== undefined ? { name: checked.value.name } : {}),
      ...(checked.value.position !== undefined ? { position: checked.value.position } : {}),
      ...(checked.value.committee !== undefined ? { committee: checked.value.committee } : {}),
      ...(checked.value.email !== undefined ? { email: checked.value.email } : {}),
      ...(checked.value.officeHours !== undefined
        ? { office_hours: checked.value.officeHours }
        : {}),
    };
    const result = await this.request({
      path: `officers?id=eq.${encodeURIComponent(checkedId.value)}&term_id=eq.${encodeURIComponent(termId)}&select=*`,
      method: "PATCH",
      body,
      prefer: "return=representation",
      ctx,
    });
    if (!result.ok)
      return result.status === 0 || result.status >= 500
        ? failAfterMutation(
            "upstream_error",
            "The save could not be confirmed. Check the officer directory.",
          )
        : fail("upstream_error", "Officer could not be saved. Contact the administrator.");
    if (isVersionConflict(result.data, ctx))
      return fail(
        "conflict",
        "This officer changed. Copy your draft and review the latest details.",
      );
    const row = oneRow(result.data);
    if (
      versionProvided(ctx) &&
      (!row || row.id !== checkedId.value || !isEntityVersionStamp(row.updated_at))
    )
      return failAfterMutation(
        "upstream_error",
        "The save could not be confirmed. Check the officer directory.",
      );
    if (!row) return fail("not_found", "Officer was not found.");
    const officer = parseOfficerRow(row);
    if (!officer)
      return failAfterMutation("upstream_error", "The saved officer could not be verified.");
    if (checked.value.email !== undefined) {
      const linked = await this.request({
        path: `admin_accounts?officer_id=eq.${encodeURIComponent(checkedId.value)}&select=email&limit=1`,
        method: "GET",
      });
      const linkedRow =
        linked.ok && Array.isArray(linked.data) && isRecord(linked.data[0]) ? linked.data[0] : null;
      const linkedEmail = linkedRow && typeof linkedRow.email === "string" ? linkedRow.email : null;
      if (
        linkedEmail &&
        officer.email &&
        linkedEmail.trim().toLowerCase() !== officer.email.trim().toLowerCase()
      ) {
        return ok(this.mode, { ...officer, accountEmailWarning: true });
      }
    }
    return ok(this.mode, officer);
  }

  async setOfficerActive(id: string, active: boolean, ctx: MutationCtx) {
    const checkedId = parseId(id, 128);
    if (!checkedId.ok)
      return fail("invalid_input", "Officer ID is invalid.", checkedId.fieldErrors);
    const checkedActive = parseActive(active);
    if (!checkedActive.ok)
      return fail("invalid_input", "Officer status is invalid.", checkedActive.fieldErrors);
    let auditedCtx = ctx;
    if (checkedActive.value === false) {
      const reason = parseReasonText(ctx.reason);
      if (!reason.ok)
        return fail("invalid_input", "A reason is required to deactivate.", reason.fieldErrors);
      auditedCtx = { ...ctx, reason: reason.value };
    }
    const termId = await this.currentTermId();
    if (!termId) return fail("upstream_error", "The current academic term could not be read.");
    const result = await this.request({
      path: `officers?id=eq.${encodeURIComponent(checkedId.value)}&term_id=eq.${encodeURIComponent(termId)}&select=*`,
      method: "PATCH",
      body: { active: checkedActive.value },
      prefer: "return=representation",
      ctx: auditedCtx,
    });
    if (!result.ok)
      return fail(
        "upstream_error",
        "Officer status could not be saved. Contact the administrator.",
      );
    const row = oneRow(result.data);
    if (!row) return fail("not_found", "Officer was not found.");
    const officer = parseOfficerRow(row);
    return officer
      ? ok(this.mode, officer)
      : fail("upstream_error", "The updated officer could not be verified.");
  }

  async addMessageNote(id: string, note: string, ctx: MutationCtx) {
    const checkedId = parseId(id);
    if (!checkedId.ok)
      return fail("invalid_input", "Message ID is invalid.", checkedId.fieldErrors);
    const checkedNote = parseMessageNote(note);
    if (!checkedNote.ok)
      return fail("invalid_input", "Message note is invalid.", checkedNote.fieldErrors);
    const result = await this.request(
      {
        path: "rpc/admin_add_message_note",
        method: "POST",
        body: { p_message_id: checkedId.value, p_note: checkedNote.value },
        ctx,
      },
      AbortSignal.timeout(10000),
    );
    if (!result.ok) {
      if (
        isRecord(result.data) &&
        result.data.code === "PT409" &&
        result.data.message === "message_note_limit_reached"
      )
        return fail("conflict", MESSAGE_NOTE_LIMIT_MESSAGE);
      if (result.status === 400 || result.status === 422) {
        const pgCode =
          isRecord(result.data) && typeof result.data.code === "string" ? result.data.code : "";
        if (pgCode === "54000")
          return fail("conflict", "This message already has the maximum number of notes.");
        if (pgCode === "22023")
          return fail(
            "upstream_error",
            "Message note could not be saved. Contact the administrator.",
          );
        return fail("invalid_input", "Message note could not be saved.");
      }
      if (result.status === 403)
        return fail("forbidden", "You do not have permission to add a message note.");
      if (result.status === 404) return fail("not_found", "Message was not found.");
      if (result.status === 409)
        return fail("conflict", "This message changed. Reload and review before adding a note.");
      return failAfterMutation(
        "upstream_error",
        "Could not confirm whether the note was saved. Reload to check before trying again.",
      );
    }
    const row = oneRow(result.data);
    if (!row) {
      return Array.isArray(result.data) && result.data.length === 0
        ? fail("not_found", "Message was not found.")
        : failAfterMutation(
            "upstream_error",
            "The saved message could not be read. Contact the administrator.",
          );
    }
    const message = parseAdminMessage(row);
    if (
      !message ||
      message.id !== checkedId.value ||
      message.internalNotes.at(-1) !== checkedNote.value
    )
      return failAfterMutation("upstream_error", "The saved message could not be verified.");
    return ok(this.mode, message);
  }

  private async optionValuesFor(key: OptionListKey, id?: string): Promise<string[]> {
    const settings = await this.getSiteSettings();
    if (!id) return optionValues(settings, key);
    const [table, field, idField] =
      key === "financeCategories"
        ? ["expenses", "category", "receipt"]
        : key === "documentTypes"
          ? ["official_records", "type", "id"]
          : ["meetings", "meeting_type", "id"];
    const termId = await this.currentTermId();
    if (!termId) return optionValues(settings, key);
    const result = await this.request({
      path: `${table}?council_id=eq.fte-ssc&term_id=eq.${encodeURIComponent(termId)}&${idField}=eq.${encodeURIComponent(id)}&select=${field}&limit=1`,
      method: "GET",
    });
    const row = oneRow(result.data);
    return optionValues(
      settings,
      key,
      result.ok && typeof row?.[field] === "string" ? (row[field] as string) : undefined,
    );
  }

  async getOptionListUsage(): Promise<OptionListUsage> {
    const usage: OptionListUsage = {
      financeCategories: Object.create(null),
      documentTypes: Object.create(null),
      meetingTypes: Object.create(null),
      payableCategories: Object.create(null),
    };
    const sources = {
      financeCategories: ["expenses", "category", "term_id,receipt"],
      documentTypes: ["official_records", "type", "id"],
      meetingTypes: ["meetings", "meeting_type", "id"],
      payableCategories: ["council_payables", "category", "id"],
    } as const;
    for (const key of OPTION_LIST_KEYS) {
      const [table, field, order] = sources[key];
      const scope =
        key === "payableCategories"
          ? "config->>category=not.is.null&select=category:config->>category"
          : `council_id=eq.fte-ssc&select=${field}`;
      for (let offset = 0; ; offset += 1000) {
        const result = await this.request({
          path: `${table}?${scope}&order=${order}&limit=1000&offset=${offset}`,
          method: "GET",
        });
        if (!result.ok || !Array.isArray(result.data))
          throw new Error("List usage is unavailable.");
        for (const row of result.data) {
          if (!isRecord(row) || typeof row[field] !== "string")
            throw new Error("List usage is unavailable.");
          const value = row[field] as string;
          usage[key][value] = (usage[key][value] ?? 0) + 1;
        }
        if (result.data.length < 1000) break;
      }
    }
    return {
      financeCategories: { ...usage.financeCategories },
      documentTypes: { ...usage.documentTypes },
      meetingTypes: { ...usage.meetingTypes },
      payableCategories: { ...usage.payableCategories },
    };
  }

  async getSiteSettings(): Promise<SiteSettings> {
    const result = await this.request({
      path: `site_settings?council_id=eq.${encodeURIComponent(DEFAULT_SITE_SETTINGS.councilId)}&select=*&limit=1`,
      method: "GET",
    });
    const row = oneRow(result.data);
    if (!result.ok || !row) return structuredClone(DEFAULT_SITE_SETTINGS);
    const settings = parseSiteSettings(row);
    if (!Object.hasOwn(row, "attendance_privacy_notice"))
      settings.attendancePrivacyNoticeAvailable = false;
    if (!Object.hasOwn(row, "student_detail_placeholders"))
      settings.studentDetailPlaceholdersAvailable = false;
    return settings;
  }

  async saveSiteSettings(input: SiteSettings, ctx: MutationCtx) {
    const checked = validateSiteSettings(input);
    if (!checked.ok || !checked.value) {
      return fail("invalid_input", "Site settings are invalid.", {
        settings: checked.errors.join(" "),
      });
    }

    const expectedVersion = input.version?.trim() ?? "";
    if (!expectedVersion)
      return fail("conflict", "This item changed. Reload and review before saving.");
    const current = await this.getSiteSettings();
    checked.value.attendancePrivacyNotice ??= current.attendancePrivacyNotice;
    const priorSchema = current.attendancePrivacyNoticeAvailable === false;
    if (
      priorSchema &&
      !isDeepStrictEqual(checked.value.attendancePrivacyNotice, current.attendancePrivacyNotice)
    )
      return fail(
        "invalid_input",
        "Attendance privacy is unavailable until the settings update is applied.",
        {
          attendancePrivacyNotice: "Apply the settings update before editing the notice.",
        },
      );
    checked.value.studentDetailPlaceholders ??= current.studentDetailPlaceholders;
    const priorPlaceholdersSchema = current.studentDetailPlaceholdersAvailable === false;
    if (
      priorPlaceholdersSchema &&
      !isDeepStrictEqual(checked.value.studentDetailPlaceholders, current.studentDetailPlaceholders)
    )
      return fail(
        "invalid_input",
        "Student detail placeholders are unavailable until the settings update is applied.",
        {
          studentDetailPlaceholders:
            "Apply the settings update before editing student detail placeholders.",
        },
      );
    if (priorPlaceholdersSchema) checked.value.studentDetailPlaceholdersAvailable = false;
    checked.value.optionListsAvailable = current.optionListsAvailable;
    checked.value.optionLists ??= structuredClone(
      current.optionLists ?? DEFAULT_SITE_SETTINGS.optionLists!,
    );
    const listsChanged = !isDeepStrictEqual(checked.value.optionLists, current.optionLists);
    if (listsChanged && current.optionListsAvailable === false)
      return fail("invalid_input", "Lists are unavailable until the settings update is applied.", {
        optionLists: "Lists are unavailable until the settings update is applied.",
      });
    const { payableCategories, ...legacyLists } = checked.value.optionLists;
    if (
      priorSchema &&
      !isDeepStrictEqual(payableCategories, allOptions(current, "payableCategories"))
    )
      return fail(
        "invalid_input",
        "Payable categories are unavailable until the settings update is applied.",
        {
          optionLists: "Apply the settings update before editing payable categories.",
        },
      );
    if (listsChanged) {
      let usage: OptionListUsage;
      try {
        usage = await this.getOptionListUsage();
      } catch {
        return fail("upstream_error", "List usage could not be checked. Reload before saving.");
      }
      const optionError = optionListChangeError(current, checked.value, usage);
      if (optionError) return fail("invalid_input", optionError, { optionLists: optionError });
    }
    const body: Record<string, unknown> = siteSettingsToRow(checked.value);
    if (priorSchema) {
      delete body.attendance_privacy_notice;
      if (listsChanged) body.option_lists = legacyLists;
      else delete body.option_lists;
    }
    if (priorPlaceholdersSchema) delete body.student_detail_placeholders;
    const result = await this.request({
      path: `site_settings?council_id=eq.${encodeURIComponent(checked.value.councilId)}&updated_at=eq.${encodeURIComponent(expectedVersion)}&select=*`,
      method: "PATCH",
      body,
      prefer: "return=representation",
      ctx,
    });
    if (!result.ok)
      return fail("upstream_error", "Site settings could not be saved. Contact the administrator.");
    const row = oneRow(result.data);
    if (Array.isArray(result.data) && result.data.length === 0)
      return fail("conflict", "This item changed. Reload and review before saving.");
    if (!row)
      return fail(
        "upstream_error",
        "The saved site settings could not be read. Contact the administrator.",
      );
    if (!matchesSiteSettingsRow(row, body)) {
      return fail(
        "upstream_error",
        "The saved site settings could not be verified. Contact the administrator.",
      );
    }
    const saved = parseSiteSettings(row);
    if (!Object.hasOwn(row, "attendance_privacy_notice"))
      saved.attendancePrivacyNoticeAvailable = false;
    if (!Object.hasOwn(row, "student_detail_placeholders"))
      saved.studentDetailPlaceholdersAvailable = false;
    if (!saved.version || saved.version === expectedVersion) {
      return fail(
        "upstream_error",
        "The saved site settings could not be verified. Contact the administrator.",
      );
    }
    return ok(this.mode, saved);
  }

  async listAudit(limit: number, includeTombstones = false): Promise<readonly AuditEntry[]> {
    const requested = Number.isNaN(limit) ? 1 : Math.floor(limit);
    const count = Math.min(200, Math.max(1, requested));
    const result = await this.request({
      path: `admin_audit_log?select=*&order=occurred_at.desc&limit=${count}`,
      method: "GET",
    });
    if (!result.ok || !Array.isArray(result.data)) {
      logger.warn("admin_audit_read_failed", { status: result.status });
      throw new Error("Audit history is unavailable. Contact the administrator.");
    }
    const entries = result.data.flatMap((entry) => {
      if (
        !isRecord(entry) ||
        typeof entry.id !== "string" ||
        typeof entry.occurred_at !== "string" ||
        typeof entry.actor !== "string" ||
        typeof entry.action !== "string" ||
        typeof entry.entity_type !== "string" ||
        (entry.entity_id !== null && typeof entry.entity_id !== "string") ||
        (entry.request_id !== null && typeof entry.request_id !== "string") ||
        (entry.reason !== undefined && entry.reason !== null && typeof entry.reason !== "string")
      )
        return [];
      return [
        {
          id: entry.id,
          occurredAt: entry.occurred_at,
          actor: entry.actor,
          action: entry.action,
          entityType: entry.entity_type,
          entityId: entry.entity_id,
          before: entry.before,
          after: entry.after,
          requestId: typeof entry.request_id === "string" ? entry.request_id : "",
          reason: typeof entry.reason === "string" && entry.reason.trim() ? entry.reason : null,
        },
      ];
    });
    if (entries.length !== result.data.length) {
      logger.warn("admin_audit_read_failed", { status: result.status });
      throw new Error("Audit history is unavailable. Contact the administrator.");
    }
    if (!includeTombstones) return entries;
    const tombstones = await this.request({
      path: `admin_tombstones?select=id,entity_kind,entity_id,label,actor,reason,deleted_at&order=deleted_at.desc,id.desc&limit=${count}`,
      method: "GET",
    });
    if (!tombstones.ok || !Array.isArray(tombstones.data)) {
      logger.warn("admin_tombstones_read_failed", { status: tombstones.status });
      return entries;
    }
    const forgotten = tombstones.data.flatMap((entry): AuditEntry[] => {
      if (
        !isRecord(entry) ||
        typeof entry.id !== "string" ||
        typeof entry.label !== "string" ||
        typeof entry.actor !== "string" ||
        typeof entry.reason !== "string" ||
        typeof entry.deleted_at !== "string" ||
        typeof entry.entity_id !== "string" ||
        typeof entry.entity_kind !== "string"
      )
        return [];
      return [
        {
          id: entry.id,
          occurredAt: entry.deleted_at,
          tombstoneLabel: entry.label,
          actor: entry.actor,
          action: `${entry.entity_kind}.hard_delete`,
          entityType: entry.entity_kind,
          entityId: entry.entity_id,
          before: null,
          after: null,
          requestId: "",
          reason: entry.reason,
        },
      ];
    });
    return [...entries, ...forgotten]
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id))
      .slice(0, count);
  }

  async appendAudit(
    action: string,
    entityType: string,
    entityId: string | null,
    before: unknown,
    after: unknown,
    ctx: MutationCtx,
  ): Promise<void> {
    const cleanAction = action.trim().slice(0, 120);
    const cleanType = entityType.trim().slice(0, 120);
    if (!cleanAction || !cleanType) return;
    const reason = typeof ctx.reason === "string" && ctx.reason.trim() ? ctx.reason.trim() : null;
    // M6: audit failure must abort the caller. The mutation and its audit
    // belong in one transaction (see migration 00008 RPCs); until the caller
    // migrates to those RPCs, a failed audit insert throws instead of
    // silently disappearing.
    const result = await this.request({
      path: "admin_audit_log",
      method: "POST",
      body: {
        actor: sanitizeActor(ctx.actor),
        action: cleanAction,
        entity_type: cleanType,
        entity_id: entityId,
        before: before ?? null,
        after: after ?? null,
        request_id: sanitizeActor(ctx.requestId),
        ...(reason ? { reason } : {}),
      },
      ctx,
    });
    if (!result.ok) {
      throw new Error(`audit insert failed with status ${result.status}`);
    }
  }

  async submitFeedback(input: FeedbackInput) {
    const checked = parseFeedbackInput(input);
    if (!checked.ok) return fail("invalid_input", "Feedback is invalid.", checked.fieldErrors);
    const id = `FB-${randomUUID().slice(0, 8).toUpperCase()}`;
    const result = await this.request({
      path: "messages?select=id,sender,topic,message,status,created_at",
      method: "POST",
      body: {
        id,
        council_id: "fte-ssc",
        sender: checked.value.name ?? "Anonymous",
        topic: checked.value.topic,
        message: checked.value.message,
        status: "New",
        sender_email: checked.value.email ?? null,
      },
      prefer: "return=representation",
      ctx: { actor: "public website", requestId: randomUUID() },
    });
    if (!result.ok)
      return fail("upstream_error", "Feedback could not be saved. Contact the administrator.");
    const row = oneRow(result.data);
    if (!row)
      return fail("upstream_error", "Feedback could not be verified. Contact the administrator.");
    const saved = parseMessage(row);
    return saved
      ? ok(this.mode, saved)
      : fail("upstream_error", "Feedback could not be verified. Contact the administrator.");
  }

  private async fetchTermRows(query: string): Promise<readonly UnknownRecord[]> {
    const result = await this.request({ path: query, method: "GET" });
    if (!result.ok || !Array.isArray(result.data))
      throw new Error("Academic terms are unavailable. Reload and retry.");
    return result.data.filter((row): row is UnknownRecord => isRecord(row));
  }

  async listTerms(): Promise<readonly AdminTerm[]> {
    const rows = await this.fetchTermRows(
      "academic_terms?council_id=eq.fte-ssc&select=*&order=starts_on.asc",
    );
    const terms = rows.flatMap((row) => {
      const term = parseTermRow(row);
      return term ? [term] : [];
    });
    if (rows.length > 0 && terms.length === 0) {
      throw new Error("Academic terms are unavailable. Contact the administrator.");
    }
    return terms;
  }

  async getCurrentTerm(): Promise<AdminTerm> {
    const row = await this.currentTermRow();
    const current = row ? parseTermRow(row) : null;
    if (!current) throw new Error("The current academic term could not be read.");
    return current;
  }

  private async manageTerm(
    operation: "create" | "update" | "publish" | "current" | "archive" | "restore",
    id: string,
    input: CreateTermInput | TermPatch,
    ctx: MutationCtx,
  ): Promise<AdminResult<AdminTerm>> {
    const terms = await this.listTerms();
    let payload: Record<string, unknown> = {};
    if (operation === "create") {
      const checked = parseTermCreation(input as CreateTermInput, terms);
      if (!checked.ok) return fail("invalid_input", "Term input is invalid.", checked.fieldErrors);
      id = termId(checked.value.academicYear, checked.value.semester);
      payload = {
        academic_year: checked.value.academicYear,
        name: checked.value.semester,
        label: checked.value.label,
        starts_on: checked.value.startsOn,
        ends_on: checked.value.endsOn,
        opening_cents: checked.value.openingCents,
      };
    } else {
      const checkedId = parseId(id, 128);
      if (!checkedId.ok) return fail("invalid_input", "Term ID is invalid.", checkedId.fieldErrors);
      id = checkedId.value;
      const current = terms.find((t) => t.id === id);
      if (!current) return fail("not_found", "Term was not found.");
      const conflict = termVersionFailure(current, ctx);
      if (conflict) return conflict;
      if (operation === "update") {
        const checked = parseTermEdit(input, current, terms);
        if (!checked.ok)
          return fail("invalid_input", "Term input is invalid.", checked.fieldErrors);
        payload = {
          academic_year: checked.value.academicYear,
          name: checked.value.semester,
          label: checked.value.label,
          starts_on: checked.value.startsOn,
          ends_on: checked.value.endsOn,
          opening_cents: checked.value.openingCents,
        };
      }
      if (operation === "archive") {
        const reason = termReasonFailure(ctx.reason);
        if (reason) return reason;
        if (pickCurrentTerm(terms, manilaTodayISO())?.id === current.id)
          return fail(
            "invalid_input",
            "Set another published term as current before archiving this term.",
          );
      }
    }
    const result = await this.request({
      path: "rpc/admin_manage_term",
      method: "POST",
      body: {
        p_operation: operation,
        p_id: id,
        p_expected_updated_at: operation === "create" ? null : ctx.expectedUpdatedAt,
        p_payload: payload,
      },
      ctx,
    });
    if (!result.ok)
      return result.status === 409
        ? fail("conflict", "This term already exists or changed. Reload and review.")
        : fail("upstream_error", "Term could not be saved. Contact the administrator.");
    if (!isRecord(result.data))
      return fail("upstream_error", "The saved term could not be verified.");
    if (result.data.ok !== true) {
      const code = result.data.code;
      return fail(
        code === "conflict" || code === "forbidden" || code === "not_found"
          ? code
          : "invalid_input",
        typeof result.data.message === "string" ? result.data.message : "Term could not be saved.",
      );
    }
    const term = parseTermRow(result.data.data);
    return term
      ? ok(this.mode, term)
      : fail("upstream_error", "The saved term could not be verified.");
  }
  async createTerm(input: CreateTermInput, ctx: MutationCtx) {
    return this.manageTerm("create", "", input, ctx);
  }
  async updateTerm(id: string, patch: TermPatch, ctx: MutationCtx) {
    return this.manageTerm("update", id, patch, ctx);
  }
  async setCurrentTerm(id: string, ctx: MutationCtx) {
    return this.manageTerm("current", id, {}, ctx);
  }
  async publishTerm(id: string, ctx: MutationCtx) {
    return this.manageTerm("publish", id, {}, ctx);
  }
  async archiveTerm(id: string, reason: string, ctx: MutationCtx) {
    return this.manageTerm("archive", id, {}, { ...ctx, reason });
  }
  async restoreTerm(id: string, ctx: MutationCtx) {
    return this.manageTerm("restore", id, {}, ctx);
  }

  async getAdminSettings(options?: {
    requireCorrectionsFlag?: boolean;
  }): Promise<AdminSettingsValue> {
    const result = await this.request(
      {
        path: "admin_settings?council_id=eq.fte-ssc&select=*&limit=1",
        method: "GET",
      },
      options?.requireCorrectionsFlag ? AbortSignal.timeout(5000) : undefined,
    );
    const row = oneRow(result.data);
    if (
      options?.requireCorrectionsFlag &&
      (!result.ok || typeof row?.allow_corrections !== "boolean")
    ) {
      throw new Error("Correction settings are unavailable.");
    }
    if (!result.ok || !row) return { allowCorrections: false };
    return { allowCorrections: row.allow_corrections === true };
  }

  async saveAdminSettings(input: AdminSettingsPatch, ctx: MutationCtx) {
    const checked = parseAdminSettingsPatch(input);
    if (!checked.ok)
      return fail("invalid_input", "Admin settings are invalid.", checked.fieldErrors);
    const result = await this.request({
      path: "admin_settings?on_conflict=council_id&select=*",
      method: "POST",
      body: {
        council_id: "fte-ssc",
        allow_corrections: checked.value.allowCorrections,
        updated_at: new Date().toISOString(),
      },
      prefer: "resolution=merge-duplicates,return=representation",
      ctx,
    });
    if (!result.ok)
      return fail(
        "upstream_error",
        "Admin settings could not be saved. Contact the administrator.",
      );
    const row = oneRow(result.data);
    if (!row)
      return fail(
        "upstream_error",
        "The saved admin settings could not be read. Contact the administrator.",
      );
    return ok(this.mode, { allowCorrections: row.allow_corrections === true });
  }

  private correctionKindSection(
    kind: CorrectionKind,
  ): "expenses" | "records" | "meetings" | "messages" | "projects" {
    switch (kind) {
      case "expense":
        return "expenses";
      case "record":
        return "records";
      case "meeting":
        return "meetings";
      case "message":
        return "messages";
      case "project":
        return "projects";
    }
  }

  async correctEntity(
    kind: CorrectionKind,
    id: string,
    patch: Record<string, unknown>,
    ctx: MutationCtx,
  ) {
    // M3: the version is REQUIRED. A missing version fails invalid_input so
    // a writer can never silently bypass the conflict check.
    return this.correctEntityInner(kind, id, patch, ctx);
  }

  private async correctEntityInner(
    kind: CorrectionKind,
    id: string,
    patch: Record<string, unknown>,
    ctx: MutationCtx,
  ) {
    const settings = await this.getAdminSettings();
    if (!settings.allowCorrections)
      return fail("forbidden", "Corrections are turned off in Settings.");
    const reason = parseReasonText(ctx.reason);
    if (!reason.ok)
      return fail("invalid_input", "A reason is required to correct.", reason.fieldErrors);
    const auditedCtx = { ...ctx, reason: reason.value };
    const termId = await this.currentTermId();
    if (!termId) return fail("upstream_error", "The current academic term could not be read.");
    switch (kind) {
      case "expense": {
        const checkedReceipt = parseId(id, 11);
        if (!checkedReceipt.ok || !/^OR-\d{4}-\d{3}$/.test(checkedReceipt.value)) {
          return fail("invalid_input", "Receipt number is invalid.", {
            receipt: "Use a receipt number like OR-2026-041.",
          });
        }
        const checked = parseExpensePatch(
          patch,
          await this.optionValuesFor("financeCategories", id),
        );
        if (!checked.ok)
          return fail("invalid_input", "Expense input is invalid.", checked.fieldErrors);
        if (!hasFields(checked.value)) {
          return fail("invalid_input", "Correction input is invalid.", {
            input: "Provide corrected expense fields.",
          });
        }
        const result = await this.request({
          path: `expenses?term_id=eq.${encodeURIComponent(termId)}&receipt=eq.${encodeURIComponent(checkedReceipt.value)}&select=*`,
          method: "PATCH",
          body: {
            ...(checked.value.description !== undefined
              ? { description: checked.value.description }
              : {}),
            ...(checked.value.category !== undefined ? { category: checked.value.category } : {}),
            ...(checked.value.transactedOn !== undefined
              ? { transacted_on: checked.value.transactedOn }
              : {}),
            ...(checked.value.amountCents !== undefined
              ? { amount_cents: checked.value.amountCents }
              : {}),
          },
          prefer: "return=representation",
          ctx: auditedCtx,
        });
        if (!result.ok) {
          if (
            isRecord(result.data) &&
            result.data.code === "PT409" &&
            result.data.hint === "expense_voided"
          )
            return fail(
              "conflict",
              "Voided expenses can't be corrected. Log a corrected expense instead.",
            );
          return fail(
            "upstream_error",
            "Expense could not be corrected. Contact the administrator.",
          );
        }
        if (isVersionConflict(result.data, auditedCtx)) {
          return fail("conflict", "Someone changed this item. Reload and review.");
        }
        const row = oneRow(result.data);
        const expense = row ? parseExpenseRow(row) : null;
        return expense ? ok(this.mode, expense) : fail("not_found", "Expense was not found.");
      }
      case "record": {
        const checkedId = parseId(id, 128);
        if (!checkedId.ok)
          return fail("invalid_input", "Record ID is invalid.", checkedId.fieldErrors);
        const candidate = Object.create(null) as Record<string, unknown>;
        for (const field of ["title", "type", "docDate"] as const) {
          if (Object.hasOwn(patch, field)) candidate[field] = patch[field];
        }
        const checked = parseRecordPatch(
          candidate,
          await this.optionValuesFor("documentTypes", id),
        );
        if (!checked.ok)
          return fail("invalid_input", "Record input is invalid.", checked.fieldErrors);
        return this.updateRecord(checkedId.value, checked.value, auditedCtx);
      }
      case "meeting": {
        const checkedId = parseId(id, 128);
        if (!checkedId.ok)
          return fail("invalid_input", "Meeting ID is invalid.", checkedId.fieldErrors);
        const candidate = Object.create(null) as Record<string, unknown>;
        for (const field of [
          "title",
          "date",
          "timeLabel",
          "location",
          "meetingType",
          "agenda",
        ] as const) {
          if (Object.hasOwn(patch, field)) candidate[field] = patch[field];
        }
        // M8: validate the details BEFORE any write. The mutation happens
        // once, below, in the atomic correction RPC.
        let detailsBody: Record<string, unknown> | null = null;
        if (hasFields(candidate)) {
          const checkedDetails = parseMeetingPatch(
            candidate,
            await this.optionValuesFor("meetingTypes", id),
          );
          if (!checkedDetails.ok)
            return fail("invalid_input", "Meeting input is invalid.", checkedDetails.fieldErrors);
          detailsBody = meetingDetailsBody(checkedDetails.value);
        }
        // M8: validate the FULL attendance list before any write, so an
        // invalid row can never land after a partial commit.
        let attendanceRows: { officer_id: string; status: string }[] | null = null;
        if (Object.hasOwn(patch, "attendance")) {
          const attendance = patch.attendance;
          if (!Array.isArray(attendance)) {
            return fail("invalid_input", "Correction input is invalid.", {
              attendance: "Attendance must be a list.",
            });
          }
          const rows: { officer_id: string; status: string }[] = [];
          for (const entry of attendance) {
            if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
              return fail("invalid_input", "Correction input is invalid.", {
                attendance: "Each attendance row needs an officer and a status.",
              });
            }
            const row = entry as Record<string, unknown>;
            const officer = parseId(row.officerId, 128);
            // Canonical allowlist is Present/Late/Excused/Unexcused; legacy
            // Absent rows normalize to Unexcused deliberately.
            const status = parseAttendanceStatus(
              row.status === "Absent" ? "Unexcused" : row.status,
            );
            if (!officer.ok)
              return fail("invalid_input", "Correction input is invalid.", officer.fieldErrors);
            if (!status.ok)
              return fail("invalid_input", "Correction input is invalid.", status.fieldErrors);
            rows.push({ officer_id: officer.value, status: status.value });
          }
          attendanceRows = rows;
        }
        if (!detailsBody && !attendanceRows) {
          return fail("invalid_input", "Correction input is invalid.", {
            input: "Provide corrected meeting details or attendance.",
          });
        }
        // M8: one atomic RPC applies the details, the attendance, the version
        // check and the reasoned audit in a single transaction. Validation
        // above already rejected bad input, so reaching this request means the
        // whole correction is well-formed; a failure here changes nothing.
        const corrected = await this.request({
          path: "rpc/admin_correct_meeting",
          method: "POST",
          body: {
            p_meeting_id: checkedId.value,
            p_term_id: termId,
            p_patch: detailsBody,
            p_attendance: attendanceRows,
            p_expected_updated_at: auditedCtx.expectedUpdatedAt ?? null,
            p_actor: auditedCtx.actor,
            p_request_id: auditedCtx.requestId,
            p_reason:
              typeof auditedCtx.reason === "string" && auditedCtx.reason.trim()
                ? auditedCtx.reason.trim()
                : null,
          },
          ctx,
        });
        if (!corrected.ok) {
          if (corrected.status === 409)
            return fail("conflict", "Someone changed this item. Reload and review.");
          const message =
            isRecord(corrected.data) && typeof corrected.data.message === "string"
              ? corrected.data.message
              : "";
          if (message.includes("Inactive officers"))
            return fail("conflict", "Inactive officers cannot be added to meeting attendance.");
          if (message.includes("Officer was not found"))
            return fail("not_found", "Officer was not found.");
          return fail(
            "upstream_error",
            "The meeting correction could not be saved. Contact the administrator.",
          );
        }
        if (Array.isArray(corrected.data) && corrected.data.length === 0) {
          return fail("conflict", "Someone changed this item. Reload and review.");
        }
        const written = parseMeetingRow(oneRow(corrected.data));
        if (!written)
          return failAfterMutation(
            "upstream_error",
            "Meeting was saved, but its write version could not be confirmed. Reload before trying again.",
          );
        return this.refreshedMeetingResult(checkedId.value, written);
      }
      case "message": {
        const checkedId = parseId(id);
        if (!checkedId.ok)
          return fail("invalid_input", "Message ID is invalid.", checkedId.fieldErrors);
        if (!Object.hasOwn(patch, "status")) {
          return fail("invalid_input", "Correction input is invalid.", {
            status: "Provide the corrected status.",
          });
        }
        // Status is the only correctable message field; anything else is a
        // caller bug, refused instead of silently ignored.
        for (const key of Object.keys(patch)) {
          if (key !== "status") {
            return fail("invalid_input", "Correction input is invalid.", {
              [key]: "This field is not supported.",
            });
          }
        }
        const checkedStatus = parseMessageStatus(patch.status);
        if (!checkedStatus.ok)
          return fail("invalid_input", "Message status is invalid.", checkedStatus.fieldErrors);
        // Lane DAL4: the corrections head already enforced Settings, the
        // reason and the version, so a locked Resolved message may reopen
        // here; only a no-op is refused. The audited ctx carries the reason
        // for the audit trigger and the version for the CAS predicate.
        const current = await this.readMessageStatus(checkedId.value);
        if (!current.ok)
          return fail(current.error.code, current.error.message, current.error.fieldErrors);
        const correctionError = messageCorrectionError(current.data, checkedStatus.value);
        if (correctionError) return fail("conflict", correctionError);
        return this.writeMessageStatus(
          checkedId.value,
          checkedStatus.value,
          current.data,
          auditedCtx,
        );
      }
      case "project": {
        const checkedId = parseId(id, 128);
        if (!checkedId.ok)
          return fail("invalid_input", "Project ID is invalid.", checkedId.fieldErrors);
        const checked = parseProjectPatch(patch);
        if (!checked.ok)
          return fail("invalid_input", "Project input is invalid.", checked.fieldErrors);
        return this.writeProject(checkedId.value, checked.value, auditedCtx);
      }
    }
  }

  async hardDelete(
    kind: HardDeleteKind,
    id: string,
    input: HardDeleteInput,
    ctx: MutationCtx,
  ): Promise<AdminResult<HardDeleteResult>> {
    if (isStageTwoHardDeleteKind(kind)) {
      return this.runHardDeleteRpc(
        "admin_hard_delete_stage2",
        id,
        {
          p_kind: kind,
          p_id: id,
          p_expected_version: input.version,
          p_confirmation: input.confirmText,
          p_actor: ctx.actor,
          p_reason: input.reason,
        },
        { ...ctx, reason: input.reason },
      );
    }
    const target = HARD_DELETE_TARGETS[kind];
    const currentTermId = target.currentTerm ? await this.currentTermId() : null;
    if (target.currentTerm && !currentTermId)
      return fail("upstream_error", "The current academic term could not be read.");
    if (input.expectedTermId !== undefined && input.expectedTermId !== currentTermId)
      return fail("conflict", "The current academic term changed.");
    const termId = input.expectedTermId ?? currentTermId;
    const termFilter = termId ? `&term_id=eq.${encodeURIComponent(termId)}` : "";
    const labelFields = kind === "term" ? "label,academic_year,name" : target.label;
    const current = await this.request({
      path: `${target.table}?${target.key}=eq.${encodeURIComponent(id)}&council_id=eq.fte-ssc${termFilter}&select=${labelFields},updated_at&limit=1`,
      method: "GET",
    });
    if (!current.ok || !Array.isArray(current.data))
      return fail("upstream_error", "This item could not be checked before deleting.");
    const row = oneRow(current.data);
    if (!row) return fail("not_found", "This item was not found.");
    const label =
      row[target.label] ||
      (kind === "term" &&
      typeof row.academic_year === "string" &&
      TERM_SEMESTERS.includes(row.name as AdminTerm["semester"])
        ? termLabel({
            academicYear: row.academic_year,
            semester: row.name as AdminTerm["semester"],
          })
        : "DELETE");
    if (label !== input.confirmText) return hardDeleteConfirmationError();
    if (!isEntityVersionStamp(row.updated_at))
      return fail("upstream_error", "The item's version could not be read.");
    if (ctx.expectedUpdatedAt !== undefined && ctx.expectedUpdatedAt !== row.updated_at)
      return hardDeleteVersionError();

    return this.runHardDeleteRpc(
      target.currentTerm && input.expectedTermId !== undefined
        ? "admin_hard_delete_scoped"
        : "admin_hard_delete",
      id,
      {
        p_kind: kind,
        p_id: id,
        p_term_id: termId,
        p_expected_updated_at: row.updated_at,
        p_actor: ctx.actor,
        p_reason: input.reason,
      },
      { ...ctx, reason: input.reason },
    );
  }

  private async runHardDeleteRpc(
    rpc: "admin_hard_delete" | "admin_hard_delete_scoped" | "admin_hard_delete_stage2",
    id: string,
    body: Record<string, unknown>,
    ctx: MutationCtx,
  ): Promise<AdminResult<HardDeleteResult>> {
    const result = await this.request({ path: `rpc/${rpc}`, method: "POST", body, ctx });
    if (!result.ok) {
      const message = isRecord(result.data) ? result.data.message : null;
      if (result.status === 409)
        return typeof message === "string" &&
          result.data &&
          isRecord(result.data) &&
          result.data.code === "PT409"
          ? fail("conflict", message)
          : hardDeleteVersionError();
      if (result.status === 404) return fail("not_found", "This item was not found.");
      if (result.status === 422) {
        if (
          rpc === "admin_hard_delete_stage2" &&
          message === "The confirmation does not match this item."
        )
          return hardDeleteConfirmationError();
        return fail("invalid_input", "The deletion input is invalid.");
      }
      if (result.status === 0)
        return fail(
          "upstream_error",
          "The deletion could not be verified. Reload before trying again.",
        );
      return fail("upstream_error", "This item could not be deleted.");
    }
    if (
      !isRecord(result.data) ||
      result.data.id !== id ||
      typeof result.data.label !== "string" ||
      typeof result.data.trashId !== "string" ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(result.data.trashId) ||
      !Array.isArray(result.data.storagePaths)
    )
      return failAfterMutation(
        "upstream_error",
        "The deletion result could not be verified. Reload and review.",
      );
    return ok(this.mode, {
      id,
      label: result.data.label,
      trashId: result.data.trashId,
      storagePaths: result.data.storagePaths.filter(
        (path): path is string => typeof path === "string",
      ),
    });
  }

  async deleteEntity(kind: DeletableKind, id: string, ctx: MutationCtx) {
    // M3: the version is REQUIRED, same as corrections.
    return this.deleteEntityInner(kind, id, ctx);
  }

  private async deleteEntityInner(kind: DeletableKind, id: string, ctx: MutationCtx) {
    const settings = await this.getAdminSettings();
    if (!settings.allowCorrections)
      return fail("forbidden", "Corrections are turned off in Settings.");
    const reason = parseReasonText(ctx.reason);
    if (!reason.ok)
      return fail("invalid_input", "A reason is required to delete.", reason.fieldErrors);
    const auditedCtx = { ...ctx, reason: reason.value };
    const checkedId = parseId(id, 128);
    if (!checkedId.ok) return fail("invalid_input", "ID is invalid.", checkedId.fieldErrors);
    const termId = await this.currentTermId();
    if (!termId) return fail("upstream_error", "The current academic term could not be read.");
    const target = encodeURIComponent(checkedId.value);
    const scopedTerm = encodeURIComponent(termId);
    switch (kind) {
      case "expense": {
        return fail("conflict", EXPENSE_DELETE_MESSAGE);
      }
      case "record": {
        const current = await this.request({
          path: `official_records?id=eq.${target}&term_id=eq.${scopedTerm}&select=id,status&limit=1`,
          method: "GET",
        });
        if (!current.ok || !Array.isArray(current.data)) {
          return fail(
            "upstream_error",
            "Record could not be checked before deleting. Contact the administrator.",
          );
        }
        const row = oneRow(current.data);
        if (!row) return fail("not_found", "Record was not found.");
        const policy = deletePolicy("record", {
          status: typeof row.status === "string" ? row.status : null,
        });
        if (!policy.allowed)
          return fail("conflict", policy.reason ?? "This item cannot be deleted.");
        const result = await this.request({
          path: `official_records?id=eq.${target}&term_id=eq.${scopedTerm}&select=id`,
          method: "DELETE",
          prefer: "return=representation",
          ctx: auditedCtx,
        });
        if (!result.ok)
          return fail("upstream_error", "Record could not be deleted. Contact the administrator.");
        if (!Array.isArray(result.data) || result.data.length === 0) {
          if (isVersionConflict(result.data, auditedCtx)) {
            return fail("conflict", "Someone changed this item. Reload and review.");
          }
          return fail("not_found", "Record was not found.");
        }
        return ok(this.mode, { id: checkedId.value });
      }
      case "meeting": {
        const attendance = await this.request({
          path: `meeting_attendance?meeting_id=eq.${target}&select=meeting_id&limit=1`,
          method: "GET",
        });
        if (!attendance.ok || !Array.isArray(attendance.data)) {
          return fail(
            "upstream_error",
            "Meeting could not be checked before deleting. Contact the administrator.",
          );
        }
        const meetingPolicy = deletePolicy("meeting", { attendanceCount: attendance.data.length });
        if (!meetingPolicy.allowed)
          return fail("conflict", meetingPolicy.reason ?? "This item cannot be deleted.");
        const result = await this.request({
          path: `meetings?id=eq.${target}&term_id=eq.${scopedTerm}&select=id`,
          method: "DELETE",
          prefer: "return=representation",
          ctx: auditedCtx,
        });
        if (!result.ok)
          return fail("upstream_error", "Meeting could not be deleted. Contact the administrator.");
        if (!Array.isArray(result.data) || result.data.length === 0) {
          if (isVersionConflict(result.data, auditedCtx)) {
            return fail("conflict", "Someone changed this item. Reload and review.");
          }
          return fail("not_found", "Meeting was not found.");
        }
        return ok(this.mode, { id: checkedId.value });
      }
      case "project": {
        const projectResult = await this.request({
          path: `projects?id=eq.${target}&select=id,status,published,details_public,details`,
          method: "GET",
        });
        if (!projectResult.ok || !Array.isArray(projectResult.data)) {
          return fail(
            "upstream_error",
            "Project could not be checked before deleting. Contact the administrator.",
          );
        }
        const projectRow = oneRow(projectResult.data);
        if (!projectRow) return fail("not_found", "Project was not found.");
        const details = isRecord(projectRow.details) ? projectRow.details : null;
        if (readProjectReceipts(details).length > 0)
          return fail("conflict", "Unlink its expenses first.");
        // H4/L4: canonical visibility (status + details_public with the
        // Completed default) plus explicit link evidence, checked here and
        // rechecked by the version predicate on the final DELETE.
        const projectPolicy = deletePolicy("project", {
          status: typeof projectRow.status === "string" ? projectRow.status : undefined,
          detailsPublic: projectRow.details_public,
          published: projectRow.published,
          hasLinkedExpenses: false,
        });
        if (!projectPolicy.allowed)
          return fail("conflict", projectPolicy.reason ?? "This item cannot be deleted.");
        // H4 fix round 2: the atomic RPC rechecks public state, version
        // and expense links inside the same locked transaction as the
        // delete, so a race cannot slip through the pre-check above.
        const result = await this.request({
          path: "rpc/admin_delete_project",
          method: "POST",
          body: {
            p_project_id: checkedId.value,
            p_term_id: scopedTerm,
            p_expected_updated_at: auditedCtx.expectedUpdatedAt ?? null,
            p_actor: auditedCtx.actor,
            p_request_id: auditedCtx.requestId,
            p_reason:
              typeof auditedCtx.reason === "string" && auditedCtx.reason.trim()
                ? auditedCtx.reason.trim()
                : null,
          },
          ctx: auditedCtx,
        });
        if (!result.ok)
          return fail("upstream_error", "Project could not be deleted. Contact the administrator.");
        if (!Array.isArray(result.data) || result.data.length === 0) {
          if (isVersionConflict(result.data, auditedCtx)) {
            return fail("conflict", "Someone changed this item. Reload and review.");
          }
          return fail("conflict", "This item cannot be deleted.");
        }
        return ok(this.mode, { id: checkedId.value });
      }
      case "officer": {
        const attendance = await this.request({
          path: `meeting_attendance?officer_id=eq.${target}&select=officer_id&limit=1`,
          method: "GET",
        });
        const accounts = await this.request({
          path: `admin_accounts?officer_id=eq.${target}&select=id&limit=1`,
          method: "GET",
        });
        if (
          !attendance.ok ||
          !Array.isArray(attendance.data) ||
          !accounts.ok ||
          !Array.isArray(accounts.data)
        ) {
          return fail(
            "upstream_error",
            "Officer could not be checked before deleting. Contact the administrator.",
          );
        }
        const officerPolicy = deletePolicy("officer", {
          attendanceCount: attendance.data.length,
          hasAccount: accounts.data.length > 0,
        });
        if (!officerPolicy.allowed)
          return fail("conflict", officerPolicy.reason ?? "This item cannot be deleted.");
        const result = await this.request({
          path: `officers?id=eq.${target}&term_id=eq.${scopedTerm}&select=id`,
          method: "DELETE",
          prefer: "return=representation",
          ctx: auditedCtx,
        });
        if (!result.ok)
          return fail("upstream_error", "Officer could not be deleted. Contact the administrator.");
        if (!Array.isArray(result.data) || result.data.length === 0) {
          if (isVersionConflict(result.data, auditedCtx)) {
            return fail("conflict", "Someone changed this item. Reload and review.");
          }
          return fail("not_found", "Officer was not found.");
        }
        return ok(this.mode, { id: checkedId.value });
      }
    }
  }

  async listEntityHistory(
    kind: HistoryKind,
    id: string,
    limit = 10,
    scope: HistoryPageOptions["scope"] = "all",
  ): Promise<readonly HistoryEvent[]> {
    const page = await this.listEntityHistoryPage(kind, id, { limit, scope });
    return page.events;
  }

  async listEntityHistoryPage(
    kind: HistoryKind,
    id: string,
    options: HistoryPageOptions = {},
  ): Promise<HistoryPage> {
    // Legacy array-shaped readers (and the legacy action) keep the
    // empty-page behaviour; the paged action uses the Result variant below
    // so transport failures surface instead of masquerading as "no changes".
    const page = await this.listEntityHistoryPageResult(kind, id, options);
    return page.ok ? page.data : { events: [], hasOlder: false };
  }

  async listEntityHistoryPageResult(
    kind: HistoryKind,
    id: string,
    options: HistoryPageOptions = {},
  ): Promise<AdminResult<HistoryPage>> {
    const checkedId = parseId(id, 128);
    if (!checkedId.ok) return ok(this.mode, { events: [], hasOlder: false });
    const rawLimit = options.limit ?? 10;
    const count =
      Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 50) : 10;
    const before = typeof options.before === "string" && options.before ? options.before : null;
    // Lane DAL4: a page boundary can fall inside one timestamp. Every page
    // (first and cursor) orders by (occurred_at, id); without a beforeId
    // cursor the legacy timestamp-only filter stays.
    const beforeId =
      typeof options.beforeId === "string" && options.beforeId ? options.beforeId : null;
    const orderClause = "order=occurred_at.desc,id.desc";
    const beforeFilter =
      before !== null && beforeId !== null
        ? `&or=(occurred_at.lt.${encodeURIComponent(before)},and(occurred_at.eq.${encodeURIComponent(before)},id.lt.${encodeURIComponent(beforeId)}))`
        : before
          ? `&occurred_at=lt.${encodeURIComponent(before)}`
          : "";
    // One globally ordered stream covers direct and attendance audit rows.
    // Compose selection and cursor in one AND to avoid duplicate `or` keys.
    const entitySelection =
      kind === "meeting"
        ? `or(entity_id.eq.${encodeURIComponent(checkedId.value)},and(entity_type.eq.meeting_attendance,entity_id.like.${encodeURIComponent(`${escapePostgrestLike(checkedId.value)}:*`)}))`
        : null;
    const cursorSelection = before
      ? beforeId
        ? `or(occurred_at.lt.${encodeURIComponent(before)},and(occurred_at.eq.${encodeURIComponent(before)},id.lt.${encodeURIComponent(beforeId)}))`
        : `occurred_at.lt.${encodeURIComponent(before)}`
      : null;
    const selectionFilter = entitySelection
      ? `&and=(${entitySelection}${cursorSelection ? `,${cursorSelection}` : ""})`
      : `&entity_id=eq.${encodeURIComponent(checkedId.value)}${beforeFilter}`;
    // Raw batching skips silent rows but stays bounded to ten requests.
    // Concurrent inserts/deletes retain the existing offset-walk limitations.
    const seenIds = new Set<string>();
    const fetchCount = count + 1;
    const allowedEntityTypes = historyEntityTypes(kind, options.scope);
    const entityTypes = allowedEntityTypes.join(",");
    const visible: { at: string; event: HistoryEvent }[] = [];
    let offset = 0;
    let done = false;
    let capped = false;
    let lastExamined: { at: string; id: string } | null = null;
    for (let batch = 0; batch < 10 && visible.length <= count && !done; batch += 1) {
      const result = await this.request({
        path: `admin_audit_log?entity_type=in.(${entityTypes})${selectionFilter}&select=*&${orderClause}&limit=${fetchCount}&offset=${offset}`,
        method: "GET",
      });
      if (!result.ok || !Array.isArray(result.data))
        return fail("upstream_error", "History is unavailable. Reload and retry.");
      const stepRows = result.data.filter(isRecord);
      done = result.data.length < fetchCount;
      offset += result.data.length;
      if (batch === 9 && !done) capped = true;
      for (const row of stepRows) {
        // Rows without a real id or timestamp cannot be ordered or resumed
        // from, so they are skipped instead of manufacturing a synthetic
        // cursor that would not round-trip through the next page filter.
        if (typeof row.id !== "string" || !row.id || typeof row.occurred_at !== "string") continue;
        // A repeat across batches (mid-walk insert shifting offsets) is
        // examined once: it must not consume the page budget twice.
        if (seenIds.has(row.id)) continue;
        seenIds.add(row.id);
        // Oldest raw key in the single ordered stream anchors an empty cap.
        if (
          !lastExamined ||
          historyRowKey(row.occurred_at, row.id) < historyRowKey(lastExamined.at, lastExamined.id)
        ) {
          lastExamined = { at: row.occurred_at, id: row.id };
        }
        if (typeof row.entity_type !== "string" || !allowedEntityTypes.includes(row.entity_type))
          continue;
        if (
          row.entity_id !== checkedId.value &&
          !(
            kind === "meeting" &&
            row.entity_type === "meeting_attendance" &&
            typeof row.entity_id === "string" &&
            row.entity_id.startsWith(`${checkedId.value}:`)
          )
        )
          continue;
        const entry: AuditEntry = {
          // id and occurred_at are real strings here: rows without them were
          // skipped above, so no synthetic fallback can reach the page.
          id: row.id,
          occurredAt: row.occurred_at,
          actor: typeof row.actor === "string" ? row.actor : "",
          action: typeof row.action === "string" ? row.action : "",
          entityType: typeof row.entity_type === "string" ? row.entity_type : "",
          entityId: typeof row.entity_id === "string" ? row.entity_id : null,
          before: row.before,
          after: row.after,
          requestId: typeof row.request_id === "string" ? row.request_id : "",
          reason: typeof row.reason === "string" && row.reason.trim() ? row.reason : null,
        };
        const event = describeAuditEntry(kind, entry);
        if (event) visible.push({ at: entry.occurredAt, event });
      }
    }
    visible.sort((a, b) => {
      if (a.at < b.at) return 1;
      if (a.at > b.at) return -1;
      // Lane DAL4: one (occurred_at, id) ordering for the first page and
      // every cursor page, matching the database order above.
      if (a.event.id < b.event.id) return 1;
      if (a.event.id > b.event.id) return -1;
      return 0;
    });
    const sliced = visible.slice(0, count).map((entry) => entry.event);
    // A capped walk with zero visible events would otherwise dead-end: the
    // action builds its next cursor from the last returned event, and there
    // is none. Anchor the resume on the oldest examined row instead; every
    // row ahead of it is silent, so skipping them loses nothing renderable.
    // Without a usable anchor there is no way to continue (see hasOlder
    // below), so the anchor stays null rather than inventing a cursor that
    // would not round-trip through the next page filter.
    const resumable = capped && visible.length === 0 && lastExamined !== null;
    const resumeCursor =
      resumable && lastExamined ? encodeHistoryCursor(lastExamined.at, lastExamined.id) : null;
    return ok(this.mode, {
      events: sliced,
      // A capped walk stopped before exhaustion, so rows remain in every band
      // (not only in a full page and not only in an empty one). Reporting
      // hasOlder=false in the partial band would hide them permanently. The
      // one exception is a capped walk with no resume anchor (ten batches
      // without a single row carrying an id and timestamp): with no cursor
      // to continue from, hasOlder=false ends the walk honestly instead of
      // promising a page that cannot be fetched.
      hasOlder: visible.length > count || (capped && (visible.length > 0 || resumeCursor !== null)),
      ...(resumeCursor ? { resumeCursor } : {}),
    });
  }
}
