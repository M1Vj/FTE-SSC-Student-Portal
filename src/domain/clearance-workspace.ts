import type { ClearanceEvaluation } from "./clearance";
import type { RecordedClearanceSignoff } from "./clearance-print";

/** Server-issued projection only. Names never establish identity or authorization. */
export type ClearanceCase = {
  id: string;
  revision: number;
  studentId: string;
  name: string;
  program: string;
  year: string;
  evaluation: ClearanceEvaluation;
  authorizedRole: string | null;
  authorizedRoles?: string[];
  multipleSignoffs?: boolean;
  recordedSignoffs?: RecordedClearanceSignoff[];
  /** Server-derived explicit capability, never inferred from signing/payment access. */
  canVerifyManual?: boolean;
  /** Dedicated permission to terminally cancel an abandoned pending request. */
  canResolveRequests?: boolean;
  /** Dedicated server capability; signing access never implies revocation. */
  canRevoke?: boolean;
  revocableRoles?: string[];
};
export type ClearanceFilter = "all" | "ready" | "review" | "signed";
export function pendingSigningRoles(item: ClearanceCase): string[] {
  const roles = item.authorizedRoles ?? (item.authorizedRole ? [item.authorizedRole] : []);
  return roles.filter((role) => item.evaluation.missingSignoffRoles.includes(role));
}
export function canSignCase(item: ClearanceCase): boolean {
  return (
    item.studentId === item.evaluation.scope.studentId &&
    item.evaluation.eligibleForSignoff &&
    pendingSigningRoles(item).length > 0
  );
}
export function caseStatus(item: ClearanceCase): ClearanceFilter {
  if (item.evaluation.cleared) return "signed";
  if (canSignCase(item)) return "ready";
  return "review";
}
export function filterClearanceQueue(
  items: ClearanceCase[],
  query: string,
  filter: ClearanceFilter,
) {
  const needle = query.trim().toLocaleLowerCase();
  return items.filter(
    (item) =>
      (filter === "all" || caseStatus(item) === filter) &&
      (!needle ||
        [item.studentId, item.name, item.program, item.year].some((value) =>
          value.toLocaleLowerCase().includes(needle),
        )),
  );
}
export type SignoffRequest = {
  caseId: string;
  expectedRevision: number;
  evaluationToken: string;
  role: string;
  requestId: string;
};
export type SignoffReceipt = {
  requestId: string;
  previousRevision: number;
  signedEvaluationToken: string;
  signedRole: string;
  item: ClearanceCase;
};
export type RevokeSignoffRequest = {
  action: "revoke";
  caseId: string;
  role: string;
  reason: string;
  confirmed: true;
  expectedVersion: number;
  expectedEvaluationToken: string;
  requestId: string;
};
export type RevokeSignoffReceipt = {
  requestId: string;
  previousVersion: number;
  previousEvaluationToken: string;
  revokedRole: string;
  item: ClearanceCase;
};
export function acceptRevokeSignoffReceipt(
  before: ClearanceCase,
  request: RevokeSignoffRequest,
  receipt: RevokeSignoffReceipt,
): ClearanceCase {
  const after = receipt?.item;
  if (
    before.canRevoke !== true ||
    !before.revocableRoles?.includes(request.role) ||
    request.confirmed !== true ||
    !request.reason.trim() ||
    request.caseId !== before.id ||
    request.expectedVersion !== before.revision ||
    request.expectedEvaluationToken !== before.evaluation.evaluationToken ||
    receipt?.requestId !== request.requestId ||
    receipt.previousVersion !== before.revision ||
    receipt.previousEvaluationToken !== request.expectedEvaluationToken ||
    receipt.revokedRole !== request.role ||
    !after ||
    after.id !== before.id ||
    after.studentId !== before.studentId ||
    after.evaluation.scope.studentId !== before.studentId ||
    after.evaluation.scope.termId !== before.evaluation.scope.termId ||
    after.evaluation.scope.templateId !== before.evaluation.scope.templateId ||
    after.evaluation.scope.templateRevision !== before.evaluation.scope.templateRevision ||
    after.revision !== before.revision + 1 ||
    !after.evaluation.missingSignoffRoles.includes(request.role) ||
    after.evaluation.staleSignoffRoles.includes(request.role) ||
    after.revocableRoles?.includes(request.role)
  )
    throw Error("Revocation could not be confirmed. Check the original save before continuing.");
  return after;
}
/** Not authorization: validates that a displayed acknowledgement belongs to this operation. */
export function acceptSignoffReceipt(
  before: ClearanceCase,
  request: SignoffRequest,
  receipt: SignoffReceipt,
): ClearanceCase {
  const after = receipt?.item;
  if (
    !after ||
    request.caseId !== before.id ||
    request.expectedRevision !== before.revision ||
    request.evaluationToken !== before.evaluation.evaluationToken ||
    !pendingSigningRoles(before).includes(request.role) ||
    receipt.requestId !== request.requestId ||
    receipt.previousRevision !== before.revision ||
    receipt.signedEvaluationToken !== request.evaluationToken ||
    receipt.signedRole !== request.role ||
    after.id !== before.id ||
    after.studentId !== before.studentId ||
    after.evaluation.scope.studentId !== before.studentId ||
    after.evaluation.scope.termId !== before.evaluation.scope.termId ||
    after.evaluation.scope.templateId !== before.evaluation.scope.templateId ||
    after.evaluation.scope.templateRevision !== before.evaluation.scope.templateRevision ||
    !Number.isSafeInteger(after.revision) ||
    after.revision <= before.revision ||
    after.evaluation.missingSignoffRoles.includes(request.role) ||
    after.evaluation.staleSignoffRoles.includes(request.role)
  ) {
    throw new Error("The save could not be confirmed. Refresh this student before continuing.");
  }
  return after;
}

export type ManualVerificationRequest = {
  caseId: string;
  action: "verify_manual";
  requirementId: string;
  reason: string;
  evidenceDescription: string;
  expectedVersion: number;
  expectedEvaluationToken: string;
  requestId: string;
};
export type ManualVerificationReceipt = {
  requestId: string;
  previousVersion: number;
  previousEvaluationToken: string;
  requirementId: string;
  item: ClearanceCase;
};
export function canManuallyVerify(item: ClearanceCase, requirementId: string): boolean {
  const requirement = item.evaluation.requirements.find((value) => value.id === requirementId);
  return Boolean(
    item.canVerifyManual === true &&
      item.studentId === item.evaluation.scope.studentId &&
      requirement &&
      ["unknown", "outstanding"].includes(requirement.status) &&
      (!requirement.override || requirement.override.decision === "verify_manual"),
  );
}
export function acceptManualVerificationReceipt(
  before: ClearanceCase,
  request: ManualVerificationRequest,
  receipt: ManualVerificationReceipt,
): ClearanceCase {
  const after = receipt?.item;
  const original = before.evaluation.requirements.find(
    (value) => value.id === request.requirementId,
  );
  const requirement = after?.evaluation.requirements.find(
    (value) => value.id === request.requirementId,
  );
  if (
    !canManuallyVerify(before, request.requirementId) ||
    request.caseId !== before.id ||
    request.expectedVersion !== before.revision ||
    request.expectedEvaluationToken !== before.evaluation.evaluationToken ||
    !after ||
    receipt.requestId !== request.requestId ||
    receipt.previousVersion !== before.revision ||
    receipt.previousEvaluationToken !== request.expectedEvaluationToken ||
    receipt.requirementId !== request.requirementId ||
    after.id !== before.id ||
    after.studentId !== before.studentId ||
    after.evaluation.scope.studentId !== before.studentId ||
    after.evaluation.scope.termId !== before.evaluation.scope.termId ||
    after.evaluation.scope.templateId !== before.evaluation.scope.templateId ||
    after.evaluation.scope.templateRevision !== before.evaluation.scope.templateRevision ||
    !Number.isSafeInteger(after.revision) ||
    after.revision <= before.revision ||
    requirement?.status !== "manually_verified" ||
    requirement?.evidenceStatus !== original?.evidenceStatus ||
    requirement?.balanceCents !== original?.balanceCents ||
    requirement.override?.decision !== "verify_manual" ||
    requirement.override.reason !== request.reason ||
    requirement.override.evidenceDescription !== request.evidenceDescription ||
    !requirement.override.actor?.trim() ||
    requirement.staleOverride
  ) {
    throw new Error(
      "Manual verification could not be confirmed. Refresh this student before continuing.",
    );
  }
  return after;
}
