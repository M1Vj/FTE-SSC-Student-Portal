import { isDeepStrictEqual } from "node:util";
import {
  optionValues,
  optionListChangeError,
  type OptionListKey,
  type OptionListUsage,
} from "@/domain/site-settings";
import "server-only";
import { resolveAmountMasking } from "@/domain/amount-masking";
import type { LegacyDocumentDeletion, LegacyDocumentSection } from "@/domain/legacy-documents";
import { sandboxPayableCategories } from "@/server/payments/store";
import { normalizePublicProjectDetails } from "@/domain/project-public-details";
import {
  projectReceiptConflict,
  readProjectReceipts,
  UNKNOWN_PROJECT_RECEIPT,
} from "@/domain/project-receipts";
import { isOfficerPortraitPath } from "@/domain/officer-portrait";
import { formatPublicDate } from "@/lib/public-format";
import { resolveProjectDetailsPublic, type TermExpense } from "@/domain/public-board";
import {
  publicAvailableCents,
  type PublicFundsEdit,
  type PublicFundsEditor,
} from "@/domain/public-funds";
import { negativePublicBalance, publicFundsConflict, publicFundsInputErrors } from "./public-funds";
import { manageSandboxTerm } from "./sandbox-term-management";

import { randomUUID } from "node:crypto";
import { CURRENT_EVENTS, HISTORICAL_EVENTS } from "@/domain/events-fixture";
import {
  eventCover,
  eventImages,
  type AdminEvent,
  type CreateEventInput,
  type EventPatch,
} from "@/domain/events";
import { parseCreateEvent, parseEventPatch } from "./validation";
import {
  EXPENSES,
  FUNDS,
  MEETINGS,
  MESSAGES,
  OFFICER_MEETINGS,
  OFFICERS,
  PROJECTS,
  type Message,
  type MessageStatus,
  type Project,
} from "@/domain/fixture";
import type {
  AdminAttendanceOption,
  AdminAttendanceStatus,
  AdminExpense,
  AdminFundsSummary,
  AdminMeeting,
  AdminMessage,
  AdminProject,
  AdminProjectDetails,
  AdminRecord,
  AdminRecordStatus,
} from "@/domain/admin-data";
import { compareOfficerPublicOrder } from "@/domain/admin-data";
import {
  DEFAULT_SITE_SETTINGS,
  parseSiteSettings,
  validateSiteSettings,
  type SiteSettings,
} from "@/domain/site-settings";
import {
  CURRENT_PUBLICATION,
  CURRENT_TERM_ID,
  PUBLIC_BOARD_FIXTURE,
  PUBLIC_TERMS,
} from "@/domain/public-board-fixture";
import {
  manilaTodayISO,
  pickCurrentTerm,
  termLabel,
  type AdminTerm,
  type CreateTermInput,
  type TermPatch,
} from "@/domain/terms";
import { fail, ok, type AdminResult } from "./result";
import type {
  AdminSettingsPatch,
  AdminSettingsValue,
  AdminStore,
  AuditEntry,
  CorrectedEntity,
  CorrectionKind,
  DeletableKind,
  FeedbackInput,
  HistoryEvent,
  HistoryKind,
  HistoryPage,
  HistoryPageOptions,
  MutationCtx,
  ExpenseCreationCtx,
  RecordCreationCtx,
  VersionedAdminOfficer as AdminOfficer,
} from "./store";
import {
  creationTermConflict,
  expenseCreationConflict,
  meetingStatus,
  recordCreationConflict,
} from "./store";
import {
  captureFeedbackContacts,
  recordFeedbackContact,
  removeFeedbackContact,
} from "./feedback-contacts";
import { deletePolicy, EXPENSE_DELETE_MESSAGE } from "./delete-policy";
import {
  HARD_DELETE_TARGETS,
  hardDeleteConfirmationError,
  hardDeleteVersionError,
  isStageTwoHardDeleteKind,
  type HardDeleteKind,
  type HardDeleteInput,
  type HardDeleteResult,
  type HardDeleteSnapshot,
} from "./hard-delete";
import {
  deleteSandboxStageTwo,
  deleteSandboxTermSources,
  readSandboxStageTwoTarget,
  sandboxPaymentMediaReferences,
} from "./hard-delete-sandbox";
import {
  detachSandboxDocuments,
  captureSandboxDocumentRows,
  type DocumentScope,
} from "./sandbox-documents";
import { captureSandboxTrashFiles } from "./hard-delete-storage";
import { addSandboxTrash, SandboxTrashCapture } from "./sandbox-trash";
import {
  memory as sandboxAttendanceMemory,
  unlinkPublicAttendanceEvent,
} from "@/server/event-attendance/store";
import { describeAuditEntry, historyEntityTypes } from "./history";
import { messageCorrectionError, messageTransitionError } from "./message-transitions";
import {
  hasFields,
  isEntityVersionStamp,
  isProjectVisibilityVersion,
  MESSAGE_NOTE_LIMIT,
  MESSAGE_NOTE_LIMIT_MESSAGE,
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

type MeetingState = Omit<AdminMeeting, "status" | "attendance">;
type AttendanceState = { meetingId: string; officerId: string; status: AdminAttendanceStatus };

const SANDBOX_SCHEMA_VERSION = 4;

type SandboxState = {
  events: AdminEvent[];
  version: number;
  messages: (Message & { termId?: string })[];
  messageNotes: Record<string, string[]>;
  projects: Project[];
  projectDetails: Record<string, AdminProjectDetails>;
  expenses: AdminExpense[];
  records: AdminRecord[];
  meetings: MeetingState[];
  attendance: AttendanceState[];
  officers: AdminOfficer[];
  settings: SiteSettings;
  terms: AdminTerm[];
  publicFunds?: Record<string, PublicFundsEdit>;
  adminSettings: { allowCorrections: boolean };
  audit: (AuditEntry & { termId?: string })[];
  tombstones?: AuditEntry[];
  deletedFixtureRows?: Map<string, Set<string>>;
  deletedProjectDocumentLinks?: Map<string, Set<string>>;
  termData?: {
    activeTermId: string;
    byTerm: Record<string, SandboxTermEntities>;
  };
};

type SandboxTermEntities = Pick<
  SandboxState,
  "projects" | "projectDetails" | "expenses" | "records" | "meetings" | "attendance" | "officers"
>;

function currentSandboxTerm(state: SandboxState): AdminTerm {
  const current = pickCurrentTerm(state.terms, manilaTodayISO());
  if (!current) throw new Error("The current academic term could not be read.");
  return current;
}

/** Keep the fixture ledger and subsequent term ledgers separate across switches. */
function getCurrentTermState(current?: AdminTerm): SandboxState {
  const state = getState();
  current ??= currentSandboxTerm(state);
  state.termData ??= {
    activeTermId: CURRENT_TERM_ID,
    byTerm: Object.create(null) as Record<string, SandboxTermEntities>,
  };
  if (state.termData.activeTermId !== current.id) {
    state.termData.byTerm[state.termData.activeTermId] = {
      projects: state.projects,
      projectDetails: state.projectDetails,
      expenses: state.expenses,
      records: state.records,
      meetings: state.meetings,
      attendance: state.attendance,
      officers: state.officers,
    };
    const entities = state.termData.byTerm[current.id] ?? {
      projects: [],
      projectDetails: Object.create(null) as Record<string, AdminProjectDetails>,
      expenses: [],
      records: [],
      meetings: [],
      attendance: [],
      officers: [],
    };
    Object.assign(state, entities);
    state.termData.activeTermId = current.id;
  }
  return state;
}

function sandboxTermEntities(state: SandboxState, termId: string): SandboxTermEntities | undefined {
  return termId === (state.termData?.activeTermId ?? CURRENT_TERM_ID)
    ? state
    : state.termData?.byTerm[termId];
}

export function readSandboxHardDeleteTarget(
  kind: Exclude<HardDeleteKind, "term">,
  id: string,
): HardDeleteSnapshot | null {
  if (isStageTwoHardDeleteKind(kind)) return readSandboxStageTwoTarget(kind, id);
  const current = HARD_DELETE_TARGETS[kind].currentTerm;
  const state = current ? getCurrentTermState() : getState();
  const termId = current ? currentSandboxTerm(state).id : undefined;
  const labels = {
    event: () => state.events.find((row) => row.id === id)?.title,
    project: () => state.projects.find((row) => row.id === id)?.name,
    expense: () => state.expenses.find((row) => row.receipt === id)?.receipt,
    record: () => state.records.find((row) => row.id === id)?.title,
    meeting: () => state.meetings.find((row) => row.id === id)?.title,
    officer: () => state.officers.find((row) => row.id === id)?.name,
    message: () => state.messages.find((row) => row.id === id)?.topic,
  };
  const label = labels[kind]();
  return label === undefined
    ? null
    : {
        label: label || "DELETE",
        version: readEntityVersion(kind, id),
        termId,
      };
}

function sandboxMedia(state: SandboxState, termId?: string): string[] {
  const terms = state.terms.filter((term) => termId === undefined || term.id === termId);
  const content = terms.flatMap((term) => {
    const entities = sandboxTermEntities(state, term.id);
    if (!entities) return [];
    return [
      ...entities.officers.map((row) => row.portraitPath),
      ...entities.expenses.map((row) => row.filePath),
      ...entities.records.map((row) => row.filePath),
      ...Object.values(entities.projectDetails).flatMap(
        (item) => item.documents?.map((doc) => doc.filePath) ?? [],
      ),
    ];
  });
  return [
    ...content,
    ...state.events
      .filter((event) => termId === undefined || event.termId === termId)
      .flatMap((event) => [event.cover, ...event.images.map((image) => image.src)]),
  ].filter((path): path is string => Boolean(path));
}

export function sandboxHasEvent(eventId: string): boolean {
  return getState().events.some((event) => event.id === eventId && event.published !== false);
}

export function sandboxFixtureRowDeleted(
  termId: string,
  kind: HardDeleteKind | LegacyDocumentSection,
  id: string,
): boolean {
  return getState().deletedFixtureRows?.get(termId)?.has(`${kind}:${id}`) ?? false;
}

function markSandboxFixtureRowDeleted(
  state: SandboxState,
  termId: string,
  kind: HardDeleteKind | LegacyDocumentSection,
  id: string,
) {
  const deleted = (state.deletedFixtureRows ??= new Map()).get(termId) ?? new Set<string>();
  deleted.add(`${kind}:${id}`);
  state.deletedFixtureRows.set(termId, deleted);
}

export function listSandboxLegacyDocuments(section: LegacyDocumentSection, termId: string) {
  const publication = PUBLIC_BOARD_FIXTURE.publications.find((item) => item.termId === termId);
  const entries = section === "finances" ? publication?.financeDocuments : publication?.reports;
  return (entries ?? []).filter(({ id }) => !sandboxFixtureRowDeleted(termId, section, id));
}

export function sandboxProjectDocumentLinkDeleted(
  termId: string,
  id: string,
  filePath: string | undefined,
): boolean {
  return (
    getState()
      .deletedProjectDocumentLinks?.get(termId)
      ?.has(JSON.stringify([id, filePath])) ?? false
  );
}

type ProjectDocumentLink = { id: string; filePath?: string };

function sandboxProjectDocumentMatcher(
  entities: SandboxTermEntities,
  termId: string,
  id: string,
  filePath: string | undefined,
  excluded: LegacyDocumentSection | "record",
) {
  const path = filePath?.trim() || null;
  const publication = PUBLIC_BOARD_FIXTURE.publications.find((item) => item.termId === termId);
  const competitors = [
    ...(excluded === "finances" ? [] : listSandboxLegacyDocuments("finances", termId)),
    ...(excluded === "records" ? [] : listSandboxLegacyDocuments("records", termId)),
    ...(excluded === "record"
      ? []
      : [
          ...entities.records,
          ...(publication?.records.filter(
            (entry) => !sandboxFixtureRowDeleted(termId, "record", entry.id),
          ) ?? []),
        ]),
    ...entities.expenses.map(({ receipt, filePath }) => ({ id: receipt, filePath })),
    ...(publication?.expenses
      .filter((entry) => !sandboxFixtureRowDeleted(termId, "expense", entry.receipt))
      .map(({ receipt, filePath }) => ({ id: receipt, filePath })) ?? []),
  ]
    .filter((entry) => entry.id === id)
    .map((entry) => entry.filePath?.trim() || null);
  return (link: ProjectDocumentLink) => {
    if (link.id !== id || (link.filePath != null && typeof link.filePath !== "string"))
      return false;
    const linkPath = link.filePath?.trim() || null;
    return (
      (!linkPath || path === linkPath) &&
      !competitors.some((otherPath) => !otherPath || !linkPath || otherPath === linkPath)
    );
  };
}

function markSandboxFixtureProjectLinksDeleted(
  state: SandboxState,
  termId: string,
  matches: (link: ProjectDocumentLink) => boolean,
): boolean {
  const publication = PUBLIC_BOARD_FIXTURE.publications.find((item) => item.termId === termId);
  const fixtureLinks = publication?.projects
    .filter((project) => !sandboxFixtureRowDeleted(termId, "project", project.id))
    .flatMap((project) => project.details?.documents.filter(matches) ?? []);
  if (!fixtureLinks?.length) return false;
  const links = (state.deletedProjectDocumentLinks ??= new Map()).get(termId) ?? new Set<string>();
  for (const { id, filePath } of fixtureLinks) links.add(JSON.stringify([id, filePath]));
  state.deletedProjectDocumentLinks.set(termId, links);
  return true;
}

export function deleteSandboxLegacyDocument(
  section: LegacyDocumentSection,
  termId: string,
  id: string,
  title: string,
  ctx: MutationCtx,
): LegacyDocumentDeletion {
  const current = pickCurrentTerm(getState().terms, manilaTodayISO());
  if (current?.id !== termId) return { status: "term_changed" };
  const state = getCurrentTermState(current);
  const document = listSandboxLegacyDocuments(section, termId).find(
    (entry) => entry.id === id && entry.title === title,
  );
  if (!document) return { status: "entry_changed" };
  const capture = new SandboxTrashCapture();
  capture.record("projects", state.projectDetails);
  capture.rows(
    "admin_audit_log",
    () => state.audit,
    (row) => row.id,
    true,
  );
  capture.map("legacy_documents", (state.deletedFixtureRows ??= new Map()), true);
  capture.map("project_document_links", (state.deletedProjectDocumentLinks ??= new Map()), true);
  capture.map("entity_versions", entityVersionState().versions, true);
  capture.checks.push(() =>
    state.terms.some((term) => term.id === termId)
      ? undefined
      : `Restore ${current.label || termLabel(current)} first.`,
  );
  const matches = sandboxProjectDocumentMatcher(state, termId, id, document.filePath, section);
  let projectsChanged = markSandboxFixtureProjectLinksDeleted(state, termId, matches);
  for (const project of state.projects) {
    const details = state.projectDetails[project.id];
    if (!details?.documents?.some(matches)) continue;
    const updated = { ...details, documents: details.documents.filter((link) => !matches(link)) };
    state.projectDetails[project.id] = updated;
    recordAudit(
      ctx,
      "project.update",
      "project",
      project.id,
      makeAdminProject(project, details),
      makeAdminProject(project, updated),
    );
    projectsChanged = true;
  }
  markSandboxFixtureRowDeleted(state, termId, section, id);
  recordAudit(
    ctx,
    "document.delete",
    section === "finances" ? "finance_documents" : "reports",
    id,
    { ...document, term_id: termId },
    null,
  );
  const trashId = addSandboxTrash(
    {
      kind: "legacy_document",
      rootId: id,
      label: title,
      termId,
      termLabel: current.label || termLabel(current),
      actor: ctx.actor,
      reason: ctx.reason ?? "Removed document.",
    },
    capture,
  );
  return { status: "deleted", projectsChanged, trashId };
}

export function sandboxDocumentParent(
  termId: string,
  section: "projects" | "meetings",
  id: string,
) {
  const rows = sandboxTermEntities(getState(), termId);
  if (section === "projects") {
    const project = rows?.projects.find((row) => row.id === id);
    const details = rows?.projectDetails[id];
    return project?.published === true &&
      resolveProjectDetailsPublic(project.status, project.detailsPublic) &&
      details &&
      details.publicSections?.documents !== false
      ? project.name
      : null;
  }
  const meeting = rows?.meetings.find((row) => row.id === id);
  return meeting && meetingStatus(meeting.date) === "Held" ? meeting.title : null;
}

export function sandboxHasDocumentParent(scope: DocumentScope, requireCurrent = false): boolean {
  const state = getState();
  if (requireCurrent && pickCurrentTerm(state.terms, manilaTodayISO())?.id !== scope.termId)
    return false;
  if (scope.section === "finances") return state.terms.some(({ id }) => id === scope.termId);
  const entities = sandboxTermEntities(state, scope.termId);
  return (
    (scope.section === "projects" ? entities?.projects : entities?.meetings)?.some(
      ({ id }) => id === scope.id,
    ) ?? false
  );
}

function allTermItems(
  state: SandboxState,
  key: "projects" | "records" | "meetings" | "officers",
): { id: string }[] {
  const items: { id: string }[] = [...state[key]];
  for (const [id, entities] of Object.entries(state.termData?.byTerm ?? {})) {
    if (id !== state.termData?.activeTermId) items.push(...entities[key]);
  }
  return items;
}

function recordHardDeleteTombstone(
  state: SandboxState,
  entityType: string,
  id: string,
  label: string,
  ctx: MutationCtx,
  reason: string,
) {
  (state.tombstones ??= []).push({
    id: randomUUID(),
    occurredAt: new Date().toISOString(),
    actor: ctx.actor,
    action: `${entityType}.hard_delete`,
    entityType,
    entityId: id,
    tombstoneLabel: label,
    before: null,
    after: null,
    requestId: "",
    reason,
  });
}

type SandboxGlobal = typeof globalThis & {
  __fteAdminSandbox?: SandboxState;
  __fteAdminSandboxVersions?: { versions: Map<string, string>; sequence: number };
};

function fixtureDate(value: string, defaultYear = 2026): string {
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
  if (iso) return iso;
  const match = /^(\d{1,2}) ([A-Za-z]{3})(?: (\d{4}))?$/.exec(value.trim());
  if (!match) return `${defaultYear}-01-01`;
  const month = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ].indexOf(match[2] ?? "");
  if (month < 0) return `${defaultYear}-01-01`;
  return `${match[3] ?? String(defaultYear)}-${String(month + 1).padStart(2, "0")}-${String(Number(match[1])).padStart(2, "0")}`;
}

function parseLegacySdgs(value: string): number[] {
  return Array.from(value.matchAll(/SDG\s+(\d{1,2})/gi), (match) => Number(match[1]))
    .filter((sdg, index, values) => sdg >= 1 && sdg <= 17 && values.indexOf(sdg) === index)
    .slice(0, 5);
}

function adminDetails(project: Project): AdminProjectDetails {
  const details = project.details;
  if (!details) return {};
  return {
    description: details.description,
    objectives: [...details.objectives],
    owner: details.owner,
    budgetPlannedCents: details.budgetPlannedCents,
    budgetSpentCents: details.budgetSpentCents,
    linkedReceipt: details.linkedReceipt,
    timeline: details.timeline,
    sdgs: parseLegacySdgs(details.sdgs),
    currentStatus: details.currentStatus,
    accomplishment: structuredClone(details.accomplishment),
    photos: [...details.photos],
    documents: structuredClone(details.documents),
  };
}

function makeAdminProject(project: Project, details: AdminProjectDetails): AdminProject {
  const { linkedReceipt, ...publicDetails } = details;
  if (details.linkedReceipts !== undefined || linkedReceipt !== undefined) {
    publicDetails.linkedReceipts = readProjectReceipts(details);
  }
  return {
    id: project.id,
    slug: project.slug,
    name: project.name,
    status: project.status,
    published: project.published,
    summary: project.summary,
    ...(typeof project.detailsPublic === "boolean" ? { detailsPublic: project.detailsPublic } : {}),
    ...(typeof project.cardMetaPublic === "boolean"
      ? { cardMetaPublic: project.cardMetaPublic }
      : {}),
    details: structuredClone(publicDetails),
    // Lane DAL2 item V4: the CAS stamp readers send back on edit.
    updatedAt: readEntityVersion("project", project.id) ?? bumpEntityVersion("project", project.id),
  };
}

function projectReceiptUpdate(
  state: SandboxState,
  project: Project,
  selected: readonly string[] | undefined,
): AdminResult<AdminProjectDetails> {
  const current = state.projectDetails[project.id];
  const receipts = selected ?? readProjectReceipts(current);
  const receiptIds = new Set(receipts);
  const linkedExpenses = state.expenses.filter((expense) => receiptIds.has(expense.receipt));
  if (selected !== undefined && receipts.length > 0) {
    if (linkedExpenses.length !== receipts.length) {
      return validationFailure("Project input is invalid.", {
        linkedReceipts: UNKNOWN_PROJECT_RECEIPT,
      });
    }
    const other = state.projects.find(
      ({ id }) =>
        id !== project.id &&
        readProjectReceipts(state.projectDetails[id]).some((receipt) => receiptIds.has(receipt)),
    );
    if (other) {
      return validationFailure("Project input is invalid.", {
        linkedReceipts: projectReceiptConflict(other.name),
      });
    }
  }
  if (selected === undefined && current?.linkedReceipt === undefined && receipts.length === 0) {
    return ok("sandbox", {});
  }
  return ok("sandbox", {
    linkedReceipts: receipts,
    ...(selected !== undefined || (receipts.length > 0 && linkedExpenses.length === receipts.length)
      ? { budgetSpentCents: linkedExpenses.reduce((sum, expense) => sum + expense.amountCents, 0) }
      : {}),
  });
}

function syncSandboxReceiptSpend(
  state: SandboxState,
  receipt: string,
  ctx: MutationCtx,
  nextReceipt = receipt,
): void {
  for (const project of state.projects) {
    const details = state.projectDetails[project.id];
    if (!details) continue;
    const receipts = readProjectReceipts(details);
    if (!receipts.includes(receipt)) continue;
    const before = makeAdminProject(project, details);
    const ids = receipts.map((id) => (id === receipt ? nextReceipt : id));
    const total = state.expenses.reduce(
      (sum, expense) => sum + (ids.includes(expense.receipt) ? expense.amountCents : 0),
      0,
    );
    const updated = { ...details, budgetSpentCents: total };
    if (nextReceipt !== receipt) {
      delete updated.linkedReceipt;
      updated.linkedReceipts = ids;
    }
    state.projectDetails[project.id] = updated;
    recordAudit(
      ctx,
      "project.update",
      "project",
      project.id,
      before,
      makeAdminProject(project, updated),
    );
  }
}

function nextId(items: readonly { id: string }[], prefix: string): string {
  const year = new Date().toLocaleString("en-CA", { timeZone: "Asia/Manila", year: "numeric" });
  const sequence =
    items.reduce((max, item) => {
      const match = new RegExp(`^${prefix}-${year}-(\\d+)$`).exec(item.id);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0) + 1;
  return `${prefix}-${year}-${String(sequence).padStart(3, "0")}`;
}

function fixtureTermOpeningCents(termId: string): number {
  for (const publication of PUBLIC_BOARD_FIXTURE.publications) {
    if (publication.termId !== termId) continue;
    const funds = (publication as { funds?: { openingCents?: unknown } }).funds;
    if (
      typeof funds?.openingCents === "number" &&
      Number.isInteger(funds.openingCents) &&
      funds.openingCents >= 0
    ) {
      return funds.openingCents;
    }
  }
  return 0;
}

function sandboxPublishedExpenses(state: SandboxState, termId: string): readonly TermExpense[] {
  const fixture = PUBLIC_BOARD_FIXTURE.publications.find((item) => item.termId === termId);
  const published = new Map(
    fixture?.expenses
      .filter((expense) => !sandboxFixtureRowDeleted(termId, "expense", expense.receipt))
      .map((expense) => [expense.receipt, expense]),
  );
  const activeTermId = state.termData?.activeTermId ?? CURRENT_TERM_ID;
  const expenses =
    termId === activeTermId ? state.expenses : (state.termData?.byTerm[termId]?.expenses ?? []);
  for (const expense of expenses) {
    if (expense.status === "Voided") published.delete(expense.receipt);
    if (expense.status === "Published") {
      published.set(expense.receipt, {
        termId,
        receipt: expense.receipt,
        amountCents: expense.amountCents,
        description: expense.description,
        category: expense.category,
        transacted: formatPublicDate(expense.transactedOn),
        posted: expense.postedOn ? formatPublicDate(expense.postedOn) : "",
        status: "Published",
        ...(expense.filePath ? { filePath: expense.filePath } : {}),
      });
    }
  }
  return [...published.values()];
}

function sandboxFundsValues(state: SandboxState, term: AdminTerm): PublicFundsEdit {
  const edited = state.publicFunds?.[term.id];
  const fixture = PUBLIC_BOARD_FIXTURE.publications.find((item) => item.termId === term.id)?.funds;
  const termVersion = term.updatedAt;
  if (!termVersion) throw new Error("The academic term version could not be read.");
  return {
    termId: term.id,
    updatedAt: edited && edited.updatedAt > termVersion ? edited.updatedAt : termVersion,
    openingCents: term.openingCents,
    inflowCents: edited?.inflowCents ?? fixture?.inflowCents ?? 0,
    committedCents: edited?.committedCents ?? fixture?.committedCents ?? 0,
    spentOverrideCents: edited?.spentOverrideCents ?? null,
    spentNote: edited?.spentNote ?? null,
  };
}

function sandboxFunds(state: SandboxState, term: AdminTerm): PublicFundsEditor {
  return {
    ...sandboxFundsValues(state, term),
    publishedSpentCents: sandboxPublishedExpenses(state, term.id).reduce(
      (sum, expense) => sum + expense.amountCents,
      0,
    ),
  };
}

function makeState(): SandboxState {
  const projects = structuredClone(PROJECTS) as Project[];
  const expenses: AdminExpense[] = EXPENSES.map((expense) => ({
    receipt: expense.receipt,
    description: expense.description,
    category: expense.category,
    transactedOn: fixtureDate(expense.transacted, Number(expense.receipt.slice(3, 7))),
    postedOn: fixtureDate(expense.posted, Number(expense.receipt.slice(3, 7))),
    amountCents: expense.amountCents,
    status: "Approved",
    ...(expense.filePath ? { filePath: expense.filePath } : {}),
    voidReason: null,
    voidedAt: null,
  }));
  const records: AdminRecord[] = CURRENT_PUBLICATION.records.map((record) => ({
    id: record.id,
    title: record.title,
    type: record.type,
    docDate: fixtureDate(record.date),
    status: record.status,
    ...(record.filePath ? { filePath: record.filePath } : {}),
  }));
  const meetings: MeetingState[] = MEETINGS.map((date, index) => ({
    id: `MEET-2026-${String(index + 1).padStart(3, "0")}`,
    title: "Council meeting",
    date: fixtureDate(date),
    timeLabel: "",
    location: "",
    meetingType: "Regular",
    agenda: [],
  }));
  const attendance: AttendanceState[] = [];
  meetings.forEach((meeting, meetingIndex) => {
    OFFICERS.forEach((officer) => {
      const status = OFFICER_MEETINGS[officer.id]?.[meetingIndex];
      if (status) attendance.push({ meetingId: meeting.id, officerId: officer.id, status });
    });
  });
  const officers: AdminOfficer[] = OFFICERS.map((officer, index) => ({
    ...structuredClone(officer),
    active: true,
    sortOrder: index + 1,
  }));
  const terms: AdminTerm[] = PUBLIC_TERMS.map((term) => ({
    id: term.id,
    label: term.name,
    publicationStatus: term.publicationStatus,
    updatedAt: new Date().toISOString(),
    academicYear: term.academicYear,
    semester: term.name,
    startsOn: term.startsOn,
    endsOn: term.endsOn,
    openingCents:
      term.id === CURRENT_TERM_ID ? FUNDS.openingCents : fixtureTermOpeningCents(term.id),
    isCurrent: term.id === CURRENT_TERM_ID,
    isPublished: term.publicationStatus === "published",
  }));
  const projectDetails = Object.create(null) as Record<string, AdminProjectDetails>;
  projects.forEach((project) => {
    projectDetails[project.id] = adminDetails(project);
  });
  const messageNotes = Object.create(null) as Record<string, string[]>;
  MESSAGES.forEach((message) => {
    messageNotes[message.id] = [];
  });

  return {
    events: seedEvents(),
    messages: [...structuredClone(MESSAGES)],
    messageNotes,
    projects,
    projectDetails,
    expenses,
    records,
    meetings,
    attendance,
    officers,
    settings: structuredClone(DEFAULT_SITE_SETTINGS),
    terms,
    adminSettings: { allowCorrections: false },
    audit: [],
    version: SANDBOX_SCHEMA_VERSION,
  };
}

function getState(): SandboxState {
  const sandboxGlobal = globalThis as SandboxGlobal;
  // Rebuild when hot reload keeps a state object created by an older store shape.
  if (sandboxGlobal.__fteAdminSandbox?.version !== SANDBOX_SCHEMA_VERSION) {
    sandboxGlobal.__fteAdminSandboxVersions = { versions: new Map(), sequence: 0 };
    sandboxGlobal.__fteAdminSandbox = makeState();
    // M3: every seeded entity gets a version up front so the first
    // correction already carries a real expectedUpdatedAt.
    seedEntityVersions(sandboxGlobal.__fteAdminSandbox);
  }
  // Extend hot-reloaded state without resetting another lane's drafts.
  sandboxGlobal.__fteAdminSandbox.events ??= seedEvents();
  return sandboxGlobal.__fteAdminSandbox;
}

function seedEvents(): AdminEvent[] {
  return [...CURRENT_EVENTS, ...HISTORICAL_EVENTS].map((event) => ({
    ...structuredClone(event),
    images: [...eventImages(event)],
    published: true,
    updatedAt: bumpEntityVersion("event", event.id),
  }));
}

function stampEvent(event: AdminEvent): AdminEvent {
  return {
    ...structuredClone(event),
    updatedAt: readEntityVersion("event", event.id) ?? bumpEntityVersion("event", event.id),
  };
}

// M3: seed a fresh version for every correctable entity. Overwrites any
// stale entry so a state reset always pairs with fresh versions.
function seedEntityVersions(state: SandboxState): void {
  for (const expense of state.expenses) bumpEntityVersion("expense", expense.receipt);
  for (const record of state.records) bumpEntityVersion("record", record.id);
  for (const meeting of state.meetings) bumpEntityVersion("meeting", meeting.id);
  for (const message of state.messages) bumpEntityVersion("message", message.id);
  for (const project of state.projects) bumpEntityVersion("project", project.id);
  for (const officer of state.officers) bumpEntityVersion("officer", officer.id);
}

// Lane DAL4 item 3: audit ids are time-ordered (`at#sequence`), so the
// (occurred_at, id) history ordering — and every page cursor built on it —
// keeps true recency even when several writes share one millisecond.
let auditSequence = 0;

function recordAudit(
  ctx: MutationCtx,
  action: string,
  entityType: string,
  entityId: string | null,
  before: unknown,
  after: unknown,
  bumpVersion = true,
): void {
  const reason = typeof ctx.reason === "string" && ctx.reason.trim() ? ctx.reason.trim() : null;
  const snapshot = after ?? before;
  const documentTermId =
    action.startsWith("document.") &&
    snapshot &&
    typeof snapshot === "object" &&
    "term_id" in snapshot &&
    typeof snapshot.term_id === "string"
      ? snapshot.term_id
      : undefined;
  const occurredAt = new Date().toISOString();
  auditSequence += 1;
  getState().audit.push({
    id: `${occurredAt}#${String(auditSequence).padStart(6, "0")}`,
    occurredAt,
    actor: ctx.actor,
    action,
    entityType,
    entityId,
    termId:
      documentTermId ??
      ([
        "project",
        "expense",
        "finance_documents",
        "official_record",
        "meeting",
        "meeting_attendance",
        "officer",
      ].includes(entityType)
        ? (getState().termData?.activeTermId ?? CURRENT_TERM_ID)
        : undefined),
    before: structuredClone(before),
    after: structuredClone(after),
    requestId:
      typeof ctx.requestId === "string" && ctx.requestId.trim()
        ? Array.from(ctx.requestId.replace(/\p{Cc}/gu, ""))
            .slice(0, 254)
            .join("")
        : "",
    reason,
  });
  const versionKind =
    entityType === "expense"
      ? "expense"
      : entityType === "official_record"
        ? "record"
        : entityType === "meeting" ||
            entityType === "message" ||
            entityType === "project" ||
            entityType === "officer" ||
            entityType === "event"
          ? entityType
          : null;
  if (bumpVersion && versionKind && entityId) bumpEntityVersion(versionKind, entityId);
}

function validationFailure(message: string, fieldErrors: Record<string, string>) {
  return fail("invalid_input", message, fieldErrors);
}

// DAL3c #05 optimistic-concurrency versions. Entities carry no updatedAt
// column, so the store tracks one ISO version per correctable item,
// bumped on every successful correct/delete. Callers pass the version
// they rendered as ctx.expectedUpdatedAt; a mismatch fails conflict.
function entityVersionState() {
  // Next can evaluate separate route/action copies of this module. Versions
  // must share the same lifetime as the global sandbox records they protect.
  const sandboxGlobal = globalThis as SandboxGlobal;
  return (sandboxGlobal.__fteAdminSandboxVersions ??= { versions: new Map(), sequence: 0 });
}

function versionKey(kind: string, id: string): string {
  if (["expense", "record", "meeting", "project", "officer"].includes(kind)) {
    const state = (globalThis as SandboxGlobal).__fteAdminSandbox;
    const termId = state ? currentSandboxTerm(state).id : CURRENT_TERM_ID;
    return `${termId}:${kind}:${id}`;
  }
  return `${kind}:${id}`;
}

export function readEntityVersion(kind: string, id: string): string | null {
  return entityVersionState().versions.get(versionKey(kind, id)) ?? null;
}

function checkExpectedVersion(
  kind: string,
  id: string,
  ctx: MutationCtx,
): ReturnType<typeof fail> | null {
  // Lane DAL2 item V4: "" counts as missing, so a blank stamp can never
  // compare its way into a silent overwrite.
  const expected = normalizeExpectedUpdatedAt(ctx.expectedUpdatedAt);
  if (expected === undefined) return null;
  const current = entityVersionState().versions.get(versionKey(kind, id));
  if (current !== undefined && current !== expected) {
    return fail("conflict", "Someone changed this item. Reload and review.");
  }
  return null;
}

// Lane DAL2 items R3/E1/V4: every compare-and-swap write requires the
// version the writer rendered. A missing stamp fails invalid_input so the
// caller reloads instead of overwriting blind.
function missingVersionFailure(): ReturnType<typeof fail> {
  return validationFailure("This item changed. Reload and review before saving.", {
    version: "Reload and review before saving.",
  });
}

function requireVersion(ctx: MutationCtx): ReturnType<typeof fail> | null {
  if (normalizeExpectedUpdatedAt(ctx.expectedUpdatedAt) === undefined) {
    return missingVersionFailure();
  }
  // A stamp neither store could ever mint fails here as invalid_input,
  // matching how the live store rejects it before building a PostgREST
  // predicate so both stores agree on the error code for the same input.
  if (!isEntityVersionStamp(ctx.expectedUpdatedAt)) {
    return missingVersionFailure();
  }
  return null;
}

// Records and expenses expose the CAS stamp on every DTO so callers can send
// it back on write. Views attach the live stamp; stored state never persists a
// stale one.
function omitStamp<T extends { updatedAt?: string }>(value: T): Omit<T, "updatedAt"> {
  const clone = structuredClone(value);
  delete clone.updatedAt;
  return clone;
}

function stampRecord(record: AdminRecord): AdminRecord {
  const version = readEntityVersion("record", record.id) ?? bumpEntityVersion("record", record.id);
  return { ...omitStamp(record), updatedAt: version };
}

function stampExpense(expense: AdminExpense): AdminExpense {
  const version =
    readEntityVersion("expense", expense.receipt) ?? bumpEntityVersion("expense", expense.receipt);
  return { ...omitStamp(expense), updatedAt: version };
}

function stampMeetingView(view: AdminMeeting): AdminMeeting {
  const version = readEntityVersion("meeting", view.id) ?? bumpEntityVersion("meeting", view.id);
  return { ...omitStamp(view), updatedAt: version };
}

function stampOfficer(officer: AdminOfficer): AdminOfficer {
  const version =
    readEntityVersion("officer", officer.id) ?? bumpEntityVersion("officer", officer.id);
  return { ...omitStamp(officer), sortOrder: officer.sortOrder ?? 0, updatedAt: version };
}

// Lane DAL4 item 2: messages expose the CAS stamp on every DTO so the page
// can send it back. Views attach the live stamp; stored state never persists
// a stale one.
function stampMessage(message: Message, notes: readonly string[]): AdminMessage {
  const version =
    readEntityVersion("message", message.id) ?? bumpEntityVersion("message", message.id);
  return { ...structuredClone(message), internalNotes: [...notes], updatedAt: version };
}

function bumpEntityVersion(kind: string, id: string): string {
  const state = entityVersionState();
  state.sequence += 1;
  const next = `${new Date().toISOString()}#${state.sequence}`;
  state.versions.set(versionKey(kind, id), next);
  return next;
}

export function __resetEntityVersionsForTests(): void {
  const state = entityVersionState();
  state.versions.clear();
  state.sequence = 0;
  // M3: re-seed from the current state so versions always exist after reset.
  try {
    seedEntityVersions(getState());
  } catch {
    // State may be uninitialized in unit contexts; versions seed on getState.
  }
}

function clearEntityVersion(kind: string, id: string): void {
  entityVersionState().versions.delete(versionKey(kind, id));
}

/** Display date for public submissions, matching the fixture style. */
function feedbackDisplayDate(now: Date = new Date()): string {
  const day = now.getDate();
  const month =
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][
      now.getMonth()
    ] ?? "Jan";
  const year = now.getFullYear();
  let hours = now.getHours();
  const minutes = String(now.getMinutes()).padStart(2, "0");
  const suffix = hours >= 12 ? "PM" : "AM";
  hours = hours % 12;
  if (hours === 0) hours = 12;
  return `${day} ${month} ${year}, ${hours}:${minutes} ${suffix}`;
}

function uniqueSlug(
  name: string,
  requested: string | undefined,
  projects: readonly Project[],
  exceptId?: string,
): string {
  const base =
    requested ??
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
      .replace(/-+$/g, "");
  let suffix = 1;
  while (true) {
    const ending = suffix === 1 ? "" : `-${suffix}`;
    const stem = base.slice(0, Math.max(1, 60 - ending.length)).replace(/-+$/g, "");
    const candidate = `${stem}${ending}`;
    if (!projects.some((project) => project.id !== exceptId && project.slug === candidate))
      return candidate;
    suffix += 1;
  }
}

function findProject(state: SandboxState, id: string): Project | undefined {
  return state.projects.find((project) => project.id === id);
}

function makeMeetingView(state: SandboxState, meeting: MeetingState): AdminMeeting {
  const view: AdminMeeting = {
    ...structuredClone(meeting),
    status: meetingStatus(meeting.date),
    attendance: state.officers.map((officer) => {
      const row = state.attendance.find(
        (entry) => entry.meetingId === meeting.id && entry.officerId === officer.id,
      );
      return { officerId: officer.id, name: officer.name, status: row?.status ?? "Not recorded" };
    }),
  };
  return stampMeetingView(view);
}

function officerStats(state: SandboxState): AdminOfficer[] {
  return [...state.officers].sort(compareOfficerPublicOrder).map((officer) => {
    const statuses = state.attendance
      .filter((entry) => entry.officerId === officer.id)
      .map((entry) => entry.status);
    const present = statuses.filter((status) => status === "Present").length;
    const late = statuses.filter((status) => status === "Late").length;
    const excused = statuses.filter((status) => status === "Excused").length;
    const unexcused = statuses.filter((status) => status === "Unexcused").length;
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

export function publicSandboxOfficers(termId: string): readonly AdminOfficer[] | undefined {
  const state = getCurrentTermState();
  const term = state.terms.find(
    (row) => row.id === termId && row.publicationStatus === "published",
  );
  if (!term) return undefined;
  const officers =
    term.id === state.termData?.activeTermId
      ? state.officers
      : state.termData?.byTerm[term.id]?.officers;
  return (
    officers &&
    structuredClone(officers.filter((row) => row.active).sort(compareOfficerPublicOrder))
  );
}

function sandboxOptionValues(key: OptionListKey, id?: string): string[] {
  const state = getCurrentTermState();
  const current =
    key === "financeCategories"
      ? state.expenses.find((row) => row.receipt === id)?.category
      : key === "documentTypes"
        ? state.records.find((row) => row.id === id)?.type
        : state.meetings.find((row) => row.id === id)?.meetingType;
  return optionValues(state.settings, key, current);
}

export class SandboxAdminStore implements AdminStore {
  readonly mode = "sandbox" as const;

  async listMessages(): Promise<readonly AdminMessage[]> {
    const state = getState();
    return state.messages.map((message) =>
      stampMessage(message, state.messageNotes[message.id] ?? []),
    );
  }

  async setMessageStatus(id: string, status: MessageStatus, ctx: MutationCtx) {
    const checkedId = parseId(id);
    if (!checkedId.ok) return validationFailure("Message ID is invalid.", checkedId.fieldErrors);
    const checkedStatus = parseMessageStatus(status);
    if (!checkedStatus.ok)
      return validationFailure(
        "Status must be New, In review or Resolved.",
        checkedStatus.fieldErrors,
      );
    const state = getState();
    const index = state.messages.findIndex((message) => message.id === checkedId.value);
    if (index < 0) return fail("not_found", "Message was not found.");
    const current = state.messages[index];
    if (!current) return fail("not_found", "Message was not found.");
    // Lane DAL4 item 1: the locked transition table is enforced here, not in
    // the UI. Existence is checked first so unknown ids stay not_found; the
    // version gates follow the same order as records and expenses.
    const transitionError = messageTransitionError(current.status, checkedStatus.value);
    if (transitionError) return fail("conflict", transitionError);
    const versionGate = requireVersion(ctx);
    if (versionGate) return versionGate;
    const conflict = checkExpectedVersion("message", checkedId.value, ctx);
    if (conflict) return conflict;
    const before = structuredClone(current);
    // The audit reason column contract is 500 characters (the live check
    // constraint rejects longer). Validate before mutating so the sandbox
    // accepts exactly what live accepts.
    const auditReason =
      typeof ctx.reason === "string" && ctx.reason.trim() ? ctx.reason.trim() : undefined;
    if (auditReason !== undefined && Array.from(auditReason).length > REASON_MAX_LENGTH) {
      return validationFailure("Reason must be at most 500 characters.", {
        reason: "Keep the reason under 500 characters.",
      });
    }
    const updated: Message = { ...current, status: checkedStatus.value };
    state.messages[index] = updated;
    recordAudit(
      auditReason === undefined ? ctx : { ...ctx, reason: auditReason },
      "message.status",
      "message",
      updated.id,
      before,
      updated,
    );
    return ok(this.mode, stampMessage(updated, state.messageNotes[updated.id] ?? []));
  }

  async addMessageNote(id: string, note: string, ctx: MutationCtx) {
    // Notes append without a compare-and-swap (they carry no
    // expectedUpdatedAt), yet recordAudit bumps the message version. Callers
    // must adopt the updatedAt returned here before the next status write, or
    // their rendered stamp is stale and the write conflicts. Documented on
    // addMessageNoteAction.
    const checkedId = parseId(id);
    if (!checkedId.ok) return validationFailure("Message ID is invalid.", checkedId.fieldErrors);
    const checkedNote = parseMessageNote(note);
    if (!checkedNote.ok)
      return validationFailure("Message note is invalid.", checkedNote.fieldErrors);
    const state = getState();
    const message = state.messages.find((entry) => entry.id === checkedId.value);
    if (!message) return fail("not_found", "Message was not found.");
    const notes = state.messageNotes[message.id] ?? [];
    if (notes.length >= MESSAGE_NOTE_LIMIT) return fail("conflict", MESSAGE_NOTE_LIMIT_MESSAGE);
    const before = { ...structuredClone(message), internalNotes: [...notes] };
    const updatedNotes = [...notes, checkedNote.value];
    state.messageNotes[message.id] = updatedNotes;
    const after = { ...structuredClone(message), internalNotes: [...updatedNotes] };
    recordAudit(ctx, "message.note", "message", message.id, before, after);
    // recordAudit bumps the message version, so stamp only the returned view.
    return ok(this.mode, stampMessage(message, updatedNotes));
  }

  async submitFeedback(input: FeedbackInput) {
    const checked = parseFeedbackInput(input);
    if (!checked.ok) return validationFailure("Feedback is invalid.", checked.fieldErrors);
    const state = getState();
    const created: Message = {
      id: `FB-${randomUUID().slice(0, 8).toUpperCase()}`,
      sender: checked.value.name ? checked.value.name : "Anonymous",
      topic: checked.value.topic,
      message: checked.value.message,
      status: "New",
      date: feedbackDisplayDate(),
    };
    state.messages.unshift(created);
    if (checked.value.email) recordFeedbackContact(created.id, checked.value.email);
    recordAudit(
      { actor: "public website", requestId: randomUUID() },
      "message.create",
      "message",
      created.id,
      null,
      created,
    );
    return ok(this.mode, structuredClone(created));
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
    const cleanId =
      typeof entityId === "string" && entityId.trim() ? entityId.trim().slice(0, 128) : null;
    // Lane DAL4: an out-of-band audit append (a reply, for instance) does NOT
    // change any row, so it must not move the entity's compare-and-swap
    // version. The live store appends straight to admin_audit_log with no
    // covered-table trigger, so it never bumps either. Skipping the bump here
    // keeps a rendered message version valid across a reply, exactly as live.
    recordAudit(ctx, cleanAction, cleanType, cleanId, before, after, false);
  }

  async listEvents(termId?: string): Promise<readonly AdminEvent[]> {
    return getState()
      .events.filter((event) => !termId || event.termId === termId)
      .map(stampEvent)
      .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  }

  async listPublicEvents(termId: string): Promise<readonly AdminEvent[]> {
    const state = getState();
    if (
      !state.terms.some(
        (term) =>
          term.id === termId &&
          (term.publicationStatus === "published" ||
            (term.publicationStatus === undefined && term.isPublished)),
      )
    )
      return [];
    return (await this.listEvents(termId)).filter((event) => event.published);
  }

  async getAdminEvent(id: string): Promise<AdminEvent | null> {
    const event = getState().events.find((event) => event.id === id);
    return event ? stampEvent(event) : null;
  }

  async createEvent(input: CreateEventInput, ctx: MutationCtx): Promise<AdminResult<AdminEvent>> {
    const checked = parseCreateEvent(input);
    if (!checked.ok) return validationFailure("Event input is invalid.", checked.fieldErrors);
    const state = getState();
    const term = state.terms.find((term) => term.id === checked.value.termId);
    if (!term)
      return validationFailure("Term is unavailable.", { termId: "Choose an existing term." });
    if (checked.value.date < term.startsOn || checked.value.date > term.endsOn)
      return validationFailure("Choose a date within this term.", {
        date: "Use a date between the term start and end.",
      });
    if (
      state.events.some(
        (event) => event.termId === checked.value.termId && event.slug === checked.value.slug,
      )
    )
      return fail("conflict", "That web address is already in use in this term.", {
        slug: "Choose a different web address.",
      });
    const id = `EVT-${randomUUID()}`;
    const event: AdminEvent = {
      ...checked.value,
      ...eventCover(checked.value.images),
      id,
      published: false,
      updatedAt: bumpEntityVersion("event", id),
    };
    state.events.unshift(event);
    recordAudit(ctx, "event.create", "event", id, null, event);
    return ok(this.mode, stampEvent(event));
  }

  async updateEvent(
    id: string,
    patch: EventPatch,
    ctx: MutationCtx,
  ): Promise<AdminResult<AdminEvent>> {
    const checked = parseEventPatch(patch);
    if (!checked.ok) return validationFailure("Event input is invalid.", checked.fieldErrors);
    const current = await this.getAdminEvent(id);
    if (!current) return fail("not_found", "Event was not found.");
    const gate = requireVersion(ctx) ?? checkExpectedVersion("event", id, ctx);
    if (gate) return gate;
    if (current.published) {
      if (!getState().adminSettings.allowCorrections)
        return fail("forbidden", "Enable corrections before changing a published event.");
      const reason = parseReasonText(ctx.reason);
      if (!reason.ok)
        return validationFailure("A correction reason is required.", reason.fieldErrors);
    }
    if (
      checked.value.slug &&
      getState().events.some(
        (event) =>
          event.id !== id && event.termId === current.termId && event.slug === checked.value.slug,
      )
    )
      return fail("conflict", "That web address is already in use in this term.", {
        slug: "Choose a different web address.",
      });
    const updated = {
      ...current,
      ...checked.value,
      ...eventCover(checked.value.images ?? current.images),
    };
    const term = getState().terms.find((term) => term.id === current.termId);
    if (!term || updated.date < term.startsOn || updated.date > term.endsOn)
      return validationFailure("Choose a date within this term.", {
        date: "Use a date between the term start and end.",
      });
    getState().events[getState().events.findIndex((event) => event.id === id)] = updated;
    recordAudit(
      ctx,
      current.published ? "event.correct" : "event.update",
      "event",
      id,
      current,
      updated,
    );
    return ok(this.mode, stampEvent(updated));
  }

  async setEventPublished(
    id: string,
    published: boolean,
    ctx: MutationCtx,
  ): Promise<AdminResult<AdminEvent>> {
    if (typeof published !== "boolean")
      return validationFailure("Choose a publication status.", {
        published: "Choose Draft or Published.",
      });
    const current = await this.getAdminEvent(id);
    if (!current) return fail("not_found", "Event was not found.");
    const gate = requireVersion(ctx) ?? checkExpectedVersion("event", id, ctx);
    if (gate) return gate;
    if (current.published === published)
      return fail("conflict", "The event already has this publication status.");
    if (published) {
      const term = getState().terms.find((term) => term.id === current.termId);
      if (!term || current.date < term.startsOn || current.date > term.endsOn)
        return validationFailure("Choose a date within this term.", {
          date: "Use a date between the term start and end.",
        });
    }
    if (!published) {
      const reason = parseReasonText(ctx.reason);
      if (!reason.ok)
        return validationFailure("An unpublish reason is required.", reason.fieldErrors);
    }
    const updated = { ...current, published };
    getState().events[getState().events.findIndex((event) => event.id === id)] = updated;
    recordAudit(
      ctx,
      published ? "event.publish" : "event.unpublish",
      "event",
      id,
      current,
      updated,
    );
    return ok(this.mode, stampEvent(updated));
  }

  async deleteEvent(id: string, ctx: MutationCtx): Promise<AdminResult<{ id: string }>> {
    const { unlinkPublicAttendanceEvent } = await import("@/server/event-attendance/store");
    const reason = parseReasonText(ctx.reason);
    if (!reason.ok) return validationFailure("A deletion reason is required.", reason.fieldErrors);
    const current = await this.getAdminEvent(id);
    if (!current) return fail("not_found", "Event was not found.");
    const gate = requireVersion(ctx) ?? checkExpectedVersion("event", id, ctx);
    if (gate) return gate;
    if (current.published) return fail("conflict", "Unpublish this event before deleting it.");
    unlinkPublicAttendanceEvent(id);
    getState().events = getState().events.filter((event) => event.id !== id);
    recordAudit({ ...ctx, reason: reason.value }, "event.delete", "event", id, current, null);
    return ok(this.mode, { id });
  }

  async listProjects(): Promise<readonly (Project & { updatedAt?: string })[]> {
    const state = getCurrentTermState();
    return state.projects.map((project) => {
      const storedDetails = state.projectDetails[project.id];
      const details =
        storedDetails && Object.keys(storedDetails).length > 0
          ? normalizePublicProjectDetails(storedDetails)
          : undefined;
      return {
        ...structuredClone(project),
        ...(details ? { details: structuredClone(details) } : {}),
        updatedAt:
          readEntityVersion("project", project.id) ?? bumpEntityVersion("project", project.id),
      };
    });
  }

  async getProject(slug: string): Promise<Project | null> {
    const project = getCurrentTermState().projects.find((entry) => entry.slug === slug);
    return project ? structuredClone(project) : null;
  }

  async getAdminProject(slug: string): Promise<AdminProject | null> {
    const state = getCurrentTermState();
    const project = state.projects.find((entry) => entry.slug === slug);
    if (!project) return null;
    return makeAdminProject(project, state.projectDetails[project.id] ?? {});
  }

  async createProject(input: CreateProjectInput, ctx: MutationCtx) {
    const checked = parseCreateProject(input);
    if (!checked.ok) return validationFailure("Project input is invalid.", checked.fieldErrors);
    const state = getCurrentTermState();
    const termId = state.termData?.activeTermId ?? CURRENT_TERM_ID;
    if (creationTermConflict(ctx, termId))
      return fail(
        "conflict",
        "The academic term changed. Check Projects before starting another draft.",
      );
    const prefix = /^project:[0-9a-f-]{36}:/.exec(ctx.requestId)?.[0];
    if (prefix) {
      const prior = state.audit.find(
        (entry) => entry.action === "project.create" && entry.requestId.startsWith(prefix),
      );
      if (prior) {
        const current = prior.entityId && findProject(state, prior.entityId);
        const latest = state.audit.findLast(
          (entry) => entry.action === "project.create" && entry.entityId === prior.entityId,
        );
        if (
          !current ||
          latest !== prior ||
          prior.requestId !== ctx.requestId ||
          prior.actor !== ctx.actor ||
          prior.termId !== termId
        )
          return fail(
            "conflict",
            "This request already created a project. Check Projects before starting another draft.",
          );
        return ok(this.mode, makeAdminProject(current, state.projectDetails[current.id] ?? {}));
      }
    }
    const slug = uniqueSlug(checked.value.name, checked.value.slug, state.projects);
    const year = new Date().toLocaleString("en-CA", { timeZone: "Asia/Manila", year: "numeric" });
    const next =
      allTermItems(state, "projects").reduce((max, project) => {
        const match = new RegExp(`^PROJ-${year}-(\\d+)$`).exec(project.id);
        return match ? Math.max(max, Number(match[1])) : max;
      }, 0) + 1;
    if (next > 999) return fail("conflict", "The project ID sequence is full for this year.");
    const project: Project = {
      id: `PROJ-${year}-${String(next).padStart(3, "0")}`,
      slug,
      name: checked.value.name,
      status: checked.value.status,
      published: checked.value.published,
      summary: checked.value.summary,
    };
    const adminProject = makeAdminProject(project, {});
    state.projects.push(project);
    state.projectDetails[project.id] = {};
    recordAudit(ctx, "project.create", "project", project.id, null, adminProject);
    // Rebuild after the audit bump so the returned stamp matches the stored version.
    return ok(this.mode, makeAdminProject(project, state.projectDetails[project.id] ?? {}));
  }

  async updateProject(id: string, patch: ProjectPatch, ctx: MutationCtx) {
    const checkedId = parseId(id, 128);
    if (!checkedId.ok) return validationFailure("Project ID is invalid.", checkedId.fieldErrors);
    const checked = parseProjectPatch(patch);
    if (!checked.ok) return validationFailure("Project input is invalid.", checked.fieldErrors);
    const state = getCurrentTermState();
    const current = findProject(state, checkedId.value);
    if (!current) return fail("not_found", "Project was not found.");
    // Lane DAL2 item V4: direct project edits carry the rendered version.
    const versionGate = requireVersion(ctx);
    if (versionGate) return versionGate;
    const conflict = checkExpectedVersion("project", checkedId.value, ctx);
    if (conflict) return conflict;
    const currentDetails = state.projectDetails[current.id] ?? {};
    const before = makeAdminProject(current, currentDetails);
    const { name, slug, status, summary, published, linkedReceipts, ...detailsPatch } =
      checked.value;
    const nextSlug = slug
      ? uniqueSlug(name ?? current.name, slug, state.projects, current.id)
      : current.slug;
    const updated: Project = {
      ...current,
      ...(name !== undefined ? { name } : {}),
      ...(slug !== undefined ? { slug: nextSlug } : {}),
      ...(status !== undefined ? { status } : {}),
      ...(summary !== undefined ? { summary } : {}),
      ...(published !== undefined ? { published } : {}),
    };
    if (current.published && resolveProjectDetailsPublic(current.status, current.detailsPublic)) {
      const requestedDetails = {
        ...currentDetails,
        ...detailsPatch,
        ...(linkedReceipts !== undefined ? { linkedReceipts } : {}),
      };
      if (
        isDeepStrictEqual(current, updated) &&
        isDeepStrictEqual(currentDetails, requestedDetails)
      )
        return ok(this.mode, before);
      return fail("forbidden", "Use Correct to change public project details with a reason.");
    }
    const receiptUpdate = projectReceiptUpdate(state, current, linkedReceipts);
    if (!receiptUpdate.ok) return receiptUpdate;
    const details: AdminProjectDetails = {
      ...currentDetails,
      ...detailsPatch,
      ...receiptUpdate.data,
    };
    delete details.linkedReceipt;
    state.projects[state.projects.indexOf(current)] = updated;
    state.projectDetails[current.id] = details;
    recordAudit(
      ctx,
      "project.update",
      "project",
      updated.id,
      before,
      makeAdminProject(updated, details),
    );
    // Rebuild after the audit bump so the returned stamp matches the stored version.
    return ok(this.mode, makeAdminProject(updated, state.projectDetails[current.id] ?? {}));
  }

  async updateProjectVisibility(
    id: string,
    input: { detailsPublic?: boolean; cardMetaPublic?: boolean },
    ctx: MutationCtx,
  ) {
    if (!isProjectVisibilityVersion(ctx.expectedUpdatedAt)) return missingVersionFailure();
    const checkedId = parseId(id, 128);
    if (!checkedId.ok) return validationFailure("Project ID is invalid.", checkedId.fieldErrors);
    const checked = parseVisibilityInput({ id: checkedId.value, ...input });
    if (!checked.ok)
      return validationFailure("Project visibility input is invalid.", checked.fieldErrors);
    const state = getCurrentTermState();
    const index = state.projects.findIndex((project) => project.id === checked.value.id);
    if (index < 0) return fail("not_found", "Project was not found.");
    const current = state.projects[index];
    if (!current) return fail("not_found", "Project was not found.");
    if (readEntityVersion("project", current.id) !== ctx.expectedUpdatedAt) {
      return fail("conflict", "Someone changed this item. Reload and review.");
    }
    const turningOff =
      (typeof checked.value.detailsPublic === "boolean" &&
        checked.value.detailsPublic === false &&
        current.detailsPublic !== false) ||
      (typeof checked.value.cardMetaPublic === "boolean" &&
        checked.value.cardMetaPublic === false &&
        current.cardMetaPublic !== false);
    if (turningOff) {
      const reason = parseReasonText(ctx.reason);
      if (!reason.ok)
        return validationFailure(
          "A reason is required to hide public details.",
          reason.fieldErrors,
        );
    }
    const before = structuredClone(current);
    const updated: Project = {
      ...current,
      ...(typeof checked.value.detailsPublic === "boolean"
        ? { detailsPublic: checked.value.detailsPublic }
        : {}),
      ...(typeof checked.value.cardMetaPublic === "boolean"
        ? { cardMetaPublic: checked.value.cardMetaPublic }
        : {}),
    };
    state.projects[index] = updated;
    recordAudit(ctx, "project.visibility", "project", updated.id, before, updated);
    return ok(this.mode, {
      ...structuredClone(updated),
      updatedAt: readEntityVersion("project", updated.id) ?? undefined,
    });
  }

  async checkExpenseCreation(ctx: ExpenseCreationCtx) {
    const state = getCurrentTermState();
    const entries = state.audit.filter(
      (entry) => entry.action === "expense.create" && entry.requestId === ctx.requestId,
    );
    if (!entries.length) return ok(this.mode, null);
    const [entry] = entries;
    const original = entry?.after;
    if (
      entries.length !== 1 ||
      !entry ||
      entry.actor !== ctx.actor ||
      entry.termId !== ctx.expectedTermId ||
      !original ||
      typeof original !== "object" ||
      !("receipt" in original) ||
      typeof original.receipt !== "string" ||
      entry.entityId !== original.receipt ||
      !sandboxTermEntities(state, ctx.expectedTermId)?.expenses.some(
        (row) => row.receipt === original.receipt && isDeepStrictEqual(row, original),
      )
    )
      return expenseCreationConflict();
    return ok(this.mode, { receipt: original.receipt });
  }

  async getExpenseByReceipt(termId: string, receipt: string) {
    const rows = await this.listExpenses(true, termId);
    return rows.find((row) => row.receipt === receipt) ?? null;
  }

  async listExpenses(includeVoided = true, termId?: string): Promise<readonly AdminExpense[]> {
    const term = termId === undefined ? undefined : getState().terms.find((t) => t.id === termId);
    if (termId !== undefined && !term) throw new Error("The academic term could not be read.");
    const expenses = getCurrentTermState(term).expenses;
    const visible = includeVoided
      ? expenses
      : expenses.filter((expense) => expense.status !== "Voided");
    return visible.map((expense) => stampExpense(expense));
  }

  async getFundsSummary(termId?: string): Promise<AdminFundsSummary> {
    const current =
      termId === undefined
        ? currentSandboxTerm(getState())
        : getState().terms.find((t) => t.id === termId);
    if (!current) throw new Error("The academic term could not be read.");
    const state = getCurrentTermState(current);
    const openingCents = current.openingCents;
    const { inflowCents, committedCents } = sandboxFundsValues(state, current);
    const spentCents = state.expenses.reduce(
      (total, expense) => total + (expense.status === "Voided" ? 0 : expense.amountCents),
      0,
    );
    return {
      currency: "PHP",
      openingCents,
      inflowCents,
      spentCents,
      committedCents,
      availableCents: publicAvailableCents(openingCents, inflowCents, spentCents, committedCents),
    };
  }

  listPublishedExpensesForPublic(termId: string): readonly TermExpense[] {
    return sandboxPublishedExpenses(getState(), termId);
  }

  async getPublicFunds(termId: string): Promise<PublicFundsEditor> {
    const state = getState();
    const term = state.terms.find((item) => item.id === termId);
    if (!term) throw new Error("The academic term could not be read.");
    return sandboxFunds(state, term);
  }

  async setPublicFunds(input: PublicFundsEdit, ctx: MutationCtx) {
    const fieldErrors = publicFundsInputErrors(input);
    if (Object.keys(fieldErrors).length)
      return fail("invalid_input", "Check the public funds fields.", fieldErrors);
    const state = getState();
    const index = state.terms.findIndex((term) => term.id === input.termId);
    const term = state.terms[index];
    if (!term) return fail("not_found", "The academic term was not found.");
    const prior = sandboxFunds(state, term);
    if (input.updatedAt !== prior.updatedAt) return publicFundsConflict();
    const spentCents = input.spentOverrideCents ?? prior.publishedSpentCents;
    if (
      publicAvailableCents(
        input.openingCents,
        input.inflowCents,
        spentCents,
        input.committedCents,
      ) < 0
    )
      return negativePublicBalance();

    const updatedAt = new Date(Math.max(Date.now(), Date.parse(prior.updatedAt) + 1)).toISOString();
    const saved = { ...input, updatedAt, spentNote: input.spentNote?.trim() ?? null };
    state.terms[index] = { ...term, openingCents: saved.openingCents, updatedAt };
    (state.publicFunds ??= Object.create(null))[term.id] = saved;
    const result = { ...saved, publishedSpentCents: prior.publishedSpentCents };
    recordAudit(ctx, "term.update", "term", term.id, term, state.terms[index]);
    recordAudit(ctx, "term_funds.update", "term_funds", term.id, prior, result);
    return ok("sandbox", result);
  }

  async createExpense(input: CreateExpenseInput, ctx: MutationCtx) {
    const checked = parseCreateExpense(input, sandboxOptionValues("financeCategories", undefined));
    if (!checked.ok) return validationFailure("Expense input is invalid.", checked.fieldErrors);
    const state = getCurrentTermState();
    const conflict = creationTermConflict(ctx, state.termData?.activeTermId ?? CURRENT_TERM_ID);
    if (conflict) return conflict;
    if (state.expenses.some((expense) => expense.receipt === checked.value.receipt)) {
      return fail("conflict", "That receipt number is already in use.");
    }
    const expense: AdminExpense = {
      ...checked.value,
      postedOn: null,
      status: "Approved",
      voidReason: null,
      voidedAt: null,
    };
    state.expenses.unshift(expense);
    recordAudit(ctx, "expense.create", "expense", expense.receipt, null, expense);
    return ok(this.mode, stampExpense(expense));
  }

  async updateExpense(receipt: string, patch: ExpensePatch, ctx: MutationCtx) {
    const checkedReceipt = parseId(receipt, 11);
    if (!checkedReceipt.ok)
      return validationFailure("Receipt number is invalid.", checkedReceipt.fieldErrors);
    const checked = parseExpensePatch(
      patch,
      sandboxOptionValues("financeCategories", receipt),
      true,
    );
    if (!checked.ok) return validationFailure("Expense input is invalid.", checked.fieldErrors);
    const state = getCurrentTermState();
    const index = state.expenses.findIndex((expense) => expense.receipt === checkedReceipt.value);
    if (index < 0) return fail("not_found", "Expense was not found.");
    const current = state.expenses[index];
    if (!current) return fail("not_found", "Expense was not found.");
    if (current.status === "Published")
      return fail("conflict", "Published expenses can't be edited; void and re-enter instead.");
    if (current.status === "Voided") return fail("conflict", "Voided expenses can't be edited.");
    // Lane DAL2 item E1: ordinary edits carry the rendered version.
    const versionGate = requireVersion(ctx);
    if (versionGate) return versionGate;
    const conflict = checkExpectedVersion("expense", checkedReceipt.value, ctx);
    if (conflict) return conflict;
    const nextReceipt = checked.value.receipt ?? current.receipt;
    const renamed = nextReceipt !== current.receipt;
    if (renamed && current.postedOn)
      return fail("conflict", "Only draft receipt numbers can be changed.");
    if (renamed && state.expenses.some((expense) => expense.receipt === nextReceipt))
      return fail("conflict", "That receipt number is already in use.", {
        receipt: "That receipt number is already in use.",
      });
    const before = structuredClone(current);
    const updated = { ...current, ...checked.value };
    state.expenses[index] = updated;
    if (renamed) {
      const termId = state.termData?.activeTermId ?? CURRENT_TERM_ID;
      for (const entry of state.audit) {
        if (
          entry.entityType === "expense" &&
          entry.entityId === current.receipt &&
          entry.termId === termId
        )
          entry.entityId = nextReceipt;
      }
      clearEntityVersion("expense", current.receipt);
    }
    recordAudit(ctx, "expense.update", "expense", updated.receipt, before, updated);
    if (renamed || before.amountCents !== updated.amountCents)
      syncSandboxReceiptSpend(state, current.receipt, ctx, nextReceipt);
    return ok(this.mode, stampExpense(updated));
  }

  async publishExpense(receipt: string, ctx: MutationCtx) {
    const checkedReceipt = parseId(receipt, 11);
    if (!checkedReceipt.ok)
      return validationFailure("Receipt number is invalid.", checkedReceipt.fieldErrors);
    const state = getCurrentTermState();
    if (ctx.expectedTermId !== undefined && ctx.expectedTermId !== state.termData?.activeTermId)
      return fail("conflict", "The academic term changed. The expense was not published.");
    const index = state.expenses.findIndex((expense) => expense.receipt === checkedReceipt.value);
    if (index < 0) return fail("not_found", "Expense was not found.");
    const current = state.expenses[index];
    if (!current) return fail("not_found", "Expense was not found.");
    if (current.status !== "Approved")
      return fail("conflict", "Only Approved expenses can be published.");
    // Lane DAL2 item E1: publishing carries the rendered version.
    const versionGate = requireVersion(ctx);
    if (versionGate) return versionGate;
    const conflict = checkExpectedVersion("expense", checkedReceipt.value, ctx);
    if (conflict) return conflict;
    const before = structuredClone(current);
    const updated = {
      ...current,
      status: "Published" as const,
      postedOn: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }),
    };
    state.expenses[index] = updated;
    recordAudit(ctx, "expense.publish", "expense", updated.receipt, before, updated);
    return ok(this.mode, stampExpense(updated));
  }

  async voidExpense(receipt: string, reason: string, ctx: MutationCtx) {
    const checked = parseVoidExpenseInput({ receipt, reason });
    if (!checked.ok)
      return validationFailure("Expense void input is invalid.", checked.fieldErrors);
    const state = getCurrentTermState();
    const index = state.expenses.findIndex((expense) => expense.receipt === checked.value.receipt);
    if (index < 0) return fail("not_found", "Expense was not found.");
    const current = state.expenses[index];
    if (!current) return fail("not_found", "Expense was not found.");
    if (current.status === "Voided")
      return fail("conflict", "This expense has already been voided.");
    // Lane DAL2 item E1: voiding carries the rendered version. The reason
    // stays validated first so a short reason still reports the reason error.
    const versionGate = requireVersion(ctx);
    if (versionGate) return versionGate;
    const conflict = checkExpectedVersion("expense", checked.value.receipt, ctx);
    if (conflict) return conflict;
    const before = structuredClone(current);
    const updated = {
      ...current,
      status: "Voided" as const,
      voidReason: checked.value.reason,
      voidedAt: new Date().toISOString(),
    };
    state.expenses[index] = updated;
    recordAudit(
      { ...ctx, reason: checked.value.reason },
      "expense.void",
      "expense",
      updated.receipt,
      before,
      updated,
    );
    return ok(this.mode, stampExpense(updated));
  }

  async listRecords(termId?: string): Promise<readonly AdminRecord[]> {
    // Sandbox version stamps are keyed to the current term. Retry a raced page load.
    const state = getCurrentTermState();
    if (termId !== undefined && termId !== state.termData?.activeTermId)
      throw new Error("The academic term changed. Reload Records.");
    return state.records.map((record) => stampRecord(record));
  }

  // Keep lookup and insertion synchronous so two overlapping saves cannot
  // both observe an unused identity in the in-memory store.
  private recordAttempt(state: SandboxState, input: CreateRecordInput, ctx: RecordCreationCtx) {
    const entries = state.audit.filter(
      (entry) => entry.action === "record.create" && entry.entityId === ctx.creationId,
    );
    const current = sandboxTermEntities(state, ctx.expectedTermId)?.records.find(
      (row) => row.id === ctx.creationId,
    );
    if (!entries.length && !current) {
      const deleted = state.tombstones?.some(
        (row) => row.entityType === "official_record" && row.entityId === ctx.creationId,
      );
      return deleted ? recordCreationConflict() : null;
    }
    const [entry] = entries;
    const expected = { id: ctx.creationId, ...input, status: "Draft" };
    if (
      entries.length !== 1 ||
      !entry ||
      entry.actor !== ctx.actor ||
      entry.termId !== ctx.expectedTermId ||
      entry.requestId !== ctx.requestId ||
      !isDeepStrictEqual(entry.after, expected) ||
      !current ||
      !isDeepStrictEqual(current, expected)
    )
      return recordCreationConflict();
    return ok(
      this.mode,
      state.termData?.activeTermId === ctx.expectedTermId
        ? stampRecord(current)
        : structuredClone(current),
    );
  }

  async checkRecordCreation(input: CreateRecordInput, ctx: RecordCreationCtx) {
    const state = getCurrentTermState();
    const match = this.recordAttempt(state, input, ctx);
    if (match) return match;
    if (state.termData?.activeTermId !== ctx.expectedTermId)
      return fail("conflict", "The academic term changed. Check Records in the original term.");
    return ok(this.mode, null);
  }

  async createRecord(input: CreateRecordInput, ctx: MutationCtx | RecordCreationCtx) {
    const checked = parseCreateRecord(input, sandboxOptionValues("documentTypes", undefined));
    if (!checked.ok) return validationFailure("Record input is invalid.", checked.fieldErrors);
    const state = getCurrentTermState();
    const conflict = creationTermConflict(ctx, state.termData?.activeTermId ?? CURRENT_TERM_ID);
    if (conflict) return conflict;
    if ("creationId" in ctx) {
      const prior = this.recordAttempt(state, checked.value, ctx);
      if (prior) return prior;
    }
    const id = "creationId" in ctx ? ctx.creationId : nextId(allTermItems(state, "records"), "REC");
    const record: AdminRecord = { id, ...checked.value, status: "Draft" };
    state.records.unshift(record);
    recordAudit(ctx, "record.create", "official_record", id, null, record);
    return ok(this.mode, stampRecord(record));
  }

  async updateRecord(id: string, patch: RecordPatch, ctx: MutationCtx) {
    const checkedId = parseId(id, 128);
    if (!checkedId.ok) return validationFailure("Record ID is invalid.", checkedId.fieldErrors);
    const checked = parseRecordPatch(patch, sandboxOptionValues("documentTypes", id));
    if (!checked.ok) return validationFailure("Record input is invalid.", checked.fieldErrors);
    const state = getCurrentTermState();
    const index = state.records.findIndex((record) => record.id === checkedId.value);
    if (index < 0) return fail("not_found", "Record was not found.");
    const current = state.records[index];
    if (!current) return fail("not_found", "Record was not found.");
    // Lane DAL2 item R1: Published and Archived records are locked. Ordinary
    // edits to their metadata are rejected unless the call carries the
    // authorized correction context (corrections on, a valid reason, and the
    // rendered version). Locked edits belong in Correct, not Edit.
    if (
      (current.status === "Published" || current.status === "Archived") &&
      Object.keys(checked.value).length > 0
    ) {
      const correctionsOn = getCurrentTermState().adminSettings.allowCorrections;
      const reason = parseReasonText(ctx.reason);
      if (
        !correctionsOn ||
        !reason.ok ||
        normalizeExpectedUpdatedAt(ctx.expectedUpdatedAt) === undefined
      ) {
        return validationFailure(
          "Published and archived records change only through a correction with a reason.",
          { record: "Use Correct with a reason instead of Edit." },
        );
      }
      const lockedConflict = checkExpectedVersion("record", checkedId.value, ctx);
      if (lockedConflict) return lockedConflict;
      const beforeLocked = structuredClone(current);
      const corrected = { ...omitStamp(current), ...checked.value };
      state.records[index] = corrected;
      recordAudit(
        { ...ctx, reason: reason.value },
        "record.update",
        "official_record",
        corrected.id,
        beforeLocked,
        corrected,
      );
      return ok(this.mode, stampRecord(corrected));
    }
    // Lane DAL2 item R3: ordinary edits carry the rendered version.
    const versionGate = requireVersion(ctx);
    if (versionGate) return versionGate;
    const conflict = checkExpectedVersion("record", checkedId.value, ctx);
    if (conflict) return conflict;
    const before = structuredClone(current);
    const updated = { ...omitStamp(current), ...checked.value };
    state.records[index] = updated;
    recordAudit(ctx, "record.update", "official_record", updated.id, before, updated);
    return ok(this.mode, stampRecord(updated));
  }

  async setRecordStatus(id: string, status: AdminRecordStatus, ctx: MutationCtx) {
    const checkedId = parseId(id, 128);
    if (!checkedId.ok) return validationFailure("Record ID is invalid.", checkedId.fieldErrors);
    const checkedStatus = parseRecordStatus(status);
    if (!checkedStatus.ok)
      return validationFailure("Record status is invalid.", checkedStatus.fieldErrors);
    const state = getCurrentTermState();
    const index = state.records.findIndex((record) => record.id === checkedId.value);
    if (index < 0) return fail("not_found", "Record was not found.");
    const current = state.records[index];
    if (!current) return fail("not_found", "Record was not found.");
    const allowed: Readonly<Record<AdminRecordStatus, readonly AdminRecordStatus[]>> = {
      Draft: ["Needs review", "Published", "Archived"],
      "Needs review": ["Draft", "Published"],
      // Lane DAL2 item R2: publishing is reversible through a reasoned unpublish.
      Published: ["Archived", "Draft"],
      Archived: ["Draft"],
    };
    if (!allowed[current.status].includes(checkedStatus.value)) {
      const message =
        current.status === "Published"
          ? "A published record can only be archived or unpublished."
          : `A ${current.status.toLowerCase()} record cannot move to ${checkedStatus.value}.`;
      return fail("conflict", message);
    }
    if (
      checkedStatus.value === "Archived" ||
      (current.status === "Published" && checkedStatus.value === "Draft")
    ) {
      const reason = parseReasonText(ctx.reason);
      if (!reason.ok)
        return validationFailure(
          "A reason is required to archive or unpublish.",
          reason.fieldErrors,
        );
    }
    // Lane DAL2 items R2/R3: status changes carry the rendered version so a
    // stale unpublish or publish conflicts instead of overwriting.
    const versionGate = requireVersion(ctx);
    if (versionGate) return versionGate;
    const conflict = checkExpectedVersion("record", checkedId.value, ctx);
    if (conflict) return conflict;
    const before = structuredClone(current);
    const updated = { ...omitStamp(current), status: checkedStatus.value };
    state.records[index] = updated;
    recordAudit(ctx, "record.status", "official_record", updated.id, before, updated);
    return ok(this.mode, stampRecord(updated));
  }

  async listMeetings(): Promise<readonly AdminMeeting[]> {
    const state = getCurrentTermState();
    return state.meetings.map((meeting) => makeMeetingView(state, meeting));
  }

  async createMeeting(input: CreateMeetingInput, ctx: MutationCtx) {
    const checked = parseCreateMeeting(input, sandboxOptionValues("meetingTypes", undefined));
    if (!checked.ok) return validationFailure("Meeting input is invalid.", checked.fieldErrors);
    const state = getCurrentTermState();
    const termId = state.termData?.activeTermId ?? CURRENT_TERM_ID;
    const conflict = creationTermConflict(ctx, termId);
    if (conflict) return conflict;
    const prefix = /^meeting:[0-9a-f-]{36}:/.exec(ctx.requestId)?.[0];
    if (prefix) {
      const prior = state.audit.find(
        (entry) => entry.action === "meeting.create" && entry.requestId.startsWith(prefix),
      );
      if (prior) {
        const current = state.meetings.find((entry) => entry.id === prior.entityId);
        if (
          current &&
          prior.requestId === ctx.requestId &&
          prior.actor === ctx.actor &&
          prior.termId === termId
        )
          return ok(this.mode, makeMeetingView(state, current));
        return fail(
          "conflict",
          "This request already created a meeting. Check Meetings before adding another.",
        );
      }
    }
    const meeting: MeetingState = {
      id: ctx.creationKey
        ? `MEET-${ctx.creationKey}`
        : nextId(allTermItems(state, "meetings"), "MEET"),
      ...checked.value,
      agenda: [],
    };
    state.meetings.unshift(meeting);
    recordAudit(
      ctx,
      "meeting.create",
      "meeting",
      meeting.id,
      null,
      makeMeetingView(state, meeting),
    );
    // Rebuild after the audit bump so the returned stamp matches the stored version.
    return ok(this.mode, makeMeetingView(state, meeting));
  }

  async updateMeeting(id: string, patch: MeetingPatch, ctx: MutationCtx) {
    const checkedId = parseId(id, 128);
    if (!checkedId.ok) return validationFailure("Meeting ID is invalid.", checkedId.fieldErrors);
    const checked = parseMeetingPatch(patch, sandboxOptionValues("meetingTypes", id));
    if (!checked.ok) return validationFailure("Meeting input is invalid.", checked.fieldErrors);
    const state = getCurrentTermState();
    const index = state.meetings.findIndex((meeting) => meeting.id === checkedId.value);
    if (index < 0) return fail("not_found", "Meeting was not found.");
    const current = state.meetings[index];
    if (!current) return fail("not_found", "Meeting was not found.");
    // Lane DAL2 item V4: direct meeting edits carry the rendered version.
    const versionGate = requireVersion(ctx);
    if (versionGate) return versionGate;
    const conflict = checkExpectedVersion("meeting", checkedId.value, ctx);
    if (conflict) return conflict;
    const before = makeMeetingView(state, current);
    const updated: MeetingState = { ...omitStamp(current), ...checked.value };
    state.meetings[index] = updated;
    recordAudit(
      ctx,
      "meeting.update",
      "meeting",
      updated.id,
      before,
      makeMeetingView(state, updated),
    );
    return ok(this.mode, makeMeetingView(state, updated));
  }

  async setAttendance(
    meetingId: string,
    officerId: string,
    status: AdminAttendanceStatus,
    ctx: MutationCtx,
  ) {
    const checkedMeeting = parseId(meetingId, 128);
    if (!checkedMeeting.ok)
      return validationFailure("Meeting ID is invalid.", checkedMeeting.fieldErrors);
    const checkedOfficer = parseId(officerId, 128);
    if (!checkedOfficer.ok)
      return validationFailure("Officer ID is invalid.", checkedOfficer.fieldErrors);
    const checkedStatus = parseAttendanceStatus(status);
    if (!checkedStatus.ok)
      return validationFailure("Attendance status is invalid.", checkedStatus.fieldErrors);
    const state = getCurrentTermState();
    const meeting = state.meetings.find((entry) => entry.id === checkedMeeting.value);
    if (!meeting) return fail("not_found", "Meeting was not found.");
    const index = state.attendance.findIndex(
      (entry) => entry.meetingId === meeting.id && entry.officerId === checkedOfficer.value,
    );
    const held = meetingStatus(meeting.date) === "Held";
    if (held) {
      const versionGate = requireVersion(ctx);
      if (versionGate) return versionGate;
      const conflict = checkExpectedVersion("meeting", checkedMeeting.value, ctx);
      if (conflict) return conflict;
    }
    // First entries need only the loaded version; changing a recorded row
    // retains the reasoned correction policy.
    if (held && index >= 0) {
      const correctionsOn = getCurrentTermState().adminSettings.allowCorrections;
      const reason = parseReasonText(ctx.reason);
      if (!correctionsOn || !reason.ok) {
        return validationFailure(
          "Past meetings change only through a correction with a reason. Use Correct instead of editing directly.",
          {
            ...(!correctionsOn
              ? { corrections: "Turn on corrections in Settings to correct this meeting." }
              : {}),
            ...(reason.ok ? {} : reason.fieldErrors),
          },
        );
      }
    }
    const officer = state.officers.find((entry) => entry.id === checkedOfficer.value);
    if (!officer) return fail("not_found", "Officer was not found.");
    if (!officer.active)
      return fail("conflict", "Inactive officers cannot be added to meeting attendance.");
    const before = index >= 0 ? structuredClone(state.attendance[index]) : null;
    const updated = { meetingId: meeting.id, officerId: officer.id, status: checkedStatus.value };
    if (index >= 0) state.attendance[index] = updated;
    else state.attendance.push(updated);
    // MEET fix round 1 (adversary F3): an attendance write advances the
    // meeting version, exactly like the live RPC does (it sets updated_at on
    // every attendance write). Concurrent corrections therefore conflict
    // instead of last-writer-winning; the dialog re-keys on the returned
    // stamp, so a session's own saves never spuriously 409.
    bumpEntityVersion("meeting", meeting.id);
    const result = makeMeetingView(state, meeting);
    recordAudit(
      ctx,
      "attendance.set",
      "meeting_attendance",
      `${meeting.id}:${officer.id}`,
      before,
      updated,
    );
    return ok(this.mode, result);
  }

  async listOfficers(): Promise<readonly AdminOfficer[]> {
    return structuredClone(officerStats(getCurrentTermState()).map(stampOfficer));
  }

  async reorderOfficers(
    expectedIds: readonly string[],
    orderedIds: readonly string[],
    ctx: MutationCtx,
  ) {
    const state = getCurrentTermState();
    const current = [...state.officers].sort(compareOfficerPublicOrder);
    if (
      current.length !== expectedIds.length ||
      current.some((officer, index) => officer.id !== expectedIds[index])
    ) {
      return fail("conflict", "Another officer changed the order. Reload to see the latest order.");
    }
    const ranks = new Map(orderedIds.map((id, index) => [id, index + 1]));
    if (
      ranks.size === 0 ||
      ranks.size !== orderedIds.length ||
      ranks.size !== current.length ||
      current.some((officer) => !ranks.has(officer.id))
    ) {
      return fail("invalid_input", "The order must include each officer exactly once.");
    }
    for (const officer of current) {
      const rank = ranks.get(officer.id)!;
      if (officer.sortOrder === rank) continue;
      const before = { ...officer };
      officer.sortOrder = rank;
      recordAudit(ctx, "officer.update", "officer", officer.id, before, officer);
    }
    return ok(this.mode, structuredClone(officerStats(state).map(stampOfficer)));
  }

  async setOfficerPortrait(
    id: string,
    path: string | null,
    expectedPath: string | null,
    ctx: MutationCtx,
  ) {
    if (path !== null && !isOfficerPortraitPath(path, id))
      return fail("invalid_input", "Photo path is invalid.");
    const officer = getCurrentTermState().officers.find((row) => row.id === id);
    if (!officer) return fail("not_found", "Officer was not found.");
    if ((officer.portraitPath ?? null) !== expectedPath)
      return fail("conflict", "Officer photo changed. Refresh before retrying.");
    const versionConflict = checkExpectedVersion("officer", id, ctx);
    if (versionConflict) return versionConflict;
    const before = structuredClone(officer);
    if (path === null) delete officer.portraitPath;
    else officer.portraitPath = path;
    recordAudit(ctx, "officer.update", "officer", id, before, officer);
    return ok(this.mode, stampOfficer(structuredClone(officer)));
  }

  async listAttendanceOptions(): Promise<readonly AdminAttendanceOption[]> {
    return officerStats(getCurrentTermState())
      .filter((officer) => officer.active)
      .map(({ id, name, position, committee }) => ({ id, name, position, committee }));
  }

  async createOfficer(input: CreateOfficerInput, ctx: MutationCtx) {
    const checked = parseCreateOfficer(input);
    if (!checked.ok) return validationFailure("Officer input is invalid.", checked.fieldErrors);
    const state = getCurrentTermState();
    const termId = state.termData?.activeTermId ?? CURRENT_TERM_ID;
    const termConflict = creationTermConflict(ctx, termId);
    if (termConflict) return termConflict;
    const prefix = /^officer:[0-9a-f-]{36}:/.exec(ctx.requestId)?.[0];
    if (prefix) {
      const prior = state.audit.find(
        (entry) => entry.action === "officer.create" && entry.requestId.startsWith(prefix),
      );
      if (prior) {
        const current = state.officers.find((entry) => entry.id === prior.entityId);
        if (
          current &&
          prior.requestId === ctx.requestId &&
          prior.actor === ctx.actor &&
          prior.termId === termId
        )
          return ok(this.mode, stampOfficer(structuredClone(current)));
        return fail(
          "conflict",
          "This request already created an officer. Check Officers before adding another.",
        );
      }
    }
    const id = ctx.creationKey
      ? `OFF-${ctx.creationKey}`
      : nextId(allTermItems(state, "officers"), "OFFICER");
    const officer: AdminOfficer = {
      id,
      ...checked.value,
      active: true,
      sortOrder:
        (state.officers.length ? Math.max(...state.officers.map((row) => row.sortOrder ?? 0)) : 0) +
        1,
      present: 0,
      late: 0,
      excused: 0,
      unexcused: 0,
      attended: 0,
      total: 0,
      percentage: 0,
    };
    state.officers.push(officer);
    recordAudit(ctx, "officer.create", "officer", id, null, officer);
    return ok(this.mode, stampOfficer(structuredClone(officer)));
  }

  async updateOfficer(id: string, patch: OfficerPatch, ctx: MutationCtx) {
    const checkedId = parseId(id, 128);
    if (!checkedId.ok) return validationFailure("Officer ID is invalid.", checkedId.fieldErrors);
    const checked = parseOfficerPatch(patch);
    if (!checked.ok) return validationFailure("Officer input is invalid.", checked.fieldErrors);
    const state = getCurrentTermState();
    const index = state.officers.findIndex((officer) => officer.id === checkedId.value);
    if (index < 0) return fail("not_found", "Officer was not found.");
    const current = state.officers[index];
    if (!current) return fail("not_found", "Officer was not found.");
    const before = structuredClone(current);
    const updated = {
      ...current,
      ...checked.value,
      ...(checked.value.email === undefined ? {} : { email: checked.value.email }),
    };
    state.officers[index] = updated;
    recordAudit(ctx, "officer.update", "officer", updated.id, before, updated);
    const result = stampOfficer(structuredClone(updated));
    if (checked.value.email !== undefined && checked.value.email !== before.email) {
      const { findAccountByOfficerId } = await import("./admin-accounts");
      const linked = await findAccountByOfficerId(updated.id).catch(() => null);
      const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
      if (linked && !same(linked.email, result.email ?? "")) {
        result.accountEmailWarning = true;
      }
    }
    return ok(this.mode, result);
  }

  async setOfficerActive(id: string, active: boolean, ctx: MutationCtx) {
    const checkedId = parseId(id, 128);
    if (!checkedId.ok) return validationFailure("Officer ID is invalid.", checkedId.fieldErrors);
    const checkedActive = parseActive(active);
    if (!checkedActive.ok)
      return validationFailure("Officer status is invalid.", checkedActive.fieldErrors);
    const state = getCurrentTermState();
    const index = state.officers.findIndex((officer) => officer.id === checkedId.value);
    if (index < 0) return fail("not_found", "Officer was not found.");
    const current = state.officers[index];
    if (!current) return fail("not_found", "Officer was not found.");
    const versionConflict = checkExpectedVersion("officer", id, ctx);
    if (versionConflict) return versionConflict;
    if (checkedActive.value === false && current.active === true) {
      const reason = parseReasonText(ctx.reason);
      if (!reason.ok)
        return validationFailure("A reason is required to deactivate.", reason.fieldErrors);
    }
    const before = structuredClone(current);
    const updated = { ...current, active: checkedActive.value };
    state.officers[index] = updated;
    recordAudit(ctx, "officer.active", "officer", updated.id, before, updated);
    return ok(this.mode, stampOfficer(structuredClone(updated)));
  }

  async getOptionListUsage(): Promise<OptionListUsage> {
    const state = getCurrentTermState();
    const terms = [
      state,
      ...Object.entries(state.termData?.byTerm ?? {})
        .filter(([id]) => id !== state.termData?.activeTermId)
        .map(([, entities]) => entities),
    ];
    const usage: OptionListUsage = {
      financeCategories: Object.create(null),
      documentTypes: Object.create(null),
      meetingTypes: Object.create(null),
      payableCategories: Object.create(null),
    };
    for (const term of terms) {
      for (const row of term.expenses)
        usage.financeCategories[row.category] = (usage.financeCategories[row.category] ?? 0) + 1;
      for (const row of term.records)
        usage.documentTypes[row.type] = (usage.documentTypes[row.type] ?? 0) + 1;
      for (const row of term.meetings)
        usage.meetingTypes[row.meetingType] = (usage.meetingTypes[row.meetingType] ?? 0) + 1;
    }
    for (const category of sandboxPayableCategories())
      usage.payableCategories[category] = (usage.payableCategories[category] ?? 0) + 1;
    return {
      financeCategories: { ...usage.financeCategories },
      documentTypes: { ...usage.documentTypes },
      meetingTypes: { ...usage.meetingTypes },
      payableCategories: { ...usage.payableCategories },
    };
  }

  async getSiteSettings(): Promise<SiteSettings> {
    const state = getState();
    // Hot-reloaded sandbox state can predate a settings field addition.
    state.settings = {
      ...DEFAULT_SITE_SETTINGS,
      ...state.settings,
      amountMasking: resolveAmountMasking(state.settings.amountMasking),
      optionLists: parseSiteSettings(state.settings).optionLists,
      optionListsAvailable: true,
      studentDetailPlaceholders: parseSiteSettings(state.settings).studentDetailPlaceholders,
      studentDetailPlaceholdersAvailable: true,
    };
    if (!state.settings.version)
      state.settings = { ...state.settings, version: new Date().toISOString() };
    return structuredClone(state.settings);
  }

  async saveSiteSettings(input: SiteSettings, ctx: MutationCtx) {
    const checked = validateSiteSettings(input);
    if (!checked.ok || !checked.value)
      return fail("invalid_input", "Site settings are invalid.", {
        settings: checked.errors.join(" "),
      });
    const state = getState();
    const expectedVersion = input.version?.trim() ?? "";
    if (!expectedVersion || expectedVersion !== state.settings.version)
      return fail("conflict", "This item changed. Reload and review before saving.");
    const current = state.settings;
    checked.value.attendancePrivacyNotice ??= current.attendancePrivacyNotice;
    checked.value.studentDetailPlaceholders ??= structuredClone(
      current.studentDetailPlaceholders ?? DEFAULT_SITE_SETTINGS.studentDetailPlaceholders!,
    );
    checked.value.optionLists ??= structuredClone(
      current.optionLists ?? DEFAULT_SITE_SETTINGS.optionLists!,
    );
    const optionError = optionListChangeError(
      current,
      checked.value,
      await this.getOptionListUsage(),
    );
    if (expectedVersion !== state.settings.version)
      return fail("conflict", "This item changed. Reload and review before saving.");
    if (optionError) return fail("invalid_input", optionError, { optionLists: optionError });
    const before = structuredClone(state.settings);
    const updated = {
      ...structuredClone(checked.value),
      optionListsAvailable: true,
      studentDetailPlaceholdersAvailable: true,
      version: new Date(Math.max(Date.now(), Date.parse(current.version ?? "") + 1)).toISOString(),
    };
    state.settings = updated;
    recordAudit(ctx, "site-settings.save", "site_settings", updated.councilId, before, updated);
    return ok(this.mode, structuredClone(updated));
  }

  async listAudit(limit: number, includeTombstones = false): Promise<readonly AuditEntry[]> {
    if (!Number.isFinite(limit) || limit <= 0) return [];
    const count = Math.floor(limit);
    if (count === 0) return [];
    const state = getState();
    const audit: AuditEntry[] = state.audit
      .slice(-count)
      .reverse()
      .map((entry) => {
        const row = { ...entry };
        delete row.termId;
        return row;
      });
    if (!includeTombstones) return structuredClone(audit);
    return structuredClone(
      [...audit, ...(state.tombstones ?? []).slice(-count).reverse()]
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
        .slice(0, count),
    );
  }

  async listTerms(): Promise<readonly AdminTerm[]> {
    return structuredClone(getState().terms);
  }

  async getCurrentTerm(): Promise<AdminTerm> {
    return structuredClone(currentSandboxTerm(getState()));
  }

  async createTerm(input: CreateTermInput, ctx: MutationCtx) {
    return manageSandboxTerm(getState(), recordAudit, "create", "", input, ctx);
  }
  async updateTerm(id: string, patch: TermPatch, ctx: MutationCtx) {
    return manageSandboxTerm(getState(), recordAudit, "update", id, patch, ctx);
  }
  async setCurrentTerm(id: string, ctx: MutationCtx) {
    return manageSandboxTerm(getState(), recordAudit, "current", id, {}, ctx);
  }
  async publishTerm(id: string, ctx: MutationCtx) {
    return manageSandboxTerm(getState(), recordAudit, "publish", id, {}, ctx);
  }
  async archiveTerm(id: string, reason: string, ctx: MutationCtx) {
    return manageSandboxTerm(getState(), recordAudit, "archive", id, {}, { ...ctx, reason });
  }
  async restoreTerm(id: string, ctx: MutationCtx) {
    return manageSandboxTerm(getState(), recordAudit, "restore", id, {}, ctx);
  }

  async getAdminSettings(): Promise<AdminSettingsValue> {
    return structuredClone(getState().adminSettings);
  }

  async saveAdminSettings(patch: AdminSettingsPatch, ctx: MutationCtx) {
    const checked = parseAdminSettingsPatch(patch);
    if (!checked.ok) return validationFailure("Admin settings are invalid.", checked.fieldErrors);
    const state = getState();
    const before = structuredClone(state.adminSettings);
    const updated = { ...state.adminSettings, ...checked.value };
    state.adminSettings = updated;
    recordAudit(ctx, "admin-settings.save", "admin_settings", "fte-ssc", before, updated);
    return ok(this.mode, structuredClone(updated));
  }

  private requireCorrections() {
    if (getState().adminSettings.allowCorrections) return null;
    return fail("forbidden", "Corrections are turned off in Settings.");
  }

  private requireCorrectionReason(ctx: MutationCtx) {
    const reason = parseReasonText(ctx.reason);
    if (!reason.ok)
      return {
        error: validationFailure("A reason is required.", reason.fieldErrors),
        reason: null as string | null,
      };
    return { error: null, reason: reason.value };
  }

  async correctEntity(
    kind: CorrectionKind,
    id: string,
    patch: Record<string, unknown>,
    ctx: MutationCtx,
  ) {
    const gate = this.requireCorrections();
    if (gate) return gate;
    const reasonGate = this.requireCorrectionReason(ctx);
    if (reasonGate.error) return reasonGate.error;
    const reason = reasonGate.reason as string;
    const auditedCtx = { ...ctx, reason };
    if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
      return validationFailure("Correction input is invalid.", {
        input: "Provide the corrected fields.",
      });
    }
    // Lane DAL4: a stamp neither store could mint is refused before the
    // comparison, exactly as the live store refuses it before its conditional
    // PATCH, so one input cannot return invalid_input live and conflict here.
    if (
      normalizeExpectedUpdatedAt(ctx.expectedUpdatedAt) !== undefined &&
      !isEntityVersionStamp(ctx.expectedUpdatedAt)
    ) {
      return validationFailure("This item changed. Reload and review before saving.", {
        version: "Reload and review before saving.",
      });
    }
    const versionGate = checkExpectedVersion(kind, id.trim(), ctx);
    if (versionGate) return versionGate;
    // M3: the version is REQUIRED. A missing expectedUpdatedAt fails with
    // invalid_input so a client can never bypass the conflict check by
    // omitting it.
    if (normalizeExpectedUpdatedAt(ctx.expectedUpdatedAt) === undefined) {
      return validationFailure("This item changed. Reload and review before saving.", {
        version: "Reload and review before saving.",
      });
    }
    let result: AdminResult<CorrectedEntity>;
    switch (kind) {
      case "expense":
        result = await this.correctExpense(id, patch, auditedCtx);
        break;
      case "record":
        result = await this.correctRecord(id, patch, auditedCtx);
        break;
      case "meeting":
        result = await this.correctMeeting(id, patch, auditedCtx);
        break;
      case "message":
        result = await this.correctMessage(id, patch, auditedCtx);
        break;
      case "project":
        result = await this.correctProject(id, patch, auditedCtx);
        break;
    }
    if (result.ok) {
      const next = bumpEntityVersion(kind, id.trim());
      // Lane DAL2 items R3/E1 (+ DAL4 for messages): the corrected DTO
      // carries the post-write stamp, so the next write threads a fresh
      // version instead of conflicting against its own just-completed write.
      // correctMessage already stamped the pre-bump version, so messages are
      // re-stamped here with the final version like every other kind.
      if (
        kind === "expense" ||
        kind === "record" ||
        kind === "meeting" ||
        kind === "message" ||
        kind === "project"
      ) {
        result = ok(this.mode, {
          ...(result.data as Record<string, unknown>),
          updatedAt: next,
        } as CorrectedEntity);
      }
    }
    return result;
  }

  private async correctExpense(id: string, patch: Record<string, unknown>, ctx: MutationCtx) {
    const checkedId = parseId(id, 11);
    if (!checkedId.ok)
      return validationFailure("Receipt number is invalid.", checkedId.fieldErrors);
    const checked = parseExpensePatch(patch, sandboxOptionValues("financeCategories", id));
    if (!checked.ok) return validationFailure("Expense input is invalid.", checked.fieldErrors);
    const state = getCurrentTermState();
    const index = state.expenses.findIndex((expense) => expense.receipt === checkedId.value);
    if (index < 0) return fail("not_found", "Expense was not found.");
    const current = state.expenses[index];
    if (!current) return fail("not_found", "Expense was not found.");
    if (current.status === "Voided")
      return fail(
        "conflict",
        "Voided expenses can't be corrected. Log a corrected expense instead.",
      );
    const before = structuredClone(current);
    const updated = { ...current, ...checked.value };
    state.expenses[index] = updated;
    recordAudit(ctx, "expense.correct", "expense", updated.receipt, before, updated);
    if (before.amountCents !== updated.amountCents)
      syncSandboxReceiptSpend(state, updated.receipt, ctx);
    return ok(this.mode, structuredClone(updated));
  }

  private async correctRecord(id: string, patch: Record<string, unknown>, ctx: MutationCtx) {
    const checkedId = parseId(id, 128);
    if (!checkedId.ok) return validationFailure("Record ID is invalid.", checkedId.fieldErrors);
    const candidate: Record<string, unknown> = {};
    for (const field of ["title", "type", "docDate"] as const) {
      if (Object.hasOwn(patch, field)) candidate[field] = patch[field];
    }
    const checked = parseRecordPatch(candidate, sandboxOptionValues("documentTypes", id));
    if (!checked.ok) return validationFailure("Record input is invalid.", checked.fieldErrors);
    if (!hasFields(checked.value)) {
      return validationFailure("Correction input is invalid.", {
        input: "Provide a corrected title, date or type.",
      });
    }
    const state = getCurrentTermState();
    const index = state.records.findIndex((record) => record.id === checkedId.value);
    if (index < 0) return fail("not_found", "Record was not found.");
    const current = state.records[index];
    if (!current) return fail("not_found", "Record was not found.");
    const before = structuredClone(current);
    const updated = {
      ...current,
      ...(checked.value.title !== undefined ? { title: checked.value.title } : {}),
      ...(checked.value.type !== undefined ? { type: checked.value.type } : {}),
      ...(checked.value.docDate !== undefined ? { docDate: checked.value.docDate } : {}),
    };
    state.records[index] = updated;
    recordAudit(ctx, "record.correct", "official_record", updated.id, before, updated);
    return ok(this.mode, structuredClone(updated));
  }

  private async correctMeeting(id: string, patch: Record<string, unknown>, ctx: MutationCtx) {
    const checkedId = parseId(id, 128);
    if (!checkedId.ok) return validationFailure("Meeting ID is invalid.", checkedId.fieldErrors);
    const state = getCurrentTermState();
    const index = state.meetings.findIndex((meeting) => meeting.id === checkedId.value);
    if (index < 0) return fail("not_found", "Meeting was not found.");
    const current = state.meetings[index];
    if (!current) return fail("not_found", "Meeting was not found.");
    const candidate: Record<string, unknown> = {};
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
    const hasDetails = hasFields(candidate);
    const hasAttendance = Object.hasOwn(patch, "attendance");
    if (!hasDetails && !hasAttendance) {
      return validationFailure("Correction input is invalid.", {
        input: "Provide corrected meeting details or attendance.",
      });
    }
    let updated = current;
    // M8: validate the whole correction before mutating anything. The
    // attendance rows are fully validated first so an invalid row can never
    // leave a half-applied title change behind.
    type ValidAttendance = {
      officerId: string;
      status: "Present" | "Late" | "Excused" | "Unexcused";
    };
    let validatedAttendance: ValidAttendance[] | null = null;
    if (hasAttendance) {
      const attendance = patch.attendance;
      if (!Array.isArray(attendance)) {
        return validationFailure("Correction input is invalid.", {
          attendance: "Attendance must be a list.",
        });
      }
      const checked: ValidAttendance[] = [];
      for (const entry of attendance) {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
          return validationFailure("Correction input is invalid.", {
            attendance: "Each attendance row needs an officer and a status.",
          });
        }
        const row = entry as Record<string, unknown>;
        const officerId = parseId(row.officerId, 128);
        const status = parseAttendanceStatus(row.status);
        if (!officerId.ok)
          return validationFailure("Correction input is invalid.", officerId.fieldErrors);
        if (!status.ok)
          return validationFailure("Correction input is invalid.", status.fieldErrors);
        if (!state.officers.some((officer) => officer.id === officerId.value)) {
          return fail("not_found", "Officer was not found.");
        }
        checked.push({ officerId: officerId.value, status: status.value });
      }
      validatedAttendance = checked;
    }
    if (hasDetails) {
      const checked = parseMeetingPatch(candidate, sandboxOptionValues("meetingTypes", id));
      if (!checked.ok) return validationFailure("Meeting input is invalid.", checked.fieldErrors);
      const before = structuredClone(makeMeetingView(state, current));
      updated = { ...current, ...checked.value };
      state.meetings[index] = updated;
      recordAudit(
        ctx,
        "meeting.correct",
        "meeting",
        updated.id,
        before,
        makeMeetingView(state, updated),
      );
    }
    if (validatedAttendance) {
      for (const row of validatedAttendance) {
        const existing = state.attendance.find(
          (item) => item.meetingId === updated.id && item.officerId === row.officerId,
        );
        const before = existing ? structuredClone(existing) : null;
        if (existing) {
          existing.status = row.status;
          recordAudit(
            ctx,
            "attendance.correct",
            "meeting_attendance",
            `${updated.id}:${existing.officerId}`,
            before,
            structuredClone(existing),
          );
        } else {
          const created = {
            meetingId: updated.id,
            officerId: row.officerId,
            status: row.status,
          };
          state.attendance.push(created);
          recordAudit(
            ctx,
            "attendance.correct",
            "meeting_attendance",
            `${updated.id}:${created.officerId}`,
            before,
            structuredClone(created),
          );
        }
      }
    }
    return ok(this.mode, structuredClone(makeMeetingView(state, updated)));
  }

  private async correctMessage(id: string, patch: Record<string, unknown>, ctx: MutationCtx) {
    const checkedId = parseId(id);
    if (!checkedId.ok) return validationFailure("Message ID is invalid.", checkedId.fieldErrors);
    if (!Object.hasOwn(patch, "status")) {
      return validationFailure("Correction input is invalid.", {
        status: "Provide the corrected status.",
      });
    }
    // Status is the only correctable message field; anything else is a
    // caller bug, refused instead of silently ignored.
    for (const key of Object.keys(patch)) {
      if (key !== "status") {
        return validationFailure("Correction input is invalid.", {
          [key]: "This field is not supported.",
        });
      }
    }
    const checkedStatus = parseMessageStatus(patch.status);
    if (!checkedStatus.ok)
      return validationFailure("Message status is invalid.", checkedStatus.fieldErrors);
    const state = getState();
    const index = state.messages.findIndex((message) => message.id === checkedId.value);
    if (index < 0) return fail("not_found", "Message was not found.");
    const current = state.messages[index];
    if (!current) return fail("not_found", "Message was not found.");
    // Lane DAL4 item 1: corrections own the reopen flow, so the table here
    // refuses only a no-op. The corrections head already gated allowCorrections,
    // the reason and the version.
    const correctionError = messageCorrectionError(current.status, checkedStatus.value);
    if (correctionError) return fail("conflict", correctionError);
    const before = {
      ...structuredClone(current),
      internalNotes: [...(state.messageNotes[current.id] ?? [])],
    };
    const updated = { ...current, status: checkedStatus.value };
    state.messages[index] = updated;
    const after = {
      ...structuredClone(updated),
      internalNotes: [...(state.messageNotes[updated.id] ?? [])],
    };
    recordAudit(ctx, "message.correct", "message", updated.id, before, after);
    return ok(this.mode, stampMessage(updated, [...(state.messageNotes[updated.id] ?? [])]));
  }

  private async correctProject(id: string, patch: Record<string, unknown>, ctx: MutationCtx) {
    const checkedId = parseId(id, 128);
    if (!checkedId.ok) return validationFailure("Project ID is invalid.", checkedId.fieldErrors);
    const checked = parseProjectPatch(patch);
    if (!checked.ok) return validationFailure("Project input is invalid.", checked.fieldErrors);
    const state = getCurrentTermState();
    const current = findProject(state, checkedId.value);
    if (!current) return fail("not_found", "Project was not found.");
    const currentDetails = state.projectDetails[current.id] ?? {};
    const receiptUpdate = projectReceiptUpdate(state, current, checked.value.linkedReceipts);
    if (!receiptUpdate.ok) return receiptUpdate;
    const before = makeAdminProject(current, currentDetails);
    const existingDetails = { ...currentDetails };
    delete existingDetails.linkedReceipt;
    const {
      description,
      objectives,
      owner,
      budgetPlannedCents,
      budgetSpentCents,
      timeline,
      sdgs,
      milestones,
      publicSections,
      name,
      slug,
      status,
      summary,
      published,
    } = checked.value;
    const nextSlug = slug
      ? uniqueSlug(name ?? current.name, slug, state.projects, current.id)
      : current.slug;
    const updated: Project = {
      ...current,
      ...(name !== undefined ? { name } : {}),
      ...(slug !== undefined ? { slug: nextSlug } : {}),
      ...(status !== undefined ? { status } : {}),
      ...(summary !== undefined ? { summary } : {}),
      ...(published !== undefined ? { published } : {}),
    };
    const details: AdminProjectDetails = {
      ...existingDetails,
      ...(description !== undefined ? { description } : {}),
      ...(objectives !== undefined ? { objectives } : {}),
      ...(owner !== undefined ? { owner } : {}),
      ...(budgetPlannedCents !== undefined ? { budgetPlannedCents } : {}),
      ...(budgetSpentCents !== undefined ? { budgetSpentCents } : {}),
      ...receiptUpdate.data,
      ...(timeline !== undefined ? { timeline } : {}),
      ...(sdgs !== undefined ? { sdgs } : {}),
      ...(milestones !== undefined ? { milestones } : {}),
      ...(publicSections !== undefined ? { publicSections } : {}),
    };
    state.projects[state.projects.indexOf(current)] = updated;
    state.projectDetails[current.id] = details;
    const result = makeAdminProject(updated, details);
    recordAudit(ctx, "project.correct", "project", updated.id, before, result);
    return ok(this.mode, structuredClone(result));
  }

  async hardDelete(
    kind: HardDeleteKind,
    id: string,
    input: HardDeleteInput,
    ctx: MutationCtx,
  ): Promise<AdminResult<HardDeleteResult>> {
    if (isStageTwoHardDeleteKind(kind)) {
      const state = getState();
      const result = await deleteSandboxStageTwo(
        kind,
        id,
        input,
        kind === "payable" ? sandboxMedia(state) : [],
        ctx.actor,
        (termId) => {
          const term = state.terms.find((term) => term.id === termId);
          return term ? term.label || termLabel(term) : undefined;
        },
      );
      if (result.ok)
        recordHardDeleteTombstone(state, kind, id, result.data.label, ctx, input.reason);
      return result;
    }
    const accountStore =
      kind === "officer" || kind === "term" ? await import("./admin-accounts") : null;
    const deletionApprovals = kind === "term" ? await import("./deletion-approvals") : null;
    const state = getState();
    const currentTerm = pickCurrentTerm(state.terms, manilaTodayISO());
    const currentTermId = currentTerm?.id;
    if (
      input.expectedTermId !== undefined &&
      (!HARD_DELETE_TARGETS[kind].currentTerm || input.expectedTermId !== currentTermId)
    )
      return fail("conflict", "The current academic term changed.");
    if (currentTerm) getCurrentTermState(currentTerm);
    const termId = kind === "term" ? id : (input.expectedTermId ?? currentTermId);
    const entities = termId ? sandboxTermEntities(state, termId) : undefined;
    const event = kind === "event" ? state.events.find((row) => row.id === id) : undefined;
    const project =
      kind === "project" ? entities?.projects.find((row) => row.id === id) : undefined;
    const expense =
      kind === "expense" ? entities?.expenses.find((row) => row.receipt === id) : undefined;
    const record = kind === "record" ? entities?.records.find((row) => row.id === id) : undefined;
    const meeting =
      kind === "meeting" ? entities?.meetings.find((row) => row.id === id) : undefined;
    const officer =
      kind === "officer" ? entities?.officers.find((row) => row.id === id) : undefined;
    const message = kind === "message" ? state.messages.find((row) => row.id === id) : undefined;
    const term = kind === "term" ? state.terms.find((row) => row.id === id) : undefined;
    if (!(event || project || expense || record || meeting || officer || message || term))
      return fail("not_found", "This item was not found.");

    const label =
      (event?.title ??
        project?.name ??
        expense?.receipt ??
        record?.title ??
        meeting?.title ??
        officer?.name ??
        message?.topic ??
        (term && (term.label || termLabel(term)))) ||
      "DELETE";
    if (label !== input.confirmText) return hardDeleteConfirmationError();
    if (term && term.id === currentTermId)
      return fail("conflict", "Set another published term as current before deleting this term.");
    const version = term?.updatedAt ?? readEntityVersion(kind, id);
    if (ctx.expectedUpdatedAt !== undefined && version !== ctx.expectedUpdatedAt)
      return hardDeleteVersionError();

    const capture = new SandboxTrashCapture();
    const trashTermId =
      term?.id ??
      event?.termId ??
      message?.termId ??
      (HARD_DELETE_TARGETS[kind].currentTerm ? termId : undefined);
    const trashTerm = state.terms.find((entry) => entry.id === trashTermId);
    const trashTermLabel = trashTerm ? trashTerm.label || termLabel(trashTerm) : null;
    if (!term && trashTermId)
      capture.checks.push(() =>
        state.terms.some((entry) => entry.id === trashTermId)
          ? undefined
          : `Restore ${trashTermLabel ?? "the academic term"} first.`,
      );
    capture.rows(
      "admin_audit_log",
      () => state.audit,
      (row) => row.id,
      true,
    );
    capture.map("entity_versions", entityVersionState().versions, true);
    captureSandboxDocumentRows(capture);
    capture.map("fixture_rows", (state.deletedFixtureRows ??= new Map()), true);
    capture.map("project_document_links", (state.deletedProjectDocumentLinks ??= new Map()), true);
    if (event || term)
      capture.rows(
        "events",
        () => state.events,
        (row) => row.id,
      );
    if (message || term) {
      capture.rows(
        "messages",
        () => state.messages,
        (row) => row.id,
      );
      capture.record("message_notes", state.messageNotes);
      captureFeedbackContacts(capture);
    }
    if (term) {
      capture.rows(
        "academic_terms",
        () => state.terms,
        (row) => row.id,
      );
      if (state.termData) capture.record("term_entities", state.termData.byTerm);
      if (state.publicFunds) capture.record("term_funds", state.publicFunds);
    } else if (entities && termId) {
      const ledger = () => sandboxTermEntities(state, termId) ?? entities;
      if (project)
        capture.rows(
          "projects",
          () => ledger().projects,
          (row) => row.id,
        );
      if (project || expense || record) capture.record("project_details", ledger().projectDetails);
      if (expense)
        capture.rows(
          "expenses",
          () => ledger().expenses,
          (row) => row.receipt,
        );
      if (record)
        capture.rows(
          "official_records",
          () => ledger().records,
          (row) => row.id,
        );
      if (meeting)
        capture.rows(
          "meetings",
          () => ledger().meetings,
          (row) => row.id,
        );
      if (officer)
        capture.rows(
          "officers",
          () => ledger().officers,
          (row) => row.id,
        );
      if (meeting || officer)
        capture.rows(
          "meeting_attendance",
          () => ledger().attendance,
          (row) => JSON.stringify([row.meetingId, row.officerId]),
        );
    }

    const projectPaths =
      project && entities?.projectDetails[id]?.documents?.map((doc) => doc.filePath);
    const candidates = term
      ? sandboxMedia(state, id)
      : [
          ...(event ? [event.cover, ...event.images.map((image) => image.src)] : []),
          ...(projectPaths || []),
          expense?.filePath,
          record?.filePath,
          officer?.portraitPath,
        ];
    if (term) candidates.push(...detachSandboxDocuments(term.id));
    else if (termId && (project || meeting))
      candidates.push(
        ...detachSandboxDocuments(termId, { section: project ? "projects" : "meetings", id }),
      );
    for (const reference of candidates) if (reference) capture.media.add(reference);
    const officerIds = new Set(
      officer ? [id] : term ? entities?.officers.map((row) => row.id) : [],
    );
    const auditedCtx = { ...ctx, reason: input.reason };
    const matchesProjectDocument =
      record && termId && entities
        ? sandboxProjectDocumentMatcher(
            entities,
            termId,
            id,
            record.filePath?.trim() ||
              (/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(id) ? `/documents/${id}.pdf` : undefined),
            "record",
          )
        : (document: ProjectDocumentLink) => document.id === id;
    if (event) {
      capture.map("event_attendance_events", sandboxAttendanceMemory.events);
      unlinkPublicAttendanceEvent(id);
      state.events = state.events.filter((row) => row !== event);
    }
    const deletedMessageIds = new Set<string>();
    if (message || term) {
      state.messages = state.messages.filter((row) => {
        if (row !== message && (!term || row.termId !== id)) return true;
        deletedMessageIds.add(row.id);
        delete state.messageNotes[row.id];
        removeFeedbackContact(row.id);
        clearEntityVersion("message", row.id);
        return false;
      });
    }
    if (entities) {
      if (project) {
        entities.projects = entities.projects.filter((row) => row !== project);
        delete entities.projectDetails[id];
      }
      if (expense) entities.expenses = entities.expenses.filter((row) => row !== expense);
      if (record) entities.records = entities.records.filter((row) => row !== record);
      if (meeting) entities.meetings = entities.meetings.filter((row) => row !== meeting);
      if (officer) entities.officers = entities.officers.filter((row) => row !== officer);
      if (meeting || officer)
        entities.attendance = entities.attendance.filter(
          (row) => (!meeting || row.meetingId !== id) && (!officer || row.officerId !== id),
        );
      if (expense || record) {
        for (const related of entities.projects) {
          const details = entities.projectDetails[related.id];
          if (!details) continue;
          const receipts = readProjectReceipts(details);
          const linked = expense && receipts.includes(id);
          const documents = details.documents?.filter((doc) => !matchesProjectDocument(doc));
          if (!linked && documents?.length === details.documents?.length) continue;
          const updated = { ...details, documents };
          if (linked) {
            const remaining = receipts.filter((receipt) => receipt !== id);
            delete updated.linkedReceipt;
            updated.linkedReceipts = remaining;
            updated.budgetSpentCents = entities.expenses.reduce(
              (sum, row) => sum + (remaining.includes(row.receipt) ? row.amountCents : 0),
              0,
            );
          }
          entities.projectDetails[related.id] = updated;
          recordAudit(
            auditedCtx,
            "project.update",
            "project",
            related.id,
            makeAdminProject(related, details),
            makeAdminProject(related, updated),
          );
        }
      }
    }
    let termSourcePaths: string[] = [];
    if (term) {
      deletionApprovals?.purgeSandboxTermDeletionApprovals(id, capture);
      const publicEventIds = new Set(
        state.events.filter((row) => row.termId === id).map((row) => row.id),
      );
      state.terms = state.terms.filter((row) => row !== term);
      state.events = state.events.filter((row) => row.termId !== id);
      if (state.termData) delete state.termData.byTerm[id];
      if (state.publicFunds) delete state.publicFunds[id];
      state.deletedFixtureRows?.delete(id);
      state.deletedProjectDocumentLinks?.delete(id);
      termSourcePaths = deleteSandboxTermSources(id, publicEventIds, sandboxMedia(state), capture);
    } else if (termId && (project || expense || record)) {
      markSandboxFixtureRowDeleted(state, termId, kind, id);
      if (record) markSandboxFixtureProjectLinksDeleted(state, termId, matchesProjectDocument);
    }
    if (accountStore && officerIds.size > 0) {
      for (const remainingTerm of state.terms) {
        for (const row of sandboxTermEntities(state, remainingTerm.id)?.officers ?? [])
          officerIds.delete(row.id);
      }
      accountStore.unlinkSandboxOfficerAccounts(officerIds, capture);
    }

    const entityType =
      kind === "record" ? "official_record" : kind === "term" ? "academic_term" : kind;
    if (expense || record) {
      const redact = (snapshot: unknown): unknown => {
        if (!snapshot || typeof snapshot !== "object" || !("details" in snapshot)) return snapshot;
        const { details } = snapshot as { details?: AdminProjectDetails };
        if (!details) return snapshot;
        const cleaned = {
          ...details,
          documents: details.documents?.filter((doc) => !matchesProjectDocument(doc)),
        };
        if (expense && cleaned.linkedReceipt === id) delete cleaned.linkedReceipt;
        if (expense && cleaned.linkedReceipts)
          cleaned.linkedReceipts = cleaned.linkedReceipts.filter((receipt) => receipt !== id);
        return { ...snapshot, details: cleaned };
      };
      state.audit = state.audit.map((entry) =>
        entry.entityType === "project" && entry.termId === termId
          ? { ...entry, before: redact(entry.before), after: redact(entry.after) }
          : entry,
      );
    }
    state.audit = state.audit.filter((entry) => {
      if (
        entry.entityType === entityType &&
        entry.entityId === id &&
        (entry.termId === undefined || entry.termId === termId)
      )
        return false;
      if (entry.entityType === "meeting_attendance") {
        const [meetingId, officerId] = entry.entityId?.split(":") ?? [];
        if (meeting && meetingId === id) return false;
        if (officer && officerId === id && entry.termId === termId) return false;
      }
      if (!term) return true;
      if (entry.entityType === "message" && entry.entityId && deletedMessageIds.has(entry.entityId))
        return false;
      if (entry.termId === id || (entry.entityType === "term_funds" && entry.entityId === id))
        return false;
      if (entry.entityType === "event" || entry.entityType === "message") {
        const snapshot = (entry.after ?? entry.before) as {
          termId?: string;
          term_id?: string;
        } | null;
        if ((snapshot?.termId ?? snapshot?.term_id) === id) return false;
      }
      return true;
    });
    recordHardDeleteTombstone(state, entityType, id, label, ctx, input.reason);
    if (!term && !message) clearEntityVersion(kind, id);
    const survivingPaths = new Set(sandboxMedia(state));
    if (term) {
      for (const path of sandboxPaymentMediaReferences()) {
        if (path) survivingPaths.add(path);
      }
    }
    const storagePaths = [
      ...new Set([
        ...candidates.filter(
          (path) =>
            !term ||
            (!path?.startsWith("council-payment-proofs/") &&
              !path?.startsWith("event-attendance-excuses/")),
        ),
        ...termSourcePaths,
      ]),
    ].filter((path): path is string => Boolean(path) && !survivingPaths.has(path!));
    const changes = capture.finish();
    const { bytes, incomplete } = await captureSandboxTrashFiles(storagePaths, kind);
    const trashId = addSandboxTrash(
      {
        kind,
        rootId: id,
        label,
        termId: trashTermId ?? null,
        termLabel: trashTermLabel,
        actor: ctx.actor,
        reason: input.reason,
      },
      capture,
      bytes,
      changes,
    );
    return ok(this.mode, {
      id,
      label,
      storagePaths,
      trashId,
      ...(incomplete ? { storageCleanupIncomplete: true } : {}),
    });
  }

  async deleteEntity(kind: DeletableKind, id: string, ctx: MutationCtx) {
    const gate = this.requireCorrections();
    if (gate) return gate;
    const reasonGate = this.requireCorrectionReason(ctx);
    if (reasonGate.error) return reasonGate.error;
    const reason = reasonGate.reason as string;
    const auditedCtx = { ...ctx, reason };
    if (kind === "expense") {
      return fail("conflict", EXPENSE_DELETE_MESSAGE);
    }
    const versionGate = checkExpectedVersion(kind, String(id).trim(), ctx);
    if (versionGate) return versionGate;
    // M3: the version is REQUIRED on deletes too.
    if (normalizeExpectedUpdatedAt(ctx.expectedUpdatedAt) === undefined) {
      return validationFailure("This item changed. Reload and review before saving.", {
        version: "Reload and review before saving.",
      });
    }
    const checkedId = parseId(id, 128);
    if (!checkedId.ok) return validationFailure("ID is invalid.", checkedId.fieldErrors);
    const state = getCurrentTermState();
    switch (kind) {
      case "record": {
        const index = state.records.findIndex((record) => record.id === checkedId.value);
        if (index < 0) return fail("not_found", "Record was not found.");
        const policy = deletePolicy(kind, {
          status: state.records[index]?.status,
        });
        if (!policy.allowed)
          return fail("conflict", policy.reason ?? "This item cannot be deleted.");
        const [removed] = state.records.splice(index, 1);
        recordAudit(
          auditedCtx,
          "record.delete",
          "official_record",
          checkedId.value,
          removed ?? null,
          null,
        );
        clearEntityVersion(kind, checkedId.value);
        return ok(this.mode, { id: checkedId.value });
      }
      case "meeting": {
        const index = state.meetings.findIndex((meeting) => meeting.id === checkedId.value);
        if (index < 0) return fail("not_found", "Meeting was not found.");
        const policy = deletePolicy(kind, {
          attendanceCount: state.attendance.filter((item) => item.meetingId === checkedId.value)
            .length,
        });
        if (!policy.allowed)
          return fail("conflict", policy.reason ?? "This item cannot be deleted.");
        const [removed] = state.meetings.splice(index, 1);
        state.attendance = state.attendance.filter((item) => item.meetingId !== checkedId.value);
        recordAudit(
          auditedCtx,
          "meeting.delete",
          "meeting",
          checkedId.value,
          removed ? makeMeetingView(state, removed) : null,
          null,
        );
        clearEntityVersion(kind, checkedId.value);
        return ok(this.mode, { id: checkedId.value });
      }
      case "project": {
        const current = findProject(state, checkedId.value);
        if (!current) return fail("not_found", "Project was not found.");
        if (readProjectReceipts(state.projectDetails[current.id]).length > 0) {
          return fail("conflict", "Unlink its expenses first.");
        }
        const policy = deletePolicy(kind, {
          status: current.status,
          detailsPublic: current.detailsPublic,
          published: current.published,
          hasLinkedExpenses: false,
        });
        if (!policy.allowed)
          return fail("conflict", policy.reason ?? "This item cannot be deleted.");
        state.projects.splice(state.projects.indexOf(current), 1);
        const details = state.projectDetails[current.id] ?? {};
        delete state.projectDetails[current.id];
        recordAudit(
          auditedCtx,
          "project.delete",
          "project",
          current.id,
          makeAdminProject(current, details),
          null,
        );
        clearEntityVersion(kind, checkedId.value);
        return ok(this.mode, { id: checkedId.value });
      }
      case "officer": {
        const index = state.officers.findIndex((officer) => officer.id === checkedId.value);
        if (index < 0) return fail("not_found", "Officer was not found.");
        // L4: supply the typed link evidence the policy consumes. An officer
        // linked to attendance rows or to an admin account cannot be removed.
        const attendanceCount = state.attendance.filter(
          (item) => item.officerId === checkedId.value,
        ).length;
        let hasAccount = false;
        try {
          const accounts = await import("./admin-accounts");
          hasAccount = (await accounts.findAccountByOfficerId(checkedId.value)) !== null;
        } catch {
          hasAccount = true;
        }
        const policy = deletePolicy(kind, { attendanceCount, hasAccount });
        if (!policy.allowed)
          return fail("conflict", policy.reason ?? "This item cannot be deleted.");
        const [removed] = state.officers.splice(index, 1);
        state.attendance = state.attendance.filter((item) => item.officerId !== checkedId.value);
        recordAudit(
          auditedCtx,
          "officer.delete",
          "officer",
          checkedId.value,
          removed ?? null,
          null,
        );
        clearEntityVersion(kind, checkedId.value);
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
    // In-memory reads cannot fail in transport; unwrap the Result variant.
    const result = await this.listEntityHistoryPageResult(kind, id, options);
    return result.ok ? result.data : { events: [], hasOlder: false };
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
    // Lane DAL4 item 3: a cursor that does not drop same-timestamp events. When
    // the caller passes beforeId, the filter skips only events at or after
    // the (before, beforeId) cursor. Without beforeId the legacy
    // timestamp-only filter is unchanged.
    const beforeId =
      typeof options.beforeId === "string" && options.beforeId ? options.beforeId : null;
    const entityTypes = historyEntityTypes(kind, options.scope);
    const entries = getState()
      .audit.map((entry, index) => ({ entry, index }))
      .filter(({ entry }) => {
        if (!entityTypes.includes(entry.entityType)) return false;
        if (entry.entityId === checkedId.value) return true;
        if (kind === "meeting" && entry.entityType === "meeting_attendance") {
          return (entry.entityId ?? "").startsWith(`${checkedId.value}:`);
        }
        return false;
      })
      .sort((a, b) => {
        if (a.entry.occurredAt < b.entry.occurredAt) return 1;
        if (a.entry.occurredAt > b.entry.occurredAt) return -1;
        // Lane DAL4: newest first on (occurred_at, id). The id tie-break is
        // the cursor's unit, so the first page and every cursor page share
        // one ordering and a boundary inside one timestamp neither drops nor
        // repeats events. Legacy timestamp-only callers keep their filter
        // below; only the same-timestamp tie order changes.
        if (a.entry.id < b.entry.id) return 1;
        if (a.entry.id > b.entry.id) return -1;
        return 0;
      });
    const events: HistoryEvent[] = [];
    for (const { entry } of entries) {
      const event = describeAuditEntry(kind, entry);
      if (!event) continue;
      if (before !== null) {
        if (beforeId !== null) {
          if (event.at > before) continue;
          if (event.at === before && event.id >= beforeId) continue;
        } else if (event.at >= before) continue;
      }
      events.push(event);
      if (events.length > count) break;
    }
    const hasOlder = events.length > count;
    return ok(this.mode, {
      events: hasOlder ? events.slice(0, count) : events,
      hasOlder,
    });
  }
}
