import { describe, expect, it } from "vitest";
import type { AdminMeeting } from "@/domain/admin-data";
import {
  calendarDays,
  calendarMeetingTime,
  meetingsByDay,
  moveCalendarDay,
  moveCalendarMonth,
  parseMeetingView,
} from "@/components/admin/meetings/calendar-helpers";

describe("meetings calendar", () => {
  it("starts weeks on Monday and includes the full month", () => {
    const days = calendarDays("2026-10").flat();
    expect(days[0]).toBe("2026-09-28");
    expect(days.at(-1)).toBe("2026-11-01");
    expect(days).toHaveLength(35);
    expect(days.filter((day) => day.startsWith("2026-10"))).toHaveLength(31);
  });
  it("moves through leap days and year boundaries without UTC shifts", () => {
    expect(moveCalendarDay("2028-02-28", 1)).toBe("2028-02-29");
    expect(moveCalendarDay("2028-02-29", 1)).toBe("2028-03-01");
    expect(moveCalendarMonth("2026-12", 1)).toBe("2027-01-01");
    expect(moveCalendarMonth("2026-01", -1)).toBe("2025-12-01");
  });
  it("validates the saved view and formats a compact start time", () => {
    expect(parseMeetingView("calendar")).toBe("calendar");
    expect(parseMeetingView("list")).toBe("list");
    expect(parseMeetingView("other")).toBeNull();
    expect(calendarMeetingTime("4:00 PM – 6:00 PM")).toBe("4:00 PM");
    expect(calendarMeetingTime("12:00 PM – 1:00 PM")).toBe("12:00 PM");
    expect(calendarMeetingTime("")).toBe("");
  });
  it("groups valid dates and sorts each day by time", () => {
    const row = {
      id: "a",
      title: "Meeting",
      date: "2026-10-20",
      timeLabel: "4:00 PM – 6:00 PM",
    } as AdminMeeting;
    const days = meetingsByDay([
      row,
      { ...row, id: "b", timeLabel: "9:00 AM – 10:00 AM" },
      { ...row, id: "c", date: "bad" },
    ]);
    expect([...days.keys()]).toEqual(["2026-10-20"]);
    expect(days.get("2026-10-20")?.map((row) => row.id)).toEqual(["b", "a"]);
  });
});
