import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicAttendanceEvent } from "@/domain/event-attendance";
import { hashPass, type OfflineSnapshot } from "@/domain/event-pass";
import {
  maxCompensationDeviceReleases,
  maxPendingDeviceReleases,
  signOutGenerationKey,
  type PendingDeviceRelease,
  type QueuedAttempt,
} from "@/components/admin/event-attendance/offline-store";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/admin/event-attendance/EV1/scan",
}));

const cameraMock = vi.hoisted(() => ({
  decode: null as ((result: { data: string }) => void) | null,
}));
vi.mock("qr-scanner", () => ({
  default: class MockQrScanner {
    constructor(_video: HTMLVideoElement, onDecode: (result: { data: string }) => void) {
      cameraMock.decode = onDecode;
    }
    async start() {}
    destroy() {
      cameraMock.decode = null;
    }
  },
}));

const jsdomModule = process.env.FTE_JSDOM_MODULE;
const scopeKey = (actor: string, code: string) =>
  `fte-attendance-scope:${JSON.stringify([actor, code])}`;

type FakeDbOptions = {
  legacyV1?: boolean;
  onAttemptAdd?: () => void;
  onAttemptGetAll?: () => void;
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
        request.result = {
          objectStoreNames: { contains: (s: string) => databases.get(name)?.has(s) ?? false },
          close() {},
          transaction(storeNames: string[] | string, mode: IDBTransactionMode = "readonly") {
            const stores = databases.get(name)!;
            const allowedStores = new Set(Array.isArray(storeNames) ? storeNames : [storeNames]);
            for (const storeName of allowedStores) {
              if (!stores.has(storeName)) {
                throw new DOMException(`Object store not found: ${storeName}`, "NotFoundError");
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
                if (!allowedStores.has(storeName) || !stores.has(storeName)) {
                  throw new DOMException(
                    `Object store not in transaction: ${storeName}`,
                    "NotFoundError",
                  );
                }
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
                      if (storeName === "attempts") options.onAttemptGetAll?.();
                      req.result = [...map.values()];
                      req.onsuccess?.();
                    });
                    return req;
                  },
                  put(v: unknown, k: string) {
                    const req: { onsuccess?: () => void } = {};
                    schedule(() => {
                      map.set(k, v);
                      req.onsuccess?.();
                    });
                    return req;
                  },
                  add(v: unknown, k: string) {
                    const req: { onsuccess?: () => void } = {};
                    schedule(() => {
                      map.set(k, v);
                      if (storeName === "attempts") options.onAttemptAdd?.();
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
                    const req: { result?: unknown; onsuccess?: () => void } = {};
                    const keys = [...map.keys()];
                    let idx = 0;
                    const step = () => {
                      schedule(() => {
                        if (idx >= keys.length) {
                          req.result = null;
                          req.onsuccess?.();
                          return;
                        }
                        const k = keys[idx++]!;
                        req.result = {
                          key: k,
                          value: map.get(k),
                          delete: () => map.delete(k),
                          continue: step,
                        };
                        req.onsuccess?.();
                      });
                    };
                    step();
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
    let stores = databases.get("fte-event-attendance-v1");
    if (!stores) {
      stores = new Map<string, Map<string, unknown>>([
        ["snapshots", new Map()],
        ["attempts", new Map()],
        ["markers", new Map()],
        ...(options.legacyV1 ? [] : [["meta", new Map()] as const]),
      ]);
      databases.set("fte-event-attendance-v1", stores);
    }
    return stores;
  };

  return {
    indexedDB,
    seed(store: "snapshots" | "attempts" | "markers" | "meta", k: string, v: unknown) {
      ensureDb().get(store)!.set(k, v);
    },
    seedScope(
      actor: string,
      code: string,
      record: {
        actor: string;
        code: string;
        activeDeviceId: string | null;
        pendingReleases: PendingDeviceRelease[];
      },
    ) {
      const storeName = options.legacyV1 ? "markers" : "meta";
      ensureDb().get(storeName)!.set(scopeKey(actor, code), record);
    },
    scopeRecord(actor: string, code: string) {
      const stores = databases.get("fte-event-attendance-v1");
      const storeName = options.legacyV1 ? "markers" : "meta";
      return stores?.get(storeName)?.get(scopeKey(actor, code)) as
        | {
            actor: string;
            code: string;
            activeDeviceId: string | null;
            pendingReleases: PendingDeviceRelease[];
          }
        | undefined;
    },
    entry(store: "snapshots" | "attempts" | "markers" | "meta", k: string) {
      return databases.get("fte-event-attendance-v1")?.get(store)?.get(k);
    },
    persistedGeneration() {
      const stores = databases.get("fte-event-attendance-v1");
      return (stores?.get("meta")?.get(signOutGenerationKey) ??
        stores?.get("markers")?.get(signOutGenerationKey)) as string | undefined;
    },
    storeNames() {
      return [...(databases.get("fte-event-attendance-v1")?.keys() ?? [])];
    },
    databaseNames() {
      return [...databases.keys()];
    },
    counts() {
      const s = databases.get("fte-event-attendance-v1");
      return [
        s?.get("snapshots")?.size ?? 0,
        s?.get("attempts")?.size ?? 0,
        s?.get("markers")?.size ?? 0,
      ];
    },
    attempts() {
      const map = databases.get("fte-event-attendance-v1")?.get("attempts");
      return map ? ([...map.values()] as QueuedAttempt[]) : [];
    },
  };
}

function createMemoryLocalStorage() {
  const entries = new Map<string, string>();
  return {
    entries,
    storage: {
      getItem: (k: string) => entries.get(k) ?? null,
      setItem: (k: string, v: string) => {
        entries.set(k, v);
      },
      removeItem: (k: string) => {
        entries.delete(k);
      },
      clear: () => {
        entries.clear();
      },
    },
  };
}

function createQuotaLocalStorage() {
  return {
    getItem: () => null,
    setItem: () => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    },
    removeItem: () => {},
    clear: () => {},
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

const pendingDigests = new Set<Promise<unknown>>();

async function flushUi(rounds = 24) {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await Promise.resolve();
    });
    while (pendingDigests.size > 0) {
      await act(async () => {
        await Promise.allSettled([...pendingDigests]);
      });
    }
  }
}

async function flushUntil(predicate: () => boolean, maxRounds = 400) {
  for (let i = 0; i < maxRounds; i++) {
    if (predicate()) return;
    await act(async () => {
      await Promise.resolve();
    });
    while (pendingDigests.size > 0) {
      await act(async () => {
        await Promise.allSettled([...pendingDigests]);
      });
    }
  }
}

const TOKEN_A = `FTE1:${"A".repeat(32)}`;
const TOKEN_B = `FTE1:${"B".repeat(32)}`;

describe.skipIf(!jsdomModule)(
  "mounted EventScanner offline scope, expiry, retry, and peer races",
  () => {
    let dom: { window: Window & typeof globalThis };
    let root: Root | null = null;
    let container: HTMLDivElement;
    let createRoot: typeof import("react-dom/client").createRoot;
    let EventScanner: typeof import("@/components/admin/event-attendance/event-scanner").EventScanner;
    let peerStore: typeof import("@/components/admin/event-attendance/offline-store");
    let hashA = "";
    let hashB = "";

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
      Object.defineProperty(dom.window.navigator, "locks", {
        configurable: true,
        value: undefined,
      });
      Object.defineProperty(dom.window.document, "hidden", { configurable: true, value: false });
    }

    function makeSnapshot(options: {
      deviceId: string;
      expiresAtMs?: number;
      preparedAt?: string;
      revision?: number;
      includeAlice?: boolean;
      includeBob?: boolean;
    }): OfflineSnapshot {
      const now = Date.now();
      const expiresAtMs = options.expiresAtMs ?? now + 3600_000;
      const registrations: OfflineSnapshot["registrations"] = [];
      if (options.includeAlice !== false) {
        registrations.push({
          id: "reg-1",
          eventId: "event-1",
          passHash: hashA,
          version: 1,
          createdAt: new Date(now - 60_000).toISOString(),
          student: { studentId: "2026-0001", name: "Alice Synthetic", program: "BSCS" },
        });
      }
      if (options.includeBob !== false) {
        registrations.push({
          id: "reg-2",
          eventId: "event-1",
          passHash: hashB,
          version: 1,
          createdAt: new Date(now - 60_000).toISOString(),
          student: { studentId: "2026-0002", name: "Bob Synthetic", program: "BSIT" },
        });
      }
      return {
        actor: "actor-1",
        code: "EV1",
        eventId: "event-1",
        title: "Synthetic Event",
        revision: options.revision ?? 1,
        deviceId: options.deviceId,
        preparedAt: options.preparedAt ?? new Date(now).toISOString(),
        expiresAt: new Date(expiresAtMs).toISOString(),
        sessions: [
          {
            id: "session-1",
            title: "AM In",
            opensAt: new Date(now - 60_000).toISOString(),
            closesAt: new Date(now + 7200_000).toISOString(),
          },
        ],
        registrations,
        recordedKeys: [],
      };
    }

    function makeEvent(revision = 1): PublicAttendanceEvent & { revision: number } {
      const now = Date.now();
      return {
        id: "event-1",
        code: "EV1",
        title: "Synthetic Event",
        revision,
        fields: ["name"],
        sessions: [
          {
            id: "session-1",
            title: "AM In",
            opensAt: new Date(now - 60_000).toISOString(),
            closesAt: new Date(now + 7200_000).toISOString(),
          },
        ],
      } as unknown as PublicAttendanceEvent & { revision: number };
    }

    let restoreSubtleDigest: (() => void) | null = null;

    beforeAll(async () => {
      hashA = await hashPass(TOKEN_A);
      hashB = await hashPass(TOKEN_B);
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

      vi.resetModules();
      peerStore = await import("@/components/admin/event-attendance/offline-store");

      vi.resetModules();
      installDomGlobals();
      ({ createRoot } = await import("react-dom/client"));
      ({ EventScanner } = await import("@/components/admin/event-attendance/event-scanner"));

      const subtle = globalThis.crypto.subtle;
      const originalDigest = subtle.digest.bind(subtle);
      const originalDescriptor = Object.getOwnPropertyDescriptor(subtle, "digest");
      subtle.digest = ((algorithm: AlgorithmIdentifier, data: BufferSource) => {
        const promise = originalDigest(algorithm, data);
        pendingDigests.add(promise);
        void promise.finally(() => {
          pendingDigests.delete(promise);
        });
        return promise;
      }) as typeof subtle.digest;
      restoreSubtleDigest = () => {
        if (originalDescriptor) {
          Object.defineProperty(subtle, "digest", originalDescriptor);
        } else {
          delete (subtle as { digest?: unknown }).digest;
        }
      };
    });

    beforeEach(() => {
      cameraMock.decode = null;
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
      vi.useRealTimers();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    afterAll(() => {
      restoreSubtleDigest?.();
      restoreSubtleDigest = null;
      pendingDigests.clear();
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

    async function mountScanner(revision = 1, admissionId?: string | null) {
      root = createRoot(container);
      await act(async () => {
        root!.render(
          createElement(EventScanner, {
            event: makeEvent(revision),
            actor: "actor-1",
            ...(admissionId !== undefined ? { admissionId } : {}),
          }),
        );
      });
      await flushUi();
    }

    async function setOnline(value: boolean) {
      Object.defineProperty(dom.window.navigator, "onLine", { configurable: true, value });
      await act(async () => {
        window.dispatchEvent(new Event(value ? "online" : "offline"));
      });
      await flushUi();
    }

    async function runAsPeer<T>(fn: () => Promise<T>): Promise<T> {
      const scannerWindow = window;
      vi.stubGlobal("window", new dom.window.EventTarget());
      try {
        return await fn();
      } finally {
        vi.stubGlobal("window", scannerWindow);
      }
    }

    const schemas = [
      { label: "standard v1 DB with meta store", legacyV1: false },
      { label: "legacy pre-existing v1 DB without meta store", legacyV1: true },
    ] as const;

    it.each(schemas)(
      "requires a recorded marker after a peer resolves a scan ($label)",
      async ({ legacyV1 }) => {
        const db = createFakeIndexedDB({ legacyV1 });
        vi.stubGlobal("indexedDB", db.indexedDB);
        vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
        vi.stubGlobal("BroadcastChannel", undefined);
        vi.stubGlobal("fetch", async () => jsonResponse({ counts: {} }));
        const peer = peerStore.createScannerSession();
        expect(await peer.initialize()).toBe(true);
        const guard = peer.writeGuard();
        const deviceId = await peerStore.reserveOfflineScope("actor-1", "EV1", guard);
        await peerStore.saveSnapshot(makeSnapshot({ deviceId }), guard, deviceId);
        await mountScanner();
        await setOnline(false);
        await clickButton("Start camera");
        async function frame(data: string) {
          await act(async () => cameraMock.decode!({ data }));
          await flushUi();
        }
        await frame(TOKEN_A);
        const alice = db.attempts()[0]!;
        expect(alice.registrationId).toBe("reg-1");
        await runAsPeer(() =>
          peerStore.acknowledge(
            "actor-1",
            "EV1",
            [{ attemptId: alice.attemptId, status: "rejected" }],
            guard,
          ),
        );
        await frame(TOKEN_A);
        expect(container.textContent).toContain("This scan needs review.");
        await runAsPeer(() => peerStore.resolveAttempt("actor-1", "EV1", alice.attemptId, guard));
        await frame(TOKEN_A);
        expect(db.attempts()).toHaveLength(0);
        expect(container.textContent).not.toContain("Already counted:");
        expect(container.textContent).toContain("Attendance is not confirmed.");
        await frame(TOKEN_B);
        const bob = db.attempts()[0]!;
        expect(bob.registrationId).toBe("reg-2");
        await runAsPeer(() =>
          peerStore.acknowledge(
            "actor-1",
            "EV1",
            [{ attemptId: bob.attemptId, status: "accepted" }],
            guard,
          ),
        );
        await frame(TOKEN_B);
        expect(db.attempts()).toHaveLength(0);
        expect(container.textContent).toContain("Already counted: Bob Synthetic");
        for (const replay of [alice, { ...bob, sessionId: "session-2" }]) {
          const scope = await peerStore.readOfflineScope("actor-1", "EV1", guard, replay);
          expect(scope.replayRecorded).toBe(false);
        }
      },
    );

    it.each(schemas)(
      "healthy lifecycle: event-scoped prepare, offline scan + replay, sync, exact clear-device release, and UUID rotation ($label)",
      async ({ legacyV1 }) => {
        const db = createFakeIndexedDB({ legacyV1 });
        const { storage, entries } = createMemoryLocalStorage();
        vi.stubGlobal("indexedDB", db.indexedDB);
        vi.stubGlobal("localStorage", storage);
        vi.stubGlobal("BroadcastChannel", undefined);

        const preparedIds: string[] = [];
        const clearedIds: string[] = [];
        let syncedAttempts: string[] = [];

        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            const payload = init?.body
              ? (JSON.parse(init.body) as {
                  action?: string;
                  deviceId?: string;
                  attempts?: Array<{ attemptId: string }>;
                })
              : {};
            if (payload.action === "prepare") {
              const dev = payload.deviceId ?? "";
              preparedIds.push(dev);
              return jsonResponse(
                makeSnapshot({
                  deviceId: dev,
                  preparedAt: new Date(Date.now() + preparedIds.length * 1000).toISOString(),
                }),
              );
            }
            if (payload.action === "sync") {
              syncedAttempts = (payload.attempts ?? []).map((a) => a.attemptId);
              return jsonResponse({
                acks: syncedAttempts.map((attemptId) => ({ attemptId, status: "accepted" })),
              });
            }
            if (payload.action === "clear-device") {
              clearedIds.push(payload.deviceId ?? "");
              return jsonResponse({ ok: true });
            }
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner();
        expect(db.databaseNames()).toEqual(["fte-event-attendance-v1"]);
        expect(db.storeNames().includes("meta")).toBe(!legacyV1);

        await clickButton("More");
        await clickButton("Prepare offline");
        await flushUi();
        expect(preparedIds).toHaveLength(1);
        const id1 = preparedIds[0]!;
        expect(id1.length).toBeGreaterThan(0);
        expect(entries.has("fte-attendance-device")).toBe(false);
        expect(db.scopeRecord("actor-1", "EV1")?.activeDeviceId).toBe(id1);

        await setOnline(false);
        await clickButton("Start camera");
        await flushUi();
        await act(async () => {
          cameraMock.decode!({ data: TOKEN_A });
        });
        await flushUi();
        expect(db.attempts()).toHaveLength(1);
        expect(container.textContent).toContain("Alice Synthetic");
        expect(container.textContent).toContain("Saved on this phone: 1 · Needs review: 0");

        // Re-scanning inside 4s ack window while snapshot is valid replays without writing twice.
        await act(async () => {
          cameraMock.decode!({ data: TOKEN_A });
        });
        await flushUi();
        expect(db.attempts()).toHaveLength(1);
        expect(container.textContent).toContain("Already scanned just now");
        expect(container.textContent).toContain(
          "Waiting for sync. Attendance is not confirmed yet.",
        );
        expect(container.textContent).not.toContain("Already counted:");

        // Reconnect, sync, and clear -> exact id1 released.
        await setOnline(true);
        await clickButton("More");
        await clickButton("Sync now");
        await flushUi();
        expect(syncedAttempts).toHaveLength(1);
        expect(db.attempts()).toHaveLength(0);

        await clickButton("More");
        await clickButton("Clear offline data");
        await flushUi();
        expect(clearedIds).toEqual([id1]);
        expect(db.scopeRecord("actor-1", "EV1")).toBeUndefined();
        expect(container.textContent).toContain("Offline data cleared from this phone.");

        // Re-prepare rotates to a brand-new UUID and retires exact id2 on clear.
        await clickButton("More");
        await clickButton("Prepare offline");
        await flushUi();
        expect(preparedIds).toHaveLength(2);
        const id2 = preparedIds[1]!;
        expect(id2).not.toBe(id1);
        expect(entries.has("fte-attendance-device")).toBe(false);

        await clickButton("More");
        await clickButton("Clear offline data");
        await flushUi();
        expect(clearedIds).toEqual([id1, id2]);
        expect(db.databaseNames()).toEqual(["fte-event-attendance-v1"]);
      },
    );

    it.each(schemas)(
      "peer clearing blocks stale ack replay, offline search, and stale enqueue, and peer re-prepare invalidates stale ack ($label)",
      async ({ legacyV1 }) => {
        vi.useFakeTimers();
        const db = createFakeIndexedDB({ legacyV1 });
        vi.stubGlobal("indexedDB", db.indexedDB);
        vi.stubGlobal("localStorage", createQuotaLocalStorage());
        vi.stubGlobal("BroadcastChannel", undefined);

        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            const payload = init?.body
              ? (JSON.parse(init.body) as { action?: string; deviceId?: string })
              : {};
            if (payload.action === "prepare") {
              const dev = payload.deviceId ?? "";
              return jsonResponse(makeSnapshot({ deviceId: dev }));
            }
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner();
        await clickButton("More");
        await clickButton("Prepare offline");
        await flushUi();
        const id1 = db.scopeRecord("actor-1", "EV1")!.activeDeviceId!;

        await setOnline(false);
        await clickButton("Start camera");
        await flushUi();

        // Offline scan Alice -> cached in scanAck.
        await act(async () => {
          cameraMock.decode!({ data: TOKEN_A });
        });
        await flushUi();
        expect(db.attempts()).toHaveLength(1);
        expect(container.textContent).toContain("Alice Synthetic");

        // Let result card fade at 2.6s while still inside 4s ack window and before 3s timer.
        await act(async () => {
          await vi.advanceTimersByTimeAsync(2600);
        });
        await flushUi();
        expect(container.textContent).not.toContain("Alice Synthetic");

        // Peer tab clears offline data (confirming discard of Alice's queued attempt).
        await runAsPeer(async () => {
          const peerSession = peerStore.createScannerSession();
          expect(await peerSession.initialize()).toBe(true);
          const guard = peerSession.writeGuard();
          const pendingErr = await peerStore
            .clearOffline("actor-1", "EV1", undefined, guard)
            .catch((e: unknown) => e);
          expect(pendingErr).toBeInstanceOf(peerStore.PendingOfflineEvidenceError);
          await peerStore.clearOffline(
            "actor-1",
            "EV1",
            pendingErr as InstanceType<typeof peerStore.PendingOfflineEvidenceError>,
            guard,
          );
        });
        expect(db.attempts()).toHaveLength(0);
        expect(db.scopeRecord("actor-1", "EV1")?.pendingReleases.map((r) => r.deviceId)).toEqual([
          id1,
        ]);

        // Before 3s timer fires, re-present TOKEN_A inside 4s window: must NOT replay Alice or write.
        await act(async () => {
          cameraMock.decode!({ data: TOKEN_A });
        });
        await flushUi();
        expect(db.attempts()).toHaveLength(0);
        expect(container.textContent).not.toContain("Alice Synthetic");
        expect(container.textContent).not.toContain("Already scanned just now");
        expect(container.textContent).toContain("Cleared offline list will finish releasing");

        // Offline search must also refuse stale snapshot PII.
        await clickButton("Find student");
        const searchInput = container.querySelector<HTMLInputElement>("#ea-student-search")!;
        const setInputValue = Object.getOwnPropertyDescriptor(
          dom.window.HTMLInputElement.prototype,
          "value",
        )!.set!;
        await act(async () => {
          setInputValue.call(searchInput, "Alice");
          searchInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
        });
        await clickButton("Search registrations");
        await flushUi();
        expect(container.textContent).not.toContain("Alice Synthetic");

        // Case 2: fresh snapshot prepared, then peer clears and scanner tries a different pass (TOKEN_B)
        // before timer -> enqueueAttempt rejects with StaleOfflineScopeError (zero writes, no PII).
        await act(async () => root!.unmount());
        root = null;
        await setOnline(true);
        await runAsPeer(async () => {
          const peerSession = peerStore.createScannerSession();
          expect(await peerSession.initialize()).toBe(true);
          const guard = peerSession.writeGuard();
          const scope = await peerStore.readOfflineScope("actor-1", "EV1");
          await peerStore.acknowledgeRetiredDevices("actor-1", "EV1", scope.pendingReleases, guard);
        });

        await mountScanner();
        await clickButton("More");
        await clickButton("Prepare offline");
        await flushUi();
        const id2 = db.scopeRecord("actor-1", "EV1")!.activeDeviceId!;
        await setOnline(false);
        await clickButton("Start camera");
        await flushUi();

        // Peer clears id2 silently before scanner notices.
        await runAsPeer(async () => {
          const peerSession = peerStore.createScannerSession();
          expect(await peerSession.initialize()).toBe(true);
          await peerStore.clearOffline("actor-1", "EV1", undefined, peerSession.writeGuard());
        });

        await act(async () => {
          cameraMock.decode!({ data: TOKEN_B });
        });
        await flushUi();
        expect(db.attempts()).toHaveLength(0);
        expect(container.textContent).not.toContain("Bob Synthetic");
        expect(container.textContent).toContain("cleared or replaced");
        expect(db.scopeRecord("actor-1", "EV1")?.pendingReleases.map((r) => r.deviceId)).toEqual([
          id2,
        ]);

        // Case 3: peer re-prepares SAME deviceId with new preparedAt revoking Alice -> stale ack blocked.
        await act(async () => root!.unmount());
        root = null;
        await setOnline(true);
        await runAsPeer(async () => {
          const peerSession = peerStore.createScannerSession();
          expect(await peerSession.initialize()).toBe(true);
          const guard = peerSession.writeGuard();
          const scope = await peerStore.readOfflineScope("actor-1", "EV1");
          await peerStore.acknowledgeRetiredDevices("actor-1", "EV1", scope.pendingReleases, guard);
        });

        await mountScanner();
        await clickButton("More");
        await clickButton("Prepare offline");
        await flushUi();
        const id3 = db.scopeRecord("actor-1", "EV1")!.activeDeviceId!;
        await setOnline(false);
        await clickButton("Start camera");
        await flushUi();

        await act(async () => {
          cameraMock.decode!({ data: TOKEN_A });
        });
        await flushUi();
        expect(container.textContent).toContain("Alice Synthetic");

        await act(async () => {
          await vi.advanceTimersByTimeAsync(2600);
        });
        await flushUi();
        expect(container.textContent).not.toContain("Alice Synthetic");

        // Peer re-prepares same id3 with newer preparedAt where Alice was revoked.
        await runAsPeer(async () => {
          const peerSession = peerStore.createScannerSession();
          expect(await peerSession.initialize()).toBe(true);
          const guard = peerSession.writeGuard();
          const reused = await peerStore.reserveOfflineScope("actor-1", "EV1", guard);
          expect(reused).toBe(id3);
          await peerStore.saveSnapshot(
            makeSnapshot({
              deviceId: id3,
              preparedAt: new Date(Date.now() + 10_000).toISOString(),
              includeAlice: false,
            }),
            guard,
            id3,
          );
        });

        await act(async () => {
          cameraMock.decode!({ data: TOKEN_A });
        });
        await flushUi();
        expect(container.textContent).not.toContain("Alice Synthetic");
        expect(container.textContent).not.toContain("Already scanned just now");
        expect(container.textContent).toContain("This pass doesn't work for this event.");
      },
    );

    it.each(schemas)(
      "expired-before-timer and async expiry at hash/write/pending redact PII and block stale ack replay ($label)",
      async ({ legacyV1 }) => {
        vi.useFakeTimers();
        const baseNow = Date.now();

        // Subcase A: expired-before-timer stale ack replay.
        const dbA = createFakeIndexedDB({ legacyV1 });
        const snapA = makeSnapshot({ deviceId: "dev-exp-a", expiresAtMs: baseNow + 3500 });
        dbA.seed("snapshots", "actor-1:EV1", snapA);
        dbA.seedScope("actor-1", "EV1", {
          actor: "actor-1",
          code: "EV1",
          activeDeviceId: "dev-exp-a",
          pendingReleases: [],
        });
        vi.stubGlobal("indexedDB", dbA.indexedDB);
        vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
        vi.stubGlobal("BroadcastChannel", undefined);
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner();
        await setOnline(false);
        await clickButton("Start camera");
        await flushUi();

        await act(async () => {
          cameraMock.decode!({ data: TOKEN_A });
        });
        await flushUi();
        expect(dbA.attempts()).toHaveLength(1);
        expect(container.textContent).toContain("Alice Synthetic");

        // Fade result card at 2.6s (still inside 4s ack window and before 3.5s expiry).
        await act(async () => {
          await vi.advanceTimersByTimeAsync(2600);
        });
        await flushUi();
        expect(container.textContent).not.toContain("Alice Synthetic");

        // Jump wall clock past 3.5s expiry WITHOUT firing the expiry timer.
        vi.setSystemTime(baseNow + 3600);
        await act(async () => {
          cameraMock.decode!({ data: TOKEN_A });
        });
        await flushUi();
        expect(dbA.attempts()).toHaveLength(1);
        expect(container.textContent).not.toContain("Alice Synthetic");
        expect(container.textContent).not.toContain("Already scanned just now");
        expect(
          Object.keys(
            (dbA.entry("snapshots", "actor-1:EV1") as Record<string, unknown>) ?? {},
          ).sort(),
        ).toEqual(["actor", "code", "deviceId"]);

        await act(async () => root!.unmount());
        root = null;

        // Subcase B: async expiry during hashPass -> zero writes, no student PII.
        const tB = Date.now();
        const dbB = createFakeIndexedDB({ legacyV1 });
        const snapB = makeSnapshot({ deviceId: "dev-exp-b", expiresAtMs: tB + 5000 });
        dbB.seed("snapshots", "actor-1:EV1", snapB);
        dbB.seedScope("actor-1", "EV1", {
          actor: "actor-1",
          code: "EV1",
          activeDeviceId: "dev-exp-b",
          pendingReleases: [],
        });
        vi.stubGlobal("indexedDB", dbB.indexedDB);

        await mountScanner();
        await setOnline(false);
        await clickButton("Start camera");
        await flushUi();

        const origDigest = crypto.subtle.digest.bind(crypto.subtle);
        let jumpedHash = false;
        const digestSpy = vi
          .spyOn(crypto.subtle, "digest")
          .mockImplementation(async (algorithm: AlgorithmIdentifier, data: BufferSource) => {
            const res = await origDigest(algorithm, data);
            if (!jumpedHash) {
              jumpedHash = true;
              vi.setSystemTime(tB + 6000);
            }
            return res;
          });

        await act(async () => {
          cameraMock.decode!({ data: TOKEN_A });
        });
        await flushUi();
        digestSpy.mockRestore();
        expect(dbB.attempts()).toHaveLength(0);
        expect(container.textContent).not.toContain("Alice Synthetic");

        await act(async () => root!.unmount());
        root = null;

        // Subcase C: async expiry during enqueueAttempt write -> attempt saved, PII redacted, no ack replay.
        const tC = Date.now();
        let expireOnWrite = false;
        const dbC = createFakeIndexedDB({
          legacyV1,
          onAttemptAdd: () => {
            if (expireOnWrite) {
              expireOnWrite = false;
              vi.setSystemTime(tC + 6000);
            }
          },
        });
        const snapC = makeSnapshot({ deviceId: "dev-exp-c", expiresAtMs: tC + 5000 });
        dbC.seed("snapshots", "actor-1:EV1", snapC);
        dbC.seedScope("actor-1", "EV1", {
          actor: "actor-1",
          code: "EV1",
          activeDeviceId: "dev-exp-c",
          pendingReleases: [],
        });
        vi.stubGlobal("indexedDB", dbC.indexedDB);

        await mountScanner();
        await setOnline(false);
        await clickButton("Start camera");
        await flushUi();
        expireOnWrite = true;

        await act(async () => {
          cameraMock.decode!({ data: TOKEN_A });
        });
        await flushUi();
        expect(dbC.attempts()).toHaveLength(1);
        expect(container.textContent).toContain("Saved on this phone");
        expect(container.textContent).not.toContain("Alice Synthetic");

        await act(async () => {
          cameraMock.decode!({ data: TOKEN_A });
        });
        await flushUi();
        expect(container.textContent).not.toContain("Alice Synthetic");
        expect(container.textContent).not.toContain("Already scanned just now");

        await act(async () => root!.unmount());
        root = null;

        // Subcase D: async expiry during refreshPending -> attempt saved, PII redacted, no ack replay.
        const tD = Date.now();
        let sawAdd = false;
        let jumpedPending = false;
        const dbD = createFakeIndexedDB({
          legacyV1,
          onAttemptAdd: () => {
            sawAdd = true;
          },
          onAttemptGetAll: () => {
            if (sawAdd && !jumpedPending) {
              jumpedPending = true;
              vi.setSystemTime(tD + 6000);
            }
          },
        });
        const snapD = makeSnapshot({ deviceId: "dev-exp-d", expiresAtMs: tD + 5000 });
        dbD.seed("snapshots", "actor-1:EV1", snapD);
        dbD.seedScope("actor-1", "EV1", {
          actor: "actor-1",
          code: "EV1",
          activeDeviceId: "dev-exp-d",
          pendingReleases: [],
        });
        vi.stubGlobal("indexedDB", dbD.indexedDB);

        await mountScanner();
        await setOnline(false);
        await clickButton("Start camera");
        await flushUi();

        await act(async () => {
          cameraMock.decode!({ data: TOKEN_A });
        });
        await flushUi();
        expect(dbD.attempts()).toHaveLength(1);
        expect(container.textContent).not.toContain("Alice Synthetic");

        await act(async () => {
          cameraMock.decode!({ data: TOKEN_A });
        });
        await flushUi();
        expect(container.textContent).not.toContain("Alice Synthetic");
        expect(container.textContent).not.toContain("Already scanned just now");
      },
    );

    it.each(schemas)(
      "durable retry recovers offline/500 clear-device, unblocks full release queue on prepare, and latches 403 drain auth error ($label)",
      async ({ legacyV1 }) => {
        const db = createFakeIndexedDB({ legacyV1 });
        vi.stubGlobal("indexedDB", db.indexedDB);
        vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
        vi.stubGlobal("BroadcastChannel", undefined);

        let clearStatus = 200;
        const clearCalls: string[] = [];
        const preparedIds: string[] = [];
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            const payload = init?.body
              ? (JSON.parse(init.body) as { action?: string; deviceId?: string })
              : {};
            if (payload.action === "prepare") {
              const dev = payload.deviceId ?? "";
              preparedIds.push(dev);
              return jsonResponse(makeSnapshot({ deviceId: dev }));
            }
            if (payload.action === "clear-device") {
              clearCalls.push(payload.deviceId ?? "");
              if (clearStatus >= 400) {
                return jsonResponse(
                  { error: clearStatus === 403 ? "Officer access revoked." : "Temporary failure." },
                  clearStatus,
                );
              }
              return jsonResponse({ ok: true });
            }
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner();
        await clickButton("More");
        await clickButton("Prepare offline");
        await flushUi();
        const id1 = preparedIds[0]!;

        // Clear while offline -> durable pending release, zero clear-device network calls.
        await setOnline(false);
        await clickButton("More");
        await clickButton("Clear offline data");
        await flushUi();
        expect(clearCalls).toEqual([]);
        expect(db.scopeRecord("actor-1", "EV1")?.pendingReleases.map((r) => r.deviceId)).toEqual([
          id1,
        ]);
        expect(container.textContent).toContain("Reconnect and clear again");
        expect(container.textContent).toContain(
          "Cleared offline list will finish releasing on the server when you reconnect.",
        );

        // Reconnect while server returns 500 -> release stays durable and UI warns truthfully.
        clearStatus = 500;
        await setOnline(true);
        expect(clearCalls).toEqual([id1]);
        expect(db.scopeRecord("actor-1", "EV1")?.pendingReleases.map((r) => r.deviceId)).toEqual([
          id1,
        ]);
        expect(container.textContent).toContain(
          "Cleared offline list is still waiting for server release.",
        );

        // Server recovers -> manual Sync now drains and confirms server release.
        clearStatus = 200;
        await clickButton("More");
        await clickButton("Sync now");
        await flushUi();
        expect(clearCalls).toEqual([id1, id1]);
        expect(db.scopeRecord("actor-1", "EV1")).toBeUndefined();
        expect(container.textContent).not.toContain("still waiting for server release");
        expect(container.textContent).toContain("Cleared offline list released on the server.");

        // Queue full (16 pending releases): while server fails, Prepare offline surfaces queue-full error without minting a 17th device.
        const fullReleases: PendingDeviceRelease[] = Array.from(
          { length: maxPendingDeviceReleases },
          (_, i) => ({
            deviceId: `retired-${i + 1}`,
            releaseId: `rel-${i + 1}`,
          }),
        );
        db.seedScope("actor-1", "EV1", {
          actor: "actor-1",
          code: "EV1",
          activeDeviceId: null,
          pendingReleases: fullReleases,
        });
        clearStatus = 500;
        const beforePrepareCount = preparedIds.length;
        await clickButton("More");
        await clickButton("Prepare offline");
        await flushUntil(() =>
          (container.textContent ?? "").includes("Too many cleared offline sessions"),
        );
        await flushUi();
        expect(preparedIds).toHaveLength(beforePrepareCount);
        expect(container.textContent).toContain("Too many cleared offline sessions");
        expect(db.scopeRecord("actor-1", "EV1")?.pendingReleases).toHaveLength(
          maxPendingDeviceReleases,
        );

        // Server recovers -> Prepare offline drains full queue and succeeds with a fresh device UUID.
        clearStatus = 200;
        await clickButton("More");
        await clickButton("Prepare offline");
        await flushUntil(
          () =>
            preparedIds.length === beforePrepareCount + 1 &&
            (db.scopeRecord("actor-1", "EV1")?.pendingReleases.length ?? 1) === 0,
        );
        await flushUi();
        expect(preparedIds).toHaveLength(beforePrepareCount + 1);
        const idFresh = preparedIds[preparedIds.length - 1]!;
        expect(db.scopeRecord("actor-1", "EV1")?.activeDeviceId).toBe(idFresh);
        expect(db.scopeRecord("actor-1", "EV1")?.pendingReleases).toEqual([]);

        // 403 during clear-device drain: local data cleared, pending release retained, access denied latched,
        // and subsequent peer prepare + lifecycle refresh must never republish roster identities.
        clearStatus = 403;
        await clickButton("More");
        await clickButton("Clear offline data");
        await flushUi();
        expect(db.counts()[0]).toBe(0);
        expect(db.scopeRecord("actor-1", "EV1")?.pendingReleases.map((r) => r.deviceId)).toEqual([
          idFresh,
        ]);
        expect(button("Start camera").disabled).toBe(true);
        expect(container.textContent).toContain("Officer access revoked.");
        expect(container.textContent).toContain("Local offline data was cleared");

        await runAsPeer(async () => {
          const peerSession = peerStore.createScannerSession();
          expect(await peerSession.initialize()).toBe(true);
          const guard = peerSession.writeGuard();
          const peerId = await peerStore.reserveOfflineScope("actor-1", "EV1", guard);
          await peerStore.saveSnapshot(
            makeSnapshot({
              deviceId: peerId,
              preparedAt: new Date(Date.now() + 20_000).toISOString(),
            }),
            guard,
            peerId,
          );
        });
        await setOnline(false);
        await act(async () => {
          document.dispatchEvent(new Event("visibilitychange"));
        });
        await flushUi();
        expect(container.textContent).not.toContain("Alice Synthetic");
        expect(container.textContent).not.toContain("Bob Synthetic");
        expect(container.textContent).toContain("Officer access revoked.");
        expect(db.scopeRecord("actor-1", "EV1")?.pendingReleases.map((r) => r.deviceId)).toEqual([
          idFresh,
        ]);
      },
    );

    it.each(schemas)(
      "offline-scope 403 null and sensitive payloads latch denial, suppress review technical details, and surface pre-drain notice ($label)",
      async ({ legacyV1 }) => {
        const db = createFakeIndexedDB({ legacyV1 });
        const seededSnap = makeSnapshot({ deviceId: "dev-seeded" });
        db.seed("snapshots", "actor-1:EV1", seededSnap);
        db.seed("attempts", "rev-offline-1", {
          actor: "actor-1",
          code: "EV1",
          eventId: "event-1",
          attemptId: "rev-offline-1",
          sessionId: "session-1",
          registrationId: "reg-1",
          passHash: hashA,
          capturedAt: new Date().toISOString(),
          preparedAt: seededSnap.preparedAt,
          source: "scan",
          ack: {
            attemptId: "rev-offline-1",
            status: "needs review",
            message: "Offline pass revoked",
          },
        });
        db.seedScope("actor-1", "EV1", {
          actor: "actor-1",
          code: "EV1",
          activeDeviceId: "dev-seeded",
          pendingReleases: [{ deviceId: "dev-old-1", releaseId: "rel-old-1" }],
        });
        vi.stubGlobal("indexedDB", db.indexedDB);
        vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
        vi.stubGlobal("BroadcastChannel", undefined);

        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
            if (payload.action === "clear-device") {
              return jsonResponse(null, 403);
            }
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner();
        // Init drain of dev-old-1 hits 403 JSON null: latches denial, keeps durable review attempt + pending release,
        // displays generic denial status and aggregate counts, and hides review technical details from DOM.
        expect(button("Start camera").disabled).toBe(true);
        expect(container.textContent).toContain("Scanner access was denied.");
        expect(container.textContent).toContain("Saved on this phone: 0 · Needs review: 1");
        expect(container.innerHTML).not.toContain("Alice Synthetic");
        expect(container.innerHTML).not.toContain("Scans to check");
        expect(container.innerHTML).not.toContain("Technical details");
        expect(container.innerHTML).not.toContain("rev-offline-1");
        expect(container.innerHTML).not.toContain("reg-1");
        expect(container.innerHTML).not.toContain("Offline pass revoked");
        expect(db.scopeRecord("actor-1", "EV1")?.pendingReleases.map((r) => r.deviceId)).toEqual([
          "dev-old-1",
        ]);
        expect(db.attempts()).toHaveLength(1);

        await act(async () => root!.unmount());
        root = null;

        // Case 2: Prepare offline pre-drain hits 403 with unknown sensitive payload -> surfaces generic denial notice,
        // hides review details, and never leaks payload or mints a new device.
        const db2 = createFakeIndexedDB({ legacyV1 });
        db2.seed("snapshots", "actor-1:EV1", seededSnap);
        db2.seed("attempts", "rev-offline-2", {
          actor: "actor-1",
          code: "EV1",
          eventId: "event-1",
          attemptId: "rev-offline-2",
          sessionId: "session-1",
          registrationId: "reg-1",
          passHash: hashA,
          capturedAt: new Date().toISOString(),
          preparedAt: seededSnap.preparedAt,
          source: "scan",
          ack: {
            attemptId: "rev-offline-2",
            status: "needs review",
            message: "Offline pass revoked",
          },
        });
        db2.seedScope("actor-1", "EV1", {
          actor: "actor-1",
          code: "EV1",
          activeDeviceId: "dev-seeded",
          pendingReleases: [{ deviceId: "dev-old-2", releaseId: "rel-old-2" }],
        });
        vi.stubGlobal("indexedDB", db2.indexedDB);

        let clearCalls2 = 0;
        let prepareCalls2 = 0;
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
            if (payload.action === "prepare") {
              prepareCalls2 += 1;
              return jsonResponse(makeSnapshot({ deviceId: "unexpected" }));
            }
            if (payload.action === "clear-device") {
              clearCalls2 += 1;
              if (clearCalls2 === 1) return jsonResponse({ error: "Transient 503" }, 503);
              return jsonResponse(
                { error: "Bearer secret-predrain-tok for officer@vsu.edu.ph denied" },
                403,
              );
            }
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner();
        // Positive control: init 503 kept scanner active with review details visible.
        expect(button("Start camera").disabled).toBe(false);
        expect(container.innerHTML).toContain("Technical details");
        expect(container.innerHTML).toContain("rev-offline-2");

        await clickButton("More");
        await clickButton("Prepare offline");
        await flushUi();

        expect(prepareCalls2).toBe(0);
        expect(button("Start camera").disabled).toBe(true);
        expect(container.textContent).toContain("Scanner access was denied.");
        expect(container.textContent).toContain("Saved on this phone: 0 · Needs review: 1");
        expect(container.innerHTML).not.toContain("secret-predrain-tok");
        expect(container.innerHTML).not.toContain("officer@vsu.edu.ph");
        expect(container.innerHTML).not.toContain("Alice Synthetic");
        expect(container.innerHTML).not.toContain("Scans to check");
        expect(container.innerHTML).not.toContain("Technical details");
        expect(container.innerHTML).not.toContain("rev-offline-2");
        expect(container.innerHTML).not.toContain("reg-1");
        expect(db2.scopeRecord("actor-1", "EV1")?.pendingReleases.map((r) => r.deviceId)).toEqual([
          "dev-old-2",
        ]);
        expect(db2.attempts()).toHaveLength(1);
      },
    );

    it.each(schemas)(
      "new device protection: delayed stale prepare compensates old device only, preserves fresh device, and resists stale releaseId ack ($label)",
      async ({ legacyV1 }) => {
        const db = createFakeIndexedDB({ legacyV1 });
        vi.stubGlobal("indexedDB", db.indexedDB);
        vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
        vi.stubGlobal("BroadcastChannel", undefined);

        const serverDevices = new Set<string>();
        const clearedIds: string[] = [];
        const stalePrepareStarted = Promise.withResolvers<string>();
        const stalePrepareReply = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
        let failCompensatingOnce = true;

        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            const payload = init?.body
              ? (JSON.parse(init.body) as { action?: string; deviceId?: string })
              : {};
            if (payload.action === "prepare") {
              const dev = payload.deviceId ?? "";
              serverDevices.add(dev);
              stalePrepareStarted.resolve(dev);
              return await stalePrepareReply.promise;
            }
            if (payload.action === "clear-device") {
              const dev = payload.deviceId ?? "";
              clearedIds.push(dev);
              if (failCompensatingOnce) {
                failCompensatingOnce = false;
                return jsonResponse({ error: "Transient 503" }, 503);
              }
              serverDevices.delete(dev);
              return jsonResponse({ ok: true });
            }
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner();
        await clickButton("More");
        await clickButton("Prepare offline");
        const id1 = await stalePrepareStarted.promise;

        // Peer clears id1 (capturing initial release object), releases id1 early, and prepares fresh id2.
        let initialRelease!: PendingDeviceRelease;
        let id2 = "";
        await runAsPeer(async () => {
          const peerSession = peerStore.createScannerSession();
          expect(await peerSession.initialize()).toBe(true);
          const guard = peerSession.writeGuard();
          await peerStore.clearOffline("actor-1", "EV1", undefined, guard);
          const afterClear = await peerStore.readOfflineScope("actor-1", "EV1");
          expect(afterClear.pendingReleases).toHaveLength(1);
          initialRelease = afterClear.pendingReleases[0]!;
          expect(initialRelease.deviceId).toBe(id1);
          serverDevices.delete(id1);
          await peerStore.acknowledgeRetiredDevices("actor-1", "EV1", [initialRelease], guard);

          id2 = await peerStore.reserveOfflineScope("actor-1", "EV1", guard);
          expect(id2).not.toBe(id1);
          serverDevices.add(id2);
          await peerStore.saveSnapshot(
            makeSnapshot({
              deviceId: id2,
              revision: 2,
              preparedAt: new Date(Date.now() + 5000).toISOString(),
            }),
            guard,
            id2,
          );
        });

        // Delayed stale prepare for id1 now arrives (recreating server row for id1).
        serverDevices.add(id1);
        stalePrepareReply.resolve(jsonResponse(makeSnapshot({ deviceId: id1, revision: 1 })));
        await flushUi();

        // Fresh id2 snapshot & activeDeviceId are untouched; compensating clear-device was attempted ONLY for id1 (transiently failed).
        const scopeAfterStale = db.scopeRecord("actor-1", "EV1");
        expect(scopeAfterStale?.activeDeviceId).toBe(id2);
        expect(
          (db.entry("snapshots", "actor-1:EV1") as OfflineSnapshot | undefined)?.deviceId,
        ).toBe(id2);
        expect(clearedIds).toEqual([id1]);
        expect(scopeAfterStale?.pendingReleases).toHaveLength(1);
        const compensatingRelease = scopeAfterStale!.pendingReleases[0]!;
        expect(compensatingRelease.deviceId).toBe(id1);
        expect(compensatingRelease.releaseId).not.toBe(initialRelease.releaseId);

        // A delayed peer acknowledgement with the stale initialRelease MUST NOT delete compensatingRelease.
        await runAsPeer(async () => {
          const peerSession = peerStore.createScannerSession();
          expect(await peerSession.initialize()).toBe(true);
          const remaining = await peerStore.acknowledgeRetiredDevices(
            "actor-1",
            "EV1",
            [initialRelease],
            peerSession.writeGuard(),
          );
          expect(remaining).toEqual([compensatingRelease]);
        });

        // Sync now retries compensating release -> clears ONLY id1 on server; fresh id2 stays protected.
        await clickButton("More");
        await clickButton("Sync now");
        await flushUi();
        expect(clearedIds).toEqual([id1, id1]);
        expect([...serverDevices]).toEqual([id2]);
        expect(db.scopeRecord("actor-1", "EV1")?.activeDeviceId).toBe(id2);
        expect(db.scopeRecord("actor-1", "EV1")?.pendingReleases).toEqual([]);
        expect(
          (db.entry("snapshots", "actor-1:EV1") as OfflineSnapshot | undefined)?.deviceId,
        ).toBe(id2);
      },
    );

    it.each(schemas)(
      "session invalidation during in-flight prepare and in-flight clear-device drain aborts writes and closes scanner ($label)",
      async ({ legacyV1 }) => {
        // Subcase A: peer sign-out under quota while prepare POST is in flight.
        const db1 = createFakeIndexedDB({ legacyV1 });
        vi.stubGlobal("indexedDB", db1.indexedDB);
        vi.stubGlobal("localStorage", createQuotaLocalStorage());
        vi.stubGlobal("BroadcastChannel", undefined);

        const prepareStarted = Promise.withResolvers<string>();
        const prepareReply = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            const payload = init?.body
              ? (JSON.parse(init.body) as { action?: string; deviceId?: string })
              : {};
            if (payload.action === "prepare") {
              const dev = payload.deviceId ?? "";
              prepareStarted.resolve(dev);
              return await prepareReply.promise;
            }
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner();
        await clickButton("More");
        await clickButton("Prepare offline");
        const prepId = await prepareStarted.promise;

        await runAsPeer(async () => {
          await expect(peerStore.signOutOffline()).resolves.toBeUndefined();
        });
        const gen1 = db1.persistedGeneration();
        expect(gen1).toEqual(expect.any(String));

        prepareReply.resolve(jsonResponse(makeSnapshot({ deviceId: prepId })));
        await flushUi();

        expect(db1.entry("snapshots", "actor-1:EV1")).toBeUndefined();
        expect(db1.scopeRecord("actor-1", "EV1")).toBeUndefined();
        expect(db1.persistedGeneration()).toBe(gen1);
        expect(db1.counts()).toEqual(legacyV1 ? [0, 0, 1] : [0, 0, 0]);
        expect(container.querySelector('[role="status"]')?.textContent).toContain(
          "Scanner session ended or could not be verified.",
        );
        expect(container.textContent).not.toMatch(/\bSigned out\b/i);

        await act(async () => root!.unmount());
        root = null;

        // Subcase B: peer sign-out under quota while clear-device drain is in flight.
        const db2 = createFakeIndexedDB({ legacyV1 });
        const snap2 = makeSnapshot({ deviceId: "dev-inval-2" });
        db2.seed("snapshots", "actor-1:EV1", snap2);
        db2.seedScope("actor-1", "EV1", {
          actor: "actor-1",
          code: "EV1",
          activeDeviceId: "dev-inval-2",
          pendingReleases: [],
        });
        vi.stubGlobal("indexedDB", db2.indexedDB);
        vi.stubGlobal("localStorage", createQuotaLocalStorage());
        vi.stubGlobal("BroadcastChannel", undefined);

        const clearStarted = Promise.withResolvers<void>();
        const clearReply = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
        let clearCalls = 0;
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
            if (payload.action === "clear-device") {
              clearCalls += 1;
              if (clearCalls === 1) {
                clearStarted.resolve();
                return await clearReply.promise;
              }
              return jsonResponse({ ok: true });
            }
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner();
        await clickButton("More");
        await clickButton("Clear offline data");
        await clearStarted.promise;

        await runAsPeer(async () => {
          await expect(peerStore.signOutOffline()).resolves.toBeUndefined();
        });
        expect(clearCalls).toBe(2);
        const gen2 = db2.persistedGeneration();
        expect(gen2).toEqual(expect.any(String));

        clearReply.resolve(jsonResponse({ ok: true }));
        await flushUi();

        expect(db2.entry("snapshots", "actor-1:EV1")).toBeUndefined();
        expect(db2.scopeRecord("actor-1", "EV1")).toBeUndefined();
        expect(db2.persistedGeneration()).toBe(gen2);
        expect(db2.counts()).toEqual(legacyV1 ? [0, 0, 1] : [0, 0, 0]);
        expect(container.querySelector('[role="status"]')?.textContent).toContain(
          "Scanner session ended or could not be verified.",
        );
        expect(container.textContent).not.toMatch(/\bSigned out\b/i);
      },
    );

    it.each(schemas)(
      "delayed prepare 5xx, gateway HTML 502, transport drop, and interrupted JSON compensate only retired old device, resist stale ack, preserve active control, and retry cleanly ($label)",
      async ({ legacyV1 }) => {
        // Subcase 1: Exact root repro — 503 after early peer clear acked + fresh id2 prepared,
        // transient clear-device 503 preserves queue + resists stale ack, manual Sync now cleans only id1.
        const db1 = createFakeIndexedDB({ legacyV1 });
        vi.stubGlobal("indexedDB", db1.indexedDB);
        vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
        vi.stubGlobal("BroadcastChannel", undefined);

        const serverDevices = new Set<string>();
        const clearedIds: string[] = [];
        const prepareStarted = Promise.withResolvers<string>();
        const prepareReply = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
        let failCompensatingOnce = true;

        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            const payload = init?.body
              ? (JSON.parse(init.body) as { action?: string; deviceId?: string })
              : {};
            if (payload.action === "prepare") {
              const dev = payload.deviceId ?? "";
              serverDevices.add(dev);
              prepareStarted.resolve(dev);
              return await prepareReply.promise;
            }
            if (payload.action === "clear-device") {
              const dev = payload.deviceId ?? "";
              clearedIds.push(dev);
              if (failCompensatingOnce) {
                failCompensatingOnce = false;
                return jsonResponse({ error: "Transient 503" }, 503);
              }
              serverDevices.delete(dev);
              return jsonResponse({ ok: true });
            }
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner();
        await clickButton("More");
        await clickButton("Prepare offline");
        const id1 = await prepareStarted.promise;

        let initialRelease!: PendingDeviceRelease;
        let id2 = "";
        await runAsPeer(async () => {
          const peerSession = peerStore.createScannerSession();
          expect(await peerSession.initialize()).toBe(true);
          const guard = peerSession.writeGuard();
          await peerStore.clearOffline("actor-1", "EV1", undefined, guard);
          initialRelease = (await peerStore.readOfflineScope("actor-1", "EV1")).pendingReleases[0]!;
          expect(initialRelease.deviceId).toBe(id1);
          serverDevices.delete(id1);
          await peerStore.acknowledgeRetiredDevices("actor-1", "EV1", [initialRelease], guard);

          id2 = await peerStore.reserveOfflineScope("actor-1", "EV1", guard);
          expect(id2).not.toBe(id1);
          serverDevices.add(id2);
          await peerStore.saveSnapshot(
            makeSnapshot({
              deviceId: id2,
              revision: 2,
              preparedAt: new Date(Date.now() + 5000).toISOString(),
            }),
            guard,
            id2,
          );
        });

        // Delayed prepare re-admits id1 on server before roster read fails with 503.
        serverDevices.add(id1);
        prepareReply.resolve(jsonResponse({ error: "Synthetic roster failure" }, 503));
        await flushUi();

        const after503 = db1.scopeRecord("actor-1", "EV1");
        expect(after503?.activeDeviceId).toBe(id2);
        expect(
          (db1.entry("snapshots", "actor-1:EV1") as OfflineSnapshot | undefined)?.deviceId,
        ).toBe(id2);
        expect(clearedIds).toEqual([id1]);
        expect(after503?.pendingReleases).toHaveLength(1);
        const compRelease = after503!.pendingReleases[0]!;
        expect(compRelease.deviceId).toBe(id1);
        expect(compRelease.releaseId).not.toBe(initialRelease.releaseId);
        expect(serverDevices.has(id2)).toBe(true);

        // Delayed stale peer acknowledgement for initialRelease must NOT delete compRelease.
        await runAsPeer(async () => {
          const peerSession = peerStore.createScannerSession();
          expect(await peerSession.initialize()).toBe(true);
          expect(
            await peerStore.acknowledgeRetiredDevices(
              "actor-1",
              "EV1",
              [initialRelease],
              peerSession.writeGuard(),
            ),
          ).toEqual([compRelease]);
        });

        // Healthy retry via Sync now drains ONLY id1 while protecting id2.
        await clickButton("More");
        await clickButton("Sync now");
        await flushUi();
        expect(clearedIds).toEqual([id1, id1]);
        expect([...serverDevices]).toEqual([id2]);
        expect(db1.scopeRecord("actor-1", "EV1")?.activeDeviceId).toBe(id2);
        expect(db1.scopeRecord("actor-1", "EV1")?.pendingReleases).toEqual([]);

        await act(async () => root!.unmount());
        root = null;

        // Subcase 2: Non-JSON 502 gateway HTML, rejected fetch transport error, and interrupted 200 JSON
        // all compensate ONLY retired old device without misclassifying as 401/403 denial.
        for (const failureKind of ["html-502", "transport-drop", "truncated-json"] as const) {
          const dbF = createFakeIndexedDB({ legacyV1 });
          vi.stubGlobal("indexedDB", dbF.indexedDB);
          vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
          vi.stubGlobal("BroadcastChannel", undefined);

          const srv = new Set<string>();
          const clears: string[] = [];
          const started = Promise.withResolvers<string>();
          const reply = Promise.withResolvers<unknown>();

          vi.stubGlobal(
            "fetch",
            vi.fn(async (url: string, init?: { body?: string }) => {
              if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
              const payload = init?.body
                ? (JSON.parse(init.body) as { action?: string; deviceId?: string })
                : {};
              if (payload.action === "prepare") {
                const dev = payload.deviceId ?? "";
                srv.add(dev);
                started.resolve(dev);
                return await reply.promise;
              }
              if (payload.action === "clear-device") {
                const dev = payload.deviceId ?? "";
                clears.push(dev);
                srv.delete(dev);
                return jsonResponse({ ok: true });
              }
              return jsonResponse({ ok: true });
            }),
          );

          await mountScanner();
          await clickButton("More");
          await clickButton("Prepare offline");
          const oldId = await started.promise;

          let freshId = "";
          await runAsPeer(async () => {
            const peerSession = peerStore.createScannerSession();
            expect(await peerSession.initialize()).toBe(true);
            const guard = peerSession.writeGuard();
            await peerStore.clearOffline("actor-1", "EV1", undefined, guard);
            const rels = (await peerStore.readOfflineScope("actor-1", "EV1")).pendingReleases;
            srv.delete(oldId);
            await peerStore.acknowledgeRetiredDevices("actor-1", "EV1", rels, guard);
            freshId = await peerStore.reserveOfflineScope("actor-1", "EV1", guard);
            srv.add(freshId);
            await peerStore.saveSnapshot(
              makeSnapshot({ deviceId: freshId, revision: 2 }),
              guard,
              freshId,
            );
          });

          srv.add(oldId);
          if (failureKind === "html-502") {
            reply.resolve({
              ok: false,
              status: 502,
              redirected: false,
              headers: {
                get: (n: string) => (n.toLowerCase() === "content-type" ? "text/html" : null),
              },
              json: async () => {
                throw new SyntaxError("html");
              },
            });
          } else if (failureKind === "transport-drop") {
            reply.reject(new TypeError("network reset"));
          } else {
            reply.resolve({
              ok: true,
              status: 200,
              redirected: false,
              headers: {
                get: (n: string) =>
                  n.toLowerCase() === "content-type" ? "application/json" : null,
              },
              json: async () => {
                throw new SyntaxError("Unexpected end of JSON input");
              },
            });
          }
          await flushUi();

          expect(button("Start camera").disabled).toBe(false);
          expect(clears).toEqual([oldId]);
          expect([...srv]).toEqual([freshId]);
          expect(dbF.scopeRecord("actor-1", "EV1")?.activeDeviceId).toBe(freshId);
          expect(dbF.scopeRecord("actor-1", "EV1")?.pendingReleases).toEqual([]);

          await act(async () => root!.unmount());
          root = null;
        }

        // Subcase 3: Active-device 503 control (NO peer clear) must NOT retire active ID; retry reuses same UUID.
        const dbCtrl = createFakeIndexedDB({ legacyV1 });
        vi.stubGlobal("indexedDB", dbCtrl.indexedDB);
        vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
        vi.stubGlobal("BroadcastChannel", undefined);

        const ctrlPrepared: string[] = [];
        const ctrlClears: string[] = [];
        let failFirstPrepare = true;
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            const payload = init?.body
              ? (JSON.parse(init.body) as { action?: string; deviceId?: string })
              : {};
            if (payload.action === "prepare") {
              const dev = payload.deviceId ?? "";
              ctrlPrepared.push(dev);
              if (failFirstPrepare) {
                failFirstPrepare = false;
                return jsonResponse({ error: "Transient roster error" }, 503);
              }
              return jsonResponse(makeSnapshot({ deviceId: dev }));
            }
            if (payload.action === "clear-device") ctrlClears.push(payload.deviceId ?? "");
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner();
        await clickButton("More");
        await clickButton("Prepare offline");
        await flushUi();
        expect(ctrlPrepared).toHaveLength(1);
        expect(ctrlClears).toEqual([]);
        expect(dbCtrl.scopeRecord("actor-1", "EV1")?.activeDeviceId).toBe(ctrlPrepared[0]);
        expect(dbCtrl.scopeRecord("actor-1", "EV1")?.pendingReleases).toEqual([]);

        await clickButton("More");
        await clickButton("Prepare offline");
        await flushUi();
        expect(ctrlPrepared).toEqual([ctrlPrepared[0], ctrlPrepared[0]]);
        expect(ctrlClears).toEqual([]);
        expect(
          (dbCtrl.entry("snapshots", "actor-1:EV1") as OfflineSnapshot | undefined)?.deviceId,
        ).toBe(ctrlPrepared[0]);
      },
    );

    it.each(schemas)(
      "late 200/5xx after SPA unmount or sign-out pause compensates safely, committed sign-out blocks repopulation, 401/403 avoids network cleanup, and capacity cap reports accurately ($label)",
      async ({ legacyV1 }) => {
        // Subcase 1: Late 200 arriving after SPA unmount while session stays valid -> durably queues old ID
        // without touching fresh id2 or calling network from unmounted component; remount drains ONLY id1.
        const dbUnmount = createFakeIndexedDB({ legacyV1 });
        vi.stubGlobal("indexedDB", dbUnmount.indexedDB);
        vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
        vi.stubGlobal("BroadcastChannel", undefined);

        const srvUnmount = new Set<string>();
        const clearsUnmount: string[] = [];
        const prepStart1 = Promise.withResolvers<string>();
        const prepReply1 = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            const payload = init?.body
              ? (JSON.parse(init.body) as { action?: string; deviceId?: string })
              : {};
            if (payload.action === "prepare") {
              const dev = payload.deviceId ?? "";
              srvUnmount.add(dev);
              prepStart1.resolve(dev);
              return await prepReply1.promise;
            }
            if (payload.action === "clear-device") {
              const dev = payload.deviceId ?? "";
              clearsUnmount.push(dev);
              srvUnmount.delete(dev);
              return jsonResponse({ ok: true });
            }
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner();
        await clickButton("More");
        await clickButton("Prepare offline");
        const id1 = await prepStart1.promise;

        let id2 = "";
        let rel1!: PendingDeviceRelease;
        await runAsPeer(async () => {
          const peerSession = peerStore.createScannerSession();
          expect(await peerSession.initialize()).toBe(true);
          const guard = peerSession.writeGuard();
          await peerStore.clearOffline("actor-1", "EV1", undefined, guard);
          rel1 = (await peerStore.readOfflineScope("actor-1", "EV1")).pendingReleases[0]!;
          srvUnmount.delete(id1);
          await peerStore.acknowledgeRetiredDevices("actor-1", "EV1", [rel1], guard);
          id2 = await peerStore.reserveOfflineScope("actor-1", "EV1", guard);
          srvUnmount.add(id2);
          await peerStore.saveSnapshot(makeSnapshot({ deviceId: id2, revision: 2 }), guard, id2);
        });

        // Unmount scanner BEFORE late 200 arrives.
        await act(async () => root!.unmount());
        root = null;

        srvUnmount.add(id1);
        prepReply1.resolve(jsonResponse(makeSnapshot({ deviceId: id1, revision: 1 })));
        await flushUi();

        expect(clearsUnmount).toEqual([]);
        const recAfterUnmount = dbUnmount.scopeRecord("actor-1", "EV1");
        expect(recAfterUnmount?.activeDeviceId).toBe(id2);
        expect(
          (dbUnmount.entry("snapshots", "actor-1:EV1") as OfflineSnapshot | undefined)?.deviceId,
        ).toBe(id2);
        expect(recAfterUnmount?.pendingReleases).toHaveLength(1);
        expect(recAfterUnmount?.pendingReleases[0]!.deviceId).toBe(id1);
        expect(recAfterUnmount?.pendingReleases[0]!.releaseId).not.toBe(rel1.releaseId);

        // Remounting scanner automatically drains ONLY id1 on server and leaves fresh id2 intact.
        await mountScanner();
        expect(clearsUnmount).toEqual([id1]);
        expect([...srvUnmount]).toEqual([id2]);
        expect(dbUnmount.scopeRecord("actor-1", "EV1")?.activeDeviceId).toBe(id2);
        expect(dbUnmount.scopeRecord("actor-1", "EV1")?.pendingReleases).toEqual([]);

        await act(async () => root!.unmount());
        root = null;

        // Subcase 2: Late 200 during sign-out PAUSE (before cancel) queues retired old ID locally
        // with zero network during pause; cancelling sign-out + Sync now drains ONLY old ID.
        const dbPause = createFakeIndexedDB({ legacyV1 });
        vi.stubGlobal("indexedDB", dbPause.indexedDB);
        vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
        vi.stubGlobal("BroadcastChannel", undefined);

        const srvPause = new Set<string>();
        const clearsPause: string[] = [];
        const prepStart2 = Promise.withResolvers<string>();
        const prepReply2 = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            const payload = init?.body
              ? (JSON.parse(init.body) as { action?: string; deviceId?: string })
              : {};
            if (payload.action === "prepare") {
              const dev = payload.deviceId ?? "";
              srvPause.add(dev);
              prepStart2.resolve(dev);
              return await prepReply2.promise;
            }
            if (payload.action === "clear-device") {
              const dev = payload.deviceId ?? "";
              clearsPause.push(dev);
              srvPause.delete(dev);
              return jsonResponse({ ok: true });
            }
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner();
        await clickButton("More");
        await clickButton("Prepare offline");
        const pauseId1 = await prepStart2.promise;

        let pauseId2 = "";
        await runAsPeer(async () => {
          const peerSession = peerStore.createScannerSession();
          expect(await peerSession.initialize()).toBe(true);
          const guard = peerSession.writeGuard();
          await peerStore.clearOffline("actor-1", "EV1", undefined, guard);
          const rels = (await peerStore.readOfflineScope("actor-1", "EV1")).pendingReleases;
          srvPause.delete(pauseId1);
          await peerStore.acknowledgeRetiredDevices("actor-1", "EV1", rels, guard);
          pauseId2 = await peerStore.reserveOfflineScope("actor-1", "EV1", guard);
          srvPause.add(pauseId2);
          await peerStore.saveSnapshot(
            makeSnapshot({ deviceId: pauseId2, revision: 2 }),
            guard,
            pauseId2,
          );
        });

        await act(async () => {
          window.dispatchEvent(new Event("fte-attendance-signout-start"));
        });
        srvPause.add(pauseId1);
        prepReply2.resolve(jsonResponse(makeSnapshot({ deviceId: pauseId1, revision: 1 })));
        await flushUi();

        expect(clearsPause).toEqual([]);
        expect(dbPause.scopeRecord("actor-1", "EV1")?.activeDeviceId).toBe(pauseId2);
        expect(
          dbPause.scopeRecord("actor-1", "EV1")?.pendingReleases.map((r) => r.deviceId),
        ).toEqual([pauseId1]);

        await act(async () => {
          window.dispatchEvent(new Event("fte-attendance-signout-cancel"));
        });
        await flushUi();
        await clickButton("More");
        await clickButton("Sync now");
        await flushUi();
        expect(clearsPause).toEqual([pauseId1]);
        expect([...srvPause]).toEqual([pauseId2]);
        expect(dbPause.scopeRecord("actor-1", "EV1")?.pendingReleases).toEqual([]);

        await act(async () => root!.unmount());
        root = null;

        // Subcase 3: Committed sign-out barrier under quota localStorage before delayed 503 arrives
        // prevents any IDB repopulation and any clear-device network call from stale scanner.
        const dbSignOut = createFakeIndexedDB({ legacyV1 });
        vi.stubGlobal("indexedDB", dbSignOut.indexedDB);
        vi.stubGlobal("localStorage", createQuotaLocalStorage());
        vi.stubGlobal("BroadcastChannel", undefined);

        const prepStart3 = Promise.withResolvers<string>();
        const prepReply3 = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
        let postSignOutClears = 0;
        let signedOutCommitted = false;
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            const payload = init?.body
              ? (JSON.parse(init.body) as { action?: string; deviceId?: string })
              : {};
            if (payload.action === "prepare") {
              const dev = payload.deviceId ?? "";
              prepStart3.resolve(dev);
              return await prepReply3.promise;
            }
            if (payload.action === "clear-device" && signedOutCommitted) {
              postSignOutClears += 1;
            }
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner();
        await clickButton("More");
        await clickButton("Prepare offline");
        await prepStart3.promise;

        await runAsPeer(async () => {
          await expect(peerStore.signOutOffline()).resolves.toBeUndefined();
        });
        signedOutCommitted = true;
        const genAfterSignOut = dbSignOut.persistedGeneration();
        expect(genAfterSignOut).toEqual(expect.any(String));

        prepReply3.resolve(jsonResponse({ error: "Late 503 after signout" }, 503));
        await flushUi();

        expect(postSignOutClears).toBe(0);
        expect(dbSignOut.scopeRecord("actor-1", "EV1")).toBeUndefined();
        expect(dbSignOut.entry("snapshots", "actor-1:EV1")).toBeUndefined();
        expect(dbSignOut.persistedGeneration()).toBe(genAfterSignOut);
        expect(dbSignOut.counts()).toEqual(legacyV1 ? [0, 0, 1] : [0, 0, 0]);
        expect(container.querySelector('[role="status"]')?.textContent).toContain(
          "Scanner session ended or could not be verified.",
        );

        await act(async () => root!.unmount());
        root = null;

        // Subcase 4a: 403 on delayed prepare after peer clear+fresh id2 latches denial without
        // queuing a spurious release or sending any network clear-device.
        const db403 = createFakeIndexedDB({ legacyV1 });
        vi.stubGlobal("indexedDB", db403.indexedDB);
        vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
        vi.stubGlobal("BroadcastChannel", undefined);

        const prepStart4a = Promise.withResolvers<string>();
        const prepReply4a = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
        const clears4a: string[] = [];
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            const payload = init?.body
              ? (JSON.parse(init.body) as { action?: string; deviceId?: string })
              : {};
            if (payload.action === "prepare") {
              const dev = payload.deviceId ?? "";
              prepStart4a.resolve(dev);
              return await prepReply4a.promise;
            }
            if (payload.action === "clear-device") clears4a.push(payload.deviceId ?? "");
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner();
        await clickButton("More");
        await clickButton("Prepare offline");
        await prepStart4a.promise;

        let fresh4a = "";
        await runAsPeer(async () => {
          const peerSession = peerStore.createScannerSession();
          expect(await peerSession.initialize()).toBe(true);
          const guard = peerSession.writeGuard();
          await peerStore.clearOffline("actor-1", "EV1", undefined, guard);
          const rels = (await peerStore.readOfflineScope("actor-1", "EV1")).pendingReleases;
          await peerStore.acknowledgeRetiredDevices("actor-1", "EV1", rels, guard);
          fresh4a = await peerStore.reserveOfflineScope("actor-1", "EV1", guard);
          await peerStore.saveSnapshot(
            makeSnapshot({ deviceId: fresh4a, revision: 2 }),
            guard,
            fresh4a,
          );
        });

        prepReply4a.resolve(jsonResponse({ error: "Officer access revoked." }, 403));
        await flushUi();

        expect(clears4a).toEqual([]);
        expect(button("Start camera").disabled).toBe(true);
        expect(container.textContent).toContain("Officer access revoked.");
        expect(db403.scopeRecord("actor-1", "EV1")?.activeDeviceId).toBe(fresh4a);
        expect(db403.scopeRecord("actor-1", "EV1")?.pendingReleases).toEqual([]);

        await act(async () => root!.unmount());
        root = null;

        // Subcase 4b: Pre-existing denied access (from 403 counts poll) before delayed prepare 503
        // records retired old device locally in IDB with ZERO network clear-device under denied access.
        const dbDenied = createFakeIndexedDB({ legacyV1 });
        vi.stubGlobal("indexedDB", dbDenied.indexedDB);
        vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
        vi.stubGlobal("BroadcastChannel", undefined);

        const prepStart4b = Promise.withResolvers<string>();
        const prepReply4b = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
        const countsGate = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
        const clears4b: string[] = [];
        let countsCalls = 0;
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) {
              countsCalls += 1;
              return countsCalls === 1
                ? await countsGate.promise
                : jsonResponse({ counts: { "session-1": 0 } });
            }
            const payload = init?.body
              ? (JSON.parse(init.body) as { action?: string; deviceId?: string })
              : {};
            if (payload.action === "prepare") {
              const dev = payload.deviceId ?? "";
              prepStart4b.resolve(dev);
              return await prepReply4b.promise;
            }
            if (payload.action === "clear-device") clears4b.push(payload.deviceId ?? "");
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner();
        await clickButton("More");
        await clickButton("Prepare offline");
        const oldDeniedId = await prepStart4b.promise;

        let fresh4b = "";
        await runAsPeer(async () => {
          const peerSession = peerStore.createScannerSession();
          expect(await peerSession.initialize()).toBe(true);
          const guard = peerSession.writeGuard();
          await peerStore.clearOffline("actor-1", "EV1", undefined, guard);
          const rels = (await peerStore.readOfflineScope("actor-1", "EV1")).pendingReleases;
          await peerStore.acknowledgeRetiredDevices("actor-1", "EV1", rels, guard);
          fresh4b = await peerStore.reserveOfflineScope("actor-1", "EV1", guard);
          await peerStore.saveSnapshot(
            makeSnapshot({ deviceId: fresh4b, revision: 2 }),
            guard,
            fresh4b,
          );
        });

        // Counts poll latches 403 access denial BEFORE delayed prepare 503 returns.
        countsGate.resolve(jsonResponse({ error: "Officer access revoked." }, 403));
        await flushUi();
        expect(button("Start camera").disabled).toBe(true);

        prepReply4b.resolve(jsonResponse({ error: "Synthetic roster failure" }, 503));
        await flushUi();

        expect(clears4b).toEqual([]);
        expect(dbDenied.scopeRecord("actor-1", "EV1")?.activeDeviceId).toBe(fresh4b);
        expect(
          dbDenied.scopeRecord("actor-1", "EV1")?.pendingReleases.map((r) => r.deviceId),
        ).toEqual([oldDeniedId]);
        expect(container.textContent).toContain("Officer access revoked.");
        expect(container.innerHTML).not.toContain("Alice Synthetic");

        await act(async () => root!.unmount());
        root = null;

        // Subcase 5: Capacity boundary at 32 retired devices during delayed prepare 503 surfaces
        // queue-full notice accurately without evicting queued devices.
        const dbCap = createFakeIndexedDB({ legacyV1 });
        vi.stubGlobal("indexedDB", dbCap.indexedDB);
        vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
        vi.stubGlobal("BroadcastChannel", undefined);

        const prepStart5 = Promise.withResolvers<string>();
        const prepReply5 = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            const payload = init?.body
              ? (JSON.parse(init.body) as { action?: string; deviceId?: string })
              : {};
            if (payload.action === "prepare") {
              const dev = payload.deviceId ?? "";
              prepStart5.resolve(dev);
              return await prepReply5.promise;
            }
            if (payload.action === "clear-device") {
              return jsonResponse({ error: "Transient 503" }, 503);
            }
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner();
        await clickButton("More");
        await clickButton("Prepare offline");
        const capOldId = await prepStart5.promise;

        const full32: PendingDeviceRelease[] = Array.from(
          { length: maxCompensationDeviceReleases },
          (_, i) => ({ deviceId: `cap-other-${i + 1}`, releaseId: `cap-rel-${i + 1}` }),
        );
        dbCap.seedScope("actor-1", "EV1", {
          actor: "actor-1",
          code: "EV1",
          activeDeviceId: "cap-fresh-id",
          pendingReleases: full32,
        });

        prepReply5.resolve(jsonResponse({ error: "Synthetic roster failure" }, 503));
        await flushUntil(() =>
          (container.textContent ?? "").includes("Too many cleared offline sessions"),
        );
        await flushUi();

        expect(container.textContent).toContain("Too many cleared offline sessions");
        const capRec = dbCap.scopeRecord("actor-1", "EV1");
        expect(capRec?.activeDeviceId).toBe("cap-fresh-id");
        expect(capRec?.pendingReleases).toEqual(full32);
        expect(capRec?.pendingReleases.some((r) => r.deviceId === capOldId)).toBe(false);
      },
    );

    it("sends X-Admin-Admission on every scanner GET/POST and preserves queued attempts & pendingReleases on 403 auth denial", async () => {
      const admA = "a".repeat(64);
      const db = createFakeIndexedDB({ legacyV1: false });
      const { storage } = createMemoryLocalStorage();
      vi.stubGlobal("indexedDB", db.indexedDB);
      vi.stubGlobal("localStorage", storage);
      vi.stubGlobal("BroadcastChannel", undefined);

      const seen: { method: string; url: string; action?: string; header?: string }[] = [];
      let denyTarget: "none" | "sync" | "clear-device" | "prepare" | "scan" | "search" = "none";

      const readHeader = (init?: RequestInit): string | undefined => {
        const h = init?.headers as Record<string, string> | undefined;
        return h?.["X-Admin-Admission"] ?? h?.["x-admin-admission"];
      };

      const installFetch = () =>
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: RequestInit) => {
            const method = init?.method ?? "GET";
            const body = init?.body
              ? (JSON.parse(String(init.body)) as { action?: string; deviceId?: string })
              : undefined;
            seen.push({ method, url, action: body?.action, header: readHeader(init) });
            if (url.includes("counts=1")) {
              return jsonResponse({ counts: { "session-1": 0 } });
            }
            if (body?.action === "prepare") {
              if (denyTarget === "prepare") {
                return jsonResponse({ error: "Session revoked." }, 403);
              }
              const dev = body.deviceId ?? "dev-1";
              return jsonResponse(await makeSnapshot({ deviceId: dev }));
            }
            if (url.includes("&q=")) {
              if (denyTarget === "search") {
                return jsonResponse({ error: "Session revoked." }, 403);
              }
              return jsonResponse({ registrations: [], total: 0 });
            }
            if (body?.action === "sync" && denyTarget === "sync") {
              return jsonResponse({ error: "Session revoked." }, 403);
            }
            if (body?.action === "clear-device" && denyTarget === "clear-device") {
              return jsonResponse({ error: "Session revoked." }, 403);
            }
            if (body?.action === "scan" && denyTarget === "scan") {
              return jsonResponse({ error: "Session revoked." }, 403);
            }
            return jsonResponse({ acks: [], ok: true });
          }),
        );

      // 1. Seed queued attempt + pendingRelease, mount with admA, verify X-Admin-Admission sent and 403 on clear-device & sync keeps both durable.
      installFetch();
      const seededSnap = await makeSnapshot({ deviceId: "dev-active" });
      db.seed("snapshots", "actor-1:EV1", seededSnap);
      db.seedScope("actor-1", "EV1", {
        actor: "actor-1",
        code: "EV1",
        activeDeviceId: "dev-active",
        pendingReleases: [{ deviceId: "dev-retired", releaseId: "rel-1" }],
      });
      db.seed("attempts", "att-keep-403", {
        actor: "actor-1",
        code: "EV1",
        eventId: "event-1",
        attemptId: "att-keep-403",
        sessionId: "session-1",
        registrationId: "reg-a",
        passHash: seededSnap.registrations[0]!.passHash,
        capturedAt: new Date().toISOString(),
        preparedAt: seededSnap.preparedAt,
        source: "scan",
      });

      denyTarget = "clear-device";
      await mountScanner(1, admA);
      await flushUntil(() => (container.textContent ?? "").includes("Session revoked."));
      expect(seen.length).toBeGreaterThanOrEqual(2);
      expect(seen.every((c) => c.header === admA)).toBe(true);
      expect(seen.some((c) => c.url.includes("counts=1"))).toBe(true);
      expect(seen.some((c) => c.action === "clear-device")).toBe(true);
      expect(db.attempts().map((a) => a.attemptId)).toEqual(["att-keep-403"]);
      expect(db.scopeRecord("actor-1", "EV1")?.pendingReleases).toEqual([
        { deviceId: "dev-retired", releaseId: "rel-1" },
      ]);

      // 2. 403 on sync keeps queued attempt intact and surfaces auth denial notice.
      await act(async () => root!.unmount());
      root = null;
      db.seedScope("actor-1", "EV1", {
        actor: "actor-1",
        code: "EV1",
        activeDeviceId: "dev-active",
        pendingReleases: [],
      });
      seen.length = 0;
      denyTarget = "sync";
      await mountScanner(1, admA);
      await clickButton("More");
      await clickButton("Sync now");
      await flushUntil(() =>
        (container.textContent ?? "").includes("pending evidence is retained"),
      );
      expect(seen.some((c) => c.action === "sync" && c.header === admA)).toBe(true);
      expect(db.attempts().map((a) => a.attemptId)).toEqual(["att-keep-403"]);

      // 3. 403 on prepare, scan, and GET search each send X-Admin-Admission and latch auth denial.
      for (const target of ["prepare", "scan", "search"] as const) {
        await act(async () => root!.unmount());
        root = null;
        seen.length = 0;
        denyTarget = target;
        await mountScanner(1, admA);
        if (target === "prepare") {
          await clickButton("More");
          await clickButton("Prepare offline");
          await flushUntil(() => (container.textContent ?? "").includes("Session revoked."));
          expect(
            seen.some((c) => c.method === "POST" && c.action === "prepare" && c.header === admA),
          ).toBe(true);
        } else if (target === "scan") {
          await clickButton("Start camera");
          await flushUi();
          await act(async () => {
            cameraMock.decode?.({ data: TOKEN_A });
          });
          await flushUntil(() => (container.textContent ?? "").includes("Session revoked."));
          expect(seen.some((c) => c.action === "scan" && c.header === admA)).toBe(true);
        } else {
          const deskRadio = container.querySelector<HTMLInputElement>('input[value="desk"]')!;
          await act(async () => {
            deskRadio.click();
          });
          await flushUi();
          const input = container.querySelector<HTMLInputElement>("#ea-student-search")!;
          const setVal = Object.getOwnPropertyDescriptor(
            dom.window.HTMLInputElement.prototype,
            "value",
          )!.set!;
          await act(async () => {
            setVal.call(input, "Alice");
            input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
          });
          await clickButton("Search registrations");
          await flushUntil(() => (container.textContent ?? "").includes("Session revoked."));
          expect(seen.some((c) => c.url.includes("&q=Alice") && c.header === admA)).toBe(true);
        }
        expect(db.attempts().map((a) => a.attemptId)).toEqual(["att-keep-403"]);
      }
    });

    it("discards delayed offline search results after scopeEpoch/scopeAppliedSeq advance and leaves subsequent fresh search usable", async () => {
      let holdScopeReads = false;
      const heldReads: Array<() => void> = [];
      const baseDb = createFakeIndexedDB({ legacyV1: false });
      const gatingIndexedDB = {
        open(name: string) {
          const req = baseDb.indexedDB.open(name) as {
            result?: {
              transaction: (storeNames: string[] | string, mode?: IDBTransactionMode) => unknown;
            };
            onsuccess?: () => void;
          };
          return new Proxy(req, {
            set(target, prop, value) {
              if (prop === "onsuccess" && typeof value === "function") {
                (target as Record<string, unknown>)[prop] = function (this: unknown) {
                  const dbObj = target.result as {
                    transaction: (
                      storeNames: string[] | string,
                      mode?: IDBTransactionMode,
                    ) => { oncomplete?: () => void };
                  };
                  if (dbObj && typeof dbObj.transaction === "function") {
                    const origTx = dbObj.transaction.bind(dbObj);
                    dbObj.transaction = (storeNames, mode) => {
                      const tx = origTx(storeNames, mode);
                      const isScopeRead =
                        mode === "readonly" &&
                        Array.isArray(storeNames) &&
                        storeNames.includes("snapshots") &&
                        storeNames.includes("attempts");
                      if (holdScopeReads && isScopeRead) {
                        holdScopeReads = false;
                        return new Proxy(tx, {
                          set(tt, tp, tv) {
                            if (tp === "oncomplete" && typeof tv === "function") {
                              const origComplete = tv as () => void;
                              (tt as Record<string, unknown>)[tp] = () => {
                                heldReads.push(origComplete);
                              };
                              return true;
                            }
                            (tt as Record<string, unknown>)[tp as string] = tv;
                            return true;
                          },
                        });
                      }
                      return tx;
                    };
                  }
                  return (value as () => unknown).call(this);
                };
                return true;
              }
              (target as Record<string, unknown>)[prop as string] = value;
              return true;
            },
          });
        },
      };

      const { storage } = createMemoryLocalStorage();
      vi.stubGlobal("indexedDB", gatingIndexedDB);
      vi.stubGlobal("localStorage", storage);
      vi.stubGlobal("BroadcastChannel", undefined);
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({ counts: { "session-1": 0 }, ok: true })),
      );
      // Shared Web Locks allow concurrent shared readers so a delayed readOfflineScope genuinely races clearDevice / reconcileScope.
      Object.defineProperty(dom.window.navigator, "locks", {
        configurable: true,
        value: {
          request: async (
            _name: string,
            _opts: { mode?: "shared" | "exclusive" },
            cb: () => Promise<unknown>,
          ) => await cb(),
        },
      });

      const oldSnap = await makeSnapshot({ deviceId: "dev-old" });
      oldSnap.registrations[0]!.student.name = "Old Roster Student";
      baseDb.seed("snapshots", "actor-1:EV1", oldSnap);
      baseDb.seedScope("actor-1", "EV1", {
        actor: "actor-1",
        code: "EV1",
        activeDeviceId: "dev-old",
        pendingReleases: [],
      });

      Object.defineProperty(dom.window.navigator, "onLine", { configurable: true, value: false });
      await mountScanner(1, "a".repeat(64));

      const deskRadio = container.querySelector<HTMLInputElement>('input[value="desk"]')!;
      await act(async () => {
        deskRadio.click();
      });
      await flushUi();

      const setSearchValue = async (val: string) => {
        const input = container.querySelector<HTMLInputElement>("#ea-student-search")!;
        const setVal = Object.getOwnPropertyDescriptor(
          dom.window.HTMLInputElement.prototype,
          "value",
        )!.set!;
        await act(async () => {
          setVal.call(input, val);
          input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
        });
        await flushUi();
      };

      // Case A: delayed offline search invalidated by clearDevice (scopeEpoch bump).
      await setSearchValue("Old");
      holdScopeReads = true;
      await clickButton("Search registrations");
      await flushUntil(() => heldReads.length === 1);
      expect(container.textContent).toContain("Searching…");

      await clickButton("More");
      await clickButton("Clear offline data");
      await flushUntil(() => (container.textContent ?? "").includes("Offline data cleared"));

      // Release delayed pre-clear readOfflineScope -> must NOT render stale student or stay stuck searching.
      await act(async () => {
        heldReads.shift()?.();
      });
      await flushUi();
      expect(container.textContent).not.toContain("Old Roster Student");
      expect(container.textContent).not.toContain("Searching…");
      expect(button("Search registrations").disabled).toBe(false);

      // Case B: delayed offline search invalidated by newer reconcileScope (scopeAppliedSeq advance),
      // followed immediately by a fresh search returning the new snapshot cleanly.
      const freshSnap = await makeSnapshot({ deviceId: "dev-fresh" });
      freshSnap.registrations[0]!.student.name = "Fresh Roster Student";
      baseDb.seed("snapshots", "actor-1:EV1", oldSnap);
      baseDb.seedScope("actor-1", "EV1", {
        actor: "actor-1",
        code: "EV1",
        activeDeviceId: "dev-old",
        pendingReleases: [],
      });

      await setSearchValue("Old");
      holdScopeReads = true;
      await clickButton("Search registrations");
      await flushUntil(() => heldReads.length === 1);

      // Update IDB to freshSnap and trigger offline event -> newer reconcileScope advances scopeAppliedSeq.
      baseDb.seed("snapshots", "actor-1:EV1", freshSnap);
      baseDb.seedScope("actor-1", "EV1", {
        actor: "actor-1",
        code: "EV1",
        activeDeviceId: "dev-fresh",
        pendingReleases: [],
      });
      await setOnline(false);

      // Release delayed old search read -> discarded cleanly, status reset.
      await act(async () => {
        heldReads.shift()?.();
      });
      await flushUi();
      expect(container.textContent).not.toContain("Old Roster Student");
      expect(container.textContent).not.toContain("Searching…");
      expect(button("Search registrations").disabled).toBe(false);

      // Subsequent fresh search works immediately and displays Fresh Roster Student.
      await setSearchValue("Fresh");
      await clickButton("Search registrations");
      await flushUntil(() => (container.textContent ?? "").includes("Fresh Roster Student"));
      expect(container.textContent).toContain("Fresh Roster Student");
      expect(container.textContent).toContain("1 matching registration");
    });
  },
);
