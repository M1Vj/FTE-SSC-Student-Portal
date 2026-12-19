import "server-only";
import { clearanceStudentId, type ClearanceTemplate } from "../../domain/clearance";

export type ClearanceSourceBinding = {
  requirementId: string;
  sourceId: string;
  kind: "payment" | "attendance";
  /** A deliberate policy amount, never inferred from orders or receipts. */
  chargeCents?: number;
};
export type ClearanceSourcePlan = {
  templateId: string;
  templateRevision: number;
  termId: string;
  status: "draft" | "approved";
  authorityReference: string;
  approvedBy: string;
  /** Verified institutional IDs, never matched automatically from names. */
  reviewedStudentIds: string[];
  bindings: ClearanceSourceBinding[];
};
export type ConfiguredClearanceTemplate = ClearanceTemplate & { sourcePlan?: ClearanceSourcePlan };
function text(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 500 &&
    value === value.trim() &&
    !/[\p{Cc}\p{Cf}]/u.test(value)
  );
}
/** Server-owned template definition only. Publishing/approving plans requires configure permission.
 * Store it inside the immutable template JSON so existing SQL fingerprints cover every change. */
export function validateClearanceSourcePlan(
  template: ConfiguredClearanceTemplate,
): ClearanceSourcePlan | null {
  const p = template.sourcePlan;
  if (p === undefined) return null;
  if (
    !p ||
    p.templateId !== template.id ||
    p.templateRevision !== template.revision ||
    p.termId !== template.termId ||
    !["draft", "approved"].includes(p.status) ||
    !Array.isArray(p.bindings) ||
    p.bindings.length > 100 ||
    !Array.isArray(p.reviewedStudentIds) ||
    p.reviewedStudentIds.length > 10_000
  )
    throw new Error("Clearance source configuration needs review.");
  if (p.status === "approved" && (!text(p.approvedBy) || !text(p.authorityReference)))
    throw new Error("Clearance policy approval is missing.");
  const ids = p.reviewedStudentIds.map((id) => clearanceStudentId(id));
  if (
    ids.some((id, index) => id !== p.reviewedStudentIds[index]) ||
    new Set(ids).size !== ids.length
  )
    throw new Error("Review duplicate or noncanonical student IDs before linking records.");
  const seen = new Set<string>();
  const sourceIds = new Set<string>();
  for (const b of p.bindings) {
    const requirement = template.requirements.find((r) => r.id === b?.requirementId);
    if (
      !b ||
      !text(b.requirementId) ||
      !text(b.sourceId) ||
      seen.has(b.requirementId) ||
      sourceIds.has(`${b.kind}:${b.sourceId}`) ||
      !requirement ||
      !["payment", "attendance"].includes(b.kind) ||
      requirement.kind !== b.kind ||
      requirement.sourceId !== b.sourceId ||
      (b.kind === "payment"
        ? !Number.isSafeInteger(b.chargeCents) || b.chargeCents! < 0
        : b.chargeCents !== undefined)
    )
      throw new Error("Review the requirement's event or payable mapping.");
    seen.add(b.requirementId);
    sourceIds.add(`${b.kind}:${b.sourceId}`);
  }
  return p;
}
