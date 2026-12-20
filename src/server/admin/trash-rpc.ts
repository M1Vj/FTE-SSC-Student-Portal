import "server-only";

import { documentBackend } from "./document-storage";
import type {
  TrashEmptyConfirmation,
  TrashFilters,
  TrashItem,
  TrashRestoreResult,
} from "./trash-types";

type ObjectState = "pending" | "moved" | "missing" | "return_pending" | "returned";
export type TrashObject = {
  bucket: string;
  path: string;
  trash_path: string;
  state: ObjectState;
  source_trash_id?: string;
};
export type TrashStorageStatus = "trashed" | "purging" | "restored";

type TrashRpcs = {
  admin_trash_list: { args: Record<string, unknown>; result: TrashItem[] };
  admin_trash_restore: {
    args: { p_id: string; p_actor: string };
    result: Pick<TrashRestoreResult, "trashId" | "skippedLinks"> & {
      kind: TrashItem["kind"];
      objects: TrashObject[];
      verifyObjects?: { bucket: string; path: string }[];
    };
  };
  admin_trash_purge: {
    args: { p_id: string | null };
    result: { purged: { trashId: string; trashPaths: string[]; keptPaths: string[] }[] };
  };
  admin_trash_prepare_empty: {
    args: { p_actor: string; p_limit?: number };
    result: TrashEmptyConfirmation;
  };
  admin_trash_empty_confirmed: {
    args: { p_confirmation_id: string; p_actor: string };
    result: {
      alreadyCommitted: boolean;
      confirmationId: string;
      purgedIds: string[];
      keptPaths: string[];
      purged: { trashId: string; trashPaths: string[]; keptPaths: string[] }[];
    };
  };
  admin_trash_mark_purged: { args: { p_ids: string[] }; result: { purgedIds: string[] } };
  admin_trash_object_state: {
    args: { p_id: string; p_states: Pick<TrashObject, "trash_path" | "state">[]; p_lease: string };
    result: { trashId: string; objects: TrashObject[] };
  };
  admin_trash_claim_storage: {
    args: { p_id: string; p_status: TrashStorageStatus };
    result: {
      lease: string;
      objects: TrashObject[];
      kind: TrashItem["kind"];
      keptPaths: string[];
    } | null;
  };
  admin_trash_pending_objects: {
    args: { p_limit?: number };
    result: {
      trashId: string;
      kind: TrashItem["kind"];
      status: "trashed" | "restored";
      objects: TrashObject[];
    }[];
  };
};

export class TrashRpcError extends Error {
  constructor(
    readonly code: "invalid_input" | "conflict" | "not_found" | "upstream_error",
    message: string,
  ) {
    super(message);
  }
}

export async function trashRpc<K extends keyof TrashRpcs>(
  rpc: K,
  args: TrashRpcs[K]["args"],
): Promise<TrashRpcs[K]["result"]> {
  const { base, headers } = documentBackend();
  const response = await fetch(`${base}/rest/v1/rpc/${rpc}`, {
    method: "POST",
    headers: {
      ...headers,
      "Content-Type": "application/json",
      "x-admin-storage-origin": base,
    },
    body: JSON.stringify(args),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  const data = await response.json().catch(() => undefined);
  if (!response.ok) {
    if (data?.code === "PT422" && typeof data.message === "string")
      throw new TrashRpcError("invalid_input", data.message);
    if (data?.code === "PT409" && typeof data.message === "string")
      throw new TrashRpcError("conflict", data.message);
    if (data?.code === "PT404" && typeof data.message === "string")
      throw new TrashRpcError("not_found", data.message);
    throw new TrashRpcError("upstream_error", "Trash could not be updated. Reload and try again.");
  }
  if (data === undefined) throw new Error("Trash response could not be read.");
  return data;
}

export function listLiveTrash(filters: TrashFilters) {
  return trashRpc("admin_trash_list", {
    p_kind: filters.kind ?? null,
    p_term: filters.termId ?? null,
    p_search: filters.search ?? null,
    p_limit: filters.limit,
    p_offset: filters.offset,
    p_history: filters.history === true,
  });
}
