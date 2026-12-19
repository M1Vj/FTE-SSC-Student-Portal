"use server";

import "server-only";

import { getAdminStore } from "@/server/admin/get-store";
import { guardMutation } from "@/server/admin/guard";
import { isHardDeleteKind, isStageTwoHardDeleteKind } from "@/server/admin/hard-delete";
import { moveDeletedStorage } from "@/server/admin/trash-storage";
import { revalidateAfterHardDelete } from "@/server/admin/revalidate";
import { fail, ok, type AdminResult } from "@/server/admin/result";
import type { TrashDeleteResult } from "@/server/admin/trash-types";
import { isProjectVisibilityVersion, parseId, parseReasonText } from "@/server/admin/validation";

export async function hardDeleteAction(
  kind: unknown,
  rawId: unknown,
  confirmText: unknown,
  rawReason: unknown,
  expectedVersion?: unknown,
  expectedTermId?: unknown,
): Promise<AdminResult<{ id: string } & TrashDeleteResult>> {
  if (!isHardDeleteKind(kind)) return fail("invalid_input", "Choose a deletable item.");
  const id = parseId(rawId, 128);
  if (!id.ok) return fail("invalid_input", "The item ID is invalid.", id.fieldErrors);
  if (typeof confirmText !== "string" || !confirmText.length || confirmText.length > 2048)
    return fail("invalid_input", "Type the name shown exactly.", {
      confirmText: "Confirmation is required.",
    });
  const reason = parseReasonText(rawReason);
  if (!reason.ok) return fail("invalid_input", "A reason is required.", reason.fieldErrors);
  if (/\p{Cc}/u.test(reason.value))
    return fail("invalid_input", "Write the reason on one line.", {
      reason: "Write the reason on one line.",
    });
  const stageTwo = isStageTwoHardDeleteKind(kind);
  if (stageTwo && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id.value))
    return fail("invalid_input", "The item ID is invalid.");
  const revision =
    stageTwo &&
    typeof expectedVersion === "number" &&
    Number.isInteger(expectedVersion) &&
    expectedVersion > 0 &&
    expectedVersion <= 2_147_483_647
      ? expectedVersion
      : undefined;
  const expectedUpdatedAt = isProjectVisibilityVersion(expectedVersion)
    ? expectedVersion
    : undefined;
  if (
    stageTwo
      ? revision === undefined
      : expectedVersion !== undefined && expectedUpdatedAt === undefined
  )
    return fail("invalid_input", "Reload the item before deleting it.");
  const term = expectedTermId === undefined ? undefined : parseId(expectedTermId, 128);
  if (term && (!term.ok || term.value !== expectedTermId || !expectedUpdatedAt))
    return fail("invalid_input", "The academic term is invalid.");

  const guarded = await guardMutation("admin-hard-delete");
  if (!guarded.ok) return guarded;
  const result = await getAdminStore().hardDelete(
    kind,
    id.value,
    {
      confirmText,
      reason: reason.value,
      ...(revision === undefined ? {} : { version: revision }),
      ...(term?.ok ? { expectedTermId: term.value } : {}),
    },
    { ...guarded.data, expectedUpdatedAt },
  );
  if (!result.ok) {
    if (result.error.mutationApplied) {
      revalidateAfterHardDelete(kind);
    }
    return result;
  }

  const data = result.data;
  const storage =
    result.mode === "live" && data.storagePaths.length > 0
      ? await moveDeletedStorage(data.trashId, kind, guarded.data.requestId)
      : {
          trashId: data.trashId,
          ...(data.storageCleanupIncomplete ? { storageCleanupIncomplete: true as const } : {}),
        };
  revalidateAfterHardDelete(kind);
  return ok(result.mode, { id: data.id, ...storage });
}
