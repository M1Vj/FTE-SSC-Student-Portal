import "server-only";
import {
  validateClearancePrintData,
  type ClearancePrintData,
  type RecordedClearanceSignoff,
} from "../../domain/clearance-print";
import type { loadClearanceSnapshot } from "./snapshot";
import { clearanceStudentId } from "../../domain/clearance";
import {
  CLEARANCE_SIGNER_FALLBACK,
  validClearanceSignerName,
} from "../../domain/clearance-commands";

export function recordedSignoffs(
  loaded: Awaited<ReturnType<typeof loadClearanceSnapshot>>,
): RecordedClearanceSignoff[] {
  return loaded.record.signoffs.flatMap((signature) => {
    const entry = loaded.record.audit.findLast(
      (item) =>
        item.action === "sign" &&
        item.targetId === signature.role &&
        item.actor === signature.actor &&
        item.evaluationToken === signature.evaluationToken,
    );
    if (!entry || !Number.isFinite(Date.parse(entry.at))) return [];
    return [
      {
        role: signature.role,
        name: validClearanceSignerName(entry.signerName)
          ? entry.signerName
          : CLEARANCE_SIGNER_FALLBACK,
        at: entry.at,
      },
    ];
  });
}

/** A private read projection, never an issuance or a substitute for authorization. */
export function projectClearancePrint(
  caseId: string,
  termLabel: string,
  loaded: Awaited<ReturnType<typeof loadClearanceSnapshot>>,
  student: { studentId: string; name: string; program: string; year: string },
  checkedAt: string,
): ClearancePrintData {
  if (
    student.studentId !== loaded.record.scope.studentId ||
    clearanceStudentId(student.studentId) !== student.studentId ||
    ![student.name, student.program, student.year].every(
      (value) => typeof value === "string" && value.length <= 200 && !/[\p{Cc}\p{Cf}]/u.test(value),
    )
  )
    throw Error("Invalid clearance student projection.");
  const payments = loaded.template.requirements.filter((r) => r.kind === "payment");
  const signatures = new Map(
    recordedSignoffs(loaded).map(({ role, ...details }) => [role, details]),
  );
  let collectiblesCents: number | null = payments.length ? 0 : null;
  let balanceCents: number | null = payments.length ? 0 : null;
  for (const requirement of payments) {
    const evidence = loaded.evidence.find((item) => item.requirementId === requirement.id);
    const result = loaded.evaluation.requirements.find((item) => item.id === requirement.id);
    if (evidence?.kind !== "payment" || !evidence.final || result?.balanceCents == null) {
      collectiblesCents = balanceCents = null;
      break;
    }
    collectiblesCents! += evidence.chargeCents;
    balanceCents! += result.balanceCents;
  }
  const data: ClearancePrintData = {
    caseId,
    revision: loaded.record.version,
    termLabel,
    student: {
      name: student.name,
      id: student.studentId,
      programAndYear: [student.program, student.year].filter(Boolean).join(" · ") || "Not recorded",
      faculty: "Faculty of Teacher Education",
    },
    finances: { collectiblesCents, balanceCents, finesCents: null },
    signoffRoles: [...loaded.template.signoffRoles],
    review: {
      checkedAt,
      status: loaded.evaluation.cleared
        ? "cleared"
        : loaded.evaluation.eligibleForSignoff
          ? "awaiting_signoffs"
          : "needs_review",
      requirements: loaded.evaluation.requirements.map((r) => ({
        id: r.id,
        label: r.label,
        status: r.status,
        stale: r.staleOverride,
      })),
      signoffs: loaded.template.signoffRoles.map((role) => ({
        role,
        ...signatures.get(role),
        status: loaded.evaluation.staleSignoffRoles.includes(role)
          ? "stale"
          : loaded.evaluation.missingSignoffRoles.includes(role)
            ? "missing"
            : "current",
      })),
    },
  };
  validateClearancePrintData(data);
  return data;
}
