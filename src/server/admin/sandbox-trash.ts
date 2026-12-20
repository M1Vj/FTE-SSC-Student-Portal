import "server-only";

import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { hasSandboxTrashFile } from "./hard-delete-storage";
import { fail, ok } from "./result";
import type {
  TrashEmptyConfirmation,
  TrashFilters,
  TrashItem,
  TrashPurgeResult,
  TrashRestoreResult,
} from "./trash-types";
import type { AdminResult } from "./result";

type Change = {
  table: string;
  key: string;
  conflict: () => boolean;
  restore: () => boolean;
};
export type SandboxTrashBytes = { reference: string; restore?: () => void | Promise<void> };

export class SandboxTrashCapture {
  private readonly captures: (() => Change[])[] = [];
  readonly checks: (() => string | undefined)[] = [];
  readonly media = new Set<string>();

  private watch<T>(
    table: string,
    entries: () => Map<string, T>,
    write: (key: string, value: T | undefined, index: number) => void,
    includeAdded = false,
  ) {
    const before = structuredClone(entries());
    this.captures.push(() => {
      const after = entries();
      const keys = [...new Set([...before.keys(), ...(includeAdded ? after.keys() : [])])];
      return keys.flatMap((key, index) => {
        const value = before.get(key);
        const expected = structuredClone(after.get(key));
        if (isDeepStrictEqual(value, expected)) return [];
        return [
          {
            table,
            key,
            conflict: () => expected === undefined && entries().has(key),
            restore: () => {
              const current = entries().get(key);
              if (!isDeepStrictEqual(current, expected))
                return value === undefined && current === undefined;
              write(key, value, index);
              return true;
            },
          },
        ];
      });
    });
  }

  map<T>(
    table: string,
    entries: Map<string, T>,
    includeAdded = false,
    restoreValue: (value: T) => T = (value) => value,
  ) {
    this.watch(
      table,
      () => entries,
      (key, value) => {
        if (value === undefined) entries.delete(key);
        else entries.set(key, restoreValue(value));
      },
      includeAdded,
    );
  }

  link<T>(table: string, key: string, read: () => T, write: (value: T) => void) {
    this.watch(
      table,
      () => new Map([[key, read()]]),
      (_, value) => write(value!),
    );
  }

  record<T>(table: string, record: Record<string, T>) {
    this.watch(
      table,
      () => new Map(Object.entries(record)),
      (key, value) => {
        if (value === undefined) delete record[key];
        else record[key] = value;
      },
    );
  }

  rows<T>(table: string, rows: () => T[], rowKey: (row: T) => string, includeAdded = false) {
    this.watch(
      table,
      () => new Map(rows().map((row) => [rowKey(row), row])),
      (key, value, position) => {
        const list = rows();
        const index = list.findIndex((row) => rowKey(row) === key);
        if (value === undefined) {
          if (index >= 0) list.splice(index, 1);
        } else if (index >= 0) list[index] = value;
        else list.splice(position, 0, value);
      },
      includeAdded,
    );
  }

  finish() {
    return this.captures.flatMap((read) => read());
  }
}

type SandboxTrashEntry = {
  item: TrashItem;
  revision: number;
  leasedUntil?: number;
  changes: Change[];
  checks: SandboxTrashCapture["checks"];
  bytes: SandboxTrashBytes[];
  media: ReadonlySet<string>;
};
type SandboxEmptyConfirmation = {
  id: string;
  actor: string;
  items: { id: string; revision: number }[];
  itemCount: number;
  totalEligible: number;
  createdAt: number;
  expiresAt: number;
  status: "pending" | "committed";
  receipt?: TrashPurgeResult;
};
const sandbox = globalThis as typeof globalThis & {
  fteAdminTrash?: Map<string, SandboxTrashEntry>;
  fteAdminTrashConfirmations?: Map<string, SandboxEmptyConfirmation>;
};
const entries = (sandbox.fteAdminTrash ??= new Map<string, SandboxTrashEntry>());
const confirmations = (sandbox.fteAdminTrashConfirmations ??= new Map<
  string,
  SandboxEmptyConfirmation
>());

export function addSandboxTrash(
  metadata: Pick<TrashItem, "kind" | "rootId" | "label" | "actor" | "reason"> &
    Partial<Pick<TrashItem, "termId" | "termLabel">>,
  capture: SandboxTrashCapture,
  bytes: SandboxTrashBytes[] = [],
  changes = capture.finish(),
) {
  const now = Date.now();
  const id = randomUUID();
  const summary: Record<string, number> = {};
  for (const change of changes) summary[change.table] = (summary[change.table] ?? 0) + 1;
  const item: TrashItem = {
    termId: null,
    termLabel: null,
    ...metadata,
    id,
    deletedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 7 * 86_400_000).toISOString(),
    status: "trashed",
    restoredAt: null,
    restoredBy: null,
    purgedAt: null,
    objectCount: bytes.length,
    summary,
  };
  entries.set(id, {
    item,
    revision: 1,
    changes,
    checks: capture.checks,
    bytes,
    media: capture.media,
  });
  return id;
}

export function listSandboxTrash(filters: TrashFilters): TrashItem[] {
  const query = filters.search?.trim().toLowerCase();
  const offset = filters.offset ?? 0;
  return [...entries.values()]
    .reverse()
    .map(({ item }) => item)
    .filter(
      (item) =>
        (filters.history ||
          (item.status === "trashed" && Date.parse(item.expiresAt) > Date.now())) &&
        (!filters.kind || filters.kind === item.kind) &&
        (!filters.termId || filters.termId === item.termId) &&
        (!query ||
          [item.label, item.reason, item.actor].some((value) =>
            value.toLowerCase().includes(query),
          )),
    )
    .slice(offset, offset + (filters.limit ?? 50))
    .map((item) => structuredClone(item));
}

export function sandboxTrashKind(id: string) {
  return entries.get(id)?.item.kind;
}

export async function restoreSandboxTrash(
  id: string,
  actor: string,
): Promise<AdminResult<TrashRestoreResult>> {
  const entry = entries.get(id);
  if (!entry) return fail("not_found", "This trash item was not found.");
  const { item } = entry;
  if (item.status !== "trashed" || Date.parse(item.expiresAt) <= Date.now())
    return fail("conflict", "This trash item is no longer available to restore.");
  for (const check of entry.checks) {
    const message = check();
    if (message) return fail("conflict", message);
  }
  if (entry.changes.some((change) => change.conflict()))
    return fail(
      "conflict",
      `An item named ${item.label} now exists. Rename or delete it, then restore.`,
    );
  const skippedLinks: TrashRestoreResult["skippedLinks"] = [];
  for (const change of entry.changes)
    if (!change.restore()) skippedLinks.push({ table: change.table, key: change.key });
  const files = new Map(entry.bytes.map((file) => [file.reference, file]));
  for (const donor of entries.values()) {
    if (donor === entry || (donor.item.status !== "trashed" && donor.item.status !== "purging"))
      continue;
    const beforeCount = donor.bytes.length;
    donor.bytes = donor.bytes.filter((file) => {
      if (!entry.media.has(file.reference)) return true;
      if (!files.get(file.reference)?.restore) files.set(file.reference, file);
      return false;
    });
    if (donor.bytes.length !== beforeCount) {
      donor.item.objectCount = donor.bytes.length;
      donor.revision += 1;
    }
  }
  item.objectCount = files.size;
  item.status = "restored";
  item.restoredAt = new Date().toISOString();
  item.restoredBy = actor;
  entry.revision += 1;
  let unavailableFiles = 0;
  for (const object of files.values()) {
    if (!object.restore) {
      unavailableFiles += 1;
      continue;
    }
    try {
      await object.restore();
    } catch {
      unavailableFiles += 1;
    }
  }
  for (const reference of entry.media) {
    if (files.has(reference)) continue;
    if ((await hasSandboxTrashFile(reference)) === false) unavailableFiles += 1;
  }
  entry.bytes = [];
  entry.changes = [];
  entry.checks = [];
  return ok("sandbox", {
    trashId: id,
    skippedLinks,
    unavailableFiles,
    ...(unavailableFiles > 0 ? { storageCleanupIncomplete: true } : {}),
  });
}

function transferSandboxSharedBytes(
  donor: SandboxTrashEntry,
  purgingIds: ReadonlySet<string>,
  now: number,
): string[] {
  const keptPaths: string[] = [];
  const remaining: SandboxTrashBytes[] = [];
  for (const file of donor.bytes) {
    const recipient = [...entries.values()]
      .filter(
        (candidate) =>
          candidate !== donor &&
          !purgingIds.has(candidate.item.id) &&
          candidate.item.status === "trashed" &&
          Date.parse(candidate.item.expiresAt) > now &&
          candidate.media.has(file.reference),
      )
      .sort(
        (a, b) =>
          Number((a.leasedUntil ?? 0) > now) - Number((b.leasedUntil ?? 0) > now) ||
          Date.parse(b.item.expiresAt) - Date.parse(a.item.expiresAt) ||
          a.item.id.localeCompare(b.item.id),
      )[0];
    if (!recipient) {
      remaining.push(file);
      continue;
    }
    if (!recipient.bytes.some((existing) => existing.reference === file.reference)) {
      recipient.bytes.push(file);
      recipient.item.objectCount = recipient.bytes.length;
      recipient.revision += 1;
    }
    keptPaths.push(file.reference);
  }
  donor.bytes = remaining;
  return keptPaths;
}

export function prepareSandboxEmptyTrash(actor: string, limit = 200): TrashEmptyConfirmation {
  const now = Date.now();
  const cleanActor = actor.trim();
  const boundedLimit = Math.max(1, Math.min(200, Math.trunc(limit)));
  for (const [id, record] of confirmations) {
    if (record.expiresAt <= now - 86_400_000) confirmations.delete(id);
  }
  const eligible = [...entries.values()]
    .filter((entry) => entry.item.status === "trashed" && Date.parse(entry.item.expiresAt) > now)
    .sort(
      (a, b) =>
        Date.parse(b.item.deletedAt) - Date.parse(a.item.deletedAt) ||
        b.item.id.localeCompare(a.item.id),
    );
  if (eligible.length === 0) {
    return {
      confirmationId: null,
      itemIds: [],
      itemCount: 0,
      totalEligible: 0,
      hasMore: false,
      expiresAt: null,
    };
  }
  const batch = eligible.slice(0, boundedLimit);
  const id = randomUUID();
  const expiresAt = now + 15 * 60_000;
  confirmations.set(id, {
    id,
    actor: cleanActor,
    items: batch.map((entry) => ({ id: entry.item.id, revision: entry.revision })),
    itemCount: batch.length,
    totalEligible: eligible.length,
    createdAt: now,
    expiresAt,
    status: "pending",
  });
  return {
    confirmationId: id,
    itemIds: batch.map((entry) => entry.item.id),
    itemCount: batch.length,
    totalEligible: eligible.length,
    hasMore: eligible.length > batch.length,
    expiresAt: new Date(expiresAt).toISOString(),
  };
}

export function emptySandboxTrash(
  confirmationId: string,
  actor: string,
): AdminResult<TrashPurgeResult> {
  const now = Date.now();
  const cleanActor = actor.trim();
  const confirmation = confirmations.get(confirmationId);
  if (!confirmation) return fail("not_found", "This Empty Trash confirmation was not found.");
  if (confirmation.actor !== cleanActor)
    return fail(
      "conflict",
      "This Trash confirmation belongs to another administrator. Open Empty Trash again.",
    );
  if (confirmation.status === "committed" && confirmation.receipt)
    return ok("sandbox", structuredClone(confirmation.receipt));
  if (confirmation.expiresAt <= now)
    return fail(
      "conflict",
      "This Empty Trash confirmation expired. Review Trash and confirm again.",
    );

  const targets: SandboxTrashEntry[] = [];
  for (const expected of confirmation.items) {
    const entry = entries.get(expected.id);
    if (entry && entry.item.status === "trashed" && (entry.leasedUntil ?? 0) > now)
      return fail(
        "conflict",
        "Files are still being processed. Try emptying Trash again in a moment.",
      );
    if (!entry || entry.item.status !== "trashed" || entry.revision !== expected.revision)
      return fail(
        "conflict",
        "Trash changed since you opened Empty Trash. Review the updated list and confirm again.",
      );
    targets.push(entry);
  }

  const purgingSet = new Set(targets.map((entry) => entry.item.id));
  for (const donor of targets) {
    for (const file of donor.bytes) {
      const sibling = [...entries.values()]
        .filter(
          (candidate) =>
            candidate !== donor &&
            !purgingSet.has(candidate.item.id) &&
            candidate.item.status === "trashed" &&
            Date.parse(candidate.item.expiresAt) > now &&
            candidate.media.has(file.reference),
        )
        .sort(
          (a, b) =>
            Number((a.leasedUntil ?? 0) > now) - Number((b.leasedUntil ?? 0) > now) ||
            Date.parse(b.item.expiresAt) - Date.parse(a.item.expiresAt) ||
            a.item.id.localeCompare(b.item.id),
        )[0];
      if (sibling && (sibling.leasedUntil ?? 0) > now)
        return fail("conflict", "A shared file is still being processed. Try again in a moment.");
    }
  }

  const kept = new Set<string>();
  const purgedIds: string[] = [];
  for (const entry of targets) {
    for (const path of transferSandboxSharedBytes(entry, purgingSet, now)) kept.add(path);
    entry.item.status = "purged";
    entry.item.purgedAt = new Date(now).toISOString();
    entry.item.summary = {};
    entry.item.objectCount = 0;
    entry.bytes = [];
    entry.changes = [];
    entry.checks = [];
    entry.revision += 1;
    purgedIds.push(entry.item.id);
  }
  const receipt: TrashPurgeResult = { purgedIds, keptPaths: [...kept].sort() };
  confirmation.status = "committed";
  confirmation.receipt = receipt;
  return ok("sandbox", structuredClone(receipt));
}

export function purgeSandboxTrashDetailed(id: string | null): TrashPurgeResult {
  const now = Date.now();
  const targets = [...entries.values()].filter(
    (entry) => entry.item.status === "trashed" && (id === null || entry.item.id === id),
  );
  const purgingSet = new Set(targets.map((entry) => entry.item.id));
  const kept = new Set<string>();
  const purgedIds: string[] = [];
  for (const entry of targets) {
    for (const path of transferSandboxSharedBytes(entry, purgingSet, now)) kept.add(path);
    entry.item.status = "purged";
    entry.item.purgedAt = new Date(now).toISOString();
    entry.item.summary = {};
    entry.item.objectCount = 0;
    entry.bytes = [];
    entry.changes = [];
    entry.checks = [];
    entry.revision += 1;
    purgedIds.push(entry.item.id);
  }
  return { purgedIds, keptPaths: [...kept].sort() };
}

export function purgeSandboxTrash(id: string | null) {
  return purgeSandboxTrashDetailed(id).purgedIds;
}
