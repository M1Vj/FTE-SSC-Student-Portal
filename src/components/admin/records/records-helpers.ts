import type { AdminRecord, AdminRecordStatus } from "@/domain/admin-data";
import type { AdminResult } from "@/server/admin/result";
import { formatAdminDate } from "@/components/admin/shared/format-date";
import { optionValues } from "@/domain/site-settings";

export const RECORD_PAGE_SIZE = 10;

/** Desktop register density: 25 rows per page on roomy viewports. */
export const RECORD_PAGE_SIZE_DESKTOP = 25;

/** Viewport widths at or below this value use the phone page size. */
export const RECORD_PHONE_MAX_WIDTH = 767;

export function recordPageSizeForWidth(width: number): number {
  return width <= RECORD_PHONE_MAX_WIDTH ? RECORD_PAGE_SIZE : RECORD_PAGE_SIZE_DESKTOP;
}

export const RECORD_TYPE_OPTIONS = ["All", ...optionValues(undefined, "documentTypes").sort()];

export type RecordStatusFilter = "All" | "Public" | "Draft" | "Waiting for review" | "Archived";
export type RecordSort = "newest" | "oldest" | "title";

export type RecordFilters = {
  q: string;
  /** Selected document types; an empty array means "All types". */
  types: readonly string[];
  status: RecordStatusFilter;
};

export type RecordStatusCounts = Record<Exclude<RecordStatusFilter, "All">, number>;

export function statusTone(
  status: AdminRecord["status"],
): "success" | "warning" | "default" | "info" {
  if (status === "Published") return "success";
  if (status === "Needs review") return "warning";
  if (status === "Draft") return "info";
  return "default";
}

export type RecordTransition = {
  status: AdminRecordStatus;
  label: string;
  confirm?: "publish" | "archive" | "unpublish";
  undoTo?: AdminRecordStatus;
};

const STATUS_FILTERS: readonly RecordStatusFilter[] = [
  "Public",
  "Draft",
  "Waiting for review",
  "Archived",
];
const TRANSITIONS: Readonly<Record<AdminRecordStatus, readonly RecordTransition[]>> = {
  Draft: [
    { status: "Needs review", label: "Send for review", undoTo: "Draft" },
    { status: "Published", label: "Publish", confirm: "publish" },
    { status: "Archived", label: "Archive", confirm: "archive", undoTo: "Draft" },
  ],
  "Needs review": [
    { status: "Published", label: "Publish", confirm: "publish" },
    { status: "Draft", label: "Move back to draft", undoTo: "Needs review" },
  ],
  Published: [
    // Destructive last (council V9): reversible Unpublish precedes Archive.
    { status: "Draft", label: "Unpublish", confirm: "unpublish", undoTo: "Published" },
    { status: "Archived", label: "Archive", confirm: "archive" },
  ],
  Archived: [{ status: "Draft", label: "Restore as draft" }],
};

export function recordStatusLabel(status: AdminRecordStatus): Exclude<RecordStatusFilter, "All"> {
  if (status === "Published") return "Public";
  if (status === "Needs review") return "Waiting for review";
  return status;
}

export function parseRecordStatusFilter(value: string | null): RecordStatusFilter {
  if (value === "Published" || value === "Needs review") return recordStatusLabel(value);
  return STATUS_FILTERS.find((status) => status === value) ?? "All";
}

export function parseRecordSort(value: string | null): RecordSort {
  return value === "oldest" || value === "title" ? value : "newest";
}

export function parseRecordPage(value: string | null): number {
  if (!value || !/^[1-9]\d*$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) ? page : 1;
}

export function clampRecordPage(
  page: number,
  recordCount: number,
  pageSize = RECORD_PAGE_SIZE,
): number {
  const pageCount = Math.max(1, Math.ceil(recordCount / pageSize));
  return Number.isSafeInteger(page) ? Math.min(Math.max(page, 1), pageCount) : 1;
}

/**
 * Only clamp the URL `?page=` once the real viewport width has been measured.
 * Before hydration finishes, the explorer falls back to the 25-row desktop
 * page size, which would otherwise overwrite a valid mobile `?page=2` or `?page=3`.
 */
export function shouldRewriteRecordPage(
  requestedPage: number,
  clampedPage: number,
  viewportWidth: number | null,
): boolean {
  return viewportWidth !== null && requestedPage !== clampedPage;
}

export function recordTypeOptions(
  records: readonly AdminRecord[],
  options: readonly string[] = RECORD_TYPE_OPTIONS.slice(1),
): string[] {
  const extras = new Set<string>();
  for (const record of records) {
    const type = record.type.trim();
    if (type && !options.includes(type)) extras.add(type);
  }
  return [...options, ...[...extras].sort((a, b) => a.localeCompare(b, "en"))];
}

export function countRecordsByStatus(records: readonly AdminRecord[]): RecordStatusCounts {
  const counts: RecordStatusCounts = { Public: 0, Draft: 0, "Waiting for review": 0, Archived: 0 };
  for (const record of records) counts[recordStatusLabel(record.status)] += 1;
  return counts;
}

export function countRecordsByType(records: readonly AdminRecord[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const record of records) {
    const type = record.type.trim();
    if (type) counts[type] = (counts[type] ?? 0) + 1;
  }
  return counts;
}

export function filterRecords(
  records: readonly AdminRecord[],
  filters: RecordFilters,
): AdminRecord[] {
  const needle = filters.q.trim().toLocaleLowerCase("en");
  const selected = new Set(filters.types);
  return records.filter((record) => {
    // Type options are built from trimmed values, so compare trimmed too.
    const typeMatch = selected.size === 0 || selected.has(record.type.trim());
    const statusMatch =
      filters.status === "All" || recordStatusLabel(record.status) === filters.status;
    const searchMatch =
      needle === "" ||
      `${record.id} ${record.title} ${record.type}`.toLocaleLowerCase("en").includes(needle);
    return typeMatch && statusMatch && searchMatch;
  });
}

function compareText(left: string, right: string): number {
  return left.localeCompare(right, "en", { numeric: true, sensitivity: "base" });
}

export function sortRecords(records: readonly AdminRecord[], sort: RecordSort): AdminRecord[] {
  const rows = [...records];
  if (sort === "title") {
    rows.sort(
      (left, right) => compareText(left.title, right.title) || compareText(left.id, right.id),
    );
  } else if (sort === "oldest") {
    rows.sort(
      (left, right) => compareText(left.docDate, right.docDate) || compareText(left.id, right.id),
    );
  } else {
    rows.sort(
      (left, right) => compareText(right.docDate, left.docDate) || compareText(left.id, right.id),
    );
  }
  return rows;
}

export function paginateRecords(
  records: readonly AdminRecord[],
  page: number,
  pageSize = RECORD_PAGE_SIZE,
): AdminRecord[] {
  const safePage = clampRecordPage(page, records.length, pageSize);
  return records.slice((safePage - 1) * pageSize, safePage * pageSize);
}

export function recordTransitions(status: AdminRecordStatus): readonly RecordTransition[] {
  return TRANSITIONS[status];
}

export function transitionVariant(
  status: AdminRecordStatus,
  transition: RecordTransition,
): "primary" | "secondary" {
  if (transition.confirm === "unpublish" || transition.status === "Archived") return "secondary";
  return recordTransitions(status)[0] === transition ? "primary" : "secondary";
}

export function formatRecordDate(value: string): string {
  if (!isValidIsoDate(value)) return value;
  return formatAdminDate(value);
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function manilaToday(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: "year" | "month" | "day") =>
    parts.find((entry) => entry.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function validateRecordForm(
  input: { title: string; type: string; docDate: string },
  types: readonly string[],
): Record<string, string> {
  const errors: Record<string, string> = {};
  const titleLength = input.title.trim().length;
  if (titleLength < 3 || titleLength > 160) errors.title = "Use 3 to 160 characters.";
  if (!types.includes(input.type)) errors.type = "Choose a record type.";
  if (!input.docDate) errors.docDate = "Choose a document date.";
  else if (!isValidIsoDate(input.docDate)) errors.docDate = "Enter a valid document date.";
  return errors;
}

export function validateRecordFile(file: Pick<File, "name" | "size" | "type">): string | undefined {
  if (file.size > 20 * 1024 * 1024) return "Choose a file that is 20 MB or smaller.";
  const name = file.name.toLocaleLowerCase("en");
  const mime = file.type.split(";")[0]?.trim().toLocaleLowerCase("en") ?? "";
  const imageExtension = /\.(avif|bmp|gif|jpe?g|png|tiff?|webp)$/.test(name);
  const pdfExtension = name.endsWith(".pdf");
  // SVG is an image by MIME type but a document that can run script when it is
  // served back, so it never belongs in an attachment list.
  if (mime === "image/svg+xml" || name.endsWith(".svg"))
    return "Choose a PDF or a photo. SVG files are not allowed.";
  if (mime === "application/pdf" || mime.startsWith("image/")) return undefined;
  if (!mime && (imageExtension || pdfExtension)) return undefined;
  return "Choose a PDF or image file.";
}

/** ASCII controls are never legitimate in a stored file path and can smuggle a newline into a log. */
function hasControlCharacter(value: string): boolean {
  return [...value].some((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code < 0x20 || code === 0x7f;
  });
}

export function safeRecordFileHref(value: string | undefined): string | null {
  if (!value) return null;
  const path = value.trim();
  if (hasControlCharacter(path)) return null;
  if (path.startsWith("/") && !path.startsWith("//") && !path.includes("\\")) return path;
  try {
    const url = new URL(path);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

export function buildRecordsHref({
  q,
  types = [],
  status = "All",
  sort = "newest",
  page = 1,
  id,
}: {
  q?: string;
  types?: readonly string[];
  status?: RecordStatusFilter;
  sort?: RecordSort;
  page?: number;
  id?: string | null;
}): string {
  const params = new URLSearchParams();
  if (q?.trim()) params.set("q", q);
  const serialized = serializeRecordTypes(types);
  if (serialized) params.set("type", serialized);
  if (status !== "All") params.set("status", status);
  if (sort !== "newest") params.set("sort", sort);
  if (page > 1) params.set("page", String(page));
  if (id) params.set("id", id);
  const query = params.toString();
  return query ? `/admin/records?${query}` : "/admin/records";
}

/**
 * Parses the multi-select `type` URL value. A single known type keeps working
 * (old bookmarks), comma-joined values select their union, and unknown values
 * are dropped. An empty array means "All types".
 */
export function parseRecordTypes(value: string | null, known: readonly string[]): string[] {
  if (!value) return [];
  const allowed = new Set(known);
  // Older links used a literal comma even inside one custom type. Preserve
  // unambiguous single-type links while keeping valid legacy unions intact.
  if (allowed.has(value) && value.split(",").some((part) => !allowed.has(part.trim()))) {
    return [value];
  }
  const seen = new Set<string>();
  for (const part of value.split(",")) {
    // URLSearchParams already decoded the outer query. Only unescape the
    // two characters reserved by the inner comma-separated list.
    const type = part.trim().replaceAll("%2C", ",").replaceAll("%25", "%");
    if (type && allowed.has(type) && !seen.has(type)) seen.add(type);
  }
  // Canonical order follows the known type list, so shared and bookmarked
  // URLs stay stable no matter which order the types were clicked in.
  return [...seen].sort((left, right) => known.indexOf(left) - known.indexOf(right));
}

export function serializeRecordTypes(types: readonly string[]): string | null {
  return types.length
    ? types.map((type) => type.replaceAll("%", "%25").replaceAll(",", "%2C")).join(",")
    : null;
}

export type RecordViewState = {
  q: string;
  types: readonly string[];
  status: RecordStatusFilter;
  sort: RecordSort;
  page: number;
  id: string | null;
};

/**
 * Builds a records URL from the live query string, changing only the owned
 * keys. Unrelated parameters (tours, kit state) survive pagination, search
 * and filter updates.
 */
export function recordsPageHref(current: URLSearchParams, next: Partial<RecordViewState>): string {
  const params = new URLSearchParams(current.toString());
  if (next.q !== undefined) {
    if (next.q.trim()) params.set("q", next.q);
    else params.delete("q");
  }
  if (next.types !== undefined) {
    const serialized = serializeRecordTypes(next.types);
    if (serialized) params.set("type", serialized);
    else params.delete("type");
  }
  if (next.status !== undefined) {
    if (next.status !== "All") params.set("status", next.status);
    else params.delete("status");
  }
  if (next.sort !== undefined) {
    if (next.sort !== "newest") params.set("sort", next.sort);
    else params.delete("sort");
  }
  if (next.page !== undefined) {
    if (next.page > 1) params.set("page", String(next.page));
    else params.delete("page");
  }
  if (next.id !== undefined) {
    if (next.id) params.set("id", next.id);
    else params.delete("id");
  }
  const query = params.toString();
  return query ? `/admin/records?${query}` : "/admin/records";
}

/** Ordinary editing is only for unlocked statuses; locked records use corrections. */
export function canEditRecordDetails(status: AdminRecordStatus): boolean {
  return status === "Draft" || status === "Needs review";
}

/** Server delete policy allows only Draft (or otherwise unpublished) records. */
export function canDeleteRecord(status: AdminRecordStatus): boolean {
  return status === "Draft";
}

/**
 * Correction-gate inputs (dialog `showCorrections`, council T1): the More
 * menu renders only when the tenant allows corrections AND the authorized
 * reader supplied a version to send back.
 */
export function correctionVisibility(options: {
  allowCorrections: boolean;
  updatedAt?: string | null;
}): boolean {
  // Lesson 17: the server treats "" as a missing version, so the gate does too.
  return options.allowCorrections === true && (options.updatedAt ?? "") !== "";
}

/**
 * Lesson 17: a missing stamp fails invalid_input with a `version` field
 * error; a stale one fails conflict. Either way the UI keeps the draft,
 * shows the message, and offers Reload.
 */
export function isVersionConflictError(
  error:
    { code?: string; message?: string; fieldErrors?: Record<string, string> } | null | undefined,
): boolean {
  if (!error) return false;
  return error.code === "conflict" || error.fieldErrors?.version !== undefined;
}

/**
 * Ordinary edits can fail because the record changed concurrently or became
 * locked (Published/Archived) on the server. Either way the officer needs a
 * Reload path without losing their draft.
 */
export function isRecordEditReloadError(
  error:
    { code?: string; message?: string; fieldErrors?: Record<string, string> } | null | undefined,
): boolean {
  if (!error) return false;
  if (isVersionConflictError(error)) return true;
  const fields = error.fieldErrors;
  return Boolean(
    fields &&
    (fields.record !== undefined ||
      fields.corrections !== undefined ||
      fields.reason !== undefined),
  );
}

export function validateStatusReason(
  reason: string,
  confirm: RecordTransition["confirm"],
): string | undefined {
  if (confirm !== "archive" && confirm !== "unpublish") return undefined;
  const length = Array.from(reason.trim()).length;
  if (length < 10 || length > 500) return "Write a reason between 10 and 500 characters.";
  return undefined;
}

// Lesson 1: action help lives inside the reason dialog's header, never as
// loose "?" buttons beside the footer actions.
export function recordReasonHelp(
  confirm: RecordTransition["confirm"],
): "records.action-archive" | "records.action-unpublish" | "records.action-publish" | undefined {
  if (confirm === "archive") return "records.action-archive";
  if (confirm === "unpublish") return "records.action-unpublish";
  if (confirm === "publish") return "records.action-publish";
  return undefined;
}

export type RecordFieldDraft = { title: string; type: string; docDate: string };

export type RecordFieldConflict = {
  field: keyof RecordFieldDraft;
  label: string;
  base: string;
  latest: string;
  draft: string;
};

/**
 * Deterministic signature of a record snapshot's displayed values and version,
 * used to detect whether a reload actually delivered new data.
 */
export function recordSnapshotKey(
  record:
    | Pick<AdminRecord, "id" | "updatedAt" | "status" | "title" | "type" | "docDate">
    | null
    | undefined,
): string {
  if (!record) return "";
  return JSON.stringify([
    record.id,
    record.updatedAt ?? "",
    record.status,
    record.title,
    record.type,
    record.docDate,
  ]);
}

/**
 * Preserves fields the officer changed relative to their opened baseline while
 * adopting concurrent server updates on fields the officer did not touch.
 */
export function rebaseRecordDraft(
  base: RecordFieldDraft,
  draft: RecordFieldDraft,
  latest: Pick<AdminRecord, "title" | "type" | "docDate">,
): RecordFieldDraft {
  return {
    title: draft.title !== base.title ? draft.title : latest.title,
    type: draft.type !== base.type ? draft.type : latest.type,
    docDate: draft.docDate !== base.docDate ? draft.docDate : latest.docDate,
  };
}

/**
 * Lists fields edited by both the local officer and a competing save to
 * different values so the dialog can display both and require deliberate review.
 */
export function findRecordFieldConflicts(
  base: RecordFieldDraft,
  draft: RecordFieldDraft,
  latest: Pick<AdminRecord, "title" | "type" | "docDate">,
): RecordFieldConflict[] {
  const fields: ReadonlyArray<{ field: keyof RecordFieldDraft; label: string }> = [
    { field: "title", label: "Title" },
    { field: "type", label: "Type" },
    { field: "docDate", label: "Document date" },
  ];
  const conflicts: RecordFieldConflict[] = [];
  for (const { field, label } of fields) {
    if (
      draft[field] !== base[field] &&
      latest[field] !== base[field] &&
      draft[field] !== latest[field]
    ) {
      conflicts.push({
        field,
        label,
        base: base[field],
        latest: latest[field],
        draft: draft[field],
      });
    }
  }
  return conflicts;
}

/**
 * Resolves a local draft against a newer server snapshot. Untouched fields
 * always follow the latest saved values; competing edits on the same field
 * follow the officer's explicit choice.
 */
export function resolveRecordDraftWithLatest(
  base: RecordFieldDraft,
  draft: RecordFieldDraft,
  latest: Pick<AdminRecord, "title" | "type" | "docDate">,
  strategy: "use-latest-on-conflicts" | "keep-draft-on-conflicts",
): RecordFieldDraft {
  if (strategy === "keep-draft-on-conflicts") {
    return rebaseRecordDraft(base, draft, latest);
  }
  return {
    title: latest.title !== base.title ? latest.title : draft.title,
    type: latest.type !== base.type ? latest.type : draft.type,
    docDate: latest.docDate !== base.docDate ? latest.docDate : draft.docDate,
  };
}

export type RecordFormErrorItem = { fieldId: string; message: string; label?: string };

const RECORD_FORM_FIELD_LABELS: Readonly<Record<string, string>> = {
  title: "Title",
  type: "Type",
  docDate: "Document date",
  file: "Attach file",
};

/**
 * Builds ErrorSummary items whose anchors always point to a real focusable
 * element, and surfaces form-level server failures (such as conflict,
 * upstream_error, or rate_limited) that carry no per-field errors.
 */
export function recordFormErrorItems({
  clientErrors,
  serverError,
  fileError,
  formId,
  fieldPrefix,
}: {
  clientErrors: Readonly<Record<string, string>>;
  serverError?: {
    message: string;
    fieldErrors?: Readonly<Record<string, string>>;
  } | null;
  fileError?: string;
  formId: string;
  fieldPrefix: string;
}): RecordFormErrorItem[] {
  const items: RecordFormErrorItem[] = [];
  const serverFields = serverError?.fieldErrors ?? {};
  const mergedEditable: Record<string, string> = {};
  for (const field of Object.keys(RECORD_FORM_FIELD_LABELS)) {
    const serverMessage = serverFields[field];
    if (serverMessage) mergedEditable[field] = serverMessage;
  }
  for (const [field, message] of Object.entries(clientErrors)) {
    if (message) mergedEditable[field] = message;
  }
  if (fileError) mergedEditable.file = fileError;

  const nonEditableServerEntries = Object.entries(serverFields).filter(
    ([field, message]) => Boolean(message) && !(field in RECORD_FORM_FIELD_LABELS),
  );
  const hasServerEditableError = Object.keys(serverFields).some(
    (field) => field in RECORD_FORM_FIELD_LABELS && Boolean(serverFields[field]),
  );

  if (serverError?.message && !hasServerEditableError) {
    items.push({ fieldId: formId, message: serverError.message });
  }
  for (const [field, message] of Object.entries(mergedEditable)) {
    const knownLabel = RECORD_FORM_FIELD_LABELS[field];
    items.push({
      fieldId: knownLabel ? `${fieldPrefix}-${field}` : formId,
      message,
      label: knownLabel ?? `${field.slice(0, 1).toUpperCase()}${field.slice(1)}`,
    });
  }
  for (const [field, message] of nonEditableServerEntries) {
    if (serverError?.message && serverError.message.includes(message)) continue;
    items.push({
      fieldId: formId,
      message,
      label: `${field.slice(0, 1).toUpperCase()}${field.slice(1)}`,
    });
  }
  return items;
}

export function diffRecordFields(
  record: Pick<AdminRecord, "title" | "type" | "docDate">,
  draft: RecordFieldDraft,
): Array<{ label: string; from: string; to: string }> {
  const changes: Array<{ label: string; from: string; to: string }> = [];
  if (draft.title !== record.title)
    changes.push({ label: "Title", from: record.title, to: draft.title });
  if (draft.type !== record.type)
    changes.push({ label: "Type", from: record.type, to: draft.type });
  if (draft.docDate !== record.docDate)
    changes.push({ label: "Document date", from: record.docDate, to: draft.docDate });
  return changes;
}

/**
 * Delete payload for deleteEntityAction: kind/id/reason plus the rendered
 * version. The server rejects `patch`, so deletion never sends one, and it
 * requires `expectedUpdatedAt` (lesson 17), so the caller threads the
 * version from the authorized reader data.
 */
export function buildRecordDeletePayload(
  id: string,
  reason: string,
  options?: { expectedUpdatedAt?: string | null },
): {
  kind: "record";
  id: string;
  reason: string;
  expectedUpdatedAt?: string;
} {
  const version = options?.expectedUpdatedAt;
  return {
    kind: "record",
    id,
    reason,
    ...(version ? { expectedUpdatedAt: version } : {}),
  };
}

/**
 * Page the authorized history snapshot without repeating events on Retry.
 *
 * The kit's history view calls this loader with no cursor, so paging has to be
 * sequential. It also runs mount effects twice in development (StrictMode) and
 * discards the first result, so a second call while the first is still in
 * flight must repeat the same page instead of skipping ten events.
 */
export function createRecordHistoryPager<T>(load: () => Promise<readonly T[]>) {
  let generation = 0;
  let snapshot: readonly T[] | null = null;
  let offset = 0;
  let inflight: Promise<{ events: T[]; nextCursor: string | null }> | null = null;
  const next = (): Promise<{ events: T[]; nextCursor: string | null }> => {
    if (inflight) return inflight;
    const started = generation;
    const page = (async () => {
      const eventsForView = snapshot ?? (await load());
      if (generation !== started) return { events: [], nextCursor: null };
      snapshot = eventsForView;
      const events = snapshot.slice(offset, offset + 10);
      offset += events.length;
      return { events, nextCursor: offset < snapshot.length ? String(offset) : null };
    })();
    inflight = page;
    const release = () => {
      if (inflight === page) inflight = null;
    };
    void page.then(release, release);
    return page;
  };
  return Object.assign(next, {
    reset: () => {
      generation += 1;
      snapshot = null;
      offset = 0;
      inflight = null;
    },
  });
}

/** A transport failure may follow a save: require a fresh read before retrying. */
export async function runRecordWrite<T>(
  write: () => Promise<AdminResult<T>>,
): Promise<AdminResult<T>> {
  try {
    return await write();
  } catch {
    return {
      ok: false,
      error: {
        code: "upstream_error",
        message:
          "Could not confirm the save. Your changes are kept. Reload and review before trying again.",
        fieldErrors: { version: "Reload and review before trying again." },
      },
    };
  }
}
