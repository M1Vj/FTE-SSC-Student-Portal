import { describe, expect, it } from "vitest";
import type { AttendanceEventInput } from "@/domain/event-attendance";
import { finesCsv, finesReport, type EventExcuse } from "@/domain/event-excuses";

const event: AttendanceEventInput = {
  title: "Synthetic assembly",
  date: "2026-12-01",
  status: "closed",
  venue: "",
  description: "",
  fields: ["name"],
  roster: [{ studentId: "S-1", name: "Synthetic Student" }],
  sessions: [
    {
      id: "session",
      title: "Morning",
      opensAt: "2026-12-01T00:00:00Z",
      closesAt: "2026-12-01T01:00:00Z",
    },
  ],
  finePerAbsenceCentavos: 2500,
  authorityReference: "Synthetic policy",
};

describe("fines after sessions end", () => {
  it.each([
    { excuseDeadline: undefined, end: "2026-12-08T01:00:00Z" },
    { excuseDeadline: "2026-12-02T10:00:00+08:00", end: "2026-12-02T02:00:00Z" },
  ])("respects the inclusive excuse deadline ending at $end", ({ excuseDeadline, end }) => {
    const report = (now: number) => finesReport({ ...event, excuseDeadline }, [], [], 0, now);
    const boundary = Date.parse(end);
    expect(report(boundary - 1).status).toBe("PROVISIONAL");
    expect(report(boundary).status).toBe("PROVISIONAL");
    expect(finesCsv(report(boundary))).toContain("Students can still submit excuses.");
    expect(report(boundary + 1).status).toBe("FINAL");
    expect(report(boundary + 1).rows).toEqual(report(boundary).rows);
  });

  it("distinguishes the one available appeal from a decision on that appeal", () => {
    const excuse: EventExcuse = {
      id: "excuse",
      eventId: "event",
      student: event.roster[0]!,
      sessionIds: ["session"],
      reference: "synthetic",
      reason: "Synthetic reason",
      status: "Rejected",
      createdAt: "2026-12-02T00:00:00Z",
      revision: 2,
    };
    const report = () => finesReport(event, [], [excuse], 0, Date.parse("2027-12-01T00:00:00Z"));
    // A student who accepts the decision need never file an appeal.
    expect(report().status).toBe("FINAL");
    expect(report().reasons).toEqual([]);
    expect(finesCsv(report())).toContain("can still be appealed");
    excuse.appeal = { statement: "Please review", at: "2026-12-11T00:00:00Z" };
    excuse.status = "Appealed";
    expect(report().status).toBe("PROVISIONAL");
    excuse.status = "Appeal rejected";
    expect(report().status).toBe("FINAL");
    expect(report().rows[0]?.amountCentavos).toBe(2500);
    excuse.status = "Appeal approved";
    expect(report().status).toBe("FINAL");
    expect(report().rows).toEqual([]);
    expect(finesCsv(report())).toContain("This report does not create charges in Payments.");
  });
});
