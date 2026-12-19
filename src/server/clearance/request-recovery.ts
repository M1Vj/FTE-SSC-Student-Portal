import "server-only";
import { ClearanceAccessError } from "./access";
import { canonicalClearanceCaseId, clearanceCommandDigest } from "./command-binding";
import { validateClearanceWireCommand, type ClearanceWireCommand } from "./request";

export type ClearanceRecoveryRequest = {
  p_case: string;
  p_actor: string;
  p_request: string;
  p_digest: string;
  p_expected_version: number;
};
/** Trusted identity-bound, uncached RPC. It must revalidate the session before
 * AND after reading, serialize with case commits, and check current read grants
 * and officer active/council/epoch. No production transport is installed here. */
export type ClearanceRecoveryRpc = (input: ClearanceRecoveryRequest) => Promise<unknown>;
export type ClearanceRecoveryResult = {
  caseId: string;
  requestId: string;
  reloadRequired: true;
  automaticRetryAllowed: false;
} & (
  | { status: "committed"; version: number }
  | { status: "not_found"; observedVersion: number }
  | { status: "unknown" }
);
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const version = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;

/** A missing receipt is only a serialized observation, never proof that a delayed
 * request cannot still commit. Do not retry automatically or mint a new request ID.
 * This function cannot submit a mutation: the injected capability only reads. */
export async function recoverClearanceRequest(
  caseId: string,
  actor: string,
  input: ClearanceWireCommand,
  rpc: ClearanceRecoveryRpc,
): Promise<ClearanceRecoveryResult> {
  // Freeze the validated input before the first await; callers cannot retarget it.
  caseId = canonicalClearanceCaseId(caseId);
  const command = structuredClone(validateClearanceWireCommand(input));
  const digest = clearanceCommandDigest(caseId, actor, command);
  const resultBase = {
    caseId,
    requestId: command.requestId,
    reloadRequired: true as const,
    automaticRetryAllowed: false as const,
  };
  const unknown = (): ClearanceRecoveryResult => ({ ...resultBase, status: "unknown" });
  let value: unknown;
  try {
    value = await rpc({
      p_case: caseId,
      p_actor: actor,
      p_request: command.requestId,
      p_digest: digest,
      p_expected_version: command.expectedVersion,
    });
  } catch (error) {
    if (error instanceof ClearanceAccessError && error.status !== 503) throw error;
    return unknown();
  }
  if (
    !object(value) ||
    value.caseId !== caseId ||
    value.actor !== actor ||
    value.requestId !== command.requestId ||
    value.commandDigest !== digest ||
    !version(value.observedVersion) ||
    value.observedVersion < command.expectedVersion
  )
    return unknown();
  const expectedKeys = [
    "caseId",
    "actor",
    "requestId",
    "commandDigest",
    "observedVersion",
    "status",
    ...(value.status === "committed" ? ["version"] : []),
  ];
  // Reject additional fields rather than reflecting a backend's private payload.
  if (
    Object.keys(value).length !== expectedKeys.length ||
    Object.keys(value).some((key) => !expectedKeys.includes(key))
  )
    return unknown();
  if (
    value.status === "committed" &&
    version(value.version) &&
    value.version === command.expectedVersion + 1 &&
    value.observedVersion >= value.version
  )
    return { ...resultBase, status: "committed", version: value.version };
  if (value.status === "not_found")
    return { ...resultBase, status: "not_found", observedVersion: value.observedVersion };
  return unknown();
}
