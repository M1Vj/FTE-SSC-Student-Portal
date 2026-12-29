"use server";

import "server-only";
import { createHash } from "node:crypto";
import { MAX_OFFICER_PHOTO_BYTES, photoType } from "@/domain/officer-portrait";
import { officerWithPortrait, saveOfficerPhoto } from "@/server/admin/officer-portraits";

import { revalidateAfterAdminChange } from "@/server/admin/revalidate";
import type { AdminOfficer } from "@/domain/admin-data";
import { getAdminStore } from "@/server/admin/get-store";
import { guardMutation } from "@/server/admin/guard";
import { readEntityVersion } from "@/server/admin/sandbox-store";
import { fail, type AdminResult } from "@/server/admin/result";
import {
  isProjectVisibilityVersion as isValidTimestamp,
  parseActive,
  parseCreateOfficer,
  parseFormBoolean,
  parseFormData,
  parseId,
  parseOfficerOrder,
  parseOfficerPatch,
} from "@/server/admin/validation";

function revalidateOfficers(): void {
  revalidateAfterAdminChange("officers");
}

function portraitResult(result: AdminResult<AdminOfficer>): AdminResult<AdminOfficer> {
  return result.ok
    ? { ...result, data: officerWithPortrait(result.data, result.mode === "sandbox") }
    : result;
}

export async function reorderOfficersAction(
  expectedIds: unknown,
  orderedIds: unknown,
): Promise<AdminResult<readonly AdminOfficer[]>> {
  const expected = parseOfficerOrder(expectedIds);
  if (!expected.ok) return fail("invalid_input", "Officer order is invalid.", expected.fieldErrors);
  const ordered = parseOfficerOrder(orderedIds);
  if (!ordered.ok) return fail("invalid_input", "Officer order is invalid.", ordered.fieldErrors);
  const expectedSet = new Set(expected.value);
  if (
    ordered.value.length !== expectedSet.size ||
    ordered.value.some((id) => !expectedSet.has(id))
  ) {
    return fail("invalid_input", "The order must include each officer exactly once.");
  }
  const guarded = await guardMutation("admin-officers");
  if (!guarded.ok) return guarded;
  const result = await getAdminStore().reorderOfficers(expected.value, ordered.value, guarded.data);
  if (result.ok || result.error.mutationApplied) revalidateOfficers();
  return result.ok
    ? {
        ...result,
        data: result.data.map((officer) => officerWithPortrait(officer, result.mode === "sandbox")),
      }
    : result;
}

export async function uploadOfficerPhotoAction(
  formData: FormData,
): Promise<AdminResult<AdminOfficer>> {
  const guarded = await guardMutation("admin-officers");
  if (!guarded.ok) return guarded;
  const id = parseId(formData.get("id"));
  if (!id.ok) return fail("invalid_input", "Officer ID is invalid.");
  const expectedUpdatedAt = formData.get("expectedUpdatedAt");
  if (!isValidTimestamp(expectedUpdatedAt))
    return fail("invalid_input", "Copy your draft, then reload the officer before saving.");
  const file = formData.get("photo");
  if (!(file instanceof File) || file.size === 0)
    return fail("invalid_input", "Choose a photo.", { photo: "Choose a photo." });
  if (file.size > MAX_OFFICER_PHOTO_BYTES)
    return fail("invalid_input", "Photo must be 2 MB or smaller.", {
      photo: "Photo must be 2 MB or smaller.",
    });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!photoType(bytes))
    return fail("invalid_input", "Choose a JPG, PNG or WebP photo.", {
      photo: "Choose a JPG, PNG or WebP photo.",
    });
  const result = await saveOfficerPhoto(getAdminStore(), id.value, bytes, {
    ...guarded.data,
    expectedUpdatedAt,
  });
  if (result.ok || result.error.mutationApplied) revalidateOfficers();
  return result;
}

export async function removeOfficerPhotoAction(
  formData: FormData,
): Promise<AdminResult<AdminOfficer>> {
  const guarded = await guardMutation("admin-officers");
  if (!guarded.ok) return guarded;
  const id = parseId(formData.get("id"));
  if (!id.ok) return fail("invalid_input", "Officer ID is invalid.");
  const expectedUpdatedAt = formData.get("expectedUpdatedAt");
  if (!isValidTimestamp(expectedUpdatedAt))
    return fail("invalid_input", "Copy your draft, then reload the officer before saving.");
  const result = await saveOfficerPhoto(getAdminStore(), id.value, null, {
    ...guarded.data,
    expectedUpdatedAt,
  });
  if (result.ok || result.error.mutationApplied) revalidateOfficers();
  return result;
}

export async function createOfficerAction(
  _previous: AdminResult<AdminOfficer> | null,
  formData: FormData,
): Promise<AdminResult<AdminOfficer>> {
  const fields = parseFormData(formData, [
    "createKey",
    "expectedTermId",
    "name",
    "position",
    "committee",
    "email",
    "officeHours",
  ]);
  if (!fields.ok) return fail("invalid_input", "Officer input is invalid.", fields.fieldErrors);
  const { createKey, expectedTermId, ...input } = fields.value;
  const checked = parseCreateOfficer(input);
  if (!checked.ok) return fail("invalid_input", "Officer input is invalid.", checked.fieldErrors);
  if (
    !createKey ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(createKey)
  )
    return fail("invalid_input", "Copy your draft and reopen the officer form before saving.");
  const guarded = await guardMutation("admin-officers");
  if (!guarded.ok) return guarded;
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([guarded.data.actor, expectedTermId ?? "", checked.value]))
    .digest("hex");
  const ctx = {
    ...guarded.data,
    ...(expectedTermId ? { expectedTermId } : {}),
    creationKey: createKey,
    requestId: `officer:${createKey}:${fingerprint}`,
    officerCreateKey: createKey,
  };
  const result = await getAdminStore().createOfficer(checked.value, ctx);
  if (result.ok || result.error.mutationApplied || result.error.code === "upstream_error")
    revalidateOfficers();
  return portraitResult(result);
}

export async function updateOfficerAction(
  _previous: AdminResult<AdminOfficer> | null,
  formData: FormData,
): Promise<AdminResult<AdminOfficer>> {
  const fields = parseFormData(formData, [
    "id",
    "expectedUpdatedAt",
    "name",
    "position",
    "committee",
    "email",
    "officeHours",
  ]);
  if (!fields.ok) return fail("invalid_input", "Officer input is invalid.", fields.fieldErrors);
  const id = parseId(fields.value.id);
  if (!id.ok) return fail("invalid_input", "Officer ID is invalid.", id.fieldErrors);
  const patch = Object.create(null) as Record<string, unknown>;
  for (const field of ["name", "position", "committee", "email", "officeHours"] as const) {
    if (Object.hasOwn(fields.value, field)) patch[field] = fields.value[field];
  }
  const checked = parseOfficerPatch(patch);
  if (!checked.ok) return fail("invalid_input", "Officer input is invalid.", checked.fieldErrors);
  const guarded = await guardMutation("admin-officers");
  if (!guarded.ok) return guarded;
  const expectedUpdatedAt = fields.value.expectedUpdatedAt;
  if (!isValidTimestamp(expectedUpdatedAt))
    return fail("invalid_input", "Copy your draft, then reload the officer before saving.");
  const store = getAdminStore();
  // The sandbox mutates synchronously before its first await. Keep this comparison
  // adjacent to dispatch so two actions cannot both pass with the same stamp.
  if (store.mode === "sandbox" && readEntityVersion("officer", id.value) !== expectedUpdatedAt)
    return fail("conflict", "This officer changed. Copy your draft and review the latest details.");
  const result = await store.updateOfficer(id.value, checked.value, {
    ...guarded.data,
    expectedUpdatedAt,
  });
  if (result.ok || result.error.mutationApplied) revalidateOfficers();
  return portraitResult(result);
}

export async function setOfficerActiveAction(
  _previous: AdminResult<AdminOfficer> | null,
  formData: FormData,
): Promise<AdminResult<AdminOfficer>> {
  const fields = parseFormData(formData, ["id", "active", "reason", "expectedUpdatedAt"]);
  if (!fields.ok)
    return fail("invalid_input", "Officer status input is invalid.", fields.fieldErrors);
  const id = parseId(fields.value.id);
  if (!id.ok) return fail("invalid_input", "Officer ID is invalid.", id.fieldErrors);
  const active = parseFormBoolean(fields.value.active, "active");
  if (!active.ok)
    return fail("invalid_input", "Officer status input is invalid.", active.fieldErrors);
  const checked = parseActive(active.value);
  if (!checked.ok)
    return fail("invalid_input", "Officer status input is invalid.", checked.fieldErrors);
  const guarded = await guardMutation("admin-officers");
  if (!guarded.ok) return guarded;
  const expectedUpdatedAt = fields.value.expectedUpdatedAt;
  if (!isValidTimestamp(expectedUpdatedAt))
    return fail("invalid_input", "Copy your draft, then reload the officer before saving.");
  const result = await getAdminStore().setOfficerActive(id.value, checked.value, {
    ...guarded.data,
    expectedUpdatedAt,
    ...(typeof fields.value.reason === "string" && fields.value.reason
      ? { reason: fields.value.reason }
      : {}),
  });
  if (result.ok) revalidateOfficers();
  return portraitResult(result);
}
