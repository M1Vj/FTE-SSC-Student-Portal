import "server-only";

import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { fail, ok } from "./result";
import type { TrashFilters, TrashItem, TrashRestoreResult } from "./trash-types";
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
  changes: Change[];
  checks: SandboxTrashCapture["checks"];
  bytes: SandboxTrashBytes[];
  media: ReadonlySet<string>;
};
const sandbox = globalThis as typeof globalThis & {
  fteAdminTrash?: Map<string, SandboxTrashEntry>;
};
const entries = (sandbox.fteAdminTrash ??= new Map<string, SandboxTrashEntry>());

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
  entries.set(id, { item, changes, checks: capture.checks, bytes, media: capture.media });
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
    if (donor === entry || donor.item.status !== "trashed") continue;
    donor.bytes = donor.bytes.filter((file) => {
      if (!entry.media.has(file.reference)) return true;
      if (!files.get(file.reference)?.restore) files.set(file.reference, file);
      return false;
    });
    donor.item.objectCount = donor.bytes.length;
  }
  item.objectCount = files.size;
  item.status = "restored";
  item.restoredAt = new Date().toISOString();
  item.restoredBy = actor;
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

export function purgeSandboxTrash(id: string | null) {
  const purgedIds: string[] = [];
  for (const entry of entries.values()) {
    if (entry.item.status !== "trashed" || (id !== null && entry.item.id !== id)) continue;
    entry.item.status = "purged";
    entry.item.purgedAt = new Date().toISOString();
    entry.item.summary = {};
    entry.bytes = [];
    entry.changes = [];
    entry.checks = [];
    purgedIds.push(entry.item.id);
  }
  return purgedIds;
}
