import { describe, expect, it } from "vitest";
import {
  attendanceClearanceEvidence,
  paymentClearanceEvidence,
  type ClearancePaymentSnapshot,
  type ClearanceAttendanceSnapshot,
} from "../src/domain/clearance-evidence";
import {
  evaluateClearance,
  type ClearanceScope,
  type ClearanceTemplate,
} from "../src/domain/clearance";
import { finesReport } from "../src/domain/event-excuses";
import type { AttendanceEventInput, AttendanceRecord } from "../src/domain/event-attendance";

const scope: ClearanceScope = {
  templateId: "demo",
  templateRevision: 1,
  termId: "term-demo",
  studentId: "DEMO-1",
};
const payment = {
  id: "dues",
  label: "Configured dues",
  kind: "payment" as const,
  sourceId: "payable-demo",
};
const attendance = {
  id: "attendance",
  label: "Required event",
  kind: "attendance" as const,
  sourceId: "event-demo",
};
function receipt(id = "receipt-1"): ClearancePaymentSnapshot["submissions"][number] {
  return {
    id,
    payableId: payment.sourceId,
    identity: { studentId: scope.studentId },
    paymentStatus: "verified",
    totalCents: 10000,
    paidCents: 10000,
  };
}
function paymentSource(): ClearancePaymentSnapshot {
  return {
    sourceId: payment.sourceId,
    termId: scope.termId,
    revision: 1,
    complete: true,
    identityReviewed: true,
    chargeCents: 10000,
    submissions: [receipt()],
  };
}
const event: AttendanceEventInput = {
  title: "Synthetic event",
  date: "2026-01-01",
  excuseDeadline: "2026-01-01T23:59:59Z",
  venue: "Demo",
  description: "",
  status: "closed",
  fields: ["name"],
  sessions: [
    {
      id: "session-1",
      title: "Demo session",
      opensAt: "2026-01-01T00:00:00Z",
      closesAt: "2026-01-01T01:00:00Z",
    },
  ],
  roster: [{ studentId: scope.studentId, name: "Synthetic Student" }],
  requiredAttendees: { mode: "all" },
  finePerAbsenceCentavos: 0,
  authorityReference: "Synthetic test policy",
};
function attendanceSource(): ClearanceAttendanceSnapshot {
  const records: AttendanceRecord[] = [
    {
      id: "record-1",
      eventId: attendance.sourceId,
      sessionId: "session-1",
      student: event.roster[0],
      checkedAt: "2026-01-01T00:30:00Z",
      source: "manual",
    },
  ];
  return {
    sourceId: attendance.sourceId,
    termId: scope.termId,
    revision: 1,
    complete: true,
    identityReviewed: true,
    requiredRoster: event.roster,
    report: finesReport(event, records, [], 0, Date.parse("2026-01-02T00:00:00Z")),
  };
}

describe("trusted payment evidence", () => {
  it("credits only verified orders for the exact student and payable", () => {
    const source = paymentSource();
    source.submissions.push({ ...receipt("other-student"), identity: { studentId: "DEMO-2" } });
    source.submissions[0].paidCents = 15000;
    expect(paymentClearanceEvidence(scope, payment, source)).toMatchObject({
      final: true,
      paidCents: 10000,
      chargeCents: 10000,
    });
  });
  it.each(["rejected", "cancelled", "refunded"] as const)("never counts %s receipts", (status) => {
    const source = paymentSource();
    source.submissions[0].paymentStatus = status;
    expect(paymentClearanceEvidence(scope, payment, source)).toMatchObject({
      final: true,
      paidCents: 0,
    });
  });
  it("keeps pending verification unknown instead of paid", () => {
    const source = paymentSource();
    source.submissions[0].paymentStatus = "pending";
    expect(paymentClearanceEvidence(scope, payment, source)).toMatchObject({
      final: false,
      paidCents: 0,
    });
  });
  it.each(["complete", "identityReviewed"] as const)("never finalizes without %s", (key) => {
    const source = paymentSource();
    source[key] = false;
    expect(paymentClearanceEvidence(scope, payment, source).final).toBe(false);
  });
  it("marks unidentified legacy receipts unresolved, never matches by name", () => {
    const source = paymentSource();
    source.submissions[0].identity = { name: "Synthetic Student" };
    expect(paymentClearanceEvidence(scope, payment, source)).toMatchObject({
      final: false,
      paidCents: 0,
    });
  });
  it("does not collapse punctuation in otherwise similar IDs", () => {
    const source = paymentSource();
    source.submissions[0].identity.studentId = "DEMO1";
    expect(paymentClearanceEvidence(scope, payment, source).paidCents).toBe(0);
  });
  it("allows a complete reviewed empty snapshot to establish an unpaid approved obligation", () => {
    const source = paymentSource();
    source.submissions = [];
    expect(paymentClearanceEvidence(scope, payment, source)).toMatchObject({
      final: true,
      paidCents: 0,
      chargeCents: 10000,
    });
  });
  it("rejects duplicated receipts and unsafe accumulation", () => {
    const source = paymentSource();
    source.submissions.push(source.submissions[0]);
    expect(() => paymentClearanceEvidence(scope, payment, source)).toThrow(/Duplicate/);
    source.submissions = [receipt("one"), receipt("two")].map((r) => ({
      ...r,
      totalCents: Number.MAX_SAFE_INTEGER,
      paidCents: Number.MAX_SAFE_INTEGER,
    }));
    expect(() => paymentClearanceEvidence(scope, payment, source)).toThrow(/amount/);
  });
  it("rejects mismatched payables and invalid verified amounts", () => {
    const source = paymentSource();
    source.submissions[0].payableId = "another-payable";
    expect(() => paymentClearanceEvidence(scope, payment, source)).toThrow();
    source.submissions = [{ ...receipt(), paidCents: 9999 }];
    expect(() => paymentClearanceEvidence(scope, payment, source)).toThrow(/cover/);
  });
});

describe("existing attendance report evidence", () => {
  it("keeps a missed session provisional while students can still submit excuses", () => {
    const source = attendanceSource();
    source.report = finesReport(event, [], [], 0, Date.parse(event.excuseDeadline!));
    expect(attendanceClearanceEvidence(scope, attendance, source).final).toBe(false);
  });
  it("accepts actual final report only for the reviewed required roster", () => {
    const source = attendanceSource();
    expect(attendanceClearanceEvidence(scope, attendance, source)).toMatchObject({
      final: true,
      missingCount: 0,
    });
    expect(
      attendanceClearanceEvidence({ ...scope, studentId: "DEMO-2" }, attendance, source).final,
    ).toBe(false);
  });
  it("does not confuse zero fines with completed attendance", () => {
    const source = attendanceSource();
    source.report = finesReport(event, [], [], 0, Date.parse("2026-01-02T00:00:00Z"));
    expect(source.report.rows[0].amountCentavos).toBe(0);
    expect(attendanceClearanceEvidence(scope, attendance, source)).toMatchObject({
      final: true,
      missingCount: 1,
    });
  });
  it("preserves the existing report's unsynchronized-device provisional state", () => {
    const source = attendanceSource();
    source.report = finesReport(event, [], [], 1, Date.parse("2026-01-02T00:00:00Z"));
    expect(attendanceClearanceEvidence(scope, attendance, source).final).toBe(false);
  });
  it("preserves the existing report's unfinished-session provisional state", () => {
    const source = attendanceSource();
    source.report = finesReport(event, [], [], 0, Date.parse("2026-01-01T00:30:00Z"));
    expect(attendanceClearanceEvidence(scope, attendance, source).final).toBe(false);
  });
  it.each(["complete", "identityReviewed"] as const)(
    "does not interpret signature sheets as complete without %s",
    (key) => {
      const source = attendanceSource();
      source[key] = false;
      expect(attendanceClearanceEvidence(scope, attendance, source).final).toBe(false);
    },
  );
  it("rejects duplicate IDs even with case/whitespace variations", () => {
    const source = attendanceSource();
    source.requiredRoster = [{ studentId: "DEMO-1" }, { studentId: " demo-1 " }];
    expect(() => attendanceClearanceEvidence(scope, attendance, source)).toThrow(/Duplicate/);
  });
  it("rejects missing-session rows for unknown or duplicated students", () => {
    const source = attendanceSource();
    source.report = finesReport(event, [], [], 0, Date.parse("2026-01-02T00:00:00Z"));
    source.report.rows.push(source.report.rows[0]);
    expect(() => attendanceClearanceEvidence(scope, attendance, source)).toThrow(/Duplicate/);
    source.report.rows = [{ ...source.report.rows[0], student: { studentId: "DEMO-2" } }];
    expect(() => attendanceClearanceEvidence(scope, attendance, source)).toThrow(/outside/);
  });
  it("treats inconsistent FINAL reports with unresolved reasons as unknown", () => {
    const source = attendanceSource();
    source.report.reasons = ["Still unresolved"];
    expect(attendanceClearanceEvidence(scope, attendance, source).final).toBe(false);
  });
});

it.each(["sourceId", "termId"])("rejects a mismatched %s binding in both adapters", (key) => {
  expect(() =>
    paymentClearanceEvidence(scope, payment, { ...paymentSource(), [key]: "other" }),
  ).toThrow();
  expect(() =>
    attendanceClearanceEvidence(scope, attendance, { ...attendanceSource(), [key]: "other" }),
  ).toThrow();
});
it("connects both adapters to eligibility without producing officer signoffs", () => {
  const template: ClearanceTemplate = {
    id: scope.templateId,
    revision: 1,
    termId: scope.termId,
    requirements: [payment, attendance],
    signoffRoles: ["reviewer"],
  };
  const result = evaluateClearance(template, scope.studentId, [
    paymentClearanceEvidence(scope, payment, paymentSource()),
    attendanceClearanceEvidence(scope, attendance, attendanceSource()),
  ]);
  expect(result.eligibleForSignoff).toBe(true);
  expect(result.cleared).toBe(false);
});

it("preserves trusted aggregate fingerprints through both evidence adapters", () => {
  expect(
    paymentClearanceEvidence(scope, payment, {
      ...paymentSource(),
      sourceToken: "payment-snapshot-hash",
    }).sourceToken,
  ).toBe("payment-snapshot-hash");
  expect(
    attendanceClearanceEvidence(scope, attendance, {
      ...attendanceSource(),
      sourceToken: "attendance-snapshot-hash",
    }).sourceToken,
  ).toBe("attendance-snapshot-hash");
});
it.each(["", " ", "bad\nvalue", "a".repeat(501)])(
  "rejects malformed source fingerprint %s",
  (sourceToken) => {
    expect(() =>
      paymentClearanceEvidence(scope, payment, { ...paymentSource(), sourceToken }),
    ).toThrow();
    expect(() =>
      attendanceClearanceEvidence(scope, attendance, { ...attendanceSource(), sourceToken }),
    ).toThrow();
  },
);
