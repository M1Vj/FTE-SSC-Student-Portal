import type { HardDeleteKind } from "./hard-delete";

export type TrashKind = HardDeleteKind | "uploaded_document" | "legacy_document";
export type TrashStatus = "trashed" | "restoring" | "restored" | "purging" | "purged";

export type TrashItem = {
  id: string;
  kind: TrashKind;
  rootId: string;
  label: string;
  termId: string | null;
  termLabel: string | null;
  actor: string;
  reason: string;
  deletedAt: string;
  expiresAt: string;
  status: TrashStatus;
  restoredAt: string | null;
  restoredBy: string | null;
  purgedAt: string | null;
  objectCount: number;
  summary: Record<string, number>;
};

export type TrashFilters = {
  kind?: TrashKind;
  termId?: string;
  search?: string;
  limit?: number;
  offset?: number;
  history?: boolean;
};

export type TrashRestoreResult = {
  trashId: string;
  skippedLinks: { table: string; key: unknown }[];
  unavailableFiles: number;
  storageCleanupIncomplete?: true;
};

export type TrashPurgeResult = { purgedIds: string[]; keptPaths: string[] };
export type TrashDeleteResult = { trashId: string; storageCleanupIncomplete?: true };
export type TrashEmptyConfirmation = {
  confirmationId: string | null;
  itemIds: string[];
  itemCount: number;
  totalEligible: number;
  hasMore: boolean;
  expiresAt: string | null;
};
