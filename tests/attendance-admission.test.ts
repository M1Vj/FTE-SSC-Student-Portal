import { createHash } from "node:crypto";
import { act, createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { OfflineSnapshot } from "@/domain/event-pass";

const mockServer = vi.hoisted(() => ({
  host: "localhost:3002" as string | null,
  throwHeaders: false,
  cookies: new Map<string, string>(),
  logoutCalls: 0,
  event: {
    id: "event-1",
    code: "EV1",
    title: "Synthetic Event",
    revision: 1,
    sessions: [
      {
        id: "session-1",
        title: "AM In",
        opensAt: "2026-12-01T00:00:00.000Z",
        closesAt: "2026-12-31T00:00:00.000Z",
      },
    ],
  },
}));

vi.mock("next/headers", () => ({
  headers: async () => {
    if (mockServer.throwHeaders) throw new Error("No request scope");
    return {
      get(name: string) {
        return name.toLowerCase() === "host" ? mockServer.host : null;
      },
    };
  },
  cookies: async () => ({
    get(name: string) {
      const value = mockServer.cookies.get(name);
      return value === undefined ? undefined : { name, value };
    },
  }),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin",
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
  redirect: (url: string) => {
    const err = new Error(`redirect:${url}`) as Error & { digest?: string };
    err.digest = `NEXT_REDIRECT;replace;${url};307;`;
    throw err;
  },
  notFound: () => {
    throw new Error("not-found");
  },
}));

vi.mock("next/link", () => ({
  default: ({ href, children }: { href?: string; children?: ReactNode }) =>
    createElement("a", { href }, children),
}));

vi.mock("../app/(site)/(public)/access/actions", () => ({
  logout: async () => {
    mockServer.logoutCalls += 1;
  },
}));

vi.mock("@/components/public/theme-provider", () => ({
  usePublicTheme: () => ({ resolved: "light", toggle: vi.fn() }),
}));

vi.mock("@/components/admin/help/tour", () => ({
  TourProvider: ({ children }: { children: ReactNode }) => createElement("div", null, children),
  useTour: () => ({ start: vi.fn(), available: false }),
  TOURS_OFF_KEY: "fte-admin-tours-off",
}));

vi.mock("@/server/admin/actions/trash", () => ({
  listTrash: async () => [],
}));

vi.mock("@/domain/repository", () => ({
  fixtureRepository: { getOrg: async () => ({ period: "Synthetic Term" }) },
}));

vi.mock("@/server/admin/get-store", () => ({
  getWriteCapability: () => ({ mode: "sandbox" as const }),
  getAdminStore: () => ({
    getCurrentTerm: async () => {
      throw new Error("Use fallback period");
    },
    getSiteSettings: async () => {
      throw new Error("Use defaults");
    },
    appendAudit: async () => undefined,
  }),
}));

vi.mock("@/server/event-attendance/store", () => ({
  getAttendanceEvent: async () => mockServer.event,
}));

vi.mock("@/domain/event-attendance", () => ({
  publicEvent: (event: typeof mockServer.event) => ({
    id: event.id,
    code: event.code,
    title: event.title,
    sessions: event.sessions,
  }),
}));

vi.mock("@/components/admin/settings/lists-context", () => ({
  ListsProvider: ({ children }: { children?: ReactNode }) => children ?? null,
}));

vi.mock("@/components/public/route-pending-overlay", () => ({
  RoutePendingIndicator: () => null,
}));

vi.mock("@/components/admin/event-attendance/event-scanner", () => ({
  EventScanner: () => null,
}));

import {
  PendingOfflineEvidenceError,
  createScannerSession,
  enqueueAttempt,
  readOfflineScope,
  reserveOfflineScope,
  saveSnapshot,
  signOutGenerationKey,
  signOutOffline,
  type QueuedAttempt,
} from "@/components/admin/event-attendance/offline-store";
import { AdminShell } from "@/components/admin/admin-shell";
import {
  SESSION_COOKIE,
  SECURE_SESSION_COOKIE,
  createAccountSession,
  readAdminAccounts,
  revokeAccountSession,
} from "@/lib/auth/local-auth";
import {
  issueOfficerSession,
  officerSessionDigest,
  signOfficerSession,
} from "@/lib/auth/officer-session";
import {
  __resetOfficerAccountsForTests,
  inviteAdmin,
  revokeOfficerSessions,
} from "@/server/admin/admin-accounts";
import { deriveAdminAdmissionId, readAdminAdmissionId } from "@/server/admin/admission";
import { getAdminAccess, requireAdminSection } from "@/server/admin/permissions";
import AdminLayout from "../app/(admin)/admin/layout";
import ScannerPage from "../app/(admin)/admin/event-attendance/[code]/scan/page";

const SYNTHETIC_SECRET = "a".repeat(64);
const SYNTHETIC_PASSWORD_HASH = `scrypt$${"1".repeat(32)}$${"2".repeat(128)}`;
const SYNTHETIC_PRIMARY_ID = "11111111-1111-4111-8111-111111111111";
const SYNTHETIC_OFFICER_ID = "22222222-2222-4222-8222-222222222222";
const SYNTHETIC_LIVE_ORIGIN = "https://board.synthetic.invalid";
const jsdomModule = process.env.FTE_JSDOM_MODULE;

type FakeDbOptions = {
  legacyV1?: boolean;
  failWriteDb?: string;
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
                      req.result = [...map.values()];
                      req.onsuccess?.();
                    });
                    return req;
                  },
                  put(value: unknown, k: string) {
                    const req: { onsuccess?: () => void; onerror?: () => void } = {};
                    schedule(() => {
                      if (options.failWriteDb === name) {
                        tx.error = new DOMException("Quota exceeded", "QuotaExceededError");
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

  const counts = () => {
    const stores = databases.get("fte-event-attendance-v1");
    return ["snapshots", "attempts", "markers"].map((s) => stores?.get(s)?.size ?? 0);
  };

  const storeKeys = (storeName: "snapshots" | "attempts" | "markers" | "meta") => [
    ...(databases.get("fte-event-attendance-v1")?.get(storeName)?.keys() ?? []),
  ];

  const seed = (
    storeName: "snapshots" | "attempts" | "markers" | "meta",
    k: string,
    value: unknown,
  ) => {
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
    db.get(storeName)!.set(k, value);
  };

  return { indexedDB, counts, storeKeys, seed };
}

function createQuotaLocalStorage() {
  const entries = new Map<string, string>();
  return {
    entries,
    storage: {
      getItem(k: string) {
        return entries.get(k) ?? null;
      },
      setItem() {
        throw new DOMException("Storage quota exceeded", "QuotaExceededError");
      },
      removeItem(k: string) {
        entries.delete(k);
      },
      clear() {
        entries.clear();
      },
    },
  };
}

function createMemoryLocalStorage() {
  const entries = new Map<string, string>();
  return {
    entries,
    storage: {
      getItem(k: string) {
        return entries.get(k) ?? null;
      },
      setItem(k: string, v: string) {
        entries.set(k, v);
      },
      removeItem(k: string) {
        entries.delete(k);
      },
      clear() {
        entries.clear();
      },
    },
  };
}

function makeSnapshot(deviceId: string, actor = "actor-1", code = "EV1"): OfflineSnapshot {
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

function makeAttempt(
  attemptId: string,
  preparedAt: string,
  actor = "actor-1",
  code = "EV1",
): QueuedAttempt {
  return {
    actor,
    code,
    eventId: "event-1",
    attemptId,
    sessionId: "session-1",
    registrationId: "reg-1",
    passHash: "hash-1",
    capturedAt: new Date().toISOString(),
    preparedAt,
    source: "scan",
  };
}

const savedEnv: Record<string, string | undefined> = {};
function setEnv(values: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(values)) {
    if (!(k in savedEnv)) savedEnv[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  mockServer.cookies.clear();
  mockServer.host = "localhost:3002";
  mockServer.throwHeaders = false;
  mockServer.logoutCalls = 0;
  __resetOfficerAccountsForTests();
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
    delete savedEnv[k];
  }
});

describe("server-only admissionId derivation at verified session boundary (primary and officer)", () => {
  it("derives opaque nonsecret per-authentication admissionId for primary sessions in getAdminAccess, wires AdminLayout and ScannerPage identically, and fails closed on missing, ambiguous, or revoked cookies", async () => {
    setEnv({
      NODE_ENV: "test",
      FTE_SANDBOX_MODE: "1",
      LOCAL_ADMIN_USERNAME: "synthetic-primary",
      LOCAL_ADMIN_EMAIL: "primary@synthetic.invalid",
      LOCAL_ADMIN_PASSWORD_HASH: SYNTHETIC_PASSWORD_HASH,
      LOCAL_ADMIN_SESSION_SECRET: SYNTHETIC_SECRET,
      LOCAL_ADMIN_ORIGIN: "http://localhost:3002",
    });
    const accounts = readAdminAccounts();
    expect(accounts).toHaveLength(1);
    const primary = accounts[0]!;
    const token1 = createAccountSession(primary);
    const token2 = createAccountSession(primary);
    expect(token2).not.toBe(token1);

    mockServer.host = "localhost:3002";
    mockServer.cookies.set(SESSION_COOKIE, token1);

    const access1 = await getAdminAccess();
    const access1Reload = await getAdminAccess();
    const adm1 = readAdminAdmissionId(access1);
    expect(access1.isSuperAdmin).toBe(true);
    expect(access1.accountId).toBe("env:synthetic-primary");
    expect(adm1).toMatch(/^[a-f0-9]{64}$/);
    expect(readAdminAdmissionId(access1Reload)).toBe(adm1);

    // Domain-separated and opaque: never matches raw token, plain token sha256, actor sha256, or credentials.
    const plainTokenSha = createHash("sha256").update(token1).digest("hex");
    const actorHash = createHash("sha256").update("env:synthetic-primary").digest("hex");
    expect(adm1).not.toBe(plainTokenSha);
    expect(adm1).not.toBe(actorHash);
    expect(adm1).not.toBe(
      deriveAdminAdmissionId("officer", "synthetic-primary", token1, SYNTHETIC_SECRET),
    );
    expect(adm1).not.toContain(token1);
    expect(adm1).not.toContain(SYNTHETIC_SECRET);
    expect(adm1).not.toContain("synthetic-primary");

    // AdminLayout and ScannerPage receive the exact same opaque admissionId prop.
    const layoutEl = await AdminLayout({ children: null });
    const scanEl = await ScannerPage({ params: Promise.resolve({ code: "EV1" }) });
    expect(layoutEl.type).toBe(AdminShell);
    expect(layoutEl.props.admissionId).toBe(adm1);
    expect(scanEl.props.admissionId).toBe(adm1);

    // Fresh login produces a distinct admissionId.
    mockServer.cookies.set(SESSION_COOKIE, token2);
    const adm2 = readAdminAdmissionId(await getAdminAccess());
    expect(adm2).toMatch(/^[a-f0-9]{64}$/);
    expect(adm2).not.toBe(adm1);

    // Dual-cookie ambiguity fails closed on primary sessions too.
    mockServer.cookies.set(SECURE_SESSION_COOKIE, token2);
    await expect(getAdminAccess()).rejects.toThrow("redirect:/access");
    mockServer.cookies.delete(SECURE_SESSION_COOKIE);

    // Missing cookie fails closed.
    mockServer.cookies.clear();
    await expect(getAdminAccess()).rejects.toThrow("redirect:/access");

    // Revoked session fails closed.
    mockServer.cookies.set(SESSION_COOKIE, token2);
    revokeAccountSession(token2, accounts);
    await expect(getAdminAccess()).rejects.toThrow("redirect:/access");
    await expect(AdminLayout({ children: null })).rejects.toThrow("redirect:/access");
    await expect(ScannerPage({ params: Promise.resolve({ code: "EV1" }) })).rejects.toThrow(
      "redirect:/access",
    );
  });

  it("derives opaque nonsecret per-authentication admissionId for officer sessions, rotates on fresh login, preserves section guards, and fails closed on dual-cookie ambiguity or revocation", async () => {
    setEnv({
      NODE_ENV: "test",
      FTE_SANDBOX_MODE: "1",
      LOCAL_ADMIN_USERNAME: "synthetic-primary",
      LOCAL_ADMIN_EMAIL: "primary@synthetic.invalid",
      LOCAL_ADMIN_PASSWORD_HASH: SYNTHETIC_PASSWORD_HASH,
      LOCAL_ADMIN_SESSION_SECRET: SYNTHETIC_SECRET,
      LOCAL_ADMIN_ORIGIN: "http://localhost:3002",
    });

    const invited = await inviteAdmin(
      {
        email: "officer@synthetic.invalid",
        sections: ["dashboard", "event-attendance"],
      },
      { actor: "synthetic-primary", requestId: "req-1" },
    );
    expect(invited.ok).toBe(true);
    if (!invited.ok) throw new Error("expected officer invite");
    const officer = invited.data.account;

    const token1 = issueOfficerSession(officer.id, officer.sessionEpoch);
    const token2 = issueOfficerSession(officer.id, officer.sessionEpoch);
    expect(token1).toBeTruthy();
    expect(token2).toBeTruthy();
    expect(token2).not.toBe(token1);

    mockServer.host = "localhost:3002";
    mockServer.cookies.set(SESSION_COOKIE, token1!);

    const access1 = await getAdminAccess();
    const access1Reload = await getAdminAccess();
    const adm1 = readAdminAdmissionId(access1);
    expect(access1.isSuperAdmin).toBe(false);
    expect(access1.accountId).toBe(`officer:${officer.id}`);
    expect(adm1).toMatch(/^[a-f0-9]{64}$/);
    expect(readAdminAdmissionId(access1Reload)).toBe(adm1);
    expect(adm1).not.toBe(officerSessionDigest(token1!));
    expect(adm1).not.toContain(officer.id);
    expect(adm1).not.toContain(officer.email);

    const layoutEl = await AdminLayout({ children: null });
    const scanEl = await ScannerPage({ params: Promise.resolve({ code: "EV1" }) });
    expect(layoutEl.props.admissionId).toBe(adm1);
    expect(scanEl.props.admissionId).toBe(adm1);

    // Fresh login produces a distinct admissionId.
    mockServer.cookies.set(SESSION_COOKIE, token2!);
    const adm2 = readAdminAdmissionId(await requireAdminSection("event-attendance"));
    expect(adm2).toMatch(/^[a-f0-9]{64}$/);
    expect(adm2).not.toBe(adm1);

    // Existing section permission guard stays intact.
    await expect(requireAdminSection("finances")).rejects.toThrow("not-found");

    // Dual-cookie ambiguity fails closed.
    mockServer.cookies.set(SECURE_SESSION_COOKIE, token2!);
    await expect(getAdminAccess()).rejects.toThrow("redirect:/access");
    mockServer.cookies.delete(SECURE_SESSION_COOKIE);

    // Officer epoch revocation fails closed.
    await revokeOfficerSessions(officer.id);
    await expect(getAdminAccess()).rejects.toThrow("redirect:/access");
  });

  it("avoids second mutable DB/auth lookups and survives transient post-auth DB failures for both primary and officer sessions in production mode", async () => {
    setEnv({
      NODE_ENV: "production",
      NEXT_PUBLIC_SUPABASE_URL: "https://supabase.synthetic.invalid",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "synthetic-service-role-key",
      LOCAL_ADMIN_SESSION_SECRET: SYNTHETIC_SECRET,
      NEXT_PUBLIC_SITE_URL: SYNTHETIC_LIVE_ORIGIN,
    });

    // Primary live path: allow exactly ONE primary DB lookup per request, fail all subsequent calls with 503.
    const primaryAccount = {
      primaryId: SYNTHETIC_PRIMARY_ID,
      username: "synth-primary",
      email: "primary@synthetic.invalid",
      sessionEpoch: "1",
      passwordHash: SYNTHETIC_PASSWORD_HASH,
      secret: SYNTHETIC_SECRET,
      origin: SYNTHETIC_LIVE_ORIGIN,
      secure: true,
      universal: false,
    };
    const primaryToken = createAccountSession(primaryAccount);
    mockServer.host = "board.synthetic.invalid";
    mockServer.cookies.set(SECURE_SESSION_COOKIE, primaryToken);

    let primaryCalls = 0;
    let allowPrimaryCalls = 1;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) => {
        const s = String(url);
        if (s.includes("admin_primary_accounts")) {
          primaryCalls += 1;
          if (primaryCalls <= allowPrimaryCalls) {
            return {
              ok: true,
              status: 200,
              json: async () => [
                {
                  id: SYNTHETIC_PRIMARY_ID,
                  council_id: "fte-ssc",
                  username: "synth-primary",
                  email: "primary@synthetic.invalid",
                  password_hash: SYNTHETIC_PASSWORD_HASH,
                  active: true,
                  session_epoch: 1,
                  updated_at: "2026-12-01T00:00:00.000Z",
                },
              ],
            };
          }
          return { ok: false, status: 503, json: async () => ({ error: "transient_outage" }) };
        }
        return { ok: false, status: 503, json: async () => ({ error: "unexpected" }) };
      }),
    );

    const primaryLayout = await AdminLayout({ children: null });
    expect(primaryCalls).toBe(1);
    expect(primaryLayout.props.admissionId).toMatch(/^[a-f0-9]{64}$/);

    // ScannerPage also needs only ONE lookup and produces the identical admissionId.
    primaryCalls = 0;
    allowPrimaryCalls = 1;
    const primaryScan = await ScannerPage({ params: Promise.resolve({ code: "EV1" }) });
    expect(primaryCalls).toBe(1);
    expect(primaryScan.props.admissionId).toBe(primaryLayout.props.admissionId);

    // If the single primary DB lookup itself fails transiently, AdminLayout fails closed (never undefined).
    primaryCalls = 0;
    allowPrimaryCalls = 0;
    await expect(AdminLayout({ children: null })).rejects.toThrow("redirect:/access");

    // Officer live path: ZERO primary lookups and exactly ONE officer lookup per request; subsequent calls fail 503.
    const officerToken1 = signOfficerSession(SYNTHETIC_OFFICER_ID, 1, SYNTHETIC_SECRET);
    const officerToken2 = signOfficerSession(SYNTHETIC_OFFICER_ID, 1, SYNTHETIC_SECRET);
    mockServer.cookies.clear();
    mockServer.cookies.set(SECURE_SESSION_COOKIE, officerToken1);

    let officerPrimaryCalls = 0;
    let officerCalls = 0;
    let allowOfficerCalls = 1;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) => {
        const s = String(url);
        if (s.includes("admin_primary_accounts")) {
          officerPrimaryCalls += 1;
          return { ok: false, status: 503, json: async () => ({ error: "should_not_be_called" }) };
        }
        if (s.includes("admin_accounts")) {
          officerCalls += 1;
          if (officerCalls <= allowOfficerCalls) {
            return {
              ok: true,
              status: 200,
              json: async () => [
                {
                  id: SYNTHETIC_OFFICER_ID,
                  council_id: "fte-ssc",
                  email: "officer@synthetic.invalid",
                  sections: ["dashboard", "event-attendance"],
                  active: true,
                  session_epoch: 1,
                  created_at: "2026-12-01T00:00:00.000Z",
                  updated_at: "2026-12-01T00:00:00.000Z",
                },
              ],
            };
          }
          return { ok: false, status: 503, json: async () => ({ error: "transient_outage" }) };
        }
        return { ok: false, status: 503, json: async () => ({ error: "unexpected" }) };
      }),
    );

    const officerLayout = await AdminLayout({ children: null });
    expect(officerPrimaryCalls).toBe(0);
    expect(officerCalls).toBe(1);
    expect(officerLayout.props.admissionId).toMatch(/^[a-f0-9]{64}$/);
    expect(officerLayout.props.admissionId).not.toBe(primaryLayout.props.admissionId);

    officerCalls = 0;
    allowOfficerCalls = 1;
    const officerScan = await ScannerPage({ params: Promise.resolve({ code: "EV1" }) });
    expect(officerPrimaryCalls).toBe(0);
    expect(officerCalls).toBe(1);
    expect(officerScan.props.admissionId).toBe(officerLayout.props.admissionId);

    // Fresh officer login produces a distinct admissionId.
    mockServer.cookies.set(SECURE_SESSION_COOKIE, officerToken2);
    officerCalls = 0;
    allowOfficerCalls = 1;
    const officerLayout2 = await AdminLayout({ children: null });
    expect(officerCalls).toBe(1);
    expect(officerLayout2.props.admissionId).toMatch(/^[a-f0-9]{64}$/);
    expect(officerLayout2.props.admissionId).not.toBe(officerLayout.props.admissionId);

    // When the single officer DB lookup fails transiently, AdminLayout fails closed (never undefined).
    officerCalls = 0;
    allowOfficerCalls = 0;
    await expect(AdminLayout({ children: null })).rejects.toThrow("redirect:/access");
  });

  it("validates readAdminAdmissionId strictly and never converts null to undefined in AdminLayout", async () => {
    expect(readAdminAdmissionId(null)).toBeNull();
    expect(readAdminAdmissionId(undefined)).toBeNull();
    expect(readAdminAdmissionId({})).toBeNull();
    expect(readAdminAdmissionId({ admissionId: null })).toBeNull();
    expect(readAdminAdmissionId({ admissionId: "" })).toBeNull();
    expect(readAdminAdmissionId({ admissionId: "   " })).toBeNull();
    expect(readAdminAdmissionId({ admissionId: "not-hex" })).toBeNull();
    expect(readAdminAdmissionId({ admissionId: "A".repeat(64) })).toBeNull();
    expect(readAdminAdmissionId({ admissionId: "f".repeat(64) })).toBe("f".repeat(64));

    expect(deriveAdminAdmissionId("primary", "", "tok", SYNTHETIC_SECRET)).toBeNull();
    expect(deriveAdminAdmissionId("primary", "sub", " tok ", SYNTHETIC_SECRET)).toBeNull();
    expect(deriveAdminAdmissionId("primary", "sub", "tok", "bad")).toBeNull();
  });

  it.skipIf(!jsdomModule)(
    "executes actual AdminLayout -> AdminShell -> signOutOffline -> reloaded Scanner handoff under transient post-auth lookup failure (meta + legacyV1, mid-release + post-cleanup) and blocks silent unbound logout when admissionId is null",
    async () => {
      const { JSDOM } = (await import(/* @vite-ignore */ jsdomModule!)) as {
        JSDOM: new (
          html: string,
          options: { url: string },
        ) => { window: Window & typeof globalThis };
      };
      const { createRoot } = await import("react-dom/client");

      setEnv({
        NODE_ENV: "production",
        NEXT_PUBLIC_SUPABASE_URL: "https://supabase.synthetic.invalid",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key",
        SUPABASE_SERVICE_ROLE_KEY: "synthetic-service-role-key",
        LOCAL_ADMIN_SESSION_SECRET: SYNTHETIC_SECRET,
        NEXT_PUBLIC_SITE_URL: SYNTHETIC_LIVE_ORIGIN,
      });

      const primaryAccount = {
        primaryId: SYNTHETIC_PRIMARY_ID,
        username: "synth-primary",
        email: "primary@synthetic.invalid",
        sessionEpoch: "1",
        passwordHash: SYNTHETIC_PASSWORD_HASH,
        secret: SYNTHETIC_SECRET,
        origin: SYNTHETIC_LIVE_ORIGIN,
        secure: true,
        universal: false,
      };
      const primaryTokenA = createAccountSession(primaryAccount);
      const primaryTokenB = createAccountSession(primaryAccount);
      const officerTokenA = signOfficerSession(SYNTHETIC_OFFICER_ID, 1, SYNTHETIC_SECRET);
      const officerTokenB = signOfficerSession(SYNTHETIC_OFFICER_ID, 1, SYNTHETIC_SECRET);
      mockServer.host = "board.synthetic.invalid";

      for (const realm of ["primary", "officer"] as const) {
        for (const legacyV1 of [false, true]) {
          for (const mode of ["mid-release", "post-cleanup"] as const) {
            const db = createFakeIndexedDB({ legacyV1 });
            const { storage: quotaStorage } = createQuotaLocalStorage();
            const dom = new JSDOM("<!doctype html><html><body></body></html>", {
              url: `${SYNTHETIC_LIVE_ORIGIN}/admin`,
            });
            dom.window.matchMedia = () =>
              ({
                matches: true,
                media: "",
                onchange: null,
                addListener() {},
                removeListener() {},
                addEventListener() {},
                removeEventListener() {},
                dispatchEvent: () => false,
              }) as unknown as MediaQueryList;
            dom.window.HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
              this.open = true;
            };
            dom.window.HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
              this.open = false;
            };
            dom.window.HTMLFormElement.prototype.requestSubmit = function (this: HTMLFormElement) {
              const ev = new dom.window.Event("submit", { bubbles: true, cancelable: true });
              this.dispatchEvent(ev);
            };
            dom.window.confirm = () => true;
            const alerts: string[] = [];
            dom.window.alert = (msg?: string) => {
              alerts.push(String(msg ?? ""));
            };

            for (const key of [
              "window",
              "self",
              "document",
              "navigator",
              "history",
              "FormData",
              "HTMLElement",
              "HTMLFormElement",
              "HTMLButtonElement",
              "HTMLDialogElement",
              "Element",
              "Node",
              "Event",
              "MouseEvent",
              "KeyboardEvent",
              "StorageEvent",
              "MutationObserver",
            ] as const) {
              vi.stubGlobal(key, key === "window" || key === "self" ? dom.window : dom.window[key]);
            }
            vi.stubGlobal("getComputedStyle", dom.window.getComputedStyle.bind(dom.window));
            vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
              cb(0);
              return 0;
            });
            vi.stubGlobal("cancelAnimationFrame", () => {});
            vi.stubGlobal(
              "ResizeObserver",
              class {
                observe() {}
                unobserve() {}
                disconnect() {}
              },
            );
            vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
            vi.stubGlobal("indexedDB", db.indexedDB);
            vi.stubGlobal("localStorage", quotaStorage);
            vi.stubGlobal("BroadcastChannel", undefined);

            // 1. AdminLayout authenticates Login A with 1 DB lookup; subsequent lookups fail transiently.
            mockServer.cookies.clear();
            mockServer.cookies.set(
              SECURE_SESSION_COOKIE,
              realm === "primary" ? primaryTokenA : officerTokenA,
            );
            mockServer.logoutCalls = 0;
            let calls = 0;
            vi.stubGlobal(
              "fetch",
              vi.fn(async (url: string | URL) => {
                const s = String(url);
                if (realm === "primary" && s.includes("admin_primary_accounts")) {
                  calls += 1;
                  if (calls === 1) {
                    return {
                      ok: true,
                      status: 200,
                      json: async () => [
                        {
                          id: SYNTHETIC_PRIMARY_ID,
                          council_id: "fte-ssc",
                          username: "synth-primary",
                          email: "primary@synthetic.invalid",
                          password_hash: SYNTHETIC_PASSWORD_HASH,
                          active: true,
                          session_epoch: 1,
                          updated_at: "2026-12-01T00:00:00.000Z",
                        },
                      ],
                    };
                  }
                  return {
                    ok: false,
                    status: 503,
                    json: async () => ({ error: "transient_outage" }),
                  };
                }
                if (realm === "officer" && s.includes("admin_accounts")) {
                  calls += 1;
                  if (calls === 1) {
                    return {
                      ok: true,
                      status: 200,
                      json: async () => [
                        {
                          id: SYNTHETIC_OFFICER_ID,
                          council_id: "fte-ssc",
                          email: "officer@synthetic.invalid",
                          sections: ["dashboard", "event-attendance"],
                          active: true,
                          session_epoch: 1,
                          created_at: "2026-12-01T00:00:00.000Z",
                          updated_at: "2026-12-01T00:00:00.000Z",
                        },
                      ],
                    };
                  }
                  return {
                    ok: false,
                    status: 503,
                    json: async () => ({ error: "transient_outage" }),
                  };
                }
                return { ok: false, status: 503, json: async () => ({ error: "unexpected" }) };
              }),
            );

            const layoutEl = await AdminLayout({ children: null });
            const admA = layoutEl.props.admissionId as string;
            expect(calls).toBe(1);
            expect(admA).toMatch(/^[a-f0-9]{64}$/);

            // Prepare offline snapshot under Login A.
            vi.resetModules();
            const activeMod = await import("@/components/admin/event-attendance/offline-store");
            const sessionA = activeMod.createScannerSession(admA);
            expect(await sessionA.initialize()).toBe(true);
            const devA = await activeMod.reserveOfflineScope(
              "actor-1",
              "EV1",
              sessionA.writeGuard(),
            );
            await activeMod.saveSnapshot(makeSnapshot(devA), sessionA.writeGuard(), devA);

            const releaseStarted = Promise.withResolvers<void>();
            const releaseGate = Promise.withResolvers<void>();
            vi.stubGlobal(
              "fetch",
              vi.fn(async () => {
                releaseStarted.resolve();
                if (mode === "mid-release") await releaseGate.promise;
                return { ok: true };
              }),
            );

            // 2. Mount the actual AdminShell element returned by AdminLayout and click Sign out.
            const container = document.createElement("div");
            document.body.appendChild(container);
            const root = createRoot(container);
            await act(async () => {
              root.render(layoutEl);
            });
            for (let i = 0; i < 6; i++) await act(async () => void (await Promise.resolve()));
            const accountBtn = container.querySelector<HTMLButtonElement>(
              "button.admin-account-button",
            );
            expect(accountBtn).toBeTruthy();
            await act(async () => {
              accountBtn!.click();
            });
            for (let i = 0; i < 6; i++) await act(async () => void (await Promise.resolve()));
            const signOutBtn = container.querySelector<HTMLButtonElement>(
              'button[role="menuitem"].admin-menu-item--signout',
            );
            expect(signOutBtn).toBeTruthy();
            await act(async () => {
              signOutBtn!.click();
            });
            await releaseStarted.promise;
            for (let i = 0; i < 8; i++) {
              await act(async () => {
                await new Promise((r) => setTimeout(r, 5));
              });
            }

            // 3. Reloaded scanner under SAME login (admA) is blocked in both mid-release and post-cleanup.
            vi.resetModules();
            const reloadMod = await import("@/components/admin/event-attendance/offline-store");
            const reloadedA = reloadMod.createScannerSession(admA);
            expect(await reloadedA.initialize()).toBe(false);
            expect(reloadedA.isCurrent()).toBe(false);
            await expect(
              reloadMod.reserveOfflineScope("actor-1", "EV1", reloadedA.writeGuard()),
            ).rejects.toMatchObject({ name: "AbortError" });
            expect(db.counts().slice(0, 2)).toEqual([0, 0]);

            // 4. Genuine new login (admB) is admitted while old admA cannot revive.
            const admB =
              realm === "primary"
                ? deriveAdminAdmissionId(
                    "primary",
                    "synth-primary",
                    primaryTokenB,
                    SYNTHETIC_SECRET,
                  )!
                : deriveAdminAdmissionId(
                    "officer",
                    SYNTHETIC_OFFICER_ID,
                    officerTokenB,
                    SYNTHETIC_SECRET,
                  )!;
            expect(admB).not.toBe(admA);
            vi.resetModules();
            const newLoginMod = await import("@/components/admin/event-attendance/offline-store");
            expect(await newLoginMod.createScannerSession(admB).initialize()).toBe(true);
            expect(await newLoginMod.createScannerSession(admA).initialize()).toBe(false);

            releaseGate.resolve();
            for (let i = 0; i < 6; i++) {
              await act(async () => {
                await new Promise((r) => setTimeout(r, 5));
              });
            }
            expect(alerts).toEqual([]);
            expect(mockServer.logoutCalls).toBe(1);

            await act(async () => {
              root.unmount();
            });
            dom.window.close();
          }
        }
      }

      // 5. Missing identity (admissionId: null) handed to AdminShell must NEVER invoke unbound signOutOffline or discard pending evidence.
      {
        const db = createFakeIndexedDB({ legacyV1: false });
        const { storage: quotaStorage } = createQuotaLocalStorage();
        const dom = new JSDOM("<!doctype html><html><body></body></html>", {
          url: `${SYNTHETIC_LIVE_ORIGIN}/admin`,
        });
        dom.window.matchMedia = () =>
          ({
            matches: true,
            media: "",
            onchange: null,
            addListener() {},
            removeListener() {},
            addEventListener() {},
            removeEventListener() {},
            dispatchEvent: () => false,
          }) as unknown as MediaQueryList;
        dom.window.HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
          this.open = true;
        };
        dom.window.HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
          this.open = false;
        };
        dom.window.HTMLFormElement.prototype.requestSubmit = function (this: HTMLFormElement) {
          const ev = new dom.window.Event("submit", { bubbles: true, cancelable: true });
          this.dispatchEvent(ev);
        };
        const confirmSpy = vi.fn(() => true);
        const alerts: string[] = [];
        dom.window.confirm = confirmSpy;
        dom.window.alert = (msg?: string) => {
          alerts.push(String(msg ?? ""));
        };
        for (const key of [
          "window",
          "self",
          "document",
          "navigator",
          "history",
          "FormData",
          "HTMLElement",
          "HTMLFormElement",
          "HTMLButtonElement",
          "HTMLDialogElement",
          "Element",
          "Node",
          "Event",
          "MouseEvent",
          "KeyboardEvent",
          "StorageEvent",
          "MutationObserver",
        ] as const) {
          vi.stubGlobal(key, key === "window" || key === "self" ? dom.window : dom.window[key]);
        }
        vi.stubGlobal("getComputedStyle", dom.window.getComputedStyle.bind(dom.window));
        vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
          cb(0);
          return 0;
        });
        vi.stubGlobal("cancelAnimationFrame", () => {});
        vi.stubGlobal(
          "ResizeObserver",
          class {
            observe() {}
            unobserve() {}
            disconnect() {}
          },
        );
        vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
        vi.stubGlobal("indexedDB", db.indexedDB);
        vi.stubGlobal("localStorage", quotaStorage);
        vi.stubGlobal("BroadcastChannel", undefined);

        vi.resetModules();
        const mod = await import("@/components/admin/event-attendance/offline-store");
        const activeSession = mod.createScannerSession("d".repeat(64));
        expect(await activeSession.initialize()).toBe(true);
        const dev = await mod.reserveOfflineScope("actor-1", "EV1", activeSession.writeGuard());
        const snap = makeSnapshot(dev);
        await mod.saveSnapshot(snap, activeSession.writeGuard(), dev);
        expect(
          await mod.enqueueAttempt(
            makeAttempt("att-keep-1", snap.preparedAt),
            activeSession.writeGuard(),
            dev,
          ),
        ).toBe("saved");

        mockServer.logoutCalls = 0;
        const container = document.createElement("div");
        document.body.appendChild(container);
        const root = createRoot(container);
        const shellProps = {
          identity: { displayName: "Synthetic Officer", email: "officer@synthetic.invalid" },
          admissionId: null,
          children: createElement("p", null, "Body"),
        };
        await act(async () => {
          root.render(createElement(AdminShell, shellProps));
        });
        for (let i = 0; i < 6; i++) await act(async () => void (await Promise.resolve()));
        await act(async () => {
          container.querySelector<HTMLButtonElement>("button.admin-account-button")!.click();
        });
        for (let i = 0; i < 6; i++) await act(async () => void (await Promise.resolve()));
        await act(async () => {
          container
            .querySelector<HTMLButtonElement>('button[role="menuitem"].admin-menu-item--signout')!
            .click();
        });
        for (let i = 0; i < 6; i++) {
          await act(async () => {
            await new Promise((r) => setTimeout(r, 5));
          });
        }

        expect(alerts).toEqual(["Sign out didn’t finish. Please try again."]);
        expect(confirmSpy).not.toHaveBeenCalled();
        expect(mockServer.logoutCalls).toBe(0);
        expect(db.counts().slice(0, 2)).toEqual([1, 1]);
        expect(db.storeKeys("meta")).not.toContain(signOutGenerationKey);

        await act(async () => {
          root.unmount();
        });
        dom.window.close();
      }
    },
  );
});

describe.each([false, true])(
  "offline scanner sign-out admission control (legacyV1=%s)",
  (legacyV1) => {
    it("blocks mid-release and post-cleanup reentry for the signed-out login without broadcast/storage events, blocks stale peer, preserves cancellation, allows retry sign-out and genuine new login, and prevents old login revival", async () => {
      const db = createFakeIndexedDB({ legacyV1 });
      const { storage: quotaStorage } = createQuotaLocalStorage();
      vi.stubGlobal("indexedDB", db.indexedDB);
      vi.stubGlobal("localStorage", quotaStorage);
      vi.stubGlobal("BroadcastChannel", undefined);
      vi.stubGlobal("window", new EventTarget());

      const admA = `synthetic-adm-a-${legacyV1 ? "legacy" : "meta"}`;
      const admB = `synthetic-adm-b-${legacyV1 ? "legacy" : "meta"}`;
      const admC = `synthetic-adm-c-${legacyV1 ? "legacy" : "meta"}`;

      // 1. Healthy control: Login A initializes, prepares, and saves snapshot + pending attempt.
      const sessionA = createScannerSession(admA);
      expect(await sessionA.initialize()).toBe(true);
      expect(sessionA.isCurrent()).toBe(true);
      const devA = await reserveOfflineScope("actor-1", "EV1", sessionA.writeGuard());
      const snapA = makeSnapshot(devA);
      await saveSnapshot(snapA, sessionA.writeGuard(), devA);
      expect(
        await enqueueAttempt(makeAttempt("att-a1", snapA.preparedAt), sessionA.writeGuard(), devA),
      ).toBe("saved");

      // Stale peer opened under Login A before sign-out (independent module instance, no push channels).
      vi.stubGlobal("window", new EventTarget());
      vi.resetModules();
      const stalePeerMod = await import("@/components/admin/event-attendance/offline-store");
      const stalePeerSession = stalePeerMod.createScannerSession(admA);
      expect(await stalePeerSession.initialize()).toBe(true);

      // 2. Cancel control: pending evidence aborts signOutOffline before commit -> Login A stays admitted.
      vi.stubGlobal("window", new EventTarget());
      const pendingError = await signOutOffline(undefined, admA).catch((e: unknown) => e);
      expect(pendingError).toBeInstanceOf(PendingOfflineEvidenceError);
      expect(await sessionA.verify()).toBe(true);
      expect(await stalePeerSession.verify()).toBe(true);

      vi.resetModules();
      const cancelReloadMod = await import("@/components/admin/event-attendance/offline-store");
      const afterCancelSession = cancelReloadMod.createScannerSession(admA);
      expect(await afterCancelSession.initialize()).toBe(true);
      expect(afterCancelSession.isCurrent()).toBe(true);

      // 3. Confirmed sign-out commits local clear + durable admission revocation, then holds remote clear-device.
      const releaseStarted = Promise.withResolvers<void>();
      const releaseGate = Promise.withResolvers<void>();
      const clearHeaders: Record<string, string>[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_url: string, init?: RequestInit) => {
          clearHeaders.push((init?.headers ?? {}) as Record<string, string>);
          releaseStarted.resolve();
          await releaseGate.promise;
          return { ok: true };
        }),
      );

      const signOutPromise = signOutOffline(pendingError as PendingOfflineEvidenceError, admA);
      await releaseStarted.promise;
      expect(clearHeaders).toHaveLength(1);
      expect(clearHeaders[0]!["X-Admin-Admission"]).toBe(admA);

      // 4. Mid-release reentry (new/reloaded independent module, no broadcast/storage, quota-blocked localStorage).
      vi.stubGlobal("window", new EventTarget());
      vi.resetModules();
      const midReleaseMod = await import("@/components/admin/event-attendance/offline-store");
      const midSession = midReleaseMod.createScannerSession(admA);
      const midInvalidated = vi.fn();
      const unsubMid = midSession.subscribe(midInvalidated);
      expect(await midSession.initialize()).toBe(false);
      expect(midSession.isCurrent()).toBe(false);
      expect(await midSession.verify()).toBe(false);
      expect(midInvalidated).toHaveBeenCalledOnce();
      await expect(
        midReleaseMod.reserveOfflineScope("actor-1", "EV1", midSession.writeGuard()),
      ).rejects.toMatchObject({ name: "AbortError" });
      await expect(
        midReleaseMod.saveSnapshot(makeSnapshot("dev-mid"), midSession.writeGuard(), "dev-mid"),
      ).rejects.toMatchObject({ name: "AbortError" });
      unsubMid();
      expect(db.counts().slice(0, 2)).toEqual([0, 0]);
      if (!legacyV1) {
        expect(db.storeKeys("meta")).toEqual([signOutGenerationKey]);
      } else {
        expect(db.storeKeys("markers")).toEqual([signOutGenerationKey]);
      }

      // Direct guarded write without calling initialize() also aborts cleanly.
      const directMidSession = midReleaseMod.createScannerSession(admA);
      await expect(
        midReleaseMod.reserveOfflineScope("actor-1", "EV1", directMidSession.writeGuard()),
      ).rejects.toMatchObject({ name: "AbortError" });
      expect(directMidSession.isCurrent()).toBe(false);

      // Release remote fetch -> post-cleanup / failed logout window (cookie still valid).
      releaseGate.resolve();
      await signOutPromise;

      // 5. Stale peer opened before sign-out is invalidated and cannot write.
      expect(await stalePeerSession.verify()).toBe(false);
      await expect(
        stalePeerMod.saveSnapshot(makeSnapshot(devA), stalePeerSession.writeGuard(), devA),
      ).rejects.toMatchObject({ name: "AbortError" });

      // 6. Post-cleanup / failed-logout reentry for Login A is STILL blocked.
      vi.stubGlobal("window", new EventTarget());
      vi.resetModules();
      const postCleanupMod = await import("@/components/admin/event-attendance/offline-store");
      const postSession = postCleanupMod.createScannerSession(admA);
      expect(await postSession.initialize()).toBe(false);
      expect(postSession.isCurrent()).toBe(false);
      await expect(
        postCleanupMod.reserveOfflineScope("actor-1", "EV1", postSession.writeGuard()),
      ).rejects.toMatchObject({ name: "AbortError" });
      expect(db.counts().slice(0, 2)).toEqual([0, 0]);

      // 7. Retry sign-out with the already-revoked Login A succeeds cleanly (allows completing failed logout).
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({ ok: true })),
      );
      await expect(postCleanupMod.signOutOffline(undefined, admA)).resolves.toBeUndefined();
      const afterRetrySession = postCleanupMod.createScannerSession(admA);
      expect(await afterRetrySession.initialize()).toBe(false);

      // 8. Genuine new login (Login B) is admitted and can prepare/save/enqueue durably.
      vi.stubGlobal("window", new EventTarget());
      vi.resetModules();
      const loginBMod = await import("@/components/admin/event-attendance/offline-store");
      const sessionB = loginBMod.createScannerSession(admB);
      expect(await sessionB.initialize()).toBe(true);
      expect(sessionB.isCurrent()).toBe(true);
      const devB = await loginBMod.reserveOfflineScope("actor-1", "EV1", sessionB.writeGuard());
      const snapB = makeSnapshot(devB);
      await loginBMod.saveSnapshot(snapB, sessionB.writeGuard(), devB);
      expect(
        await loginBMod.enqueueAttempt(
          makeAttempt("att-b1", snapB.preparedAt),
          sessionB.writeGuard(),
          devB,
        ),
      ).toBe("saved");
      expect(db.counts().slice(0, 2)).toEqual([1, 1]);

      // While Login B is active, old Login A STILL cannot revive or disturb Login B's durable data.
      vi.resetModules();
      const oldDuringBMod = await import("@/components/admin/event-attendance/offline-store");
      const oldDuringB = oldDuringBMod.createScannerSession(admA);
      expect(await oldDuringB.initialize()).toBe(false);
      await expect(
        oldDuringBMod.reserveOfflineScope("actor-1", "EV1", oldDuringB.writeGuard()),
      ).rejects.toMatchObject({ name: "AbortError" });
      expect((await readOfflineScope("actor-1", "EV1")).activeDeviceId).toBe(devB);

      // Stale Tab A clicking Sign out (even in a fresh module with quota-blocked localStorage)
      // must leave Login B's snapshot, pending attempt, active scanner session, and server device untouched.
      const staleClearCalls: string[] = [];
      const staleBroadcasts: unknown[] = [];
      class SpyBroadcastChannel {
        onmessage: ((ev: MessageEvent) => void) | null = null;
        postMessage(data: unknown) {
          staleBroadcasts.push(data);
        }
        close() {}
      }
      vi.stubGlobal("BroadcastChannel", SpyBroadcastChannel);
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_url: string, init?: RequestInit) => {
          staleClearCalls.push(String(init?.body ?? ""));
          return { ok: true };
        }),
      );
      await expect(oldDuringBMod.signOutOffline(undefined, admA)).resolves.toBeUndefined();
      expect(db.counts().slice(0, 2)).toEqual([1, 1]);
      expect((await readOfflineScope("actor-1", "EV1")).activeDeviceId).toBe(devB);
      expect(sessionB.isCurrent()).toBe(true);
      expect(await sessionB.verify()).toBe(true);
      expect(staleClearCalls).toEqual([]);
      expect(staleBroadcasts).toEqual([]);
      vi.stubGlobal("BroadcastChannel", undefined);

      // 9. Login B signs out (confirmed discard), then a legacy/unscoped signOutOffline also runs:
      // NEITHER Login A NOR Login B can revive; genuine Login C IS admitted!
      const pendingB = await loginBMod.signOutOffline(undefined, admB).catch((e: unknown) => e);
      expect(pendingB).toBeInstanceOf(loginBMod.PendingOfflineEvidenceError);
      await expect(
        loginBMod.signOutOffline(
          pendingB as InstanceType<typeof loginBMod.PendingOfflineEvidenceError>,
          admB,
        ),
      ).resolves.toBeUndefined();
      await expect(loginBMod.signOutOffline()).resolves.toBeUndefined();

      vi.resetModules();
      const postBMod = await import("@/components/admin/event-attendance/offline-store");
      expect(await postBMod.createScannerSession(admA).initialize()).toBe(false);
      expect(await postBMod.createScannerSession(admB).initialize()).toBe(false);
      const sessionC = postBMod.createScannerSession(admC);
      expect(await sessionC.initialize()).toBe(true);
      expect(sessionC.isCurrent()).toBe(true);
    });

    it("fails closed on null/empty admissionId and corrupted durable v2 state, and recovers cleanly on next sign-out", async () => {
      const db = createFakeIndexedDB({ legacyV1 });
      const { storage } = createQuotaLocalStorage();
      vi.stubGlobal("indexedDB", db.indexedDB);
      vi.stubGlobal("localStorage", storage);
      vi.stubGlobal("BroadcastChannel", undefined);
      vi.stubGlobal("window", new EventTarget());

      for (const bad of [null, "", "   "]) {
        const badSession = createScannerSession(bad);
        const notified = vi.fn();
        const unsub = badSession.subscribe(notified);
        expect(badSession.isCurrent()).toBe(false);
        expect(await badSession.initialize()).toBe(false);
        expect(await badSession.verify()).toBe(false);
        expect(notified).toHaveBeenCalledOnce();
        await expect(
          reserveOfflineScope("actor-1", "EV1", badSession.writeGuard()),
        ).rejects.toMatchObject({ name: "AbortError" });
        unsub();
      }

      // Corrupted v2 state in IndexedDB fails closed for admission-checked sessions.
      db.seed(legacyV1 ? "markers" : "meta", signOutGenerationKey, "fte-signout-v2:{corrupted");
      const admD = `synthetic-adm-d-${legacyV1 ? "legacy" : "meta"}`;
      const admE = `synthetic-adm-e-${legacyV1 ? "legacy" : "meta"}`;
      const sCorrupt = createScannerSession(admD);
      expect(await sCorrupt.initialize()).toBe(false);

      // Next sign-out replaces corrupted record with clean durable revocation state.
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({ ok: true })),
      );
      await expect(signOutOffline(undefined, admD)).resolves.toBeUndefined();
      expect(await createScannerSession(admD).initialize()).toBe(false);
      expect(await createScannerSession(admE).initialize()).toBe(true);
    });

    it("does not revoke admissionId when IndexedDB write fails before sign-out commits", async () => {
      const db = createFakeIndexedDB({ legacyV1, failWriteDb: "fte-event-attendance-v1" });
      const { storage } = createMemoryLocalStorage();
      vi.stubGlobal("indexedDB", db.indexedDB);
      vi.stubGlobal("localStorage", storage);
      vi.stubGlobal("BroadcastChannel", undefined);
      vi.stubGlobal("window", new EventTarget());

      const admF = `synthetic-adm-f-${legacyV1 ? "legacy" : "meta"}`;
      await expect(signOutOffline(undefined, admF)).rejects.toMatchObject({
        name: "QuotaExceededError",
      });

      const reloadSession = createScannerSession(admF);
      expect(await reloadSession.initialize()).toBe(true);
      expect(reloadSession.isCurrent()).toBe(true);
    });
  },
);

describe("storage-unavailable admission revocation fallbacks", () => {
  it("persists revoked admissionIds across logins in localStorage when IndexedDB is unavailable", async () => {
    const { storage } = createMemoryLocalStorage();
    vi.stubGlobal("indexedDB", undefined);
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("BroadcastChannel", undefined);
    vi.stubGlobal("window", new EventTarget());

    await expect(signOutOffline(undefined, "no-idb-adm-1")).resolves.toBeUndefined();

    vi.resetModules();
    const peerMod = await import("@/components/admin/event-attendance/offline-store");
    expect(await peerMod.createScannerSession("no-idb-adm-1").initialize()).toBe(false);
    const activeNoIdbB = peerMod.createScannerSession("no-idb-adm-2");
    expect(await activeNoIdbB.initialize()).toBe(true);

    // Stale Tab 1 calling signOutOffline for already-revoked no-idb-adm-1 must not bump generation or disrupt Login 2.
    const beforeGen = storage.getItem(signOutGenerationKey);
    await expect(peerMod.signOutOffline(undefined, "no-idb-adm-1")).resolves.toBeUndefined();
    expect(storage.getItem(signOutGenerationKey)).toBe(beforeGen);
    expect(activeNoIdbB.isCurrent()).toBe(true);
    expect(await activeNoIdbB.verify()).toBe(true);

    // Signing out login 2 preserves login 1's revocation in localStorage.
    await expect(peerMod.signOutOffline(undefined, "no-idb-adm-2")).resolves.toBeUndefined();
    vi.resetModules();
    const peerMod2 = await import("@/components/admin/event-attendance/offline-store");
    expect(await peerMod2.createScannerSession("no-idb-adm-1").initialize()).toBe(false);
    expect(await peerMod2.createScannerSession("no-idb-adm-2").initialize()).toBe(false);
    expect(await peerMod2.createScannerSession("no-idb-adm-3").initialize()).toBe(true);
  });

  it("blocks same-tab reentry while still allowing sign-out when all storage is denied", async () => {
    vi.stubGlobal("indexedDB", undefined);
    vi.stubGlobal("BroadcastChannel", undefined);
    vi.stubGlobal("localStorage", {
      getItem() {
        throw new DOMException("Denied", "SecurityError");
      },
      setItem() {
        throw new DOMException("Denied", "SecurityError");
      },
    });
    vi.stubGlobal("window", new EventTarget());

    await expect(signOutOffline(undefined, "all-denied-adm-1")).resolves.toBeUndefined();
    expect(await createScannerSession("all-denied-adm-1").initialize()).toBe(false);
    expect(await createScannerSession("all-denied-adm-2").initialize()).toBe(true);
  });
});
