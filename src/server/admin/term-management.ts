import type { AdminTerm, CreateTermInput, TermPatch } from "@/domain/terms";
import { termLabel } from "@/domain/terms";
import {
  parseCreateTerm,
  parseTermPatch,
  parseReasonText,
  isEntityVersionStamp,
} from "./validation";
import { fail } from "./result";
import type { MutationCtx } from "./store";

export function parseTermCreation(input: CreateTermInput, existing: readonly AdminTerm[]) {
  const { label, ...base } = input;
  const checked = parseCreateTerm(base, existing);
  if (!checked.ok) return checked;
  const name =
    label === undefined ? termLabel(checked.value) : typeof label === "string" ? label.trim() : "";
  if (!name || [...name].length > 120)
    return { ok: false as const, fieldErrors: { label: "Use a term label of 1–120 characters." } };
  return { ok: true as const, value: { ...checked.value, label: name } };
}
export function parseTermEdit(
  patch: TermPatch,
  current: AdminTerm,
  existing: readonly AdminTerm[],
) {
  if (
    Object.keys(patch).some(
      (key) =>
        ![
          "label",
          "academicYear",
          "semester",
          "startsOn",
          "endsOn",
          "openingCents",
          "isPublished",
          "published",
        ].includes(key),
    )
  )
    return { ok: false as const, fieldErrors: { input: "Unknown term field." } };
  const { label, academicYear, semester, ...base } = patch;
  // Publication changes have dedicated lifecycle commands, never metadata edits.
  if (base.isPublished !== undefined || Object.hasOwn(base, "published"))
    return {
      ok: false as const,
      fieldErrors: { input: "Use Publish, Archive or Restore to change visibility." },
    };
  const merged = {
    academicYear: academicYear ?? current.academicYear,
    semester: semester ?? current.semester,
    startsOn: base.startsOn ?? current.startsOn,
    endsOn: base.endsOn ?? current.endsOn,
    openingCents: base.openingCents ?? current.openingCents,
    label: label ?? current.label ?? termLabel(current),
  };
  const checked = parseTermCreation(
    merged,
    existing.filter((t) => t.id !== current.id),
  );
  if (!checked.ok) return checked;
  // Also enforce the existing field whitelist.
  const dates = parseTermPatch(
    { startsOn: merged.startsOn, endsOn: merged.endsOn, openingCents: merged.openingCents },
    current,
    [],
  );
  if (!dates.ok) return dates;
  return { ok: true as const, value: checked.value };
}
export function termVersionFailure(term: AdminTerm, ctx: MutationCtx) {
  const version = ctx.expectedUpdatedAt;
  if (!isEntityVersionStamp(version))
    return fail("invalid_input", "This term changed. Reload and review before saving.");
  if (!term.updatedAt || term.updatedAt !== version)
    return fail("conflict", "This term changed. Reload and review before saving.");
  return null;
}
export function termReasonFailure(reason: string | undefined) {
  const checked = parseReasonText(reason);
  return checked.ok
    ? null
    : fail("invalid_input", "Give a reason of 10–500 characters.", checked.fieldErrors);
}
