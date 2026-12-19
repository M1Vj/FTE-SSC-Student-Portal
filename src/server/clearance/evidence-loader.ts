import "server-only";
import { clearanceStudentId, type ClearanceEvidence } from "../../domain/clearance";
import { type ClearanceRecord } from "../../domain/clearance-commands";
import {
  paymentClearanceEvidence,
  attendanceClearanceEvidence,
  type ClearancePaymentSnapshot,
} from "../../domain/clearance-evidence";
import {
  finesReport,
  requiredRoster,
  EXCUSE_STATUSES,
  parseAttendancePolicy,
  type EventExcuse,
} from "../../domain/event-excuses";
import { type AttendanceEvent, type AttendanceRecord } from "../../domain/event-attendance";
import { validateClearanceSourcePlan, type ConfiguredClearanceTemplate } from "./source-plan";

type PaymentRows = {
  sourceId: string;
  revision: number;
  complete: boolean;
  submissions: ClearancePaymentSnapshot["submissions"];
};
type AttendanceRows = {
  event: AttendanceEvent;
  complete: boolean;
  records: AttendanceRecord[];
  excuses: EventExcuse[];
  preparedDevices: number;
};
export type ClearanceSourceReaders = {
  /** Authorized, uncached, complete source reads. Never browser-supplied snapshots. */
  payment(sourceId: string, studentId: string): Promise<PaymentRows | null>;
  attendance(sourceId: string, studentId: string): Promise<AttendanceRows | null>;
};
export type ClearanceSourceNotice = {
  requirementId: string;
  code: "unconfigured" | "identity_review" | "source_unavailable" | "manual";
  message: string;
};

/** Used only within loadClearanceSnapshot's before/after token checks. This is a
 * source mapper, not authorization, an RPC, or a replacement for atomic commit. */
export async function loadMappedClearanceEvidence(
  record: ClearanceRecord,
  template: ConfiguredClearanceTemplate,
  sourceToken: string,
  readers: ClearanceSourceReaders,
  now: number,
) {
  if (
    !/^[a-f0-9]{64}$/.test(sourceToken) ||
    !Number.isFinite(now) ||
    record.scope.templateId !== template.id ||
    record.scope.templateRevision !== template.revision ||
    record.scope.termId !== template.termId
  )
    throw new Error("Reload this student's clearance before reviewing its evidence.");
  const studentId = clearanceStudentId(record.scope.studentId);
  const belongsToStudent = (id: unknown): boolean => {
    if (typeof id !== "string" || !id.trim()) return true; // Unknown identities need review.
    return id.trim().toUpperCase() === studentId;
  };
  const plan = validateClearanceSourcePlan(template);
  const evidence: ClearanceEvidence[] = [];
  const notices: ClearanceSourceNotice[] = [];
  for (const requirement of template.requirements) {
    const binding = plan?.bindings.find((b) => b.requirementId === requirement.id);
    if (requirement.kind === "manual") {
      notices.push({
        requirementId: requirement.id,
        code: "manual",
        message:
          "An authorized officer can verify this requirement using evidence available today.",
      });
      continue;
    }
    if (!plan || plan.status !== "approved" || !binding) {
      notices.push({
        requirementId: requirement.id,
        code: "unconfigured",
        message:
          "This requirement is not yet linked to an approved event or payable. Missing records do not mean it was not completed.",
      });
      continue;
    }
    if (!plan.reviewedStudentIds.includes(studentId)) {
      notices.push({
        requirementId: requirement.id,
        code: "identity_review",
        message:
          "Confirm this student's institutional ID before linking records. Do not match by name alone.",
      });
      continue;
    }
    try {
      if (binding.kind === "payment") {
        const rows = await readers.payment(binding.sourceId, studentId);
        if (!rows || rows.sourceId !== binding.sourceId) throw new Error("Unavailable source");
        evidence.push(
          paymentClearanceEvidence(record.scope, requirement, {
            ...rows,
            submissions: rows.submissions.filter((row) =>
              belongsToStudent(row?.identity?.studentId),
            ),
            termId: plan.termId,
            sourceToken,
            identityReviewed: true,
            chargeCents: binding.chargeCents!,
          }),
        );
      } else {
        const rows = await readers.attendance(binding.sourceId, studentId);
        if (!rows || !Array.isArray(rows.records) || !Array.isArray(rows.excuses))
          throw new Error("Unavailable attendance");
        const targetRecords = rows.records.filter((row) =>
          belongsToStudent(row?.student?.studentId),
        );
        const targetExcuses = rows.excuses.filter((row) =>
          belongsToStudent(row?.student?.studentId),
        );
        if (
          rows.event.id !== binding.sourceId ||
          typeof rows.complete !== "boolean" ||
          !Number.isSafeInteger(rows.preparedDevices) ||
          rows.preparedDevices < 0 ||
          !Array.isArray(rows.records) ||
          !Array.isArray(rows.excuses) ||
          !Array.isArray(rows.event.sessions) ||
          rows.event.sessions.length === 0 ||
          !Array.isArray(rows.event.roster) ||
          rows.event.sessions.some(
            (s) =>
              !s.id ||
              !Number.isFinite(Date.parse(s.opensAt)) ||
              !Number.isFinite(Date.parse(s.closesAt)) ||
              Date.parse(s.opensAt) >= Date.parse(s.closesAt),
          ) ||
          new Set(rows.event.sessions.map((s) => s.id)).size !== rows.event.sessions.length ||
          targetRecords.some(
            (r) =>
              r.eventId !== binding.sourceId ||
              !rows.event.sessions.some((s) => s.id === r.sessionId),
          ) ||
          targetExcuses.some(
            (e) =>
              e.eventId !== binding.sourceId ||
              e.sessionIds.some((id) => !rows.event.sessions.some((s) => s.id === id)),
          )
        )
          throw new Error("Unavailable attendance");
        const event = {
          ...rows.event,
          ...parseAttendancePolicy(rows.event as unknown as Record<string, unknown>),
          roster: rows.event.roster.map((student) => ({
            ...student,
            studentId: clearanceStudentId(student.studentId),
          })),
        };
        const records = targetRecords.map((row) => ({
          ...row,
          student: { ...row.student, studentId: clearanceStudentId(row.student.studentId) },
        }));
        const excuses = targetExcuses.map((row) => {
          if (!EXCUSE_STATUSES.includes(row.status)) throw new Error("Unrecognized excuse status");
          return {
            ...row,
            student: { ...row.student, studentId: clearanceStudentId(row.student.studentId) },
          };
        });
        evidence.push(
          attendanceClearanceEvidence(record.scope, requirement, {
            sourceId: binding.sourceId,
            termId: plan.termId,
            revision: rows.event.revision,
            sourceToken,
            complete: rows.complete && rows.event.status === "closed",
            identityReviewed: true,
            requiredRoster: requiredRoster(event),
            report: finesReport(
              event,
              records.filter((row) => row.student.studentId === studentId),
              excuses.filter((row) => row.student.studentId === studentId),
              rows.preparedDevices,
              now,
            ),
          }),
        );
      }
    } catch {
      // Do not leak receipt/roster/error details or turn an outage into an unpaid/absent verdict.
      notices.push({
        requirementId: requirement.id,
        code: "source_unavailable",
        message:
          "We could not verify these records. Try refreshing, or use authorized off-system verification after checking the evidence.",
      });
    }
  }
  return { evidence, notices };
}
