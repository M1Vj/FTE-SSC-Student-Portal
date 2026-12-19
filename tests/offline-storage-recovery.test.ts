import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicAttendanceEvent } from "@/domain/event-attendance";
import type { OfflineSnapshot, SyncAck } from "@/domain/event-pass";
import {
  PendingOfflineEvidenceError,
  signOutGenerationKey,
  type QueuedAttempt,
} from "@/components/admin/event-attendance/offline-store";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/admin/event-attendance/EV1/scan",
}));

const jsdomModule = process.env.FTE_JSDOM_MODULE;

type FakeDbOptions = {
  legacyV1?: boolean;
  failWriteDb?: string;
  writeError?: () => Error;
};

function createControllableIndexedDB(options: FakeDbOptions = {}) {
  const databases = new Map<string, Map<string, Map<string, unknown>>>();
  if (options.legacyV1) {
    databases.set(
      "fte-event-attendance-v1",
      new Map([
        ["snapshots", new Map()],
        ["attempts", new Map()],
        ["markers", new Map()],
      ]),
    );
  }

  let unavailableMode: null | "sync" | "async" = null;
  let transientAllowCount: number | null = null;
  let afterTransientMode: "sync" | "async" = "async";

  const snapshotDb = (name: string) => {
    const stores = databases.get(name);
    if (!stores) return new Map<string, Map<string, unknown>>();
    return new Map(
      [...stores.entries()].map(([storeName, entries]) => [storeName, new Map(entries)]),
    );
  };

  const indexedDB = {
    open(name: string) {
      if (transientAllowCount !== null) {
        if (transientAllowCount <= 0) {
          unavailableMode = afterTransientMode;
          transientAllowCount = null;
        } else {
          transientAllowCount -= 1;
        }
      }
      if (unavailableMode === "sync") {
        throw new DOMException("IndexedDB temporarily blocked", "SecurityError");
      }
      const request: {
        result?: unknown;
        error?: unknown;
        onupgradeneeded?: () => void;
        onsuccess?: () => void;
        onerror?: () => void;
      } = {};
      if (unavailableMode === "async") {
        request.error = new DOMException("IndexedDB temporarily unavailable", "UnknownError");
        queueMicrotask(() => request.onerror?.());
        return request;
      }
      queueMicrotask(() => {
        if (!databases.has(name)) {
          const stores = new Map<string, Map<string, unknown>>();
          databases.set(name, stores);
          request.result = {
            objectStoreNames: { contains: (s: string) => stores.has(s) },
            createObjectStore(storeName: string) {
              stores.set(storeName, new Map());
            },
          };
          request.onupgradeneeded?.();
        }
        const stores = databases.get(name)!;
        request.result = {
          objectStoreNames: { contains: (s: string) => stores.has(s) },
          close() {},
          transaction(storeNames: string[] | string, mode: IDBTransactionMode = "readonly") {
            const allowed = new Set(Array.isArray(storeNames) ? storeNames : [storeNames]);
            for (const storeName of allowed) {
              if (!stores.has(storeName)) {
                throw new DOMException(`Missing store ${storeName}`, "NotFoundError");
              }
            }
            const before = mode === "readwrite" ? snapshotDb(name) : null;
            let pending = 0;
            let settled = false;
            let aborted = false;
            const tx: {
              error: unknown;
              oncomplete?: () => void;
              onabort?: () => void;
              onerror?: () => void;
              abort: () => void;
              objectStore: (storeName: string) => unknown;
            } = {
              error: null,
              abort() {
                if (settled) return;
                aborted = true;
                settled = true;
                if (before) databases.set(name, before);
                queueMicrotask(() => tx.onabort?.());
              },
              objectStore(storeName: string) {
                if (!allowed.has(storeName) || !stores.has(storeName)) {
                  throw new DOMException(`Store ${storeName} not in transaction`, "NotFoundError");
                }
                const map = databases.get(name)!.get(storeName)!;
                const schedule = (fn: () => void) => {
                  pending++;
                  queueMicrotask(() => {
                    if (!aborted && !settled) fn();
                    pending--;
                    if (pending === 0 && !aborted && !settled) {
                      settled = true;
                      tx.oncomplete?.();
                    }
                  });
                };
                return {
                  get(k: string) {
                    const req: { result?: unknown; onsuccess?: () => void } = {};
                    schedule(() => {
                      req.result = map.get(k);
                      req.onsuccess?.();
                    });
                    return req;
                  },
                  getAll() {
                    const req: { result?: unknown[]; onsuccess?: () => void } = {};
                    schedule(() => {
                      req.result = [...map.values()];
                      req.onsuccess?.();
                    });
                    return req;
                  },
                  put(value: unknown, k: string) {
                    const req: { onsuccess?: () => void; onerror?: () => void } = {};
                    schedule(() => {
                      if (options.failWriteDb === name) {
                        tx.error =
                          options.writeError?.() ??
                          new DOMException("IndexedDB quota exceeded", "QuotaExceededError");
                        aborted = true;
                        settled = true;
                        if (before) databases.set(name, before);
                        tx.onerror?.();
                        return;
                      }
                      map.set(k, value);
                      req.onsuccess?.();
                    });
                    return req;
                  },
                  add(value: unknown, k: string) {
                    const req: { onsuccess?: () => void } = {};
                    schedule(() => {
                      map.set(k, value);
                      req.onsuccess?.();
                    });
                    return req;
                  },
                  delete(k: string) {
                    const req: { onsuccess?: () => void } = {};
                    schedule(() => {
                      map.delete(k);
                      req.onsuccess?.();
                    });
                    return req;
                  },
                  openCursor() {
                    const entries = [...map.entries()];
                    let index = 0;
                    const req: { result?: unknown; onsuccess?: () => void } = {};
                    const next = () => {
                      schedule(() => {
                        if (index < entries.length) {
                          const [k, value] = entries[index++]!;
                          req.result = {
                            key: k,
                            value,
                            delete() {
                              map.delete(k);
                            },
                            continue() {
                              next();
                            },
                          };
                        } else {
                          req.result = null;
                        }
                        req.onsuccess?.();
                      });
                    };
                    next();
                    return req;
                  },
                };
              },
            };
            return tx;
          },
        };
        request.onsuccess?.();
      });
      return request;
    },
  };

  const ensureDb = () => {
    let db = databases.get("fte-event-attendance-v1");
    if (!db) {
      db = new Map<string, Map<string, unknown>>([
        ["snapshots", new Map()],
        ["attempts", new Map()],
        ["markers", new Map()],
        ...(options.legacyV1 ? [] : [["meta", new Map()] as const]),
      ]);
      databases.set("fte-event-attendance-v1", db);
    }
    return db;
  };

  return {
    indexedDB,
    setUnavailable(mode: null | "sync" | "async") {
      unavailableMode = mode;
      transientAllowCount = null;
    },
    allowNextOpensThenUnavailable(count: number, mode: "sync" | "async" = "async") {
      unavailableMode = null;
      transientAllowCount = count;
      afterTransientMode = mode;
    },
    seed(store: "snapshots" | "attempts" | "markers" | "meta", key: string, value: unknown) {
      ensureDb().get(store)!.set(key, value);
    },
    counts() {
      const db = databases.get("fte-event-attendance-v1");
      return ["snapshots", "attempts", "markers"].map((s) => db?.get(s)?.size ?? 0);
    },
    persistedGeneration() {
      const db = databases.get("fte-event-attendance-v1");
      return (db?.get("meta")?.get(signOutGenerationKey) ??
        db?.get("markers")?.get(signOutGenerationKey)) as string | undefined;
    },
    hasMetaStore() {
      return databases.get("fte-event-attendance-v1")?.has("meta") ?? false;
    },
    entry(store: "snapshots" | "attempts" | "markers" | "meta", key: string) {
      return databases.get("fte-event-attendance-v1")?.get(store)?.get(key);
    },
  };
}

function createMemoryLocalStorage(initial: Record<string, string> = {}) {
  const entries = new Map<string, string>(Object.entries(initial));
  return {
    entries,
    storage: {
      getItem(key: string) {
        return entries.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        entries.set(key, value);
      },
      removeItem(key: string) {
        entries.delete(key);
      },
      clear() {
        entries.clear();
      },
    },
  };
}

function createQuotaLocalStorage(initial: Record<string, string> = {}) {
  const entries = new Map<string, string>(Object.entries(initial));
  return {
    entries,
    storage: {
      getItem(key: string) {
        return entries.get(key) ?? null;
      },
      setItem() {
        throw new DOMException("Storage quota exceeded", "QuotaExceededError");
      },
      removeItem(key: string) {
        entries.delete(key);
      },
      clear() {
        entries.clear();
      },
    },
  };
}

function makeSnapshot(
  deviceId = "device-b",
  studentName = "Private Student B",
  actor = "actor-1",
  code = "EV1",
): OfflineSnapshot {
  return {
    actor,
    code,
    deviceId,
    eventId: "event-1",
    title: "Synthetic Event",
    revision: 1,
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    preparedAt: new Date().toISOString(),
    sessions: [
      {
        id: "session-1",
        title: "AM In",
        opensAt: new Date(Date.now() - 60_000).toISOString(),
        closesAt: new Date(Date.now() + 3600_000).toISOString(),
      },
    ],
    registrations: [
      {
        id: "reg-b1",
        eventId: "event-1",
        passHash: "hash-b1",
        version: 1,
        createdAt: new Date().toISOString(),
        student: { studentId: "2026-B001", name: studentName },
      },
    ],
    recordedKeys: [],
  };
}

function makeAttempt(
  attemptId = "att-b1",
  preparedAt = new Date().toISOString(),
  actor = "actor-1",
  code = "EV1",
): QueuedAttempt {
  return {
    actor,
    code,
    eventId: "event-1",
    attemptId,
    sessionId: "session-1",
    registrationId: "reg-b1",
    passHash: "hash-b1",
    capturedAt: new Date().toISOString(),
    preparedAt,
    source: "scan",
  };
}

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    redirected: false,
    headers: {
      get: (name: string) => (name.toLowerCase() === "content-type" ? "application/json" : null),
    },
    json: async () => body,
  };
}

function makeEvent(): PublicAttendanceEvent & { revision: number } {
  const snapshot = makeSnapshot();
  return {
    id: snapshot.eventId,
    code: snapshot.code,
    title: snapshot.title,
    revision: 1,
    fields: ["name"],
    sessions: snapshot.sessions,
  } as unknown as PublicAttendanceEvent & { revision: number };
}

async function flushUi(rounds = 10) {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
  vi.unstubAllGlobals();
});

describe.each([
  { label: "standard v1 DB with meta store", legacyV1: false },
  { label: "legacy v1 DB without meta store", legacyV1: true },
])("offline storage recovery and revocation union ($label)", ({ legacyV1 }) => {
  it("fails closed when IndexedDB recovers after unavailable startup, across missing notifications and transient recovery, while preserving healthy online-only mode when storage stays unavailable", async () => {
    const db = createControllableIndexedDB({ legacyV1 });
    const { storage: quotaStorage } = createQuotaLocalStorage();
    db.setUnavailable("async");

    vi.stubGlobal("indexedDB", db.indexedDB);
    vi.stubGlobal("localStorage", quotaStorage);
    vi.stubGlobal("BroadcastChannel", undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true })),
    );

    // Tab A starts while IndexedDB open is unavailable and Web Locks stays usable.
    const winA = new EventTarget();
    vi.stubGlobal("window", winA);
    vi.resetModules();
    const modA = await import("@/components/admin/event-attendance/offline-store");
    const sessionA = modA.createScannerSession("adm-A");
    const invalidatedA = vi.fn();
    cleanups.push(sessionA.subscribe(invalidatedA));

    expect(await sessionA.initialize()).toBe(true);
    expect(sessionA.isCurrent()).toBe(true);
    expect(await sessionA.verify()).toBe(true);
    await expect(
      modA.readOfflineScope("actor-1", "EV1", sessionA.writeGuard()),
    ).rejects.toBeInstanceOf(modA.OfflineStorageUnavailable);
    expect(sessionA.isCurrent()).toBe(true);
    expect(await sessionA.verify()).toBe(true);
    expect(invalidatedA).not.toHaveBeenCalled();

    // IndexedDB recovers; peer revokes A without live notifications and saves B's private roster + pending evidence.
    db.setUnavailable(null);
    vi.stubGlobal("window", new EventTarget());
    vi.resetModules();
    const peerMod = await import("@/components/admin/event-attendance/offline-store");
    await expect(peerMod.signOutOffline(undefined, "adm-A")).resolves.toBeUndefined();

    const sessionB = peerMod.createScannerSession("adm-B");
    expect(await sessionB.initialize()).toBe(true);
    const devB = await peerMod.reserveOfflineScope("actor-1", "EV1", sessionB.writeGuard());
    const snapB = makeSnapshot(devB, "Private Student B");
    await peerMod.saveSnapshot(snapB, sessionB.writeGuard(), devB);
    expect(
      await peerMod.enqueueAttempt(
        makeAttempt("att-b1", snapB.preparedAt),
        sessionB.writeGuard(),
        devB,
      ),
    ).toBe("saved");

    // Stale Tab A must fail closed on verify, guarded reads, and guarded writes without touching B's data.
    vi.stubGlobal("window", winA);
    await expect(
      modA.readOfflineScope("actor-1", "EV1", sessionA.writeGuard()),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(sessionA.isCurrent()).toBe(false);
    expect(await sessionA.verify()).toBe(false);
    expect(invalidatedA).toHaveBeenCalledOnce();
    await expect(
      modA.queuedAttempts("actor-1", "EV1", sessionA.writeGuard()),
    ).rejects.toMatchObject({ name: "AbortError" });
    await expect(
      modA.saveSnapshot(makeSnapshot("dev-stale", "Stale A"), sessionA.writeGuard(), "dev-stale"),
    ).rejects.toMatchObject({ name: "AbortError" });

    // Direct verify() after an unguarded recovered read also fails closed even under transient recovery.
    db.setUnavailable("sync");
    vi.stubGlobal("window", new EventTarget());
    vi.resetModules();
    const modTransient = await import("@/components/admin/event-attendance/offline-store");
    const sessionTransient = modTransient.createScannerSession("adm-A");
    const invalidatedTransient = vi.fn();
    cleanups.push(sessionTransient.subscribe(invalidatedTransient));
    expect(await sessionTransient.initialize()).toBe(true);
    expect(await sessionTransient.verify()).toBe(true);

    // Allow exactly one IDB open (simulating transient recovery), then fail again before verify().
    db.allowNextOpensThenUnavailable(1, "async");
    await expect(modTransient.readOfflineScope("actor-1", "EV1")).resolves.toMatchObject({
      activeDeviceId: devB,
    });
    expect(sessionTransient.isCurrent()).toBe(false);
    expect(await sessionTransient.verify()).toBe(false);
    expect(invalidatedTransient).toHaveBeenCalledOnce();

    // Guarded read during a 1-open transient recovery never returns B's snapshot and permanently invalidates.
    db.setUnavailable("async");
    vi.resetModules();
    const modGuardedTransient = await import("@/components/admin/event-attendance/offline-store");
    const sessionGuarded = modGuardedTransient.createScannerSession("adm-A");
    const invalidatedGuarded = vi.fn();
    cleanups.push(sessionGuarded.subscribe(invalidatedGuarded));
    expect(await sessionGuarded.initialize()).toBe(true);
    db.allowNextOpensThenUnavailable(1, "async");
    await expect(
      modGuardedTransient.readOfflineScope("actor-1", "EV1", sessionGuarded.writeGuard()),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(sessionGuarded.isCurrent()).toBe(false);
    expect(await sessionGuarded.verify()).toBe(false);
    expect(invalidatedGuarded).toHaveBeenCalledOnce();

    // Untrusted recovery fails closed even when persisted IDB generation is still null (e.g. peer
    // signed out while IDB was down and A missed live channels, then IDB recovered for B).
    const emptyGenDb = createControllableIndexedDB({ legacyV1 });
    emptyGenDb.setUnavailable("async");
    vi.stubGlobal("indexedDB", emptyGenDb.indexedDB);
    vi.resetModules();
    const modNullGen = await import("@/components/admin/event-attendance/offline-store");
    const sessionNullGen = modNullGen.createScannerSession("adm-A");
    expect(await sessionNullGen.initialize()).toBe(true);
    emptyGenDb.setUnavailable(null);
    emptyGenDb.seed("snapshots", "actor-1:EV1", makeSnapshot("dev-null-b", "Null Gen Student B"));
    expect(await sessionNullGen.verify()).toBe(false);
    expect(sessionNullGen.isCurrent()).toBe(false);

    // Current valid session B still sees its intact private roster and pending evidence.
    db.setUnavailable(null);
    vi.stubGlobal("indexedDB", db.indexedDB);
    expect(await sessionB.verify()).toBe(true);
    const scopeB = await peerMod.readOfflineScope("actor-1", "EV1", sessionB.writeGuard());
    expect(scopeB.snapshot?.registrations[0]?.student.name).toBe("Private Student B");
    expect(scopeB.pendingCount).toBe(1);
    expect(db.hasMetaStore()).toBe(!legacyV1);
  });

  it("preserves bounded union of durable and live revocations when signing out B after A signed out with IndexedDB unavailable", async () => {
    const db = createControllableIndexedDB({ legacyV1 });
    const { storage: memStorage, entries: memEntries } = createMemoryLocalStorage();
    vi.stubGlobal("indexedDB", undefined);
    vi.stubGlobal("localStorage", memStorage);
    vi.stubGlobal("BroadcastChannel", undefined);
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true })),
    );

    // 1. Sign out A while IndexedDB is unavailable -> fallback stored in localStorage + live state.
    vi.resetModules();
    const mod1 = await import("@/components/admin/event-attendance/offline-store");
    await expect(mod1.signOutOffline(undefined, "adm-A")).resolves.toBeUndefined();
    expect(memStorage.getItem(signOutGenerationKey)).toContain("adm-A");

    // 2. Restore IndexedDB; valid session B opens, prepares roster, and saves pending evidence.
    vi.stubGlobal("indexedDB", db.indexedDB);
    vi.stubGlobal("window", new EventTarget());
    vi.resetModules();
    const modB = await import("@/components/admin/event-attendance/offline-store");
    const sessionB = modB.createScannerSession("adm-B");
    expect(await sessionB.initialize()).toBe(true);
    const devB = await modB.reserveOfflineScope("actor-1", "EV1", sessionB.writeGuard());
    const snapB = makeSnapshot(devB);
    await modB.saveSnapshot(snapB, sessionB.writeGuard(), devB);
    await modB.enqueueAttempt(
      makeAttempt("att-b-pending", snapB.preparedAt),
      sessionB.writeGuard(),
      devB,
    );

    // 3. Sign out B without discard confirmation protects pending evidence and preserves A's revocation.
    const pendingErr = await modB.signOutOffline(undefined, "adm-B").catch((e: unknown) => e);
    expect(pendingErr).toBeInstanceOf(modB.PendingOfflineEvidenceError);
    expect(db.counts().slice(0, 2)).toEqual([1, 1]);
    expect(await sessionB.verify()).toBe(true);
    expect(memStorage.getItem(signOutGenerationKey)).toContain("adm-A");

    // 4. Confirmed sign-out B atomically clears evidence and persists union {adm-A, adm-B}.
    await expect(
      modB.signOutOffline(pendingErr as PendingOfflineEvidenceError, "adm-B"),
    ).resolves.toBeUndefined();
    expect(db.counts().slice(0, 2)).toEqual([0, 0]);
    expect(db.persistedGeneration()).toContain("adm-A");
    expect(db.persistedGeneration()).toContain("adm-B");
    expect(memStorage.getItem(signOutGenerationKey)).toContain("adm-A");
    expect(memStorage.getItem(signOutGenerationKey)).toContain("adm-B");
    expect(db.hasMetaStore()).toBe(!legacyV1);

    // 5. Fresh module: A and B blocked, C succeeds (with both stores, IDB-only, and LS-only).
    vi.stubGlobal("window", new EventTarget());
    vi.resetModules();
    const freshBoth = await import("@/components/admin/event-attendance/offline-store");
    expect(await freshBoth.createScannerSession("adm-A").initialize()).toBe(false);
    expect(await freshBoth.createScannerSession("adm-B").initialize()).toBe(false);
    expect(await freshBoth.createScannerSession("adm-C").initialize()).toBe(true);

    // IDB-only (localStorage cleared)
    const savedLs = memStorage.getItem(signOutGenerationKey)!;
    memEntries.clear();
    vi.resetModules();
    const freshIdbOnly = await import("@/components/admin/event-attendance/offline-store");
    expect(await freshIdbOnly.createScannerSession("adm-A").initialize()).toBe(false);
    expect(await freshIdbOnly.createScannerSession("adm-B").initialize()).toBe(false);
    expect(await freshIdbOnly.createScannerSession("adm-C").initialize()).toBe(true);

    // localStorage-only (IDB unavailable again)
    memStorage.setItem(signOutGenerationKey, savedLs);
    vi.stubGlobal("indexedDB", undefined);
    vi.resetModules();
    const freshLsOnly = await import("@/components/admin/event-attendance/offline-store");
    expect(await freshLsOnly.createScannerSession("adm-A").initialize()).toBe(false);
    expect(await freshLsOnly.createScannerSession("adm-B").initialize()).toBe(false);
    expect(await freshLsOnly.createScannerSession("adm-C").initialize()).toBe(true);
  });

  it("preserves live in-memory fallback revocation when localStorage is quota-blocked during A sign-out and IDB recovers before B sign-out", async () => {
    const db = createControllableIndexedDB({ legacyV1 });
    const { storage: quotaStorage } = createQuotaLocalStorage();
    db.setUnavailable("async");
    vi.stubGlobal("indexedDB", db.indexedDB);
    vi.stubGlobal("localStorage", quotaStorage);
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true })),
    );

    vi.resetModules();
    const modSame = await import("@/components/admin/event-attendance/offline-store");
    // Under quota localStorage + BroadcastChannel available, A signs out while IDB is unavailable.
    await expect(modSame.signOutOffline(undefined, "adm-quota-A")).resolves.toBeUndefined();

    // Restore IDB (even swapping global object reference) and sign out B normally in same tab.
    db.setUnavailable(null);
    await expect(modSame.signOutOffline(undefined, "adm-quota-B")).resolves.toBeUndefined();

    // Fresh module (IDB-only): both A and B are blocked, C succeeds.
    vi.stubGlobal("window", new EventTarget());
    vi.resetModules();
    const fresh = await import("@/components/admin/event-attendance/offline-store");
    expect(await fresh.createScannerSession("adm-quota-A").initialize()).toBe(false);
    expect(await fresh.createScannerSession("adm-quota-B").initialize()).toBe(false);
    expect(await fresh.createScannerSession("adm-quota-C").initialize()).toBe(true);

    // Failed IDB write during B's sign-out preserves A's fallback revocation without revoking B.
    const NativeBroadcastChannel = globalThis.BroadcastChannel;
    const failWriteDb = createControllableIndexedDB({
      legacyV1,
      failWriteDb: "fte-event-attendance-v1",
    });
    const { storage: memStorage } = createMemoryLocalStorage();
    vi.stubGlobal("indexedDB", undefined);
    vi.stubGlobal("localStorage", memStorage);
    vi.stubGlobal("BroadcastChannel", undefined);
    vi.stubGlobal("window", new EventTarget());
    vi.resetModules();
    const modFail = await import("@/components/admin/event-attendance/offline-store");
    await expect(modFail.signOutOffline(undefined, "adm-keep-A")).resolves.toBeUndefined();

    vi.stubGlobal("indexedDB", failWriteDb.indexedDB);
    await expect(modFail.signOutOffline(undefined, "adm-fail-B")).rejects.toMatchObject({
      name: "QuotaExceededError",
    });
    vi.resetModules();
    const freshAfterFail = await import("@/components/admin/event-attendance/offline-store");
    expect(await freshAfterFail.createScannerSession("adm-keep-A").initialize()).toBe(false);
    expect(await freshAfterFail.createScannerSession("adm-fail-B").initialize()).toBe(true);

    // Peer tab receiving A's revocation via BroadcastChannel while IDB is unavailable & localStorage
    // is quota-blocked preserves A when IDB recovers and the peer tab signs out B normally.
    const peerDb = createControllableIndexedDB({ legacyV1 });
    const { storage: peerQuotaStorage } = createQuotaLocalStorage();
    peerDb.setUnavailable("async");
    vi.stubGlobal("indexedDB", peerDb.indexedDB);
    vi.stubGlobal("localStorage", peerQuotaStorage);
    vi.stubGlobal("BroadcastChannel", NativeBroadcastChannel);
    vi.stubGlobal("window", new EventTarget());
    vi.resetModules();
    const tab2Mod = await import("@/components/admin/event-attendance/offline-store");
    const tab2Session = tab2Mod.createScannerSession("adm-bc-B");
    const tab2Invalidated = Promise.withResolvers<void>();
    cleanups.push(tab2Session.subscribe(() => tab2Invalidated.resolve()));
    expect(await tab2Session.initialize()).toBe(true);

    vi.stubGlobal("window", new EventTarget());
    vi.resetModules();
    const tab1Mod = await import("@/components/admin/event-attendance/offline-store");
    await expect(tab1Mod.signOutOffline(undefined, "adm-bc-A")).resolves.toBeUndefined();
    await tab2Invalidated.promise;

    peerDb.setUnavailable(null);
    vi.stubGlobal("window", new EventTarget());
    await expect(tab2Mod.signOutOffline(undefined, "adm-bc-B")).resolves.toBeUndefined();

    vi.resetModules();
    const freshBc = await import("@/components/admin/event-attendance/offline-store");
    expect(await freshBc.createScannerSession("adm-bc-A").initialize()).toBe(false);
    expect(await freshBc.createScannerSession("adm-bc-B").initialize()).toBe(false);
    expect(await freshBc.createScannerSession("adm-bc-C").initialize()).toBe(true);
  });

  it("enforces bounded 256-entry union without letting quota-stuck localStorage evict newer IDB revocations or dropping fallback revocations", async () => {
    const db = createControllableIndexedDB({ legacyV1 });
    const { storage: memStorage } = createMemoryLocalStorage();
    const genStore = legacyV1 ? "markers" : "meta";
    vi.stubGlobal("indexedDB", db.indexedDB);
    vi.stubGlobal("localStorage", memStorage);
    vi.stubGlobal("BroadcastChannel", undefined);
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true })),
    );

    // Case 1: IDB has 256 old revocations [old-1..old-256], localStorage recorded newer adm-A while IDB was down.
    const old256 = Array.from({ length: 256 }, (_, i) => `old-${i + 1}`);
    const lsWithA = [...old256.slice(1), "adm-fallback-A"];
    db.seed(
      genStore,
      signOutGenerationKey,
      `fte-signout-v2:${JSON.stringify({ g: "g1", r: old256 })}`,
    );
    memStorage.setItem(
      signOutGenerationKey,
      `fte-signout-v2:${JSON.stringify({ g: "g2", r: lsWithA })}`,
    );

    vi.resetModules();
    const mod1 = await import("@/components/admin/event-attendance/offline-store");
    await expect(mod1.signOutOffline(undefined, "adm-B")).resolves.toBeUndefined();
    const parsed1 = JSON.parse(db.persistedGeneration()!.slice("fte-signout-v2:".length)) as {
      r: string[];
    };
    expect(parsed1.r).toHaveLength(256);
    expect(parsed1.r).toContain("adm-fallback-A");
    expect(parsed1.r).toContain("adm-B");
    expect(parsed1.r).not.toContain("old-1");

    // Case 2: Quota-stuck localStorage holds ancient [st-1..st-10], IDB holds newer [st-5..st-260].
    const idbNewer = Array.from({ length: 256 }, (_, i) => `st-${i + 5}`);
    const lsStuck = Array.from({ length: 10 }, (_, i) => `st-${i + 1}`);
    db.seed(
      genStore,
      signOutGenerationKey,
      `fte-signout-v2:${JSON.stringify({ g: "g3", r: idbNewer })}`,
    );
    memStorage.setItem(
      signOutGenerationKey,
      `fte-signout-v2:${JSON.stringify({ g: "g0", r: lsStuck })}`,
    );

    vi.resetModules();
    const mod2 = await import("@/components/admin/event-attendance/offline-store");
    await expect(mod2.signOutOffline(undefined, "st-261")).resolves.toBeUndefined();
    const parsed2 = JSON.parse(db.persistedGeneration()!.slice("fte-signout-v2:".length)) as {
      r: string[];
    };
    expect(parsed2.r).toHaveLength(256);
    expect(parsed2.r).toContain("st-261");
    expect(parsed2.r).toContain("st-6");
    expect(parsed2.r).not.toContain("st-1");
    expect(parsed2.r).not.toContain("st-4");
  });
});

describe.skipIf(!jsdomModule)("mounted EventScanner untrusted IndexedDB recovery", () => {
  let dom: { window: Window & typeof globalThis };
  let root: Root | null = null;
  let container: HTMLDivElement;
  let createRoot: typeof import("react-dom/client").createRoot;

  function installDomGlobals() {
    for (const key of [
      "window",
      "self",
      "document",
      "navigator",
      "HTMLElement",
      "HTMLInputElement",
      "HTMLTextAreaElement",
      "HTMLDialogElement",
      "Element",
      "Node",
      "Event",
      "MouseEvent",
      "KeyboardEvent",
      "StorageEvent",
    ] as const) {
      vi.stubGlobal(key, key === "window" || key === "self" ? dom.window : dom.window[key]);
    }
    vi.stubGlobal("getComputedStyle", dom.window.getComputedStyle.bind(dom.window));
    vi.stubGlobal("MediaStream", class MediaStream {});
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    Object.defineProperty(dom.window.navigator, "onLine", { configurable: true, value: true });
    Object.defineProperty(dom.window.document, "hidden", { configurable: true, value: false });
  }

  beforeAll(async () => {
    const { JSDOM } = (await import(/* @vite-ignore */ jsdomModule!)) as {
      JSDOM: new (html: string, options: { url: string }) => typeof dom;
    };
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://synthetic.invalid/admin/event-attendance/EV1/scan",
    });
    dom.window.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    dom.window.HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new dom.window.Event("close"));
    };
    dom.window.matchMedia = () =>
      ({
        matches: true,
        media: "",
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList;
    installDomGlobals();
    ({ createRoot } = await import("react-dom/client"));
  });

  beforeEach(() => {
    installDomGlobals();
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => root!.unmount());
      root = null;
    }
    container?.remove();
  });

  afterAll(() => {
    dom.window.close();
  });

  function button(label: string) {
    const found = Array.from(container.querySelectorAll("button")).find((node) => {
      const copy = node.cloneNode(true) as HTMLButtonElement;
      copy.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove());
      return copy.textContent?.trim() === label;
    });
    if (!found) throw new Error(`Missing button: ${label}`);
    return found;
  }

  it.each([
    { label: "standard v1 DB with meta store", legacyV1: false },
    { label: "legacy v1 DB without meta store", legacyV1: true },
  ])(
    "preserves online-only scanning while IndexedDB stays unavailable, then fails closed without displaying, syncing, or writing recovered same-actor roster ($label)",
    async ({ legacyV1 }) => {
      const db = createControllableIndexedDB({ legacyV1 });
      const { storage: quotaStorage } = createQuotaLocalStorage();
      db.setUnavailable("async");
      vi.stubGlobal("indexedDB", db.indexedDB);
      vi.stubGlobal("localStorage", quotaStorage);
      vi.stubGlobal("BroadcastChannel", undefined);

      const postActions: string[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: { body?: string }) => {
          if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
          if (url.includes("&q=")) {
            return jsonResponse({
              registrations: [
                {
                  id: "reg-online-1",
                  eventId: "event-1",
                  passHash: "hash-o1",
                  version: 1,
                  createdAt: new Date().toISOString(),
                  student: { studentId: "2026-O001", name: "Online Student A" },
                },
              ],
            });
          }
          const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
          if (payload.action) postActions.push(payload.action);
          if (payload.action === "scan") {
            return jsonResponse({
              duplicate: false,
              record: {
                id: "rec-1",
                sessionId: "session-1",
                checkedAt: new Date().toISOString(),
                source: "typed",
                student: { studentId: "2026-O001", name: "Online Student A" },
              },
            });
          }
          return jsonResponse({ acks: [] as SyncAck[], ok: true });
        }),
      );

      vi.resetModules();
      const { EventScanner } = await import("@/components/admin/event-attendance/event-scanner");
      root = createRoot(container);
      await act(async () => {
        root!.render(
          createElement(EventScanner, {
            event: makeEvent(),
            actor: "actor-1",
            admissionId: "adm-A",
          }),
        );
      });
      await flushUi();

      // Healthy online-only mode while storage stays unavailable.
      expect(container.textContent).not.toContain(
        "Scanner session ended or could not be verified.",
      );
      expect(container.textContent).toContain("Offline storage is unavailable.");
      await act(async () => {
        button("Find student").click();
      });
      await flushUi();
      const input = container.querySelector<HTMLInputElement>("#ea-student-search")!;
      const setVal = Object.getOwnPropertyDescriptor(
        dom.window.HTMLInputElement.prototype,
        "value",
      )!.set!;
      await act(async () => {
        setVal.call(input, "Online");
        input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      });
      await act(async () => {
        button("Search registrations").click();
      });
      await flushUi();
      expect(container.textContent).toContain("Online Student A");
      await act(async () => {
        button("Record 2026-O001").click();
      });
      await flushUi();
      expect(container.textContent).toContain("Recorded");
      expect(postActions).toEqual(["scan"]);

      // Peer revokes A and saves B's private roster + queued attempt after IDB recovers.
      db.setUnavailable(null);
      const scannerWindow = window;
      vi.stubGlobal("window", new dom.window.EventTarget());
      vi.resetModules();
      const peerStore = await import("@/components/admin/event-attendance/offline-store");
      try {
        await peerStore.signOutOffline(undefined, "adm-A");
        const sessionB = peerStore.createScannerSession("adm-B");
        expect(await sessionB.initialize()).toBe(true);
        const devB = await peerStore.reserveOfflineScope("actor-1", "EV1", sessionB.writeGuard());
        const snapB = makeSnapshot(devB, "Private Student B");
        await peerStore.saveSnapshot(snapB, sessionB.writeGuard(), devB);
        await peerStore.enqueueAttempt(
          makeAttempt("att-b-secret", snapB.preparedAt),
          sessionB.writeGuard(),
          devB,
        );
      } finally {
        vi.stubGlobal("window", scannerWindow);
      }

      // Transient recovery during offline event (reconcileScope only, no checkGeneration):
      // stale Tab A must fail closed on the guarded scope read with zero leak, sync, or write.
      db.allowNextOpensThenUnavailable(1, "async");
      Object.defineProperty(dom.window.navigator, "onLine", { configurable: true, value: false });
      await act(async () => {
        dom.window.dispatchEvent(new dom.window.Event("offline"));
      });
      await flushUi();

      expect(container.textContent).toContain("Scanner session ended or could not be verified.");
      expect(button("Reload scanner").disabled).toBe(false);
      expect(container.textContent).not.toContain("Private Student B");
      expect(container.textContent).not.toContain("Saved on this phone: 1");
      expect(postActions).toEqual(["scan"]);

      // B's durable data remains untouched in IDB and a current valid session B loads it cleanly.
      db.setUnavailable(null);
      expect(db.counts().slice(0, 2)).toEqual([1, 1]);
      expect(
        (db.entry("snapshots", "actor-1:EV1") as OfflineSnapshot).registrations[0]?.student.name,
      ).toBe("Private Student B");
      expect(db.hasMetaStore()).toBe(!legacyV1);

      await act(async () => root!.unmount());
      root = null;
      Object.defineProperty(dom.window.navigator, "onLine", { configurable: true, value: true });
      vi.resetModules();
      const { EventScanner: ValidScanner } = await import(
        "@/components/admin/event-attendance/event-scanner"
      );
      root = createRoot(container);
      await act(async () => {
        root!.render(
          createElement(ValidScanner, {
            event: makeEvent(),
            actor: "actor-1",
            admissionId: "adm-B",
          }),
        );
      });
      await flushUi();
      expect(container.textContent).not.toContain(
        "Scanner session ended or could not be verified.",
      );
      expect(container.textContent).toContain("Saved on this phone: 1 · Needs review: 0");
    },
  );
});
