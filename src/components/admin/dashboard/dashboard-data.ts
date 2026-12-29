import { formatMoney } from "@/domain/fixture";
import { formatAdminDate } from "@/components/admin/shared/format-date";
import type { TermSemester } from "@/domain/terms";
import { manilaTodayISO as manilaToday } from "@/domain/terms";
import { buildRecordsHref } from "@/components/admin/records/records-helpers";
import { isValidIsoDate } from "@/components/admin/records/records-helpers";

// Single canonical date helpers: manilaToday is the shared domain clock and
// isValidIsoDate is the records-validated calendar check. Both are re-exported
// below so the dashboard barrel keeps its existing surface.
export { manilaToday };
export { isValidIsoDate };

export type AttentionKind = "message" | "record" | "expense" | "payment" | "excuse";

export type AttentionItem = {
  key: string;
  kind: AttentionKind;
  href: string;
  title: string;
  meta: string;
};

export type AttentionResult = {
  items: AttentionItem[];
  empty: boolean;
};

export type AttentionMessage = {
  id: string;
  sender: string;
  topic: string;
  date: string;
  status: string;
};

export type AttentionRecord = {
  id: string;
  title: string;
  docDate: string;
  status: string;
};

export type AttentionExpense = {
  receipt: string;
  description: string;
  amountCents: number;
  transactedOn: string;
  status: string;
};

export function meetingTitle(meeting: { title?: string | null; label?: string | null }): string {
  return meeting.label?.trim() || meeting.title?.trim() || "Council meeting";
}

function parseIsoDate(dateIso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

export function daysUntil(dateIso: string, now: Date): number {
  const date = parseIsoDate(dateIso);
  const today = parseIsoDate(manilaToday(now));
  if (!date || !today) return Number.NaN;
  return Math.round((date.getTime() - today.getTime()) / 86_400_000);
}

export function isWithinDays(dateIso: string, days: number, now: Date): boolean {
  const diff = daysUntil(dateIso, now);
  return diff >= 0 && diff <= days;
}

export function selectUpcomingMeetings<T extends { date: string }>(
  meetings: readonly T[],
  now: Date,
): T[] {
  const today = manilaToday(now);
  return meetings
    .filter((meeting) => isValidIsoDate(meeting.date) && meeting.date >= today)
    .sort((left, right) => left.date.localeCompare(right.date));
}

function manilaParts(dateIso: string) {
  const date = parseIsoDate(dateIso);
  if (!date) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    weekday: value("weekday"),
    day: value("day"),
    month: value("month"),
    year: value("year"),
  };
}

export function formatTileDate(dateIso: string, now: Date = new Date()): string {
  const days = daysUntil(dateIso, now);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return formatAdminDate(dateIso, { weekday: true });
}

export function formatDateBlock(dateIso: string) {
  const parts = manilaParts(dateIso);
  if (!parts) return { weekday: "", day: dateIso, month: "" };
  return { weekday: parts.weekday, day: parts.day, month: parts.month };
}

export function formatShortDate(dateIso: string): string {
  return formatAdminDate(dateIso);
}

export function formatInDays(days: number): string {
  if (days <= 0) return "today";
  if (days === 1) return "in 1 day";
  return `in ${days} days`;
}

function newestByDate<T>(items: readonly T[], getDate: (item: T) => string): T | null {
  let newest: T | null = null;
  let newestTimestamp = Number.NEGATIVE_INFINITY;
  for (const item of items) {
    const timestamp = Date.parse(getDate(item));
    if (Number.isFinite(timestamp) && timestamp > newestTimestamp) {
      newest = item;
      newestTimestamp = timestamp;
    }
  }
  return newest ?? items[0] ?? null;
}

function oldestByDate<T>(items: readonly T[], getDate: (item: T) => string): T | null {
  let oldest: T | null = null;
  let oldestTimestamp = Number.POSITIVE_INFINITY;
  for (const item of items) {
    const timestamp = Date.parse(getDate(item));
    if (Number.isFinite(timestamp) && timestamp < oldestTimestamp) {
      oldest = item;
      oldestTimestamp = timestamp;
    }
  }
  return oldest ?? items[0] ?? null;
}

export function formatRelativeTime(occurredAtIso: string, nowMs: number): string {
  const occurredAt = Date.parse(occurredAtIso);
  if (!Number.isFinite(occurredAt)) return "recently";
  const diffSeconds = Math.max(0, Math.round((nowMs - occurredAt) / 1000));
  if (diffSeconds < 60) return "just now";
  const minutes = Math.floor(diffSeconds / 60);
  if (minutes < 60) return minutes === 1 ? "1 min ago" : `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return formatShortDate(occurredAtIso);
}

/** The To do block never shows more than this many rows. */
export const MAX_ATTENTION_ROWS = 6;

export function buildAttention(input: {
  messages: readonly AttentionMessage[];
  records: readonly AttentionRecord[];
  expenses: readonly AttentionExpense[];
  pendingPayment?: { payableId: string; unassigned: boolean } | null;
  pendingExcuseCode?: string | null;
}): AttentionResult {
  const freshMessages = input.messages.filter((message) => message.status === "New");
  const waitingRecords = input.records.filter((record) => record.status === "Needs review");
  const openExpenses = input.expenses.filter((expense) => expense.status === "Approved");

  const reviews: AttentionItem[] = [];
  if (input.pendingPayment) {
    reviews.push({
      key: "pending-payments",
      kind: "payment",
      href: `/admin/payments/${encodeURIComponent(input.pendingPayment.payableId)}?status=pending`,
      title: "Review pending payments",
      meta: input.pendingPayment.unassigned
        ? "Submitted this term · Unassigned payable"
        : "Payable for this term",
    });
  }
  if (input.pendingExcuseCode) {
    reviews.push({
      key: "pending-excuses",
      kind: "excuse",
      href: `/admin/event-attendance/${encodeURIComponent(input.pendingExcuseCode)}/upgrade`,
      title: "Review pending excuses",
      meta: "Event attendance · This term",
    });
  }

  // Group pairs only when needed. Each source keeps its own working destination.
  const rows = [freshMessages, waitingRecords, openExpenses].reduce(
    (total, group) => total + (group.length > 2 ? 1 : group.length),
    reviews.length,
  );
  const individualLimit = rows > MAX_ATTENTION_ROWS ? 1 : 2;
  const newestMessage = newestByDate(freshMessages, (message) => message.date);
  const messageRows: AttentionItem[] =
    freshMessages.length > individualLimit
      ? [
          {
            key: "messages-summary",
            kind: "message",
            href: "/admin/messages?status=New",
            title: `${freshMessages.length} new messages`,
            meta: newestMessage?.date ?? "",
          },
        ]
      : freshMessages.map((message) => ({
          key: `message-${message.id}`,
          kind: "message" as const,
          href: `/admin/messages?id=${encodeURIComponent(message.id)}`,
          title: `${message.topic} from ${message.sender.trim() || "Anonymous"}`,
          meta: message.date,
        }));
  const newestRecord = newestByDate(waitingRecords, (record) => record.docDate);
  const recordRows: AttentionItem[] =
    waitingRecords.length > individualLimit
      ? [
          {
            key: "records-summary",
            kind: "record",
            href: buildRecordsHref({ status: "Waiting for review" }),
            title: `${waitingRecords.length} records are waiting for review`,
            meta: newestRecord ? formatShortDate(newestRecord.docDate) : "",
          },
        ]
      : waitingRecords.map((record) => ({
          key: `record-${record.id}`,
          kind: "record" as const,
          href: `/admin/records?id=${encodeURIComponent(record.id)}`,
          title: record.title,
          meta: formatShortDate(record.docDate),
        }));
  // The oldest unreceipted expense is the one an officer should clear first,
  // so the summary date is the OLDEST transactedOn, not the newest.
  const oldestExpense = oldestByDate(openExpenses, (expense) => expense.transactedOn);
  const expenseRows: AttentionItem[] =
    openExpenses.length > individualLimit
      ? [
          {
            key: "expenses-summary",
            kind: "expense",
            href: "/admin/finances?status=Approved",
            title: `${openExpenses.length} expenses aren't public yet`,
            meta: oldestExpense ? formatShortDate(oldestExpense.transactedOn) : "",
          },
        ]
      : openExpenses.map((expense) => ({
          key: `expense-${expense.receipt}`,
          kind: "expense" as const,
          href: `/admin/finances?receipt=${encodeURIComponent(expense.receipt)}`,
          title: expense.description,
          meta: `${formatMoney(expense.amountCents)} · ${formatShortDate(expense.transactedOn)}`,
        }));
  const items = [...messageRows, ...recordRows, ...expenseRows, ...reviews];
  return { items, empty: items.length === 0 };
}

/**
 * Every audit action a store can emit, and the words Recent activity uses for
 * it. There is ONE table on purpose: the previous pair (AUDIT_VERBS for the
 * history table, RECENT_VERBS for the feed) drifted apart, so a deletion or an
 * access change fell through to "updated" and an account event read as
 * "a project". An officer must never be told an edit where a deletion happened.
 *
 * `standalone: true` means the phrase is complete on its own, so no entity name
 * is appended. Without it a settings save read "… updated the site settings"
 * followed by nothing, or "… made an update to" with no object at all.
 */
const RECENT_ACTIONS: Record<string, { verb: string; standalone?: true }> = {
  "message.create": { verb: "sent" },
  "message.reply": { verb: "replied to" },
  "message.status": { verb: "changed the status of" },
  "message.note": { verb: "added a note to" },
  "message.correct": { verb: "corrected" },
  "event.create": { verb: "created" },
  "event.update": { verb: "updated" },
  "event.correct": { verb: "corrected" },
  "event.publish": { verb: "published" },
  "event.unpublish": { verb: "unpublished" },
  "event.delete": { verb: "deleted" },
  "project.create": { verb: "created" },
  "project.update": { verb: "updated" },
  "project.visibility": { verb: "changed the visibility of" },
  "project.correct": { verb: "corrected" },
  "project.delete": { verb: "deleted" },
  "expense.create": { verb: "logged" },
  "expense.update": { verb: "updated" },
  "expense.publish": { verb: "published" },
  "expense.void": { verb: "voided" },
  "expense.correct": { verb: "corrected" },
  "record.create": { verb: "added" },
  "record.update": { verb: "updated" },
  "record.status": { verb: "changed the status of" },
  "record.correct": { verb: "corrected" },
  "record.delete": { verb: "deleted" },
  "meeting.create": { verb: "scheduled" },
  "meeting.update": { verb: "updated" },
  "meeting.correct": { verb: "corrected" },
  "meeting.delete": { verb: "deleted" },
  "attendance.set": { verb: "recorded attendance for" },
  "attendance.correct": { verb: "corrected attendance for" },
  "officer.create": { verb: "added" },
  "officer.update": { verb: "updated" },
  "officer.active": { verb: "changed the access of" },
  "officer.delete": { verb: "removed" },
  "account.invite": { verb: "invited" },
  "account.access": { verb: "changed access for" },
  "account.resend": { verb: "resent the invite for" },
  "account.revoke": { verb: "revoked access for" },
  "account.setup": { verb: "finished setting up" },
  "term.create": { verb: "added" },
  "term.update": { verb: "updated" },
  "term.current": { verb: "set the current term", standalone: true },
  "term.publish": { verb: "published" },
  "term.archive": { verb: "archived" },
  "term.restore": { verb: "restored" },
  "site-settings.save": { verb: "updated the site settings", standalone: true },
  "admin-settings.save": { verb: "updated the admin settings", standalone: true },
  "email.save": { verb: "updated the email settings", standalone: true },
  "email.key_remove": { verb: "removed the sending key", standalone: true },
  "email.test": { verb: "sent a test email", standalone: true },
};

/** The words for an action, or a neutral phrase that never claims a wrong verb. */
export function recentVerb(action: string, hasObject: boolean): string {
  const spec = Object.hasOwn(RECENT_ACTIONS, action) ? RECENT_ACTIONS[action] : undefined;
  if (spec) return spec.verb;
  if (action.endsWith(".hard_delete")) return "permanently deleted";
  return hasObject ? "made a change to" : "made a change";
}

/** True when the phrase stands alone and takes no entity name after it. */
export function recentIsStandalone(action: string): boolean {
  return Object.hasOwn(RECENT_ACTIONS, action) && RECENT_ACTIONS[action]?.standalone === true;
}

export type AuditEntry = {
  id: string;
  occurredAt: string;
  /** The database owns this value, so a legacy row may carry null. */
  actor: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  tombstoneLabel?: string;
  reason?: string | null;
  /** Server-only audit snapshots; the feed projects titles for selected types. */
  before?: unknown;
  after?: unknown;
};

export type SpendingInput = {
  category: string;
  amountCents: number;
  status: string;
  /** Required for term attribution; legacy unscoped callers may omit it. */
  transactedOn?: string;
};

/** Inclusive calendar window for one academic term. ISO YYYY-MM-DD bounds. */
export type TermWindow = {
  startsOn: string;
  endsOn: string;
};

export type CategoryRow = {
  name: string;
  totalCents: bigint;
  percent: number;
  share: number;
  rollup?: true;
};

const MAX_SPENDING_ROWS = 5;
/** Roll-up label for the categories below the top five. */
const OTHER_CATEGORY = "Other";

/**
 * True when the ledger holds an expense at all. It separates "nothing has been
 * logged" from "something is logged but none of it is spending" — a dataset of
 * only ₱0 and credits used to render the first, which is a false statement.
 */
/**
 * Rows the Recent activity block shows before "View all". Four rows fit the
 * block's 22.5rem body at 1440 and 834 with the longest sentences the sandbox
 * produces; a row that wraps to three lines overflows, and then ScrollRegion
 * measures the overflow and makes the region focusable, so the list is still
 * fully reachable by keyboard. The dialog carries the whole feed.
 */
export const ACTIVITY_PREVIEW_ROWS = 4;

export function hasLoggedExpenses(expenses: readonly { status: string }[]): boolean {
  return expenses.some((expense) => expense.status !== "Voided");
}

export function spendingByCategory(
  expenses: readonly SpendingInput[],
  term?: TermWindow | null,
): CategoryRow[] {
  // undefined is the explicit legacy, unscoped API. A requested term that is
  // absent or corrupt must never fall back to all-time figures under a term label.
  if (
    term !== undefined &&
    (term === null ||
      !isValidIsoDate(term.startsOn) ||
      !isValidIsoDate(term.endsOn) ||
      term.startsOn > term.endsOn)
  )
    return [];
  const totals = new Map<string, bigint>();
  const startsOn = term?.startsOn ?? null;
  const endsOn = term?.endsOn ?? null;
  for (const expense of expenses) {
    if (
      expense.status === "Voided" ||
      !Number.isSafeInteger(expense.amountCents) ||
      expense.amountCents <= 0
    ) {
      continue;
    }
    // "Spending this term" must be this term's spending: when a valid term
    // window is given, only dated expenses inside it count. An expense whose
    // date is missing or invalid cannot be attributed to the term, so it is
    // left out rather than mislabelled. Without a term the chart keeps its
    // previous all-expenses behaviour.
    if (startsOn !== null && endsOn !== null && startsOn <= endsOn) {
      if (typeof expense.transactedOn !== "string" || !isValidIsoDate(expense.transactedOn))
        continue;
      if (expense.transactedOn < startsOn || expense.transactedOn > endsOn) continue;
    }
    const total = (totals.get(expense.category) ?? 0n) + BigInt(expense.amountCents);
    totals.set(expense.category, total);
  }
  const ranked = [...totals.entries()]
    .map(([name, totalCents]) => ({ name, totalCents }))
    .sort((left, right) =>
      left.totalCents === right.totalCents ? 0 : left.totalCents > right.totalCents ? -1 : 1,
    );
  const grandTotal = ranked.reduce((sum, row) => sum + row.totalCents, 0n);
  if (grandTotal <= 0n) return [];
  const head = ranked.slice(0, MAX_SPENDING_ROWS);
  const rest = ranked.slice(MAX_SPENDING_ROWS);
  const rows: Pick<CategoryRow, "name" | "totalCents" | "rollup">[] = [...head];
  if (rest.length > 0) {
    // The roll-up is not a ledger category. Reserve a label that is absent
    // from the actual category names, including any categories in the tail.
    let bucket = totals.has(OTHER_CATEGORY) ? "Other categories" : OTHER_CATEGORY;
    for (let suffix = 2; totals.has(bucket); suffix += 1) {
      bucket = `Other categories (${suffix})`;
    }
    rows.push({
      name: bucket,
      totalCents: rest.reduce((sum, row) => sum + row.totalCents, 0n),
      rollup: true,
    });
  }
  // Largest remainder: floor every share, then hand the leftover points to the
  // rows with the biggest fractional part, so the column sums to exactly 100.
  const scaled = rows.map((row) => {
    const hundredths = row.totalCents * 100n;
    return { base: Number(hundredths / grandTotal), remainder: hundredths % grandTotal };
  });
  const leftover = Math.max(0, 100 - scaled.reduce((sum, part) => sum + part.base, 0));
  const rounded = new Set(
    scaled
      .map((part, index) => ({ index, remainder: part.remainder }))
      .sort((left, right) =>
        left.remainder === right.remainder
          ? left.index - right.index
          : left.remainder > right.remainder
            ? -1
            : 1,
      )
      .slice(0, leftover)
      .map((entry) => entry.index),
  );
  return rows.map((row, index) => ({
    name: row.name,
    totalCents: row.totalCents,
    ...(row.rollup ? { rollup: row.rollup } : {}),
    percent: scaled[index].base + (rounded.has(index) ? 1 : 0),
    // One meaning, not two: share equals percent. It used to be normalised to
    // the largest row, which drew Student support's bar the full width of the
    // track beside a "30%" label. On a student portal the mark and the
    // number must be the same number, so the bar is the share of the term.
    share: scaled[index].base + (rounded.has(index) ? 1 : 0),
  }));
}

export function manilaHour(now: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    hour: "numeric",
    hour12: false,
  }).formatToParts(now);
  return Number(parts.find((part) => part.type === "hour")?.value ?? "12") % 24;
}

export function greetingFor(now: Date): string {
  const hour = manilaHour(now);
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/**
 * Words that name a role, not a person. `permissions.ts` falls back to
 * `account.username || account.email || "Council admin"`, so a display name can
 * legitimately be a role word; greeting someone as "Records" is not a person.
 */
const ROLE_WORD =
  /^(council|records|record|finance|finances|meeting|meetings|message|messages|project|projects|admin|administrator|officer|officers|secretary|chair|treasurer|auditor|PIO|public)\b/i;

/** A one-word display name counts as a name only when it reads like one. */
// Compound given names ("Mary-Jane", "Anne-Marie", "O'Neill") are one name,
// so a hyphen and an apostrophe stay inside the token. Splitting on them would
// greet "Mary-Jane Santos" as "Mary" and mis-address the officer.
const CAPITALIZED_NAME = /^[\p{Lu}][\p{L}'’-]*$/u;

/**
 * The person to greet, or "" when there is no person to name. A display name
 * that is really a role ("Records officer", "Council admin") or an account
 * handle must never be read out as a first name.
 */
export function greetingName(displayName: string | null | undefined): string {
  const raw = (displayName ?? "").trim();
  if (!raw || raw.includes("@")) return "";
  const first = raw.split(/\s+/)[0] ?? "";
  if (!first || ROLE_WORD.test(first)) return "";
  if (!/\s/u.test(raw) && !CAPITALIZED_NAME.test(first)) return "";
  return first;
}

export function greetingLine(displayName: string | null | undefined, now: Date): string {
  const firstName = greetingName(displayName);
  const greeting = greetingFor(now);
  return firstName ? `${greeting}, ${firstName}` : greeting;
}

export function formatDashboardDateLine(now: Date, period: string): string {
  const date = formatAdminDate(now);
  return period.trim() ? `${date} · ${period.trim()}` : date;
}

/** Which dashboard blocks a viewer may see, from their permitted sections. */
export function dashboardSectionVisibility(sections: readonly string[]): {
  showMeetings: boolean;
  showSpending: boolean;
} {
  return {
    showMeetings: sections.includes("meetings"),
    showSpending: sections.includes("finances"),
  };
}

/**
 * "1st Semester 2026–27" — the greeting-line term format ART §5 specifies.
 * `terms.ts` keeps its own short-year helper private, so the two-digit tail is
 * derived here rather than reaching across that module.
 */
export function dashboardTermLine(currentTerm: {
  academicYear: string;
  semester: TermSemester;
}): string {
  const match = /^(\d{4})-(\d{4})$/.exec(currentTerm.academicYear);
  const year = match
    ? `${match[1]}–${match[2]?.slice(2)}`
    : currentTerm.academicYear.replace(/(\d{4})-(\d{4})/, "$1–$2");
  const semester =
    currentTerm.semester === "First Semester"
      ? "1st Semester"
      : currentTerm.semester === "Second Semester"
        ? "2nd Semester"
        : "Midyear";
  return `${semester} ${year}`;
}

export function dashboardPeriodLabel(
  currentTerm: { academicYear: string; semester: TermSemester } | null,
  fallbackPeriod: string,
): string {
  if (currentTerm) return dashboardTermLine(currentTerm);
  return fallbackPeriod;
}

/** Display label for an audit actor: never a raw email. */
export function formatActorLabel(
  actor: string | null | undefined,
  options?: {
    viewerEmail?: string | null;
    viewerName?: string | null;
    actorNames?: ReadonlyMap<string, string>;
  },
): string {
  const raw = (actor ?? "").trim();
  const viewerEmail = (options?.viewerEmail ?? "").trim().toLowerCase();
  if (viewerEmail && raw.toLowerCase() === viewerEmail) return "You";
  const viewerName = (options?.viewerName ?? "").trim().toLowerCase();
  if (viewerName && raw.toLowerCase() === viewerName) return "You";
  const names = options?.actorNames;
  const known = names?.get(raw) ?? names?.get(raw.toLowerCase());
  if (known) return known;
  // Privacy (ISO/IEC 27034): an address without a resolved officer name is
  // never decomposed — the local part can identify the officer ("j.dela-cruz"
  // is as good as a name). Fall back neutral instead of leaking it into a
  // row every officer can read.
  if (raw.includes("@")) return "Someone";
  return raw || "Someone";
}

/** Meta line for a meeting: only the parts that are set, else nothing. */
export function meetingMetaLine(timeLabel: string, location: string): string {
  return [timeLabel.trim(), location.trim()].filter(Boolean).join(" · ");
}

/**
 * Generic nouns for every entity type the stores audit, so an activity row that
 * has no resolvable name still says what kind of thing was touched. An unknown
 * type falls back to a neutral noun rather than being mislabelled.
 */
const RECENT_FALLBACK: Record<string, string> = {
  message: "a message",
  event: "an event",
  events: "an event",
  expense: "an expense",
  official_record: "a record",
  record: "a record",
  meeting: "a meeting",
  officer: "an officer",
  project: "a project",
  attendance: "a meeting",
  meeting_attendance: "a meeting",
  account: "an admin account",
  term: "the term",
  academic_term: "the term",
  email: "the email settings",
  admin_settings: "the admin settings",
  admin_setting: "the admin settings",
};

/** Neutral, non-internal noun for an entity type nobody has mapped. */
const GENERIC_ENTITY = "an item";

export function describeEntity(
  entityType: string,
  entityId: string | null,
  names: ReadonlyMap<string, string>,
): string {
  const type = entityType.toLowerCase();
  if (type === "site-settings" || type === "site_settings") return "";
  const generic = Object.hasOwn(RECENT_FALLBACK, type) ? RECENT_FALLBACK[type]! : GENERIC_ENTITY;
  if (!entityId) return generic;
  const known = names.get(`${type}:${entityId}`) ?? names.get(`${entityType}:${entityId}`);
  return known || generic;
}

export type RecentRow = { key: string; text: string; meta: string };

export type RecentActorOptions = {
  viewerEmail?: string;
  viewerName?: string;
  actorNames?: ReadonlyMap<string, string>;
};

function recentGroupKey(entry: AuditEntry, reference: string): string {
  return [
    entry.actor,
    entry.action,
    entry.entityType.toLowerCase(),
    entry.entityId ?? "",
    reference,
  ].join("	");
}

function auditedEntityTitle(entry: AuditEntry): string | undefined {
  if (!["record", "official_record", "event", "events"].includes(entry.entityType.toLowerCase()))
    return undefined;
  // Audit snapshots describe the event. The live locator can now name a renamed
  // entity or a sandbox row created after the original was deleted.
  // Project only the permitted entity's title from the snapshot.
  for (const snapshot of [entry.after, entry.before]) {
    if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) continue;
    if (!Object.hasOwn(snapshot, "title")) continue;
    const title = (snapshot as { title?: unknown }).title;
    if (typeof title === "string" && title.trim()) return title.trim();
  }
  return undefined;
}

export function resolveRecentRows(
  entries: readonly AuditEntry[],
  names: ReadonlyMap<string, string>,
  nowMs: number,
  actors?: RecentActorOptions,
): RecentRow[] {
  const rows: RecentRow[] = [];
  const keys: string[] = [];
  for (const entry of entries) {
    // Read through the same two helpers the tests read, so there is one place
    // that decides which sentence an action produces.
    const reference = recentIsStandalone(entry.action)
      ? ""
      : (entry.tombstoneLabel ??
        auditedEntityTitle(entry) ??
        describeEntity(entry.entityType, entry.entityId, names));
    const label = formatActorLabel(entry.actor, {
      viewerEmail: actors?.viewerEmail,
      viewerName: actors?.viewerName,
      actorNames: actors?.actorNames,
    });
    const verb = recentVerb(entry.action, reference.length > 0);
    const description = reference ? `${label} ${verb} ${reference}` : `${label} ${verb}`;
    const text =
      entry.tombstoneLabel !== undefined && entry.reason
        ? `${description} · ${entry.reason}`
        : description;
    const meta = formatRelativeTime(entry.occurredAt, nowMs);
    const key = recentGroupKey(entry, reference);
    const previous = rows[rows.length - 1];
    if (previous && keys[keys.length - 1] === key) {
      // A no-break space keeps "×3" on one line in the narrow dialog column.
      const count = previous.meta.match(/\s×(\d+)$/);
      const next = count ? Number(count[1]) + 1 : 2;
      previous.meta = `${previous.meta.replace(/\s×\d+$/, "")}\u00a0×${next}`;
    } else {
      // Deliberately NOT the audit id: RecentRow ships to the browser, and an
      // audit id is an internal locator an officer has no use for.
      rows.push({ key: `${entry.action}:${entry.entityType}:${rows.length}`, text, meta });
      keys.push(key);
    }
  }
  return rows;
}

export function formatCategoryMoney(cents: bigint): string {
  const negative = cents < 0n;
  const absolute = negative ? -cents : cents;
  const wholeUnits = absolute / 100n;
  const fraction = String(absolute % 100n).padStart(2, "0");
  const currency = new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(wholeUnits);
  return `${negative ? "-" : ""}${currency}.${fraction}`;
}
