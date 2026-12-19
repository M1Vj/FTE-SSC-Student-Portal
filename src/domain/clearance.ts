/**
 * Pure clearance decisions. Callers must authenticate, authorize and persist
 * evidence, overrides and signatures; this module does not grant those rights.
 * Source adapters must preserve provisional/unresolved data as unknown.
 */
export type ClearanceRequirement = {
  id: string;
  label: string;
  kind: "payment" | "attendance" | "manual";
  sourceId: string;
};
export type ClearanceTemplate = {
  id: string;
  revision: number;
  termId: string;
  requirements: ClearanceRequirement[];
  signoffRoles: string[];
};
export type ClearanceScope = {
  templateId: string;
  templateRevision: number;
  termId: string;
  studentId: string;
};
export type ClearanceEvidence = ClearanceScope & {
  requirementId: string;
  sourceId: string;
  revision: number;
  /** Trusted source snapshot fingerprint; live adapters must provide it. */
  sourceToken?: string;
} & (
    | {
        kind: "payment";
        final: boolean;
        chargeCents: number;
        paidCents: number;
      }
    | { kind: "attendance"; final: boolean; missingCount: number }
    | { kind: "manual"; final: boolean; satisfied: boolean }
  );
export type ClearanceOverride = ClearanceScope & {
  requirementId: string;
  revision: number;
  actor: string;
  reason: string;
  decision: "waive" | "hold" | "verify_manual";
  evidenceDescription?: string;
  evidenceToken: string;
};
export type ClearanceSignoff = ClearanceScope & {
  role: string;
  actor: string;
  signerName?: string;
  evaluationToken: string;
};
export type ClearanceRequirementResult = {
  id: string;
  label: string;
  evidenceStatus: "unknown" | "outstanding" | "satisfied";
  status: "unknown" | "outstanding" | "satisfied" | "waived" | "manually_verified";
  /** null is unknown, never a zero balance. Overpayment is not carried to other dues. */
  balanceCents: number | null;
  evidenceToken: string;
  override: {
    actor: string;
    reason: string;
    decision: "waive" | "hold" | "verify_manual";
    evidenceDescription?: string;
  } | null;
  staleOverride: boolean;
};
export type ClearanceEvaluation = {
  scope: ClearanceScope;
  requirements: ClearanceRequirementResult[];
  eligibleForSignoff: boolean;
  cleared: boolean;
  evaluationToken: string;
  missingSignoffRoles: string[];
  staleSignoffRoles: string[];
};

function requireCondition(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
function label(value: unknown, name: string): asserts value is string {
  requireCondition(
    typeof value === "string" &&
      value.trim().length > 0 &&
      value.length <= 500 &&
      !/[\p{Cc}]/u.test(value),
    `Invalid ${name}.`,
  );
}
function integer(value: unknown, name: string, minimum = 0): asserts value is number {
  requireCondition(Number.isSafeInteger(value) && (value as number) >= minimum, `Invalid ${name}.`);
}
function unique(values: string[], name: string) {
  requireCondition(new Set(values).size === values.length, `Duplicate ${name}.`);
}
/** Exact identifier canonicalization only; no punctuation stripping or name matching. */
export function clearanceStudentId(value: string): string {
  requireCondition(
    typeof value === "string" &&
      value.length <= 64 &&
      /^[a-z0-9][a-z0-9._/-]*$/i.test(value.trim()),
    "A verified student ID is required.",
  );
  return value.trim().toUpperCase();
}
function validateTemplate(template: ClearanceTemplate) {
  requireCondition(template && typeof template === "object", "Invalid clearance template.");
  label(template.id, "template ID");
  label(template.termId, "term ID");
  integer(template.revision, "template revision", 1);
  requireCondition(
    Array.isArray(template.requirements) &&
      template.requirements.length > 0 &&
      template.requirements.length <= 100,
    "Configure between 1 and 100 requirements.",
  );
  for (const item of template.requirements) {
    requireCondition(item && typeof item === "object", "Invalid requirement.");
    label(item.id, "requirement ID");
    label(item.label, "requirement label");
    label(item.sourceId, "source ID");
    requireCondition(
      ["payment", "attendance", "manual"].includes(item.kind),
      "Invalid requirement kind.",
    );
  }
  unique(
    template.requirements.map((item) => item.id),
    "requirement ID",
  );
  requireCondition(
    Array.isArray(template.signoffRoles) &&
      template.signoffRoles.length > 0 &&
      template.signoffRoles.length <= 20,
    "Configure between 1 and 20 signoff roles.",
  );
  template.signoffRoles.forEach((role) => label(role, "signoff role"));
  unique(template.signoffRoles, "signoff role");
}
function validateScope(value: ClearanceScope, scope: ClearanceScope) {
  requireCondition(value && typeof value === "object", "Invalid clearance record.");
  requireCondition(
    value.templateId === scope.templateId &&
      value.templateRevision === scope.templateRevision &&
      value.termId === scope.termId &&
      clearanceStudentId(value.studentId) === scope.studentId,
    "Clearance record belongs to another student, term or template version.",
  );
}
function scopeParts(scope: ClearanceScope) {
  return [scope.templateId, scope.templateRevision, scope.termId, scope.studentId];
}

/**
 * Tokens are deterministic stale-record guards, NOT signatures or authorization.
 * A trusted server must recompute from current source revisions before signing.
 * No requirements or amounts are inferred from names or absent attendance cells.
 */
export function evaluateClearance(
  template: ClearanceTemplate,
  studentId: string,
  evidence: ClearanceEvidence[],
  overrides: ClearanceOverride[] = [],
  signoffs: ClearanceSignoff[] = [],
): ClearanceEvaluation {
  validateTemplate(template);
  const scope: ClearanceScope = {
    templateId: template.id,
    templateRevision: template.revision,
    termId: template.termId,
    studentId: clearanceStudentId(studentId),
  };
  requireCondition(
    Array.isArray(evidence) && Array.isArray(overrides) && Array.isArray(signoffs),
    "Invalid clearance record lists.",
  );
  requireCondition(
    evidence.length <= template.requirements.length &&
      overrides.length <= template.requirements.length &&
      signoffs.length <= template.signoffRoles.length,
    "Too many clearance records.",
  );
  const requirementsById = new Map(template.requirements.map((item) => [item.id, item]));
  for (const item of evidence) {
    validateScope(item, scope);
    const requirement = requirementsById.get(item.requirementId);
    requireCondition(
      requirement && item.sourceId === requirement.sourceId && item.kind === requirement.kind,
      "Evidence does not match a configured requirement.",
    );
    integer(item.revision, "evidence revision", 1);
    if (item.sourceToken !== undefined) label(item.sourceToken, "source snapshot token");
    requireCondition(typeof item.final === "boolean", "Invalid evidence finality.");
    if (item.kind === "payment") {
      integer(item.chargeCents, "charge cents");
      integer(item.paidCents, "paid cents");
    } else if (item.kind === "attendance") integer(item.missingCount, "missing attendance count");
    else requireCondition(typeof item.satisfied === "boolean", "Invalid manual evidence.");
  }
  unique(
    evidence.map((item) => item.requirementId),
    "evidence requirement",
  );
  for (const item of overrides) {
    validateScope(item, scope);
    requireCondition(requirementsById.has(item.requirementId), "Unknown overridden requirement.");
    integer(item.revision, "override revision", 1);
    label(item.actor, "override actor");
    label(item.reason, "override reason");
    requireCondition(
      item.decision === "waive" || item.decision === "hold" || item.decision === "verify_manual",
      "Invalid override decision.",
    );
    if (item.decision === "verify_manual")
      label(item.evidenceDescription, "manual verification evidence");
    requireCondition(typeof item.evidenceToken === "string", "Invalid override evidence token.");
  }
  unique(
    overrides.map((item) => item.requirementId),
    "override requirement",
  );
  for (const item of signoffs) {
    validateScope(item, scope);
    requireCondition(template.signoffRoles.includes(item.role), "Unknown signoff role.");
    label(item.actor, "signoff actor");
    requireCondition(typeof item.evaluationToken === "string", "Invalid signoff evaluation token.");
  }
  unique(
    signoffs.map((item) => item.role),
    "signed role",
  );
  const evidenceById = new Map(evidence.map((item) => [item.requirementId, item]));
  const overridesById = new Map(overrides.map((item) => [item.requirementId, item]));
  const requirements: ClearanceRequirementResult[] = template.requirements.map((requirement) => {
    const item = evidenceById.get(requirement.id);
    const payload = !item
      ? null
      : item.kind === "payment"
        ? [item.revision, item.final, item.chargeCents, item.paidCents]
        : item.kind === "attendance"
          ? [item.revision, item.final, item.missingCount]
          : [item.revision, item.final, item.satisfied];
    const evidenceToken = JSON.stringify([
      "clearance-evidence-v1",
      ...scopeParts(scope),
      requirement.id,
      requirement.label,
      requirement.kind,
      requirement.sourceId,
      payload,
      ...(item?.sourceToken === undefined ? [] : [item.sourceToken]),
    ]);
    const balanceCents =
      item?.kind === "payment" && item.final
        ? Math.max(0, item.chargeCents - item.paidCents)
        : null;
    const evidenceStatus = !item?.final
      ? "unknown"
      : (
            item.kind === "payment"
              ? balanceCents === 0
              : item.kind === "attendance"
                ? item.missingCount === 0
                : item.satisfied
          )
        ? "satisfied"
        : "outstanding";
    const override = overridesById.get(requirement.id);
    const active = override?.evidenceToken === evidenceToken ? override : null;
    return {
      id: requirement.id,
      label: requirement.label,
      evidenceStatus,
      status: active
        ? active.decision === "verify_manual"
          ? "manually_verified"
          : active.decision === "waive"
            ? "waived"
            : "outstanding"
        : evidenceStatus,
      balanceCents,
      evidenceToken,
      override: active
        ? {
            actor: active.actor,
            reason: active.reason,
            decision: active.decision,
            ...(active.decision === "verify_manual"
              ? { evidenceDescription: active.evidenceDescription }
              : {}),
          }
        : null,
      staleOverride: !!override && !active,
    };
  });
  const eligibleForSignoff = requirements.every(
    (item) =>
      !item.staleOverride &&
      (item.status === "satisfied" ||
        item.status === "waived" ||
        item.status === "manually_verified"),
  );
  const evaluationToken = JSON.stringify([
    "clearance-evaluation-v1",
    ...scopeParts(scope),
    [...template.signoffRoles].sort(),
    [...requirements]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((item) => {
        const override = overridesById.get(item.id);
        return [
          item.evidenceToken,
          item.status,
          item.staleOverride,
          override
            ? [
                override.revision,
                override.actor,
                override.reason,
                override.decision,
                override.evidenceToken,
                ...(override.decision === "verify_manual" ? [override.evidenceDescription] : []),
              ]
            : null,
        ];
      }),
  ]);
  const signoffsByRole = new Map(signoffs.map((item) => [item.role, item]));
  const missingSignoffRoles = template.signoffRoles.filter(
    (role) => signoffsByRole.get(role)?.evaluationToken !== evaluationToken,
  );
  const staleSignoffRoles = template.signoffRoles.filter(
    (role) =>
      signoffsByRole.has(role) && signoffsByRole.get(role)?.evaluationToken !== evaluationToken,
  );
  return {
    scope,
    requirements,
    eligibleForSignoff,
    evaluationToken,
    cleared: eligibleForSignoff && missingSignoffRoles.length === 0,
    missingSignoffRoles,
    staleSignoffRoles,
  };
}
