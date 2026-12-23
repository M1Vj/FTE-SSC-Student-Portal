import { describe, expect, it } from "vitest";
import {
  checkStudent,
  parseRosterCsv,
  parseStudent,
  studentId,
  type AttendanceEvent,
} from "@/domain/event-attendance";
import { normalizeStudentId } from "@/domain/payments";
import { parseClassList } from "@/domain/payments-csv";
import { parseRoster, sectionReport } from "@/domain/payments-up1";
import { STUDENT_CSV_TEMPLATE } from "@/domain/student-roster-csv";

const plain = "23190241";
const dashed = "23-1-90241";

describe("typed student IDs", () => {
  it.each([studentId, normalizeStudentId])("get their dashes when they are entered", (read) => {
    expect(read(plain)).toBe(dashed);
    expect(read(` ${dashed} `)).toBe(dashed);
    expect(read("23.1.90241")).toBe(dashed);
    expect(read("s-01")).toBe("S-01");
    expect(read("19-00412")).toBe("19-00412");
    expect(read("2026-00001")).toBe("2026-00001");
  });
});

const sid = "00000000-0000-4000-8000-000000000001";
const now = Date.parse("2026-12-23T01:00:00Z");
const event = (...ids: string[]): AttendanceEvent => ({
  id: "event",
  code: "a".repeat(32),
  revision: 1,
  title: "Synthetic",
  date: "2026-12-23",
  venue: "",
  description: "",
  status: "open",
  fields: ["name"],
  roster: ids.map((studentId) => ({ studentId, name: "Ana", program: "BSIT" })),
  finePerAbsenceCentavos: 100,
  sessions: [
    { id: sid, title: "AM", opensAt: "2026-12-23T00:00:00Z", closesAt: "2026-12-23T02:00:00Z" },
  ],
});
describe("event attendance", () => {
  it.each(["self", "kiosk"] as const)("finds a student who types no dashes (%s)", (source) => {
    const student = checkStudent(
      event(dashed),
      sid,
      { studentId: plain, name: "Ana" },
      source,
      now,
    );
    expect(student.studentId).toBe(dashed);
  });
  it("saves a tidied ID when the event has no roster", () => {
    expect(parseStudent({ studentId: plain, name: "Ana" }, ["name"]).studentId).toBe(dashed);
  });
  it("still refuses an ID that is not on the roster", () => {
    expect(() =>
      checkStudent(event(dashed), sid, { studentId: "23-1-90242", name: "Ana" }, "self", now),
    ).toThrow("Student ID is not on the event roster. Ask an officer for help.");
  });
});

describe("event roster CSV", () => {
  it("loads the student roster's own download and template", () => {
    expect(parseRosterCsv(`Student ID,Name,Program,Year\r\n${plain},Ana,BSIT,2`)).toEqual([
      { studentId: dashed, name: "Ana", program: "BSIT", year: "2" },
    ]);
    expect(parseRosterCsv(STUDENT_CSV_TEMPLATE)).toHaveLength(2);
    expect(parseRosterCsv("Course\tStudent No.\nBSIT\t19-00412")).toEqual([
      { studentId: "19-00412", program: "BSIT" },
    ]);
  });
  it.each([
    ["Name,Program\nAna,BSIT", "Row 1: studentId column is missing."],
    ["Student ID,Nickname\nS-1,Ana", 'Row 1, column 2: Unknown header "Nickname".'],
    ["Student ID,ID No.\nS-1,S-1", "Row 1, column 2: Duplicate studentId header."],
    ["Student ID,Course,Program\nS-1,A,B", "Row 1, column 3: Duplicate program header."],
    [
      `Student ID\n${plain}\n${dashed}`,
      `Row 3: Duplicate roster student ID. ${dashed} and ${plain} are the same student.`,
    ],
  ])("rejects %j clearly", (csv, message) => {
    expect(() => parseRosterCsv(csv)).toThrow(message);
  });
});

describe("payment lists", () => {
  it("tidies imported IDs and names both spellings of a duplicate", () => {
    expect(parseRoster(`${plain},Ana,BSIT,2`).students[0]!.studentId).toBe(dashed);
    expect(parseRoster(`${plain},Ana,BSIT,2\n${dashed},Ana,BSIT,2`).problems).toEqual([
      { row: 2, message: `${dashed} and ${plain} are the same student ID` },
    ]);
    expect(parseClassList(`${plain},Ana`).students[0]!.studentId).toBe(dashed);
    expect(parseClassList(`${plain},Ana\n${dashed},Ana`).problems).toEqual([
      `Row 2: ${dashed} and ${plain} are the same student ID`,
    ]);
    expect(parseClassList("19-00412,Ana").students[0]!.studentId).toBe("19-00412");
  });
  const payer = (studentId: string) => ({ studentId, name: "Ana", program: "BSIT", year: "2" });
  const paid = (studentId: string) => ({
    identity: { studentId, name: "Ana" },
    paymentStatus: "verified" as const,
    totalCents: 100,
  });
  it("matches an expected payer with a payment typed without dashes", () => {
    const report = sectionReport([payer(dashed)], [paid(plain)]);
    expect(report.notPaid).toEqual([]);
    expect(report.students).toMatchObject([
      { studentId: dashed, status: "verified", onRoster: true },
    ]);
  });
});
