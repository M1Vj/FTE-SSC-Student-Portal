import { scryptSync } from "node:crypto";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mockServer = vi.hoisted(() => ({
  host: "board.synthetic.invalid" as string | null,
  origin: "https://board.synthetic.invalid" as string | null,
  cookies: new Map<string, string>(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({
  connection: async () => undefined,
  NextResponse: {
    json(body: unknown, init: { status?: number; headers?: Record<string, string> } = {}) {
      return new Response(JSON.stringify(body), {
        status: init.status ?? 200,
        headers: { "content-type": "application/json", ...(init.headers ?? {}) },
      });
    },
  },
}));
vi.mock("next/headers", () => ({
  headers: async () => ({
    get(name: string) {
      const lower = name.toLowerCase();
      if (lower === "host") return mockServer.host;
      if (lower === "origin") return mockServer.origin;
      return null;
    },
  }),
  cookies: async () => ({
    get(name: string) {
      const value = mockServer.cookies.get(name);
      return value === undefined ? undefined : { name, value };
    },
    set(name: string, value: string, options?: { maxAge?: number }) {
      if (options?.maxAge === 0) mockServer.cookies.delete(name);
      else mockServer.cookies.set(name, value);
    },
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    const err = new Error(`redirect:${url}`) as Error & { digest?: string };
    err.digest = `NEXT_REDIRECT;replace;${url};307;`;
    throw err;
  },
  notFound: () => {
    throw new Error("not-found");
  },
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));
vi.mock("@/components/public/access-entry", () => ({
  AccessEntry: ({ emailConfigured }: { emailConfigured?: boolean }) => ({
    kind: "access-entry",
    emailConfigured,
  }),
}));
vi.mock("@/components/public/login-route-bridge", () => ({
  AccessCompatibilityBridge: () => null,
}));
vi.mock("@/components/admin/admin-shell", () => ({
  AdminShell: () => null,
}));
vi.mock("@/components/admin/settings/lists-context", () => ({
  ListsProvider: ({ children }: { children?: ReactNode }) => children ?? null,
}));
vi.mock("@/components/public/route-pending-overlay", () => ({
  RoutePendingIndicator: () => null,
}));
vi.mock("@/server/admin/actions/trash", () => ({
  listTrash: async () => [],
}));
vi.mock("@/domain/repository", () => ({
  fixtureRepository: { getOrg: async () => ({ period: "Synthetic Term" }) },
}));
vi.mock("@/domain/supabase-board-repository", () => ({
  getSiteSettings: async () => ({ boardTitle: "Synthetic Board" }),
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

import {
  IDLE_SECONDS,
  SECURE_SESSION_COOKIE,
  SESSION_COOKIE,
  createAccountSession,
  readAdminAccounts,
  revokeAccountSession,
  verifyAccountSession,
  type AdminAccount,
} from "@/lib/auth/local-auth";
import { signOfficerSession } from "@/lib/auth/officer-session";
import { hasAdminSession, requireAdmin } from "@/lib/auth/require-admin";
import { __resetOfficerAccountsForTests } from "@/server/admin/admin-accounts";
import { readAdminAdmissionId } from "@/server/admin/admission";
import { getAdminAccess } from "@/server/admin/permissions";
import AccessPage from "../app/(site)/(access)/access/page";
import AdminLayout from "../app/(admin)/admin/layout";
import { login } from "../app/(site)/(public)/access/actions";
import { GET as getSiteSettingsRoute } from "../app/api/admin/site-settings/route";

const SYNTHETIC_SECRET = "a".repeat(64);
const SYNTHETIC_PASSWORD = "synthetic-reauth-passphrase";
const SYNTHETIC_SALT = "1".repeat(32);
const SYNTHETIC_PASSWORD_HASH = `scrypt$${SYNTHETIC_SALT}$${scryptSync(
  SYNTHETIC_PASSWORD,
  Buffer.from(SYNTHETIC_SALT, "hex"),
  64,
).toString("hex")}`;
const SYNTHETIC_PRIMARY_ID = "11111111-1111-4111-8111-111111111111";
const SYNTHETIC_OFFICER_ID = "22222222-2222-4222-8222-222222222222";
const SYNTHETIC_LIVE_ORIGIN = "https://board.synthetic.invalid";

const savedEnv: Record<string, string | undefined> = {};
function setEnv(values: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(values)) {
    if (!(k in savedEnv)) savedEnv[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

function setupLiveProductionEnv() {
  setEnv({
    NODE_ENV: "production",
    FTE_DATA_MODE: undefined,
    NEXT_PUBLIC_SUPABASE_URL: "https://supabase.synthetic.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "synthetic-service-role-key",
    LOCAL_ADMIN_SESSION_SECRET: SYNTHETIC_SECRET,
    NEXT_PUBLIC_SITE_URL: SYNTHETIC_LIVE_ORIGIN,
    LOCAL_ADMIN_USERNAME: undefined,
    LOCAL_ADMIN_EMAIL: undefined,
    LOCAL_ADMIN_PASSWORD_HASH: undefined,
    LOCAL_ADMIN_ORIGIN: undefined,
    LOCAL_ADMIN_UNIVERSAL_USERNAME: undefined,
    LOCAL_ADMIN_UNIVERSAL_PASSWORD_HASH: undefined,
  });
}

function setupSandboxEnv(extra: Record<string, string | undefined> = {}) {
  setEnv({
    NODE_ENV: "test",
    FTE_DATA_MODE: undefined,
    NEXT_PUBLIC_SUPABASE_URL: undefined,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: undefined,
    SUPABASE_SERVICE_ROLE_KEY: undefined,
    SUPABASE_URL: undefined,
    SUPABASE_ANON_KEY: undefined,
    LOCAL_ADMIN_USERNAME: "synthetic-primary",
    LOCAL_ADMIN_EMAIL: "primary@synthetic.invalid",
    LOCAL_ADMIN_PASSWORD_HASH: SYNTHETIC_PASSWORD_HASH,
    LOCAL_ADMIN_SESSION_SECRET: SYNTHETIC_SECRET,
    LOCAL_ADMIN_ORIGIN: "http://localhost:3002",
    LOCAL_ADMIN_UNIVERSAL_USERNAME: undefined,
    LOCAL_ADMIN_UNIVERSAL_PASSWORD_HASH: undefined,
    ...extra,
  });
}

function livePrimaryAccount(origin = SYNTHETIC_LIVE_ORIGIN, sessionEpoch = "1"): AdminAccount {
  return {
    primaryId: SYNTHETIC_PRIMARY_ID,
    username: "synth-primary",
    email: "primary@synthetic.invalid",
    sessionEpoch,
    passwordHash: SYNTHETIC_PASSWORD_HASH,
    secret: SYNTHETIC_SECRET,
    origin,
    secure: origin.startsWith("https://"),
    universal: false,
  };
}

function stubLiveFetch(
  options: { primaryActive?: boolean; primaryEpoch?: number; officerActive?: boolean } = {},
) {
  const counts = { primary: 0, officer: 0 };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL) => {
      const target = String(url);
      if (target.includes("admin_primary_accounts")) {
        counts.primary += 1;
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
              active: options.primaryActive ?? true,
              session_epoch: options.primaryEpoch ?? 1,
              updated_at: "2026-12-01T00:00:00.000Z",
            },
          ],
        };
      }
      if (target.includes("admin_accounts")) {
        counts.officer += 1;
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: SYNTHETIC_OFFICER_ID,
              council_id: "fte-ssc",
              email: "officer@synthetic.invalid",
              sections: ["dashboard", "event-attendance"],
              active: options.officerActive ?? true,
              session_epoch: 1,
              created_at: "2026-12-01T00:00:00.000Z",
              updated_at: "2026-12-01T00:00:00.000Z",
            },
          ],
        };
      }
      return { ok: false, status: 503, json: async () => ({ error: "unexpected" }) };
    }),
  );
  return counts;
}

afterEach(() => {
  vi.unstubAllGlobals();
  mockServer.cookies.clear();
  mockServer.host = "board.synthetic.invalid";
  mockServer.origin = SYNTHETIC_LIVE_ORIGIN;
  __resetOfficerAccountsForTests();
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
    delete savedEnv[k];
  }
});

describe("consistent primary-session ambiguity rejection across /access and /admin", () => {
  it("rejects dual-cookie ambiguity in production HTTPS without redirecting /access -> /admin, keeps /access usable for reauthentication, and restores healthy expected-cookie authorization", async () => {
    setupLiveProductionEnv();
    const counts = stubLiveFetch();
    const account = livePrimaryAccount();
    const token = createAccountSession(account);

    mockServer.host = "board.synthetic.invalid";
    mockServer.origin = SYNTHETIC_LIVE_ORIGIN;
    mockServer.cookies.set(SECURE_SESSION_COOKIE, token);

    for (const alternate of ["nonempty-stale-plain", " ", createAccountSession(account)]) {
      counts.primary = 0;
      mockServer.cookies.set(SESSION_COOKIE, alternate);

      expect(await hasAdminSession()).toBe(false);
      await expect(requireAdmin()).rejects.toThrow("redirect:/access");
      const accessEl = await AccessPage({ searchParams: Promise.resolve({}) });
      expect(accessEl.props.className).toBe("public-access-page");
      await expect(getAdminAccess()).rejects.toThrow("redirect:/access");
      await expect(AdminLayout({ children: null })).rejects.toThrow("redirect:/access");
      expect((await getSiteSettingsRoute()).status).toBe(401);
      // Dual-cookie ambiguity rejects before any primary DB lookup.
      expect(counts.primary).toBe(0);
    }

    // Reauthentication on /access clears both cookies and issues only the expected cookie.
    const form = new FormData();
    form.set("username", "synth-primary");
    form.set("password", SYNTHETIC_PASSWORD);
    await expect(login("", form)).rejects.toThrow("redirect:/admin");
    expect(mockServer.cookies.has(SESSION_COOKIE)).toBe(false);
    expect(mockServer.cookies.get(SECURE_SESSION_COOKIE)).toBeTruthy();

    // After reauthentication, /access redirects to /admin and /admin authorizes cleanly in one lookup each.
    counts.primary = 0;
    await expect(AccessPage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      "redirect:/admin",
    );
    expect(counts.primary).toBe(1);

    counts.primary = 0;
    const access = await getAdminAccess();
    expect(counts.primary).toBe(1);
    expect(access.isSuperAdmin).toBe(true);
    expect(access.accountId).toBe("primary:synth-primary");
    const admissionId = readAdminAdmissionId(access);
    expect(admissionId).toMatch(/^[a-f0-9]{64}$/);

    counts.primary = 0;
    const layoutEl = await AdminLayout({ children: null });
    expect(counts.primary).toBe(1);
    expect(layoutEl.props.admissionId).toBe(admissionId);

    counts.primary = 0;
    expect((await getSiteSettingsRoute()).status).toBe(200);
    expect(counts.primary).toBe(1);

    // An empty-string cleared alternate cookie is not treated as dual-cookie ambiguity.
    mockServer.cookies.set(SESSION_COOKIE, "");
    expect(await hasAdminSession()).toBe(true);
    expect((await getAdminAccess()).accountId).toBe("primary:synth-primary");
  });

  it("rejects dual-cookie ambiguity in sandbox loopback, keeps /access usable, and restores healthy expected-cookie redirect and authorization", async () => {
    setupSandboxEnv();
    const [account] = readAdminAccounts();
    const token = createAccountSession(account!);

    mockServer.host = "localhost:3002";
    mockServer.origin = "http://localhost:3002";
    mockServer.cookies.set(SESSION_COOKIE, token);
    mockServer.cookies.set(SECURE_SESSION_COOKIE, "nonempty-stale-secure");

    expect(await hasAdminSession()).toBe(false);
    await expect(requireAdmin()).rejects.toThrow("redirect:/access");
    const accessEl = await AccessPage({ searchParams: Promise.resolve({}) });
    expect(accessEl.props.className).toBe("public-access-page");
    await expect(getAdminAccess()).rejects.toThrow("redirect:/access");
    await expect(AdminLayout({ children: null })).rejects.toThrow("redirect:/access");

    // Removing the alternate cookie restores healthy /access -> /admin flow.
    mockServer.cookies.delete(SECURE_SESSION_COOKIE);
    expect(await hasAdminSession()).toBe(true);
    await expect(AccessPage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      "redirect:/admin",
    );
    const access = await getAdminAccess();
    expect(access.isSuperAdmin).toBe(true);
    expect(access.accountId).toBe("env:synthetic-primary");
    expect(readAdminAdmissionId(access)).toMatch(/^[a-f0-9]{64}$/);
  });

  it("rejects alternate-cookie-only sessions in both production HTTPS and sandbox loopback", async () => {
    // Production HTTPS: valid token only in plain cookie (alternate), expected __Host- cookie absent.
    setupLiveProductionEnv();
    stubLiveFetch();
    const prodToken = createAccountSession(livePrimaryAccount());
    mockServer.host = "board.synthetic.invalid";
    mockServer.cookies.set(SESSION_COOKIE, prodToken);

    expect(await hasAdminSession()).toBe(false);
    const prodAccessEl = await AccessPage({ searchParams: Promise.resolve({}) });
    expect(prodAccessEl.props.className).toBe("public-access-page");
    await expect(getAdminAccess()).rejects.toThrow("redirect:/access");
    await expect(AdminLayout({ children: null })).rejects.toThrow("redirect:/access");
    expect((await getSiteSettingsRoute()).status).toBe(401);

    // Sandbox loopback: valid token only in __Host- cookie (alternate), expected plain cookie absent.
    mockServer.cookies.clear();
    setupSandboxEnv();
    const [sandboxAccount] = readAdminAccounts();
    const sandboxToken = createAccountSession(sandboxAccount!);
    mockServer.host = "localhost:3002";
    mockServer.cookies.set(SECURE_SESSION_COOKIE, sandboxToken);

    expect(await hasAdminSession()).toBe(false);
    const sandboxAccessEl = await AccessPage({ searchParams: Promise.resolve({}) });
    expect(sandboxAccessEl.props.className).toBe("public-access-page");
    await expect(getAdminAccess()).rejects.toThrow("redirect:/access");
  });

  it("preserves origin checks, loopback aliases, universal sandbox account, and revocation across both guards", async () => {
    // Production: token signed for another origin fails consistently; loopback/malformed host skips DB.
    setupLiveProductionEnv();
    const counts = stubLiveFetch();
    const foreignToken = createAccountSession(
      livePrimaryAccount("https://other.synthetic.invalid"),
    );
    mockServer.host = "board.synthetic.invalid";
    mockServer.cookies.set(SECURE_SESSION_COOKIE, foreignToken);

    expect(await hasAdminSession()).toBe(false);
    expect((await AccessPage({ searchParams: Promise.resolve({}) })).props.className).toBe(
      "public-access-page",
    );
    await expect(getAdminAccess()).rejects.toThrow("redirect:/access");

    counts.primary = 0;
    const validProdToken = createAccountSession(livePrimaryAccount());
    mockServer.cookies.set(SECURE_SESSION_COOKIE, validProdToken);
    for (const badHost of ["localhost:3002", "user@board.synthetic.invalid", "[evil]"]) {
      mockServer.host = badHost;
      expect(await hasAdminSession()).toBe(false);
      await expect(getAdminAccess()).rejects.toThrow("redirect:/access");
    }
    expect(counts.primary).toBe(0);

    // Durable epoch revocation rejects consistently.
    mockServer.host = "board.synthetic.invalid";
    stubLiveFetch({ primaryEpoch: 2 });
    expect(await hasAdminSession()).toBe(false);
    expect((await AccessPage({ searchParams: Promise.resolve({}) })).props.className).toBe(
      "public-access-page",
    );
    await expect(getAdminAccess()).rejects.toThrow("redirect:/access");

    // Sandbox: wrong port rejects, 127.0.0.1 loopback alias and universal any-port loopback stay allowed,
    // and in-memory revocation rejects consistently.
    mockServer.cookies.clear();
    setupSandboxEnv({
      LOCAL_ADMIN_UNIVERSAL_USERNAME: "universal-synth",
      LOCAL_ADMIN_UNIVERSAL_PASSWORD_HASH: SYNTHETIC_PASSWORD_HASH,
    });
    const accounts = readAdminAccounts();
    const primary = accounts.find((a) => !a.universal)!;
    const universal = accounts.find((a) => a.universal)!;
    const primaryToken = createAccountSession(primary);
    const universalToken = createAccountSession(universal);

    mockServer.cookies.set(SESSION_COOKIE, primaryToken);
    mockServer.host = "localhost:3999";
    expect(await hasAdminSession()).toBe(false);
    await expect(getAdminAccess()).rejects.toThrow("redirect:/access");

    mockServer.host = "127.0.0.1:3002";
    expect(await hasAdminSession()).toBe(true);
    expect((await getAdminAccess()).accountId).toBe("env:synthetic-primary");

    mockServer.cookies.set(SESSION_COOKIE, universalToken);
    mockServer.host = "localhost:3107";
    expect(await hasAdminSession()).toBe(true);
    expect((await getAdminAccess()).accountId).toBe("env:universal-synth");

    revokeAccountSession(universalToken, accounts);
    expect(await hasAdminSession()).toBe(false);
    expect((await AccessPage({ searchParams: Promise.resolve({}) })).props.className).toBe(
      "public-access-page",
    );
    await expect(getAdminAccess()).rejects.toThrow("redirect:/access");
  });

  it("records idle activity only on verified primary resolution and never on dual-cookie rejection", async () => {
    setupLiveProductionEnv();
    const counts = stubLiveFetch();
    const account = livePrimaryAccount();
    const now = Math.floor(Date.now() / 1000);
    const issued = now - IDLE_SECONDS + 5;
    const checkAfterIdle = issued + IDLE_SECONDS + 1;

    const rejectedToken = createAccountSession(account, issued);
    const hasAdminToken = createAccountSession(account, issued);
    const accessToken = createAccountSession(account, issued);

    mockServer.host = "board.synthetic.invalid";

    // Dual-cookie rejection must NOT record activity or extend idle expiry.
    mockServer.cookies.set(SECURE_SESSION_COOKIE, rejectedToken);
    mockServer.cookies.set(SESSION_COOKIE, "stale-alt");
    expect(await hasAdminSession()).toBe(false);
    expect(verifyAccountSession(rejectedToken, [account], checkAfterIdle)).toBeNull();
    expect(counts.primary).toBe(0);

    // Verified hasAdminSession() records activity once and extends the idle window.
    mockServer.cookies.clear();
    mockServer.cookies.set(SECURE_SESSION_COOKIE, hasAdminToken);
    counts.primary = 0;
    expect(await hasAdminSession()).toBe(true);
    expect(counts.primary).toBe(1);
    expect(verifyAccountSession(hasAdminToken, [account], checkAfterIdle)).toBe(account);

    // Verified getAdminAccess() performs one lookup and records activity once.
    mockServer.cookies.set(SECURE_SESSION_COOKIE, accessToken);
    counts.primary = 0;
    const access = await getAdminAccess();
    expect(counts.primary).toBe(1);
    expect(readAdminAdmissionId(access)).toMatch(/^[a-f0-9]{64}$/);
    expect(verifyAccountSession(accessToken, [account], checkAfterIdle)).toBe(account);
  });

  it("keeps officer sessions consistent across /access and /admin with zero primary DB lookups", async () => {
    setupLiveProductionEnv();
    const counts = stubLiveFetch();
    const officerToken = signOfficerSession(SYNTHETIC_OFFICER_ID, 1, SYNTHETIC_SECRET);

    mockServer.host = "board.synthetic.invalid";

    // Healthy expected officer cookie: hasAdminSession skips primary lookup; /access redirects to /admin.
    mockServer.cookies.set(SECURE_SESSION_COOKIE, officerToken);
    expect(await hasAdminSession()).toBe(false);
    expect(counts.primary).toBe(0);
    expect(counts.officer).toBe(0);

    await expect(AccessPage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      "redirect:/admin",
    );
    expect(counts.primary).toBe(0);
    expect(counts.officer).toBe(1);

    counts.officer = 0;
    const access = await getAdminAccess();
    expect(counts.primary).toBe(0);
    expect(counts.officer).toBe(1);
    expect(access.isSuperAdmin).toBe(false);
    expect(access.accountId).toBe(`officer:${SYNTHETIC_OFFICER_ID}`);
    expect(readAdminAdmissionId(access)).toMatch(/^[a-f0-9]{64}$/);

    // Dual cookies with officer token reject consistently on both /access and /admin.
    counts.primary = 0;
    counts.officer = 0;
    mockServer.cookies.set(SESSION_COOKIE, "nonempty-alt");
    expect(await hasAdminSession()).toBe(false);
    expect((await AccessPage({ searchParams: Promise.resolve({}) })).props.className).toBe(
      "public-access-page",
    );
    await expect(getAdminAccess()).rejects.toThrow("redirect:/access");
    expect(counts.primary).toBe(0);
    expect(counts.officer).toBe(0);

    // Alternate-only officer cookie rejects consistently on both /access and /admin.
    mockServer.cookies.clear();
    mockServer.cookies.set(SESSION_COOKIE, officerToken);
    expect(await hasAdminSession()).toBe(false);
    expect((await AccessPage({ searchParams: Promise.resolve({}) })).props.className).toBe(
      "public-access-page",
    );
    await expect(getAdminAccess()).rejects.toThrow("redirect:/access");
    expect(counts.primary).toBe(0);
    expect(counts.officer).toBe(0);
  });
});
