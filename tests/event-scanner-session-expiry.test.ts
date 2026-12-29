import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicAttendanceEvent } from "@/domain/event-attendance";
import type { OfflineSnapshot, SyncAck } from "@/domain/event-pass";
import {
  signOutGenerationKey,
  signOutInvalidatedEvent,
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

type FakeDbOptions = {
  failWriteDb?: string;
  failSnapshotWrite?: () => boolean;
  failGenerationWrite?: () => boolean;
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
                      req.result = [...map.values()];
                      req.onsuccess?.();
                    });
                    return req;
                  },
                  put(v: unknown, k: string) {
                    schedule(() => {
                      if (
                        options.failWriteDb === name ||
                        (storeName === "snapshots" && options.failSnapshotWrite?.()) ||
                        ((storeName === "meta" || storeName === "markers") &&
                          k === signOutGenerationKey &&
                          options.failGenerationWrite?.())
                      ) {
                        tx.error = new DOMException("Storage quota exceeded", "QuotaExceededError");
                        aborted = true;
                        settled = true;
                        if (before) databases.set(name, before);
                        tx.onerror?.();
                        return;
                      }
                      map.set(k, v);
                    });
                  },
                  add(v: unknown, k: string) {
                    schedule(() => {
                      map.set(k, v);
                    });
                  },
                  delete(k: string) {
                    schedule(() => {
                      map.delete(k);
                    });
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

  return {
    indexedDB,
    seed(
      store: "snapshots" | "attempts" | "markers" | "meta",
      k: string,
      v: unknown,
      dbName = "fte-event-attendance-v1",
    ) {
      if (!databases.has(dbName)) {
        const stores = new Map<string, Map<string, unknown>>([
          ["snapshots", new Map()],
          ["attempts", new Map()],
          ["markers", new Map()],
          ...(options.legacyV1 ? [] : [["meta", new Map()] as const]),
        ]);
        databases.set(dbName, stores);
      }
      databases.get(dbName)!.get(store)!.set(k, v);
    },
    entry(
      store: "snapshots" | "attempts" | "markers" | "meta",
      k: string,
      dbName = "fte-event-attendance-v1",
    ) {
      return databases.get(dbName)?.get(store)?.get(k);
    },
    persistedGeneration(dbName = "fte-event-attendance-v1") {
      const stores = databases.get(dbName);
      return (stores?.get("meta")?.get(signOutGenerationKey) ??
        stores?.get("markers")?.get(signOutGenerationKey)) as string | undefined;
    },
    storeNames(dbName = "fte-event-attendance-v1") {
      return [...(databases.get(dbName)?.keys() ?? [])];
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

function makeSnapshot(expiresAtMs: number): OfflineSnapshot {
  return {
    actor: "actor-1",
    code: "EV1",
    eventId: "event-1",
    title: "Synthetic Event",
    revision: 1,
    deviceId: "device-1",
    preparedAt: new Date(expiresAtMs - 10_000).toISOString(),
    expiresAt: new Date(expiresAtMs).toISOString(),
    sessions: [
      {
        id: "session-1",
        title: "AM In",
        opensAt: new Date(expiresAtMs - 60_000).toISOString(),
        closesAt: new Date(expiresAtMs + 60_000).toISOString(),
      },
    ],
    registrations: [
      {
        id: "reg-1",
        eventId: "event-1",
        passHash: "hash-1",
        version: 1,
        createdAt: new Date(expiresAtMs - 10_000).toISOString(),
        student: { studentId: "2026-0001", name: "Alice Synthetic", program: "BSCS" },
      },
    ],
    recordedKeys: [],
  };
}

function makeAttempt(attemptId: string, ack?: SyncAck): QueuedAttempt {
  return {
    actor: "actor-1",
    code: "EV1",
    eventId: "event-1",
    attemptId,
    sessionId: "session-1",
    registrationId: "reg-1",
    passHash: "hash-1",
    capturedAt: new Date().toISOString(),
    preparedAt: new Date().toISOString(),
    source: "scan",
    ...(ack ? { ack } : {}),
  };
}

function makeEvent(snapshot: OfflineSnapshot): PublicAttendanceEvent & { revision: number } {
  return {
    id: snapshot.eventId,
    code: snapshot.code,
    title: snapshot.title,
    revision: snapshot.revision,
    fields: ["name"],
    sessions: snapshot.sessions,
  } as unknown as PublicAttendanceEvent & { revision: number };
}

function jsonResponse(
  body: unknown,
  status = 200,
  options?: { redirected?: boolean; contentType?: string },
) {
  const contentType = options?.contentType ?? "application/json";
  return {
    ok: status >= 200 && status < 300,
    status,
    redirected: options?.redirected ?? false,
    headers: {
      get: (name: string) => (name.toLowerCase() === "content-type" ? contentType : null),
    },
    json: async () => body,
  };
}

async function flushUi(rounds = 8) {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

describe.skipIf(!jsdomModule)(
  "mounted EventScanner session guard, recovery, and paused expiry",
  () => {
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
        "FormData",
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

      vi.resetModules();
      peerStore = await import("@/components/admin/event-attendance/offline-store");

      vi.resetModules();
      installDomGlobals();
      ({ createRoot } = await import("react-dom/client"));
      scannerStore = await import("@/components/admin/event-attendance/offline-store");
      ({ EventScanner } = await import("@/components/admin/event-attendance/event-scanner"));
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

    async function mountScanner(snapshot: OfflineSnapshot) {
      root = createRoot(container);
      await act(async () => {
        root!.render(createElement(EventScanner, { event: makeEvent(snapshot), actor: "actor-1" }));
      });
      await flushUi();
    }

    it("H2 mounted: blocks repeated ack name replay and online POST after peer sign-out under quota with missed notification", async () => {
      const tokenA = `FTE1:${"A".repeat(32)}`;
      const tokenB = `FTE1:${"B".repeat(32)}`;
      // Case 1: repeated token within 4s after peer sign-out under quota + no BroadcastChannel.
      vi.useFakeTimers();
      const db1 = createFakeIndexedDB();
      vi.stubGlobal("indexedDB", db1.indexedDB);
      vi.stubGlobal("localStorage", createQuotaLocalStorage());
      vi.stubGlobal("BroadcastChannel", undefined);

      let scanPosts1 = 0;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: { body?: string }) => {
          if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
          const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
          if (payload.action === "scan") {
            scanPosts1 += 1;
            return jsonResponse({
              duplicate: false,
              record: {
                id: "rec-1",
                sessionId: "session-1",
                checkedAt: new Date().toISOString(),
                student: { studentId: "2026-0001", name: "Alice Synthetic", program: "BSCS" },
              },
            });
          }
          return jsonResponse({ ok: true });
        }),
      );

      await mountScanner(makeSnapshot(Date.now() + 3600_000));
      await clickButton("Start camera");
      await flushUi();
      expect(cameraMock.decode).not.toBeNull();

      await act(async () => {
        cameraMock.decode!({ data: tokenA });
      });
      await flushUi();
      expect(scanPosts1).toBe(1);
      expect(container.textContent).toContain("Alice Synthetic");

      // Let the initial result card fade at 2.5s while remaining inside the 4s ack window (and before the 3s timer).
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2600);
      });
      await flushUi();
      expect(container.textContent).not.toContain("Alice Synthetic");

      // Peer tab signs out while localStorage hits quota and BroadcastChannel is absent.
      const scannerWindow = window;
      vi.stubGlobal("window", new dom.window.EventTarget());
      try {
        await expect(peerStore.signOutOffline()).resolves.toBeUndefined();
      } finally {
        vi.stubGlobal("window", scannerWindow);
      }

      // Re-present the same pass inside the 4s ack window before the 3s generation check timer fires.
      await act(async () => {
        cameraMock.decode?.({ data: tokenA });
      });
      await flushUi();
      expect(scanPosts1).toBe(1);
      expect(container.textContent).not.toContain("Alice Synthetic");
      expect(container.textContent).not.toContain("Already scanned just now");
      expect(container.textContent).not.toMatch(/\bSigned out\b/i);
      expect(container.querySelector('[role="status"]')?.textContent).toContain(
        "Scanner session ended or could not be verified.",
      );
      expect(button("Reload scanner").disabled).toBe(false);
      expect(db1.entry("meta", signOutGenerationKey)).toEqual(expect.any(String));
      expect(db1.entry("markers", signOutGenerationKey)).toBeUndefined();
      expect(db1.counts()).toEqual([0, 0, 0]);
      expect(db1.databaseNames()).toEqual(["fte-event-attendance-v1"]);

      await act(async () => root!.unmount());
      root = null;
      vi.useRealTimers();

      // Case 2: new token online after peer sign-out under quota must not dispatch POST.
      const db2 = createFakeIndexedDB();
      vi.stubGlobal("indexedDB", db2.indexedDB);
      vi.stubGlobal("localStorage", createQuotaLocalStorage());
      vi.stubGlobal("BroadcastChannel", undefined);

      let scanPosts2 = 0;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: { body?: string }) => {
          if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
          const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
          if (payload.action === "scan") {
            scanPosts2 += 1;
            return jsonResponse({
              duplicate: false,
              record: {
                id: "rec-2",
                sessionId: "session-1",
                checkedAt: new Date().toISOString(),
                student: { studentId: "2026-0002", name: "Bob Synthetic", program: "BSCS" },
              },
            });
          }
          return jsonResponse({ ok: true });
        }),
      );

      await mountScanner(makeSnapshot(Date.now() + 3600_000));
      await clickButton("Start camera");
      await flushUi();
      expect(cameraMock.decode).not.toBeNull();

      const scannerWindow2 = window;
      vi.stubGlobal("window", new dom.window.EventTarget());
      try {
        await expect(peerStore.signOutOffline()).resolves.toBeUndefined();
      } finally {
        vi.stubGlobal("window", scannerWindow2);
      }

      await act(async () => {
        cameraMock.decode?.({ data: tokenB });
      });
      await flushUi();
      expect(scanPosts2).toBe(0);
      expect(container.textContent).not.toContain("Bob Synthetic");
      expect(container.textContent).not.toMatch(/\bSigned out\b/i);
      expect(container.querySelector('[role="status"]')?.textContent).toContain(
        "Scanner session ended or could not be verified.",
      );
      expect(button("Reload scanner").disabled).toBe(false);
      expect(db2.entry("meta", signOutGenerationKey)).toEqual(expect.any(String));
      expect(db2.entry("markers", signOutGenerationKey)).toBeUndefined();
      expect(db2.counts()).toEqual([0, 0, 0]);
      expect(db2.databaseNames()).toEqual(["fte-event-attendance-v1"]);
    });

    it.each([
      { label: "standard v1 DB with meta store", legacyV1: false },
      { label: "legacy pre-existing v1 DB without meta store", legacyV1: true },
    ])(
      "H1 mounted: failed generation write aborts clearing with no invalidation and cancellation resumes valid session ($label)",
      async ({ legacyV1 }) => {
        let failGen = true;
        const db = createFakeIndexedDB({
          legacyV1,
          failGenerationWrite: () => failGen,
        });
        const { storage } = createMemoryLocalStorage();
        const snap = makeSnapshot(Date.now() + 3600_000);
        db.seed("snapshots", "actor-1:EV1", snap);
        db.seed("markers", "actor-1:EV1:session-1:reg-1", { state: "recorded" });
        vi.stubGlobal("indexedDB", db.indexedDB);
        vi.stubGlobal("localStorage", storage);
        vi.stubGlobal("BroadcastChannel", undefined);

        let scanPosts = 0;
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
            if (payload.action === "scan") {
              scanPosts += 1;
              return jsonResponse({
                duplicate: false,
                record: {
                  id: "rec-h1",
                  sessionId: "session-1",
                  checkedAt: new Date().toISOString(),
                  student: { studentId: "2026-0001", name: "Alice Synthetic", program: "BSCS" },
                },
              });
            }
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner(snap);
        expect(db.storeNames().includes("meta")).toBe(!legacyV1);
        expect(button("Start camera").disabled).toBe(false);

        const invalidatedEvents = vi.fn();
        window.addEventListener(signOutInvalidatedEvent, invalidatedEvents);
        try {
          await act(async () => {
            window.dispatchEvent(new Event("fte-attendance-signout-start"));
            await expect(scannerStore.signOutOffline()).rejects.toMatchObject({
              name: "QuotaExceededError",
            });
          });
          await flushUi();

          // Atomic H1 rollback: snapshot and markers stay intact, no generation persisted, no invalidation.
          expect(invalidatedEvents).not.toHaveBeenCalled();
          expect(db.counts()).toEqual([1, 0, 1]);
          expect(
            Object.keys((db.entry("snapshots", "actor-1:EV1") as Record<string, unknown>) ?? {}),
          ).toContain("registrations");
          expect(db.persistedGeneration()).toBeUndefined();
          expect(storage.getItem(signOutGenerationKey)).toBeNull();
          expect(db.databaseNames()).toEqual(["fte-event-attendance-v1"]);
          expect(container.textContent).not.toContain(
            "Scanner session ended or could not be verified.",
          );
          expect(container.textContent).not.toContain("Reload scanner");
          expect(container.textContent).not.toMatch(/\bSigned out\b/i);

          // Sign-out cancellation resumes the valid session cleanly.
          await act(async () => {
            window.dispatchEvent(new Event("fte-attendance-signout-cancel"));
          });
          await flushUi();

          expect(container.textContent).not.toContain(
            "Scanner session ended or could not be verified.",
          );
          expect(container.textContent).not.toContain("Reload scanner");
          expect(container.textContent).not.toMatch(/\bSigned out\b/i);
          expect(button("Start camera").disabled).toBe(false);

          await clickButton("Start camera");
          await flushUi();
          expect(cameraMock.decode).not.toBeNull();

          await act(async () => {
            cameraMock.decode!({ data: `FTE1:${"C".repeat(32)}` });
          });
          await flushUi();
          expect(scanPosts).toBe(1);
          expect(container.textContent).toContain("Alice Synthetic");

          // Once generation write succeeds, atomic commit clears offline data into the expected store.
          failGen = false;
          await act(async () => {
            window.dispatchEvent(new Event("fte-attendance-signout-start"));
            await expect(scannerStore.signOutOffline()).resolves.toBeUndefined();
          });
          await flushUi();

          expect(invalidatedEvents).toHaveBeenCalledOnce();
          const persisted = db.persistedGeneration();
          expect(persisted).toEqual(expect.any(String));
          if (legacyV1) {
            expect(db.entry("markers", signOutGenerationKey)).toBe(persisted);
            expect(db.counts()).toEqual([0, 0, 1]);
          } else {
            expect(db.entry("meta", signOutGenerationKey)).toBe(persisted);
            expect(db.entry("markers", signOutGenerationKey)).toBeUndefined();
            expect(db.counts()).toEqual([0, 0, 0]);
          }
          expect(container.querySelector('[role="status"]')?.textContent).toContain(
            "Scanner session ended or could not be verified.",
          );
          expect(container.textContent).not.toMatch(/\bSigned out\b/i);
          expect(container.textContent).not.toContain("Alice Synthetic");
          expect(button("Reload scanner").disabled).toBe(false);
        } finally {
          window.removeEventListener(signOutInvalidatedEvent, invalidatedEvents);
        }
      },
    );

    it("M1 mounted: separates committed sign-out and verification failure invalidation with truthful redaction, no false Signed out, and no revival", async () => {
      // Case 1: committed sign-out invalidation followed by sign-out cancel (e.g. post-clear logout submit failure).
      const db1 = createFakeIndexedDB();
      vi.stubGlobal("indexedDB", db1.indexedDB);
      vi.stubGlobal("localStorage", createQuotaLocalStorage());
      vi.stubGlobal("BroadcastChannel", undefined);
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
          return jsonResponse({ ok: true });
        }),
      );

      const snap = makeSnapshot(Date.now() + 3600_000);
      db1.seed("snapshots", "actor-1:EV1", snap);
      db1.seed("markers", "actor-1:EV1:session-1:reg-1", { state: "recorded" });
      await mountScanner(snap);

      // Surface offline roster PII before sign-out so redaction is directly verified.
      Object.defineProperty(dom.window.navigator, "onLine", { configurable: true, value: false });
      await act(async () => {
        window.dispatchEvent(new Event("offline"));
      });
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
      expect(container.textContent).toContain("2026-0001 · Alice Synthetic · BSCS");

      await act(async () => {
        window.dispatchEvent(new Event("fte-attendance-signout-start"));
        await expect(scannerStore.signOutOffline()).resolves.toBeUndefined();
        window.dispatchEvent(new Event("fte-attendance-signout-cancel"));
      });
      await flushUi();

      expect(db1.counts()).toEqual([0, 0, 0]);
      expect(db1.entry("meta", signOutGenerationKey)).toEqual(expect.any(String));
      expect(db1.entry("markers", signOutGenerationKey)).toBeUndefined();
      expect(db1.databaseNames()).toEqual(["fte-event-attendance-v1"]);
      expect(container.textContent).not.toMatch(/\bSigned out\b/i);
      expect(container.querySelector('[role="status"]')?.textContent).toContain(
        "Scanner session ended or could not be verified.",
      );
      expect(container.textContent).toContain("confirm sign-out from the account menu");
      expect(button("Reload scanner").disabled).toBe(false);
      expect(container.querySelector('a[href="/admin/event-attendance"]')?.textContent).toContain(
        "Back to event attendance",
      );
      expect(container.textContent).not.toContain("Start camera");
      expect(container.textContent).not.toContain("Alice Synthetic");

      // Subsequent cancel/online/visibility events must never auto-adopt or revive the closed scanner.
      Object.defineProperty(dom.window.navigator, "onLine", { configurable: true, value: true });
      await act(async () => {
        window.dispatchEvent(new Event("fte-attendance-signout-cancel"));
        window.dispatchEvent(new Event("online"));
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await flushUi();
      expect(container.querySelector('[role="status"]')?.textContent).toContain(
        "Scanner session ended or could not be verified.",
      );
      expect(container.textContent).not.toMatch(/\bSigned out\b/i);
      expect(button("Reload scanner").disabled).toBe(false);
      expect(container.textContent).not.toContain("Start camera");
      expect(container.textContent).not.toContain("Alice Synthetic");

      await act(async () => root!.unmount());
      root = null;

      // Case 2: verification failure (Web Locks rejection while IDB exists) with no sign-out started.
      const db2 = createFakeIndexedDB();
      const { storage } = createMemoryLocalStorage();
      const snap2 = makeSnapshot(Date.now() + 3600_000);
      db2.seed("snapshots", "actor-1:EV1", snap2);
      vi.stubGlobal("indexedDB", db2.indexedDB);
      vi.stubGlobal("localStorage", storage);
      Object.defineProperty(dom.window.navigator, "locks", {
        configurable: true,
        value: {
          request: vi.fn(async () => {
            throw new DOMException("Lock acquire aborted", "AbortError");
          }),
        },
      });

      await mountScanner(snap2);
      expect(container.textContent).not.toMatch(/\bSigned out\b/i);
      expect(container.querySelector('[role="status"]')?.textContent).toContain(
        "Scanner session ended or could not be verified.",
      );
      expect(container.textContent).toContain("confirm sign-out from the account menu");
      expect(button("Reload scanner").disabled).toBe(false);
      expect(container.querySelector('a[href="/admin/event-attendance"]')?.textContent).toContain(
        "Back to event attendance",
      );
      expect(container.textContent).not.toContain("Start camera");
      expect(container.textContent).not.toContain("Alice Synthetic");
      expect(db2.counts()).toEqual([1, 0, 0]);
      expect(db2.persistedGeneration()).toBeUndefined();

      // Even if lock availability returns and lifecycle events fire, verification failure never revives.
      Object.defineProperty(dom.window.navigator, "locks", {
        configurable: true,
        value: undefined,
      });
      await act(async () => {
        window.dispatchEvent(new Event("fte-attendance-signout-cancel"));
        window.dispatchEvent(new Event("online"));
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await flushUi();
      expect(container.querySelector('[role="status"]')?.textContent).toContain(
        "Scanner session ended or could not be verified.",
      );
      expect(container.textContent).not.toMatch(/\bSigned out\b/i);
      expect(button("Reload scanner").disabled).toBe(false);
      expect(container.textContent).not.toContain("Start camera");
      expect(container.textContent).not.toContain("Alice Synthetic");
    });

    it("M2 mounted: redacts names and readiness promptly while paused, strips persisted snapshot on recovery, and preserves queued evidence", async () => {
      vi.useFakeTimers();
      const baseNow = Date.now();
      const db = createFakeIndexedDB();
      const { storage } = createMemoryLocalStorage();
      const snap = makeSnapshot(baseNow + 2000);
      db.seed("snapshots", "actor-1:EV1", snap);
      db.seed("attempts", "pending-1", makeAttempt("pending-1"));
      db.seed(
        "attempts",
        "review-1",
        makeAttempt("review-1", {
          attemptId: "review-1",
          status: "needs review",
          message: "Outside session window",
        }),
      );
      db.seed("markers", "actor-1:EV1:session-1:reg-1", {
        state: "queued",
        attemptId: "pending-1",
      });
      vi.stubGlobal("indexedDB", db.indexedDB);
      vi.stubGlobal("localStorage", storage);
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: { body?: string }) => {
          if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
          const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
          if (payload.action === "sync") return jsonResponse({ acks: [] });
          return jsonResponse({ ok: true });
        }),
      );

      await mountScanner(snap);
      expect(container.textContent).toContain("Alice Synthetic");
      expect(container.textContent).toContain("Saved on this phone: 1 · Needs review: 1");
      // Positive discriminating control: active session renders review details before denial.
      expect(container.innerHTML).toContain("Scans to check");
      expect(container.innerHTML).toContain("Technical details");
      expect(container.innerHTML).toContain("review-1");
      expect(container.innerHTML).toContain("reg-1");
      expect(container.innerHTML).toContain("Outside session window");
      expect(container.textContent).toContain("scanned ");

      // Go offline and verify offline readiness + offline search match displays student name.
      Object.defineProperty(dom.window.navigator, "onLine", { configurable: true, value: false });
      await act(async () => {
        window.dispatchEvent(new Event("offline"));
      });
      expect(container.textContent).toContain("Scans save on this phone now");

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
      expect(container.textContent).toContain("2026-0001 · Alice Synthetic · BSCS");

      // Pause scanner for sign-out, then let the offline list expire while paused.
      await act(async () => {
        window.dispatchEvent(new Event("fte-attendance-signout-start"));
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2500);
      });
      await flushUi();

      // Prompt redaction of names + readiness while paused; no IDB write yet; queued evidence intact.
      expect(container.textContent).not.toContain("Alice Synthetic");
      expect(container.textContent).toContain("Student not in this phone's list");
      expect(container.textContent).not.toContain("Scans save on this phone now");
      expect(container.textContent).toContain("Note waiting students’ IDs on paper");
      expect(container.textContent).toContain("Saved on this phone: 1 · Needs review: 1");
      expect(container.textContent).toContain("Offline list expired.");
      expect(container.textContent).not.toContain("Offline list expired and removed.");
      expect(
        Object.keys((db.entry("snapshots", "actor-1:EV1") as Record<string, unknown>) ?? {}),
      ).toContain("registrations");
      expect(db.counts()).toEqual([1, 2, 1]);

      // Cancel sign-out (recovery): persisted expired snapshot is stripped to release tombstone.
      await act(async () => {
        window.dispatchEvent(new Event("fte-attendance-signout-cancel"));
      });
      await flushUi();

      expect(
        Object.keys((db.entry("snapshots", "actor-1:EV1") as Record<string, unknown>) ?? {}).sort(),
      ).toEqual(["actor", "code", "deviceId"]);
      expect(container.textContent).toContain(
        "Offline list expired and removed. Prepare again while online; pending evidence is retained.",
      );
      expect(container.textContent).not.toContain("Alice Synthetic");
      expect(container.textContent).toContain("Saved on this phone: 1 · Needs review: 1");
      expect(db.counts()).toEqual([1, 2, 1]);
    });

    it("M2 mounted: retries persisted expiry cleanup after transient storage error and handles expiry under 403 denial without clobbering notice", async () => {
      vi.useFakeTimers();
      const baseNow = Date.now();
      let failSnapshotWrite = true;
      const db = createFakeIndexedDB({ failSnapshotWrite: () => failSnapshotWrite });
      const { storage } = createMemoryLocalStorage();
      const snap = makeSnapshot(baseNow + 2000);
      db.seed("snapshots", "actor-1:EV1", snap);
      db.seed("attempts", "pending-1", makeAttempt("pending-1"));
      vi.stubGlobal("indexedDB", db.indexedDB);
      vi.stubGlobal("localStorage", storage);
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: { body?: string }) => {
          if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
          const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
          if (payload.action === "sync") return jsonResponse({ acks: [] });
          return jsonResponse({ ok: true });
        }),
      );

      await mountScanner(snap);
      Object.defineProperty(dom.window.navigator, "onLine", { configurable: true, value: false });
      await act(async () => {
        window.dispatchEvent(new Event("offline"));
      });
      await act(async () => {
        window.dispatchEvent(new Event("fte-attendance-signout-start"));
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2500);
      });
      await flushUi();

      // First cancel encounters a transient snapshot storage write failure: stays pending & truthful.
      await act(async () => {
        window.dispatchEvent(new Event("fte-attendance-signout-cancel"));
      });
      await flushUi();
      expect(container.textContent).not.toContain("Offline list expired and removed.");
      expect(
        Object.keys((db.entry("snapshots", "actor-1:EV1") as Record<string, unknown>) ?? {}),
      ).toContain("registrations");

      // Once storage recovers, the next scheduled check strips persisted snapshot to tombstone.
      failSnapshotWrite = false;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3100);
      });
      await flushUi();
      expect(
        Object.keys((db.entry("snapshots", "actor-1:EV1") as Record<string, unknown>) ?? {}).sort(),
      ).toEqual(["actor", "code", "deviceId"]);
      expect(container.textContent).toContain("Offline list expired and removed.");
      expect(db.counts()).toEqual([1, 1, 0]);

      await act(async () => root!.unmount());
      root = null;
      Object.defineProperty(dom.window.navigator, "onLine", { configurable: true, value: true });

      // Expiry while 403 revocation is latched strips PII + tombstone without overwriting 403 notice.
      const db2 = createFakeIndexedDB();
      const snap2 = makeSnapshot(Date.now() + 2000);
      db2.seed("snapshots", "actor-1:EV1", snap2);
      db2.seed(
        "attempts",
        "review-2",
        makeAttempt("review-2", {
          attemptId: "review-2",
          status: "needs review",
          message: "Outside session window",
        }),
      );
      vi.stubGlobal("indexedDB", db2.indexedDB);
      vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
      const pollReply = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          if (url.includes("counts=1")) return await pollReply.promise;
          return jsonResponse({ ok: true });
        }),
      );

      await mountScanner(snap2);
      expect(container.textContent).toContain("Alice Synthetic");

      pollReply.resolve(jsonResponse({ error: "Officer access revoked." }, 403));
      await flushUi();
      expect(button("Start camera").disabled).toBe(true);
      expect(container.textContent).toContain("Officer access revoked.");
      expect(container.textContent).toContain("Saved on this phone: 0 · Needs review: 1");
      expect(container.textContent).toContain("Ask the event lead to review flagged scans.");
      expect(container.innerHTML).not.toContain("Alice Synthetic");
      expect(container.innerHTML).not.toContain("Student not in this phone's list");
      expect(container.innerHTML).not.toContain("Scans to check");
      expect(container.innerHTML).not.toContain("Technical details");
      expect(container.innerHTML).not.toContain("review-2");
      expect(container.innerHTML).not.toContain("reg-1");
      expect(container.innerHTML).not.toContain("Outside session window");
      expect(
        Object.keys((db2.entry("snapshots", "actor-1:EV1") as Record<string, unknown>) ?? {}),
      ).toContain("registrations");

      await act(async () => {
        await vi.advanceTimersByTimeAsync(2500);
      });
      await flushUi();

      expect(container.innerHTML).not.toContain("Alice Synthetic");
      expect(container.innerHTML).not.toContain("Technical details");
      expect(container.innerHTML).not.toContain("review-2");
      expect(container.innerHTML).not.toContain("reg-1");
      expect(container.textContent).toContain("Officer access revoked.");
      expect(container.textContent).toContain("Saved on this phone: 0 · Needs review: 1");
      expect(button("Start camera").disabled).toBe(true);
      expect(
        Object.keys(
          (db2.entry("snapshots", "actor-1:EV1") as Record<string, unknown>) ?? {},
        ).sort(),
      ).toEqual(["actor", "code", "deviceId"]);
      expect(db2.counts()).toEqual([1, 1, 0]);
    });

    it("denial redaction: redacts identities, query, matches, result, undo, dialogs, and ack on 403, blocks peer/lifecycle republishing, preserves durable evidence/signout, and supports clean recovery", async () => {
      vi.useFakeTimers();
      const baseNow = Date.now();
      const db = createFakeIndexedDB();
      const { storage } = createMemoryLocalStorage();
      const snap = makeSnapshot(baseNow + 3600_000);
      db.seed("snapshots", "actor-1:EV1", snap);
      db.seed("attempts", "pending-1", makeAttempt("pending-1"));
      db.seed(
        "attempts",
        "review-1",
        makeAttempt("review-1", {
          attemptId: "review-1",
          status: "needs review",
          message: "Outside session window",
        }),
      );
      db.seed("markers", "actor-1:EV1:session-1:reg-1", {
        state: "queued",
        attemptId: "pending-1",
      });
      vi.stubGlobal("indexedDB", db.indexedDB);
      vi.stubGlobal("localStorage", storage);
      vi.stubGlobal("BroadcastChannel", undefined);

      let pollCount = 0;
      const secondPollReply = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
      let scanPosts = 0;
      let healthyAfterRemount = false;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: { body?: string }) => {
          if (url.includes("counts=1")) {
            if (healthyAfterRemount) return jsonResponse({ counts: { "session-1": 1 } });
            pollCount += 1;
            if (pollCount === 1) return jsonResponse({ counts: { "session-1": 0 } });
            return await secondPollReply.promise;
          }
          if (url.includes("&q=")) {
            return jsonResponse({ registrations: snap.registrations });
          }
          const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
          if (payload.action === "scan") {
            scanPosts += 1;
            return jsonResponse({
              duplicate: false,
              record: {
                id: `rec-${scanPosts}`,
                sessionId: "session-1",
                checkedAt: new Date().toISOString(),
                student: { studentId: "2026-0001", name: "Alice Synthetic", program: "BSCS" },
              },
            });
          }
          if (payload.action === "sync") return jsonResponse({ acks: [] });
          return jsonResponse({ ok: true });
        }),
      );

      const setInputValue = Object.getOwnPropertyDescriptor(
        dom.window.HTMLInputElement.prototype,
        "value",
      )!.set!;
      const setTextareaValue = Object.getOwnPropertyDescriptor(
        dom.window.HTMLTextAreaElement.prototype,
        "value",
      )!.set!;

      await mountScanner(snap);
      expect(container.textContent).toContain("Alice Synthetic");
      expect(container.textContent).toContain("Saved on this phone: 1 · Needs review: 1");
      // Positive discriminating control: active session renders review details before denial.
      expect(container.innerHTML).toContain("Scans to check");
      expect(container.innerHTML).toContain("Technical details");
      expect(container.innerHTML).toContain("review-1");
      expect(container.innerHTML).toContain("reg-1");
      expect(container.innerHTML).toContain("Outside session window");
      expect(container.textContent).toContain("scanned ");

      // Populate result card, Undo last scan button, and cached scanAck via online scan.
      await clickButton("Start camera");
      await flushUi();
      const tokenA = `FTE1:${"A".repeat(32)}`;
      await act(async () => {
        cameraMock.decode!({ data: tokenA });
      });
      await flushUi();
      expect(scanPosts).toBe(1);
      expect(container.querySelector(".ea-scanner-identity")?.textContent).toContain(
        "Alice Synthetic",
      );
      expect(button("Undo last scan")).toBeDefined();

      // Populate ReasonDialog draft with student identity, then close before opening Find student.
      await clickButton("Resolve…");
      const reasonBox = container.querySelector("textarea")!;
      await act(async () => {
        setTextareaValue.call(reasonBox, "Manual check for Alice Synthetic 2026-0001");
        reasonBox.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      });
      await clickButton("Cancel");
      await flushUi();

      // Open Find student dialog, type query and surface online search matches.
      await clickButton("Find student");
      const searchInput = container.querySelector<HTMLInputElement>("#ea-student-search")!;
      await act(async () => {
        setInputValue.call(searchInput, "Alice");
        searchInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      });
      await clickButton("Search registrations");
      await flushUi();
      expect(container.textContent).toContain("2026-0001 · Alice Synthetic · BSCS");
      expect(container.querySelector("dialog[open]")).not.toBeNull();

      // Advance into the second counts poll and reject with 403 revocation.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(7500);
      });
      await flushUi();
      secondPollReply.resolve(jsonResponse({ error: "Officer access revoked." }, 403));
      await flushUi();

      // Immediate redaction of all displayed and hidden-DOM identities, query, matches, result, undo,
      // dialogs, ReasonDialog draft, and review technical details; aggregate counts remain truthful.
      expect(container.textContent).toContain("Officer access revoked.");
      expect(container.textContent).toContain("Saved on this phone: 1 · Needs review: 1");
      expect(container.textContent).toContain("Ask the event lead to review flagged scans.");
      expect(container.innerHTML).not.toContain("Alice Synthetic");
      expect(container.innerHTML).not.toContain("2026-0001");
      expect(container.innerHTML).not.toContain("Student not in this phone's list");
      expect(container.innerHTML).not.toContain("Scans to check");
      expect(container.innerHTML).not.toContain("Technical details");
      expect(container.innerHTML).not.toContain("review-1");
      expect(container.innerHTML).not.toContain("pending-1");
      expect(container.innerHTML).not.toContain("reg-1");
      expect(container.innerHTML).not.toContain("Outside session window");
      expect(container.innerHTML).not.toContain("scanned ");
      expect(container.innerHTML).not.toContain("Resolve…");
      expect(container.querySelector(".ea-scanner-identity")).toBeNull();
      expect(container.querySelector(".ea-scanner-undo")).toBeNull();
      expect(container.querySelector("dialog[open]")).toBeNull();
      expect(container.querySelector<HTMLInputElement>("#ea-student-search")?.value ?? "").toBe("");
      expect(container.querySelector("textarea")).toBeNull();
      expect(button("Start camera").disabled).toBe(true);
      expect(button("Find student").disabled).toBe(true);
      expect(cameraMock.decode).toBeNull();

      // Peer tab refreshes IDB snapshot with a newer revision and additional student identity.
      const peerSnap: OfflineSnapshot = {
        ...makeSnapshot(Date.now() + 7200_000),
        revision: 2,
        deviceId: "device-peer-2",
        preparedAt: new Date(Date.now() + 1000).toISOString(),
        registrations: [
          ...snap.registrations,
          {
            id: "reg-2",
            eventId: "event-1",
            passHash: "hash-2",
            version: 1,
            createdAt: new Date().toISOString(),
            student: { studentId: "2026-0002", name: "Bob Synthetic", program: "BSIT" },
          },
        ],
      };
      const scannerWindow = window;
      vi.stubGlobal("window", new dom.window.EventTarget());
      try {
        const peerSession = peerStore.createScannerSession();
        expect(await peerSession.initialize()).toBe(true);
        await peerStore.saveSnapshot(peerSnap, peerSession.writeGuard());
      } finally {
        vi.stubGlobal("window", scannerWindow);
      }

      // Lifecycle callbacks (visibility, offline, online, signout cancel, and 3s interval) must never republish PII.
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
        Object.defineProperty(dom.window.navigator, "onLine", { configurable: true, value: false });
        window.dispatchEvent(new Event("offline"));
      });
      await flushUi();
      await act(async () => {
        Object.defineProperty(dom.window.navigator, "onLine", { configurable: true, value: true });
        window.dispatchEvent(new Event("online"));
        window.dispatchEvent(new Event("fte-attendance-signout-start"));
        window.dispatchEvent(new Event("fte-attendance-signout-cancel"));
        await vi.advanceTimersByTimeAsync(3100);
      });
      await flushUi();

      expect(container.innerHTML).not.toContain("Alice Synthetic");
      expect(container.innerHTML).not.toContain("Bob Synthetic");
      expect(container.innerHTML).not.toContain("2026-0001");
      expect(container.innerHTML).not.toContain("2026-0002");
      expect(container.innerHTML).not.toContain("reg-1");
      expect(container.innerHTML).not.toContain("reg-2");
      expect(container.innerHTML).not.toContain("review-1");
      expect(container.innerHTML).not.toContain("Technical details");
      expect(container.innerHTML).not.toContain("Outside session window");
      expect(container.innerHTML).not.toContain("Scans to check");
      expect(container.textContent).toContain("Officer access revoked.");
      expect(container.textContent).toContain("Saved on this phone: 1 · Needs review: 1");

      // Durable unresolved evidence remains protected on sign-out without confirmed discard.
      await expect(scannerStore.signOutOffline()).rejects.toThrow(/Pending or review evidence/);
      expect(db.counts()).toEqual([1, 2, 1]);

      // Recovery: reopening a fresh scanner mount after re-auth restores durable evidence and healthy scanning.
      await act(async () => root!.unmount());
      root = null;
      healthyAfterRemount = true;
      await mountScanner(peerSnap);
      expect(container.textContent).toContain("Alice Synthetic");
      expect(container.innerHTML).toContain("Scans to check");
      expect(container.innerHTML).toContain("Technical details");
      expect(container.innerHTML).toContain("review-1");
      expect(container.innerHTML).toContain("reg-1");
      expect(container.innerHTML).toContain("Outside session window");
      expect(container.textContent).toContain("Saved on this phone: 1 · Needs review: 1");
      expect(button("Start camera").disabled).toBe(false);
      await clickButton("Start camera");
      await flushUi();
      await act(async () => {
        cameraMock.decode!({ data: tokenA });
      });
      await flushUi();
      expect(scanPosts).toBe(2);
      expect(container.querySelector(".ea-scanner-identity")?.textContent).toContain(
        "Alice Synthetic",
      );
    });

    it("denial paths & late results: audits online lookup, scan, sync redirect, undo, walkin, reconcile, and preserves safe settlement", async () => {
      const setInputValue = Object.getOwnPropertyDescriptor(
        dom.window.HTMLInputElement.prototype,
        "value",
      )!.set!;
      const setTextareaValue = Object.getOwnPropertyDescriptor(
        dom.window.HTMLTextAreaElement.prototype,
        "value",
      )!.set!;

      // Case 1: Online lookup 403 in desk mode redacts query, matches, snapshot, undo, result, and latches denial.
      {
        const db = createFakeIndexedDB();
        const snap = makeSnapshot(Date.now() + 3600_000);
        db.seed("snapshots", "actor-1:EV1", snap);
        db.seed(
          "attempts",
          "rev-lookup",
          makeAttempt("rev-lookup", {
            attemptId: "rev-lookup",
            status: "needs review",
            message: "Outside session window",
          }),
        );
        vi.stubGlobal("indexedDB", db.indexedDB);
        vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
        vi.stubGlobal("BroadcastChannel", undefined);

        let qCalls = 0;
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            if (url.includes("&q=")) {
              qCalls += 1;
              if (qCalls === 1) return jsonResponse({ registrations: snap.registrations });
              return jsonResponse(
                {
                  error: "Lookup denied for admin@vsu.edu.ph token=sec-lookup-1",
                  detail: "reg-1-secret",
                },
                403,
              );
            }
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner(snap);
        const deskRadio = container.querySelector<HTMLInputElement>(
          'input[name="scanner-mode"][value="desk"]',
        )!;
        await act(async () => {
          deskRadio.click();
        });
        await flushUi();
        const searchInput = container.querySelector<HTMLInputElement>("#ea-student-search")!;
        await act(async () => {
          setInputValue.call(searchInput, "Alice");
          searchInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
        });
        await clickButton("Search registrations");
        await flushUi();
        expect(container.textContent).toContain("2026-0001 · Alice Synthetic · BSCS");

        // Second lookup gets 403 with unknown sensitive payload -> immediate redaction + generic status.
        await clickButton("Search registrations");
        await flushUi();
        expect(container.textContent).not.toContain("Start camera");
        expect(container.querySelector<HTMLInputElement>("#ea-student-search")?.disabled).toBe(
          true,
        );
        expect(container.querySelector<HTMLInputElement>("#ea-student-search")?.value).toBe("");
        expect(container.textContent).toContain("Scanner access was denied.");
        expect(container.textContent).toContain("Saved on this phone: 0 · Needs review: 1");
        expect(container.innerHTML).not.toContain("admin@vsu.edu.ph");
        expect(container.innerHTML).not.toContain("sec-lookup-1");
        expect(container.innerHTML).not.toContain("Alice Synthetic");
        expect(container.innerHTML).not.toContain("2026-0001");
        expect(container.innerHTML).not.toContain("Student not in this phone's list");
        expect(container.innerHTML).not.toContain("Scans to check");
        expect(container.innerHTML).not.toContain("Technical details");
        expect(container.innerHTML).not.toContain("rev-lookup");
        expect(container.innerHTML).not.toContain("reg-1");
        expect(container.innerHTML).not.toContain("Outside session window");
        await act(async () => {
          container
            .querySelector<HTMLInputElement>('input[name="scanner-mode"][value="door"]')!
            .click();
        });
        await flushUi();
        expect(button("Start camera").disabled).toBe(true);
        expect(db.counts()).toEqual([1, 1, 0]);

        await act(async () => root!.unmount());
        root = null;
      }

      // Case 2: Redirected auth response on sync redacts previously displayed identity, undo, and dialogs while preserving pending evidence.
      {
        const db = createFakeIndexedDB();
        const snap = makeSnapshot(Date.now() + 3600_000);
        db.seed("snapshots", "actor-1:EV1", snap);
        db.seed("attempts", "pend-redirect", makeAttempt("pend-redirect"));
        db.seed(
          "attempts",
          "rev-redirect",
          makeAttempt("rev-redirect", {
            attemptId: "rev-redirect",
            status: "needs review",
            message: "Pass revoked",
          }),
        );
        vi.stubGlobal("indexedDB", db.indexedDB);
        vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
        vi.stubGlobal("BroadcastChannel", undefined);

        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
            if (payload.action === "scan") {
              return jsonResponse({
                duplicate: false,
                record: {
                  id: "rec-redir",
                  sessionId: "session-1",
                  checkedAt: new Date().toISOString(),
                  student: { studentId: "2026-0001", name: "Alice Synthetic", program: "BSCS" },
                },
              });
            }
            if (payload.action === "sync") {
              return jsonResponse({ login: true }, 200, {
                redirected: true,
                contentType: "text/html",
              });
            }
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner(snap);
        await clickButton("Start camera");
        await flushUi();
        await act(async () => {
          cameraMock.decode!({ data: `FTE1:${"D".repeat(32)}` });
        });
        await flushUi();
        expect(container.textContent).toContain("Alice Synthetic");
        expect(container.querySelector(".ea-scanner-undo")).not.toBeNull();

        await clickButton("More");
        await clickButton("Sync now");
        await flushUi();

        expect(button("Start camera").disabled).toBe(true);
        expect(container.textContent).toContain("Sign in again before syncing.");
        expect(container.innerHTML).not.toContain("Alice Synthetic");
        expect(container.innerHTML).not.toContain("2026-0001");
        expect(container.innerHTML).not.toContain("Scans to check");
        expect(container.innerHTML).not.toContain("Technical details");
        expect(container.innerHTML).not.toContain("rev-redirect");
        expect(container.innerHTML).not.toContain("pend-redirect");
        expect(container.innerHTML).not.toContain("reg-1");
        expect(container.innerHTML).not.toContain("Pass revoked");
        expect(container.querySelector(".ea-scanner-undo")).toBeNull();
        expect(container.querySelector(".ea-scanner-identity")).toBeNull();
        expect(container.querySelector("dialog[open]")).toBeNull();
        expect(container.textContent).toContain("Saved on this phone: 1 · Needs review: 1");
        expect(db.counts()).toEqual([1, 2, 0]);

        await act(async () => root!.unmount());
        root = null;
      }

      // Case 3: Scan 403, Undo 403, and Walk-in 403 each redact immediately without exposing identity.
      {
        const db = createFakeIndexedDB();
        const snap = makeSnapshot(Date.now() + 3600_000);
        db.seed("snapshots", "actor-1:EV1", snap);
        db.seed(
          "attempts",
          "rev-scan",
          makeAttempt("rev-scan", {
            attemptId: "rev-scan",
            status: "needs review",
            message: "Pass revoked",
          }),
        );
        vi.stubGlobal("indexedDB", db.indexedDB);
        vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
        vi.stubGlobal("BroadcastChannel", undefined);

        let scanCount = 0;
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
            if (payload.action === "scan") {
              scanCount += 1;
              if (scanCount === 1) {
                return jsonResponse({
                  duplicate: false,
                  record: {
                    id: "rec-s1",
                    sessionId: "session-1",
                    checkedAt: new Date().toISOString(),
                    student: { studentId: "2026-0001", name: "Alice Synthetic", program: "BSCS" },
                  },
                });
              }
              return jsonResponse(
                { error: "Scan denied for Bearer sec-scan-99 officer@vsu.edu.ph" },
                403,
              );
            }
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner(snap);
        await clickButton("Start camera");
        await flushUi();
        await act(async () => {
          cameraMock.decode!({ data: `FTE1:${"E".repeat(32)}` });
        });
        await flushUi();
        expect(container.textContent).toContain("Alice Synthetic");

        await act(async () => {
          cameraMock.decode!({ data: `FTE1:${"F".repeat(32)}` });
        });
        await flushUi();
        expect(button("Start camera").disabled).toBe(true);
        expect(container.textContent).toContain("Scanner access was denied.");
        expect(container.innerHTML).not.toContain("sec-scan-99");
        expect(container.innerHTML).not.toContain("officer@vsu.edu.ph");
        expect(container.innerHTML).not.toContain("Alice Synthetic");
        expect(container.innerHTML).not.toContain("2026-0001");
        expect(container.innerHTML).not.toContain("Scans to check");
        expect(container.innerHTML).not.toContain("Technical details");
        expect(container.innerHTML).not.toContain("rev-scan");
        expect(container.innerHTML).not.toContain("reg-1");
        expect(container.innerHTML).not.toContain("Pass revoked");
        expect(container.querySelector(".ea-scanner-undo")).toBeNull();
        expect(container.querySelector(".ea-scanner-identity")).toBeNull();

        await act(async () => root!.unmount());
        root = null;
      }

      // Case 4: Undo 403, Walk-in 403, and Reconcile 403 each trigger full denial redaction.
      for (const actionKind of ["undo", "walkin", "reconcile"] as const) {
        const db = createFakeIndexedDB();
        const snap = makeSnapshot(Date.now() + 3600_000);
        db.seed("snapshots", "actor-1:EV1", snap);
        db.seed(
          "attempts",
          `rev-${actionKind}`,
          makeAttempt(`rev-${actionKind}`, {
            attemptId: `rev-${actionKind}`,
            status: "needs review",
            message: "Pass revoked",
          }),
        );
        vi.stubGlobal("indexedDB", db.indexedDB);
        vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
        vi.stubGlobal("BroadcastChannel", undefined);

        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
            if (url.includes("&q=")) return jsonResponse({ registrations: [] });
            const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
            if (payload.action === "scan") {
              return jsonResponse({
                duplicate: false,
                record: {
                  id: "rec-u1",
                  sessionId: "session-1",
                  checkedAt: new Date().toISOString(),
                  student: { studentId: "2026-0001", name: "Alice Synthetic", program: "BSCS" },
                },
              });
            }
            if (payload.action === actionKind) {
              return jsonResponse(
                { error: `${actionKind} denied for secret-tok-${actionKind} officer@vsu.edu.ph` },
                403,
              );
            }
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner(snap);
        if (actionKind === "undo") {
          await clickButton("Start camera");
          await flushUi();
          await act(async () => {
            cameraMock.decode!({ data: `FTE1:${"G".repeat(32)}` });
          });
          await flushUi();
          await clickButton("Undo last scan");
          await flushUi();
        } else if (actionKind === "walkin") {
          await clickButton("Find student");
          const input = container.querySelector<HTMLInputElement>("#ea-student-search")!;
          await act(async () => {
            setInputValue.call(input, "2026-9999");
            input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
          });
          await clickButton("Search registrations");
          await flushUi();
          await clickButton("Record walk-in");
          await flushUi();
          const nameInput = container.querySelector<HTMLInputElement>('input[name="walkin-name"]')!;
          const idCheck = container.querySelector<HTMLInputElement>('input[name="idChecked"]')!;
          await act(async () => {
            setInputValue.call(nameInput, "Charlie Walkin");
            nameInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
            idCheck.click();
          });
          await clickButton("Record walk-in for AM In");
          await flushUi();
        } else {
          await clickButton("Resolve…");
          const reasonBox = container.querySelector("textarea")!;
          await act(async () => {
            setTextareaValue.call(reasonBox, "Manual check for Alice Synthetic");
            reasonBox.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
          });
          await clickButton("Resolve");
          await flushUi();
        }

        expect(button("Start camera").disabled).toBe(true);
        expect(container.textContent).toContain("Scanner access was denied.");
        expect(container.textContent).toContain("Saved on this phone: 0 · Needs review: 1");
        expect(container.innerHTML).not.toContain(`secret-tok-${actionKind}`);
        expect(container.innerHTML).not.toContain("officer@vsu.edu.ph");
        expect(container.innerHTML).not.toContain("Alice Synthetic");
        expect(container.innerHTML).not.toContain("Charlie Walkin");
        expect(container.innerHTML).not.toContain("2026-0001");
        expect(container.innerHTML).not.toContain("Scans to check");
        expect(container.innerHTML).not.toContain("Technical details");
        expect(container.innerHTML).not.toContain(`rev-${actionKind}`);
        expect(container.innerHTML).not.toContain("reg-1");
        expect(container.innerHTML).not.toContain("Pass revoked");
        expect(container.querySelector("dialog[open]")).toBeNull();
        expect(container.querySelector(".ea-scanner-undo")).toBeNull();
        expect(container.querySelector("textarea")).toBeNull();
        expect(db.counts()).toEqual([1, 1, 0]);

        await act(async () => root!.unmount());
        root = null;
      }

      // Case 5: Late scan, search, undo, walk-in results after counts 403 never republish identity,
      // while in-flight sync and reconcile settle safely in IDB without republishing snapshot PII.
      {
        const db = createFakeIndexedDB();
        const snap = makeSnapshot(Date.now() + 3600_000);
        db.seed("snapshots", "actor-1:EV1", snap);
        db.seed("attempts", "pend-settle", makeAttempt("pend-settle"));
        db.seed("attempts", "pend-late-review", {
          ...makeAttempt("pend-late-review"),
          registrationId: "reg-late-rev",
        });
        db.seed(
          "attempts",
          "rev-settle",
          makeAttempt("rev-settle", {
            attemptId: "rev-settle",
            status: "needs review",
            message: "Outside session window",
          }),
        );
        db.seed("markers", "actor-1:EV1:session-1:reg-1", {
          state: "queued",
          attemptId: "pend-settle",
        });
        vi.stubGlobal("indexedDB", db.indexedDB);
        vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
        vi.stubGlobal("BroadcastChannel", undefined);

        const pollReply = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
        const scanReply = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
        const searchReply = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
        const undoReply = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
        const syncReply = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
        const reconcileReply = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
        let scanCalls = 0;

        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return await pollReply.promise;
            if (url.includes("&q=")) return await searchReply.promise;
            const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
            if (payload.action === "scan") {
              scanCalls += 1;
              if (scanCalls === 1) {
                return jsonResponse({
                  duplicate: false,
                  record: {
                    id: "rec-initial",
                    sessionId: "session-1",
                    checkedAt: new Date().toISOString(),
                    student: { studentId: "2026-0001", name: "Alice Synthetic", program: "BSCS" },
                  },
                });
              }
              return await scanReply.promise;
            }
            if (payload.action === "undo") return await undoReply.promise;
            if (payload.action === "sync") return await syncReply.promise;
            if (payload.action === "reconcile") return await reconcileReply.promise;
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner(snap);
        await clickButton("Start camera");
        await flushUi();
        await act(async () => {
          cameraMock.decode!({ data: `FTE1:${"H".repeat(32)}` });
        });
        await flushUi();

        // Queue in-flight undo, second scan, online search (desk mode), sync, and reconcile.
        await clickButton("Undo last scan");
        await act(async () => {
          cameraMock.decode!({ data: `FTE1:${"I".repeat(32)}` });
        });
        const deskRadio = container.querySelector<HTMLInputElement>(
          'input[name="scanner-mode"][value="desk"]',
        )!;
        await act(async () => {
          deskRadio.click();
        });
        const searchInput = container.querySelector<HTMLInputElement>("#ea-student-search")!;
        await act(async () => {
          setInputValue.call(searchInput, "Bob");
          searchInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
        });
        await clickButton("Search registrations");
        await clickButton("More");
        await clickButton("Sync now");
        await clickButton("Resolve…");
        const reasonBox = container.querySelector("textarea")!;
        await act(async () => {
          setTextareaValue.call(reasonBox, "Manual correction #99");
          reasonBox.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
        });
        await clickButton("Resolve");
        await flushUi();

        // Now counts poll returns 403 while all five requests are in flight.
        pollReply.resolve(jsonResponse({ error: "Officer access revoked." }, 403));
        await flushUi();
        expect(container.textContent).toContain("Officer access revoked.");
        expect(container.innerHTML).not.toContain("Alice Synthetic");
        expect(container.innerHTML).not.toContain("Technical details");
        expect(container.innerHTML).not.toContain("rev-settle");
        expect(container.innerHTML).not.toContain("reg-1");

        // Resolve all late responses, including a pending attempt settling into needs-review.
        scanReply.resolve(
          jsonResponse({
            duplicate: false,
            record: {
              id: "rec-late",
              sessionId: "session-1",
              checkedAt: new Date().toISOString(),
              student: { studentId: "2026-0002", name: "Bob Late", program: "BSIT" },
            },
          }),
        );
        searchReply.resolve(
          jsonResponse({
            registrations: [
              {
                id: "reg-late",
                eventId: "event-1",
                passHash: "hash-late",
                version: 1,
                createdAt: new Date().toISOString(),
                student: { studentId: "2026-0003", name: "Charlie Search", program: "BSCS" },
              },
            ],
          }),
        );
        undoReply.resolve(jsonResponse({ ok: true }));
        syncReply.resolve(
          jsonResponse({
            acks: [
              { attemptId: "pend-settle", status: "accepted" },
              {
                attemptId: "pend-late-review",
                status: "needs review",
                message: "Late review detail for Alice",
              },
            ],
          }),
        );
        reconcileReply.resolve(jsonResponse({ ok: true }));
        await flushUi();

        // Late identity-bearing callbacks dropped; sync and reconcile settled safely in IDB
        // and updated aggregate counts without republishing snapshot PII or technical details.
        expect(container.innerHTML).not.toContain("Alice Synthetic");
        expect(container.innerHTML).not.toContain("Bob Late");
        expect(container.innerHTML).not.toContain("Charlie Search");
        expect(container.innerHTML).not.toContain("Undone:");
        expect(container.innerHTML).not.toContain("Scans to check");
        expect(container.innerHTML).not.toContain("Technical details");
        expect(container.innerHTML).not.toContain("pend-settle");
        expect(container.innerHTML).not.toContain("pend-late-review");
        expect(container.innerHTML).not.toContain("rev-settle");
        expect(container.innerHTML).not.toContain("reg-1");
        expect(container.innerHTML).not.toContain("reg-late-rev");
        expect(container.innerHTML).not.toContain("Late review detail for Alice");
        expect(container.textContent).toContain("Officer access revoked.");
        expect(container.textContent).toContain("Saved on this phone: 0 · Needs review: 1");
        expect(db.entry("attempts", "pend-settle")).toBeUndefined();
        expect(db.entry("attempts", "rev-settle")).toBeUndefined();
        expect(db.entry("attempts", "pend-late-review")).toMatchObject({
          attemptId: "pend-late-review",
          ack: {
            attemptId: "pend-late-review",
            status: "needs review",
            message: "Late review detail for Alice",
          },
        });

        await act(async () => root!.unmount());
        root = null;
      }

      // Case 6: Late walk-in resolving after counts 403 does not republish walk-in student identity.
      {
        const db = createFakeIndexedDB();
        const snap = makeSnapshot(Date.now() + 3600_000);
        db.seed("snapshots", "actor-1:EV1", snap);
        vi.stubGlobal("indexedDB", db.indexedDB);
        vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
        vi.stubGlobal("BroadcastChannel", undefined);

        const pollReply = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
        const walkinReply = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) return await pollReply.promise;
            if (url.includes("&q=")) return jsonResponse({ registrations: [] });
            const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
            if (payload.action === "walkin") return await walkinReply.promise;
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner(snap);
        await clickButton("Find student");
        const input = container.querySelector<HTMLInputElement>("#ea-student-search")!;
        await act(async () => {
          setInputValue.call(input, "2026-8888");
          input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
        });
        await clickButton("Search registrations");
        await flushUi();
        await clickButton("Record walk-in");
        await flushUi();
        const nameInput = container.querySelector<HTMLInputElement>('input[name="walkin-name"]')!;
        const idCheck = container.querySelector<HTMLInputElement>('input[name="idChecked"]')!;
        await act(async () => {
          setInputValue.call(nameInput, "Diana Walkin");
          nameInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
          idCheck.click();
        });
        await clickButton("Record walk-in for AM In");
        await flushUi();

        pollReply.resolve(jsonResponse({ error: "Officer access revoked." }, 403));
        await flushUi();
        walkinReply.resolve(
          jsonResponse({
            duplicate: false,
            record: {
              id: "rec-walkin-late",
              sessionId: "session-1",
              source: "walkin",
              checkedAt: new Date().toISOString(),
              student: { studentId: "2026-8888", name: "Diana Walkin", program: "BSCS" },
            },
          }),
        );
        await flushUi();

        expect(container.textContent).toContain("Officer access revoked.");
        expect(container.textContent).not.toContain("Diana Walkin");
        expect(container.textContent).not.toContain("2026-8888");
        expect(container.querySelector(".ea-scanner-identity")).toBeNull();
      }
    });

    it("online lookup across fte-attendance-signout-start and -cancel never latches Searching…, allows retry, and prevents stale overwrite in both orderings", async () => {
      const db = createFakeIndexedDB();
      const snap = makeSnapshot(Date.now() + 3600_000);
      vi.stubGlobal("indexedDB", db.indexedDB);
      vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
      vi.stubGlobal("BroadcastChannel", undefined);

      const setInputValue = Object.getOwnPropertyDescriptor(
        dom.window.HTMLInputElement.prototype,
        "value",
      )!.set!;

      const aliceReg = snap.registrations[0]!;
      const bobReg = {
        id: "reg-2",
        eventId: "event-1",
        passHash: "hash-2",
        version: 1,
        createdAt: new Date().toISOString(),
        student: { studentId: "2026-0002", name: "Bob Synthetic", program: "BSIT" },
      };

      const searchReplies: Array<PromiseWithResolvers<ReturnType<typeof jsonResponse>>> = [];
      const searchQueries: string[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          if (url.includes("counts=1")) return jsonResponse({ counts: { "session-1": 0 } });
          if (url.includes("&q=")) {
            const q = new URL(url, "https://synthetic.invalid").searchParams.get("q") ?? "";
            searchQueries.push(q);
            const deferred = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
            searchReplies.push(deferred);
            return await deferred.promise;
          }
          return jsonResponse({ ok: true });
        }),
      );

      await mountScanner(snap);
      await clickButton("Find student");
      await flushUi();

      const submitSearch = async (value: string) => {
        const input = container.querySelector<HTMLInputElement>("#ea-student-search")!;
        await act(async () => {
          setInputValue.call(input, value);
          input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
        });
        await clickButton("Search registrations");
        await flushUi();
      };

      // Ordering 1: lookup #1 resolves BETWEEN fte-attendance-signout-start and -cancel.
      await submitSearch("Alice");
      expect(container.textContent).toContain("Searching…");
      expect(container.querySelector<HTMLInputElement>("#ea-student-search")!.disabled).toBe(true);
      expect(button("Search registrations").disabled).toBe(true);

      await act(async () => {
        window.dispatchEvent(new Event("fte-attendance-signout-start"));
      });
      searchReplies[0]!.resolve(jsonResponse({ registrations: [aliceReg] }));
      await flushUi();
      expect(container.textContent).not.toContain("Alice Synthetic");

      await act(async () => {
        window.dispatchEvent(new Event("fte-attendance-signout-cancel"));
      });
      await flushUi();
      expect(container.textContent).not.toContain("Searching…");
      expect(container.querySelector<HTMLInputElement>("#ea-student-search")!.disabled).toBe(false);
      expect(button("Search registrations").disabled).toBe(false);

      // Retry immediately after cancel succeeds cleanly.
      await submitSearch("Bob");
      searchReplies[1]!.resolve(jsonResponse({ registrations: [bobReg] }));
      await flushUi();
      expect(container.textContent).toContain("2026-0002 · Bob Synthetic · BSIT");
      expect(container.textContent).not.toContain("Alice Synthetic");

      // Ordering 2a: -start -> -cancel -> stale lookup resolves BEFORE next retry -> never publishes stale Alice.
      await submitSearch("Alice");
      await act(async () => {
        window.dispatchEvent(new Event("fte-attendance-signout-start"));
        window.dispatchEvent(new Event("fte-attendance-signout-cancel"));
      });
      await flushUi();
      expect(container.textContent).not.toContain("Searching…");
      expect(button("Search registrations").disabled).toBe(false);

      searchReplies[2]!.resolve(jsonResponse({ registrations: [aliceReg] }));
      await flushUi();
      expect(container.textContent).not.toContain("Alice Synthetic");

      // Ordering 2b: -start -> -cancel -> retry starts -> stale pre-signout lookup resolves BOTH
      // during retry and after retry completes -> never clears Searching… or overwrites Bob.
      await submitSearch("Alice");
      const staleDuringRetry = searchReplies[3]!;
      await act(async () => {
        window.dispatchEvent(new Event("fte-attendance-signout-start"));
        window.dispatchEvent(new Event("fte-attendance-signout-cancel"));
      });
      await flushUi();
      await submitSearch("Bob");
      const activeRetry = searchReplies[4]!;
      expect(container.textContent).toContain("Searching…");

      staleDuringRetry.resolve(jsonResponse({ registrations: [aliceReg] }));
      await flushUi();
      expect(container.textContent).toContain("Searching…");
      expect(container.textContent).not.toContain("Alice Synthetic");

      activeRetry.resolve(jsonResponse({ registrations: [bobReg] }));
      await flushUi();
      expect(container.textContent).toContain("2026-0002 · Bob Synthetic · BSIT");
      expect(container.textContent).not.toContain("Alice Synthetic");

      // Ordering 2c: -start -> -cancel -> retry resolves first -> late pre-signout lookup resolves last -> no stale overwrite.
      await submitSearch("Alice");
      const staleAfterRetry = searchReplies[5]!;
      await act(async () => {
        window.dispatchEvent(new Event("fte-attendance-signout-start"));
        window.dispatchEvent(new Event("fte-attendance-signout-cancel"));
      });
      await flushUi();
      await submitSearch("Bob");
      searchReplies[6]!.resolve(jsonResponse({ registrations: [bobReg] }));
      await flushUi();
      expect(container.textContent).toContain("2026-0002 · Bob Synthetic · BSIT");

      staleAfterRetry.resolve(jsonResponse({ registrations: [aliceReg] }));
      await flushUi();
      expect(container.textContent).toContain("2026-0002 · Bob Synthetic · BSIT");
      expect(container.textContent).not.toContain("Alice Synthetic");

      // Pre-signout lookup returning 403 during pause still latches access denial across -cancel.
      await submitSearch("Alice");
      const revokedDuringPause = searchReplies[7]!;
      await act(async () => {
        window.dispatchEvent(new Event("fte-attendance-signout-start"));
      });
      revokedDuringPause.resolve(jsonResponse({ error: "Officer access revoked." }, 403));
      await flushUi();
      await act(async () => {
        window.dispatchEvent(new Event("fte-attendance-signout-cancel"));
      });
      await flushUi();
      expect(button("Start camera").disabled).toBe(true);
      expect(container.textContent).toContain("Officer access revoked.");
      expect(container.textContent).not.toContain("Bob Synthetic");
      expect(container.textContent).not.toContain("Alice Synthetic");
      expect(searchQueries).toEqual([
        "Alice",
        "Bob",
        "Alice",
        "Alice",
        "Bob",
        "Alice",
        "Bob",
        "Alice",
      ]);
    });

    it("denial body-shape independence and controls: classifies null, invalid JSON, non-JSON, unexpected fields, and sensitive payloads on 401/403 while non-auth 500/429 controls stay active", async () => {
      const setInputValue = Object.getOwnPropertyDescriptor(
        dom.window.HTMLInputElement.prototype,
        "value",
      )!.set!;

      type DeniedCase = {
        label: string;
        response: () => Record<string, unknown>;
        expectedNotice: string;
        forbidden: string[];
      };

      const deniedCases: DeniedCase[] = [
        {
          label: "403 JSON null",
          response: () => jsonResponse(null, 403),
          expectedNotice: "Scanner access was denied.",
          forbidden: [],
        },
        {
          label: "401 JSON null",
          response: () => jsonResponse(null, 401),
          expectedNotice: "Sign in again before syncing.",
          forbidden: [],
        },
        {
          label: "403 invalid JSON",
          response: () => ({
            ok: false,
            status: 403,
            redirected: false,
            headers: {
              get: (name: string) =>
                name.toLowerCase() === "content-type" ? "application/json" : null,
            },
            json: async () => {
              throw new SyntaxError("Unexpected end of JSON input");
            },
          }),
          expectedNotice: "Scanner access was denied.",
          forbidden: ["Unexpected end of JSON input"],
        },
        {
          label: "401 invalid JSON",
          response: () => ({
            ok: false,
            status: 401,
            redirected: false,
            headers: {
              get: (name: string) =>
                name.toLowerCase() === "content-type" ? "application/json" : null,
            },
            json: async () => {
              throw new SyntaxError("Unexpected token <");
            },
          }),
          expectedNotice: "Sign in again before syncing.",
          forbidden: ["Unexpected token"],
        },
        {
          label: "403 unexpected fields and non-string error",
          response: () =>
            jsonResponse(
              {
                error: { token: "tok-nested-secret" },
                detail: "detail-secret-reg-1",
                actor: "admin-secret@vsu.edu.ph",
              },
              403,
            ),
          expectedNotice: "Scanner access was denied.",
          forbidden: [
            "tok-nested-secret",
            "detail-secret-reg-1",
            "admin-secret@vsu.edu.ph",
            "[object Object]",
          ],
        },
        {
          label: "403 JSON array",
          response: () => jsonResponse(["array-secret-payload"], 403),
          expectedNotice: "Scanner access was denied.",
          forbidden: ["array-secret-payload"],
        },
        {
          label: "403 unknown sensitive string payload",
          response: () =>
            jsonResponse(
              {
                error: "Bearer jwt-secret-403 for officer@vsu.edu.ph revoked (student 2026-0001)",
                extra: "extra-secret-403",
              },
              403,
            ),
          expectedNotice: "Scanner access was denied.",
          forbidden: ["jwt-secret-403", "officer@vsu.edu.ph", "extra-secret-403"],
        },
        {
          label: "401 unknown sensitive string payload",
          response: () =>
            jsonResponse(
              {
                error: "Session cookie sid=secret-cookie-401 expired for officer@vsu.edu.ph",
              },
              401,
            ),
          expectedNotice: "Sign in again before syncing.",
          forbidden: ["secret-cookie-401", "officer@vsu.edu.ph"],
        },
        {
          label: "403 non-JSON HTML error body",
          response: () =>
            jsonResponse("<html>sensitive-html-secret</html>", 403, { contentType: "text/html" }),
          expectedNotice: "Scanner access was denied.",
          forbidden: ["sensitive-html-secret"],
        },
      ];

      for (const c of deniedCases) {
        vi.useFakeTimers();
        const db = createFakeIndexedDB();
        const snap = makeSnapshot(Date.now() + 3600_000);
        db.seed("snapshots", "actor-1:EV1", snap);
        db.seed("attempts", "pending-shape", makeAttempt("pending-shape"));
        db.seed(
          "attempts",
          "review-shape",
          makeAttempt("review-shape", {
            attemptId: "review-shape",
            status: "needs review",
            message: "Outside session window",
          }),
        );
        vi.stubGlobal("indexedDB", db.indexedDB);
        vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
        vi.stubGlobal("BroadcastChannel", undefined);

        let pollCount = 0;
        const secondPoll = Promise.withResolvers<Record<string, unknown>>();
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) {
              pollCount += 1;
              if (pollCount === 1) return jsonResponse({ counts: { "session-1": 0 } });
              return await secondPoll.promise;
            }
            if (url.includes("&q=")) return jsonResponse({ registrations: snap.registrations });
            const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
            if (payload.action === "scan") {
              return jsonResponse({
                duplicate: false,
                record: {
                  id: "rec-shape",
                  sessionId: "session-1",
                  checkedAt: new Date().toISOString(),
                  student: { studentId: "2026-0001", name: "Alice Synthetic", program: "BSCS" },
                },
              });
            }
            if (payload.action === "sync") return jsonResponse({ acks: [] });
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner(snap);
        await clickButton("Start camera");
        await flushUi();
        await act(async () => {
          cameraMock.decode!({ data: `FTE1:${"S".repeat(32)}` });
        });
        await flushUi();
        await clickButton("Find student");
        const searchInput = container.querySelector<HTMLInputElement>("#ea-student-search")!;
        await act(async () => {
          setInputValue.call(searchInput, "Alice");
          searchInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
        });
        await clickButton("Search registrations");
        await flushUi();

        // Confirm active state before denial.
        expect(cameraMock.decode).not.toBeNull();
        expect(container.innerHTML).toContain("Alice Synthetic");
        expect(container.innerHTML).toContain("Technical details");
        expect(container.innerHTML).toContain("review-shape");
        expect(container.innerHTML).toContain("reg-1");

        await act(async () => {
          await vi.advanceTimersByTimeAsync(7500);
        });
        await flushUi();
        secondPoll.resolve(c.response());
        await flushUi();

        expect(cameraMock.decode).toBeNull();
        expect(button("Start camera").disabled).toBe(true);
        expect(button("Find student").disabled).toBe(true);
        expect(container.textContent).toContain(c.expectedNotice);
        expect(container.textContent).toContain("Saved on this phone: 1 · Needs review: 1");
        expect(container.innerHTML).not.toContain("Alice Synthetic");
        expect(container.innerHTML).not.toContain("2026-0001");
        expect(container.innerHTML).not.toContain("Scans to check");
        expect(container.innerHTML).not.toContain("Technical details");
        expect(container.innerHTML).not.toContain("review-shape");
        expect(container.innerHTML).not.toContain("pending-shape");
        expect(container.innerHTML).not.toContain("reg-1");
        expect(container.innerHTML).not.toContain("Outside session window");
        expect(container.querySelector("dialog[open]")).toBeNull();
        expect(container.querySelector("textarea")).toBeNull();
        for (const secret of c.forbidden) {
          expect(container.innerHTML).not.toContain(secret);
        }
        expect(db.counts()).toEqual([1, 2, 0]);

        await act(async () => root!.unmount());
        root = null;
        vi.useRealTimers();
      }

      // Discriminating control: non-auth 500 JSON null on poll and 429/500 on scan do NOT deny access or redact active UI.
      {
        vi.useFakeTimers();
        const db = createFakeIndexedDB();
        const snap = makeSnapshot(Date.now() + 3600_000);
        db.seed("snapshots", "actor-1:EV1", snap);
        db.seed(
          "attempts",
          "review-ctrl",
          makeAttempt("review-ctrl", {
            attemptId: "review-ctrl",
            status: "needs review",
            message: "Outside session window",
          }),
        );
        vi.stubGlobal("indexedDB", db.indexedDB);
        vi.stubGlobal("localStorage", createMemoryLocalStorage().storage);
        vi.stubGlobal("BroadcastChannel", undefined);

        let pollCount = 0;
        let scanCount = 0;
        const secondPoll = Promise.withResolvers<Record<string, unknown>>();
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url: string, init?: { body?: string }) => {
            if (url.includes("counts=1")) {
              pollCount += 1;
              if (pollCount === 1) return jsonResponse({ counts: { "session-1": 0 } });
              return await secondPoll.promise;
            }
            const payload = init?.body ? (JSON.parse(init.body) as { action?: string }) : {};
            if (payload.action === "scan") {
              scanCount += 1;
              if (scanCount === 1)
                return jsonResponse({ error: "Too many scans. Wait a moment." }, 429);
              return jsonResponse(null, 500);
            }
            return jsonResponse({ ok: true });
          }),
        );

        await mountScanner(snap);
        await clickButton("Start camera");
        await flushUi();
        expect(cameraMock.decode).not.toBeNull();

        await act(async () => {
          await vi.advanceTimersByTimeAsync(7500);
        });
        await flushUi();
        secondPoll.resolve(jsonResponse(null, 500));
        await flushUi();

        // 500 JSON null on counts poll must NOT deny access, stop camera, or hide active review card.
        expect(cameraMock.decode).not.toBeNull();
        expect(container.innerHTML).toContain("Alice Synthetic");
        expect(container.innerHTML).toContain("Scans to check");
        expect(container.innerHTML).toContain("Technical details");
        expect(container.innerHTML).toContain("review-ctrl");
        expect(container.innerHTML).toContain("reg-1");

        // 429 throttle and 500 null on scan must keep camera active and surface non-denial errors.
        await act(async () => {
          cameraMock.decode!({ data: `FTE1:${"T".repeat(32)}` });
        });
        await flushUi();
        expect(cameraMock.decode).not.toBeNull();
        expect(container.textContent).toContain("Too many scans at once.");
        expect(container.innerHTML).toContain("Scans to check");

        await act(async () => {
          cameraMock.decode!({ data: `FTE1:${"U".repeat(32)}` });
        });
        await flushUi();
        expect(cameraMock.decode).not.toBeNull();
        expect(container.textContent).toContain("Attendance request failed.");
        expect(container.innerHTML).toContain("Scans to check");
      }
    });
  },
);
