import {
  clearanceStudentId,
  type ClearanceEvidence,
  type ClearanceRequirement,
  type ClearanceScope,
} from "./clearance";
import type { PaymentSubmission } from "./payments";
import type { finesReport } from "./event-excuses";
import type { StudentIdentity } from "./event-attendance";

type SourceSnapshot = {
  sourceId: string;
  termId: string;
  revision: number;
  sourceToken?: string;
  complete: boolean;
  identityReviewed: boolean;
};
export type ClearancePaymentSnapshot = SourceSnapshot & {
  /** Explicit approved obligation amount, not inferred from submitted orders. */
  chargeCents: number;
  submissions: Pick<
    PaymentSubmission,
    "id" | "payableId" | "identity" | "paymentStatus" | "totalCents" | "paidCents"
  >[];
};
export type ClearanceAttendanceSnapshot = SourceSnapshot & {
  /** The reviewed required roster, not an unverified list of names/signature cells. */
  requiredRoster: StudentIdentity[];
  report: ReturnType<typeof finesReport>;
};
function requireCondition(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
function cents(value: unknown): asserts value is number {
  requireCondition(
    Number.isSafeInteger(value) && (value as number) >= 0,
    "Invalid clearance payment amount.",
  );
}
function validateBinding(
  scope: ClearanceScope,
  requirement: ClearanceRequirement,
  source: SourceSnapshot,
  kind: "payment" | "attendance",
) {
  requireCondition(
    source && requirement && typeof source === "object",
    "Invalid clearance source.",
  );
  requireCondition(
    requirement.kind === kind &&
      requirement.sourceId === source.sourceId &&
      scope.termId === source.termId &&
      typeof source.sourceId === "string" &&
      source.sourceId.trim() !== "",
    "Clearance source does not match the configured obligation and term.",
  );
  requireCondition(
    Number.isSafeInteger(source.revision) && source.revision > 0,
    "Invalid clearance source revision.",
  );
  requireCondition(
    typeof source.complete === "boolean" && typeof source.identityReviewed === "boolean",
    "Source completeness and identity review are required.",
  );
  if (source.sourceToken !== undefined)
    requireCondition(
      typeof source.sourceToken === "string" &&
        source.sourceToken.trim().length > 0 &&
        source.sourceToken.length <= 500 &&
        !/[\p{Cc}]/u.test(source.sourceToken),
      "Invalid source snapshot token.",
    );
  return {
    ...scope,
    studentId: clearanceStudentId(scope.studentId),
    requirementId: requirement.id,
    sourceId: source.sourceId,
    revision: source.revision,
    ...(source.sourceToken === undefined ? {} : { sourceToken: source.sourceToken }),
  };
}

/**
 * Server-side adapter contract. Fetch a complete, versioned payable snapshot and
 * approved term/obligation mapping under authorization before calling. Browser
 * supplied amounts, completeness flags or identity attestations are not trusted.
 */
export function paymentClearanceEvidence(
  scope: ClearanceScope,
  requirement: ClearanceRequirement,
  source: ClearancePaymentSnapshot,
): Extract<ClearanceEvidence, { kind: "payment" }> {
  const base = validateBinding(scope, requirement, source, "payment");
  cents(source.chargeCents);
  requireCondition(Array.isArray(source.submissions), "Invalid payment snapshot.");
  const ids = new Set<string>();
  let paidCents = 0;
  let unresolved = false;
  for (const submission of source.submissions) {
    requireCondition(
      submission &&
        typeof submission.id === "string" &&
        submission.id.trim() !== "" &&
        submission.payableId === source.sourceId,
      "Payment snapshot contains an unrelated or invalid receipt.",
    );
    requireCondition(!ids.has(submission.id), "Duplicate payment receipt.");
    ids.add(submission.id);
    requireCondition(
      submission.identity && typeof submission.identity === "object",
      "Invalid payment identity.",
    );
    const id = submission.identity.studentId;
    if (!id) {
      unresolved = true;
      continue;
    }
    const canonical = clearanceStudentId(id);
    requireCondition(
      ["pending", "verified", "rejected", "cancelled", "refunded"].includes(
        submission.paymentStatus,
      ),
      "Invalid payment status.",
    );
    cents(submission.totalCents);
    cents(submission.paidCents);
    if (canonical !== base.studentId) continue;
    if (submission.paymentStatus === "pending") unresolved = true;
    if (submission.paymentStatus !== "verified") continue;
    requireCondition(
      submission.paidCents >= submission.totalCents,
      "Verified receipt does not cover its order.",
    );
    // Credit only the actual approved order, never duplicate overpayment/change.
    paidCents += submission.totalCents;
    cents(paidCents);
  }
  return {
    ...base,
    kind: "payment",
    final: source.complete && source.identityReviewed && !unresolved,
    chargeCents: source.chargeCents,
    paidCents,
  };
}

/** Consume the existing fines report without inventing charges or excusing absences. */
export function attendanceClearanceEvidence(
  scope: ClearanceScope,
  requirement: ClearanceRequirement,
  source: ClearanceAttendanceSnapshot,
): Extract<ClearanceEvidence, { kind: "attendance" }> {
  const base = validateBinding(scope, requirement, source, "attendance");
  requireCondition(Array.isArray(source.requiredRoster), "Invalid required roster.");
  const rosterIds = source.requiredRoster.map((student) => clearanceStudentId(student?.studentId));
  requireCondition(new Set(rosterIds).size === rosterIds.length, "Duplicate required student ID.");
  const report = source.report;
  requireCondition(
    report &&
      (report.status === "FINAL" || report.status === "PROVISIONAL") &&
      Array.isArray(report.rows) &&
      Array.isArray(report.reasons),
    "Invalid attendance report.",
  );
  const rows = new Map<string, number>();
  for (const row of report.rows) {
    const id = clearanceStudentId(row?.student?.studentId);
    requireCondition(
      rosterIds.includes(id),
      "Attendance report contains a student outside the required roster.",
    );
    requireCondition(!rows.has(id), "Duplicate attendance report student.");
    requireCondition(
      Array.isArray(row.sessionIds) &&
        row.sessionIds.length > 0 &&
        row.sessionIds.every((id) => typeof id === "string" && id.trim() !== "") &&
        new Set(row.sessionIds).size === row.sessionIds.length,
      "Invalid missed-session evidence.",
    );
    rows.set(id, row.sessionIds.length);
  }
  return {
    ...base,
    kind: "attendance",
    final:
      source.complete &&
      source.identityReviewed &&
      rosterIds.includes(base.studentId) &&
      report.status === "FINAL" &&
      report.reasons.length === 0,
    missingCount: rows.get(base.studentId) ?? 0,
  };
}
