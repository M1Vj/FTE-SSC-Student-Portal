import type { AdminMessage } from "@/domain/admin-data";
import type { MessageStatus } from "@/domain/fixture";
import { formatAdminDate } from "@/components/admin/shared/format-date";

export const MESSAGE_STATUSES = [
  "New",
  "In review",
  "Resolved",
] as const satisfies readonly MessageStatus[];

export type MessageStatusFilter = MessageStatus | "All";

/**
 * The server's own id limit. `parseId` in src/server/admin/validation.ts
 * rejects anything longer than 64 characters, so a longer `?id=` can never name
 * a real message: it is dropped here instead of being sent to an action that
 * would refuse it.
 */
export const MESSAGE_ID_MAX = 64;

/** Longest search text kept in the URL, so a paste cannot bloat history. */
export const MESSAGE_QUERY_MAX = 200;

export function parseStatusFilter(value: string | null | undefined): MessageStatusFilter {
  return value === "New" || value === "In review" || value === "Resolved" ? value : "All";
}

/** Narrows a ?id= value to something the store could own, or null. */
export function parseMessageId(value: string | null | undefined): string | null {
  const id = value?.trim() ?? "";
  return id.length > 0 && id.length <= MESSAGE_ID_MAX ? id : null;
}

/** Clamps typed search text before it reaches the URL. */
export function clampQuery(value: string): string {
  return value.length > MESSAGE_QUERY_MAX ? value.slice(0, MESSAGE_QUERY_MAX) : value;
}

export function listTopics(messages: readonly AdminMessage[]): string[] {
  const seen = new Set<string>();
  for (const message of messages) {
    const topic = message.topic.trim();
    if (topic) seen.add(topic);
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}

export function excerpt(text: string, max = 90): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  const limit = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : 90;
  if (limit === 0) return "";
  const characters = Array.from(collapsed);
  if (characters.length <= limit) return collapsed;
  return `${characters.slice(0, limit).join("").trimEnd()}…`;
}

const DATE_MONTHS: Readonly<Record<string, string>> = {
  Jan: "01",
  Feb: "02",
  Mar: "03",
  Apr: "04",
  May: "05",
  Jun: "06",
  Jul: "07",
  Aug: "08",
  Sep: "09",
  Oct: "10",
  Nov: "11",
  Dec: "12",
};

export function messageDateTime(label: string): string | undefined {
  const value = label.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(value);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    const calendarDate = new Date(Date.UTC(year, month - 1, day));
    if (
      calendarDate.getUTCFullYear() === year &&
      calendarDate.getUTCMonth() === month - 1 &&
      calendarDate.getUTCDate() === day &&
      Number.isFinite(Date.parse(value))
    ) {
      return value;
    }
    return undefined;
  }

  const match = /^(\d{1,2}) ([A-Za-z]{3}) (\d{4}), (\d{1,2}):(\d{2}) (AM|PM)$/i.exec(value);
  if (!match) return undefined;
  const day = Number(match[1]);
  const monthLabel = match[2];
  const month = monthLabel
    ? DATE_MONTHS[`${monthLabel[0]?.toUpperCase()}${monthLabel.slice(1).toLowerCase()}`]
    : undefined;
  const year = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const meridiem = match[6]?.toUpperCase();
  if (!month || day < 1 || hour < 1 || hour > 12 || minute > 59 || year < 1000) return undefined;

  let hour24 = hour % 12;
  if (meridiem === "PM") hour24 += 12;
  const monthNumber = Number(month);
  const calendarDate = new Date(Date.UTC(year, monthNumber - 1, day, hour24, minute));
  if (
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() !== monthNumber - 1 ||
    calendarDate.getUTCDate() !== day
  ) {
    return undefined;
  }
  return `${year}-${month}-${String(day).padStart(2, "0")}T${String(hour24).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function plainMessageNoteError(message: string | undefined): string | undefined {
  return message === "Use at least 1 characters." ? "Write a note before saving." : message;
}

export type MessageSort = "newest" | "oldest";

export function parseMessageSort(value: string | null | undefined): MessageSort {
  return value === "oldest" ? "oldest" : "newest";
}

export function parseMessagePage(value: string | null | undefined): number {
  if (!value || !/^[1-9]\d*$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) ? page : 1;
}

export function clampMessagePage(page: number, itemCount: number, pageSize: number): number {
  const pageCount = Math.max(1, Math.ceil(itemCount / Math.max(1, pageSize)));
  return Number.isSafeInteger(page) ? Math.min(Math.max(page, 1), pageCount) : 1;
}

export function messagePageSizeForWidth(width: number): number {
  return width < 768 ? 10 : 25;
}

/**
 * Parses the multi-select `topic` URL value. A single known topic keeps
 * working (old bookmarks), comma-joined values select their union, and
 * unknown values are dropped. An empty array means "all topics".
 */
export function parseMessageTopics(
  value: string | null | undefined,
  known: readonly string[],
): string[] {
  if (!value) return [];
  const allowed = new Set(known);
  const seen = new Set<string>();
  let values: unknown = value.split(",");
  if (value.startsWith("[")) {
    try {
      values = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(values)) return [];
  for (const part of values) {
    if (typeof part !== "string") continue;
    const topic = part.trim();
    if (topic && allowed.has(topic) && !seen.has(topic)) seen.add(topic);
  }
  return known.filter((topic) => seen.has(topic));
}

export type MessageViewState = {
  q?: string;
  status?: MessageStatusFilter;
  topics?: readonly string[];
  sort?: MessageSort;
  page?: number;
  id?: string | null;
};

/** Rebuilds the messages URL from live search params, changing only the keys owned by the caller. */
export function messagesPageHref(
  current: URLSearchParams,
  next: Partial<MessageViewState> & { knownTopics?: readonly string[] },
): string {
  const pick = (key: "q" | "status" | "sort" | "page" | "id"): string | null => {
    if (key === "q" && next.q !== undefined) return next.q;
    if (key === "status" && next.status !== undefined) return next.status;
    if (key === "sort" && next.sort !== undefined) return next.sort;
    if (key === "page" && next.page !== undefined) return String(next.page);
    if (key === "id" && next.id !== undefined) return next.id;
    return current.get(key);
  };
  // Topic values stay opaque here: the explorer owns parsing against the
  // loaded messages, so an untouched topic param passes through verbatim.
  const topicsValue =
    next.topics !== undefined ? serializeTopics(next.topics) : (current.get("topic") ?? "");
  const params = new URLSearchParams(current);
  for (const key of ["q", "status", "topic", "sort", "page", "id"]) params.delete(key);
  const q = (pick("q") ?? "").trim();
  const status = parseStatusFilter(pick("status"));
  const sort = parseMessageSort(pick("sort"));
  const page = parseMessagePage(pick("page"));
  const id = pick("id");
  if (q) params.set("q", q);
  if (status !== "All") params.set("status", status);
  if (topicsValue.trim()) params.set("topic", topicsValue.trim());
  if (sort !== "newest") params.set("sort", sort);
  if (page > 1) params.set("page", String(page));
  if (id) params.set("id", id);
  const query = params.toString();
  return query ? `/admin/messages?${query}` : "/admin/messages";
}

function serializeTopics(topics: readonly string[]): string {
  return topics.some((topic) => topic.includes(",") || topic.startsWith("["))
    ? JSON.stringify(topics)
    : topics.join(",");
}

/** Milliseconds since epoch for sorting; unknown formats sort oldest-first last. */
export function messageTime(message: AdminMessage): number {
  const iso = messageDateTime(message.date);
  if (iso) {
    const parsed = Date.parse(iso.length === 16 ? `${iso}:00Z` : iso);
    if (Number.isFinite(parsed)) return parsed;
  }
  const fallback = Date.parse(message.date);
  return Number.isFinite(fallback) ? fallback : 0;
}

export function sortMessages(messages: readonly AdminMessage[], sort: MessageSort): AdminMessage[] {
  const ranked = messages.map((message, index) => ({ message, index }));
  ranked.sort((left, right) => {
    const delta = messageTime(left.message) - messageTime(right.message);
    if (delta !== 0) return sort === "newest" ? -delta : delta;
    return left.index - right.index;
  });
  return ranked.map((entry) => entry.message);
}

/** Search covers the sender, the topic and the words inside the message. */
function matchesQuery(message: AdminMessage, needle: string): boolean {
  if (!needle) return true;
  return (
    message.sender.toLowerCase().includes(needle) ||
    message.topic.toLowerCase().includes(needle) ||
    message.message.toLowerCase().includes(needle)
  );
}

export function filterMessagesView(
  messages: readonly AdminMessage[],
  filters: { q: string; status: MessageStatusFilter; topics: readonly string[] },
): AdminMessage[] {
  const needle = filters.q.trim().toLowerCase();
  const topicSet = new Set(filters.topics);
  return messages.filter((message) => {
    if (filters.status !== "All" && message.status !== filters.status) return false;
    if (topicSet.size > 0 && !topicSet.has(message.topic.trim())) return false;
    return matchesQuery(message, needle);
  });
}

export function paginateMessages<T>(items: readonly T[], page: number, pageSize: number): T[] {
  const safeSize = Math.max(1, pageSize);
  const safePage = Math.min(Math.max(page, 1), Math.max(1, Math.ceil(items.length / safeSize)));
  return items.slice((safePage - 1) * safeSize, safePage * safeSize);
}

export function countByTopic(messages: readonly AdminMessage[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const message of messages) {
    const topic = message.topic.trim();
    if (topic) counts[topic] = (counts[topic] ?? 0) + 1;
  }
  return counts;
}

/** One sentence naming what is narrowing the list, for the no-match state. */
export function describeActiveFilters(
  query: string,
  status: MessageStatusFilter,
  topics: readonly string[],
): string {
  const parts: string[] = [];
  const text = query.trim();
  if (text) parts.push(`the search “${text}”`);
  if (status !== "All") parts.push(`status ${status}`);
  if (topics.length > 0) parts.push(`topic ${topics.join(", ")}`);
  if (parts.length === 0) return "No filters are on.";
  const list =
    parts.length === 1
      ? (parts[0] ?? "")
      : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1] ?? ""}`;
  return `Showing nothing for ${list}.`;
}

/** First 60 characters for the phone meta line (brief: "a meta line with the first 60 characters"). */
export function messagePreview(message: string): string {
  return excerpt(message, 60);
}

export function canReplyToMessage(options: {
  allowEmailReplies: boolean;
  senderEmail: string | null;
  isSuperAdmin: boolean;
}): boolean {
  // The action needs a super admin (DAL3b), so the button may not appear for
  // a section officer even when the setting is on.
  return (
    options.isSuperAdmin &&
    options.allowEmailReplies &&
    typeof options.senderEmail === "string" &&
    isSafeMailto(options.senderEmail)
  );
}

/**
 * Lesson 3/17: a compare-and-swap write needs the entity version. The page maps
 * each stamped `AdminMessage.updatedAt` into `versions`; an empty version still
 * returns false, so the locked-message escape hatch stays hidden rather than
 * sending a blank stamp, and the reason dialog is never reached.
 */
export function canCorrectMessage(options: {
  allowCorrections: boolean;
  isMessageLocked: boolean;
  version: string;
}): boolean {
  return options.allowCorrections && options.isMessageLocked && options.version.trim() !== "";
}

export function isSafeMailto(email: string): boolean {
  const value = email.trim();
  // A mailto target is a URL, so anything that could add a query, a second
  // recipient or a header (?, &, =, CR, LF) must never reach the href. Percent
  // escapes are refused outright: %0D%0ABcc:… passes a naive character-class
  // check and decodes to a header-injection payload (double encoding defeats a
  // decode-then-check, so there is no safe % to allow).
  return (
    value.length > 2 &&
    value.length <= 254 &&
    !value.includes("%") &&
    /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(value)
  );
}

/**
 * The page's own copy of the allowed status moves (DAL4 enforces
 * MESSAGE_TRANSITIONS server-side; this mirrors it for the UI so the control
 * never offers a move the store would refuse). A Resolved message has no
 * ordinary moves: reopening it is a correction and needs corrections mode on
 * AND a reason, and it cannot be sent at all without a version stamp.
 */
export const MESSAGE_TRANSITIONS: Record<MessageStatus, readonly MessageStatus[]> = {
  New: ["In review", "Resolved"],
  "In review": ["New", "Resolved"],
  Resolved: [],
};

export function needsCorrectionReason(
  current: MessageStatus,
  next: MessageStatus,
  allowCorrections: boolean,
  canCorrect: boolean,
): boolean {
  return (
    canCorrect &&
    allowCorrections &&
    next !== current &&
    !MESSAGE_TRANSITIONS[current].includes(next)
  );
}

/** A Resolved message is locked against ordinary status changes while corrections are off. */
export function isMessageLocked(status: MessageStatus, allowCorrections: boolean): boolean {
  return status === "Resolved" && !allowCorrections;
}

/**
 * The received column keeps its time alongside the shared admin date.
 * Both stored shapes are handled: the fixture label "18 Sep 2026, 9:10 AM" and the
 * ISO timestamp the Supabase store puts in `created_at`.
 */
export function formatReceived(label: string): string {
  const value = label.trim();
  const iso = messageDateTime(value);
  if (!iso) return value;
  const fixture = /^(\d{1,2} [A-Za-z]{3} \d{4})(, .*)$/.exec(value);
  if (fixture) return `${formatAdminDate(iso.slice(0, 10))}${fixture[2]}`;
  const stamp = new Date(iso.length === 16 ? `${iso}:00Z` : iso);
  if (Number.isNaN(stamp.getTime())) return value;
  return formatAdminDate(stamp, { time: true });
}
