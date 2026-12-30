"use server";

import "server-only";
import { createHash } from "node:crypto";

import { revalidateAfterAdminChange } from "@/server/admin/revalidate";
import type { AdminRecord } from "@/domain/admin-data";
import { getAdminStore } from "@/server/admin/get-store";
import { guardMutation } from "@/server/admin/guard";
import type { RecordCreationCtx } from "@/server/admin/store";
import { fail, ok, type AdminResult } from "@/server/admin/result";
import {
  type CreateRecordInput,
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

async function reviewedCreation(
  formData: FormData,
): Promise<AdminResult<{ input: CreateRecordInput; ctx: RecordCreationCtx }>> {
  const fields = parseFormData(formData, [
    "title",
    "type",
    "docDate",
    "filePath",
    "expectedTermId",
    "creationKey",
  ]);
  if (!fields.ok) return fail("invalid_input", "Record input is invalid.", fields.fieldErrors);
  const { expectedTermId, creationKey, ...input } = fields.value;
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(creationKey ?? "")
  )
    return fail("invalid_input", "Reload Records and start a new draft.");
  const term = parseId(expectedTermId, 128);
  if (!term.ok) return fail("invalid_input", "Reload Records and review the academic term.");
  const checked = parseCreateRecord(input, typeof input.type === "string" ? [input.type] : []);
  if (!checked.ok) return fail("invalid_input", "Record input is invalid.", checked.fieldErrors);
  const guarded = await guardMutation("admin-records");
  if (!guarded.ok) return guarded;
  // Keep the private key out of public IDs and history. The primary key fences
  // concurrent inserts even if their payloads differ or the year has changed.
  const id = createHash("sha256").update(creationKey).digest("hex").slice(0, 32);
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([creationKey, guarded.data.actor, term.value, checked.value]))
    .digest("hex");
  return ok(guarded.mode, {
    input: checked.value,
    ctx: {
      actor: guarded.data.actor,
      expectedTermId: term.value,
      creationId: `REC-${id}`,
      requestId: `record:${fingerprint}`,
    },
  });
}

export async function checkRecordCreationAction(
  formData: FormData,
): Promise<AdminResult<AdminRecord | null>> {
  const reviewed = await reviewedCreation(formData);
  if (!reviewed.ok) return reviewed;
  return getAdminStore().checkRecordCreation(reviewed.data.input, reviewed.data.ctx);
}

export async function createRecordAction(
  _previous: AdminResult<AdminRecord> | null,
  formData: FormData,
): Promise<AdminResult<AdminRecord>> {
  const reviewed = await reviewedCreation(formData);
  if (!reviewed.ok) return reviewed;
  const result = await getAdminStore().createRecord(reviewed.data.input, reviewed.data.ctx);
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
  const fields = parseFormData(formData, [
    "id",
    "status",
    "reason",
    "expectedUpdatedAt",
    "expectedTermId",
  ]);
  if (!fields.ok)
    return fail("invalid_input", "Record status input is invalid.", fields.fieldErrors);
  const id = parseId(fields.value.id);
  if (!id.ok) return fail("invalid_input", "Record ID is invalid.", id.fieldErrors);
  const status = parseRecordStatus(fields.value.status);
  if (!status.ok) return fail("invalid_input", "Record status is invalid.", status.fieldErrors);
  const term = fields.value.expectedTermId ? parseId(fields.value.expectedTermId, 128) : null;
  if (fields.value.expectedTermId && (!term?.ok || term.value !== fields.value.expectedTermId))
    return fail("invalid_input", "Reload Records and review the academic term.");
  if (status.value === "Published" && !term?.ok)
    return fail("invalid_input", "Reload Records and review the academic term.");
  const guarded = await guardMutation("admin-records");
  if (!guarded.ok) return guarded;
  if (term?.ok) {
    const current = await getAdminStore()
      .getCurrentTerm()
      .catch(() => null);
    if (!current) return fail("upstream_error", "The current academic term could not be read.");
    if (current.id !== term.value)
      return fail("conflict", "The academic term changed. Reload and review before publishing.");
  }
  // Lane DAL2 items R2/R3: unpublish/publish carry the rendered version
  // ("" counts as missing); the store enforces reason and staleness.
  const version = normalizeExpectedUpdatedAt(fields.value.expectedUpdatedAt);
  const result = await getAdminStore().setRecordStatus(id.value, status.value, {
    ...guarded.data,
    ...(typeof fields.value.reason === "string" && fields.value.reason
      ? { reason: fields.value.reason }
      : {}),
    ...(version !== undefined ? { expectedUpdatedAt: version } : {}),
    ...(term?.ok ? { expectedTermId: term.value } : {}),
  });
  if (result.ok) revalidateRecords();
  return result;
}
