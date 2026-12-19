import { evaluateClearance } from "./clearance";
import type {
  ConfiguredClearanceTemplate,
  ClearanceSourceBinding,
} from "../server/clearance/source-plan";
export const CLEARANCE_SIGNOFF = "FTE SSC";
/** Planning only: never an authorization grant or a publishable server template. */
export type ClearanceConfigurationDraft = {
  templateId?: string;
  revision?: number;
  termId?: string;
  term: string;
  applicableGroups: string[];
  requirements: {
    id?: string;
    sourceId?: string;
    chargeCents?: string;
    label: string;
    kind: "payment" | "attendance" | "manual";
    manualVerification: boolean;
    verificationGuidance: string;
  }[];
  signoffRoles: string[];
};
export function newClearanceConfiguration(): ClearanceConfigurationDraft {
  return {
    term: "",
    applicableGroups: [],
    requirements: [],
    signoffRoles: [CLEARANCE_SIGNOFF],
  };
}
const validText = (value: string) =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.length <= 200 &&
  !/[\p{Cc}\p{Cf}]/u.test(value);
export function configurationErrors(draft: ClearanceConfigurationDraft): string[] {
  const errors: string[] = [];
  if (!validText(draft.term)) errors.push("Enter the approved term (maximum 200 characters).");
  for (const [label, values] of [
    ["Applicable groups", draft.applicableGroups],
    ["Signoff roles", draft.signoffRoles],
  ] as const) {
    if (
      !values.length ||
      values.length > (label === "Signoff roles" ? 20 : 30) ||
      values.some((v) => !validText(v))
    )
      errors.push(
        `${label} must contain 1–${label === "Signoff roles" ? 20 : 30} nonempty entries, each at most 200 characters.`,
      );
    if (new Set(values.map((v) => v.trim().toLowerCase())).size !== values.length)
      errors.push(`${label} must not contain duplicates.`);
  }
  if (!draft.requirements.length || draft.requirements.length > 50)
    errors.push(
      "Add 1–50 approved requirements; no requirements are inferred from the paper form.",
    );
  const labels = draft.requirements.map((r) => r.label.trim().toLowerCase());
  if (new Set(labels).size !== labels.length) errors.push("Requirement names must be unique.");
  draft.requirements.forEach((r, i) => {
    if (!validText(r.label))
      errors.push(`Requirement ${i + 1}: enter a name of at most 200 characters.`);
    if (!["payment", "attendance", "manual"].includes(r.kind))
      errors.push(`Requirement ${i + 1}: invalid type.`);
    if (typeof r.manualVerification !== "boolean")
      errors.push(`Requirement ${i + 1}: choose a manual verification policy.`);
    if (
      (r.kind === "manual" || r.manualVerification || r.verificationGuidance !== "") &&
      !validText(r.verificationGuidance)
    )
      errors.push(
        `Requirement ${i + 1}: describe the approved evidence officers should verify (maximum 200 characters).`,
      );
  });
  return errors;
}
export function reviewConfiguration(draft: ClearanceConfigurationDraft) {
  const errors = configurationErrors(draft);
  if (errors.length) throw new Error(errors.join("\n"));
  return { status: "draft-only" as const, configuration: structuredClone(draft) };
}

/** Explicit local projection, never approved and never accepted as a trusted server record. */
export function projectConfigurationDraft(
  draft: ClearanceConfigurationDraft,
): ConfiguredClearanceTemplate {
  reviewConfiguration(draft);
  const identifier = (value: string | undefined, name: string) => {
    if (!value || !validText(value) || value !== value.trim())
      throw new Error(`Enter an exact ${name}.`);
    return value;
  };
  const id = identifier(draft.templateId, "template ID");
  const termId = identifier(draft.termId, "term ID");
  if (!Number.isSafeInteger(draft.revision) || draft.revision! < 1)
    throw new Error("Enter a positive template revision.");
  const requirements = draft.requirements.map((r) => ({
    id: identifier(r.id, "requirement ID"),
    label: r.label.trim(),
    kind: r.kind,
    sourceId: identifier(r.sourceId, "source ID"),
  }));
  const bindings = requirements.flatMap<ClearanceSourceBinding>((r, i) => {
    if (r.kind === "manual") return [];
    if (r.kind === "attendance")
      return [{ requirementId: r.id, sourceId: r.sourceId, kind: r.kind }];
    const amount = draft.requirements[i].chargeCents;
    if (
      amount === undefined ||
      !/^(0|[1-9]\d*)$/.test(amount) ||
      !Number.isSafeInteger(Number(amount))
    )
      throw new Error(
        "Enter an explicit approved charge in integer cents; blank is unknown, not zero.",
      );
    return [
      { requirementId: r.id, sourceId: r.sourceId, kind: r.kind, chargeCents: Number(amount) },
    ];
  });
  if (new Set(bindings.map((b) => `${b.kind}:${b.sourceId}`)).size !== bindings.length)
    throw new Error("A source cannot be mapped to multiple requirements.");
  const template: ConfiguredClearanceTemplate = {
    id,
    revision: draft.revision!,
    termId,
    requirements,
    signoffRoles: draft.signoffRoles.map((r) => r.trim()),
    sourcePlan: {
      templateId: id,
      templateRevision: draft.revision!,
      termId,
      status: "draft",
      authorityReference: "",
      approvedBy: "",
      reviewedStudentIds: [],
      bindings,
    },
  };
  evaluateClearance(template, "SYNTHETIC-CONFIGURATION-VALIDATION", []);
  return template;
}

/** Complete transferable planning envelope; labels/proposals remain non-authoritative. */
export function projectConfigurationEnvelope(draft: ClearanceConfigurationDraft) {
  return {
    template: projectConfigurationDraft(draft),
    planning: {
      termLabel: draft.term,
      applicableGroupLabels: [...draft.applicableGroups],
      manualVerificationProposals: draft.requirements.map((r) => ({
        requirementId: r.id!,
        enabled: r.manualVerification,
        guidance: r.verificationGuidance,
      })),
    },
    publishable: false as const,
  };
}
/** Restore the saved draft for deliberate editing; unavailable source IDs and
 * saved charges remain intact so the editor can show what needs review. */
export function editableConfigurationDraft(
  envelope: ReturnType<typeof projectConfigurationEnvelope>,
  revision: number,
): ClearanceConfigurationDraft {
  return {
    templateId: envelope.template.id,
    termId: envelope.template.termId,
    revision,
    term: envelope.planning.termLabel,
    applicableGroups: [...envelope.planning.applicableGroupLabels],
    signoffRoles: [CLEARANCE_SIGNOFF],
    requirements: envelope.template.requirements.map((requirement) => {
      const proposal = envelope.planning.manualVerificationProposals.find(
        (p) => p.requirementId === requirement.id,
      );
      const binding = envelope.template.sourcePlan?.bindings.find(
        (b) => b.requirementId === requirement.id,
      );
      return {
        ...requirement,
        chargeCents: binding?.kind === "payment" ? String(binding.chargeCents) : undefined,
        manualVerification: proposal?.enabled ?? false,
        verificationGuidance: proposal?.guidance ?? "",
      };
    }),
  };
}
