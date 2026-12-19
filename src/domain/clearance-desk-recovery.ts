import type {
  ClearanceCase,
  ManualVerificationRequest,
  SignoffRequest,
  RevokeSignoffRequest,
} from "./clearance-workspace";

export type PendingClearanceOperation = {
  before: ClearanceCase;
  request: SignoffRequest | ManualVerificationRequest | RevokeSignoffRequest;
};

/** Read-only recovery observes the original operation; it never submits it again. */
export type ClearanceDeskRecoveryResult = {
  caseId: string;
  requestId: string;
  reloadRequired: true;
  automaticRetryAllowed: false;
} & (
  | { status: "committed"; version: number }
  | { status: "not_found"; observedVersion: number }
  | { status: "unknown" }
);

/** Keep the exact original command private in memory, isolated from callback mutation. */
export function snapshotPendingClearanceOperation(
  before: ClearanceCase,
  request: PendingClearanceOperation["request"],
): PendingClearanceOperation {
  const version =
    "expectedRevision" in request ? request.expectedRevision : request.expectedVersion;
  const token =
    "evaluationToken" in request ? request.evaluationToken : request.expectedEvaluationToken;
  if (
    request.caseId !== before.id ||
    !request.requestId.trim() ||
    !Number.isSafeInteger(before.revision) ||
    before.revision < 0 ||
    before.revision >= Number.MAX_SAFE_INTEGER ||
    version !== before.revision ||
    token !== before.evaluation.evaluationToken
  )
    throw new Error("The original clearance request is not valid.");
  return structuredClone({ before, request });
}

/** A historical commit is not a current signoff. Require a fresh authorized projection,
 * then ask the officer to review it. A not_found observation cannot fence a delayed write. */
export function reconcileClearanceDeskOperation(
  pending: PendingClearanceOperation,
  result: ClearanceDeskRecoveryResult,
  refreshed: ClearanceCase,
): ClearanceCase {
  const { before, request } = snapshotPendingClearanceOperation(pending.before, pending.request);
  if (
    result?.status !== "committed" ||
    result.caseId !== before.id ||
    result.requestId !== request.requestId ||
    result.reloadRequired !== true ||
    result.automaticRetryAllowed !== false ||
    result.version !== before.revision + 1 ||
    !refreshed ||
    refreshed.id !== before.id ||
    refreshed.studentId !== before.studentId ||
    refreshed.evaluation.scope.studentId !== before.studentId ||
    refreshed.evaluation.scope.termId !== before.evaluation.scope.termId ||
    refreshed.evaluation.scope.templateId !== before.evaluation.scope.templateId ||
    refreshed.evaluation.scope.templateRevision !== before.evaluation.scope.templateRevision ||
    !Number.isSafeInteger(refreshed.revision) ||
    refreshed.revision < result.version
  )
    throw new Error(
      "This save is still unconfirmed. Do not submit it again; ask an authorized officer to reconcile the original request.",
    );
  return refreshed;
}
