"use server";

import "server-only";

import { revalidateAfterAdminChange } from "@/server/admin/revalidate";
import type { AdminRecord } from "@/domain/admin-data";
import { getAdminStore } from "@/server/admin/get-store";
import { guardMutation } from "@/server/admin/guard";
import { fail, type AdminResult } from "@/server/admin/result";
import {
  parseCreateRecord,
  parseFormData,
  parseId,
  parseRecordPatch,
  parseRecordStatus,
  normalizeExpectedUpdatedAt,
} from "@/server/admin/validation";

function revalidateRecords(): void {
  revalidateAfterAdminChange("records");
}

export async function createRecordAction(
  _previous: AdminResult<AdminRecord> | null,
  formData: FormData,
): Promise<AdminResult<AdminRecord>> {
  const fields = parseFormData(formData, [
    "title",
    "type",
    "docDate",
    "filePath",
    "expectedTermId",
  ]);
  if (!fields.ok) return fail("invalid_input", "Record input is invalid.", fields.fieldErrors);
  const { expectedTermId, ...input } = fields.value;
  const term = parseId(expectedTermId, 128);
  if (!term.ok) return fail("invalid_input", "Reload Records and review the academic term.");
  const checked = parseCreateRecord(input, typeof input.type === "string" ? [input.type] : []);
  if (!checked.ok) return fail("invalid_input", "Record input is invalid.", checked.fieldErrors);
  const guarded = await guardMutation("admin-records");
  if (!guarded.ok) return guarded;
  const result = await getAdminStore().createRecord(checked.value, {
    ...guarded.data,
    expectedTermId: term.value,
  });
  if (result.ok) revalidateRecords();
  return result;
}

export async function updateRecordAction(
  _previous: AdminResult<AdminRecord> | null,
  formData: FormData,
): Promise<AdminResult<AdminRecord>> {
  const fields = parseFormData(formData, ["id", "title", "type", "docDate", "expectedUpdatedAt"]);
  if (!fields.ok) return fail("invalid_input", "Record input is invalid.", fields.fieldErrors);
  const id = parseId(fields.value.id);
  if (!id.ok) return fail("invalid_input", "Record ID is invalid.", id.fieldErrors);
  const patch = Object.create(null) as Record<string, unknown>;
  for (const field of ["title", "type", "docDate"] as const) {
    if (Object.hasOwn(fields.value, field)) patch[field] = fields.value[field];
  }
  const checked = parseRecordPatch(patch, typeof patch.type === "string" ? [patch.type] : []);
  if (!checked.ok) return fail("invalid_input", "Record input is invalid.", checked.fieldErrors);
  const guarded = await guardMutation("admin-records");
  if (!guarded.ok) return guarded;
  // Lane DAL2 items R1/R3: forward the rendered version ("" counts as
  // missing); the store rejects locked edits and stale stamps.
  const version = normalizeExpectedUpdatedAt(fields.value.expectedUpdatedAt);
  const result = await getAdminStore().updateRecord(id.value, checked.value, {
    ...guarded.data,
    ...(version !== undefined ? { expectedUpdatedAt: version } : {}),
  });
  if (result.ok) revalidateRecords();
  return result;
}

export async function setRecordStatusAction(
  _previous: AdminResult<AdminRecord> | null,
  formData: FormData,
): Promise<AdminResult<AdminRecord>> {
  const fields = parseFormData(formData, ["id", "status", "reason", "expectedUpdatedAt"]);
  if (!fields.ok)
    return fail("invalid_input", "Record status input is invalid.", fields.fieldErrors);
  const id = parseId(fields.value.id);
  if (!id.ok) return fail("invalid_input", "Record ID is invalid.", id.fieldErrors);
  const status = parseRecordStatus(fields.value.status);
  if (!status.ok) return fail("invalid_input", "Record status is invalid.", status.fieldErrors);
  const guarded = await guardMutation("admin-records");
  if (!guarded.ok) return guarded;
  // Lane DAL2 items R2/R3: unpublish/publish carry the rendered version
  // ("" counts as missing); the store enforces reason and staleness.
  const version = normalizeExpectedUpdatedAt(fields.value.expectedUpdatedAt);
  const result = await getAdminStore().setRecordStatus(id.value, status.value, {
    ...guarded.data,
    ...(typeof fields.value.reason === "string" && fields.value.reason
      ? { reason: fields.value.reason }
      : {}),
    ...(version !== undefined ? { expectedUpdatedAt: version } : {}),
  });
  if (result.ok) revalidateRecords();
  return result;
}
