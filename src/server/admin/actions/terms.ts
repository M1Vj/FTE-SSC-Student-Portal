"use server";
import "server-only";
import { revalidateAfterAdminChange } from "@/server/admin/revalidate";
import type { AdminTerm } from "@/domain/terms";
import { getAdminStore } from "@/server/admin/get-store";
import { guardMutation } from "@/server/admin/guard";
import { fail, type AdminResult } from "@/server/admin/result";
import {
  parseFormData,
  parseId,
  parseTermSemester,
  parseMoneyText,
} from "@/server/admin/validation";

type Operation = "create" | "update" | "publish" | "current" | "archive" | "restore";
export async function manageTermAction(
  operation: Operation,
  form: FormData,
): Promise<AdminResult<AdminTerm>> {
  if (!["create", "update", "publish", "current", "archive", "restore"].includes(operation))
    return fail("invalid_input", "Unknown term action.");
  const fields = parseFormData(
    form,
    operation === "create"
      ? ["label", "semester", "academicYear", "startsOn", "endsOn", "opening"]
      : operation === "update"
        ? [
            "id",
            "expectedUpdatedAt",
            "label",
            "semester",
            "academicYear",
            "startsOn",
            "endsOn",
            "opening",
            "reason",
          ]
        : ["id", "expectedUpdatedAt", "reason"],
  );
  if (!fields.ok) return fail("invalid_input", "Term input is invalid.", fields.fieldErrors);
  const guarded = await guardMutation("admin-terms");
  if (!guarded.ok) return guarded;
  const ctx = {
    ...guarded.data,
    expectedUpdatedAt: fields.value.expectedUpdatedAt,
    reason: fields.value.reason,
  };
  const store = getAdminStore();
  let result: AdminResult<AdminTerm>;
  if (operation === "create" || operation === "update") {
    const semester = parseTermSemester(fields.value.semester);
    if (!semester.ok) return fail("invalid_input", "Term input is invalid.", semester.fieldErrors);
    const opening =
      fields.value.opening === undefined
        ? { ok: true as const, value: 0 }
        : parseMoneyText(fields.value.opening, "openingCents");
    if (!opening.ok) return fail("invalid_input", "Term input is invalid.", opening.fieldErrors);
    const input = {
      label: fields.value.label,
      academicYear: fields.value.academicYear,
      semester: semester.value,
      startsOn: fields.value.startsOn,
      endsOn: fields.value.endsOn,
      ...(operation === "create" || fields.value.opening !== undefined
        ? { openingCents: opening.value }
        : {}),
    };
    if (operation === "create")
      result = await store.createTerm({ ...input, openingCents: opening.value }, ctx);
    else {
      const id = parseId(fields.value.id, 128);
      if (!id.ok) return fail("invalid_input", "Term ID is invalid.", id.fieldErrors);
      result = await store.updateTerm(id.value, input, ctx);
    }
  } else {
    const id = parseId(fields.value.id, 128);
    if (!id.ok) return fail("invalid_input", "Term ID is invalid.", id.fieldErrors);
    result =
      operation === "publish"
        ? await store.publishTerm(id.value, ctx)
        : operation === "current"
          ? await store.setCurrentTerm(id.value, ctx)
          : operation === "archive"
            ? await store.archiveTerm(id.value, fields.value.reason ?? "", ctx)
            : await store.restoreTerm(id.value, ctx);
  }
  if (result.ok) revalidateAfterAdminChange("settings");
  return result;
}
export async function createTermAction(_previous: AdminResult<AdminTerm> | null, form: FormData) {
  return manageTermAction("create", form);
}
export async function updateTermAction(_previous: AdminResult<AdminTerm> | null, form: FormData) {
  return manageTermAction("update", form);
}
export async function setCurrentTermAction(
  _previous: AdminResult<AdminTerm> | null,
  form: FormData,
) {
  return manageTermAction("current", form);
}
export async function publishTermAction(_previous: AdminResult<AdminTerm> | null, form: FormData) {
  return manageTermAction("publish", form);
}
export async function archiveTermAction(_previous: AdminResult<AdminTerm> | null, form: FormData) {
  return manageTermAction("archive", form);
}
export async function restoreTermAction(_previous: AdminResult<AdminTerm> | null, form: FormData) {
  return manageTermAction("restore", form);
}
