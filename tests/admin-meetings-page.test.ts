import { describe, expect, it } from "vitest";
import { parseCreateMeeting, parseMeetingPatch } from "@/server/admin/validation";
import type { AdminMeeting } from "@/domain/admin-data";
import {
  attendanceStatusLabel,
  buildAttendanceChanges,
  calculateActiveAttendance,
  calculateAttendance,
  clampMeetingPage,
  countMeetingsByType,
  filterMeetings,
  formatDateToken,
  formatMeetingDay,
  formatTimeRange,
  getCalendarWeeks,
  getManilaDateKey,
  getNextSessionTitle,
  getPreviousMeetingLocation,
  getMeetingDateStatus,
  getUnrecordedOfficerIds,
  meetingAttendanceLabel,
  meetingDateKeys,
  meetingMetaLine,
  meetingPageSizeForWidth,
  meetingsHavePlace,
  meetingsHaveTime,
  meetingTimeCell,
  meetingsPageHref,
  moveAgendaItem,
  nearLimitMaxLength,
  paginateMeetings,
  parseMeetingDate,
  parseMeetingPage,
  parseMeetingSort,
  parseMeetingTypes,
  parseMeetingWhen,
  parseTimeRange,
  showMeetingTypeOption,
  sortMeetings,
  validateTimeRange,
  type MeetingLike,
} from "@/components/admin/meetings/meeting-helpers";

function meetingFixture(overrides: Partial<AdminMeeting> & { id: string }): AdminMeeting {
  return {
    title: "Session",
    date: "2026-09-28",
    timeLabel: "",
    location: "",
    meetingType: "Regular",
    agenda: [],
    status: "Upcoming",
    attendance: [],
    ...overrides,
  };
}

describe("meeting page helpers", () => {
  it("derives the meeting status from its date and the Manila test clock date", () => {
    expect(getMeetingDateStatus("2026-09-27", "2026-09-28")).toBe("Past");
    expect(getMeetingDateStatus("2026-09-28", "2026-09-28")).toBe("Today");
    expect(getMeetingDateStatus("2026-09-29", "2026-09-28")).toBe("Upcoming");
  });

  it("excludes unrecorded attendance from the average denominator", () => {
    const summary = calculateAttendance([
      { status: "Present" },
      { status: "Late" },
      { status: "Excused" },
      { status: "Unexcused" },
      { status: "Not recorded" },
    ]);

    expect(summary).toMatchObject({
      present: 1,
      late: 1,
      excused: 1,
      unexcused: 1,
      notRecorded: 1,
      recorded: 4,
      attended: 2,
      percentage: 50,
    });
  });

  it("excludes inactive officers when calculating attendance", () => {
    const summary = calculateActiveAttendance(
      [
        { officerId: "active", name: "Current officer", status: "Present" },
        { officerId: "inactive", name: "Former officer", status: "Present" },
        { officerId: "blank", name: "Current officer", status: "Not recorded" },
      ],
      new Set(["active", "blank"]),
    );

    expect(summary).toMatchObject({
      present: 1,
      notRecorded: 1,
      recorded: 1,
      attended: 1,
      percentage: 100,
    });
  });

  it("marks only officers whose attendance has not been recorded", () => {
    expect(
      getUnrecordedOfficerIds([
        { id: "present", status: "Present" },
        { id: "excused", status: "Excused" },
        { id: "blank-1", status: "Not recorded" },
        { id: "blank-2", status: "Not recorded" },
      ]),
    ).toEqual(["blank-1", "blank-2"]);
  });

  it("requires the end time to be later than the start time", () => {
    expect(validateTimeRange("16:00", "15:59")).toBe("End time must be after start time");
    expect(validateTimeRange("16:00", "16:00")).toBe("End time must be after start time");
    expect(validateTimeRange("16:00", "18:00")).toBeUndefined();
  });

  it("keeps a half-filled time range an error but accepts an entirely unset one", () => {
    // The server accepts an empty timeLabel (validation.ts: text(..., 0, 40,
    // { allowEmpty: true })), so an unset range must not be flagged. Both forms
    // only call the validator when at least one end is filled in.
    expect(validateTimeRange("", "")).toBe("End time must be after start time");
    expect(validateTimeRange("16:00", "")).toBe("End time must be after start time");
    expect(validateTimeRange("", "18:00")).toBe("End time must be after start time");
    expect(formatTimeRange("", "")).toBe("");
    expect(parseTimeRange(formatTimeRange("", ""))).toEqual({ start: "", end: "" });
  });

  it("agrees with the server that a meeting may carry no location and no times", () => {
    // The client forms must not be stricter than parseCreateMeeting /
    // parseMeetingPatch, or an officer can never save a fixture-style meeting
    // whose location was never decided.
    const created = parseCreateMeeting({
      title: "Council meeting",
      date: "2026-10-05",
      timeLabel: "",
      location: "",
      meetingType: "Regular",
    });
    expect(created.ok).toBe(true);
    const patched = parseMeetingPatch({ location: "", timeLabel: "" });
    expect(patched.ok).toBe(true);
    expect(patched.ok && patched.value).toEqual({ location: "", timeLabel: "" });
    expect(meetingsHaveTime([meetingFixture({ id: "m1" })]).valueOf()).toBe(false);
    expect(meetingsHavePlace([meetingFixture({ id: "m1" })]).valueOf()).toBe(false);
  });

  it("formats and parses a time range without changing the entered times", () => {
    expect(formatTimeRange("16:00", "18:00")).toBe("4:00 PM – 6:00 PM");
  });

  it("leaves missing or unreadable meeting times blank instead of inventing a time", () => {
    expect(parseTimeRange("")).toEqual({ start: "", end: "" });
    expect(parseTimeRange("Time not set")).toEqual({ start: "", end: "" });
  });

  it("builds Sunday-first calendar weeks including leap day", () => {
    const weeks = getCalendarWeeks(2028, 1);
    expect(weeks[0]).toEqual([null, null, 1, 2, 3, 4, 5]);
    expect(weeks.at(-1)).toContain(29);
  });

  it("moves an agenda item by one position and keeps boundaries unchanged", () => {
    expect(moveAgendaItem(["Call to order", "Roll call", "Reports"], 1, -1)).toEqual([
      "Roll call",
      "Call to order",
      "Reports",
    ]);
    expect(moveAgendaItem(["Call to order", "Roll call"], 0, -1)).toEqual([
      "Call to order",
      "Roll call",
    ]);
  });

  it("uses Manila calendar parts for the test clock date", () => {
    expect(getManilaDateKey(new Date("2026-09-27T16:30:00.000Z"))).toBe("2026-09-28");
  });

  it("chooses the next council session number and most recent location", () => {
    const meetings: MeetingLike[] = [
      { id: "1", title: "Council Regular Session 4", date: "2026-09-07", location: "Old hall" },
      { id: "2", title: "Council Regular Session 10", date: "2026-11-02", location: "New hall" },
      { id: "3", title: "Special Assembly", date: "2026-10-01", location: "Special room" },
    ];

    expect(getNextSessionTitle(meetings)).toBe("Council Regular Session 11");
    expect(getPreviousMeetingLocation(meetings)).toBe("New hall");
  });

  it("defaults the When filter to Upcoming and the sort to Soonest", () => {
    expect(parseMeetingWhen(null)).toBe("upcoming");
    expect(parseMeetingWhen("bogus")).toBe("upcoming");
    expect(parseMeetingWhen("past")).toBe("past");
    expect(parseMeetingSort(null)).toBe("soonest");
    expect(parseMeetingSort("latest")).toBe("latest");
    expect(parseMeetingPage("0")).toBe(1);
    expect(parseMeetingPage("3")).toBe(3);
    expect(parseMeetingDate("2026-09-28")).toBe("2026-09-28");
    expect(parseMeetingDate("not-a-date")).toBeNull();
  });

  it("filters Upcoming by default and Past on request", () => {
    const meetings = [
      meetingFixture({ id: "past", date: "2026-09-27" }),
      meetingFixture({ id: "today", date: "2026-09-28" }),
      meetingFixture({ id: "future", date: "2026-09-29" }),
    ];
    const upcoming = filterMeetings(
      meetings,
      { q: "", when: "upcoming", types: [], date: null },
      "2026-09-28",
    ).map((entry) => entry.id);
    expect(upcoming).toEqual(["today", "future"]);
    const past = filterMeetings(
      meetings,
      { q: "", when: "past", types: [], date: null },
      "2026-09-28",
    ).map((entry) => entry.id);
    expect(past).toEqual(["past"]);
  });

  it("searches title or place only, and unions the selected types", () => {
    const meetings = [
      meetingFixture({
        id: "hall",
        title: "Budget review",
        location: "SSC Conference Hall",
        meetingType: "Regular",
      }),
      meetingFixture({ id: "gym", title: "Sports fest", location: "Gym", meetingType: "Special" }),
    ];
    expect(
      filterMeetings(
        meetings,
        { q: "conference", when: "all", types: [], date: null },
        "2026-09-28",
      ).map((entry) => entry.id),
    ).toEqual(["hall"]);
    expect(
      filterMeetings(meetings, { q: "16:00", when: "all", types: [], date: null }, "2026-09-28"),
    ).toEqual([]);
    const union = filterMeetings(
      meetings,
      { q: "", when: "all", types: ["Regular", "Special"], date: null },
      "2026-09-28",
    );
    expect(union).toHaveLength(2);
    expect(parseMeetingTypes("Regular,Special,Nope")).toEqual(["Regular", "Special"]);
  });

  it("keeps only the chosen day and sorts soonest or latest", () => {
    const meetings = [
      meetingFixture({ id: "a", date: "2026-09-29" }),
      meetingFixture({ id: "b", date: "2026-09-28" }),
    ];
    expect(
      filterMeetings(
        meetings,
        { q: "", when: "all", types: [], date: "2026-09-28" },
        "2026-09-28",
      ).map((entry) => entry.id),
    ).toEqual(["b"]);
    expect(sortMeetings(meetings, "soonest").map((entry) => entry.id)).toEqual(["b", "a"]);
    expect(sortMeetings(meetings, "latest").map((entry) => entry.id)).toEqual(["a", "b"]);
  });

  it("counts types after search and the other groups, before the own group", () => {
    const meetings = [
      meetingFixture({
        id: "1",
        title: "Budget review",
        meetingType: "Regular",
        date: "2026-09-29",
      }),
      meetingFixture({
        id: "2",
        title: "Budget planning",
        meetingType: "Special",
        date: "2026-09-29",
      }),
      meetingFixture({ id: "3", title: "Sports fest", meetingType: "Special", date: "2026-09-29" }),
    ];
    expect(
      countMeetingsByType(meetings, { q: "budget", when: "all", date: null }, "2026-09-28"),
    ).toEqual({
      Regular: 1,
      Special: 1,
      Committee: 0,
    });
  });

  it("uses 25 rows on desktop and 10 on phones, and clamps the page", () => {
    expect(meetingPageSizeForWidth(1440)).toBe(25);
    expect(meetingPageSizeForWidth(390)).toBe(10);
    expect(clampMeetingPage(9, 3)).toBe(3);
    const rows = paginateMeetings(
      Array.from({ length: 12 }, (_, index) => meetingFixture({ id: `m${index}` })),
      2,
      10,
    );
    expect(rows).toHaveLength(2);
  });

  it("formats the day and token the table and filter token use", () => {
    expect(formatMeetingDay("2026-09-28")).toBe("Mon 28 Sep 2026");
    expect(formatDateToken("2026-09-28")).toBe("28 Sep 2026");
  });

  it("shows only set time and place parts in the meta line", () => {
    expect(
      meetingMetaLine({
        date: "2026-09-28",
        timeLabel: "4:00 PM – 6:00 PM",
        location: "SSC Conference Hall",
      }),
    ).toBe("Mon 28 Sep 2026 · 4:00 PM · SSC Conference Hall");
    expect(meetingMetaLine({ date: "2026-09-28", timeLabel: "", location: "" })).toBe(
      "Mon 28 Sep 2026",
    );
    expect(meetingMetaLine({ date: "2026-09-28", timeLabel: "", location: "Gym" })).toBe(
      "Mon 28 Sep 2026 · Gym",
    );
  });

  it("labels attendance as attended of total, and — when nothing is recorded", () => {
    const meeting = meetingFixture({
      id: "m",
      attendance: [
        { officerId: "a", name: "A", status: "Present" },
        { officerId: "b", name: "B", status: "Late" },
        { officerId: "c", name: "C", status: "Not recorded" },
      ],
    });
    expect(meetingAttendanceLabel(meeting, new Set(["a", "b", "c"]))).toBe("2 of 3");
    expect(meetingAttendanceLabel(meetingFixture({ id: "empty" }), new Set(["a"]))).toBe("—");
    expect(
      meetingAttendanceLabel(
        meetingFixture({
          id: "no-officers",
          attendance: [{ officerId: "a", name: "A", status: "Present" }],
        }),
        new Set(),
      ),
    ).toBe("—");
  });

  it("emits sorted unique YYYY-MM-DD keys for the calendar dots (K11)", () => {
    expect(
      meetingDateKeys([
        { date: "2026-10-05" },
        { date: "2026-10-05" },
        { date: "2026-09-28" },
        { date: "not-a-date" },
        { date: "" },
      ]),
    ).toEqual(["2026-09-28", "2026-10-05"]);
  });

  it("keeps the other URL parameters when the view changes", () => {
    const href = meetingsPageHref(new URLSearchParams("q=hall&meeting=abc"), { page: 2 });
    expect(href).toContain("q=hall");
    expect(href).toContain("meeting=abc");
    expect(href).toContain("page=2");
    expect(meetingsPageHref(new URLSearchParams("date=2026-09-28"), { date: null })).not.toContain(
      "date=",
    );
  });

  it("hides zero-count type options until the type is selected", () => {
    expect(showMeetingTypeOption(0, [], "Special")).toBe(false);
    expect(showMeetingTypeOption(0, ["Special"], "Special")).toBe(true);
    expect(showMeetingTypeOption(5, [], "Regular")).toBe(true);
  });

  it("reports whether any visible row carries a time or a place", () => {
    expect(meetingsHaveTime([{ timeLabel: "4:00 PM – 6:00 PM" }, { timeLabel: "" }])).toBe(true);
    expect(meetingsHaveTime([{ timeLabel: "" }, { timeLabel: "  " }])).toBe(false);
    expect(meetingsHaveTime([])).toBe(false);
    expect(meetingsHavePlace([{ location: "Hall" }, { location: "" }])).toBe(true);
    expect(meetingsHavePlace([{ location: "" }])).toBe(false);
    expect(meetingsHavePlace([])).toBe(false);
  });

  it("compacts the time range for the 168px Time column", () => {
    expect(meetingTimeCell("4:00 PM – 6:00 PM")).toBe("4:00 PM – 6:00 PM");
    expect(meetingTimeCell("4:00 PM - 6:00 PM")).toBe("4:00 PM – 6:00 PM");
    expect(meetingTimeCell("")).toBe("");
    expect(meetingTimeCell("  ")).toBe("");
  });

  it("shows the length counter only within 20% of the limit", () => {
    expect(nearLimitMaxLength("short", 120)).toBeUndefined();
    expect(nearLimitMaxLength("x".repeat(95), 120)).toBeUndefined();
    expect(nearLimitMaxLength("x".repeat(96), 120)).toBe(120);
    expect(nearLimitMaxLength("x".repeat(160), 120)).toBe(120);
  });

  it("labels attendance statuses for the roster and the review step", () => {
    expect(attendanceStatusLabel("Present")).toBe("Present");
    expect(attendanceStatusLabel("Unexcused")).toBe("Unexcused");
    expect(attendanceStatusLabel(null)).toBe("Not recorded");
  });

  it("diffs a staged correction draft for the review step", () => {
    const officers = [
      { id: "a", name: "Ana" },
      { id: "b", name: "Ben" },
    ];
    const before = new Map([
      ["a", "Present" as const],
      ["b", null],
    ]);
    const after = new Map([
      ["a", "Late" as const],
      ["b", "Present" as const],
    ]);
    const changes = buildAttendanceChanges(officers, before, after);
    expect(changes).toHaveLength(2);
    expect(changes[0]).toMatchObject({ officerId: "a", from: "Present", to: "Late" });
    expect(changes[1]).toMatchObject({ officerId: "b", from: "Not recorded", to: "Present" });
    expect(buildAttendanceChanges(officers, before, before)).toHaveLength(0);
  });
});
