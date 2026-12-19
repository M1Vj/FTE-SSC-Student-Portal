import { afterEach, expect, it, vi } from "vitest";
import type { OfflineSnapshot } from "@/domain/event-pass";
import {
  PendingOfflineEvidenceError,
  acknowledge,
  clearOffline,
  createScannerSession,
  enqueueAttempt,
  queuedAttempts,
  resolveAttempt,
  saveSnapshot,
  signOutOffline,
  type QueuedAttempt,
} from "@/components/admin/event-attendance/offline-store";

function createInMemoryIndexedDB() {
  const databases = new Map<string, Map<string, Map<string, unknown>>>();
  const indexedDB = {
    open(name: string) {
      const request: {
        result?: unknown;
        onupgradeneeded?: () => void;
        onsuccess?: () => void;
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
          transaction() {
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
                      req.result = [...map.values()];
                      req.onsuccess?.();
                    });
                    return req;
                  },
                  put(value: unknown, k: string) {
                    const req: { onsuccess?: () => void } = {};
                    schedule(() => {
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
  const counts = () => {
    const stores = databases.get("fte-event-attendance-v1");
    return ["snapshots", "attempts", "markers"].map((s) => stores?.get(s)?.size ?? 0);
  };
  const entry = (storeName: "snapshots" | "attempts" | "markers", key: string) =>
    databases.get("fte-event-attendance-v1")?.get(storeName)?.get(key);
  return { indexedDB, counts, entry };
}

function createFakeLocks() {
  let chain: Promise<unknown> = Promise.resolve();
  return {
    request<T>(
      _name: string,
      _options: { mode?: "exclusive" | "shared" },
      callback: () => Promise<T>,
    ): Promise<T> {
      const next = chain.then(() => callback());
      chain = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    },
  };
}

afterEach(() => vi.unstubAllGlobals());
it("Given 3000 registrations and 12000 recorded keys, prepare builds matching markers without repeated linear searches", async () => {
  const registrations = Array.from({ length: 3000 }, (_, i) => ({
    id: `registration-${i}`,
    student: { studentId: `S-${i}` },
  }));
  const sessions = Array.from({ length: 4 }, (_, i) => ({ id: `session-${i}` }));
  const recordedKeys = registrations.flatMap((r) =>
    sessions.map((s) => `${s.id}:${r.student.studentId}`),
  );
  const linearSearch = vi.spyOn(recordedKeys, "includes");
  const markers = new Map();
  const tx = {
    oncomplete: undefined as (() => void) | undefined,
    objectStore(name: string) {
      return {
        put(value: unknown, key: string) {
          if (name === "markers") markers.set(key, value);
        },
        openCursor() {
          const request = { result: null, onsuccess: undefined as (() => void) | undefined };
          queueMicrotask(() => request.onsuccess?.());
          return request;
        },
        getAll() {
          const request = { result: [], onsuccess: undefined as (() => void) | undefined };
          queueMicrotask(() => {
            request.onsuccess?.();
            tx.oncomplete?.();
          });
          return request;
        },
      };
    },
  };
  const db = { transaction: () => tx, close() {} };
  vi.stubGlobal("indexedDB", {
    open() {
      const request = { result: db, onsuccess: undefined as (() => void) | undefined };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    },
  });
  await saveSnapshot({
    actor: "synthetic",
    code: "event",
    registrations,
    sessions,
    recordedKeys,
  } as OfflineSnapshot);
  expect(markers.size).toBe(12000);
  expect(markers.get("synthetic:event:session-3:registration-2999")).toEqual({ state: "recorded" });
  expect(linearSearch.mock.calls.length).toBe(0);
});

it("does not write a roster when its generation is invalidated while waiting for IndexedDB", async () => {
  const ready = { onsuccess: undefined as (() => void) | undefined };
  const transactionRequested = Promise.withResolvers<void>();
  const put = vi.fn();
  const tx = {
    onabort: undefined as (() => void) | undefined,
    abort: () => tx.onabort?.(),
    objectStore: () => ({ get: () => ready, put }),
  };
  const db = {
    transaction() {
      transactionRequested.resolve();
      return tx;
    },
    close() {},
  };
  vi.stubGlobal("indexedDB", {
    open() {
      const request = { result: db, onsuccess: undefined as (() => void) | undefined };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    },
  });

  let current = true;
  const write = saveSnapshot(
    { actor: "synthetic", code: "event", recordedKeys: [] } as unknown as OfflineSnapshot,
    () => current,
  );
  await transactionRequested.promise;
  current = false;
  ready.onsuccess?.();
  await expect(write).rejects.toMatchObject({ name: "AbortError" });
  expect(put).not.toHaveBeenCalled();
});

it("guards delayed snapshot, queue, and ack writes via durable IndexedDB generation and locks even when localStorage throws QuotaExceededError and BroadcastChannel is absent", async () => {
  const { indexedDB, counts } = createInMemoryIndexedDB();
  vi.stubGlobal("indexedDB", indexedDB);
  vi.stubGlobal("BroadcastChannel", undefined);
  vi.stubGlobal("navigator", { locks: createFakeLocks() });
  vi.stubGlobal("localStorage", {
    getItem() {
      return null;
    },
    setItem() {
      throw new DOMException("Storage quota exceeded", "QuotaExceededError");
    },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true })),
  );

  // Simulate an open peer scanner tab with its own module state and window.
  vi.stubGlobal("window", new EventTarget());
  vi.resetModules();
  const peerModule = await import("@/components/admin/event-attendance/offline-store");
  const peerSession = peerModule.createScannerSession();
  const invalidated = vi.fn();
  const unsubscribe = peerSession.subscribe(invalidated);
  try {
    expect(await peerSession.initialize()).toBe(true);
    const guard = peerSession.writeGuard();

    // Sign-out runs in another tab while localStorage throws QuotaExceededError.
    vi.stubGlobal("window", new EventTarget());
    const signOutPromise = signOutOffline();
    // Delayed preparation races concurrently behind the cross-tab lock.
    const delayedSnapshot = peerModule.saveSnapshot(
      {
        actor: "synthetic",
        code: "event",
        registrations: [],
        sessions: [],
        recordedKeys: [],
      } as unknown as OfflineSnapshot,
      guard,
    );
    await expect(signOutPromise).resolves.toBeUndefined();
    await expect(delayedSnapshot).rejects.toMatchObject({ name: "AbortError" });

    // Delayed offline queue write and delayed sync acknowledgement also abort cleanly.
    const delayedAttempt: QueuedAttempt = {
      actor: "synthetic",
      code: "event",
      eventId: "event-1",
      attemptId: "delayed-1",
      sessionId: "session-1",
      registrationId: "reg-1",
      passHash: "hash-1",
      capturedAt: new Date().toISOString(),
      preparedAt: new Date().toISOString(),
    };
    await expect(enqueueAttempt(delayedAttempt, guard)).rejects.toMatchObject({
      name: "AbortError",
    });
    await expect(
      acknowledge("synthetic", "event", [{ attemptId: "delayed-1", status: "accepted" }], guard),
    ).rejects.toMatchObject({ name: "AbortError" });
    await expect(resolveAttempt("synthetic", "event", "delayed-1", guard)).rejects.toMatchObject({
      name: "AbortError",
    });

    expect(counts()).toEqual([0, 0, 0]);
    expect(invalidated).toHaveBeenCalledOnce();
    expect(peerSession.isCurrent()).toBe(false);
    // Ensure a fresh session after sign-out can still write normally.
    const nextSession = createScannerSession();
    expect(await nextSession.initialize()).toBe(true);
    await expect(
      saveSnapshot(
        {
          actor: "synthetic",
          code: "event",
          registrations: [],
          sessions: [],
          recordedKeys: [],
        } as unknown as OfflineSnapshot,
        nextSession.writeGuard(),
      ),
    ).resolves.toBeUndefined();
    expect(counts()).toEqual([1, 0, 0]);
  } finally {
    unsubscribe();
  }
});

it("separates paused roster writes from current-generation settlement and never recreates rows after clear", async () => {
  const { indexedDB, counts } = createInMemoryIndexedDB();
  vi.stubGlobal("indexedDB", indexedDB);
  vi.stubGlobal("BroadcastChannel", undefined);
  vi.stubGlobal("navigator", { locks: createFakeLocks() });
  const entries = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => entries.get(k) ?? null,
    setItem: (k: string, v: string) => entries.set(k, v),
  });
  vi.stubGlobal("window", new EventTarget());

  const session = createScannerSession();
  expect(await session.initialize()).toBe(true);
  let paused = false;
  const rosterGuard = session.writeGuard(() => !paused);
  const settlementGuard = session.writeGuard();

  const snapshot = {
    actor: "synthetic",
    code: "event",
    deviceId: "device-1",
    registrations: [],
    sessions: [],
    recordedKeys: [],
  } as unknown as OfflineSnapshot;
  const attempt = (attemptId: string, registrationId: string): QueuedAttempt => ({
    actor: "synthetic",
    code: "event",
    eventId: "event-1",
    attemptId,
    sessionId: "session-1",
    registrationId,
    passHash: "hash-1",
    capturedAt: new Date().toISOString(),
    preparedAt: new Date().toISOString(),
  });

  await saveSnapshot(snapshot, rosterGuard);
  await expect(enqueueAttempt(attempt("a-acc", "reg-1"), rosterGuard)).resolves.toBe("saved");
  await expect(enqueueAttempt(attempt("a-rev", "reg-2"), rosterGuard)).resolves.toBe("saved");
  expect(counts()).toEqual([1, 2, 2]);

  // Begin sign-out pause: new roster/queue writes abort, while settling existing rows succeeds.
  paused = true;
  await expect(saveSnapshot(snapshot, rosterGuard)).rejects.toMatchObject({ name: "AbortError" });
  await expect(enqueueAttempt(attempt("a-new", "reg-3"), rosterGuard)).rejects.toMatchObject({
    name: "AbortError",
  });

  await acknowledge(
    "synthetic",
    "event",
    [
      { attemptId: "a-acc", status: "accepted" },
      { attemptId: "a-rev", status: "needs review", message: "Outside window" },
    ],
    settlementGuard,
  );
  expect(await queuedAttempts("synthetic", "event")).toMatchObject([
    { attemptId: "a-rev", ack: { attemptId: "a-rev", status: "needs review" } },
  ]);
  expect(counts()).toEqual([1, 1, 2]);

  await resolveAttempt("synthetic", "event", "a-rev", settlementGuard);
  expect(await queuedAttempts("synthetic", "event")).toEqual([]);
  expect(counts()).toEqual([1, 0, 1]);

  // Same-generation clear followed by delayed acks/resolves must never recreate rows.
  await clearOffline("synthetic", "event");
  expect(counts()).toEqual([0, 0, 0]);
  await acknowledge(
    "synthetic",
    "event",
    [
      { attemptId: "a-acc", status: "accepted" },
      { attemptId: "a-rev", status: "needs review", message: "Late" },
    ],
    settlementGuard,
  );
  await resolveAttempt("synthetic", "event", "a-rev", settlementGuard);
  expect(counts()).toEqual([0, 0, 0]);
});

it("fails closed on pre-entry navigator.locks.request rejection so delayed cross-tab writes cannot persist after clear under quota", async () => {
  const baseDb = createInMemoryIndexedDB();
  let openGate: Promise<void> | null = null;
  let onMainOpen: (() => void) | null = null;
  const gatedIndexedDB = {
    open(name: string) {
      if (name === "fte-event-attendance-v1" && openGate) {
        const gate = openGate;
        openGate = null;
        onMainOpen?.();
        const request: {
          result?: unknown;
          onupgradeneeded?: () => void;
          onsuccess?: () => void;
        } = {};
        void gate.then(() => {
          const inner = baseDb.indexedDB.open(name);
          inner.onupgradeneeded = () => {
            request.result = inner.result;
            request.onupgradeneeded?.();
          };
          inner.onsuccess = () => {
            request.result = inner.result;
            request.onsuccess?.();
          };
        });
        return request;
      }
      return baseDb.indexedDB.open(name);
    },
  };
  const realLocks = createFakeLocks();
  vi.stubGlobal("indexedDB", gatedIndexedDB);
  vi.stubGlobal("BroadcastChannel", undefined);
  vi.stubGlobal("navigator", { locks: realLocks });
  vi.stubGlobal("localStorage", {
    getItem: () => null,
    setItem() {
      throw new DOMException("Storage quota exceeded", "QuotaExceededError");
    },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true })),
  );

  const snapshot = {
    actor: "synthetic",
    code: "event",
    registrations: [],
    sessions: [],
    recordedKeys: [],
  } as unknown as OfflineSnapshot;
  const attempt: QueuedAttempt = {
    actor: "synthetic",
    code: "event",
    eventId: "event-1",
    attemptId: "delayed-lock-1",
    sessionId: "session-1",
    registrationId: "reg-1",
    passHash: "hash-1",
    capturedAt: new Date().toISOString(),
    preparedAt: new Date().toISOString(),
  };

  vi.stubGlobal("window", new EventTarget());
  vi.resetModules();
  const peerModule = await import("@/components/admin/event-attendance/offline-store");
  const peerSession = peerModule.createScannerSession();
  const peerInvalidated = vi.fn();
  const unsubscribe = peerSession.subscribe(peerInvalidated);
  try {
    expect(await peerSession.initialize()).toBe(true);
    const peerGuard = peerSession.writeGuard();

    // Case 1: peer locks.request rejects before entry while sign-out clears under quota.
    vi.stubGlobal("navigator", {
      locks: {
        request: vi.fn(async () => {
          throw new DOMException("Lock unavailable", "AbortError");
        }),
      },
    });
    await expect(peerModule.saveSnapshot(snapshot, peerGuard)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(await peerSession.verify()).toBe(false);
    expect(peerInvalidated).toHaveBeenCalledOnce();
    expect(peerSession.isCurrent()).toBe(false);

    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("navigator", { locks: realLocks });
    await expect(signOutOffline()).resolves.toBeUndefined();
    expect(baseDb.counts()).toEqual([0, 0, 0]);

    // Case 2: peer holds shared lock while sign-out locks.request rejects before entry.
    vi.stubGlobal("window", new EventTarget());
    const activePeer = peerModule.createScannerSession();
    expect(await activePeer.initialize()).toBe(true);
    const activeGuard = activePeer.writeGuard();
    const gate = Promise.withResolvers<void>();
    const reachedOpen = Promise.withResolvers<void>();
    openGate = gate.promise;
    onMainOpen = () => reachedOpen.resolve();
    const pendingWrite = peerModule.enqueueAttempt(attempt, activeGuard);
    await reachedOpen.promise;

    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("navigator", {
      locks: {
        request: vi.fn(async () => {
          throw new DOMException("Lock acquire aborted", "AbortError");
        }),
      },
    });
    await expect(signOutOffline()).rejects.toMatchObject({ name: "AbortError" });
    gate.resolve();
    await expect(pendingWrite).resolves.toBe("saved");
    expect(baseDb.counts()).toEqual([0, 1, 1]);

    // Case 3: pre-entry SecurityError with accessible IndexedDB fails closed on both sides.
    vi.stubGlobal("navigator", {
      locks: {
        request: vi.fn(async () => {
          throw new DOMException("Locks denied", "SecurityError");
        }),
      },
    });
    await expect(peerModule.saveSnapshot(snapshot, activeGuard)).rejects.toMatchObject({
      name: "SecurityError",
    });
    await expect(signOutOffline()).rejects.toMatchObject({ name: "SecurityError" });
    expect(baseDb.counts()).toEqual([0, 1, 1]);
  } finally {
    unsubscribe();
  }
});

it("blocks deferred peer saveSnapshot and enqueueAttempt after logout without Web Locks, writable storage, or BroadcastChannel while allowing fresh G1 writes", async () => {
  const baseDb = createInMemoryIndexedDB();
  let openGate: Promise<void> | null = null;
  let onMainOpen: (() => void) | null = null;
  const gatedIndexedDB = {
    open(name: string) {
      if (name === "fte-event-attendance-v1" && openGate) {
        const gate = openGate;
        const hit = onMainOpen;
        openGate = null;
        onMainOpen = null;
        hit?.();
        const request: {
          result?: unknown;
          onupgradeneeded?: () => void;
          onsuccess?: () => void;
        } = {};
        void gate.then(() => {
          const inner = baseDb.indexedDB.open(name);
          inner.onupgradeneeded = () => {
            request.result = inner.result;
            request.onupgradeneeded?.();
          };
          inner.onsuccess = () => {
            request.result = inner.result;
            request.onsuccess?.();
          };
        });
        return request;
      }
      return baseDb.indexedDB.open(name);
    },
  };

  vi.stubGlobal("indexedDB", gatedIndexedDB);
  vi.stubGlobal("BroadcastChannel", undefined);
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("localStorage", {
    getItem: () => null,
    setItem() {
      throw new DOMException("Storage quota exceeded", "QuotaExceededError");
    },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true })),
  );

  const makeSnapshot = (revision: number) =>
    ({
      actor: "synthetic",
      code: "event",
      deviceId: `dev-${revision}`,
      revision,
      registrations: [],
      sessions: [],
      recordedKeys: [],
    }) as unknown as OfflineSnapshot;

  const makeAttempt = (attemptId: string, registrationId: string): QueuedAttempt => ({
    actor: "synthetic",
    code: "event",
    eventId: "event-1",
    attemptId,
    sessionId: "session-1",
    registrationId,
    passHash: "hash-1",
    capturedAt: new Date().toISOString(),
    preparedAt: new Date().toISOString(),
  });

  // Case 1: G0 peer stalls opening attendance DB on saveSnapshot; logout persists G1 and fresh G1 saves rev 2.
  vi.stubGlobal("window", new EventTarget());
  vi.resetModules();
  const peerSnapshotModule = await import("@/components/admin/event-attendance/offline-store");
  const g0SnapshotSession = peerSnapshotModule.createScannerSession();
  const g0SnapshotInvalidated = vi.fn();
  const unsub1 = g0SnapshotSession.subscribe(g0SnapshotInvalidated);

  // Case 2 setup uses a second isolated peer module initialized after the first sign-out.
  let unsub2: (() => void) | undefined;
  let unsub3: (() => void) | undefined;
  try {
    expect(await g0SnapshotSession.initialize()).toBe(true);
    const saveGate = Promise.withResolvers<void>();
    const saveReachedOpen = Promise.withResolvers<void>();
    openGate = saveGate.promise;
    onMainOpen = () => saveReachedOpen.resolve();
    const heldSave = peerSnapshotModule.saveSnapshot(
      makeSnapshot(1),
      g0SnapshotSession.writeGuard(),
    );
    await saveReachedOpen.promise;

    vi.stubGlobal("window", new EventTarget());
    await expect(signOutOffline()).resolves.toBeUndefined();
    expect(baseDb.counts()).toEqual([0, 0, 0]);

    const g1Session = createScannerSession();
    expect(await g1Session.initialize()).toBe(true);
    await expect(saveSnapshot(makeSnapshot(2), g1Session.writeGuard())).resolves.toBeUndefined();
    expect(baseDb.counts()).toEqual([1, 0, 0]);
    expect((baseDb.entry("snapshots", "synthetic:event") as { revision?: number })?.revision).toBe(
      2,
    );

    saveGate.resolve();
    await expect(heldSave).rejects.toMatchObject({ name: "AbortError" });
    expect(g0SnapshotInvalidated).toHaveBeenCalledOnce();
    expect(g0SnapshotSession.isCurrent()).toBe(false);
    expect(baseDb.counts()).toEqual([1, 0, 0]);
    expect((baseDb.entry("snapshots", "synthetic:event") as { revision?: number })?.revision).toBe(
      2,
    );

    // Case 2: peer stalls opening attendance DB on enqueueAttempt; logout clears and persists G2; fresh G2 enqueues.
    vi.stubGlobal("window", new EventTarget());
    vi.resetModules();
    const peerEnqueueModule = await import("@/components/admin/event-attendance/offline-store");
    const g1EnqueueSession = peerEnqueueModule.createScannerSession();
    const g1EnqueueInvalidated = vi.fn();
    unsub2 = g1EnqueueSession.subscribe(g1EnqueueInvalidated);
    expect(await g1EnqueueSession.initialize()).toBe(true);

    const enqueueGate = Promise.withResolvers<void>();
    const enqueueReachedOpen = Promise.withResolvers<void>();
    openGate = enqueueGate.promise;
    onMainOpen = () => enqueueReachedOpen.resolve();
    const heldEnqueue = peerEnqueueModule.enqueueAttempt(
      makeAttempt("stale-g1-attempt", "reg-stale"),
      g1EnqueueSession.writeGuard(),
    );
    await enqueueReachedOpen.promise;

    vi.stubGlobal("window", new EventTarget());
    await expect(signOutOffline()).resolves.toBeUndefined();
    expect(baseDb.counts()).toEqual([0, 0, 0]);

    const g2Session = createScannerSession();
    expect(await g2Session.initialize()).toBe(true);
    await expect(
      enqueueAttempt(makeAttempt("fresh-g2-attempt", "reg-fresh"), g2Session.writeGuard()),
    ).resolves.toBe("saved");
    expect(baseDb.counts()).toEqual([0, 1, 1]);

    enqueueGate.resolve();
    await expect(heldEnqueue).rejects.toMatchObject({ name: "AbortError" });
    expect(g1EnqueueInvalidated).toHaveBeenCalledOnce();
    expect(g1EnqueueSession.isCurrent()).toBe(false);
    expect(baseDb.counts()).toEqual([0, 1, 1]);
    expect((await queuedAttempts("synthetic", "event")).map((a) => a.attemptId)).toEqual([
      "fresh-g2-attempt",
    ]);

    // Case 3: releasing held peer writes into an empty post-logout DB leaves zero rows.
    const pendingClear = await clearOffline("synthetic", "event").catch((error: unknown) => error);
    expect(pendingClear).toBeInstanceOf(PendingOfflineEvidenceError);
    await clearOffline("synthetic", "event", pendingClear as PendingOfflineEvidenceError);
    vi.stubGlobal("window", new EventTarget());
    vi.resetModules();
    const peerEmptyModule = await import("@/components/admin/event-attendance/offline-store");
    const emptyPeerSession = peerEmptyModule.createScannerSession();
    const emptyPeerInvalidated = vi.fn();
    unsub3 = emptyPeerSession.subscribe(emptyPeerInvalidated);
    expect(await emptyPeerSession.initialize()).toBe(true);

    const emptyGate = Promise.withResolvers<void>();
    const emptyReachedOpen = Promise.withResolvers<void>();
    openGate = emptyGate.promise;
    onMainOpen = () => emptyReachedOpen.resolve();
    const heldAfterEmptyLogout = peerEmptyModule.saveSnapshot(
      makeSnapshot(3),
      emptyPeerSession.writeGuard(),
    );
    await emptyReachedOpen.promise;

    vi.stubGlobal("window", new EventTarget());
    await expect(signOutOffline()).resolves.toBeUndefined();
    emptyGate.resolve();
    await expect(heldAfterEmptyLogout).rejects.toMatchObject({ name: "AbortError" });
    expect(emptyPeerInvalidated).toHaveBeenCalledOnce();
    expect(emptyPeerSession.isCurrent()).toBe(false);
    expect(baseDb.counts()).toEqual([0, 0, 0]);
  } finally {
    unsub1();
    unsub2?.();
    unsub3?.();
  }
});
