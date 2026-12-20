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

function isValidCalendarIsoDate(isoDate: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  const date = new Date(`${isoDate}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === isoDate;
}

export function formatPublicIsoDate(value: string): string | null {
  const legacyMatch = value.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})$/);
  if (legacyMatch) {
    if (!calendarMonthNames.has(legacyMatch[2].toLowerCase())) return null;
    const legacy = parseMeetingDate(value);
    if (!legacy) return null;
    const iso = `${legacy.year}-${String(legacy.month + 1).padStart(2, "0")}-${String(legacy.day).padStart(2, "0")}`;
    return isValidCalendarIsoDate(iso) ? iso : null;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return isValidCalendarIsoDate(value) ? value : null;
  }
  const timestampMatch = value.match(/^(\d{4}-\d{2}-\d{2})T.*(?:Z|[+-]\d{2}:\d{2})$/);
  if (!timestampMatch || !isValidCalendarIsoDate(timestampMatch[1])) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = manilaDate.formatToParts(date);
  const part = (type: "year" | "month" | "day") =>
    parts.find((entry) => entry.type === type)?.value ?? "";
  const normalized = `${part("year")}-${part("month")}-${part("day")}`;
  return isValidCalendarIsoDate(normalized) ? normalized : null;
}

export function formatPublicDate(value: string): string {
  const iso = formatPublicIsoDate(value);
  return iso ? formatDateInput(iso) : value;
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
