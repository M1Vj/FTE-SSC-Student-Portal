import { describe, it, expect } from "vitest";
import { attendanceNotice } from "./fixtures/attendance-privacy";
import {
  attendanceCsv,
  absenteeWarnings,
  attendanceSummary,
  checkStudent,
  maskedConfirmation,
  parseAttendanceEvent,
  parseRosterCsv,
  publicEvent,
  sessionOpen,
  type AttendanceEvent,
  type AttendanceRecord,
} from "@/domain/event-attendance";
import { sessionPin, validPin, PIN_INTERVAL, PIN_GRACE } from "@/server/event-attendance/pin";
const sid = "00000000-0000-4000-8000-000000000001";
const now = Date.parse("2026-10-23T01:00:00Z");
const event: AttendanceEvent = {
  id: sid,
  code: "synthetic",
  revision: 1,
  title: "Assembly",
  date: "2026-10-23",
  venue: "Hall",
  description: "",
  status: "open",
  privacyNotice: attendanceNotice,
  fields: ["name", "program", "year"],
  sessions: [
    { id: sid, title: "AM In", opensAt: "2026-10-23T00:00:00Z", closesAt: "2026-10-23T02:00:00Z" },
  ],
  roster: [],
};
const student = {
  studentId: "s-01",
  name: "Synthetic Student",
  program: "BSEd",
  year: "1",
};
const record: AttendanceRecord = {
  id: sid,
  eventId: sid,
  sessionId: sid,
  student: { ...student, studentId: "S-01" },
  checkedAt: new Date(now).toISOString(),
  source: "self",
};
describe("event attendance acceptance and abuse cases", () => {
  it("warns in CSV and absentee views until sessions close and all devices reconcile, and exports source", () => {
    expect(absenteeWarnings(event, 0, now)).toEqual([expect.stringContaining("still open")]);
    const closed = { ...event, status: "closed" as const };
    expect(absenteeWarnings(closed, 0, now)).toEqual([expect.stringContaining("still open")]);
    const endedAt = Date.parse(closed.sessions[0]!.closesAt);
    expect(absenteeWarnings(closed, 0, endedAt)).toEqual([]);
    expect(absenteeWarnings(closed, 1, endedAt)).toEqual([
      expect.stringContaining("unsynced or needs-review"),
    ]);
    const csv = attendanceCsv(closed, [{ ...record, source: "typed" }], 1);
    expect(csv).toContain('"Source"');
    expect(csv).toContain('"typed"');
    expect(csv).toContain("Provisional:");
  });
  it("current PIN: accepts selected fields and masks confirmation", () => {
    expect(validPin("synthetic", sid, sessionPin("synthetic", sid, now), now)).toBe(true);
    expect(checkStudent(event, sid, student, "self", now).studentId).toBe("S-01");
    expect(JSON.stringify(maskedConfirmation(record, false))).not.toContain(student.name);
    expect(maskedConfirmation(record, false).studentId).toBe("••••01");
  });
  it("wrong and expired PIN: rejects before accepting a record", () => {
    expect(validPin("synthetic", sid, "wrong", now)).toBe(false);
    expect(
      validPin("synthetic", sid, sessionPin("synthetic", sid, now - 2 * PIN_INTERVAL), now),
    ).toBe(false);
  });
  it("previous PIN has only a ten second grace", () => {
    const boundary = Math.floor(now / PIN_INTERVAL) * PIN_INTERVAL;
    const previous = sessionPin("synthetic", sid, boundary - 1);
    expect(validPin("synthetic", sid, previous, boundary + PIN_GRACE - 1)).toBe(true);
    expect(validPin("synthetic", sid, previous, boundary + PIN_GRACE)).toBe(false);
  });
  it("PIN is scoped to the session", () =>
    expect(validPin("synthetic", "other", sessionPin("synthetic", sid, now), now)).toBe(false));
  it("duplicate response retains original time", () =>
    expect(maskedConfirmation(record, true)).toMatchObject({
      duplicate: true,
      checkedAt: record.checkedAt,
    }));
  it("outside window refuses future and closed sessions; close boundary is exclusive", () => {
    expect(() => checkStudent(event, sid, student, "self", now - 86_400_000)).toThrow(/window/);
    expect(sessionOpen(event, event.sessions[0]!, Date.parse(event.sessions[0]!.closesAt))).toBe(
      false,
    );
    expect(() => checkStudent({ ...event, status: "closed" }, sid, student, "kiosk", now)).toThrow(
      /closed/,
    );
  });
  it("kiosk accepts a scanner ID without required self-service fields", () =>
    expect(checkStudent(event, sid, { studentId: "s-01" }, "kiosk", now)).toEqual({
      studentId: "S-01",
    }));
  it("roster rejects unknown IDs and supplies kiosk details", () => {
    const roster = [{ ...student, studentId: "S-01" }];
    expect(checkStudent({ ...event, roster }, sid, { studentId: "s-01" }, "kiosk", now).name).toBe(
      student.name,
    );
    expect(() =>
      checkStudent({ ...event, roster }, sid, { ...student, studentId: "unknown" }, "self", now),
    ).toThrow(/roster/);
  });
  it("5 roster students / 3 present gives exactly two absentees and exports both", () => {
    const roster = Array.from({ length: 5 }, (_, i) => ({ studentId: `S-${i}` }));
    const records = roster.slice(0, 3).map((student) => ({ ...record, student }));
    expect(
      attendanceSummary({ ...event, roster }, records).filter((r) => !r.sessions[0]!.record),
    ).toHaveLength(2);
    expect(
      attendanceCsv({ ...event, roster, status: "closed" }, records).match(/"Absent"/g),
    ).toHaveLength(2);
  });
  it("draft is hidden and closed remains visible without private roster", () => {
    expect(publicEvent({ ...event, status: "draft" })).toBeNull();
    expect(publicEvent({ ...event, status: "closed" })).toMatchObject({ status: "closed" });
    expect(publicEvent(event)).not.toHaveProperty("roster");
  });
  it("validates dates, sessions, fields and duplicate roster IDs", () => {
    expect(parseAttendanceEvent(event).title).toBe("Assembly");
    expect(() => parseAttendanceEvent({ ...event, sessions: [] })).toThrow();
    expect(() => parseAttendanceEvent({ ...event, date: "2026-02-30" })).toThrow();
    expect(() => parseAttendanceEvent({ ...event, fields: ["password"] })).toThrow();
    expect(() => parseAttendanceEvent({ ...event, roster: [student, student] })).toThrow();
    expect(() => checkStudent(event, sid, { studentId: "s-01" }, "self", now)).toThrow(/name/);
  });
  it("CSV import supports escaped commas, BOM, CRLF and TSV", () => {
    expect(parseRosterCsv('\uFEFFstudentId,name\r\nS-1,"Student, Synthetic"')[0]?.name).toBe(
      "Student, Synthetic",
    );
    expect(parseRosterCsv("studentId\tname\nS-1\tSynthetic")).toHaveLength(1);
    expect(() => parseRosterCsv('studentId,name\nS-1,"unclosed')).toThrow();
    expect(() => parseRosterCsv("studentId,name\nS-1,A\nS-1,B")).toThrow(/Duplicate/);
    expect(() => parseRosterCsv("studentId,name\nS-1,A,extra")).toThrow();
  });
  it("maps the current header and ignores reordered legacy college and section columns", () => {
    expect(parseRosterCsv("College,name,section,studentId\nLEGACY,Ana,A,S-1")).toEqual([
      { studentId: "S-1", name: "Ana" },
    ]);
    expect(() => parseRosterCsv("studentId,name\n\nS-1")).toThrow("Row 3, column 2");
    expect(() => parseRosterCsv('studentId,name\n\nS-1,"Ana"extra')).toThrow("Row 3, column 2");
    expect(() => parseRosterCsv("studentId,name\n,Ben")).toThrow("Row 2: Student ID");
  });
  it("silently tolerates legacy section keys in stored events, check-in, and CSV exports", () => {
    const parsed = parseAttendanceEvent({
      ...event,
      fields: ["name", "program", "year", "section"],
      roster: [
        { studentId: "S-01", name: "Synthetic Student", program: "BSEd", year: "1", section: "A" },
      ],
      requiredAttendees: { mode: "filter", program: ["BSEd"], section: ["A"] },
    });
    expect(parsed.fields).toEqual(["name", "program", "year"]);
    expect(parsed.roster).toEqual([
      { studentId: "S-01", name: "Synthetic Student", program: "BSEd", year: "1" },
    ]);
    expect(parsed.requiredAttendees).toEqual({ mode: "filter", program: ["BSEd"] });
    const legacyEvent = {
      ...event,
      fields: ["name", "program", "year", "section"] as unknown as AttendanceEvent["fields"],
    };
    expect(publicEvent(legacyEvent)?.fields).toEqual(["name", "program", "year"]);
    expect(checkStudent(legacyEvent, sid, { ...student, section: "A" }, "self", now)).toEqual({
      studentId: "S-01",
      name: "Synthetic Student",
      program: "BSEd",
      year: "1",
    });
    expect(attendanceCsv(event, [record])).not.toContain('"Section"');
  });
  describe("Scenario: roster CSV quoted fields close at a field boundary (#114)", () => {
    it.each([
      'S1,"Synthetic"Student',
      '"S"1,Synthetic',
      'S1,"Synthetic" ',
      'S1,"Synthetic"\t',
      '"S1" ,Synthetic',
      'S1,Syn"thetic',
    ])("Given malformed row %j, when parsed, then rejects it", (row) => {
      expect(() => parseRosterCsv(`studentId,name\n${row}`)).toThrow(/Malformed CSV quote/);
    });
    it.each([
      ['studentId,name\n"S1","Synthetic"', "Synthetic"],
      ['studentId,name\n"S1","Synthetic"\n', "Synthetic"],
      ['\uFEFFstudentId,name\r\n"S1","Synthetic"\r\n', "Synthetic"],
      ['studentId,name\n"S1","Synthetic, Student"', "Synthetic, Student"],
      ['studentId,name\n"S1","Synthetic ""Student"""', 'Synthetic "Student"'],
      ['studentId,name\n"S1"," Synthetic "', "Synthetic"],
      ['studentId\tname\r\n"S1"\t"Synthetic"', "Synthetic"],
    ])("Given valid quoted input %j, when parsed, then preserves its identity", (csv, name) => {
      expect(parseRosterCsv(csv)).toEqual([{ studentId: "S1", name }]);
    });
    it.each(["\n", "\r\n"])(
      "Given a quoted %j inside a name, when parsed, then retains identity validation",
      (newline) => {
        expect(() => parseRosterCsv(`studentId,name\n"S1","Synthetic${newline}Student"`)).toThrow(
          "Full name is invalid.",
        );
      },
    );
  });
  it("CSV export neutralizes formula injection and quotes cells", () =>
    expect(
      attendanceCsv(event, [
        { ...record, student: { studentId: "S-1", name: '=HYPERLINK("bad")' } },
      ]),
    ).toContain("'="));
  it("manual reconciliation can occur after closing, but never in drafts", () => {
    expect(checkStudent({ ...event, status: "closed" }, sid, student, "manual", now)).toMatchObject(
      { studentId: "S-01" },
    );
    expect(() => checkStudent({ ...event, status: "draft" }, sid, student, "manual", now)).toThrow(
      /not found/,
    );
  });
});
