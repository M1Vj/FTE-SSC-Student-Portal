const dateFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Manila",
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});
const timeFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Manila",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

export function formatAdminDate(
  value: string | Date,
  { weekday = false, time = false }: { weekday?: boolean; time?: boolean } = {},
): string {
  const raw = typeof value === "string" ? value.split("#")[0] : value;
  const calendarDay = typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw);
  const date = new Date(calendarDay ? `${raw}T00:00:00Z` : raw);
  if (Number.isNaN(date.getTime()) || (calendarDay && date.toISOString().slice(0, 10) !== raw)) {
    return typeof value === "string" ? value : "Date unavailable";
  }
  const parts = dateFormatter.formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value ?? "";
  const label = `${weekday ? `${part("weekday")} ` : ""}${part("day")} ${part("month")} ${part("year")}`;
  return time ? `${label}, ${timeFormatter.format(date)}` : label;
}
