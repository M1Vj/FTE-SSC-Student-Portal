"use server";

import "server-only";

import { DOCUMENT_ID } from "@/domain/document-uploads";
import { getDataMode } from "@/server/admin/data-mode";
import { guardMutation } from "@/server/admin/guard";
import { requireSuperAdmin } from "@/server/admin/permissions";
import { revalidateAfterTrashRestore, revalidateTrashList } from "@/server/admin/revalidate";
import {
  fail,
  failAfterMutation,
  ok,
  type AdminError,
  type AdminResult,
} from "@/server/admin/result";
import {
  emptySandboxTrash,
  listSandboxTrash,
  prepareSandboxEmptyTrash,
  purgeSandboxTrashDetailed,
  restoreSandboxTrash,
  sandboxTrashKind,
} from "@/server/admin/sandbox-trash";
import { listLiveTrash, TrashRpcError, trashRpc } from "@/server/admin/trash-rpc";
import {
  emptyLiveTrash,
  processTrashStorage,
  purgeLiveTrash,
  verifyRestoredStorage,
} from "@/server/admin/trash-storage";
import type {
  TrashEmptyConfirmation,
  TrashFilters,
  TrashItem,
  TrashPurgeResult,
  TrashRestoreResult,
} from "@/server/admin/trash-types";

export type {
  TrashItem,
  TrashFilters,
  TrashRestoreResult,
  TrashPurgeResult,
  TrashEmptyConfirmation,
} from "@/server/admin/trash-types";

export async function listTrash(filters: TrashFilters = {}): Promise<TrashItem[]> {
  await requireSuperAdmin();
  const bounded = {
    ...filters,
    limit: integerBetween(filters.limit, 50, 0, 200),
    offset: integerBetween(filters.offset, 0, 0, 2_147_483_647),
    search: typeof filters.search === "string" ? filters.search.slice(0, 500) : undefined,
  };
  const mode = getDataMode();
  if (mode === "sandbox") return listSandboxTrash(bounded);
  if (mode === "unavailable") throw new Error("Trash is unavailable.");
  return listLiveTrash(bounded);
}

function integerBetween(input: unknown, fallback: number, min: number, max: number) {
  return typeof input === "number" && Number.isInteger(input)
    ? Math.max(min, Math.min(max, input))
    : fallback;
}

export async function restoreTrashAction(id: string): Promise<AdminResult<TrashRestoreResult>> {
  if (typeof id !== "string" || !DOCUMENT_ID.test(id))
    return fail("invalid_input", "Choose a trash item.");
  const guard = await guardMutation("admin-hard-delete");
  if (!guard.ok) return guard;
  if (getDataMode() !== guard.mode) return fail("upstream_error", "Trash is unavailable.");
  if (guard.mode === "sandbox") {
    const kind = sandboxTrashKind(id);
    const result = await restoreSandboxTrash(id, guard.data.actor);
    if (result.ok && kind) revalidateAfterTrashRestore(kind);
    return result;
  }
  try {
    const data = await trashRpc("admin_trash_restore", { p_id: id, p_actor: guard.data.actor });
    let storage = { incomplete: false, unavailableFiles: 0 };
    if (data.objects.length)
      storage = await processTrashStorage(id, "restored", data.kind).catch(() => ({
        incomplete: true,
        unavailableFiles: 0,
      }));
    if (data.verifyObjects?.length) {
      const verified = await verifyRestoredStorage(data.verifyObjects).catch(() => ({
        incomplete: true,
        unavailableFiles: 0,
      }));
      storage = {
        incomplete: storage.incomplete || verified.incomplete,
        unavailableFiles: storage.unavailableFiles + verified.unavailableFiles,
      };
    }
    revalidateAfterTrashRestore(data.kind);
    return ok("live", {
      trashId: data.trashId,
      skippedLinks: data.skippedLinks,
      unavailableFiles: storage.unavailableFiles,
      ...(storage.incomplete ? { storageCleanupIncomplete: true } : {}),
    });
  } catch (error) {
    if (error instanceof TrashRpcError) return fail(error.code, error.message);
    return fail("upstream_error", "The restore could not be verified. Reload and review Trash.");
  }
}

export async function purgeTrashAction(id: string): Promise<AdminResult<TrashPurgeResult>> {
  if (typeof id !== "string" || !DOCUMENT_ID.test(id))
    return fail("invalid_input", "Choose a trash item.");
  const guard = await guardMutation("admin-hard-delete");
  if (!guard.ok) return guard;
  if (getDataMode() !== guard.mode) return fail("upstream_error", "Trash is unavailable.");
  try {
    const result =
      guard.mode === "sandbox"
        ? { ...purgeSandboxTrashDetailed(id), incomplete: false }
        : await purgeLiveTrash(id);
    if (result.incomplete)
      return fail(
        "upstream_error",
        "Some files could not be removed. Try again to finish deleting from Trash.",
      );
    if (!result.purgedIds.includes(id))
      return fail("not_found", "This trash item is no longer available to delete.");
    return ok(guard.mode, { purgedIds: result.purgedIds, keptPaths: result.keptPaths });
  } catch (error) {
    if (error instanceof TrashRpcError) return fail(error.code, error.message);
    return fail("upstream_error", "Trash could not be cleared. Reload and try again.");
  } finally {
    revalidateTrashList();
  }
}

export async function prepareEmptyTrashAction(
  limit?: number,
): Promise<AdminResult<TrashEmptyConfirmation>> {
  const guard = await guardMutation("admin-hard-delete");
  if (!guard.ok) return guard;
  if (getDataMode() !== guard.mode) return fail("upstream_error", "Trash is unavailable.");
  const boundedLimit = integerBetween(limit, 200, 1, 200);
  try {
    const data =
      guard.mode === "sandbox"
        ? prepareSandboxEmptyTrash(guard.data.actor, boundedLimit)
        : await trashRpc("admin_trash_prepare_empty", {
            p_actor: guard.data.actor,
            p_limit: boundedLimit,
          });
    return ok(guard.mode, data);
  } catch (error) {
    if (error instanceof TrashRpcError) return fail(error.code, error.message);
    return fail("upstream_error", "Trash could not be prepared. Reload and try again.");
  }
}

export async function emptyTrashAction(
  confirmationId: string,
): Promise<AdminResult<TrashPurgeResult>> {
  if (typeof confirmationId !== "string" || !DOCUMENT_ID.test(confirmationId))
    return fail("invalid_input", "Open Empty Trash again to confirm.");
  const guard = await guardMutation("admin-hard-delete");
  if (!guard.ok) return guard;
  if (getDataMode() !== guard.mode) return fail("upstream_error", "Trash is unavailable.");
  try {
    if (guard.mode === "sandbox") {
      const result = emptySandboxTrash(confirmationId, guard.data.actor);
      return result.ok ? result : emptyFailure(result.error);
    }
    const result = await emptyLiveTrash(confirmationId, guard.data.actor);
    if (result.incomplete)
      return failAfterMutation(
        "upstream_error",
        "The batch was deleted, but some files still need cleanup. Retry this batch.",
      );
    return ok("live", { purgedIds: result.purgedIds, keptPaths: result.keptPaths });
  } catch (error) {
    return emptyFailure(error instanceof TrashRpcError ? error : null);
  } finally {
    revalidateTrashList();
  }
}

function emptyFailure(error: AdminError | null) {
  // The RPC also uses PT409 for active storage leases on a committed receipt.
  // Only these transient conflicts can resume without a new review.
  if (
    error?.code === "conflict" &&
    /^(Files are|A shared file is) still being processed\./.test(error.message)
  )
    return fail("upstream_error", error.message);
  if (error && error.code !== "upstream_error") return fail(error.code, error.message);
  return fail(
    "upstream_error",
    "The result could not be confirmed. Retry this batch to check it and finish cleanup.",
  );
}
