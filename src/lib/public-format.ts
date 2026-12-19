import {
  formatDateInput,
  MONTH_NAMES,
  MONTH_SHORT,
  parseMeetingDate,
  toISODate,
} from "@/components/admin/shared/date";

const calendarMonthNames = new Set(
  [...MONTH_NAMES, ...MONTH_SHORT, "Sept"].map((month) => month.toLowerCase()),
);

const manilaDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Manila",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function formatPublicDate(value: string): string {
  const legacy = /^\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}$/.test(value) ? parseMeetingDate(value) : null;
  const iso = legacy
    ? `${legacy.year}-${String(legacy.month + 1).padStart(2, "0")}-${String(legacy.day).padStart(2, "0")}`
    : value;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(iso);
  if (!dateOnly && !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(iso)) return value;
  const date = new Date(dateOnly ? `${iso}T00:00:00Z` : iso);
  if (!Number.isFinite(date.getTime())) return value;
  if (dateOnly) {
    return date.toISOString().slice(0, 10) === iso ? formatDateInput(iso) : value;
  }
  const parts = manilaDate.formatToParts(date);
  const part = (type: "year" | "month" | "day") =>
    parts.find((entry) => entry.type === type)?.value ?? "";
  const normalized = `${part("year")}-${part("month")}-${part("day")}`;
  return formatDateInput(normalized);
}

export function formatPublicDateRange(value: string): string {
  if (value.includes("−")) {
    const parts = value.trim().split(/\s*−\s*/);
    const validDay = (part: string) => {
      const isoDay = /^\d{4}-\d{2}-\d{2}$/.test(part);
      const month = part.match(/^\d{1,2}\s+([A-Za-z]{3,9})\s+\d{4}$/)?.[1]?.toLowerCase();
      if (!isoDay && (!month || !calendarMonthNames.has(month))) return false;
      const iso = isoDay ? part : toISODate(part);
      return iso !== "" && formatPublicDate(iso) !== iso;
    };
    if (parts.length === 2 && parts.every(validDay)) {
      return parts.map(formatPublicDate).join("–");
    }
  }
  return value
    .split(/\s*[–—]\s*|\s+-\s+|(?<=\d{4})-(?=\d{1,2}\s)/)
    .map(formatPublicDate)
    .join("–");
}
