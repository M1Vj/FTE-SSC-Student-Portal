import type { TrashItem, TrashKind, TrashRestoreResult } from "@/server/admin/trash-types";

export function restoreNotice(label: string, data: TrashRestoreResult) {
  const notes = [
    data.skippedLinks.length
      ? "Some links changed after the delete and were left as they are."
      : null,
    data.unavailableFiles
      ? `${data.unavailableFiles === 1 ? "1 file is" : `${data.unavailableFiles} files are`} no longer available.`
      : null,
    data.storageCleanupIncomplete ? "Some files are still being moved back." : null,
  ].filter(Boolean);
  return {
    message: [label ? `“${label}” restored.` : "The item was restored.", ...notes].join(" "),
    warn: notes.length > 0,
  };
}

export const TRASH_KIND_LABELS: Record<TrashKind, string> = {
  project: "Project",
  event: "Event",
  expense: "Expense",
  record: "Record",
  meeting: "Meeting",
  officer: "Officer",
  message: "Message",
  term: "Term",
  payable: "Payable",
  payment_submission: "Payment",
  attendance_event: "Attendance event",
  attendance_excuse: "Attendance excuse",
  uploaded_document: "Document",
  legacy_document: "Catalog entry",
};

const DAY_MS = 86_400_000;
const manilaDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Manila",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const manilaDateTime = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Manila",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

function dayNumber(ms: number) {
  return Date.parse(`${manilaDay.format(ms)}T00:00:00Z`) / DAY_MS;
}

export function kindLabel(kind: string) {
  return TRASH_KIND_LABELS[kind as TrashKind] ?? "Item";
}

export function formatTrashDate(iso: string) {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "Date unavailable";
  const parts = manilaDateTime.formatToParts(ms);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value ?? "";
  return `${part("day")} ${part("month")}, ${part("hour")}:${part("minute")} ${part("dayPeriod")}`;
}

export type Expiry = { text: string; tone: "neutral" | "warning" | "expired" };

export function expiryLabel(expiresAt: string, now: number): Expiry {
  const expires = Date.parse(expiresAt);
  if (Number.isNaN(expires)) return { text: "Expiry unknown", tone: "neutral" };
  if (expires <= now) return { text: "Deleting soon", tone: "expired" };
  const days = dayNumber(expires) - dayNumber(now);
  if (days <= 0) return { text: "Deletes today", tone: "warning" };
  if (days === 1) return { text: "Deletes tomorrow", tone: "warning" };
  return { text: `Deletes in ${days} days`, tone: "neutral" };
}

export function isRestorable(item: TrashItem, now: number) {
  return item.status === "trashed" && Date.parse(item.expiresAt) > now;
}

function plural(count: number, one: string, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}

export function restoreSummary(item: TrashItem) {
  const kind = kindLabel(item.kind).toLowerCase();
  const files = item.objectCount > 0 ? ` and ${plural(item.objectCount, "file")}` : "";
  return `This brings back the ${kind}${files}, with everything deleted along with it.`;
}

export function matchesTrashQuery(item: TrashItem, query: string) {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return true;
  return [item.label, item.reason, item.actor, item.termLabel ?? "", kindLabel(item.kind)].some(
    (value) => value.toLocaleLowerCase().includes(needle),
  );
}

export function trashMeta(item: TrashItem) {
  return [
    kindLabel(item.kind),
    item.kind === "term" ? null : item.termLabel,
    `Deleted by ${item.actor || "an admin"}`,
    formatTrashDate(item.deletedAt),
  ]
    .filter(Boolean)
    .join(" · ");
}
