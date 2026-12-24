import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  attendanceCsv,
  attendanceSummary,
  parseAttendanceEvent,
  type AttendanceEvent,
} from "@/domain/event-attendance";
import {
  finesReport,
  finesCsv,
  sessionAbsentees,
  excuseDeadline,
  type EventExcuse,
} from "@/domain/event-excuses";

export function upgradeEvent(): AttendanceEvent {
  return {
    ...parseAttendanceEvent({
      title: "Required attendance",
      date: "2026-10-23",
      venue: "Hall",
      description: "",
      status: "closed",
      fields: ["name"],
      sessions: [
        {
          id: randomUUID(),
          title: "AM In",
          opensAt: "2026-10-22T00:00:00Z",
          closesAt: "2026-10-22T01:00:00Z",
        },
      ],
      roster: Array.from({ length: 6 }, (_, i) => ({
        studentId: `S-${i}`,
        name: `Student ${i}`,
        program: i < 3 ? "BSEd" : "BSCS",
        year: "1",
      })),
      requiredAttendees: { mode: "filter", program: "BSEd", year: "1" },
      authorityReference: "Council policy 1",
      finePerAbsenceCentavos: 2500,
      fineCapCentavos: 4000,
    }),
    id: randomUUID(),
    code: "a".repeat(32),
    revision: 1,
  };
}

describe("ATT upgrade required-student policy", () => {
  it("retains the required filter and policy settings on event save", () => {
    expect(upgradeEvent()).toMatchObject({
      requiredAttendees: { mode: "filter", program: ["BSEd"], year: ["1"] },
      authorityReference: "Council policy 1",
      finePerAbsenceCentavos: 2500,
    });
  });
  it("Given six roster students and three required, absent CSV rows cover exactly three", () => {
    const csv = attendanceCsv(upgradeEvent(), []);
    expect(csv.match(/"Absent"/g)).toHaveLength(3);
    expect(csv).not.toContain("Student 3");
  });
  it("Given the same roster, fines cover exactly the three required students", () => {
    const event = upgradeEvent();
    const report = finesReport(event, [], []);
    expect(report.rows.map((r) => r.student.studentId)).toEqual(["S-0", "S-1", "S-2"]);
    expect(report.rows.map((r) => r.amountCentavos)).toEqual([2500, 2500, 2500]);
    expect(sessionAbsentees(event, [], [], event.sessions[0]!.id)).toHaveLength(3);
  });
  it("Given an approved excuse, the session is Excused and excluded from fines and absentees", () => {
    const event = upgradeEvent();
    const excuses = [
      { student: event.roster[0], sessionIds: [event.sessions[0]!.id], status: "Approved" },
    ] as EventExcuse[];
    expect(attendanceCsv(event, [], 0, excuses)).toContain('"Excused"');
    expect(finesReport(event, [], excuses).rows).toHaveLength(2);
    expect(sessionAbsentees(event, [], excuses, event.sessions[0]!.id)).toHaveLength(2);
    excuses[0]!.status = "Appeal approved";
    expect(finesReport(event, [], excuses).rows).toHaveLength(2);
  });
  it("does not rescan pending excuses for each student and session", () => {
    const event = upgradeEvent();
    const first = event.sessions[0]!;
    const second = { ...first, id: randomUUID(), title: "PM In" };
    event.sessions.push(second);
    let pendingReads = 0;
    const pending: EventExcuse = {
      id: randomUUID(),
      eventId: event.id,
      reference: "pending-reference",
      student: event.roster[0]!,
      sessionIds: [first.id],
      reason: "Pending",
      status: "Submitted",
      createdAt: first.closesAt,
      revision: 1,
    };
    const approved: EventExcuse = {
      ...pending,
      id: randomUUID(),
      student: event.roster[1]!,
      status: "Appeal approved",
      reference: "approved-reference",
    };
    const excuses = new Proxy([approved, pending], {
      get(entries, key, receiver) {
        if (key === "1") pendingReads++;
        return Reflect.get(entries, key, receiver);
      },
    });

    const statuses = attendanceSummary(event, [], excuses).map((row) =>
      row.sessions.map((cell) => cell.status),
    );
    expect(statuses).toEqual([
      ["Absent", "Absent"],
      ["Excused", "Absent"],
      ["Absent", "Absent"],
    ]);
    expect(pendingReads).toBeLessThanOrEqual(1);
    expect(sessionAbsentees(event, [], excuses, first.id).map((s) => s.studentId)).toEqual([
      "S-0",
      "S-2",
    ]);
    expect(pendingReads).toBeLessThanOrEqual(2);
  });
  it("caps fines, uses integer centavos and neutralises formula cells", () => {
    const event = upgradeEvent();
    event.sessions.push({ ...event.sessions[0]!, id: randomUUID(), title: "=DANGER()" });
    event.roster[0]!.name = " +DANGER()";
    const report = finesReport(event, [], []);
    expect(report.rows.every((r) => r.amountCentavos === 4000)).toBe(true);
    const csv = finesCsv(report);
    expect(csv).toContain('"40.00"');
    expect(csv).toContain("' +DANGER()");
    // A cell containing a list that starts with AM In is safe; a formula-first list is escaped.
    report.rows[0]!.sessionsMissed = ["=DANGER()"];
    expect(finesCsv(report)).toContain("'=DANGER()");
  });
  it("Given pending excuses, devices or unfinished sessions, fines stay PROVISIONAL", () => {
    const event = upgradeEvent();
    const afterDeadline = Date.parse(excuseDeadline(event)) + 1;
    for (const status of ["Submitted", "Appealed"] as const)
      expect(finesReport(event, [], [{ status }] as EventExcuse[], 0, afterDeadline).status).toBe(
        "PROVISIONAL",
      );
    expect(finesReport(event, [], [], 1, afterDeadline).status).toBe("PROVISIONAL");
    const closed = finesReport(event, [], [], 0, afterDeadline);
    expect(closed.status).toBe("FINAL");
    expect(closed.generatedAt).toBe("2026-10-29T01:00:00.001Z");
    event.excuseDeadline = "2026-10-22T00:00:00Z";
    expect(finesReport(event, [], [], 0, Date.parse("2026-10-22T00:30:00Z")).status).toBe(
      "PROVISIONAL",
    );
  });
  it("keeps non-required attendance while never marking their other sessions absent", () => {
    const event = upgradeEvent();
    event.sessions.push({ ...event.sessions[0]!, id: randomUUID(), title: "PM In" });
    const records = [
      {
        id: randomUUID(),
        eventId: event.id,
        sessionId: event.sessions[0]!.id,
        student: event.roster[4]!,
        source: "scan" as const,
        checkedAt: new Date().toISOString(),
      },
    ];
    const csv = attendanceCsv(event, records);
    expect(csv).toContain('"Student 4"');
    expect(csv.match(/"Present"/g)).toHaveLength(1);
    expect(csv.match(/"Absent"/g)).toHaveLength(6);
    expect(finesReport(event, records, []).rows).toHaveLength(3);
  });
  it("rejects invalid money, retention, empty filters and timezone-less deadlines", () => {
    for (const patch of [
      { finePerAbsenceCentavos: 0.5 },
      { fineCapCentavos: -1 },
      { attachmentRetentionDays: 0 },
      { requiredAttendees: { mode: "filter" } },
      { excuseDeadline: "2026-10-30T12:00:00" },
    ])
      expect(() => parseAttendanceEvent({ ...upgradeEvent(), ...patch })).toThrow();
    const event = upgradeEvent();
    expect(excuseDeadline(event)).toBe("2026-10-29T01:00:00.000Z");
  });
});
