import { formatAdminDate } from "@/components/admin/shared/format-date";
import { optionValues } from "@/domain/site-settings";
import type {
  AdminAttendanceDisplayStatus,
  AdminAttendanceStatus,
  AdminMeeting,
} from "@/domain/admin-data";

export type MeetingLike = Pick<AdminMeeting, "id" | "title" | "date" | "location">;
export type MeetingDateStatus = "Past" | "Today" | "Upcoming";
export type AttendanceLike = {
  officerId: string;
  name: string;
  status: AdminAttendanceDisplayStatus;
};
export type AgendaItemLike = { time: string; label: string };

export type AttendanceSummary = {
  present: number;
  late: number;
  excused: number;
  unexcused: number;
  notRecorded: number;
  recorded: number;
  attended: number;
  percentage: number | null;
};

function parseDateKey(value: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  return { year, month, day };
}

function dateAtUtcNoon(value: string): Date | null {
  const parts = parseDateKey(value);
  return parts ? new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12)) : null;
}

export function getMeetingDateStatus(date: string, today: string): MeetingDateStatus {
  if (!parseDateKey(date) || !parseDateKey(today)) return "Past";
  if (date < today) return "Past";
  return date === today ? "Today" : "Upcoming";
}

export function calculateAttendance(
  attendance: readonly Pick<AttendanceLike, "status">[],
): AttendanceSummary {
  const summary = attendance.reduce<AttendanceSummary>(
    (counts, row) => {
      switch (row.status) {
        case "Present":
          counts.present += 1;
          break;
        case "Late":
          counts.late += 1;
          break;
        case "Excused":
          counts.excused += 1;
          break;
        case "Unexcused":
          counts.unexcused += 1;
          break;
        case "Not recorded":
          counts.notRecorded += 1;
          break;
      }
      return counts;
    },
    {
      present: 0,
      late: 0,
      excused: 0,
      unexcused: 0,
      notRecorded: 0,
      recorded: 0,
      attended: 0,
      percentage: null,
    },
  );
  summary.recorded = summary.present + summary.late + summary.excused + summary.unexcused;
  summary.attended = summary.present + summary.late;
  summary.percentage =
    summary.recorded === 0 ? null : Math.round((summary.attended / summary.recorded) * 100);
  return summary;
}

export function calculateActiveAttendance(
  attendance: readonly AttendanceLike[],
  activeOfficerIds: ReadonlySet<string>,
): AttendanceSummary {
  return calculateAttendance(attendance.filter((row) => activeOfficerIds.has(row.officerId)));
}

export function getUnrecordedOfficerIds(rows: readonly { id: string; status: string }[]): string[] {
  return rows.filter((row) => row.status === "Not recorded").map((row) => row.id);
}

export function validateTimeRange(start: string, end: string): string | undefined {
  const startMinutes = timeMinutes(start);
  const endMinutes = timeMinutes(end);
  if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) {
    return "End time must be after start time";
  }
  return undefined;
}

function timeMinutes(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function formatOneTime(value: string): string {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match || timeMinutes(value) === null) return "";
  const hours = Number(match[1]);
  const hour12 = hours % 12 || 12;
  return `${hour12}:${match[2]} ${hours < 12 ? "AM" : "PM"}`;
}

export function formatTimeRange(start: string, end: string): string {
  const startLabel = formatOneTime(start);
  const endLabel = formatOneTime(end);
  return startLabel && endLabel ? `${startLabel} – ${endLabel}` : "";
}

function parseOneTime(value: string): string | null {
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 1 || hour > 12 || minute > 59) return null;
  const period = match[3]?.toUpperCase();
  const hour24 = (hour % 12) + (period === "PM" ? 12 : 0);
  return `${String(hour24).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function parseTimeRange(value: string): { start: string; end: string } {
  const match = /^(.*?)\s*[–—-]\s*(.*?)$/.exec(value.trim());
  if (!match) return { start: "", end: "" };
  return {
    start: parseOneTime(match[1] ?? "") ?? "",
    end: parseOneTime(match[2] ?? "") ?? "",
  };
}

export function focusMeetingError(fieldId: string): void {
  const target = document.getElementById(fieldId);
  if (!(target instanceof HTMLElement)) return;

  target.focus({ preventScroll: true });
  const form = target.closest("form");
  const summary = form?.querySelector<HTMLElement>(".admin-kit-error-summary");
  const container = target.closest<HTMLElement>(".admin-kit-dialog__body");
  if (!summary || !container) {
    target.scrollIntoView({ block: "nearest" });
    return;
  }

  const containerTop = container.getBoundingClientRect().top;
  const scrollTop = container.scrollTop;
  const contentTop = (element: HTMLElement) =>
    element.getBoundingClientRect().top - containerTop + scrollTop;
  const lower = Math.max(
    0,
    contentTop(summary) + summary.offsetHeight - container.clientHeight + 8,
    contentTop(target) + target.offsetHeight - container.clientHeight + 8,
  );
  const upper = Math.min(
    container.scrollHeight - container.clientHeight,
    contentTop(summary) - 8,
    contentTop(target) - 8,
  );

  if (lower <= upper) {
    container.scrollTop = Math.min(Math.max(scrollTop, lower), upper);
    return;
  }

  const targetLower = Math.max(
    0,
    contentTop(target) + target.offsetHeight - container.clientHeight + 8,
  );
  const targetUpper = Math.min(
    container.scrollHeight - container.clientHeight,
    contentTop(target) - 8,
  );
  container.scrollTop =
    targetLower <= targetUpper
      ? Math.min(Math.max(scrollTop, targetLower), targetUpper)
      : targetLower;
}

export function getCalendarWeeks(year: number, monthIndex: number): (number | null)[][] {
  const firstWeekday = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  const dayCount = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const cells: (number | null)[] = Array.from({ length: firstWeekday }, () => null);
  for (let day = 1; day <= dayCount; day += 1) cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (number | null)[][] = [];
  for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7));
  return weeks;
}

export function moveAgendaItem<T>(items: readonly T[], index: number, offset: -1 | 1): T[] {
  const destination = index + offset;
  if (index < 0 || index >= items.length || destination < 0 || destination >= items.length)
    return [...items];
  const moved = [...items];
  const [item] = moved.splice(index, 1);
  if (item !== undefined) moved.splice(destination, 0, item);
  return moved;
}

export function getManilaDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  return `${values.get("year") ?? "0000"}-${values.get("month") ?? "00"}-${values.get("day") ?? "00"}`;
}

export function formatMeetingDate(date: string, style: "short" | "long" = "short"): string {
  const parsed = dateAtUtcNoon(date);
  if (!parsed) return "Date unavailable";
  return formatAdminDate(date, { weekday: style === "long" });
}

export function getNextSessionTitle(meetings: readonly MeetingLike[]): string {
  const numbers = meetings.flatMap((meeting) => {
    const match = /Council Regular Session\s+(\d+)$/i.exec(meeting.title.trim());
    return match ? [Number(match[1])] : [];
  });
  const nextNumber = numbers.length > 0 ? Math.max(...numbers) + 1 : meetings.length + 1;
  return `Council Regular Session ${nextNumber}`;
}

export function getPreviousMeetingLocation(meetings: readonly MeetingLike[]): string {
  const recent = [...meetings].sort((left, right) => right.date.localeCompare(left.date))[0];
  return recent?.location.trim() || "SSC Conference Hall";
}

export function isWeekday(date: string): boolean {
  const parsed = dateAtUtcNoon(date);
  if (!parsed) return false;
  const weekday = parsed.getUTCDay();
  return weekday !== 0 && weekday !== 6;
}

export function toIsoDate(year: number, monthIndex: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function toMonthKey(year: number, monthIndex: number): string {
  return `${String(year).padStart(4, "0")}-${String(monthIndex + 1).padStart(2, "0")}`;
}

export function formatMonthLabel(year: number, monthIndex: number): string {
  return new Intl.DateTimeFormat("en-PH", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, monthIndex, 15, 12)));
}

export const MEETING_TYPES = optionValues(undefined, "meetingTypes");
export type MeetingTypeFilter = (typeof MEETING_TYPES)[number];
export type MeetingWhen = "upcoming" | "past" | "all";
export type MeetingSort = "soonest" | "latest";

export const MEETING_PAGE_SIZE = 10;
export const MEETING_PAGE_SIZE_DESKTOP = 25;
export const MEETING_PHONE_MAX_WIDTH = 767;

export function meetingPageSizeForWidth(width: number): number {
  return width <= MEETING_PHONE_MAX_WIDTH ? MEETING_PAGE_SIZE : MEETING_PAGE_SIZE_DESKTOP;
}

export function parseMeetingWhen(value: string | null): MeetingWhen {
  return value === "past" || value === "all" ? value : "upcoming";
}

export function parseMeetingSort(value: string | null): MeetingSort {
  return value === "latest" ? "latest" : "soonest";
}

export function parseMeetingPage(value: string | null): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
}

export function parseMeetingTypes(
  value: string | null,
  allowed: readonly string[] = MEETING_TYPES,
): string[] {
  if (!value) return [];
  const valid = new Set(allowed);
  return [
    ...new Set(
      value
        .split(",")
        .map((entry) => entry.trim())
        .filter((entry) => valid.has(entry)),
    ),
  ];
}

export function parseMeetingDate(value: string | null): string | null {
  return value && parseDateKey(value) ? value : null;
}

export type MeetingFilterState = {
  q: string;
  when: MeetingWhen;
  types: readonly string[];
  date: string | null;
};

export function filterMeetings(
  meetings: readonly AdminMeeting[],
  filters: MeetingFilterState,
  today: string,
): AdminMeeting[] {
  const term = filters.q.trim().toLocaleLowerCase();
  return meetings.filter((meeting) => {
    const dateStatus = getMeetingDateStatus(meeting.date, today);
    if (filters.when === "upcoming" && dateStatus === "Past") return false;
    if (filters.when === "past" && dateStatus !== "Past") return false;
    if (filters.types.length > 0 && !filters.types.includes(meeting.meetingType)) return false;
    if (filters.date && meeting.date !== filters.date) return false;
    if (term) {
      const hay = `${meeting.title} ${meeting.location}`.toLocaleLowerCase();
      if (!hay.includes(term)) return false;
    }
    return true;
  });
}

export function sortMeetings(meetings: readonly AdminMeeting[], sort: MeetingSort): AdminMeeting[] {
  const ordered = [...meetings];
  ordered.sort((left, right) =>
    sort === "soonest"
      ? left.date.localeCompare(right.date) || left.title.localeCompare(right.title)
      : right.date.localeCompare(left.date) || left.title.localeCompare(right.title),
  );
  return ordered;
}

export function countMeetingsByType(
  meetings: readonly AdminMeeting[],
  filters: Omit<MeetingFilterState, "types">,
  today: string,
): Record<string, number> {
  const base = filterMeetings(meetings, { ...filters, types: [] }, today);
  const counts: Record<string, number> = {};
  for (const type of MEETING_TYPES) counts[type] = 0;
  for (const meeting of base) counts[meeting.meetingType] = (counts[meeting.meetingType] ?? 0) + 1;
  return counts;
}

/**
 * Zero-count TYPE options lead to a guaranteed empty table, so they stay
 * hidden until the officer picks them (visible again for unticking).
 */
export function showMeetingTypeOption(
  count: number,
  selectedTypes: readonly string[],
  value: string,
): boolean {
  return count > 0 || selectedTypes.includes(value);
}

/** K11: sorted unique YYYY-MM-DD keys of meetings carrying a valid date, fed
 * to the kit date group so days with meetings render dots. */
export function meetingDateKeys(meetings: readonly Pick<AdminMeeting, "date">[]): string[] {
  const keys = new Set<string>();
  for (const meeting of meetings) {
    if (parseDateKey(meeting.date)) keys.add(meeting.date);
  }
  return [...keys].sort();
}

// O6: true when at least one row carries a time (else the Time column hides).
export function meetingsHaveTime(meetings: readonly Pick<AdminMeeting, "timeLabel">[]): boolean {
  return meetings.some((meeting) => meeting.timeLabel.trim() !== "");
}

/** True when at least one visible row carries a place (else the Place column hides). */
export function meetingsHavePlace(meetings: readonly Pick<AdminMeeting, "location">[]): boolean {
  return meetings.some((meeting) => meeting.location.trim() !== "");
}

export function clampMeetingPage(page: number, pageCount: number): number {
  return Math.min(Math.max(page, 1), Math.max(pageCount, 1));
}

export function paginateMeetings<T>(rows: readonly T[], page: number, pageSize: number): T[] {
  const safe = clampMeetingPage(page, Math.max(1, Math.ceil(rows.length / pageSize)));
  return rows.slice((safe - 1) * pageSize, safe * pageSize);
}

export function formatMeetingDay(date: string): string {
  const parsed = dateAtUtcNoon(date);
  if (!parsed) return date;
  return formatAdminDate(date, { weekday: true });
}

export function formatDateToken(date: string): string {
  const parsed = dateAtUtcNoon(date);
  if (!parsed) return date;
  return formatAdminDate(date);
}

export function formatTimeShort(value: string): string {
  const label = formatOneTime(value);
  return label.replace(" ", "\u00a0");
}

export function meetingTimeCell(timeLabel: string): string {
  // The spaced en dash is kept on purpose: "4:00 PM – 6:00 PM" reads as a
  // range, while "4:00 PM–6:00 PM" reads as one broken token.
  const value = timeLabel.trim();
  return value ? value.replace(" - ", " – ") : "";
}

export function isPastMeeting(date: string, today: string): boolean {
  return getMeetingDateStatus(date, today) === "Past";
}

export function meetingMetaLine(
  meeting: Pick<AdminMeeting, "date" | "timeLabel" | "location">,
): string {
  const parts: string[] = [formatMeetingDay(meeting.date)];
  const time = meeting.timeLabel.trim();
  if (time) {
    const [first] = time.split("–").map((entry) => entry.trim());
    if (first) parts.push(first);
  }
  const place = meeting.location.trim();
  if (place) parts.push(place);
  return parts.join(" · ");
}

export function meetingAttendanceLabel(
  meeting: Pick<AdminMeeting, "attendance">,
  activeOfficerIds: ReadonlySet<string>,
): string {
  const rows = meeting.attendance.filter((row) => activeOfficerIds.has(row.officerId));
  const total = rows.length;
  if (total === 0) return "—";
  const attended = rows.filter((row) => row.status === "Present" || row.status === "Late").length;
  const recorded = rows.filter((row) => row.status !== "Not recorded").length;
  if (recorded === 0) return "—";
  return `${attended} of ${total}`;
}

export function meetingsPageHref(
  current: URLSearchParams,
  next: {
    q?: string;
    when?: MeetingWhen;
    types?: readonly string[];
    date?: string | null;
    sort?: MeetingSort;
    page?: number;
    meeting?: string | null;
  },
): string {
  const params = new URLSearchParams(current.toString());
  if (next.q !== undefined) {
    if (next.q.trim()) params.set("q", next.q.trim());
    else params.delete("q");
  }
  if (next.when !== undefined) {
    // Legacy links fall back to status when Upcoming removes the when key.
    params.delete("status");
    if (next.when === "upcoming") params.delete("when");
    else params.set("when", next.when);
  }
  if (next.types !== undefined) {
    if (next.types.length === 0) params.delete("type");
    else params.set("type", [...next.types].sort().join(","));
  }
  if (next.date !== undefined) {
    if (next.date) params.set("date", next.date);
    else params.delete("date");
  }
  if (next.sort !== undefined) {
    if (next.sort === "soonest") params.delete("sort");
    else params.set("sort", next.sort);
  }
  if (next.page !== undefined) {
    if (next.page <= 1) params.delete("page");
    else params.set("page", String(next.page));
  }
  if (next.meeting !== undefined) {
    if (next.meeting) params.set("meeting", next.meeting);
    else params.delete("meeting");
  }
  const suffix = params.toString();
  return suffix ? `/admin/meetings?${suffix}` : "/admin/meetings";
}

/**
 * Fix round 1 (O3): character counters show only within 20% of the limit.
 * Returns the max length for the kit field when the value is near the limit,
 * otherwise undefined (no counter, no native cap; the server still enforces
 * the limit and the form surfaces it as an inline error).
 */
export function nearLimitMaxLength(value: string, max: number): number | undefined {
  if (max <= 0) return undefined;
  return Array.from(value).length >= Math.ceil(max * 0.8) ? max : undefined;
}

/** Human label for an attendance status, including the unrecorded state. */
export function attendanceStatusLabel(status: AdminAttendanceStatus | null): string {
  if (status === null) return "Not recorded";
  if (status === "Unexcused") return "Unexcused";
  return status;
}

export type AttendanceChange = { officerId: string; officerName: string; from: string; to: string };

/**
 * Fix round 1 (visual #1, F2): diff a staged attendance correction draft
 * against the recorded roster for the "Review correction" step.
 */
export function buildAttendanceChanges(
  officers: readonly { id: string; name: string }[],
  before: ReadonlyMap<string, AdminAttendanceStatus | null>,
  after: ReadonlyMap<string, AdminAttendanceStatus | null>,
): AttendanceChange[] {
  const changes: AttendanceChange[] = [];
  for (const officer of officers) {
    const from = before.get(officer.id) ?? null;
    const to = after.get(officer.id) ?? null;
    if (from !== to) {
      changes.push({
        officerId: officer.id,
        officerName: officer.name,
        from: attendanceStatusLabel(from),
        to: attendanceStatusLabel(to),
      });
    }
  }
  return changes;
}

/** Creation modes do not change the stored Manila-date-derived status. */
export function validateMeetingCreationDate(
  date: string,
  today: string,
  mode: "schedule" | "past",
): string | undefined {
  if (!date) return "Date is required";
  if (!parseDateKey(date)) return "Choose a valid date";
  if (mode === "past" && date > today) return "Date must be today or earlier";
  if (mode === "schedule" && date < today) return "Date must be today or later";
  return undefined;
}

/** Clear incompatible search filters so the newly recorded meeting is visible. */
export function recordedMeetingHref(meeting: Pick<AdminMeeting, "id" | "date">): string {
  return meetingsPageHref(new URLSearchParams(), {
    when: "all",
    date: meeting.date,
    meeting: meeting.id,
    sort: "latest",
    page: 1,
  });
}
