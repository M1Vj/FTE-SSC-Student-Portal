import "server-only";
import { createHash } from "node:crypto";
import {
  CLEARANCE_SIGNOFF_REASON,
  type ClearanceCommand,
  type ClearanceRecord,
} from "../../domain/clearance-commands";
import { ClearanceAccessError } from "./access";
import { validateClearanceWireCommand, type ClearanceWireCommand } from "./request";

/** PostgreSQL UUID aliases must have one binding identity. Bounded non-UUID
 * slugs remain usable only by synthetic adapters; the SQL function accepts UUIDs. */
export function canonicalClearanceCaseId(input: string): string {
  if (typeof input !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(input))
    throw new ClearanceAccessError(403);
  const compact = input.replaceAll("-", "");
  return /^[a-fA-F0-9]{32}$/.test(compact)
    ? compact
        .toLowerCase()
        .replace(/^(........)(....)(....)(....)(............)$/, "$1-$2-$3-$4-$5")
    : input;
}

/** Digest algorithm v1: fixed JSON tuple, exact strings, no whitespace normalization.
 * This is a correlation binding, not authentication or an authorization token. */
export function clearanceCommandDigest(
  caseId: string,
  actor: string,
  input: ClearanceWireCommand,
): string {
  caseId = canonicalClearanceCaseId(caseId);
  if (
    typeof actor !== "string" ||
    !/^(env|officer|primary):[^\s]{1,190}$/.test(actor) ||
    /[\p{Cc}\p{Cf}]/u.test(actor)
  )
    throw new ClearanceAccessError(403);
  const command = validateClearanceWireCommand(input);
  const fields = [
    "clearance-request:v1",
    caseId,
    actor,
    command.requestId,
    command.expectedVersion,
    command.expectedEvaluationDigest,
    command.action,
    "role" in command ? command.role : command.requirementId,
    "reason" in command ? command.reason : null,
    "evidenceDescription" in command ? command.evidenceDescription : null,
  ];
  return createHash("sha256").update(JSON.stringify(fields), "utf8").digest("hex");
}

export function clearanceCommandToWire(command: ClearanceCommand): ClearanceWireCommand {
  const { expectedEvaluationToken, ...rest } = command;
  return validateClearanceWireCommand({
    ...rest,
    expectedEvaluationDigest: createHash("sha256")
      .update(expectedEvaluationToken, "utf8")
      .digest("hex"),
  });
}

/** Attach only to the new entry. Existing history must remain byte-for-byte equal. */
export function bindClearanceAuditCommand(
  record: ClearanceRecord,
  caseId: string,
  actor: string,
  command: ClearanceWireCommand,
): ClearanceRecord {
  const entry = record.audit.at(-1);
  if (
    !entry ||
    entry.requestId !== command.requestId ||
    entry.actor !== actor ||
    entry.action !== command.action ||
    entry.targetId !== ("role" in command ? command.role : command.requirementId) ||
    (entry.reason !== ("reason" in command ? command.reason.trim() : "") &&
      !(command.action === "sign" && entry.reason === CLEARANCE_SIGNOFF_REASON)) ||
    createHash("sha256").update(entry.evaluationToken, "utf8").digest("hex") !==
      command.expectedEvaluationDigest ||
    ("evidenceDescription" in command &&
      entry.nextOverride?.evidenceDescription !== command.evidenceDescription.trim()) ||
    entry.version !== command.expectedVersion + 1 ||
    record.version !== entry.version
  )
    throw new ClearanceAccessError(503);
  return {
    ...record,
    audit: [
      ...record.audit.slice(0, -1),
      { ...entry, commandDigest: clearanceCommandDigest(caseId, actor, command) },
    ],
  };
}
