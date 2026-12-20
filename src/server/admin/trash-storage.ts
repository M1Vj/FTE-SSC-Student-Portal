import "server-only";

import { logger } from "@/lib/logger";
import { DOCUMENT_ID } from "@/domain/document-uploads";
import { documentBackend } from "./document-storage";
import { isTrashObjectPath } from "./hard-delete-storage";
import { trashRpc, type TrashObject, type TrashStorageStatus } from "./trash-rpc";
import type { TrashKind } from "./trash-types";

const TRASH_BUCKET = "trash";

async function storage(path: string, method: string, body?: object) {
  const { base, headers } = documentBackend();
  return fetch(`${base}/storage/v1/${path}`, {
    method,
    headers: { ...headers, ...(body && { "Content-Type": "application/json" }) },
    ...(body && { body: JSON.stringify(body) }),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(5_000),
  });
}

async function exists(bucket: string, path: string) {
  const key = path.split("/").map(encodeURIComponent).join("/");
  const result = await storage(`object/info/${bucket}/${key}`, "GET");
  if (result.ok) return true;
  if (result.status === 404) return false;
  const error = await result.json().catch(() => null);
  if (error?.code === "NoSuchKey" || error?.error === "not_found") return false;
  throw new Error("Object availability could not be verified.");
}

async function move(object: TrashObject, restore: boolean): Promise<TrashObject["state"]> {
  const [bucketId, sourceKey, destinationBucket, destinationKey] = restore
    ? [TRASH_BUCKET, object.trash_path, object.bucket, object.path]
    : [object.bucket, object.path, TRASH_BUCKET, object.trash_path];
  const result = await storage("object/move", "POST", {
    bucketId,
    sourceKey,
    destinationBucket,
    destinationKey,
  });
  if (result.ok) return restore ? "returned" : "moved";

  if (await exists(bucketId, sourceKey)) throw new Error("Object move is still pending.");
  if (await exists(destinationBucket, destinationKey)) return restore ? "returned" : "moved";
  return "missing";
}

export async function processTrashStorage(
  id: string,
  status: TrashStorageStatus,
  kind?: TrashKind,
  deadline = Date.now() + 35_000,
  purgePaths?: readonly string[],
): Promise<{ incomplete: boolean; unavailableFiles: number; keptPaths: string[] }> {
  const job = await trashRpc("admin_trash_claim_storage", { p_id: id, p_status: status });
  if (!job) return { incomplete: true, unavailableFiles: 0, keptPaths: [] };
  const objects = purgePaths
    ? job.objects.filter(({ trash_path }) => purgePaths.includes(trash_path))
    : job.objects;
  const states: Pick<TrashObject, "trash_path" | "state">[] = [];
  let unavailableFiles = 0;
  let incomplete = false;
  try {
    for (const object of objects) {
      const sourceId = object.source_trash_id ?? id;
      if (
        !DOCUMENT_ID.test(sourceId) ||
        object.trash_path !== `${sourceId}/${object.bucket}/${object.path}` ||
        !isTrashObjectPath(
          object.bucket,
          object.path,
          sourceId === id ? (kind ?? job.kind) : undefined,
        )
      ) {
        incomplete = true;
        continue;
      }
      if (object.state === "missing") {
        unavailableFiles += 1;
        continue;
      }
      if (
        (status === "restored" && object.state !== "return_pending") ||
        (status !== "restored" && object.state !== "pending")
      )
        continue;
      if (Date.now() >= deadline) {
        incomplete = true;
        break;
      }
      try {
        const state = await move(object, status === "restored");
        states.push({ trash_path: object.trash_path, state });
        if (state === "missing") unavailableFiles += 1;
      } catch {
        incomplete = true;
      }
    }
    if (status === "purging" && !incomplete) {
      for (let index = 0; index < objects.length; index += 50) {
        if (Date.now() >= deadline) {
          incomplete = true;
          break;
        }
        const prefixes = objects.slice(index, index + 50).map((object) => object.trash_path);
        const response = await storage(`object/${TRASH_BUCKET}`, "DELETE", { prefixes });
        if (!response.ok && response.status !== 404) {
          incomplete = true;
          break;
        }
      }
    }
  } finally {
    const saved = await trashRpc("admin_trash_object_state", {
      p_id: id,
      p_states: states,
      p_lease: job.lease,
    });
    if (status === "restored") {
      const returned = new Set(
        saved.objects
          .filter(({ state }) => state === "returned")
          .map(({ trash_path }) => trash_path),
      );
      if (states.some(({ state, trash_path }) => state === "returned" && !returned.has(trash_path)))
        incomplete = true;
    }
  }
  if (status === "purging" && !incomplete)
    await trashRpc("admin_trash_mark_purged", { p_ids: [id] });
  return { incomplete, unavailableFiles, keptPaths: job.keptPaths };
}

export async function moveDeletedStorage(id: string, kind: TrashKind, requestId: string) {
  try {
    const result = await processTrashStorage(id, "trashed", kind);
    return result.incomplete || result.unavailableFiles > 0
      ? { trashId: id, storageCleanupIncomplete: true as const }
      : { trashId: id };
  } catch {
    logger.warn("admin_trash_storage_incomplete", { requestId, kind });
    return { trashId: id, storageCleanupIncomplete: true as const };
  }
}

export async function verifyRestoredStorage(
  objects: readonly { bucket: string; path: string }[],
  deadline = Date.now() + 35_000,
): Promise<{ incomplete: boolean; unavailableFiles: number }> {
  let incomplete = false;
  let unavailableFiles = 0;
  for (const { bucket, path } of objects) {
    if (!isTrashObjectPath(bucket, path)) {
      incomplete = true;
      continue;
    }
    if (Date.now() >= deadline) {
      incomplete = true;
      break;
    }
    try {
      if (!(await exists(bucket, path))) unavailableFiles += 1;
    } catch {
      incomplete = true;
    }
  }
  return { incomplete, unavailableFiles };
}

export async function purgeLiveTrash(id: string | null, deadline = Date.now() + 35_000) {
  const { purged } = await trashRpc("admin_trash_purge", { p_id: id });
  const purgedIds: string[] = [];
  const kept = new Set<string>(purged.flatMap(({ keptPaths }) => keptPaths));
  let incomplete = false;
  for (const { trashId, trashPaths } of purged) {
    if (Date.now() >= deadline) {
      incomplete = true;
      break;
    }
    try {
      const result = await processTrashStorage(trashId, "purging", undefined, deadline, trashPaths);
      for (const path of result.keptPaths) kept.add(path);
      if (result.incomplete) incomplete = true;
      else purgedIds.push(trashId);
    } catch {
      incomplete = true;
    }
  }
  return { purgedIds, incomplete, keptPaths: [...kept] };
}

export async function emptyLiveTrash(
  confirmationId: string,
  actor: string,
  deadline = Date.now() + 35_000,
) {
  const result = await trashRpc("admin_trash_empty_confirmed", {
    p_confirmation_id: confirmationId,
    p_actor: actor,
  });
  const kept = new Set<string>(result.keptPaths);
  let incomplete = false;
  for (const { trashId, trashPaths, keptPaths } of result.purged) {
    for (const path of keptPaths) kept.add(path);
    if (Date.now() >= deadline) {
      incomplete = true;
      break;
    }
    try {
      const processed = await processTrashStorage(
        trashId,
        "purging",
        undefined,
        deadline,
        trashPaths,
      );
      for (const path of processed.keptPaths) kept.add(path);
      if (processed.incomplete) incomplete = true;
    } catch {
      incomplete = true;
    }
  }
  return { purgedIds: result.purgedIds, incomplete, keptPaths: [...kept] };
}
