import {
  evaluateClearance,
  type ClearanceEvidence,
  type ClearanceEvaluation,
  type ClearanceOverride,
  type ClearanceScope,
  type ClearanceSignoff,
  type ClearanceTemplate,
} from "./clearance";

export const CLEARANCE_SIGNOFF_REASON = "Student identity and requirements reviewed.";
export const CLEARANCE_SIGNER_FALLBACK = "Clearance officer";

export function validClearanceSignerName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim() === value &&
    value.length > 0 &&
    Array.from(value).length <= 200 &&
    !/[\p{Cc}\p{Cf}]/u.test(value)
  );
}

/** Resolve capabilities from authenticated server policy, never request JSON. */
export type ClearancePrincipal = {
  actor: string;
  signerName?: string;
  canView: boolean;
  canOverride: boolean;
  canRevoke: boolean;
  canSignOff?: boolean;
  canVerifyManual?: boolean;
  signoffRoles: string[];
};
export type ClearanceCommand = {
  requestId: string;
  expectedVersion: number;
  expectedEvaluationToken: string;
} & (
  | { action: "waive" | "hold" | "remove_override"; requirementId: string; reason: string }
  | { action: "verify_manual"; requirementId: string; reason: string; evidenceDescription: string }
  | { action: "remove_manual_verification"; requirementId: string; reason: string }
  | { action: "sign"; role: string }
  | { action: "revoke"; role: string; reason: string }
);
export type ClearanceAuditEntry = {
  requestId: string;
  /** Added only by the trusted server command boundary; absent on legacy history. */
  commandDigest?: string;
  version: number;
  actor: string;
  signerName?: string;
  at: string;
  action: ClearanceCommand["action"];
  targetId: string;
  reason: string;
  invalidatedSignoffs: ClearanceSignoff[];
  previousOverride: ClearanceOverride | null;
  nextOverride: ClearanceOverride | null;
  evaluationToken: string;
  resultEvaluationToken: string;
};
export type ClearanceRecord = {
  scope: ClearanceScope;
  version: number;
  overrides: ClearanceOverride[];
  signoffs: ClearanceSignoff[];
  audit: ClearanceAuditEntry[];
};
export class ClearanceCommandError extends Error {
  constructor(
    message: string,
    public status: 400 | 403 | 409,
  ) {
    super(message);
  }
}
function demand(value: unknown, message: string, status: 400 | 403 | 409 = 400): asserts value {
  if (!value) throw new ClearanceCommandError(message, status);
}
function text(value: unknown, name: string, max = 500): asserts value is string {
  demand(
    typeof value === "string" &&
      value.trim().length > 0 &&
      value.length <= max &&
      !/[\p{Cc}]/u.test(value),
    `Invalid ${name}.`,
  );
}
export function newClearanceRecord(
  template: ClearanceTemplate,
  studentId: string,
): ClearanceRecord {
  const initial = evaluateClearance(template, studentId, []);
  return { scope: initial.scope, version: 0, overrides: [], signoffs: [], audit: [] };
}

/**
 * Pure command transaction. The storage adapter must atomically compare-and-swap
 * BOTH record version and the source/template versions used for this evaluation.
 * Returning a new record is not a saved approval. Preserve the previous audit
 * history and do not advance an officer queue until durable saving succeeds.
 */
export function applyClearanceCommand(
  record: ClearanceRecord,
  template: ClearanceTemplate,
  evidence: ClearanceEvidence[],
  principal: ClearancePrincipal,
  command: ClearanceCommand,
  now: string,
): { record: ClearanceRecord; evaluation: ClearanceEvaluation } {
  demand(principal && principal.canView === true, "Clearance access is required.", 403);
  text(principal.actor, "actor");
  demand(Array.isArray(principal.signoffRoles), "Invalid signing permissions.", 403);
  demand(
    record &&
      Number.isSafeInteger(record.version) &&
      record.version >= 0 &&
      record.version < Number.MAX_SAFE_INTEGER &&
      Array.isArray(record.audit),
    "Invalid clearance record.",
  );
  demand(
    record.scope?.templateId === template.id &&
      record.scope.templateRevision === template.revision &&
      record.scope.termId === template.termId,
    "The clearance template changed. Reload the student.",
    409,
  );
  demand(command && typeof command === "object", "Invalid clearance command.");
  text(command.requestId, "request ID", 128);
  demand(
    !record.audit.some((entry) => entry.requestId === command.requestId),
    "This request was already recorded. Reload the student before another action.",
    409,
  );
  demand(
    Number.isSafeInteger(command.expectedVersion) && command.expectedVersion === record.version,
    "Another officer changed this record. Reload before continuing.",
    409,
  );
  demand(
    typeof now === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(now) &&
      Number.isFinite(Date.parse(now)) &&
      new Date(now).toISOString().replace(".000Z", "Z") === now.replace(".000Z", "Z"),
    "Invalid audit timestamp.",
  );
  const before = evaluateClearance(
    template,
    record.scope.studentId,
    evidence,
    record.overrides,
    record.signoffs,
  );
  demand(
    command.expectedEvaluationToken === before.evaluationToken,
    "The supporting evidence changed. Reload and review it before continuing.",
    409,
  );
  let overrides = record.overrides.map((item) => ({ ...item }));
  let signoffs = record.signoffs.map((item) => ({ ...item }));
  let targetId: string;
  let reason = "";
  let invalidatedSignoffs: ClearanceSignoff[] = [];
  const signerName =
    command.action === "sign" && principal.canSignOff
      ? (principal.signerName ?? CLEARANCE_SIGNER_FALLBACK)
      : undefined;
  if (signerName !== undefined)
    demand(validClearanceSignerName(signerName), "Invalid sign-off attribution.");
  let previousOverride: ClearanceOverride | null = null;
  let nextOverride: ClearanceOverride | null = null;
  if (command.action === "sign" || command.action === "revoke") {
    text(command.role, "signoff role");
    targetId = command.role;
    demand(template.signoffRoles.includes(command.role), "Unknown signoff role.");
    if (command.action === "sign") {
      demand(
        principal.canSignOff === true || principal.signoffRoles.includes(command.role),
        "You cannot sign for this role.",
        403,
      );
      if (principal.canSignOff) reason = CLEARANCE_SIGNOFF_REASON;
      demand(before.eligibleForSignoff, "Resolve the requirements before signing.", 409);
      demand(
        !signoffs.some(
          (item) => item.role === command.role && item.evaluationToken === before.evaluationToken,
        ),
        "This role already signed the current evaluation.",
        409,
      );
      invalidatedSignoffs = signoffs
        .filter((item) => item.role === command.role)
        .map((item) => ({ ...item }));
      signoffs = signoffs.filter((item) => item.role !== command.role);
      signoffs.push({
        ...before.scope,
        role: command.role,
        actor: principal.actor,
        ...(signerName === undefined ? {} : { signerName }),
        evaluationToken: before.evaluationToken,
      });
    } else {
      demand(
        principal.canRevoke === true ||
          (principal.canSignOff === true &&
            signoffs.some((item) => item.role === command.role && item.actor === principal.actor)),
        "Revocation access is required.",
        403,
      );
      text(command.reason, "revocation reason");
      reason = command.reason.trim();
      demand(
        signoffs.some((item) => item.role === command.role),
        "This role has no signature to revoke.",
        409,
      );
      invalidatedSignoffs = signoffs
        .filter((item) => item.role === command.role)
        .map((item) => ({ ...item }));
      signoffs = signoffs.filter((item) => item.role !== command.role);
    }
  } else {
    demand(
      command.action === "waive" ||
        command.action === "hold" ||
        command.action === "remove_override" ||
        command.action === "verify_manual" ||
        command.action === "remove_manual_verification",
      "Unknown clearance action.",
    );
    const manual =
      command.action === "verify_manual" || command.action === "remove_manual_verification";
    demand(
      manual ? principal.canVerifyManual === true : principal.canOverride === true,
      manual ? "Manual verification access is required." : "Override access is required.",
      403,
    );
    text(command.requirementId, "requirement ID");
    targetId = command.requirementId;
    text(command.reason, "override reason");
    reason = command.reason.trim();
    const requirement = before.requirements.find((item) => item.id === command.requirementId);
    demand(requirement, "Unknown requirement.");
    const old = overrides.find((item) => item.requirementId === command.requirementId);
    previousOverride = old ? { ...old } : null;
    demand(
      !old || (manual ? old.decision === "verify_manual" : old.decision !== "verify_manual"),
      manual
        ? "Remove the existing hold or waiver before manually verifying this requirement."
        : "Remove the manual verification before adding a hold or waiver.",
      409,
    );
    if (command.action === "remove_override" || command.action === "remove_manual_verification")
      demand(old, "This requirement has no matching decision to remove.", 409);
    if (command.action === "verify_manual")
      text(command.evidenceDescription, "manual verification evidence");
    overrides = overrides.filter((item) => item.requirementId !== command.requirementId);
    // A temporary hold must never resurrect old approvals when later removed.
    invalidatedSignoffs = signoffs.map((item) => ({ ...item }));
    signoffs = [];
    if (command.action !== "remove_override" && command.action !== "remove_manual_verification") {
      // Record version gives every new override a monotonic revision, even after removal.
      overrides.push({
        ...before.scope,
        requirementId: command.requirementId,
        revision: record.version + 1,
        actor: principal.actor,
        reason,
        decision: command.action,
        ...(command.action === "verify_manual"
          ? { evidenceDescription: command.evidenceDescription.trim() }
          : {}),
        evidenceToken: requirement.evidenceToken,
      });
    }
  }
  if (
    command.action === "waive" ||
    command.action === "hold" ||
    command.action === "verify_manual"
  ) {
    const added = overrides.find((item) => item.requirementId === command.requirementId);
    nextOverride = added ? { ...added } : null;
  }
  const after = evaluateClearance(template, before.scope.studentId, evidence, overrides, signoffs);
  const next: ClearanceRecord = {
    scope: { ...before.scope },
    version: record.version + 1,
    overrides,
    signoffs,
    audit: [
      ...record.audit.map((item) => ({
        ...item,
        previousOverride: item.previousOverride ? { ...item.previousOverride } : null,
        nextOverride: item.nextOverride ? { ...item.nextOverride } : null,
        invalidatedSignoffs: item.invalidatedSignoffs.map((signature) => ({ ...signature })),
      })),
      {
        requestId: command.requestId,
        version: record.version + 1,
        actor: principal.actor,
        ...(signerName === undefined ? {} : { signerName }),
        at: now,
        action: command.action,
        targetId,
        reason,
        invalidatedSignoffs,
        previousOverride,
        nextOverride,
        evaluationToken: before.evaluationToken,
        resultEvaluationToken: after.evaluationToken,
      },
    ],
  };
  return {
    record: next,
    evaluation: after,
  };
}
