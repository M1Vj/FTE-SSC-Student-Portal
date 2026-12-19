import "server-only";
import { readBoundedJson } from "../../lib/auth/api-input";
import { ClearanceCommandError, type ClearanceCommand } from "../../domain/clearance-commands";

type Wire<T> = T extends unknown
  ? Omit<T, "expectedEvaluationToken"> & { expectedEvaluationDigest: string }
  : never;
export type ClearanceWireCommand = Wire<ClearanceCommand>;

/** Strict public command boundary. Identity, evidence and grants are server-owned. */
export async function readClearanceCommand(request: Request): Promise<ClearanceWireCommand> {
  if (request.method !== "POST") throw new ClearanceCommandError("Use POST.", 400);
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
  )
    throw new ClearanceCommandError("Submit JSON clearance details.", 400);
  let input: unknown;
  try {
    input = await readBoundedJson(request, 16_384);
  } catch {
    throw new ClearanceCommandError("Invalid clearance request.", 400);
  }
  return validateClearanceWireCommand(input);
}

/** Shared strict validation for HTTP input and server-generated command bindings. */
export function validateClearanceWireCommand(input: unknown): ClearanceWireCommand {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new ClearanceCommandError("Invalid clearance request.", 400);
  const value = input as Record<string, unknown>;
  const variants: Record<string, string[]> = {
    waive: ["requirementId", "reason"],
    hold: ["requirementId", "reason"],
    remove_override: ["requirementId", "reason"],
    verify_manual: ["requirementId", "reason", "evidenceDescription"],
    remove_manual_verification: ["requirementId", "reason"],
    sign: ["role"],
    revoke: ["role", "reason"],
  };
  if (typeof value.action !== "string" || !Object.hasOwn(variants, value.action))
    throw new ClearanceCommandError("Invalid clearance action.", 400);
  const allowed = [
    "action",
    "requestId",
    "expectedVersion",
    "expectedEvaluationDigest",
    ...variants[value.action],
  ];
  if (
    Object.keys(value).length !== allowed.length ||
    Object.keys(value).some((key) => !allowed.includes(key))
  )
    throw new ClearanceCommandError("Unexpected clearance fields.", 400);
  for (const key of allowed.filter((key) => key !== "expectedVersion")) {
    const item = value[key];
    const max = key === "expectedEvaluationDigest" ? 64 : key === "requestId" ? 128 : 500;
    if (typeof item !== "string" || !item.trim() || item.length > max || /[\p{Cc}]/u.test(item))
      throw new ClearanceCommandError("Invalid clearance details.", 400);
  }
  if (!/^[a-f0-9]{64}$/.test(value.expectedEvaluationDigest as string))
    throw new ClearanceCommandError("Invalid evaluation digest.", 400);
  if (!Number.isSafeInteger(value.expectedVersion) || (value.expectedVersion as number) < 0)
    throw new ClearanceCommandError("Invalid clearance revision.", 400);
  return value as ClearanceWireCommand;
}
