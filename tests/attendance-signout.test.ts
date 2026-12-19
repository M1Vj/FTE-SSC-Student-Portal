import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicAttendanceEvent } from "@/domain/event-attendance";
import type { OfflineSnapshot, SyncAck } from "@/domain/event-pass";
import {
  PendingOfflineEvidenceError,
  clearOffline,
  createScannerSession,
  enqueueAttempt,
  queuedAttempts,
  saveSnapshot,
  signOutGenerationKey,
  signOutInvalidatedEvent,
  signOutOffline,
  type QueuedAttempt,
} from "@/components/admin/event-attendance/offline-store";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/admin/event-attendance/EV1/scan",
}));

const jsdomModule = process.env.FTE_JSDOM_MODULE;

type FakeDbOptions = {
  failWriteDb?: string;
  writeError?: () => Error;
  failGetAllDb?: string;
  getAllError?: () => Error;
  legacyV1?: boolean;
};

function createFakeIndexedDB(options: FakeDbOptions = {}) {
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

  const snapshotDb = (name: string) => {
    const stores = databases.get(name);
    if (!stores) return new Map<string, Map<string, unknown>>();
    return new Map(
      [...stores.entries()].map(([storeName, entries]) => [storeName, new Map(entries)]),
    );
  };

  const indexedDB = {
    open(name: string) {
      const request: {
        result?: unknown;
        error?: unknown;
        onupgradeneeded?: () => void;
        onsuccess?: () => void;
        onerror?: () => void;
      } = {};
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
          transaction(_storeNames: string[] | string, mode: IDBTransactionMode = "readonly") {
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
                const map = stores.get(storeName)!;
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
                      if (options.failGetAllDb === name && storeName === "attempts") {
                        tx.error =
                          options.getAllError?.() ??
                          new DOMException("Transaction aborted", "AbortError");
                        aborted = true;
                        settled = true;
                        if (before) databases.set(name, before);
                        tx.onerror?.();
                        return;
                      }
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
                    const req: { onsuccess?: () => void; onerror?: () => void } = {};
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

  const counts = (dbName = "fte-event-attendance-v1") => {
    const stores = databases.get(dbName);
    return ["snapshots", "attempts", "markers"].map((s) => stores?.get(s)?.size ?? 0);
  };

  const persistedGeneration = () => {
    const stores = databases.get("fte-event-attendance-v1");
    return (stores?.get("meta")?.get(signOutGenerationKey) ??
      stores?.get("markers")?.get(signOutGenerationKey)) as string | undefined;
  };

  const entry = (storeName: "snapshots" | "attempts" | "markers", key: string) =>
    databases.get("fte-event-attendance-v1")?.get(storeName)?.get(key);

  const seed = (storeName: "snapshots" | "attempts" | "markers", key: string, value: unknown) => {
    let db = databases.get("fte-event-attendance-v1");
    if (!db) {
      db = new Map([
        ["snapshots", new Map()],
        ["attempts", new Map()],
        ["markers", new Map()],
        ...(options.legacyV1 ? [] : [["meta", new Map()] as const]),
      ]);
      databases.set("fte-event-attendance-v1", db);
    }
    db.get(storeName)!.set(key, value);
  };

  const databaseNames = () => [...databases.keys()];

  return { indexedDB, counts, persistedGeneration, entry, seed, databaseNames };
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

function makeSnapshot(actor = "actor-1", code = "EV1"): OfflineSnapshot {
  return {
    actor,
    code,
    deviceId: "device-1",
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
        id: "reg-1",
        eventId: "event-1",
        passHash: "hash-1",
        version: 1,
        createdAt: new Date().toISOString(),
        student: { studentId: "S-1", name: "Student One" },
      },
    ],
    recordedKeys: [],
  };
}

function makeAttempt(attemptId = "attempt-1", actor = "actor-1", code = "EV1"): QueuedAttempt {
  return {
    actor,
    code,
    eventId: "event-1",
    attemptId,
    sessionId: "session-1",
    registrationId: "reg-1",
    passHash: "hash-1",
    capturedAt: new Date().toISOString(),
    preparedAt: new Date().toISOString(),
    source: "scan",
  };
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
  vi.unstubAllGlobals();
});

it.each(["sync", "async"])(
  "Given %s IndexedDB open failure, sign-out remains available",
  async (mode) => {
    const open = vi.fn(() => {
      if (mode === "sync") throw new DOMException("Storage blocked", "SecurityError");
      const request = {
        error: new DOMException("Storage unavailable", "UnknownError"),
        onerror: undefined as (() => void) | undefined,
      };
      queueMicrotask(() => request.onerror?.());
      return request;
    });
    vi.stubGlobal("indexedDB", { open });
    const setItem = vi.fn();
    vi.stubGlobal("localStorage", { setItem });
    const window = new EventTarget();
    vi.stubGlobal("window", window);
    const invalidated = vi.fn();
    window.addEventListener(signOutInvalidatedEvent, invalidated);
    await expect(signOutOffline()).resolves.toBeUndefined();
    expect(setItem).toHaveBeenCalledWith(signOutGenerationKey, expect.any(String));
    expect(invalidated).toHaveBeenCalledOnce();
  },
);

it("allows sign-out when the browser denies access to all storage", async () => {
  vi.stubGlobal("indexedDB", undefined);
  vi.stubGlobal("BroadcastChannel", undefined);
  vi.stubGlobal("localStorage", {
    setItem() {
      throw new DOMException("Storage blocked", "SecurityError");
    },
  });
  const window = new EventTarget();
  vi.stubGlobal("window", window);
  const invalidated = vi.fn();
  window.addEventListener(signOutInvalidatedEvent, invalidated);
  await expect(signOutOffline()).resolves.toBeUndefined();
  expect(invalidated).toHaveBeenCalledOnce();
});

it("handles first-use localStorage QuotaExceededError without dropping unrelated storage and invalidates same-tab and peer scanners", async () => {
  const { indexedDB, counts, persistedGeneration } = createFakeIndexedDB();
  const { entries, storage } = createQuotaLocalStorage({ "unrelated-app-key": "keep-me" });
  vi.stubGlobal("indexedDB", indexedDB);
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true })),
  );

  // Separate module instance simulates a peer tab with its own window and module state.
  const peerWindow = new EventTarget();
  vi.stubGlobal("window", peerWindow);
  vi.resetModules();
  const peerModule = await import("@/components/admin/event-attendance/offline-store");
  const peerSession = peerModule.createScannerSession();
  const peerInvalidated = Promise.withResolvers<void>();
  const peerCalls = vi.fn(() => peerInvalidated.resolve());
  cleanups.push(peerSession.subscribe(peerCalls));
  expect(await peerSession.initialize()).toBe(true);
  await peerModule.saveSnapshot(makeSnapshot(), peerSession.writeGuard());
  expect(counts()).toEqual([1, 0, 0]);

  const signOutWindow = new EventTarget();
  vi.stubGlobal("window", signOutWindow);
  const sameTabSession = createScannerSession();
  const sameTabCalls = vi.fn();
  cleanups.push(sameTabSession.subscribe(sameTabCalls));
  expect(await sameTabSession.initialize()).toBe(true);

  await expect(signOutOffline()).resolves.toBeUndefined();
  await peerInvalidated.promise;

  expect(counts()).toEqual([0, 0, 0]);
  expect(entries.get("unrelated-app-key")).toBe("keep-me");
  expect(entries.has(signOutGenerationKey)).toBe(false);
  expect(persistedGeneration()).toEqual(expect.any(String));
  expect(sameTabCalls).toHaveBeenCalledOnce();
  expect(peerCalls).toHaveBeenCalledOnce();
  expect(sameTabSession.isCurrent()).toBe(false);
  expect(peerSession.isCurrent()).toBe(false);
  await expect(
    peerModule.saveSnapshot(makeSnapshot(), peerSession.writeGuard()),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(counts()).toEqual([0, 0, 0]);
});

it("invalidates peer scanners and blocks delayed writes across repeat sign-outs under persistent localStorage quota", async () => {
  const { indexedDB, counts, persistedGeneration } = createFakeIndexedDB();
  const { entries, storage } = createQuotaLocalStorage({ "unrelated-key": "preserved" });
  vi.stubGlobal("indexedDB", indexedDB);
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true })),
  );

  // First sign-out under quota establishes durable generation 1.
  vi.stubGlobal("window", new EventTarget());
  await expect(signOutOffline()).resolves.toBeUndefined();
  const generation1 = persistedGeneration();
  expect(generation1).toEqual(expect.any(String));

  // New peer scanner tab opens after first sign-out while localStorage is still at quota.
  const peerWindow = new EventTarget();
  vi.stubGlobal("window", peerWindow);
  vi.resetModules();
  const peerModule = await import("@/components/admin/event-attendance/offline-store");
  const peerSession = peerModule.createScannerSession();
  const peerInvalidated = Promise.withResolvers<void>();
  const peerCalls = vi.fn(() => peerInvalidated.resolve());
  cleanups.push(peerSession.subscribe(peerCalls));
  expect(await peerSession.initialize()).toBe(true);
  await peerModule.saveSnapshot(makeSnapshot(), peerSession.writeGuard());
  expect(counts()).toEqual([1, 0, 0]);

  // Second sign-out under quota must advance durable generation and invalidate the second session.
  vi.stubGlobal("window", new EventTarget());
  await expect(signOutOffline()).resolves.toBeUndefined();
  await peerInvalidated.promise;
  const generation2 = persistedGeneration();

  expect(generation2).toEqual(expect.any(String));
  expect(generation2).not.toBe(generation1);
  expect(counts()).toEqual([0, 0, 0]);
  expect(entries.get("unrelated-key")).toBe("preserved");
  expect(peerCalls).toHaveBeenCalledOnce();
  expect(await peerSession.verify()).toBe(false);
  await expect(
    peerModule.enqueueAttempt(makeAttempt("late-attempt"), peerSession.writeGuard()),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(counts()).toEqual([0, 0, 0]);
});

it("preserves pending evidence and keeps scanners active on sign-out cancel, then clears on explicit discard even under quota", async () => {
  const { indexedDB, counts, persistedGeneration } = createFakeIndexedDB();
  const { entries, storage } = createQuotaLocalStorage({ "unrelated-data": "stay" });
  vi.stubGlobal("indexedDB", indexedDB);
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true })),
  );

  const peerWindow = new EventTarget();
  vi.stubGlobal("window", peerWindow);
  vi.resetModules();
  const peerModule = await import("@/components/admin/event-attendance/offline-store");
  const peerSession = peerModule.createScannerSession();
  const peerInvalidated = Promise.withResolvers<void>();
  const peerCalls = vi.fn(() => peerInvalidated.resolve());
  cleanups.push(peerSession.subscribe(peerCalls));
  expect(await peerSession.initialize()).toBe(true);

  await peerModule.saveSnapshot(makeSnapshot(), peerSession.writeGuard());
  await expect(
    peerModule.enqueueAttempt(makeAttempt("pending-1"), peerSession.writeGuard()),
  ).resolves.toBe("saved");
  expect(counts()).toEqual([1, 1, 1]);

  // First attempt without discard (operator cancels): evidence and sessions stay intact.
  const signOutWindow = new EventTarget();
  vi.stubGlobal("window", signOutWindow);
  const sameTabInvalidated = vi.fn();
  signOutWindow.addEventListener(signOutInvalidatedEvent, sameTabInvalidated);
  const pendingError = await signOutOffline().catch((error: unknown) => error);
  expect(pendingError).toBeInstanceOf(PendingOfflineEvidenceError);
  expect((pendingError as Error).message).toMatch(/Pending or review evidence/);
  expect(counts()).toEqual([1, 1, 1]);
  expect((await queuedAttempts("actor-1", "EV1")).map((a) => a.attemptId)).toEqual(["pending-1"]);
  expect(persistedGeneration()).toBeUndefined();
  expect(sameTabInvalidated).not.toHaveBeenCalled();
  expect(peerCalls).not.toHaveBeenCalled();
  expect(await peerSession.verify()).toBe(true);

  // Explicit operator discard succeeds even when localStorage throws QuotaExceededError.
  await expect(
    signOutOffline(pendingError as PendingOfflineEvidenceError),
  ).resolves.toBeUndefined();
  await peerInvalidated.promise;
  expect(counts()).toEqual([0, 0, 0]);
  expect(entries.get("unrelated-data")).toBe("stay");
  expect(persistedGeneration()).toEqual(expect.any(String));
  expect(sameTabInvalidated).toHaveBeenCalledOnce();
  expect(peerCalls).toHaveBeenCalledOnce();
  expect(peerSession.isCurrent()).toBe(false);
});

it("invalidates peer tabs via BroadcastChannel when IndexedDB is unavailable and localStorage hits quota", async () => {
  const { storage } = createQuotaLocalStorage();
  vi.stubGlobal("indexedDB", undefined);
  vi.stubGlobal("localStorage", storage);

  const peerWindow = new EventTarget();
  vi.stubGlobal("window", peerWindow);
  vi.resetModules();
  const peerModule = await import("@/components/admin/event-attendance/offline-store");
  const peerSession = peerModule.createScannerSession();
  const peerInvalidated = Promise.withResolvers<void>();
  const peerCalls = vi.fn(() => peerInvalidated.resolve());
  cleanups.push(peerSession.subscribe(peerCalls));
  expect(await peerSession.initialize()).toBe(true);

  const signOutWindow = new EventTarget();
  vi.stubGlobal("window", signOutWindow);
  const sameTabInvalidated = vi.fn();
  signOutWindow.addEventListener(signOutInvalidatedEvent, sameTabInvalidated);

  await expect(signOutOffline()).resolves.toBeUndefined();
  await peerInvalidated.promise;
  expect(sameTabInvalidated).toHaveBeenCalledOnce();
  expect(peerCalls).toHaveBeenCalledOnce();
  expect(peerSession.isCurrent()).toBe(false);
});

it("never silently swallows QuotaExceededError when no cross-tab invalidation channel can succeed", async () => {
  const { storage } = createQuotaLocalStorage();
  vi.stubGlobal("indexedDB", undefined);
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("BroadcastChannel", undefined);
  vi.stubGlobal("window", new EventTarget());

  await expect(signOutOffline()).rejects.toMatchObject({ name: "QuotaExceededError" });
});

it("fails closed if neither IndexedDB metadata nor localStorage can persist durable generation", async () => {
  const db = createFakeIndexedDB({
    failWriteDb: "fte-event-attendance-v1",
  });
  db.seed("snapshots", "actor-1:EV1", makeSnapshot());
  const { storage } = createQuotaLocalStorage();
  const win = new EventTarget();
  const invalidated = vi.fn();
  win.addEventListener(signOutInvalidatedEvent, invalidated);
  vi.stubGlobal("indexedDB", db.indexedDB);
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("window", win);

  const session = createScannerSession();
  expect(await session.initialize()).toBe(true);

  await expect(signOutOffline()).rejects.toMatchObject({ name: "QuotaExceededError" });
  expect(db.counts()).toEqual([1, 0, 0]);
  expect(db.persistedGeneration()).toBeUndefined();
  expect(invalidated).not.toHaveBeenCalled();
  expect(session.isCurrent()).toBe(true);
  expect(await session.verify()).toBe(true);
});

it("detects peer sign-out through durable IndexedDB generation even when BroadcastChannel and localStorage are unavailable", async () => {
  const { indexedDB, counts } = createFakeIndexedDB();
  const { storage } = createQuotaLocalStorage();
  vi.stubGlobal("indexedDB", indexedDB);
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("BroadcastChannel", undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true })),
  );

  const peerWindow = new EventTarget();
  vi.stubGlobal("window", peerWindow);
  vi.resetModules();
  const peerModule = await import("@/components/admin/event-attendance/offline-store");
  const peerSession = peerModule.createScannerSession();
  const peerCalls = vi.fn();
  cleanups.push(peerSession.subscribe(peerCalls));
  expect(await peerSession.initialize()).toBe(true);
  await peerModule.saveSnapshot(makeSnapshot(), peerSession.writeGuard());

  vi.stubGlobal("window", new EventTarget());
  await expect(signOutOffline()).resolves.toBeUndefined();
  expect(counts()).toEqual([0, 0, 0]);

  // Peer tab missed BroadcastChannel and storage events; verify() checks durable IndexedDB state.
  expect(await peerSession.verify()).toBe(false);
  expect(peerCalls).toHaveBeenCalledOnce();
});

it.each([
  { label: "standard v1 DB with meta store", legacyV1: false },
  { label: "legacy pre-existing v1 DB without meta store", legacyV1: true },
])(
  "atomically verifies durable generation for deferred peer saveSnapshot and enqueueAttempt without Web Locks, writable storage, or BroadcastChannel ($label)",
  async ({ legacyV1 }) => {
    const db = createFakeIndexedDB({ legacyV1 });
    let openGate: Promise<void> | null = null;
    let onOpenGateHit: (() => void) | null = null;
    const gatedIndexedDB = {
      open(name: string) {
        if (name === "fte-event-attendance-v1" && openGate) {
          const gate = openGate;
          const hit = onOpenGateHit;
          openGate = null;
          onOpenGateHit = null;
          hit?.();
          const request: {
            result?: unknown;
            error?: unknown;
            onupgradeneeded?: () => void;
            onsuccess?: () => void;
            onerror?: () => void;
          } = {};
          void gate.then(() => {
            const inner = db.indexedDB.open(name);
            inner.onupgradeneeded = () => {
              request.result = inner.result;
              request.onupgradeneeded?.();
            };
            inner.onsuccess = () => {
              request.result = inner.result;
              request.onsuccess?.();
            };
            inner.onerror = () => {
              request.error = inner.error;
              request.onerror?.();
            };
          });
          return request;
        }
        return db.indexedDB.open(name);
      },
    };

    vi.stubGlobal("indexedDB", gatedIndexedDB);
    vi.stubGlobal("localStorage", createQuotaLocalStorage().storage);
    vi.stubGlobal("BroadcastChannel", undefined);
    vi.stubGlobal("navigator", {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true })),
    );

    // Held G0 saveSnapshot races with sign-out + fresh G1 saveSnapshot.
    vi.stubGlobal("window", new EventTarget());
    vi.resetModules();
    const peerSaveMod = await import("@/components/admin/event-attendance/offline-store");
    const peerSaveSession = peerSaveMod.createScannerSession();
    const peerSaveInvalidated = vi.fn();
    cleanups.push(peerSaveSession.subscribe(peerSaveInvalidated));
    expect(await peerSaveSession.initialize()).toBe(true);

    const saveGate = Promise.withResolvers<void>();
    const saveHit = Promise.withResolvers<void>();
    openGate = saveGate.promise;
    onOpenGateHit = () => saveHit.resolve();
    const heldSave = peerSaveMod.saveSnapshot(
      { ...makeSnapshot(), revision: 1 },
      peerSaveSession.writeGuard(),
    );
    await saveHit.promise;

    vi.stubGlobal("window", new EventTarget());
    await expect(signOutOffline()).resolves.toBeUndefined();
    // Roster (snapshots) and attempts counts are never polluted; fresh v1 DB also leaves markers at 0.
    expect(db.counts().slice(0, 2)).toEqual([0, 0]);
    if (!legacyV1) expect(db.counts()).toEqual([0, 0, 0]);

    const g1Session = createScannerSession();
    expect(await g1Session.initialize()).toBe(true);
    await expect(
      saveSnapshot({ ...makeSnapshot(), revision: 2 }, g1Session.writeGuard()),
    ).resolves.toBeUndefined();
    expect((db.entry("snapshots", "actor-1:EV1") as OfflineSnapshot).revision).toBe(2);

    saveGate.resolve();
    await expect(heldSave).rejects.toMatchObject({ name: "AbortError" });
    expect(peerSaveInvalidated).toHaveBeenCalledOnce();
    expect(peerSaveSession.isCurrent()).toBe(false);
    expect((db.entry("snapshots", "actor-1:EV1") as OfflineSnapshot).revision).toBe(2);
    expect(db.counts().slice(0, 2)).toEqual([1, 0]);
    const gen1 = db.persistedGeneration();
    expect(gen1).toEqual(expect.any(String));
    expect(db.databaseNames()).toEqual(["fte-event-attendance-v1"]);

    // Held G1 enqueueAttempt races with second sign-out + fresh G2 enqueueAttempt.
    vi.stubGlobal("window", new EventTarget());
    vi.resetModules();
    const peerQueueMod = await import("@/components/admin/event-attendance/offline-store");
    const peerQueueSession = peerQueueMod.createScannerSession();
    const peerQueueInvalidated = vi.fn();
    cleanups.push(peerQueueSession.subscribe(peerQueueInvalidated));
    expect(await peerQueueSession.initialize()).toBe(true);

    const queueGate = Promise.withResolvers<void>();
    const queueHit = Promise.withResolvers<void>();
    openGate = queueGate.promise;
    onOpenGateHit = () => queueHit.resolve();
    const heldEnqueue = peerQueueMod.enqueueAttempt(
      makeAttempt("held-g1-attempt"),
      peerQueueSession.writeGuard(),
    );
    await queueHit.promise;

    vi.stubGlobal("window", new EventTarget());
    await expect(signOutOffline()).resolves.toBeUndefined();
    expect(db.counts().slice(0, 2)).toEqual([0, 0]);
    if (!legacyV1) expect(db.counts()).toEqual([0, 0, 0]);

    const g2Session = createScannerSession();
    expect(await g2Session.initialize()).toBe(true);
    await expect(
      enqueueAttempt(
        { ...makeAttempt("fresh-g2-attempt"), registrationId: "reg-2" },
        g2Session.writeGuard(),
      ),
    ).resolves.toBe("saved");

    queueGate.resolve();
    await expect(heldEnqueue).rejects.toMatchObject({ name: "AbortError" });
    expect(peerQueueInvalidated).toHaveBeenCalledOnce();
    expect(peerQueueSession.isCurrent()).toBe(false);
    expect(db.counts().slice(0, 2)).toEqual([0, 1]);
    expect((await queuedAttempts("actor-1", "EV1")).map((a) => a.attemptId)).toEqual([
      "fresh-g2-attempt",
    ]);
    const gen2 = db.persistedGeneration();
    expect(gen2).toEqual(expect.any(String));
    expect(gen2).not.toBe(gen1);
    expect(db.databaseNames()).toEqual(["fte-event-attendance-v1"]);
  },
);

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

describe("PendingOfflineEvidenceError classification", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true })),
    );
  });

  it("throws PendingOfflineEvidenceError only on real pending or needs-review aborts", async () => {
    const db = createFakeIndexedDB();
    db.seed("snapshots", "actor-1:EV1", makeSnapshot());
    db.seed("attempts", "pending-1", makeAttempt("pending-1"));
    db.seed("markers", "actor-1:EV1:session-1:reg-1", {
      state: "queued",
      attemptId: "pending-1",
    });
    vi.stubGlobal("indexedDB", db.indexedDB);
    vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
    vi.stubGlobal("window", new EventTarget());

    const pendingError = await signOutOffline().catch((error: unknown) => error);
    expect(pendingError).toBeInstanceOf(PendingOfflineEvidenceError);
    expect((pendingError as Error).name).toBe("PendingOfflineEvidenceError");
    expect((pendingError as Error).message).toMatch(/Pending or review evidence/);
    expect(db.counts()).toEqual([1, 1, 1]);

    const reviewDb = createFakeIndexedDB();
    reviewDb.seed("attempts", "review-1", {
      ...makeAttempt("review-1"),
      ack: { attemptId: "review-1", status: "needs review", message: "Outside window" },
    });
    vi.stubGlobal("indexedDB", reviewDb.indexedDB);

    const reviewError = await signOutOffline().catch((error: unknown) => error);
    expect(reviewError).toBeInstanceOf(PendingOfflineEvidenceError);
    expect(reviewDb.counts()).toEqual([0, 1, 0]);
  });

  it("does not classify quota, non-pending abort, lock, or message-resembling errors as PendingOfflineEvidenceError", async () => {
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("BroadcastChannel", undefined);
    vi.stubGlobal("localStorage", createQuotaLocalStorage().storage);
    vi.stubGlobal("indexedDB", undefined);

    const noIdbQuota = await signOutOffline().catch((error: unknown) => error);
    expect(noIdbQuota).toMatchObject({ name: "QuotaExceededError" });
    expect(noIdbQuota).not.toBeInstanceOf(PendingOfflineEvidenceError);

    const failingSignOutDb = createFakeIndexedDB({
      failWriteDb: "fte-event-attendance-v1",
    });
    vi.stubGlobal("indexedDB", failingSignOutDb.indexedDB);

    const writeQuota = await signOutOffline().catch((error: unknown) => error);
    expect(writeQuota).toMatchObject({ name: "QuotaExceededError" });
    expect(writeQuota).not.toBeInstanceOf(PendingOfflineEvidenceError);

    const abortDb = createFakeIndexedDB({
      failGetAllDb: "fte-event-attendance-v1",
      getAllError: () => new DOMException("Offline transaction aborted.", "AbortError"),
    });
    abortDb.seed("snapshots", "actor-1:EV1", makeSnapshot());
    vi.stubGlobal("indexedDB", abortDb.indexedDB);
    vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);

    const nonPendingAbort = await signOutOffline().catch((error: unknown) => error);
    expect(nonPendingAbort).toMatchObject({ name: "AbortError" });
    expect(nonPendingAbort).not.toBeInstanceOf(PendingOfflineEvidenceError);
    expect(abortDb.counts()).toEqual([1, 0, 0]);

    const misleadingDb = createFakeIndexedDB({
      failGetAllDb: "fte-event-attendance-v1",
      getAllError: () =>
        Object.assign(
          new Error(
            "Pending or review evidence must be reconciled before clearing offline data. Sync first or explicitly confirm discard.",
          ),
          { name: "PendingOfflineEvidenceError" },
        ),
    });
    misleadingDb.seed("snapshots", "actor-1:EV1", makeSnapshot());
    vi.stubGlobal("indexedDB", misleadingDb.indexedDB);

    const misleadingError = await signOutOffline().catch((error: unknown) => error);
    expect(misleadingError).toBeInstanceOf(Error);
    expect(misleadingError).not.toBeInstanceOf(PendingOfflineEvidenceError);
    expect(misleadingDb.counts()).toEqual([1, 0, 0]);

    const lockDb = createFakeIndexedDB({
      failGetAllDb: "fte-event-attendance-v1",
      getAllError: () => new DOMException("Lock broken", "AbortError"),
    });
    lockDb.seed("snapshots", "actor-1:EV1", makeSnapshot());
    vi.stubGlobal("indexedDB", lockDb.indexedDB);
    vi.stubGlobal("navigator", {
      locks: {
        async request(_name: string, _options: { mode: string }, cb: () => Promise<unknown>) {
          void cb().catch(() => {});
          throw new DOMException("Lock broken", "AbortError");
        },
      },
    });

    const lockError = await signOutOffline().catch((error: unknown) => error);
    expect(lockError).toMatchObject({ name: "AbortError", message: "Lock broken" });
    expect(lockError).not.toBeInstanceOf(PendingOfflineEvidenceError);
    expect(lockDb.counts()).toEqual([1, 0, 0]);
  });

  it("rejects pre-entry lock failures without classifying them as PendingOfflineEvidenceError and preserves sign-out when all storage is denied", async () => {
    const db = createFakeIndexedDB();
    db.seed("attempts", "pending-lock", makeAttempt("pending-lock"));
    db.seed("markers", "actor-1:EV1:session-1:reg-1", {
      state: "queued",
      attemptId: "pending-lock",
    });
    vi.stubGlobal("indexedDB", db.indexedDB);
    vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
    vi.stubGlobal("BroadcastChannel", undefined);
    vi.stubGlobal("window", new EventTarget());

    const abortRequest = vi.fn(async () => {
      throw new DOMException("Lock acquire aborted", "AbortError");
    });
    vi.stubGlobal("navigator", { locks: { request: abortRequest } });
    const abortError = await signOutOffline().catch((error: unknown) => error);
    expect(abortRequest).toHaveBeenCalledOnce();
    expect(abortError).toMatchObject({ name: "AbortError", message: "Lock acquire aborted" });
    expect(abortError).not.toBeInstanceOf(PendingOfflineEvidenceError);
    expect(db.counts()).toEqual([0, 1, 1]);

    const securityRequest = vi.fn(async () => {
      throw new DOMException("Locks denied", "SecurityError");
    });
    vi.stubGlobal("navigator", { locks: { request: securityRequest } });
    const securityError = await signOutOffline().catch((error: unknown) => error);
    expect(securityRequest).toHaveBeenCalledOnce();
    expect(securityError).toMatchObject({ name: "SecurityError", message: "Locks denied" });
    expect(securityError).not.toBeInstanceOf(PendingOfflineEvidenceError);
    expect(db.counts()).toEqual([0, 1, 1]);

    // When the browser denies all storage (both Web Locks and IndexedDB), sign-out stays available.
    vi.stubGlobal("indexedDB", {
      open() {
        throw new DOMException("Storage blocked", "SecurityError");
      },
    });
    vi.stubGlobal("localStorage", {
      getItem() {
        throw new DOMException("Storage blocked", "SecurityError");
      },
      setItem() {
        throw new DOMException("Storage blocked", "SecurityError");
      },
    });
    const signOutWindow = new EventTarget();
    vi.stubGlobal("window", signOutWindow);
    const invalidated = vi.fn();
    signOutWindow.addEventListener(signOutInvalidatedEvent, invalidated);
    const session = createScannerSession();
    expect(await session.initialize()).toBe(true);
    expect(await session.verify()).toBe(true);
    await expect(signOutOffline()).resolves.toBeUndefined();
    expect(invalidated).toHaveBeenCalledOnce();
    expect(session.isCurrent()).toBe(false);
  });
});

describe("Discard confirmation snapshot contract", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true })),
    );
  });

  it("blocks stale signOutOffline and clearOffline discards on newly added attempts and same-count replacements without leaking private metadata", async () => {
    const db = createFakeIndexedDB();
    vi.stubGlobal("indexedDB", db.indexedDB);
    vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
    vi.stubGlobal("BroadcastChannel", undefined);

    const peerWindow = new EventTarget();
    vi.stubGlobal("window", peerWindow);
    vi.resetModules();
    const peerModule = await import("@/components/admin/event-attendance/offline-store");
    const peerSession = peerModule.createScannerSession();
    cleanups.push(peerSession.subscribe(() => {}));
    expect(await peerSession.initialize()).toBe(true);

    await peerModule.saveSnapshot(makeSnapshot(), peerSession.writeGuard());
    await expect(
      peerModule.enqueueAttempt(makeAttempt("pending-1"), peerSession.writeGuard()),
    ).resolves.toBe("saved");

    // Stale add on scoped clearOffline.
    vi.stubGlobal("window", new EventTarget());
    const clearFirst = await clearOffline("actor-1", "EV1").catch((error: unknown) => error);
    expect(clearFirst).toBeInstanceOf(PendingOfflineEvidenceError);
    expect(Object.keys(clearFirst as object)).toEqual(["name"]);
    expect(Object.getOwnPropertySymbols(clearFirst as object)).toEqual([]);
    expect(JSON.stringify(clearFirst)).not.toMatch(/pending-1|actor-1|EV1|reg-1/);
    expect((clearFirst as Error).message).not.toMatch(/pending-1|actor-1|EV1|reg-1/);

    await expect(
      peerModule.enqueueAttempt(
        { ...makeAttempt("pending-2"), registrationId: "reg-2" },
        peerSession.writeGuard(),
      ),
    ).resolves.toBe("saved");
    const clearStale = await clearOffline(
      "actor-1",
      "EV1",
      clearFirst as PendingOfflineEvidenceError,
    ).catch((error: unknown) => error);
    expect(clearStale).toBeInstanceOf(PendingOfflineEvidenceError);
    expect(clearStale).not.toBe(clearFirst);
    expect((await queuedAttempts("actor-1", "EV1")).map((a) => a.attemptId)).toEqual([
      "pending-1",
      "pending-2",
    ]);

    // Same-count replacement on signOutOffline (original settles while a new attempt is queued).
    const signOutFirst = await signOutOffline().catch((error: unknown) => error);
    expect(signOutFirst).toBeInstanceOf(PendingOfflineEvidenceError);
    await peerModule.acknowledge(
      "actor-1",
      "EV1",
      [{ attemptId: "pending-1", status: "accepted" }],
      peerSession.writeGuard(),
    );
    await expect(
      peerModule.enqueueAttempt(
        { ...makeAttempt("pending-3"), registrationId: "reg-3" },
        peerSession.writeGuard(),
      ),
    ).resolves.toBe("saved");
    expect((await queuedAttempts("actor-1", "EV1")).map((a) => a.attemptId)).toEqual([
      "pending-2",
      "pending-3",
    ]);

    const signOutSecond = await signOutOffline(signOutFirst as PendingOfflineEvidenceError).catch(
      (error: unknown) => error,
    );
    expect(signOutSecond).toBeInstanceOf(PendingOfflineEvidenceError);
    expect(signOutSecond).not.toBe(signOutFirst);
    expect(db.entry("attempts", "pending-3")).toMatchObject({ attemptId: "pending-3" });
    expect(db.persistedGeneration()).toBeUndefined();
    expect(await peerSession.verify()).toBe(true);

    await expect(
      signOutOffline(signOutSecond as PendingOfflineEvidenceError),
    ).resolves.toBeUndefined();
    expect(db.counts()).toEqual([0, 0, 0]);
    expect(db.persistedGeneration()).toEqual(expect.any(String));
    expect(await peerSession.verify()).toBe(false);
  });

  it("discards on first confirmation when shown attempts settle or move to needs review with no new attempts", async () => {
    const db = createFakeIndexedDB();
    db.seed("attempts", "pending-1", makeAttempt("pending-1"));
    db.seed("attempts", "pending-2", { ...makeAttempt("pending-2"), registrationId: "reg-2" });
    vi.stubGlobal("indexedDB", db.indexedDB);
    vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
    vi.stubGlobal("window", new EventTarget());

    const clearErr = await clearOffline("actor-1", "EV1").catch((error: unknown) => error);
    expect(clearErr).toBeInstanceOf(PendingOfflineEvidenceError);

    db.seed("attempts", "pending-1", {
      ...makeAttempt("pending-1"),
      ack: { attemptId: "pending-1", status: "accepted" },
    });
    db.seed("attempts", "pending-2", {
      ...makeAttempt("pending-2"),
      registrationId: "reg-2",
      ack: { attemptId: "pending-2", status: "needs review", message: "Outside window" },
    });

    await expect(
      clearOffline("actor-1", "EV1", clearErr as PendingOfflineEvidenceError),
    ).resolves.toEqual([]);
    expect(db.counts()).toEqual([0, 0, 0]);

    db.seed("attempts", "pending-3", makeAttempt("pending-3"));
    const signOutErr = await signOutOffline().catch((error: unknown) => error);
    expect(signOutErr).toBeInstanceOf(PendingOfflineEvidenceError);
    db.seed("attempts", "pending-3", {
      ...makeAttempt("pending-3"),
      ack: { attemptId: "pending-3", status: "needs review", message: "Outside window" },
    });
    await expect(
      signOutOffline(signOutErr as PendingOfflineEvidenceError),
    ).resolves.toBeUndefined();
    expect(db.counts()).toEqual([0, 0, 0]);
    expect(db.persistedGeneration()).toEqual(expect.any(String));
  });

  it("fails closed on bare boolean, forged, wrong-scope, spent, and lock-aborted confirmations", async () => {
    const db = createFakeIndexedDB();
    db.seed("attempts", "ev1-1", makeAttempt("ev1-1", "actor-1", "EV1"));
    db.seed("attempts", "ev2-1", makeAttempt("ev2-1", "actor-1", "EV2"));
    vi.stubGlobal("indexedDB", db.indexedDB);
    vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
    vi.stubGlobal("window", new EventTarget());

    // Bare boolean bypasses and forged PendingOfflineEvidenceError instances fail closed.
    await expect(signOutOffline(true as never)).rejects.toBeInstanceOf(PendingOfflineEvidenceError);
    await expect(clearOffline("actor-1", "EV1", true as never)).rejects.toBeInstanceOf(
      PendingOfflineEvidenceError,
    );
    await expect(signOutOffline(new PendingOfflineEvidenceError())).rejects.toBeInstanceOf(
      PendingOfflineEvidenceError,
    );
    await expect(
      clearOffline("actor-1", "EV1", new PendingOfflineEvidenceError()),
    ).rejects.toBeInstanceOf(PendingOfflineEvidenceError);
    expect(db.counts()).toEqual([0, 2, 0]);

    // Scope mismatches fail closed and spend the confirmation.
    const ev1ForEv2 = await clearOffline("actor-1", "EV1").catch((error: unknown) => error);
    await expect(
      clearOffline("actor-1", "EV2", ev1ForEv2 as PendingOfflineEvidenceError),
    ).rejects.toBeInstanceOf(PendingOfflineEvidenceError);
    const ev1ForSignOut = await clearOffline("actor-1", "EV1").catch((error: unknown) => error);
    await expect(
      signOutOffline(ev1ForSignOut as PendingOfflineEvidenceError),
    ).rejects.toBeInstanceOf(PendingOfflineEvidenceError);
    const signOutForEv1 = await signOutOffline().catch((error: unknown) => error);
    await expect(
      clearOffline("actor-1", "EV1", signOutForEv1 as PendingOfflineEvidenceError),
    ).rejects.toBeInstanceOf(PendingOfflineEvidenceError);
    expect(db.counts()).toEqual([0, 2, 0]);

    // Pre-entry lock error rejects with the lock error and spends the confirmation snapshot.
    const lockConfirm = await signOutOffline().catch((error: unknown) => error);
    vi.stubGlobal("navigator", {
      locks: {
        request: vi.fn(async () => {
          throw new DOMException("Lock acquire aborted", "AbortError");
        }),
      },
    });
    await expect(signOutOffline(lockConfirm as PendingOfflineEvidenceError)).rejects.toMatchObject({
      name: "AbortError",
    });
    vi.stubGlobal("navigator", {});
    await expect(signOutOffline(lockConfirm as PendingOfflineEvidenceError)).rejects.toBeInstanceOf(
      PendingOfflineEvidenceError,
    );
    expect(db.counts()).toEqual([0, 2, 0]);

    // Valid snapshot clears once and cannot be replayed against newly queued evidence.
    const validClear = await clearOffline("actor-1", "EV1").catch((error: unknown) => error);
    await expect(
      clearOffline("actor-1", "EV1", validClear as PendingOfflineEvidenceError),
    ).resolves.toEqual([]);
    expect(db.entry("attempts", "ev1-1")).toBeUndefined();
    expect(db.entry("attempts", "ev2-1")).toMatchObject({ attemptId: "ev2-1" });

    db.seed("attempts", "ev1-1", makeAttempt("ev1-1", "actor-1", "EV1"));
    await expect(
      clearOffline("actor-1", "EV1", validClear as PendingOfflineEvidenceError),
    ).rejects.toBeInstanceOf(PendingOfflineEvidenceError);
    expect(db.entry("attempts", "ev1-1")).toMatchObject({ attemptId: "ev1-1" });
  });
});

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

function makeEvent(revision = 1): PublicAttendanceEvent & { revision: number } {
  const snapshot = makeSnapshot();
  return {
    id: snapshot.eventId,
    code: snapshot.code,
    title: snapshot.title,
    revision,
    fields: ["name"],
    sessions: snapshot.sessions,
  } as unknown as PublicAttendanceEvent & { revision: number };
}

async function flushUi(rounds = 8) {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

describe.skipIf(!jsdomModule)("mounted EventScanner sign-out settlement", () => {
  let dom: { window: Window & typeof globalThis };
  let root: Root | null = null;
  let container: HTMLDivElement;
  let createRoot: typeof import("react-dom/client").createRoot;
  let EventScanner: typeof import("@/components/admin/event-attendance/event-scanner").EventScanner;
  let scannerStore: typeof import("@/components/admin/event-attendance/offline-store");
  let peerStore: typeof import("@/components/admin/event-attendance/offline-store");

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

    // Separate offline-store module instance simulates a peer tab with isolated module state.
    vi.resetModules();
    peerStore = await import("@/components/admin/event-attendance/offline-store");

    vi.resetModules();
    installDomGlobals();
    ({ createRoot } = await import("react-dom/client"));
    scannerStore = await import("@/components/admin/event-attendance/offline-store");
    ({ EventScanner } = await import("@/components/admin/event-attendance/event-scanner"));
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

  async function clickButton(label: string) {
    const target = button(label);
    await act(async () => {
      target.click();
    });
  }

  async function mountScanner(revision = 1) {
    root = createRoot(container);
    await act(async () => {
      root!.render(createElement(EventScanner, { event: makeEvent(revision), actor: "actor-1" }));
    });
    await flushUi();
  }

  function expectSessionClosed() {
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      "Scanner session ended or could not be verified.",
    );
    expect(container.textContent).toContain("confirm sign-out from the account menu");
    expect(button("Reload scanner").disabled).toBe(false);
    expect(container.querySelector('a[href="/admin/event-attendance"]')?.textContent).toContain(
      "Back to event attendance",
    );
    expect(container.textContent).not.toMatch(/\bSigned out\b/i);
    expect(container.textContent).not.toContain("Start camera");
    expect(container.textContent).not.toContain("Saved on this phone:");
    expect(container.textContent).not.toContain("Student One");
  }

  function expectSessionOpen() {
    expect(container.textContent).not.toContain("Scanner session ended or could not be verified.");
    expect(container.textContent).not.toContain("Reload scanner");
    expect(container.textContent).not.toMatch(/\bSigned out\b/i);
    expect(button("Start camera").disabled).toBe(false);
  }

  it("reconciles an in-flight accepted sync acknowledgement during sign-out pause so sign-out completes cleanly", async () => {
    const db = createFakeIndexedDB();
    const { storage } = createMemoryLocalStorage();
    db.seed("snapshots", "actor-1:EV1", makeSnapshot());
    const attempt = makeAttempt("attempt-1");
    db.seed("attempts", attempt.attemptId, attempt);
    db.seed("markers", "actor-1:EV1:session-1:reg-1", {
      state: "queued",
      attemptId: attempt.attemptId,
    });
    vi.stubGlobal("indexedDB", db.indexedDB);
    vi.stubGlobal("localStorage", storage);

    const syncSent = Promise.withResolvers<void>();
    const syncReply = Promise.withResolvers<{ acks: SyncAck[] }>();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: { body?: string }) => {
        if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
        const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
        if (payload.action === "sync") {
          syncSent.resolve();
          return jsonResponse(await syncReply.promise);
        }
        return jsonResponse({ ok: true });
      }),
    );

    await mountScanner();
    expect(container.textContent).toContain("Saved on this phone: 1 · Needs review: 0");

    await clickButton("More");
    await clickButton("Sync now");
    await syncSent.promise;

    // User begins sign-out (pausing scanner) while server accepts the in-flight sync.
    await act(async () => {
      window.dispatchEvent(new Event("fte-attendance-signout-start"));
    });
    syncReply.resolve({ acks: [{ attemptId: "attempt-1", status: "accepted" }] });
    await flushUi();

    expect(db.counts()).toEqual([1, 0, 1]);
    expect(db.entry("attempts", "attempt-1")).toBeUndefined();
    expect(db.entry("markers", "actor-1:EV1:session-1:reg-1")).toEqual({ state: "recorded" });
    expect(container.textContent).toContain("Saved on this phone: 0 · Needs review: 0");

    await act(async () => {
      await expect(scannerStore.signOutOffline()).resolves.toBeUndefined();
    });
    await flushUi();
    expect(db.counts()).toEqual([0, 0, 0]);
    expect(db.persistedGeneration()).toEqual(expect.any(String));
    expectSessionClosed();
  });

  it("reconciles a server-audited resolve during sign-out pause so sign-out completes cleanly", async () => {
    const db = createFakeIndexedDB();
    const { storage } = createMemoryLocalStorage();
    db.seed("snapshots", "actor-1:EV1", makeSnapshot());
    const flagged: QueuedAttempt = {
      ...makeAttempt("review-1"),
      ack: { attemptId: "review-1", status: "needs review", message: "Outside session window" },
    };
    db.seed("attempts", flagged.attemptId, flagged);
    db.seed("markers", "actor-1:EV1:session-1:reg-1", {
      state: "queued",
      attemptId: flagged.attemptId,
    });
    vi.stubGlobal("indexedDB", db.indexedDB);
    vi.stubGlobal("localStorage", storage);

    const reconcileSent = Promise.withResolvers<void>();
    const reconcileReply = Promise.withResolvers<{ ok: boolean }>();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: { body?: string }) => {
        if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
        const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
        if (payload.action === "reconcile") {
          reconcileSent.resolve();
          return jsonResponse(await reconcileReply.promise);
        }
        return jsonResponse({ ok: true });
      }),
    );

    await mountScanner();
    expect(container.textContent).toContain("Saved on this phone: 0 · Needs review: 1");

    await clickButton("Resolve…");
    const textarea = container.querySelector("textarea")!;
    const setValue = Object.getOwnPropertyDescriptor(
      dom.window.HTMLTextAreaElement.prototype,
      "value",
    )!.set!;
    await act(async () => {
      setValue.call(textarea, "Recorded via manual correction #12");
      textarea.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
    await clickButton("Resolve");
    await reconcileSent.promise;

    await act(async () => {
      window.dispatchEvent(new Event("fte-attendance-signout-start"));
    });
    reconcileReply.resolve({ ok: true });
    await flushUi();

    expect(db.counts()).toEqual([1, 0, 0]);
    expect(db.entry("attempts", "review-1")).toBeUndefined();
    expect(db.entry("markers", "actor-1:EV1:session-1:reg-1")).toBeUndefined();
    expect(container.textContent).toContain("Saved on this phone: 0 · Needs review: 0");
    expect(container.textContent).not.toContain("Scans to check");

    await act(async () => {
      await expect(scannerStore.signOutOffline()).resolves.toBeUndefined();
    });
    await flushUi();
    expect(db.counts()).toEqual([0, 0, 0]);
    expect(db.persistedGeneration()).toEqual(expect.any(String));
    expectSessionClosed();
  });

  it("preserves review status and pending evidence across pause and cancel while blocking new roster writes during pause", async () => {
    const db = createFakeIndexedDB();
    const { storage } = createMemoryLocalStorage();
    db.seed("snapshots", "actor-1:EV1", makeSnapshot());
    const acceptedAttempt: QueuedAttempt = {
      ...makeAttempt("attempt-acc"),
      registrationId: "reg-1",
    };
    const reviewAttempt: QueuedAttempt = { ...makeAttempt("attempt-rev"), registrationId: "reg-2" };
    db.seed("attempts", acceptedAttempt.attemptId, acceptedAttempt);
    db.seed("attempts", reviewAttempt.attemptId, reviewAttempt);
    db.seed("markers", "actor-1:EV1:session-1:reg-1", {
      state: "queued",
      attemptId: acceptedAttempt.attemptId,
    });
    db.seed("markers", "actor-1:EV1:session-1:reg-2", {
      state: "queued",
      attemptId: reviewAttempt.attemptId,
    });
    vi.stubGlobal("indexedDB", db.indexedDB);
    vi.stubGlobal("localStorage", storage);

    const syncSent = Promise.withResolvers<void>();
    const syncReply = Promise.withResolvers<{ acks: SyncAck[] }>();
    const prepareSent = Promise.withResolvers<void>();
    const prepareReply = Promise.withResolvers<OfflineSnapshot>();
    let prepareCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: { body?: string }) => {
        if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
        if (url.includes("prepare=1")) {
          prepareCalls += 1;
          if (prepareCalls === 1) {
            prepareSent.resolve();
            return jsonResponse(await prepareReply.promise);
          }
          return jsonResponse({ ...makeSnapshot(), revision: 2 });
        }
        const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
        if (payload.action === "sync") {
          syncSent.resolve();
          return jsonResponse(await syncReply.promise);
        }
        return jsonResponse({ ok: true });
      }),
    );

    await mountScanner();
    expect(container.textContent).toContain("Saved on this phone: 2 · Needs review: 0");

    await clickButton("More");
    await clickButton("Prepare offline");
    await prepareSent.promise;
    await clickButton("More");
    await clickButton("Sync now");
    await syncSent.promise;

    await act(async () => {
      window.dispatchEvent(new Event("fte-attendance-signout-start"));
    });

    // In-flight prepare must not write a new snapshot during sign-out pause.
    prepareReply.resolve({ ...makeSnapshot(), revision: 2 });
    await flushUi();
    expect((db.entry("snapshots", "actor-1:EV1") as OfflineSnapshot).revision).toBe(1);

    // In-flight sync reconciles accepted and preserves review status during pause.
    syncReply.resolve({
      acks: [
        { attemptId: "attempt-acc", status: "accepted" },
        { attemptId: "attempt-rev", status: "needs review", message: "Pass revoked" },
      ],
    });
    await flushUi();

    expect(db.entry("attempts", "attempt-acc")).toBeUndefined();
    expect(db.entry("markers", "actor-1:EV1:session-1:reg-1")).toEqual({ state: "recorded" });
    expect(db.entry("attempts", "attempt-rev")).toMatchObject({
      attemptId: "attempt-rev",
      ack: { attemptId: "attempt-rev", status: "needs review", message: "Pass revoked" },
    });
    expect(container.textContent).toContain("Saved on this phone: 0 · Needs review: 1");
    expect(container.textContent).toContain("Scans to check");

    // Sign-out without discard still protects review evidence; cancelling restores normal writes.
    await expect(scannerStore.signOutOffline()).rejects.toThrow(/Pending or review evidence/);
    await act(async () => {
      window.dispatchEvent(new Event("fte-attendance-signout-cancel"));
    });
    await flushUi();
    expectSessionOpen();
    expect(container.textContent).toContain("Needs review: 1");

    await clickButton("More");
    await clickButton("Prepare offline");
    await flushUi();
    expect((db.entry("snapshots", "actor-1:EV1") as OfflineSnapshot).revision).toBe(2);
  });

  it("never recreates rows on delayed ack after same-generation clear or after peer sign-out under quota", async () => {
    // Case 1: same-generation clearOffline while sync is in flight.
    const db1 = createFakeIndexedDB();
    const { storage: storage1 } = createMemoryLocalStorage();
    db1.seed("snapshots", "actor-1:EV1", makeSnapshot());
    const a1 = { ...makeAttempt("clear-acc"), registrationId: "reg-1" };
    const a2 = { ...makeAttempt("clear-rev"), registrationId: "reg-2" };
    db1.seed("attempts", a1.attemptId, a1);
    db1.seed("attempts", a2.attemptId, a2);
    db1.seed("markers", "actor-1:EV1:session-1:reg-1", {
      state: "queued",
      attemptId: a1.attemptId,
    });
    db1.seed("markers", "actor-1:EV1:session-1:reg-2", {
      state: "queued",
      attemptId: a2.attemptId,
    });
    vi.stubGlobal("indexedDB", db1.indexedDB);
    vi.stubGlobal("localStorage", storage1);

    const syncSent1 = Promise.withResolvers<void>();
    const syncReply1 = Promise.withResolvers<{ acks: SyncAck[] }>();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: { body?: string }) => {
        if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
        const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
        if (payload.action === "sync") {
          syncSent1.resolve();
          return jsonResponse(await syncReply1.promise);
        }
        return jsonResponse({ ok: true });
      }),
    );

    await mountScanner();
    await clickButton("More");
    await clickButton("Sync now");
    await syncSent1.promise;

    const clearPending = await scannerStore
      .clearOffline("actor-1", "EV1")
      .catch((error: unknown) => error);
    expect(clearPending).toBeInstanceOf(scannerStore.PendingOfflineEvidenceError);
    await scannerStore.clearOffline(
      "actor-1",
      "EV1",
      clearPending as InstanceType<typeof scannerStore.PendingOfflineEvidenceError>,
    );
    expect(db1.counts()).toEqual([0, 0, 0]);

    syncReply1.resolve({
      acks: [
        { attemptId: "clear-acc", status: "accepted" },
        { attemptId: "clear-rev", status: "needs review", message: "Late review" },
      ],
    });
    await flushUi();
    expect(db1.counts()).toEqual([0, 0, 0]);

    await act(async () => root!.unmount());
    root = null;

    // Case 2: completed peer-tab confirmed signOutOffline under localStorage quota and no BroadcastChannel.
    const db2 = createFakeIndexedDB();
    const { storage: quotaStorage } = createQuotaLocalStorage();
    db2.seed("snapshots", "actor-1:EV1", makeSnapshot());
    const a3 = makeAttempt("stale-acc");
    db2.seed("attempts", a3.attemptId, a3);
    db2.seed("markers", "actor-1:EV1:session-1:reg-1", {
      state: "queued",
      attemptId: a3.attemptId,
    });
    vi.stubGlobal("indexedDB", db2.indexedDB);
    vi.stubGlobal("localStorage", quotaStorage);
    vi.stubGlobal("BroadcastChannel", undefined);

    const syncSent2 = Promise.withResolvers<void>();
    const syncReply2 = Promise.withResolvers<{ acks: SyncAck[] }>();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: { body?: string }) => {
        if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
        const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
        if (payload.action === "sync") {
          syncSent2.resolve();
          return jsonResponse(await syncReply2.promise);
        }
        return jsonResponse({ ok: true });
      }),
    );

    await mountScanner();
    await clickButton("More");
    await clickButton("Sync now");
    await syncSent2.promise;

    // Peer tab signs out with discard while scanner tab is paused and gets no push event.
    await act(async () => {
      window.dispatchEvent(new Event("fte-attendance-signout-start"));
    });
    const scannerWindow = window;
    vi.stubGlobal("window", new dom.window.EventTarget());
    try {
      const peerPending = await peerStore.signOutOffline().catch((error: unknown) => error);
      expect(peerPending).toBeInstanceOf(peerStore.PendingOfflineEvidenceError);
      await expect(
        peerStore.signOutOffline(
          peerPending as InstanceType<typeof peerStore.PendingOfflineEvidenceError>,
        ),
      ).resolves.toBeUndefined();
    } finally {
      vi.stubGlobal("window", scannerWindow);
    }
    expect(db2.counts()).toEqual([0, 0, 0]);

    syncReply2.resolve({ acks: [{ attemptId: "stale-acc", status: "accepted" }] });
    await flushUi();
    expect(db2.counts()).toEqual([0, 0, 0]);
    expect(db2.persistedGeneration()).toEqual(expect.any(String));
    expectSessionClosed();
  });

  it("latches delayed revocation during sign-out pause and reconciles accepted sync without clearing access denial", async () => {
    // Case 1: 403 revocation arrives during sign-out pause, then sign-out is cancelled.
    const db1 = createFakeIndexedDB();
    const { storage: storage1 } = createMemoryLocalStorage();
    db1.seed("snapshots", "actor-1:EV1", makeSnapshot());
    const a1 = makeAttempt("revoked-pending");
    db1.seed("attempts", a1.attemptId, a1);
    db1.seed("markers", "actor-1:EV1:session-1:reg-1", {
      state: "queued",
      attemptId: a1.attemptId,
    });
    vi.stubGlobal("indexedDB", db1.indexedDB);
    vi.stubGlobal("localStorage", storage1);

    const syncSent1 = Promise.withResolvers<void>();
    const syncReply1 = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
    let syncCalls1 = 0;
    let prepareCalls1 = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: { body?: string }) => {
        if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
        if (url.includes("prepare=1")) {
          prepareCalls1 += 1;
          return jsonResponse({ ...makeSnapshot(), revision: 2 });
        }
        const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
        if (payload.action === "sync") {
          syncCalls1 += 1;
          syncSent1.resolve();
          return await syncReply1.promise;
        }
        return jsonResponse({ ok: true });
      }),
    );

    await mountScanner();
    await clickButton("More");
    await clickButton("Sync now");
    await syncSent1.promise;

    await act(async () => {
      window.dispatchEvent(new Event("fte-attendance-signout-start"));
    });
    syncReply1.resolve(jsonResponse({ error: "Officer access revoked." }, 403));
    await flushUi();

    await act(async () => {
      window.dispatchEvent(new Event("fte-attendance-signout-cancel"));
    });
    await flushUi();

    expect(button("Start camera").disabled).toBe(true);
    expect(container.textContent).toContain("Officer access revoked.");
    expect(db1.counts()).toEqual([1, 1, 1]);

    // Cancelled sign-out must not unlock prepare or sync once access was revoked.
    await clickButton("More");
    await clickButton("Prepare offline");
    await clickButton("More");
    await clickButton("Sync now");
    await flushUi();
    expect(prepareCalls1).toBe(0);
    expect(syncCalls1).toBe(1);

    await act(async () => root!.unmount());
    root = null;

    // Case 2: counts poll receives 403 revocation while an already-accepted sync is in flight.
    const db2 = createFakeIndexedDB();
    const { storage: storage2 } = createMemoryLocalStorage();
    db2.seed("snapshots", "actor-1:EV1", makeSnapshot());
    const a2 = makeAttempt("accepted-before-revoke");
    db2.seed("attempts", a2.attemptId, a2);
    db2.seed("markers", "actor-1:EV1:session-1:reg-1", {
      state: "queued",
      attemptId: a2.attemptId,
    });
    vi.stubGlobal("indexedDB", db2.indexedDB);
    vi.stubGlobal("localStorage", storage2);

    const pollSent = Promise.withResolvers<void>();
    const pollReply = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
    const syncSent2 = Promise.withResolvers<void>();
    const syncReply2 = Promise.withResolvers<{ acks: SyncAck[] }>();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: { body?: string }) => {
        if (url.includes("counts=1")) {
          pollSent.resolve();
          return await pollReply.promise;
        }
        const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
        if (payload.action === "sync") {
          syncSent2.resolve();
          return jsonResponse(await syncReply2.promise);
        }
        return jsonResponse({ ok: true });
      }),
    );

    await mountScanner();
    await pollSent.promise;
    await clickButton("More");
    await clickButton("Sync now");
    await syncSent2.promise;

    pollReply.resolve(jsonResponse({ error: "Session revoked." }, 403));
    await flushUi();
    expect(button("Start camera").disabled).toBe(true);
    expect(container.textContent).toContain("Session revoked.");

    syncReply2.resolve({ acks: [{ attemptId: "accepted-before-revoke", status: "accepted" }] });
    await flushUi();

    expect(db2.counts()).toEqual([1, 0, 1]);
    expect(db2.entry("markers", "actor-1:EV1:session-1:reg-1")).toEqual({ state: "recorded" });
    expect(container.textContent).toContain("Saved on this phone: 0 · Needs review: 0");
    expect(container.textContent).toContain("Session revoked.");
    expect(button("Start camera").disabled).toBe(true);
  });

  it("re-prompts on Clear offline data when new evidence arrives and never offers destructive retry on unrelated storage errors", async () => {
    const db = createFakeIndexedDB();
    const { storage } = createMemoryLocalStorage();
    db.seed("snapshots", "actor-1:EV1", makeSnapshot());
    db.seed("attempts", "pending-1", makeAttempt("pending-1"));
    db.seed("markers", "actor-1:EV1:session-1:reg-1", {
      state: "queued",
      attemptId: "pending-1",
    });
    vi.stubGlobal("indexedDB", db.indexedDB);
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
        return jsonResponse({ ok: true });
      }),
    );

    const openDialogButton = (label: string) => {
      const dialog = container.querySelector<HTMLDialogElement>("dialog[open]");
      if (!dialog) throw new Error(`Missing open dialog for button: ${label}`);
      const target = Array.from(dialog.querySelectorAll("button")).find(
        (node) => node.textContent?.trim() === label,
      );
      if (!target) throw new Error(`Missing open dialog button: ${label}`);
      return { dialog, target };
    };

    await mountScanner();
    await clickButton("More");
    await clickButton("Clear offline data");
    await flushUi();
    const initialDialog = openDialogButton("Discard and clear");
    expect(initialDialog.dialog.textContent).toContain("Discard scans that aren't uploaded?");

    // Same-count replacement while confirm dialog is open: pending-1 settles, pending-2 arrives.
    db.seed("attempts", "pending-1", {
      ...makeAttempt("pending-1"),
      ack: { attemptId: "pending-1", status: "accepted" },
    });
    db.seed("attempts", "pending-2", { ...makeAttempt("pending-2"), registrationId: "reg-2" });
    await act(async () => {
      initialDialog.target.click();
    });
    await flushUi();

    const renewedDialog = openDialogButton("Cancel");
    expect(renewedDialog.dialog.textContent).toContain(
      "New unsynced or needs-review scans were saved",
    );
    expect(db.entry("attempts", "pending-2")).toMatchObject({ attemptId: "pending-2" });

    // Cancel preserves newly arrived evidence and closes the dialog.
    await act(async () => {
      renewedDialog.target.click();
    });
    await flushUi();
    expect(container.querySelector("dialog[open]")).toBeNull();
    expect(db.entry("attempts", "pending-2")).toMatchObject({ attemptId: "pending-2" });
    expect(container.textContent).toContain("must be reconciled");

    // Unrelated storage error during Clear offline data surfaces a notice without opening confirm.
    const errDb = createFakeIndexedDB({
      failGetAllDb: "fte-event-attendance-v1",
      getAllError: () => new DOMException("Storage quota exceeded", "QuotaExceededError"),
    });
    errDb.seed("snapshots", "actor-1:EV1", makeSnapshot());
    errDb.seed("attempts", "keep-1", makeAttempt("keep-1"));
    vi.stubGlobal("indexedDB", errDb.indexedDB);

    await clickButton("More");
    await clickButton("Clear offline data");
    await flushUi();
    expect(container.querySelector("dialog[open]")).toBeNull();
    expect(container.textContent).toContain("Storage quota exceeded");
    expect(errDb.entry("attempts", "keep-1")).toMatchObject({ attemptId: "keep-1" });

    // Unrelated storage error during confirmed discard closes the dialog without destructive retry.
    vi.stubGlobal("indexedDB", db.indexedDB);
    await clickButton("More");
    await clickButton("Clear offline data");
    await flushUi();
    const confirmBeforeError = openDialogButton("Discard and clear");
    vi.stubGlobal("indexedDB", errDb.indexedDB);
    await act(async () => {
      confirmBeforeError.target.click();
    });
    await flushUi();
    expect(container.querySelector("dialog[open]")).toBeNull();
    expect(container.textContent).toContain("Storage quota exceeded");
    expect(db.entry("attempts", "pending-2")).toMatchObject({ attemptId: "pending-2" });

    // Re-opening and confirming with no new scans clears the device cleanly.
    vi.stubGlobal("indexedDB", db.indexedDB);
    await clickButton("More");
    await clickButton("Clear offline data");
    await flushUi();
    const finalDialog = openDialogButton("Discard and clear");
    await act(async () => {
      finalDialog.target.click();
    });
    await flushUi();
    expect(container.querySelector("dialog[open]")).toBeNull();
    expect(db.counts()).toEqual([0, 0, 0]);
    expect(container.textContent).toContain("Offline data cleared from this phone.");
  });

  it("supports direct repeated confirmation after same-count replacement and guards Clear offline data while in flight", async () => {
    const db = createFakeIndexedDB();
    const { storage } = createMemoryLocalStorage();
    db.seed("snapshots", "actor-1:EV1", makeSnapshot());
    db.seed("attempts", "pending-1", makeAttempt("pending-1"));
    db.seed("markers", "actor-1:EV1:session-1:reg-1", {
      state: "queued",
      attemptId: "pending-1",
    });
    vi.stubGlobal("indexedDB", db.indexedDB);
    vi.stubGlobal("localStorage", storage);

    const clearStarted = Promise.withResolvers<void>();
    const clearReply = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
    let clearDeviceCalls = 0;
    const clearDeviceIds: string[] = [];
    const preparedDeviceIds: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: { body?: string }) => {
        if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
        if (url.includes("prepare=1")) {
          const parsedUrl = new URL(url, "https://synthetic.invalid");
          const requestedDevice = parsedUrl.searchParams.get("device") ?? "";
          preparedDeviceIds.push(requestedDevice);
          return jsonResponse({
            ...makeSnapshot(),
            deviceId: requestedDevice,
            preparedAt: new Date(Date.now() + 1000).toISOString(),
          });
        }
        const payload = init?.body
          ? (JSON.parse(init.body) as { action?: string; deviceId?: string })
          : {};
        if (payload.action === "clear-device") {
          clearDeviceCalls += 1;
          clearDeviceIds.push(payload.deviceId ?? "");
          if (clearDeviceCalls === 1) {
            clearStarted.resolve();
            return await clearReply.promise;
          }
        }
        return jsonResponse({ ok: true });
      }),
    );

    const openDialogButton = (label: string) => {
      const dialog = container.querySelector<HTMLDialogElement>("dialog[open]");
      if (!dialog) throw new Error(`Missing open dialog for button: ${label}`);
      const target = Array.from(dialog.querySelectorAll("button")).find(
        (node) => node.textContent?.trim() === label,
      );
      if (!target) throw new Error(`Missing open dialog button: ${label}`);
      return { dialog, target };
    };

    await mountScanner();
    await clickButton("More");
    await clickButton("Clear offline data");
    await flushUi();
    const initialDialog = openDialogButton("Discard and clear");

    // Same-count replacement while initial confirmation is open.
    db.seed("attempts", "pending-1", {
      ...makeAttempt("pending-1"),
      ack: { attemptId: "pending-1", status: "accepted" },
    });
    db.seed("attempts", "pending-2", { ...makeAttempt("pending-2"), registrationId: "reg-2" });
    await act(async () => {
      initialDialog.target.click();
    });
    await flushUi();

    // Confirming directly on the renewed dialog clears the replacement without cancelling first.
    const renewedConfirm = openDialogButton("Discard and clear");
    expect(renewedConfirm.dialog.textContent).toContain(
      "New unsynced or needs-review scans were saved",
    );
    await act(async () => {
      renewedConfirm.target.click();
    });
    await clearStarted.promise;
    await flushUi();

    expect(db.counts()).toEqual([0, 0, 0]);
    expect(container.querySelector("dialog[open]")).toBeNull();

    // While clear-device is still in flight, Clear offline data stays disabled and cannot reopen a stuck dialog.
    db.seed("attempts", "pending-3", { ...makeAttempt("pending-3"), registrationId: "reg-3" });
    await clickButton("More");
    const clearAction = button("Clear offline data");
    expect(clearAction.disabled).toBe(true);
    await act(async () => {
      clearAction.click();
    });
    await flushUi();
    expect(container.querySelector("dialog[open]")?.textContent ?? "").not.toContain(
      "Discard scans that aren't uploaded?",
    );
    expect(db.entry("attempts", "pending-3")).toMatchObject({ attemptId: "pending-3" });

    clearReply.resolve(jsonResponse({ ok: true }));
    await flushUi();
    // pending-3 survives after the first clear-device completes, and UI cannot falsely announce clean while evidence remains.
    expect(db.counts()).toEqual([0, 1, 0]);
    expect(db.entry("attempts", "pending-3")).toMatchObject({ attemptId: "pending-3" });
    expect(container.textContent).toContain("Saved on this phone: 1 · Needs review: 0");
    expect(container.textContent).not.toContain("Offline data cleared from this phone.");
    expect(container.textContent).toContain("newer scans remain on this phone");
    expect(clearDeviceCalls).toBe(1);
    expect(clearDeviceIds).toEqual(["device-1"]);

    // Once the in-flight clear settles, Clear offline data re-enables and opens an interactive confirmation dialog.
    expect(button("Clear offline data").disabled).toBe(false);
    await clickButton("Clear offline data");
    await flushUi();
    const freshConfirm = openDialogButton("Discard and clear");
    const freshCancel = openDialogButton("Cancel");
    expect(freshConfirm.target.disabled).toBe(false);
    expect(freshCancel.target.disabled).toBe(false);
    expect(freshConfirm.dialog.textContent).not.toContain(
      "New unsynced or needs-review scans were saved",
    );

    await act(async () => {
      freshConfirm.target.click();
    });
    await flushUi();
    expect(container.querySelector("dialog[open]")).toBeNull();
    expect(db.counts()).toEqual([0, 0, 0]);
    expect(db.entry("attempts", "pending-3")).toBeUndefined();
    expect(container.textContent).toContain("Saved on this phone: 0 · Needs review: 0");
    expect(container.textContent).toContain("Offline data cleared from this phone.");
    // No retired device existed for pending-3 alone, so no redundant clear-device release is sent.
    expect(clearDeviceCalls).toBe(1);
    expect(clearDeviceIds).toEqual(["device-1"]);

    // Positive control: genuinely preparing and retiring another device emits a second release for its exact ID.
    await clickButton("More");
    await clickButton("Prepare offline");
    await flushUi();
    expect(preparedDeviceIds).toHaveLength(1);
    const secondDeviceId = preparedDeviceIds[0]!;
    expect(secondDeviceId.length).toBeGreaterThan(0);
    expect(secondDeviceId).not.toBe("device-1");
    expect(storage.getItem("fte-attendance-device")).toBeNull();

    await clickButton("More");
    await clickButton("Clear offline data");
    await flushUi();
    expect(db.counts()).toEqual([0, 0, 0]);
    expect(container.textContent).toContain("Offline data cleared from this phone.");
    expect(clearDeviceCalls).toBe(2);
    expect(clearDeviceIds).toEqual(["device-1", secondDeviceId]);
  });
});
