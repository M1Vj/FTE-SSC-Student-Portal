import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Sandbox + sign-in round of the footer stamp tests. Everything
 * here imports dynamically so the per-test module mocks (vi.doMock) never
 * leak into the real admin-accounts path used by the sign-in scenario.
 */

const actionMocks = vi.hoisted(() => ({
  allowedRequestOriginForAccount: vi.fn(() => true),
  clearAccountLoginFailures: vi.fn(),
  trustedClientThrottleKey: vi.fn(() => "test"),
  consumeLoginAttempt: vi.fn(() => true),
  createAccountSession: vi.fn(() => "session-token"),
  isAccountLoginLocked: vi.fn(() => false),
  recordFailedAccountLogin: vi.fn(),
  readAdminAccounts: vi.fn((): readonly unknown[] => []),
  reportUnavailableAdminConfig: vi.fn(),
  revokeAccountSession: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/primary-accounts", () => ({
  resolvePrimaryAccounts: async () => actionMocks.readAdminAccounts(),
  primaryOwnsIdentifier: async () => false,
}));
vi.mock("next/cache", () => ({
  unstable_cache: vi.fn(),
  updateTag: vi.fn(),
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
}));
vi.mock("@/lib/auth/local-auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/local-auth")>();
  return {
    ...actual,
    allowedRequestOriginForAccount: actionMocks.allowedRequestOriginForAccount,
    clearAccountLoginFailures: actionMocks.clearAccountLoginFailures,
    trustedClientThrottleKey: actionMocks.trustedClientThrottleKey,
    consumeLoginAttempt: actionMocks.consumeLoginAttempt,
    createAccountSession: actionMocks.createAccountSession,
    isAccountLoginLocked: actionMocks.isAccountLoginLocked,
    recordFailedAccountLogin: actionMocks.recordFailedAccountLogin,
    readAdminAccounts: actionMocks.readAdminAccounts,
    reportUnavailableAdminConfig: actionMocks.reportUnavailableAdminConfig,
    revokeAccountSession: actionMocks.revokeAccountSession,
  };
});
vi.mock("next/headers", () => ({
  cookies: async () => cookieStore,
  headers: async () => ({
    get: vi.fn((name: string) => {
      if (name === "host") return "localhost:3002";
      if (name === "origin") return "http://localhost:3002";
      return null;
    }),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

const cookieStore = vi.hoisted(() => {
  const sets: { name: string; value: string; options: Record<string, unknown> }[] = [];
  return {
    sets,
    get: vi.fn(() => undefined),
    set: vi.fn((name: string, value: string, options: Record<string, unknown>) => {
      sets.push({ name, value, options });
    }),
  };
});

const auditCtx = { actor: "super-admin@example.test", requestId: "request-stamp" };

async function seededOfficer() {
  const mod = await import("../src/server/admin/admin-accounts");
  process.env.LOCAL_ADMIN_SESSION_SECRET = "c".repeat(64);
  mod.__resetOfficerAccountsForTests();
  mod.__resetOfficerLocksForTests();
  const invited = await mod.inviteAdmin(
    {
      email: "stamper@vsu.edu.ph",
      sections: ["dashboard", "projects"],
    },
    runCtx(),
  );
  if (!invited.ok) throw new Error("seed invite failed");
  const raw = invited.data.setupUrl.split("token=")[1] ?? "";
  const done = await mod.completeSetup(raw, "a-strong-passphrase-12");
  if (!done.ok) throw new Error("seed setup failed");
  const listed = await mod.listAdminAccounts();
  const before = listed[0]?.lastSignInAt ?? null;
  if (!before) throw new Error("completeSetup must stamp lastSignInAt");
  return {
    mod,
    email: "STAMPER@vsu.edu.ph",
    password: "a-strong-passphrase-12",
    before,
  };
}

function runCtx(): { actor: string; requestId: string } {
  return { actor: auditCtx.actor, requestId: `${auditCtx.requestId}-${Date.now()}` };
}

interface SandboxAuditEntry {
  occurredAt: string;
  entityType: string;
  actor: string;
  action: string;
  entityTypeId: string | null;
}

/** Drives sandboxPublicBoardRepository.getPublicSiteActivity with a controllable store. */
async function withSandboxMode({
  audit,
  accounts,
}: {
  audit: SandboxAuditEntry[];
  accounts: {
    lastSignInAt: string | null;
  }[];
}): Promise<{
  lastEditAt: string | null;
  lastAccessAt: string | null;
}> {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("FTE_DATA_MODE", "sandbox");
  vi.doMock("@/server/admin/get-store", () => ({
    getAdminStore: () => ({
      listAudit: async () => audit.map((entry) => ({ ...entry, entityId: entry.entityTypeId })),
    }),
    getWriteCapability: () => ({ mode: "sandbox", reason: "no_supabase" }),
  }));
  vi.doMock("@/server/admin/sandbox-store", () => ({
    SandboxAdminStore: class {
      listAudit = async () => audit.map((entry) => ({ ...entry, entityId: entry.entityTypeId }));
    },
  }));
  vi.doMock("@/server/admin/admin-accounts", () => ({
    listAdminAccounts: async () => accounts,
  }));
  const mod = await import("../src/domain/sandbox-public-board");
  const result = await mod.sandboxPublicBoardRepository.getPublicSiteActivity();
  vi.doUnmock("@/server/admin/admin-accounts");
  vi.doUnmock("@/server/admin/get-store");
  vi.doUnmock("@/server/admin/sandbox-store");
  vi.resetModules();
  vi.unstubAllEnvs();
  return result;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  actionMocks.readAdminAccounts.mockReturnValue([]);
});

beforeEach(() => {
  vi.clearAllMocks();
  cookieStore.sets.length = 0;
});

describe("public site activity (sandbox derivation + officer sign-in)", () => {
  describe("sandbox loader", () => {
    it("derives the edit stamp from the newest public sandbox write", async () => {
      const activity = await withSandboxMode({
        audit: [
          {
            occurredAt: "2026-10-17T02:00:00.000Z",
            entityType: "message",
            actor: "visitor",
            action: "message.status",
            entityTypeId: "m1",
          },
          {
            occurredAt: "2026-10-17T01:30:00.000Z",
            entityType: "project",
            actor: "admin",
            action: "project.visibility",
            entityTypeId: "PROJ-2026-001",
          },
          {
            occurredAt: "2026-10-16T22:00:00.000Z",
            entityType: "expense",
            actor: "admin",
            action: "expense.correct",
            entityTypeId: "EXP-1",
          },
        ],
        accounts: [{ lastSignInAt: null }],
      });
      expect(activity.lastEditAt).toBe("2026-10-17T01:30:00.000Z");
      expect(activity.lastAccessAt).toBe("2026-10-16T23:02:00.000Z"); // fixture fallback
    });

    it("picks the newest officer sign-in and keeps private flows from becoming edits", async () => {
      const activity = await withSandboxMode({
        audit: [
          {
            occurredAt: "2026-10-17T03:00:00.000Z",
            entityType: "admin_settings",
            actor: "admin",
            action: "admin-settings.save",
            entityTypeId: "fte-ssc",
          },
          {
            occurredAt: "2026-10-17T02:30:00.000Z",
            entityType: "site_settings",
            actor: "admin",
            action: "site-settings.save",
            entityTypeId: "fte-ssc",
          },
        ],
        accounts: [
          { lastSignInAt: "2026-10-16T20:00:00.000Z" },
          { lastSignInAt: "2026-10-17T02:10:00.000Z" },
          { lastSignInAt: null },
          { lastSignInAt: "2026-10-16T21:00:00.000Z" },
        ],
      });
      expect(activity.lastEditAt).toBe("2026-10-17T02:30:00.000Z");
      expect(activity.lastAccessAt).toBe("2026-10-17T02:10:00.000Z");
    });

    it("falls back to the reviewed fixture stamps when the store is untouched", async () => {
      const activity = await withSandboxMode({ audit: [], accounts: [] });
      expect(activity).toEqual({
        lastEditAt: "2026-10-16T07:40:00.000Z",
        lastAccessAt: "2026-10-16T23:02:00.000Z",
      });
    });

    it("serves the fixture stamps outside development sandboxes", async () => {
      const { fixturePublicBoardRepository } = await import("../src/domain/public-board-fixture");
      expect(await fixturePublicBoardRepository.getPublicSiteActivity()).toEqual({
        lastEditAt: "2026-10-16T07:40:00.000Z",
        lastAccessAt: "2026-10-16T23:02:00.000Z",
      });
      vi.stubEnv("NODE_ENV", "development");
      const { sandboxPublicBoardRepository } = await import("../src/domain/sandbox-public-board");
      // Development but NOT sandbox capability ("connected" store) must stay fixture.
      const { getWriteCapability } = await import("@/server/admin/get-store");
      vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
      vi.stubEnv("SUPABASE_ANON_KEY", "test-anon");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service");
      expect(getWriteCapability().mode).toBe("live");
      const activity = await sandboxPublicBoardRepository.getPublicSiteActivity();
      expect(activity).toEqual({
        lastEditAt: "2026-10-16T07:40:00.000Z",
        lastAccessAt: "2026-10-16T23:02:00.000Z",
      });
    });
  });

  describe("officer sign-in stamps last access", () => {
    it("writes admin_accounts.last_sign_in_at on every successful officer login", async () => {
      const { mod, email, password, before } = await seededOfficer();
      actionMocks.readAdminAccounts.mockReturnValue([
        {
          username: "e2e-admin",
          email: "e2e-admin@example.invalid",
          secure: false,
        },
      ]);
      const { login } = await import("../app/(site)/(public)/access/actions");
      const form = new FormData();
      form.set("username", email);
      form.set("password", password);
      let target: string | null = null;
      try {
        await login("prev", form);
      } catch (error) {
        target = String(error).replace(/^Error: redirect:/, "");
      }
      expect(target).toBe("/admin");
      // The record is a map write inside the resolved import, so the stamp is
      // durable by the time the action resolves; assert it moved past setup.
      const listed = await mod.listAdminAccounts();
      const after = listed[0]?.lastSignInAt ?? null;
      expect(after).not.toBeNull();
      expect(after !== null && before !== null && after > before).toBe(true);
      expect(cookieStore.sets.some((entry) => entry.name === "fte-local-admin")).toBe(true);
    });

    it("still rejects failed officer passwords without stamping", async () => {
      const { mod, email } = await seededOfficer();
      const listedBefore = await mod.listAdminAccounts();
      const before = listedBefore[0]?.lastSignInAt ?? null;
      actionMocks.readAdminAccounts.mockReturnValue([
        { username: "e2e-admin", email: "e2e-admin@example.invalid", secure: false },
      ]);
      const { login } = await import("../app/(site)/(public)/access/actions");
      const form = new FormData();
      form.set("username", email);
      form.set("password", "wrong-password-12");
      const result = await login("prev", form);
      expect(result).toBe("Sign-in could not be confirmed. Check your details or try again later.");
      const listedAfter = await mod.listAdminAccounts();
      expect(listedAfter[0]?.lastSignInAt).toBe(before);
    });
  });
});
