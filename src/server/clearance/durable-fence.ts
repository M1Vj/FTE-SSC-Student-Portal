import "server-only";
import { ClearanceAccessError } from "./access";
import { canonicalClearanceCaseId, clearanceCommandDigest } from "./command-binding";
import { validateClearanceWireCommand, type ClearanceWireCommand } from "./request";

export type ClearanceFenceRequest =
  | { operation: "inspect"; p_case: string; p_actor: string }
  | {
      operation: "prepare";
      p_case: string;
      p_actor: string;
      p_request: string;
      p_digest: string;
      p_expected_version: number;
    };
/** Trusted session-bound SQL capability only. No production transport is installed. */
export type ClearanceFenceRpc = (request: ClearanceFenceRequest) => Promise<unknown>;
export type ClearanceFenceState =
  | { status: "clear"; observedVersion: number }
  | { status: "blocked" }
  | {
      status: "pending";
      observedVersion: number;
      requestId: string;
      recoveryStatus: "committed" | "not_found" | "unknown";
    };
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const exact = (value: Record<string, unknown>, keys: string[]) =>
  Object.keys(value).sort().join(",") === keys.sort().join(",");
const version = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;
async function observe(rpc: ClearanceFenceRpc, request: ClearanceFenceRequest) {
  try {
    return await rpc(structuredClone(request));
  } catch (error) {
    if (error instanceof ClearanceAccessError && error.status !== 503) throw error;
    return null;
  }
}

/** Restore before presenting enabled actions. Clear is only an observation, not a
 * permit: every future command must still win its own durable SQL admission. */
export async function inspectClearanceFence(
  caseId: string,
  actor: string,
  rpc: ClearanceFenceRpc,
): Promise<ClearanceFenceState> {
  caseId = canonicalClearanceCaseId(caseId);
  const result = await observe(rpc, { operation: "inspect", p_case: caseId, p_actor: actor });
  if (
    !object(result) ||
    result.caseId !== caseId ||
    result.automaticRetryAllowed !== false ||
    !version(result.observedVersion)
  )
    return { status: "blocked" };
  const keys = ["caseId", "observedVersion", "automaticRetryAllowed", "status"];
  if (result.status === "clear" && exact(result, keys))
    return { status: "clear", observedVersion: result.observedVersion };
  if (
    result.status === "pending" &&
    exact(result, [...keys, "requestId", "recoveryStatus"]) &&
    typeof result.requestId === "string" &&
    result.requestId.length > 0 &&
    result.requestId.length <= 128 &&
    !/[\p{Cc}\p{Cf}]/u.test(result.requestId) &&
    ["committed", "not_found", "unknown"].includes(String(result.recoveryStatus))
  )
    return {
      status: "pending",
      observedVersion: result.observedVersion,
      requestId: result.requestId,
      recoveryStatus: result.recoveryStatus as "committed" | "not_found" | "unknown",
    };
  return { status: "blocked" };
}

/** Server-only admission AFTER request/session/CSRF/current command-policy validation.
 * Persisted fields omit reasons, evidence, financial details and command payload.
 * False/throw forbids dispatch or replay. A lost admission response stays fenced.
 * The caller may execute only once after true; SQL still checks the reservation. */
export async function prepareClearanceFence(
  caseId: string,
  actor: string,
  input: ClearanceWireCommand,
  rpc: ClearanceFenceRpc,
): Promise<boolean> {
  caseId = canonicalClearanceCaseId(caseId);
  const command = structuredClone(validateClearanceWireCommand(input));
  const digest = clearanceCommandDigest(caseId, actor, command);
  const result = await observe(rpc, {
    operation: "prepare",
    p_case: caseId,
    p_actor: actor,
    p_request: command.requestId,
    p_digest: digest,
    p_expected_version: command.expectedVersion,
  });
  return (
    object(result) &&
    exact(result, ["caseId", "requestId", "status", "automaticRetryAllowed"]) &&
    result.caseId === caseId &&
    result.requestId === command.requestId &&
    result.status === "admitted" &&
    result.automaticRetryAllowed === false
  );
}
