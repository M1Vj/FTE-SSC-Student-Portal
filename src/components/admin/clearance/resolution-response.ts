import type {
  PendingClearanceResolution,
  CancelPendingClearanceRequest,
  CancelPendingClearanceResult,
} from "../../../domain/clearance-request-resolution";
const version = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const id = (v: unknown): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= 128 && !/[\p{Cc}\p{Cf}]/u.test(v);
const exact = (v: Record<string, unknown>, keys: string[]) =>
  Object.keys(v).sort().join() === keys.sort().join();
export function acceptResolution(value: unknown, caseId: string): PendingClearanceResolution {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Invalid resolution response");
  const v = value as Record<string, unknown>;
  if (
    v.caseId !== caseId ||
    !version(v.observedVersion) ||
    (v.status !== "clear" && v.status !== "pending") ||
    (v.status === "clear" && !exact(v, ["caseId", "status", "observedVersion"])) ||
    (v.status === "pending" &&
      (!exact(v, [
        "caseId",
        "status",
        "requestId",
        "expectedVersion",
        "observedVersion",
        "createdAt",
      ]) ||
        !id(v.requestId) ||
        !version(v.expectedVersion) ||
        v.expectedVersion !== v.observedVersion ||
        typeof v.createdAt !== "string" ||
        v.createdAt.length > 64 ||
        !Number.isFinite(Date.parse(v.createdAt))))
  )
    throw Error("Invalid resolution response");
  return value as PendingClearanceResolution;
}
export function acceptCancellation(
  value: unknown,
  request: CancelPendingClearanceRequest,
): CancelPendingClearanceResult {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Invalid cancellation response");
  const v = value as Record<string, unknown>;
  if (
    !exact(v, [
      "caseId",
      "requestId",
      "status",
      "observedVersion",
      "reloadRequired",
      "automaticRetryAllowed",
    ]) ||
    v.caseId !== request.caseId ||
    v.requestId !== request.requestId ||
    (v.status !== "cancelled" && v.status !== "committed") ||
    !version(v.observedVersion) ||
    v.observedVersion < request.expectedVersion ||
    (v.status === "committed" && v.observedVersion <= request.expectedVersion) ||
    v.reloadRequired !== true ||
    v.automaticRetryAllowed !== false
  )
    throw Error("Invalid cancellation response");
  return value as CancelPendingClearanceResult;
}
