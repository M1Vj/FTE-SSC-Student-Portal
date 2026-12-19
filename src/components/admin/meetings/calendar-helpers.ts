import type { AdminMeeting } from "@/domain/admin-data";
import { parseMeetingDate, parseTimeRange } from "./meeting-helpers";

export type MeetingView = "calendar" | "list";
export const MEETING_VIEW_KEY = "fte-admin-meetings-view";

export function parseMeetingView(value: string | null): MeetingView | null {
  return value === "calendar" || value === "list" ? value : null;
}

export function calendarDate(date: Date): string {
  return `${date.getFullYear().toString().padStart(4, "0")}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function moveCalendarDay(key: string, days: number): string {
  const date = new Date(`${key}T12:00:00`);
  date.setDate(date.getDate() + days);
  return calendarDate(date);
}

export function calendarDays(month: string): string[][] {
  const first = `${month.slice(0, 7)}-01`;
  const date = new Date(`${first}T12:00:00`);
  const start = moveCalendarDay(first, -((date.getDay() + 6) % 7));
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0, 12);
  const length = Math.ceil((((date.getDay() + 6) % 7) + last.getDate()) / 7) * 7;
  return Array.from({ length: length / 7 }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => moveCalendarDay(start, week * 7 + day)),
  );
}

export function moveCalendarMonth(month: string, offset: number): string {
  const date = new Date(`${month.slice(0, 7)}-01T12:00:00`);
  date.setMonth(date.getMonth() + offset);
  return calendarDate(date);
}

export function meetingsByDay(meetings: readonly AdminMeeting[]): Map<string, AdminMeeting[]> {
  const days = new Map<string, AdminMeeting[]>();
  for (const meeting of meetings) {
    if (!parseMeetingDate(meeting.date)) continue;
    const day = days.get(meeting.date) ?? [];
    day.push(meeting);
    days.set(meeting.date, day);
  }
  for (const day of days.values()) {
    day.sort((a, b) => {
      const aTime = parseTimeRange(a.timeLabel).start || "99:99";
      const bTime = parseTimeRange(b.timeLabel).start || "99:99";
      return aTime.localeCompare(bTime) || a.title.localeCompare(b.title);
    });
  }
  return days;
}

export function calendarMeetingTime(label: string): string {
  const { start: startTime } = parseTimeRange(label);
  if (!startTime) return label.split(/\s*[–—]\s*/)[0]?.trim() ?? "";
  const [hours, minutes] = startTime.split(":").map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}
