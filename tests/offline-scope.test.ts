import { afterEach, describe, expect, it, vi } from "vitest";
import type { OfflineSnapshot } from "@/domain/event-pass";
import {
  OfflineReleaseQueueFullError,
  PendingOfflineEvidenceError,
  StaleOfflineScopeError,
  acknowledge,
  acknowledgeRetiredDevices,
  clearOffline,
  createScannerSession,
  enqueueAttempt,
  maxCompensationDeviceReleases,
  maxPendingDeviceReleases,
  readOfflineScope,
  readSnapshot,
  reserveOfflineScope,
  reserveOfflinePreparation,
  saveSnapshot,
  signOutGenerationKey,
  signOutOffline,
  type PendingDeviceRelease,
  type QueuedAttempt,
} from "@/components/admin/event-attendance/offline-store";

type FakeDbOptions = {
  legacyV1?: boolean;
  abortPut?: (store: string, key: string) => boolean;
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

  let openGate: Promise<void> | null = null;
  let onOpenGateHit: (() => void) | null = null;

  const snapshotDb = (name: string) => {
    const stores = databases.get(name);
    if (!stores) return new Map<string, Map<string, unknown>>();
    return new Map(
      [...stores.entries()].map(([storeName, entries]) => [storeName, new Map(entries)]),
    );
  };

  const txQueues = new Map<
    string,
    {
      active: Array<{ stores: Set<string>; mode: IDBTransactionMode }>;
      waiting: Array<{ stores: Set<string>; mode: IDBTransactionMode; activate: () => void }>;
    }
  >();

  const getQueue = (name: string) => {
    let q = txQueues.get(name);
    if (!q) {
      q = { active: [], waiting: [] };
      txQueues.set(name, q);
    }
    return q;
  };

  const conflicts = (
    a: { stores: Set<string>; mode: IDBTransactionMode },
    b: { stores: Set<string>; mode: IDBTransactionMode },
  ) => {
    if (a.mode === "readonly" && b.mode === "readonly") return false;
    for (const s of a.stores) if (b.stores.has(s)) return true;
    return false;
  };

  const pumpQueue = (name: string) => {
    const q = getQueue(name);
    while (q.waiting.length > 0) {
      const next = q.waiting[0]!;
      if (q.active.some((a) => conflicts(a, next))) break;
      q.waiting.shift();
      q.active.push(next);
      next.activate();
    }
  };

  const openNow = (name: string) => {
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
        transaction(storeNames: string[] | string, mode: IDBTransactionMode = "readonly") {
          const scopeList = Array.isArray(storeNames) ? storeNames : [storeNames];
          const scopeSet = new Set(scopeList);
          let before: Map<string, Map<string, unknown>> | null = null;
          let active = false;
          let pending = 0;
          let settled = false;
          let aborted = false;
          const deferredOps: Array<() => void> = [];
          const entry = {
            stores: scopeSet,
            mode,
            activate: () => {
              active = true;
              if (aborted) {
                releaseEntry();
                return;
              }
              if (mode === "readwrite") before = snapshotDb(name);
              const ops = deferredOps.splice(0);
              for (const op of ops) runOp(op);
              if (pending === 0 && !aborted && !settled) {
                settled = true;
                releaseEntry();
                tx.oncomplete?.();
              }
            },
          };
          const releaseEntry = () => {
            const q = getQueue(name);
            const waitIdx = q.waiting.indexOf(entry);
            if (waitIdx >= 0) q.waiting.splice(waitIdx, 1);
            const idx = q.active.indexOf(entry);
            if (idx >= 0) q.active.splice(idx, 1);
            pumpQueue(name);
          };
          const runOp = (fn: () => void) => {
            pending++;
            queueMicrotask(() => {
              if (!aborted && !settled) fn();
              pending--;
              if (pending === 0 && !aborted && !settled) {
                settled = true;
                releaseEntry();
                tx.oncomplete?.();
              }
            });
          };
          const schedule = (fn: () => void) => {
            if (active) runOp(fn);
            else deferredOps.push(fn);
          };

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
              if (before) {
                const currentStores = databases.get(name)!;
                currentStores.clear();
                for (const [k, v] of before.entries()) currentStores.set(k, v);
              }
              releaseEntry();
              queueMicrotask(() => tx.onabort?.());
            },
            objectStore(storeName: string) {
              if (!scopeSet.has(storeName)) {
                throw new DOMException(
                  `Store ${storeName} not in transaction scope`,
                  "NotFoundError",
                );
              }
              const getMap = () => {
                const map = databases.get(name)?.get(storeName);
                if (!map) {
                  throw new DOMException(`Missing object store ${storeName}`, "NotFoundError");
                }
                return map;
              };
              return {
                get(k: string) {
                  const req: { result?: unknown; onsuccess?: () => void } = {};
                  schedule(() => {
                    req.result = getMap().get(k);
                    req.onsuccess?.();
                  });
                  return req;
                },
                getAll() {
                  const req: { result?: unknown[]; onsuccess?: () => void } = {};
                  schedule(() => {
                    req.result = [...getMap().values()];
                    req.onsuccess?.();
                  });
                  return req;
                },
                put(value: unknown, k: string) {
                  const req: { onsuccess?: () => void } = {};
                  schedule(() => {
                    if (options.abortPut?.(storeName, k)) return tx.abort();
                    getMap().set(k, value);
                    req.onsuccess?.();
                  });
                  return req;
                },
                add(value: unknown, k: string) {
                  const req: { onsuccess?: () => void } = {};
                  schedule(() => {
                    getMap().set(k, value);
                    req.onsuccess?.();
                  });
                  return req;
                },
                delete(k: string) {
                  const req: { onsuccess?: () => void } = {};
                  schedule(() => {
                    getMap().delete(k);
                    req.onsuccess?.();
                  });
                  return req;
                },
                openCursor() {
                  let entries: Array<[string, unknown]> | null = null;
                  let index = 0;
                  const req: { result?: unknown; onsuccess?: () => void } = {};
                  const next = () => {
                    schedule(() => {
                      const map = getMap();
                      if (!entries) entries = [...map.entries()];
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

          const q = getQueue(name);
          q.waiting.push(entry);
          queueMicrotask(() => pumpQueue(name));
          return tx;
        },
      };
      request.onsuccess?.();
    });
    return request;
  };

  const indexedDB = {
    open(name: string) {
      if (name === "fte-event-attendance-v1" && openGate) {
        const gate = openGate;
        const hit = onOpenGateHit;
        openGate = null;
        onOpenGateHit = null;
        hit?.();
        const request: {
          result?: unknown;
          onupgradeneeded?: () => void;
          onsuccess?: () => void;
        } = {};
        void gate.then(() => {
          const inner = openNow(name);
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
      return openNow(name);
    },
  };

  const gateNextOpen = () => {
    const gate = Promise.withResolvers<void>();
    const reached = Promise.withResolvers<void>();
    openGate = gate.promise;
    onOpenGateHit = () => reached.resolve();
    return { reached: reached.promise, release: gate.resolve };
  };

  const counts = () => {
    const stores = databases.get("fte-event-attendance-v1");
    return ["snapshots", "attempts", "markers"].map((s) => stores?.get(s)?.size ?? 0);
  };

  const storeEntries = (storeName: "snapshots" | "attempts" | "markers" | "meta") => {
    const map = databases.get("fte-event-attendance-v1")?.get(storeName);
    return map ? [...map.entries()] : [];
  };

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

  return { indexedDB, gateNextOpen, counts, storeEntries, seed };
}

function installDegradedEnvironment(indexedDB: unknown) {
  vi.stubGlobal("indexedDB", indexedDB);
  vi.stubGlobal("BroadcastChannel", undefined);
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("localStorage", {
    getItem() {
      throw new DOMException("Storage denied", "SecurityError");
    },
    setItem() {
      throw new DOMException("Storage denied", "SecurityError");
    },
  });
  vi.stubGlobal("window", new EventTarget());
}

function makeSnapshot(
  deviceId: string,
  options: {
    actor?: string;
    code?: string;
    revision?: number;
    expiresInMs?: number;
    preparedAt?: string;
    registrations?: OfflineSnapshot["registrations"];
    recordedKeys?: string[];
  } = {},
): OfflineSnapshot {
  const actor = options.actor ?? "actor-1";
  const code = options.code ?? "EV1";
  const preparedAt = options.preparedAt ?? new Date().toISOString();
  return {
    actor,
    code,
    deviceId,
    eventId: `event-${code}`,
    title: `Synthetic ${code}`,
    revision: options.revision ?? 1,
    expiresAt: new Date(Date.now() + (options.expiresInMs ?? 3600_000)).toISOString(),
    preparedAt,
    sessions: [
      {
        id: "session-1",
        title: "AM In",
        opensAt: new Date(Date.now() - 60_000).toISOString(),
        closesAt: new Date(Date.now() + 3600_000).toISOString(),
      },
    ],
    registrations: options.registrations ?? [
      {
        id: "reg-1",
        eventId: `event-${code}`,
        passHash: "hash-1",
        version: 1,
        createdAt: preparedAt,
        student: { studentId: "S-1", name: "Student One" },
      },
      {
        id: "reg-2",
        eventId: `event-${code}`,
        passHash: "hash-2",
        version: 1,
        createdAt: preparedAt,
        student: { studentId: "S-2", name: "Student Two" },
      },
      {
        id: "reg-3",
        eventId: `event-${code}`,
        passHash: "hash-3",
        version: 1,
        createdAt: preparedAt,
        student: { studentId: "S-3", name: "Student Three" },
      },
    ],
    recordedKeys: options.recordedKeys ?? ["session-1:S-1"],
  };
}

function makeAttempt(
  attemptId: string,
  options: {
    actor?: string;
    code?: string;
    registrationId?: string;
    passHash?: string;
    preparedAt?: string;
  } = {},
): QueuedAttempt {
  const actor = options.actor ?? "actor-1";
  const code = options.code ?? "EV1";
  return {
    actor,
    code,
    eventId: `event-${code}`,
    attemptId,
    sessionId: "session-1",
    registrationId: options.registrationId ?? "reg-2",
    passHash: options.passHash ?? "hash-2",
    capturedAt: new Date().toISOString(),
    preparedAt: options.preparedAt ?? new Date().toISOString(),
    source: "scan",
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe.each([
  { label: "standard v1 DB with meta store", legacyV1: false },
  { label: "legacy pre-existing v1 DB without meta store", legacyV1: true },
])("per-(actor,event) offline scope isolation ($label)", ({ legacyV1 }) => {
  it("atomically reserves/reuses one device UUID across two independent peers without locks, localStorage, or BroadcastChannel and rejects stale save/enqueue after clear", async () => {
    const db = createFakeIndexedDB({ legacyV1 });
    installDegradedEnvironment(db.indexedDB);

    vi.resetModules();
    const peerA = await import("@/components/admin/event-attendance/offline-store");
    vi.stubGlobal("window", new EventTarget());
    vi.resetModules();
    const peerB = await import("@/components/admin/event-attendance/offline-store");

    const sessionA = peerA.createScannerSession();
    const sessionB = peerB.createScannerSession();
    expect(await sessionA.initialize()).toBe(true);
    expect(await sessionB.initialize()).toBe(true);
    const guardA = sessionA.writeGuard();
    const guardB = sessionB.writeGuard();

    // Concurrent/repeated reservations before prepare GET share one random UUID.
    const [idA, idB] = await Promise.all([
      peerA.reserveOfflineScope("actor-1", "EV1", guardA),
      peerB.reserveOfflineScope("actor-1", "EV1", guardB),
    ]);
    expect(idA).toBeTruthy();
    expect(idB).toBe(idA);

    // Current token writes succeed; marker cleanup preserves legacy scope metadata.
    const snap1 = makeSnapshot(idA, {
      revision: 1,
      preparedAt: "2026-12-12T08:00:00.000Z",
    });
    await expect(peerA.saveSnapshot(snap1, guardA, idA)).resolves.toBeUndefined();
    await expect(
      peerA.enqueueAttempt(makeAttempt("att-1", { preparedAt: snap1.preparedAt }), guardA, idA),
    ).resolves.toBe("saved");

    // Re-prepare without clear reuses the same active ID and preserves queued attempt marker.
    expect(await peerB.reserveOfflineScope("actor-1", "EV1", guardB)).toBe(idA);
    const snap2 = makeSnapshot(idA, {
      revision: 2,
      preparedAt: "2026-12-12T08:05:00.000Z",
    });
    await expect(peerB.saveSnapshot(snap2, guardB, idA)).resolves.toBeUndefined();
    await expect(
      peerA.enqueueAttempt(makeAttempt("att-1-dup", { preparedAt: snap2.preparedAt }), guardA, idA),
    ).resolves.toBe("queued");

    // Stalled peer A enqueueAttempt (started BEFORE clearOffline!) and saveSnapshot holding stale idA both fail closed.
    const enqueueGate = db.gateNextOpen();
    const deferredEnqueue = peerA.enqueueAttempt(
      makeAttempt("stale-att", { registrationId: "reg-2", preparedAt: snap2.preparedAt }),
      guardA,
      idA,
    );
    await enqueueGate.reached;

    // Peer B confirms clear (consent-checked) while Peer A's enqueueAttempt is stalled opening IDB;
    // idA is atomically retired into pendingReleases.
    const pendingErr = await peerB
      .clearOffline("actor-1", "EV1", undefined, guardB)
      .catch((e: unknown) => e);
    expect(pendingErr).toBeInstanceOf(peerB.PendingOfflineEvidenceError);
    await peerB.clearOffline("actor-1", "EV1", pendingErr as PendingOfflineEvidenceError, guardB);

    const stateAfterClear = await peerB.readOfflineScope("actor-1", "EV1");
    expect(stateAfterClear.activeDeviceId).toBeNull();
    expect(stateAfterClear.snapshot).toBeUndefined();
    expect(stateAfterClear.pendingCount).toBe(0);
    expect(stateAfterClear.reviewCount).toBe(0);
    expect(stateAfterClear.pendingReleases).toHaveLength(1);
    const firstRelease = stateAfterClear.pendingReleases[0]!;
    expect(firstRelease.deviceId).toBe(idA);
    expect(typeof firstRelease.releaseId).toBe("string");
    expect(firstRelease.releaseId.length).toBeGreaterThan(0);

    // Releasing Peer A's stalled enqueueAttempt aborts inside its write tx on stale idA.
    enqueueGate.release();
    const enqueueErr = await deferredEnqueue.catch((e: unknown) => e);
    expect(enqueueErr).toBeInstanceOf(peerA.StaleOfflineScopeError);
    expect(JSON.stringify(enqueueErr)).not.toMatch(/actor-1|EV1|stale-att|reg-2/);
    expect((enqueueErr as Error).message).not.toMatch(/actor-1|EV1|stale-att|reg-2/);
    expect(await peerB.queuedAttempts("actor-1", "EV1")).toEqual([]);

    // Start delayed peer A saveSnapshot for stale idA BEFORE peer B re-prepares, stalling across IDB open.
    const saveGate = db.gateNextOpen();
    const deferredSave = peerA.saveSnapshot(makeSnapshot(idA, { revision: 1 }), guardA, idA);
    await saveGate.reached;

    // Explicit fresh prepare mints a distinct ID while preserving pendingReleases for idA.
    const idFresh = await peerB.reserveOfflineScope("actor-1", "EV1", guardB);
    expect(idFresh).not.toBe(idA);
    const freshSnap = makeSnapshot(idFresh, {
      revision: 3,
      preparedAt: "2026-12-12T08:10:00.000Z",
    });
    await peerB.saveSnapshot(freshSnap, guardB, idFresh);

    // Releasing delayed peer A saveSnapshot rejects without overwriting fresh snapshot,
    // and mints a fresh opaque releaseId for compensating clear-device on idA only.
    saveGate.release();
    await expect(deferredSave).rejects.toBeInstanceOf(peerA.StaleOfflineScopeError);

    const stateAfterStaleSave = await peerB.readOfflineScope("actor-1", "EV1");
    expect(stateAfterStaleSave.activeDeviceId).toBe(idFresh);
    expect(stateAfterStaleSave.snapshot?.deviceId).toBe(idFresh);
    expect(stateAfterStaleSave.snapshot?.revision).toBe(3);
    expect(stateAfterStaleSave.pendingReleases).toHaveLength(1);
    const secondRelease = stateAfterStaleSave.pendingReleases[0]!;
    expect(secondRelease.deviceId).toBe(idA);
    expect(secondRelease.releaseId.length).toBeGreaterThan(0);
    expect(secondRelease.releaseId).not.toBe(firstRelease.releaseId);

    // String-only bypass, legacy numeric shape, empty releaseId, and stale release object all fail closed.
    expect(
      await peerB.acknowledgeRetiredDevices(
        "actor-1",
        "EV1",
        [idA as unknown as PendingDeviceRelease],
        guardB,
      ),
    ).toEqual([secondRelease]);
    expect(
      await peerB.acknowledgeRetiredDevices(
        "actor-1",
        "EV1",
        [{ deviceId: idA, revision: 2 } as unknown as PendingDeviceRelease],
        guardB,
      ),
    ).toEqual([secondRelease]);
    expect(
      await peerB.acknowledgeRetiredDevices(
        "actor-1",
        "EV1",
        [{ deviceId: idA, releaseId: "" }],
        guardB,
      ),
    ).toEqual([secondRelease]);
    expect(await peerB.acknowledgeRetiredDevices("actor-1", "EV1", [firstRelease], guardB)).toEqual(
      [secondRelease],
    );

    // Compensating clear-device succeeds for the exact current release object without touching idFresh.
    expect(
      await peerB.acknowledgeRetiredDevices("actor-1", "EV1", [secondRelease], guardB),
    ).toEqual([]);
    const finalState = await peerB.readOfflineScope("actor-1", "EV1");
    expect(finalState.activeDeviceId).toBe(idFresh);
    expect(finalState.snapshot?.deviceId).toBe(idFresh);
    expect(finalState.pendingReleases).toEqual([]);
    // Fresh token writes continue normally.
    await expect(
      peerB.enqueueAttempt(
        makeAttempt("fresh-att", { preparedAt: freshSnap.preparedAt }),
        guardB,
        idFresh,
      ),
    ).resolves.toBe("saved");
    expect((await peerB.readOfflineScope("actor-1", "EV1")).pendingCount).toBe(1);
  });

  it("rejects stale-first scans after same-device peer re-prepare without writing markers or attempts while allowing unchanged and fresh controls", async () => {
    const db = createFakeIndexedDB({ legacyV1 });
    installDegradedEnvironment(db.indexedDB);

    vi.resetModules();
    const peerA = await import("@/components/admin/event-attendance/offline-store");
    vi.stubGlobal("window", new EventTarget());
    vi.resetModules();
    const peerB = await import("@/components/admin/event-attendance/offline-store");

    const sessionA = peerA.createScannerSession();
    const sessionB = peerB.createScannerSession();
    expect(await sessionA.initialize()).toBe(true);
    expect(await sessionB.initialize()).toBe(true);
    const guardA = sessionA.writeGuard();
    const guardB = sessionB.writeGuard();

    // Case 1: Peer B re-prepares under the same device ID with changed preparedAt and revokes the only registration.
    const revokedId = await peerA.reserveOfflineScope("actor-1", "EV-REV", guardA);
    expect(await peerB.reserveOfflineScope("actor-1", "EV-REV", guardB)).toBe(revokedId);
    const snapRev1 = makeSnapshot(revokedId, {
      code: "EV-REV",
      revision: 1,
      preparedAt: "2026-12-12T08:00:00.000Z",
      registrations: [
        {
          id: "reg-only",
          eventId: "event-EV-REV",
          passHash: "hash-only",
          version: 1,
          createdAt: "2026-12-12T08:00:00.000Z",
          student: { studentId: "S-ONLY", name: "Only Student" },
        },
      ],
      recordedKeys: [],
    });
    await peerA.saveSnapshot(snapRev1, guardA, revokedId);

    const snapRev2 = makeSnapshot(revokedId, {
      code: "EV-REV",
      revision: 2,
      preparedAt: "2026-12-12T08:05:00.000Z",
      registrations: [],
      recordedKeys: [],
    });

    // Stalled in-flight scan started before peer re-prepare must also abort atomically inside the tx.
    const reprepareGate = db.gateNextOpen();
    const stalledFirst = peerA.enqueueAttempt(
      makeAttempt("stale-inflight-only", {
        code: "EV-REV",
        registrationId: "reg-only",
        passHash: "hash-only",
        preparedAt: snapRev1.preparedAt,
      }),
      guardA,
      revokedId,
    );
    await reprepareGate.reached;

    await peerB.saveSnapshot(snapRev2, guardB, revokedId);
    reprepareGate.release();
    await expect(stalledFirst).rejects.toBeInstanceOf(peerA.StaleOfflineScopeError);

    // Peer A's immediate stale FIRST scan must reject via StaleOfflineScopeError and write neither marker nor attempt.
    const staleRevErr = await peerA
      .enqueueAttempt(
        makeAttempt("stale-first-only", {
          code: "EV-REV",
          registrationId: "reg-only",
          passHash: "hash-only",
          preparedAt: snapRev1.preparedAt,
        }),
        guardA,
        revokedId,
      )
      .catch((e: unknown) => e);
    expect(staleRevErr).toBeInstanceOf(peerA.StaleOfflineScopeError);
    expect((staleRevErr as Error).message).not.toMatch(/actor-1|EV-REV|stale-first-only|reg-only/);

    const revScope = await peerB.readOfflineScope("actor-1", "EV-REV");
    expect(revScope.activeDeviceId).toBe(revokedId);
    expect(revScope.snapshot?.preparedAt).toBe(snapRev2.preparedAt);
    expect(revScope.pendingCount).toBe(0);
    expect(revScope.attempts).toEqual([]);
    expect(db.storeEntries("markers").map(([k]) => k)).not.toContain(
      "actor-1:EV-REV:session-1:reg-only",
    );

    // Case 2: Unchanged control succeeds, peer re-prepare rejects stale-first + empty-token/preparedAt,
    // preserves existing queued attempts and recorded markers, and allows fresh scans on the new preparedAt.
    const id = await peerA.reserveOfflineScope("actor-1", "EV1", guardA);
    expect(await peerB.reserveOfflineScope("actor-1", "EV1", guardB)).toBe(id);
    const snap1 = makeSnapshot(id, {
      revision: 1,
      preparedAt: "2026-12-12T09:00:00.000Z",
      recordedKeys: ["session-1:S-1"],
    });
    await peerA.saveSnapshot(snap1, guardA, id);

    // Unchanged control: matching device + preparedAt saves normally.
    await expect(
      peerA.enqueueAttempt(
        makeAttempt("unchanged-att", { registrationId: "reg-2", preparedAt: snap1.preparedAt }),
        guardA,
        id,
      ),
    ).resolves.toBe("saved");

    // Peer B re-prepares with same device ID, new preparedAt, reg-3 revoked, and reg-4 added.
    const snap2 = makeSnapshot(id, {
      revision: 2,
      preparedAt: "2026-12-12T09:05:00.000Z",
      registrations: [
        ...snap1.registrations.filter((r) => r.id !== "reg-3"),
        {
          id: "reg-4",
          eventId: "event-EV1",
          passHash: "hash-4",
          version: 1,
          createdAt: "2026-12-12T09:05:00.000Z",
          student: { studentId: "S-4", name: "Student Four" },
        },
      ],
      recordedKeys: ["session-1:S-1"],
    });
    await peerB.saveSnapshot(snap2, guardB, id);

    // Stale FIRST scan on revoked reg-3 fails closed without creating a marker or attempt.
    await expect(
      peerA.enqueueAttempt(
        makeAttempt("stale-first-reg3", {
          registrationId: "reg-3",
          passHash: "hash-3",
          preparedAt: snap1.preparedAt,
        }),
        guardA,
        id,
      ),
    ).rejects.toBeInstanceOf(peerA.StaleOfflineScopeError);

    // Stale scan against existing recorded/queued markers also fails closed on stale preparedAt.
    await expect(
      peerA.enqueueAttempt(
        makeAttempt("stale-recorded-reg1", {
          registrationId: "reg-1",
          passHash: "hash-1",
          preparedAt: snap1.preparedAt,
        }),
        guardA,
        id,
      ),
    ).rejects.toBeInstanceOf(peerA.StaleOfflineScopeError);

    // Empty scopeToken and empty preparedAt fail closed without writing markers or attempts.
    await expect(
      peerB.enqueueAttempt(
        makeAttempt("empty-token-reg4", {
          registrationId: "reg-4",
          passHash: "hash-4",
          preparedAt: snap2.preparedAt,
        }),
        guardB,
        "",
      ),
    ).rejects.toBeInstanceOf(peerB.StaleOfflineScopeError);
    await expect(
      peerB.enqueueAttempt(
        makeAttempt("empty-prepared-reg4", {
          registrationId: "reg-4",
          passHash: "hash-4",
          preparedAt: "",
        }),
        guardB,
        id,
      ),
    ).rejects.toBeInstanceOf(peerB.StaleOfflineScopeError);

    expect(db.storeEntries("markers").map(([k]) => k)).not.toContain("actor-1:EV1:session-1:reg-3");
    expect(db.storeEntries("markers").map(([k]) => k)).not.toContain("actor-1:EV1:session-1:reg-4");
    expect((await peerB.queuedAttempts("actor-1", "EV1")).map((a) => a.attemptId)).toEqual([
      "unchanged-att",
    ]);

    // Fresh controls: new registration saves; preserved queued and recorded markers report accurately.
    await expect(
      peerB.enqueueAttempt(
        makeAttempt("fresh-reg4", {
          registrationId: "reg-4",
          passHash: "hash-4",
          preparedAt: snap2.preparedAt,
        }),
        guardB,
        id,
      ),
    ).resolves.toBe("saved");
    await expect(
      peerB.enqueueAttempt(
        makeAttempt("fresh-reg2-dup", { registrationId: "reg-2", preparedAt: snap2.preparedAt }),
        guardB,
        id,
      ),
    ).resolves.toBe("queued");
    await expect(
      peerB.enqueueAttempt(
        makeAttempt("fresh-reg1-rec", {
          registrationId: "reg-1",
          passHash: "hash-1",
          preparedAt: snap2.preparedAt,
        }),
        guardB,
        id,
      ),
    ).resolves.toBe("recorded");

    const ev1Scope = await peerB.readOfflineScope("actor-1", "EV1");
    expect(ev1Scope.activeDeviceId).toBe(id);
    expect(ev1Scope.pendingCount).toBe(2);
    expect(ev1Scope.attempts.map((a) => a.attemptId)).toEqual(["unchanged-att", "fresh-reg4"]);
    expect(db.storeEntries("markers").map(([k]) => k)).not.toContain("actor-1:EV1:session-1:reg-3");
  });

  it("retires an in-flight reservation before saveSnapshot, compensates stale GET after release, and keeps delayed old-ID release from deleting fresh server registration", async () => {
    const db = createFakeIndexedDB({ legacyV1 });
    installDegradedEnvironment(db.indexedDB);

    const session = createScannerSession();
    expect(await session.initialize()).toBe(true);
    const guard = session.writeGuard();

    // Simulated server prepared_devices table keyed by deviceId.
    const serverDevices = new Set<string>();

    // Step 1: Reserve id1 BEFORE prepare GET.
    const id1 = await reserveOfflineScope("actor-1", "EV1", guard);
    // Clear happens BEFORE GET even reaches server or saves snapshot!
    await expect(clearOffline("actor-1", "EV1", undefined, guard)).resolves.toEqual([]);
    let state = await readOfflineScope("actor-1", "EV1");
    expect(state.activeDeviceId).toBeNull();
    expect(state.pendingReleases).toHaveLength(1);
    const initialRelease = state.pendingReleases[0]!;
    expect(initialRelease.deviceId).toBe(id1);
    expect(initialRelease.releaseId.length).toBeGreaterThan(0);

    // Step 2: Early clear-device(id1) succeeds on server (0 rows) and acks initialRelease.
    serverDevices.delete(initialRelease.deviceId);
    await acknowledgeRetiredDevices("actor-1", "EV1", state.pendingReleases, guard);
    state = await readOfflineScope("actor-1", "EV1");
    expect(state.activeDeviceId).toBeNull();
    expect(state.pendingReleases).toEqual([]);
    // Empty scope record was cleaned up completely (zero residual keys in meta or legacy markers).
    expect(db.counts()).toEqual([0, 0, 0]);
    expect(db.storeEntries("meta")).toEqual([]);

    // Step 3: User explicitly prepares again -> distinct id2 registered on server.
    const id2 = await reserveOfflineScope("actor-1", "EV1", guard);
    expect(id2).not.toBe(id1);
    serverDevices.add(id2);
    await saveSnapshot(makeSnapshot(id2, { revision: 2 }), guard, id2);

    // Step 4: Stale GET for id1 finally hits server (re-creating server row id1!) and tries saveSnapshot.
    serverDevices.add(id1);
    await expect(
      saveSnapshot(makeSnapshot(id1, { revision: 1 }), guard, id1),
    ).rejects.toBeInstanceOf(StaleOfflineScopeError);

    // Stale save durably re-queued ONLY id1 with a distinct releaseId; id2 remains intact.
    state = await readOfflineScope("actor-1", "EV1");
    expect(state.activeDeviceId).toBe(id2);
    expect(state.snapshot?.deviceId).toBe(id2);
    expect(state.pendingReleases).toHaveLength(1);
    const compensatingRelease = state.pendingReleases[0]!;
    expect(compensatingRelease.deviceId).toBe(id1);
    expect(compensatingRelease.releaseId.length).toBeGreaterThan(0);
    expect(compensatingRelease.releaseId).not.toBe(initialRelease.releaseId);

    // Delayed duplicate ack for initialRelease cannot remove the newer compensating release.
    expect(await acknowledgeRetiredDevices("actor-1", "EV1", [initialRelease], guard)).toEqual([
      compensatingRelease,
    ]);

    // Step 5: Compensating clear-device releases ONLY old id1; fresh id2 stays registered on server.
    for (const rel of state.pendingReleases) {
      serverDevices.delete(rel.deviceId);
    }
    await acknowledgeRetiredDevices("actor-1", "EV1", state.pendingReleases, guard);
    expect([...serverDevices]).toEqual([id2]);

    // Attempting to ack the active ID id2 (forged object or runtime string) is a no-op and never deletes fresh state.
    await acknowledgeRetiredDevices(
      "actor-1",
      "EV1",
      [{ deviceId: id2, releaseId: crypto.randomUUID() }, id2 as unknown as PendingDeviceRelease],
      guard,
    );
    state = await readOfflineScope("actor-1", "EV1");
    expect(state.activeDeviceId).toBe(id2);
    expect(state.snapshot?.deviceId).toBe(id2);
    expect(state.pendingReleases).toEqual([]);
  });

  it.each([
    { mode: "without fresh reservation", withFreshReservation: false },
    { mode: "with fresh reservation", withFreshReservation: true },
  ])(
    "preserves a compensating release against a second peer's delayed old acknowledgement ($mode)",
    async ({ withFreshReservation }) => {
      const db = createFakeIndexedDB({ legacyV1 });
      installDegradedEnvironment(db.indexedDB);

      vi.resetModules();
      const peerA = await import("@/components/admin/event-attendance/offline-store");
      vi.stubGlobal("window", new EventTarget());
      vi.resetModules();
      const peerB = await import("@/components/admin/event-attendance/offline-store");

      const sessionA = peerA.createScannerSession();
      const sessionB = peerB.createScannerSession();
      expect(await sessionA.initialize()).toBe(true);
      expect(await sessionB.initialize()).toBe(true);
      const guardA = sessionA.writeGuard();
      const guardB = sessionB.writeGuard();
      const serverDevices = new Set<string>();

      // Peer A and Peer B share active device D.
      const [idA, idB] = await Promise.all([
        peerA.reserveOfflineScope("actor-1", "EV1", guardA),
        peerB.reserveOfflineScope("actor-1", "EV1", guardB),
      ]);
      expect(idB).toBe(idA);
      serverDevices.add(idA);

      // Clear retires D; both peers observe the same initial release and dispatch clear-device(D).
      await peerB.clearOffline("actor-1", "EV1", undefined, guardB);
      const relA = (await peerA.readOfflineScope("actor-1", "EV1")).pendingReleases;
      const relB = (await peerB.readOfflineScope("actor-1", "EV1")).pendingReleases;
      expect(relA).toHaveLength(1);
      expect(relA[0]!.deviceId).toBe(idA);
      expect(relB).toEqual(relA);

      // First response (Peer A) removes D on server and acknowledges the initial release.
      serverDevices.delete(relA[0]!.deviceId);
      expect(await peerA.acknowledgeRetiredDevices("actor-1", "EV1", relA, guardA)).toEqual([]);
      expect(db.counts()).toEqual([0, 0, 0]);
      expect(db.storeEntries("meta")).toEqual([]);

      let freshId: string | null = null;
      if (withFreshReservation) {
        freshId = await peerB.reserveOfflineScope("actor-1", "EV1", guardB);
        expect(freshId).not.toBe(idA);
        serverDevices.add(freshId);
        await peerB.saveSnapshot(makeSnapshot(freshId, { revision: 2 }), guardB, freshId);
      }

      // Held stale prepare for D finishes on server (recreating row D) and fails closed on save.
      serverDevices.add(idA);
      await expect(
        peerA.saveSnapshot(makeSnapshot(idA, { revision: 1 }), guardA, idA),
      ).rejects.toBeInstanceOf(peerA.StaleOfflineScopeError);

      const afterStaleSave = await peerB.readOfflineScope("actor-1", "EV1");
      if (withFreshReservation) {
        expect(afterStaleSave.activeDeviceId).toBe(freshId);
        expect(afterStaleSave.snapshot?.deviceId).toBe(freshId);
      } else {
        expect(afterStaleSave.activeDeviceId).toBeNull();
        expect(afterStaleSave.snapshot).toBeUndefined();
      }
      expect(afterStaleSave.pendingReleases).toHaveLength(1);
      const compensating = afterStaleSave.pendingReleases[0]!;
      expect(compensating.deviceId).toBe(idA);
      expect(compensating.releaseId).not.toBe(relB[0]!.releaseId);

      // Peer B's OLD clear-device response acknowledges relB -> MUST NOT delete compensating release!
      expect(await peerB.acknowledgeRetiredDevices("actor-1", "EV1", relB, guardB)).toEqual([
        compensating,
      ]);
      expect(
        await peerB.acknowledgeRetiredDevices(
          "actor-1",
          "EV1",
          [
            idA as unknown as PendingDeviceRelease,
            { deviceId: "other-device", releaseId: compensating.releaseId },
          ],
          guardB,
        ),
      ).toEqual([compensating]);

      // Valid compensating clear-device uses compensating.deviceId and acks the whole release object.
      serverDevices.delete(compensating.deviceId);
      expect(
        await peerB.acknowledgeRetiredDevices("actor-1", "EV1", [compensating], guardB),
      ).toEqual([]);

      const afterDrain = await peerB.readOfflineScope("actor-1", "EV1");
      expect(afterDrain.pendingReleases).toEqual([]);
      if (withFreshReservation) {
        expect(afterDrain.activeDeviceId).toBe(freshId);
        expect(afterDrain.snapshot?.deviceId).toBe(freshId);
        expect([...serverDevices]).toEqual([freshId]);
      } else {
        expect(afterDrain.activeDeviceId).toBeNull();
        expect(afterDrain.snapshot).toBeUndefined();
        expect([...serverDevices]).toEqual([]);
        expect(db.counts()).toEqual([0, 0, 0]);
        expect(db.storeEntries("meta")).toEqual([]);
      }
    },
  );

  it("preserves active scope on cancelled clear and survives repeated offline clear retries without losing pending releases", async () => {
    const db = createFakeIndexedDB({ legacyV1 });
    installDegradedEnvironment(db.indexedDB);

    const session = createScannerSession();
    expect(await session.initialize()).toBe(true);
    const guard = session.writeGuard();

    const id1 = await reserveOfflineScope("actor-1", "EV1", guard);
    const snap1 = makeSnapshot(id1, { preparedAt: "2026-12-12T08:00:00.000Z" });
    await saveSnapshot(snap1, guard, id1);
    await enqueueAttempt(makeAttempt("pending-1", { preparedAt: snap1.preparedAt }), guard, id1);

    // Unconfirmed clear rejects with PendingOfflineEvidenceError and does NOT retire id1.
    const firstErr = await clearOffline("actor-1", "EV1", undefined, guard).catch(
      (e: unknown) => e,
    );
    expect(firstErr).toBeInstanceOf(PendingOfflineEvidenceError);
    let state = await readOfflineScope("actor-1", "EV1");
    expect(state.activeDeviceId).toBe(id1);
    expect(state.pendingReleases).toEqual([]);
    expect(state.pendingCount).toBe(1);

    // New scan arrives while cancel/confirm dialog is open -> stale confirmation also fails without retiring id1.
    await expect(
      enqueueAttempt(
        makeAttempt("pending-2", { registrationId: "reg-1", preparedAt: snap1.preparedAt }),
        guard,
        id1,
      ),
    ).resolves.toBe("recorded"); // S-1 was in recordedKeys
    await expect(
      enqueueAttempt(
        makeAttempt("pending-3", { registrationId: "reg-3", preparedAt: snap1.preparedAt }),
        guard,
        id1,
      ),
    ).resolves.toBe("saved");

    const staleConfirm = await clearOffline(
      "actor-1",
      "EV1",
      firstErr as PendingOfflineEvidenceError,
      guard,
    ).catch((e: unknown) => e);
    expect(staleConfirm).toBeInstanceOf(PendingOfflineEvidenceError);
    state = await readOfflineScope("actor-1", "EV1");
    expect(state.activeDeviceId).toBe(id1);
    expect(state.pendingReleases).toEqual([]);
    expect(state.pendingCount).toBe(2);

    // Confirming with the renewed snapshot atomically clears and retires id1 for offline retry.
    await clearOffline("actor-1", "EV1", staleConfirm as PendingOfflineEvidenceError, guard);
    state = await readOfflineScope("actor-1", "EV1");
    expect(state.activeDeviceId).toBeNull();
    expect(state.pendingReleases).toHaveLength(1);
    const rel1 = state.pendingReleases[0]!;
    expect(rel1.deviceId).toBe(id1);
    expect(rel1.releaseId.length).toBeGreaterThan(0);
    expect(state.pendingCount).toBe(0);

    // Retrying clearOffline while still offline does not lose, duplicate, or churn pendingReleases.
    await clearOffline("actor-1", "EV1", undefined, guard);
    await clearOffline("actor-1", "EV1", undefined, guard);
    state = await readOfflineScope("actor-1", "EV1");
    expect(state.pendingReleases).toEqual([rel1]);

    // Even after a second prepare+offline-clear cycle, both retired IDs are preserved until acked.
    const id2 = await reserveOfflineScope("actor-1", "EV1", guard);
    expect(id2).not.toBe(id1);
    await clearOffline("actor-1", "EV1", undefined, guard);
    state = await readOfflineScope("actor-1", "EV1");
    expect(state.pendingReleases).toHaveLength(2);
    expect(state.pendingReleases[0]).toEqual(rel1);
    const rel2 = state.pendingReleases[1]!;
    expect(rel2.deviceId).toBe(id2);
    expect(rel2.releaseId.length).toBeGreaterThan(0);
    expect(rel2.releaseId).not.toBe(rel1.releaseId);

    // Cross-device swapped (deviceId, releaseId) pair fails closed and removes neither entry.
    expect(
      await acknowledgeRetiredDevices(
        "actor-1",
        "EV1",
        [{ deviceId: id1, releaseId: rel2.releaseId }],
        guard,
      ),
    ).toEqual([rel1, rel2]);

    // Partial ack (e.g. id1 succeeded, id2 timed out) preserves id2 cleanly.
    await acknowledgeRetiredDevices("actor-1", "EV1", [rel1], guard);
    state = await readOfflineScope("actor-1", "EV1");
    expect(state.pendingReleases).toEqual([rel2]);

    await acknowledgeRetiredDevices("actor-1", "EV1", [rel2], guard);
    state = await readOfflineScope("actor-1", "EV1");
    expect(state.pendingReleases).toEqual([]);
    expect(db.counts()).toEqual([0, 0, 0]);
    expect(db.storeEntries("meta")).toEqual([]);
  });

  it("enforces bounded pendingReleases growth without losing any retired ID", async () => {
    const db = createFakeIndexedDB({ legacyV1 });
    installDegradedEnvironment(db.indexedDB);

    const session = createScannerSession();
    expect(await session.initialize()).toBe(true);
    const guard = session.writeGuard();

    const retiredIds: string[] = [];
    for (let i = 0; i < maxPendingDeviceReleases; i++) {
      const id = await reserveOfflineScope("actor-1", "EV1", guard);
      expect(retiredIds).not.toContain(id);
      retiredIds.push(id);
      await clearOffline("actor-1", "EV1", undefined, guard);
    }

    // Further new reservations fail closed instead of evicting pending releases.
    await expect(reserveOfflineScope("actor-1", "EV1", guard)).rejects.toBeInstanceOf(
      OfflineReleaseQueueFullError,
    );
    const state = await readOfflineScope("actor-1", "EV1");
    expect(state.activeDeviceId).toBeNull();
    expect(state.pendingReleases.map((p) => p.deviceId)).toEqual(retiredIds);
    expect(new Set(state.pendingReleases.map((p) => p.releaseId)).size).toBe(
      maxPendingDeviceReleases,
    );

    // Wrong releaseId does not unblock a full queue.
    await acknowledgeRetiredDevices(
      "actor-1",
      "EV1",
      [{ deviceId: retiredIds[0]!, releaseId: crypto.randomUUID() }],
      guard,
    );
    await expect(reserveOfflineScope("actor-1", "EV1", guard)).rejects.toBeInstanceOf(
      OfflineReleaseQueueFullError,
    );

    // Acking one retired release object immediately unblocks a fresh distinct reservation.
    await acknowledgeRetiredDevices("actor-1", "EV1", [state.pendingReleases[0]!], guard);
    const freshId = await reserveOfflineScope("actor-1", "EV1", guard);
    expect(retiredIds).not.toContain(freshId);
  });

  it("reuses pre-existing legacy snapshot and expired tombstone deviceIds and allows offline enqueue on legacy snapshots", async () => {
    const db = createFakeIndexedDB({ legacyV1 });
    installDegradedEnvironment(db.indexedDB);

    const session = createScannerSession();
    expect(await session.initialize()).toBe(true);
    const guard = session.writeGuard();

    // Case 1: Pre-existing live legacy snapshot (no scope record yet).
    const legacySnap = makeSnapshot("legacy-live-id", {
      actor: "actor-1",
      code: "EV-LIVE",
      preparedAt: "2026-12-12T08:00:00.000Z",
    });
    db.seed("snapshots", "actor-1:EV-LIVE", legacySnap);

    // Durable read exposes the legacy ID and offline token-checked enqueue succeeds before any reserve.
    const liveRead = await readOfflineScope("actor-1", "EV-LIVE");
    expect(liveRead.activeDeviceId).toBe("legacy-live-id");
    expect(liveRead.snapshot?.deviceId).toBe("legacy-live-id");
    await expect(
      enqueueAttempt(
        makeAttempt("legacy-att", {
          actor: "actor-1",
          code: "EV-LIVE",
          registrationId: "reg-2",
          preparedAt: legacySnap.preparedAt,
        }),
        guard,
        "legacy-live-id",
      ),
    ).resolves.toBe("saved");
    // Wrong token and stale preparedAt are rejected against legacy snapshot without creating markers.
    await expect(
      enqueueAttempt(
        makeAttempt("wrong-tok", {
          actor: "actor-1",
          code: "EV-LIVE",
          registrationId: "reg-3",
          preparedAt: legacySnap.preparedAt,
        }),
        guard,
        "different-id",
      ),
    ).rejects.toBeInstanceOf(StaleOfflineScopeError);
    await expect(
      enqueueAttempt(
        makeAttempt("legacy-stale-prep", {
          actor: "actor-1",
          code: "EV-LIVE",
          registrationId: "reg-3",
          preparedAt: "2026-12-12T07:55:00.000Z",
        }),
        guard,
        "legacy-live-id",
      ),
    ).rejects.toBeInstanceOf(StaleOfflineScopeError);
    expect(db.storeEntries("markers").map(([k]) => k)).not.toContain(
      "actor-1:EV-LIVE:session-1:reg-3",
    );

    // reserveOfflineScope reuses legacy-live-id instead of minting a duplicate server device row.
    expect(await reserveOfflineScope("actor-1", "EV-LIVE", guard)).toBe("legacy-live-id");

    // Case 2: Pre-existing expired snapshot converted to tombstone by readSnapshot.
    const expiredSnap = makeSnapshot("legacy-tomb-id", {
      actor: "actor-1",
      code: "EV-EXP",
      expiresInMs: -10_000,
      preparedAt: "2026-12-12T07:00:00.000Z",
    });
    db.seed("snapshots", "actor-1:EV-EXP", expiredSnap);
    // An expired legacy snapshot fails closed even before readSnapshot tombstones it.
    await expect(
      enqueueAttempt(
        makeAttempt("expired-pre-tomb-att", {
          actor: "actor-1",
          code: "EV-EXP",
          preparedAt: expiredSnap.preparedAt,
        }),
        guard,
        "legacy-tomb-id",
      ),
    ).rejects.toBeInstanceOf(StaleOfflineScopeError);
    expect(await readSnapshot("actor-1", "EV-EXP", guard)).toBeUndefined();

    const tombRead = await readOfflineScope("actor-1", "EV-EXP");
    expect(tombRead.activeDeviceId).toBe("legacy-tomb-id");
    expect(tombRead.hasTombstone).toBe(true);
    expect(tombRead.snapshot).toBeUndefined();

    // Token-checked enqueue refuses a tombstone without active scope reservation.
    await expect(
      enqueueAttempt(
        makeAttempt("tomb-att", {
          actor: "actor-1",
          code: "EV-EXP",
          preparedAt: expiredSnap.preparedAt,
        }),
        guard,
        "legacy-tomb-id",
      ),
    ).rejects.toBeInstanceOf(StaleOfflineScopeError);

    // reserveOfflineScope reuses tombstone's deviceId, tombstone still rejects enqueue, and clearOffline retires it.
    expect(await reserveOfflineScope("actor-1", "EV-EXP", guard)).toBe("legacy-tomb-id");
    await expect(
      enqueueAttempt(
        makeAttempt("tomb-reserved-att", {
          actor: "actor-1",
          code: "EV-EXP",
          preparedAt: expiredSnap.preparedAt,
        }),
        guard,
        "legacy-tomb-id",
      ),
    ).rejects.toBeInstanceOf(StaleOfflineScopeError);
    await clearOffline("actor-1", "EV-EXP", undefined, guard);
    const afterTombClear = await readOfflineScope("actor-1", "EV-EXP");
    expect(afterTombClear.activeDeviceId).toBeNull();
    expect(afterTombClear.pendingReleases).toHaveLength(1);
    expect(afterTombClear.pendingReleases[0]!.deviceId).toBe("legacy-tomb-id");
    expect(afterTombClear.pendingReleases[0]!.releaseId.length).toBeGreaterThan(0);
    const freshAfterTomb = await reserveOfflineScope("actor-1", "EV-EXP", guard);
    expect(freshAfterTomb).not.toBe("legacy-tomb-id");
  });

  it("isolates other events and actors, surfaces truthful review counts offline, and wipes all scope metadata on signOutOffline while releasing active and pending device IDs", async () => {
    const db = createFakeIndexedDB({ legacyV1 });
    installDegradedEnvironment(db.indexedDB);

    const clearedServerPayloads: Array<{ code?: string; deviceId?: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        if (init?.body) {
          const parsed = JSON.parse(init.body) as {
            action?: string;
            code?: string;
            deviceId?: string;
          };
          if (parsed.action === "clear-device") {
            clearedServerPayloads.push({ code: parsed.code, deviceId: parsed.deviceId });
          }
        }
        return { ok: true };
      }),
    );

    const session = createScannerSession();
    expect(await session.initialize()).toBe(true);
    const guard = session.writeGuard();

    // Set up three distinct scopes: (actor-1, EV1), (actor-1, EV2), (actor-2, EV1).
    const idA1E1 = await reserveOfflineScope("actor-1", "EV1", guard);
    await saveSnapshot(makeSnapshot(idA1E1, { actor: "actor-1", code: "EV1" }), guard, idA1E1);

    const idA1E2 = await reserveOfflineScope("actor-1", "EV2", guard);
    const ev2Snap = makeSnapshot(idA1E2, {
      actor: "actor-1",
      code: "EV2",
      preparedAt: "2026-12-12T08:00:00.000Z",
    });
    await saveSnapshot(ev2Snap, guard, idA1E2);
    await enqueueAttempt(
      makeAttempt("ev2-rev", { actor: "actor-1", code: "EV2", preparedAt: ev2Snap.preparedAt }),
      guard,
      idA1E2,
    );
    await acknowledge(
      "actor-1",
      "EV2",
      [{ attemptId: "ev2-rev", status: "needs review", message: "Outside window" }],
      guard,
    );

    // (actor-2, EV1) has only an in-flight reservation (no snapshot saved yet).
    const idA2E1 = await reserveOfflineScope("actor-2", "EV1", guard);

    // Clearing (actor-1, EV1) leaves (actor-1, EV2) and (actor-2, EV1) untouched.
    await clearOffline("actor-1", "EV1", undefined, guard);
    const ev1AfterClear = await readOfflineScope("actor-1", "EV1");
    expect(ev1AfterClear.activeDeviceId).toBeNull();
    expect(ev1AfterClear.pendingReleases).toHaveLength(1);
    expect(ev1AfterClear.pendingReleases[0]!.deviceId).toBe(idA1E1);
    expect(ev1AfterClear.pendingReleases[0]!.releaseId.length).toBeGreaterThan(0);

    const ev2State = await readOfflineScope("actor-1", "EV2");
    expect(ev2State.activeDeviceId).toBe(idA1E2);
    expect(ev2State.pendingCount).toBe(0);
    expect(ev2State.reviewCount).toBe(1);
    expect(ev2State.attempts.map((a) => a.attemptId)).toEqual(["ev2-rev"]);
    expect((await readOfflineScope("actor-2", "EV1")).activeDeviceId).toBe(idA2E1);

    // Sign-out blocks on EV2's needs-review evidence without leaking metadata or retiring scopes prematurely.
    const signOutPending = await signOutOffline().catch((e: unknown) => e);
    expect(signOutPending).toBeInstanceOf(PendingOfflineEvidenceError);
    expect((await readOfflineScope("actor-1", "EV2")).activeDeviceId).toBe(idA1E2);

    // Confirmed signOutOffline wipes every store and scope record, releases all three unique (code, deviceId)
    // targets (pending offline EV1, active snapshot EV2, and in-flight reservation actor-2/EV1),
    // and leaves ZERO actor/event/device metadata in IndexedDB.
    await expect(
      signOutOffline(signOutPending as PendingOfflineEvidenceError),
    ).resolves.toBeUndefined();

    expect(clearedServerPayloads).toHaveLength(3);
    expect(clearedServerPayloads).toEqual(
      expect.arrayContaining([
        { code: "EV1", deviceId: idA1E1 },
        { code: "EV2", deviceId: idA1E2 },
        { code: "EV1", deviceId: idA2E1 },
      ]),
    );

    if (!legacyV1) {
      expect(db.counts()).toEqual([0, 0, 0]);
      expect(db.storeEntries("meta").map(([k]) => k)).toEqual([signOutGenerationKey]);
    } else {
      expect(db.counts().slice(0, 2)).toEqual([0, 0]);
      expect(db.storeEntries("markers").map(([k]) => k)).toEqual([signOutGenerationKey]);
    }

    // Stale pre-signout token-checked saveSnapshot and enqueueAttempt abort on sign-out generation
    // WITHOUT writing any scope or compensating pending-release metadata after logout.
    await expect(
      saveSnapshot(makeSnapshot(idA1E2, { actor: "actor-1", code: "EV2" }), guard, idA1E2),
    ).rejects.toMatchObject({ name: "AbortError" });
    await expect(
      enqueueAttempt(
        makeAttempt("post-logout-att", {
          actor: "actor-1",
          code: "EV2",
          registrationId: "reg-3",
          preparedAt: ev2Snap.preparedAt,
        }),
        guard,
        idA1E2,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });

    if (!legacyV1) {
      expect(db.counts()).toEqual([0, 0, 0]);
      expect(db.storeEntries("meta").map(([k]) => k)).toEqual([signOutGenerationKey]);
    } else {
      expect(db.counts().slice(0, 2)).toEqual([0, 0]);
      expect(db.storeEntries("markers").map(([k]) => k)).toEqual([signOutGenerationKey]);
    }

    // Fresh post-signout session prepares EV2; both immediate and pre-logout stalled clearOffline abort safely.
    const nextSession = createScannerSession();
    expect(await nextSession.initialize()).toBe(true);
    const nextGuard = nextSession.writeGuard();
    const postSignOutId = await reserveOfflineScope("actor-1", "EV2", nextGuard);
    await saveSnapshot(
      makeSnapshot(postSignOutId, { actor: "actor-1", code: "EV2" }),
      nextGuard,
      postSignOutId,
    );
    await expect(clearOffline("actor-1", "EV2", undefined, guard)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect((await readOfflineScope("actor-1", "EV2")).activeDeviceId).toBe(postSignOutId);

    // Pre-logout peer clearOffline stalled across IDB open aborts atomically after logout + fresh prepare.
    vi.stubGlobal("window", new EventTarget());
    vi.resetModules();
    const peerClearMod = await import("@/components/admin/event-attendance/offline-store");
    const peerClearSession = peerClearMod.createScannerSession();
    expect(await peerClearSession.initialize()).toBe(true);
    const peerClearGuard = peerClearSession.writeGuard();

    const clearGate = db.gateNextOpen();
    const stalledClear = peerClearMod.clearOffline("actor-1", "EV2", undefined, peerClearGuard);
    await clearGate.reached;

    vi.stubGlobal("window", new EventTarget());
    await expect(signOutOffline()).resolves.toBeUndefined();
    const thirdSession = createScannerSession();
    expect(await thirdSession.initialize()).toBe(true);
    const thirdGuard = thirdSession.writeGuard();
    const thirdId = await reserveOfflineScope("actor-1", "EV2", thirdGuard);
    await saveSnapshot(
      makeSnapshot(thirdId, { actor: "actor-1", code: "EV2" }),
      thirdGuard,
      thirdId,
    );

    clearGate.release();
    await expect(stalledClear).rejects.toMatchObject({ name: "AbortError" });
    const postStalledClear = await readOfflineScope("actor-1", "EV2");
    expect(postStalledClear.activeDeviceId).toBe(thirdId);
    expect(postStalledClear.snapshot?.deviceId).toBe(thirdId);
    expect(postStalledClear.pendingReleases).toEqual([]);
  });

  it("rejects older and equal-time guarded same-device saveSnapshot before writing while preserving durable roster, attempts, markers, consent, pre-upgrade compatibility, and signout races", async () => {
    const db = createFakeIndexedDB({ legacyV1 });
    installDegradedEnvironment(db.indexedDB);

    vi.resetModules();
    const peerA = await import("@/components/admin/event-attendance/offline-store");
    vi.stubGlobal("window", new EventTarget());
    vi.resetModules();
    const peerB = await import("@/components/admin/event-attendance/offline-store");

    const sessionA = peerA.createScannerSession();
    const sessionB = peerB.createScannerSession();
    expect(await sessionA.initialize()).toBe(true);
    expect(await sessionB.initialize()).toBe(true);
    const guardA = sessionA.writeGuard();
    const guardB = sessionB.writeGuard();

    const nowMs = Date.now();
    const tInitial = new Date(nowMs - 180_000).toISOString();
    const tOlder = new Date(nowMs - 120_000).toISOString();
    const tNewer = new Date(nowMs - 60_000).toISOString();
    const tNewerPlus = new Date(nowMs - 30_000).toISOString();
    const tFresh = new Date(nowMs).toISOString();
    const tNewerPlusOffset = tNewerPlus.replace("Z", "+00:00");

    // Two peer sessions share (actor-1, EV1) and the same reserved active device ID.
    const [sharedId, peerBId] = await Promise.all([
      peerA.reserveOfflineScope("actor-1", "EV1", guardA),
      peerB.reserveOfflineScope("actor-1", "EV1", guardB),
    ]);
    expect(peerBId).toBe(sharedId);

    // Valid first save + unchanged control succeeds and establishes a queued attempt + recorded marker.
    const snapInitial = makeSnapshot(sharedId, {
      revision: 1,
      preparedAt: tInitial,
      registrations: [
        {
          id: "reg-1",
          eventId: "event-EV1",
          passHash: "hash-1",
          version: 1,
          createdAt: tInitial,
          student: { studentId: "S-1", name: "Student One" },
        },
        {
          id: "reg-2",
          eventId: "event-EV1",
          passHash: "hash-2",
          version: 1,
          createdAt: tInitial,
          student: { studentId: "S-2", name: "Student Two" },
        },
      ],
      recordedKeys: ["session-1:S-1"],
    });
    await expect(peerA.saveSnapshot(snapInitial, guardA, sharedId)).resolves.toBeUndefined();
    await expect(
      peerA.enqueueAttempt(
        makeAttempt("att-existing", {
          registrationId: "reg-2",
          passHash: "hash-2",
          preparedAt: tInitial,
        }),
        guardA,
        sharedId,
      ),
    ).resolves.toBe("saved");

    // Peer B commits a newer preparedAt (-60s) with no registrations (revoking reg-1 and reg-2).
    const snapNewer = makeSnapshot(sharedId, {
      revision: 2,
      preparedAt: tNewer,
      registrations: [],
      recordedKeys: [],
    });
    await expect(peerB.saveSnapshot(snapNewer, guardB, sharedId)).resolves.toBeUndefined();

    // Delayed Peer A attempts saveSnapshot with older preparedAt (-120s) and revoked reg-1
    // using the same active device and a valid guard -> rejects with StaleOfflineScopeError
    // without overwriting roster/attempts/markers or compensating the active device.
    const snapOlderRevoked = makeSnapshot(sharedId, {
      revision: 1,
      preparedAt: tOlder,
      registrations: [
        {
          id: "reg-1",
          eventId: "event-EV1",
          passHash: "hash-1",
          version: 1,
          createdAt: tOlder,
          student: { studentId: "S-1", name: "Student One" },
        },
      ],
      recordedKeys: ["session-1:S-1"],
    });
    const olderErr = await peerA
      .saveSnapshot(snapOlderRevoked, guardA, sharedId)
      .catch((e: unknown) => e);
    expect(olderErr).toBeInstanceOf(peerA.StaleOfflineScopeError);
    expect((olderErr as Error).message).not.toMatch(/actor-1|EV1|reg-1/);

    // Revoked stale-first enqueueAttempt with the older preparedAt fails closed; zero stale data written.
    await expect(
      peerA.enqueueAttempt(
        makeAttempt("stale-revoked-reg1", {
          registrationId: "reg-1",
          passHash: "hash-1",
          preparedAt: tOlder,
        }),
        guardA,
        sharedId,
      ),
    ).rejects.toBeInstanceOf(peerA.StaleOfflineScopeError);

    let scope = await peerB.readOfflineScope("actor-1", "EV1");
    expect(scope.activeDeviceId).toBe(sharedId);
    expect(scope.pendingReleases).toEqual([]);
    expect(scope.snapshot?.preparedAt).toBe(tNewer);
    expect(scope.snapshot?.registrations).toEqual([]);
    expect(scope.attempts.map((a) => a.attemptId)).toEqual(["att-existing"]);
    expect(db.storeEntries("markers").map(([k]) => k)).toContain("actor-1:EV1:session-1:reg-2");
    expect(db.storeEntries("markers").map(([k]) => k)).not.toContain("actor-1:EV1:session-1:reg-1");

    // Stalled in-flight older saveSnapshot started before Peer B's even newer commit (-30s)
    // aborts atomically inside its readwrite transaction without releasing the active device.
    const olderGate = db.gateNextOpen();
    const stalledOlderSave = peerA.saveSnapshot(snapOlderRevoked, guardA, sharedId);
    await olderGate.reached;

    const snapNewerPlus = makeSnapshot(sharedId, {
      revision: 3,
      preparedAt: tNewerPlus,
      registrations: [],
      recordedKeys: [],
    });
    await expect(peerB.saveSnapshot(snapNewerPlus, guardB, sharedId)).resolves.toBeUndefined();

    olderGate.release();
    await expect(stalledOlderSave).rejects.toBeInstanceOf(peerA.StaleOfflineScopeError);

    // Equal-time ambiguous payloads (same ms or equivalent +00:00 offset) and invalid preparedAt
    // fail closed without overwriting durable state or compensating the active device.
    await expect(
      peerA.saveSnapshot(
        makeSnapshot(sharedId, {
          revision: 3,
          preparedAt: tNewerPlus,
          registrations: snapOlderRevoked.registrations,
          recordedKeys: ["session-1:S-1"],
        }),
        guardA,
        sharedId,
      ),
    ).rejects.toBeInstanceOf(peerA.StaleOfflineScopeError);
    await expect(
      peerA.saveSnapshot(
        makeSnapshot(sharedId, {
          revision: 3,
          preparedAt: tNewerPlusOffset,
          registrations: snapOlderRevoked.registrations,
          recordedKeys: ["session-1:S-1"],
        }),
        guardA,
        sharedId,
      ),
    ).rejects.toBeInstanceOf(peerA.StaleOfflineScopeError);
    await expect(
      peerA.saveSnapshot(
        makeSnapshot(sharedId, {
          revision: 3,
          preparedAt: "",
          registrations: snapOlderRevoked.registrations,
          recordedKeys: ["session-1:S-1"],
        }),
        guardA,
        sharedId,
      ),
    ).rejects.toBeInstanceOf(peerA.StaleOfflineScopeError);

    scope = await peerB.readOfflineScope("actor-1", "EV1");
    expect(scope.activeDeviceId).toBe(sharedId);
    expect(scope.pendingReleases).toEqual([]);
    expect(scope.snapshot?.preparedAt).toBe(tNewerPlus);
    expect(scope.snapshot?.registrations).toEqual([]);
    expect(scope.attempts.map((a) => a.attemptId)).toEqual(["att-existing"]);
    expect(db.storeEntries("markers").map(([k]) => k)).toContain("actor-1:EV1:session-1:reg-2");
    expect(db.storeEntries("markers").map(([k]) => k)).not.toContain("actor-1:EV1:session-1:reg-1");

    // Same-device later refresh (strictly newer preparedAt) succeeds and allows fresh scans
    // while preserving prior queued attempts and clear-discard consent.
    const snapFresh = makeSnapshot(sharedId, {
      revision: 4,
      preparedAt: tFresh,
      registrations: [
        {
          id: "reg-3",
          eventId: "event-EV1",
          passHash: "hash-3",
          version: 1,
          createdAt: tFresh,
          student: { studentId: "S-3", name: "Student Three" },
        },
      ],
      recordedKeys: [],
    });
    await expect(peerA.saveSnapshot(snapFresh, guardA, sharedId)).resolves.toBeUndefined();
    await expect(
      peerA.enqueueAttempt(
        makeAttempt("fresh-reg3", {
          registrationId: "reg-3",
          passHash: "hash-3",
          preparedAt: tFresh,
        }),
        guardA,
        sharedId,
      ),
    ).resolves.toBe("saved");

    // Existing clear consent still blocks unconfirmed discard and retires activeDeviceId only on confirm.
    const pendingErr = await peerB
      .clearOffline("actor-1", "EV1", undefined, guardB)
      .catch((e: unknown) => e);
    expect(pendingErr).toBeInstanceOf(peerB.PendingOfflineEvidenceError);
    scope = await peerB.readOfflineScope("actor-1", "EV1");
    expect(scope.activeDeviceId).toBe(sharedId);
    expect(scope.pendingReleases).toEqual([]);
    expect(scope.pendingCount).toBe(2);

    await expect(
      peerB.clearOffline("actor-1", "EV1", pendingErr as PendingOfflineEvidenceError, guardB),
    ).resolves.toHaveLength(1);
    scope = await peerB.readOfflineScope("actor-1", "EV1");
    expect(scope.activeDeviceId).toBeNull();
    expect(scope.pendingCount).toBe(0);
    expect(scope.pendingReleases.map((r) => r.deviceId)).toEqual([sharedId]);

    // Pre-upgrade compatibility: existing snapshot missing preparedAt and existing tombstone
    // both allow valid guarded saveSnapshot after reserveOfflineScope.
    const legacyNoPrep = makeSnapshot("legacy-noprep-id", {
      code: "EV-PRE",
      preparedAt: "",
    });
    db.seed("snapshots", "actor-1:EV-PRE", legacyNoPrep);
    expect(await peerA.reserveOfflineScope("actor-1", "EV-PRE", guardA)).toBe("legacy-noprep-id");
    const preRefreshed = makeSnapshot("legacy-noprep-id", {
      code: "EV-PRE",
      preparedAt: tNewer,
    });
    await expect(
      peerA.saveSnapshot(preRefreshed, guardA, "legacy-noprep-id"),
    ).resolves.toBeUndefined();
    await expect(
      peerA.saveSnapshot(
        makeSnapshot("legacy-noprep-id", { code: "EV-PRE", preparedAt: tOlder }),
        guardA,
        "legacy-noprep-id",
      ),
    ).rejects.toBeInstanceOf(peerA.StaleOfflineScopeError);
    expect((await peerB.readOfflineScope("actor-1", "EV-PRE")).pendingReleases).toEqual([]);

    db.seed("snapshots", "actor-1:EV-TOMB", {
      actor: "actor-1",
      code: "EV-TOMB",
      deviceId: "legacy-tomb-save-id",
    });
    expect(await peerA.reserveOfflineScope("actor-1", "EV-TOMB", guardA)).toBe(
      "legacy-tomb-save-id",
    );
    await expect(
      peerA.saveSnapshot(
        makeSnapshot("legacy-tomb-save-id", { code: "EV-TOMB", preparedAt: tOlder }),
        guardA,
        "legacy-tomb-save-id",
      ),
    ).resolves.toBeUndefined();

    // Sign-out race: stalled older same-device saveSnapshot aborts on sign-out generation
    // (AbortError, not StaleOfflineScopeError) and leaves zero scope or compensation metadata.
    const signOutGate = db.gateNextOpen();
    const stalledSignOutOlder = peerA.saveSnapshot(
      makeSnapshot("legacy-noprep-id", { code: "EV-PRE", preparedAt: tOlder }),
      guardA,
      "legacy-noprep-id",
    );
    await signOutGate.reached;

    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true })),
    );
    await expect(peerB.signOutOffline()).resolves.toBeUndefined();

    signOutGate.release();
    await expect(stalledSignOutOlder).rejects.toMatchObject({ name: "AbortError" });
    if (!legacyV1) {
      expect(db.counts()).toEqual([0, 0, 0]);
      expect(db.storeEntries("meta").map(([k]) => k)).toEqual([signOutGenerationKey]);
    } else {
      expect(db.counts().slice(0, 2)).toEqual([0, 0]);
      expect(db.storeEntries("markers").map(([k]) => k)).toEqual([signOutGenerationKey]);
    }
  });

  it("compensateRetiredScope merges fresh releaseId only on definitely retired scopes, preserves active/legacy devices, reports capacity accurately, and enforces sign-out barrier", async () => {
    const db = createFakeIndexedDB({ legacyV1 });
    installDegradedEnvironment(db.indexedDB);

    vi.resetModules();
    const peerA = await import("@/components/admin/event-attendance/offline-store");
    vi.stubGlobal("window", new EventTarget());
    vi.resetModules();
    const peerB = await import("@/components/admin/event-attendance/offline-store");

    const sessionA = peerA.createScannerSession();
    const sessionB = peerB.createScannerSession();
    expect(await sessionA.initialize()).toBe(true);
    expect(await sessionB.initialize()).toBe(true);
    const guardA = sessionA.writeGuard();
    const guardB = sessionB.writeGuard();

    // 1. Active scope must NOT be compensated (no UUID leak, active evidence intact).
    const id1 = await peerA.reserveOfflineScope("actor-1", "EV1", guardA);
    const snap1 = makeSnapshot(id1, { preparedAt: "2026-12-12T08:00:00.000Z" });
    await peerA.saveSnapshot(snap1, guardA, id1);
    await peerA.enqueueAttempt(
      makeAttempt("active-att", { preparedAt: snap1.preparedAt }),
      guardA,
      id1,
    );
    const activeRes = await peerA.compensateRetiredScope("actor-1", "EV1", id1, guardA);
    expect(activeRes).toEqual({
      status: "active",
      activeDeviceId: id1,
      release: null,
      pendingReleases: [],
    });
    expect((await peerA.readOfflineScope("actor-1", "EV1")).pendingCount).toBe(1);

    // 2. Peer clears id1, early-acks initialRelease (deleting empty scope), and prepares fresh id2.
    const pendingErr = await peerB
      .clearOffline("actor-1", "EV1", undefined, guardB)
      .catch((e: unknown) => e);
    expect(pendingErr).toBeInstanceOf(peerB.PendingOfflineEvidenceError);
    await peerB.clearOffline("actor-1", "EV1", pendingErr as PendingOfflineEvidenceError, guardB);
    const initialRelease = (await peerB.readOfflineScope("actor-1", "EV1")).pendingReleases[0]!;
    expect(initialRelease.deviceId).toBe(id1);
    await peerB.acknowledgeRetiredDevices("actor-1", "EV1", [initialRelease], guardB);

    // Case 2a: Definitely retired with empty scope (before fresh prepare) -> durably re-queued.
    const emptyComp = await peerA.compensateRetiredScope("actor-1", "EV1", id1, guardA);
    expect(emptyComp.status).toBe("compensated");
    expect(emptyComp.activeDeviceId).toBeNull();
    expect(emptyComp.release?.deviceId).toBe(id1);
    expect(emptyComp.release?.releaseId).not.toBe(initialRelease.releaseId);
    // Stale prior ack fails closed; exact compensating release succeeds.
    expect(
      await peerB.acknowledgeRetiredDevices("actor-1", "EV1", [initialRelease], guardB),
    ).toEqual([emptyComp.release]);
    expect(
      await peerB.acknowledgeRetiredDevices("actor-1", "EV1", [emptyComp.release!], guardB),
    ).toEqual([]);

    // Case 2b: Definitely retired after fresh id2 prepared -> re-queues ONLY id1, keeps id2 intact.
    const id2 = await peerB.reserveOfflineScope("actor-1", "EV1", guardB);
    expect(id2).not.toBe(id1);
    const snap2 = makeSnapshot(id2, { revision: 2, preparedAt: "2026-12-12T08:05:00.000Z" });
    await peerB.saveSnapshot(snap2, guardB, id2);
    const freshComp = await peerA.compensateRetiredScope("actor-1", "EV1", id1, guardA);
    expect(freshComp.status).toBe("compensated");
    expect(freshComp.activeDeviceId).toBe(id2);
    expect(freshComp.release?.deviceId).toBe(id1);
    expect(freshComp.release?.releaseId).not.toBe(initialRelease.releaseId);
    expect(freshComp.release?.releaseId).not.toBe(emptyComp.release!.releaseId);
    const scopeAfterFreshComp = await peerB.readOfflineScope("actor-1", "EV1");
    expect(scopeAfterFreshComp.activeDeviceId).toBe(id2);
    expect(scopeAfterFreshComp.snapshot?.deviceId).toBe(id2);
    expect(scopeAfterFreshComp.pendingReleases).toEqual([freshComp.release]);
    // Stale ack rejected; refreshing existing id1 mints yet another distinct releaseId.
    const refreshedComp = await peerA.compensateRetiredScope("actor-1", "EV1", id1, guardA);
    expect(refreshedComp.status).toBe("compensated");
    expect(refreshedComp.release?.deviceId).toBe(id1);
    expect(refreshedComp.release?.releaseId).not.toBe(freshComp.release!.releaseId);
    expect(
      await peerB.acknowledgeRetiredDevices("actor-1", "EV1", [freshComp.release!], guardB),
    ).toEqual([refreshedComp.release]);
    expect(
      await peerB.acknowledgeRetiredDevices("actor-1", "EV1", [refreshedComp.release!], guardB),
    ).toEqual([]);

    // 3. Legacy pre-upgrade snapshot & tombstone protection (no scope record yet).
    const legacySnap = makeSnapshot("legacy-snap-dev", {
      code: "EV-LEG",
      preparedAt: "2026-12-12T08:00:00.000Z",
    });
    db.seed("snapshots", "actor-1:EV-LEG", legacySnap);
    expect(
      await peerA.compensateRetiredScope("actor-1", "EV-LEG", "legacy-snap-dev", guardA),
    ).toEqual({
      status: "active",
      activeDeviceId: "legacy-snap-dev",
      release: null,
      pendingReleases: [],
    });
    // Compensating a DIFFERENT retired ID while legacy snapshot exists preserves legacy-snap-dev as activeDeviceId.
    const legacyOtherComp = await peerA.compensateRetiredScope(
      "actor-1",
      "EV-LEG",
      "retired-before-legacy",
      guardA,
    );
    expect(legacyOtherComp.status).toBe("compensated");
    expect(legacyOtherComp.activeDeviceId).toBe("legacy-snap-dev");
    await expect(
      peerA.enqueueAttempt(
        makeAttempt("legacy-still-works", {
          code: "EV-LEG",
          preparedAt: legacySnap.preparedAt,
        }),
        guardA,
        "legacy-snap-dev",
      ),
    ).resolves.toBe("saved");

    // Legacy tombstone matching scopeToken is also never retired.
    db.seed("snapshots", "actor-1:EV-TOMB-COMP", {
      actor: "actor-1",
      code: "EV-TOMB-COMP",
      deviceId: "legacy-tomb-dev",
    });
    expect(
      await peerA.compensateRetiredScope("actor-1", "EV-TOMB-COMP", "legacy-tomb-dev", guardA),
    ).toEqual({
      status: "active",
      activeDeviceId: "legacy-tomb-dev",
      release: null,
      pendingReleases: [],
    });

    // 4. Capacity reporting at maxCompensationDeviceReleases (32): no silent drop or eviction,
    // while refreshing an already-queued device still succeeds in place.
    const fullPending: PendingDeviceRelease[] = [];
    for (let i = 0; i < maxCompensationDeviceReleases; i++) {
      const r = await peerA.compensateRetiredScope("actor-1", "EV-CAP", `cap-dev-${i + 1}`, guardA);
      expect(r.status).toBe("compensated");
      fullPending.push(r.release!);
    }
    const overCap = await peerA.compensateRetiredScope("actor-1", "EV-CAP", "cap-dev-33", guardA);
    expect(overCap.status).toBe("capacity-full");
    expect(overCap.release).toBeNull();
    expect(overCap.pendingReleases).toEqual(fullPending);
    expect(
      await peerB
        .saveSnapshot(makeSnapshot("cap-dev-33", { code: "EV-CAP" }), guardB, "cap-dev-33")
        .catch((e: unknown) => e),
    ).toBeInstanceOf(peerB.OfflineReleaseQueueFullError);
    expect((await peerB.readOfflineScope("actor-1", "EV-CAP")).pendingReleases).toEqual(
      fullPending,
    );

    // Refreshing an already-queued ID at capacity succeeds in place with a fresh releaseId.
    const capRefresh = await peerA.compensateRetiredScope("actor-1", "EV-CAP", "cap-dev-1", guardA);
    expect(capRefresh.status).toBe("compensated");
    expect(capRefresh.pendingReleases).toHaveLength(maxCompensationDeviceReleases);
    expect(capRefresh.release?.releaseId).not.toBe(fullPending[0]!.releaseId);
    expect(
      await peerB.acknowledgeRetiredDevices("actor-1", "EV-CAP", [fullPending[0]!], guardB),
    ).toHaveLength(maxCompensationDeviceReleases);

    // 5. Sign-out barrier: stalled and post-signout compensateRetiredScope abort without repopulating IDB.
    const signOutGate = db.gateNextOpen();
    const stalledComp = peerA.compensateRetiredScope("actor-1", "EV1", id1, guardA);
    await signOutGate.reached;

    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true })),
    );
    const signOutPending = await peerB.signOutOffline().catch((e: unknown) => e);
    expect(signOutPending).toBeInstanceOf(peerB.PendingOfflineEvidenceError);
    await expect(
      peerB.signOutOffline(signOutPending as PendingOfflineEvidenceError),
    ).resolves.toBeUndefined();

    signOutGate.release();
    await expect(stalledComp).rejects.toMatchObject({ name: "AbortError" });
    await expect(peerA.compensateRetiredScope("actor-1", "EV1", id1, guardA)).rejects.toMatchObject(
      { name: "AbortError" },
    );

    if (!legacyV1) {
      expect(db.counts()).toEqual([0, 0, 0]);
      expect(db.storeEntries("meta").map(([k]) => k)).toEqual([signOutGenerationKey]);
    } else {
      expect(db.counts().slice(0, 2)).toEqual([0, 0]);
      expect(db.storeEntries("markers").map(([k]) => k)).toEqual([signOutGenerationKey]);
    }
  });
});

it("preserves legacy 2-arg saveSnapshot and enqueueAttempt compatibility for existing callers", async () => {
  const db = createFakeIndexedDB();
  installDegradedEnvironment(db.indexedDB);

  const session = createScannerSession();
  expect(await session.initialize()).toBe(true);
  const guard = session.writeGuard();

  const snap = makeSnapshot("legacy-2arg-id", { preparedAt: "2026-12-12T08:00:00.000Z" });
  await expect(saveSnapshot(snap, guard)).resolves.toBeUndefined();
  const older2Arg = makeSnapshot("legacy-2arg-id", { preparedAt: "2026-12-12T07:55:00.000Z" });
  await expect(saveSnapshot(older2Arg, guard)).resolves.toBeUndefined();
  await expect(
    enqueueAttempt(makeAttempt("legacy-2arg-att", { preparedAt: older2Arg.preparedAt }), guard),
  ).resolves.toBe("saved");
  expect(db.counts()).toEqual([1, 1, 2]);
});

describe.each([false, true])("prepare vs attendance changes (legacy v1 = %s)", (legacyV1) => {
  const actor = "actor-1";
  const code = "EV1";
  const guard = () => true;
  const preparedAt = "2026-12-12T08:00:00.000Z";
  const later = "2026-12-12T08:01:00.000Z";
  const key = "session-1:S-2";
  const target = { eventId: "event-EV1", sessionId: "session-1", studentId: "S-2" };

  async function start(recorded = false) {
    const db = createFakeIndexedDB({ legacyV1 });
    installDegradedEnvironment(db.indexedDB);
    const id = await reserveOfflineScope(actor, code, guard);
    const recordedKeys = recorded ? [key] : [];
    await saveSnapshot(makeSnapshot(id, { preparedAt, recordedKeys }), guard, id);
    const response = makeSnapshot(id, { preparedAt: later, recordedKeys });
    vi.resetModules();
    const peer = await import("@/components/admin/event-attendance/offline-store");
    return { db, id, peer, response };
  }

  it.each(["accepted", "already recorded"] as const)(
    "keeps a peer's %s sync when prepare finishes late",
    async (status) => {
      const { db, id, peer, response } = await start();
      await enqueueAttempt(makeAttempt("pending", { preparedAt }), guard, id);
      const preparation = await reserveOfflinePreparation(actor, code, guard);
      const gate = db.gateNextOpen();
      const delayed = saveSnapshot(response, guard, preparation);
      await gate.reached;
      await peer.acknowledge(actor, code, [{ attemptId: "pending", status }], guard);
      gate.release();
      await expect(delayed).rejects.toBeInstanceOf(StaleOfflineScopeError);
      expect(await enqueueAttempt(makeAttempt("retry", { preparedAt }), guard, id)).toBe(
        "recorded",
      );
      expect((await readOfflineScope(actor, code)).attempts).toEqual([]);
    },
  );

  it.each(["recorded", "undone"] as const)(
    "rejects a delayed response after a peer confirmed %s and accepts a subsequent refresh",
    async (state) => {
      const { id, peer, response } = await start(state === "undone");
      const preparation = await reserveOfflinePreparation(actor, code, guard);
      await peer.confirmAttendance(actor, code, target, state, guard);
      await expect(saveSnapshot(response, guard, preparation)).rejects.toBeInstanceOf(
        StaleOfflineScopeError,
      );
      const replay = makeAttempt("retry", { preparedAt });
      expect(await readOfflineScope(actor, code, guard, replay)).toMatchObject({
        snapshot: { preparedAt },
        pendingReleases: [],
        replayRecorded: state === "recorded",
      });
      expect(await enqueueAttempt(replay, guard, id)).toBe(
        state === "recorded" ? "recorded" : "saved",
      );
      if (state === "undone")
        await peer.acknowledge(actor, code, [{ attemptId: "retry", status: "accepted" }], guard);

      // A new request can legitimately reverse the local state again.
      const fresh = await reserveOfflinePreparation(actor, code, guard);
      await saveSnapshot(response, guard, fresh);
      expect(
        await enqueueAttempt(makeAttempt("after-refresh", { preparedAt: later }), guard, id),
      ).toBe(state === "recorded" ? "saved" : "recorded");
    },
  );

  it("fences even the first prepare and does not retain the confirmation target", async () => {
    const db = createFakeIndexedDB({ legacyV1 });
    installDegradedEnvironment(db.indexedDB);
    const preparation = await reserveOfflinePreparation(actor, code, guard);
    vi.resetModules();
    const peer = await import("@/components/admin/event-attendance/offline-store");
    await peer.confirmAttendance(actor, code, target, "recorded", guard);
    await expect(
      saveSnapshot(makeSnapshot(preparation.deviceId), guard, preparation),
    ).rejects.toBeInstanceOf(StaleOfflineScopeError);
    expect(db.storeEntries("snapshots")).toEqual([]);
    expect(
      JSON.stringify([...db.storeEntries("markers"), ...db.storeEntries("meta")]),
    ).not.toContain(target.studentId);
  });

  it("uses the current roster when the prepare commits before confirmation and still rejects an older snapshot", async () => {
    const { id, peer, response } = await start();
    const preparation = await reserveOfflinePreparation(actor, code, guard);
    const newer = { ...response, preparedAt: "2026-12-12T08:02:00.000Z" };
    await saveSnapshot(newer, guard, preparation);
    await expect(saveSnapshot(response, guard, preparation)).rejects.toBeInstanceOf(
      StaleOfflineScopeError,
    );
    await peer.confirmAttendance(actor, code, target, "recorded", guard);
    expect(
      await enqueueAttempt(makeAttempt("retry", { preparedAt: newer.preparedAt }), guard, id),
    ).toBe("recorded");
    await peer.confirmAttendance(actor, code, target, "undone", guard);
    expect(
      await enqueueAttempt(makeAttempt("again", { preparedAt: newer.preparedAt }), guard, id),
    ).toBe("saved");
  });

  it("keeps queued and review evidence through prepare and online confirmations, then protects resolution", async () => {
    const { id, peer, response } = await start();
    const preparation = await reserveOfflinePreparation(actor, code, guard);
    await enqueueAttempt(makeAttempt("pending", { preparedAt }), guard, id);
    const ack = { attemptId: "pending", status: "needs review" } as const;
    await peer.acknowledge(actor, code, [ack], guard);
    await saveSnapshot({ ...response, recordedKeys: [key] }, guard, preparation);
    for (const state of ["recorded", "undone"] as const) {
      await peer.confirmAttendance(actor, code, target, state, guard);
      expect(await enqueueAttempt(makeAttempt("retry", { preparedAt: later }), guard, id)).toBe(
        "queued",
      );
      expect((await readOfflineScope(actor, code)).attempts).toMatchObject([{ ack }]);
    }
    const delayed = await reserveOfflinePreparation(actor, code, guard);
    await peer.resolveAttempt(actor, code, ack.attemptId, guard);
    await expect(
      saveSnapshot(
        { ...response, preparedAt: "2026-12-12T08:02:00.000Z", recordedKeys: [key] },
        guard,
        delayed,
      ),
    ).rejects.toBeInstanceOf(StaleOfflineScopeError);
    expect(
      await enqueueAttempt(makeAttempt("after-review", { preparedAt: later }), guard, id),
    ).toBe("saved");
  });

  it("does not recreate cleared data or let a retired device change the replacement", async () => {
    const { id, peer } = await start();
    await clearOffline(actor, code);
    await peer.confirmAttendance(actor, code, { ...target, deviceId: id }, "recorded", guard);
    expect((await readOfflineScope(actor, code)).activeDeviceId).toBeNull();
    const fresh = await reserveOfflinePreparation(actor, code, guard);
    await peer.confirmAttendance(actor, code, { ...target, deviceId: id }, "recorded", guard);
    await saveSnapshot(
      makeSnapshot(fresh.deviceId, { recordedKeys: [], preparedAt }),
      guard,
      fresh,
    );
    await expect(
      peer.confirmAttendance(actor, code, target, "recorded", () => false),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(await enqueueAttempt(makeAttempt("next", { preparedAt }), guard, fresh.deviceId)).toBe(
      "saved",
    );
  });

  it("keeps an expired roster redacted and rejects a confirmation stalled past sign-out", async () => {
    const { db, id, peer } = await start();
    await saveSnapshot(
      makeSnapshot(id, { preparedAt: later, expiresInMs: -1, recordedKeys: [] }),
      guard,
      id,
    );
    expect(await readSnapshot(actor, code)).toBeUndefined();
    await peer.confirmAttendance(actor, code, target, "recorded", guard);
    expect(await readOfflineScope(actor, code, guard, makeAttempt("expired"))).toMatchObject({
      hasTombstone: true,
      replayRecorded: false,
      snapshot: undefined,
    });
    const session = peer.createScannerSession();
    expect(await session.initialize()).toBe(true);
    const gate = db.gateNextOpen();
    const stalled = peer.confirmAttendance(actor, code, target, "recorded", session.writeGuard());
    await gate.reached;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true })),
    );
    await signOutOffline();
    gate.release();
    await expect(stalled).rejects.toMatchObject({ name: "AbortError" });
    expect([...db.storeEntries("meta"), ...db.storeEntries("markers")].map(([k]) => k)).toEqual([
      signOutGenerationKey,
    ]);
  });

  it("reports failed persistence and rolls back both the marker and version", async () => {
    const db = createFakeIndexedDB({
      legacyV1,
      abortPut: (store, k) => store === "markers" && k.endsWith(":reg-2"),
    });
    installDegradedEnvironment(db.indexedDB);
    const preparation = await reserveOfflinePreparation(actor, code, guard);
    const snapshot = makeSnapshot(preparation.deviceId, { preparedAt, recordedKeys: [] });
    await saveSnapshot(snapshot, guard, preparation);
    vi.resetModules();
    const peer = await import("@/components/admin/event-attendance/offline-store");
    await expect(
      peer.confirmAttendance(actor, code, target, "recorded", guard),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(await reserveOfflinePreparation(actor, code, guard)).toEqual(preparation);
    expect((await readOfflineScope(actor, code, guard, makeAttempt("check"))).replayRecorded).toBe(
      false,
    );
  });
});
