import "server-only";
import { ClearanceAccessError } from "./access";
import { canonicalClearanceCaseId } from "./command-binding";
import type {
  CancelPendingClearanceRequest,
  CancelPendingClearanceResult,
  PendingClearanceResolution,
} from "../../domain/clearance-request-resolution";

export type ClearanceResolutionRpc = {
  inspect(caseId: string, actor: string): Promise<unknown>;
  cancel(input: CancelPendingClearanceRequest, actor: string): Promise<unknown>;
};
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const exact = (v: Record<string, unknown>, keys: string[]) =>
  Object.keys(v).sort().join() === keys.sort().join();
const version = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const requestId = (v: unknown): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= 128 && !/[\p{Cc}\p{Cf}]/u.test(v);

export function validatePendingCancellation(value: unknown): CancelPendingClearanceRequest {
  if (
    !object(value) ||
    !exact(value, ["caseId", "requestId", "expectedVersion", "reason", "confirmed"])
  )
    throw new ClearanceAccessError(403);
  if (
    typeof value.caseId !== "string" ||
    canonicalClearanceCaseId(value.caseId) !== value.caseId ||
    !requestId(value.requestId) ||
    !version(value.expectedVersion) ||
    value.expectedVersion >= Number.MAX_SAFE_INTEGER ||
    value.confirmed !== true ||
    typeof value.reason !== "string" ||
    value.reason !== value.reason.trim() ||
    value.reason.length < 1 ||
    value.reason.length > 1000 ||
    /[\p{Cc}\p{Cf}]/u.test(value.reason)
  )
    throw new ClearanceAccessError(403);
  return structuredClone(value) as CancelPendingClearanceRequest;
}

export async function inspectPendingResolution(
  caseId: string,
  actor: string,
  rpc: ClearanceResolutionRpc,
): Promise<PendingClearanceResolution> {
  const result = await rpc.inspect(caseId, actor);
  if (!object(result) || result.caseId !== caseId || !version(result.observedVersion))
    throw new ClearanceAccessError(503);
  if (result.status === "clear" && exact(result, ["caseId", "status", "observedVersion"]))
    return result as PendingClearanceResolution;
  if (
    result.status === "pending" &&
    exact(result, [
      "caseId",
      "status",
      "requestId",
      "expectedVersion",
      "observedVersion",
      "createdAt",
    ]) &&
    requestId(result.requestId) &&
    version(result.expectedVersion) &&
    result.expectedVersion === result.observedVersion &&
    typeof result.createdAt === "string" &&
    result.createdAt.length <= 64 &&
    Number.isFinite(Date.parse(result.createdAt))
  )
    return result as PendingClearanceResolution;
  throw new ClearanceAccessError(503);
}

export async function cancelPendingRequest(
  input: CancelPendingClearanceRequest,
  actor: string,
  rpc: ClearanceResolutionRpc,
): Promise<CancelPendingClearanceResult> {
  const request = validatePendingCancellation(input);
  const result = await rpc.cancel(request, actor);
  if (
    !object(result) ||
    !exact(result, [
      "caseId",
      "requestId",
      "status",
      "observedVersion",
      "reloadRequired",
      "automaticRetryAllowed",
    ]) ||
    result.caseId !== request.caseId ||
    result.requestId !== request.requestId ||
    !["cancelled", "committed"].includes(String(result.status)) ||
    !version(result.observedVersion) ||
    result.observedVersion < request.expectedVersion ||
    (result.status === "committed" && result.observedVersion <= request.expectedVersion) ||
    result.reloadRequired !== true ||
    result.automaticRetryAllowed !== false
  )
    throw new ClearanceAccessError(503);
  return result as CancelPendingClearanceResult;
}
