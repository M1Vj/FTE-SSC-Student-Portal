import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAccountSession, type AdminAccount } from "../src/lib/auth/local-auth";

const state = vi.hoisted(() => ({
  accounts: [] as AdminAccount[],
  jar: new Map<string, string>(),
  sets: [] as { name: string; value: string; maxAge: number }[],
  revoke: vi.fn(async () => true),
  warn: vi.fn(),
  origin: "https://board.example",
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "board.example", origin: state.origin }),
  cookies: async () => ({
    get: (name: string) => ({ value: state.jar.get(name) }),
    set: (name: string, value: string, options: { maxAge: number }) =>
      state.sets.push({ name, value, maxAge: options.maxAge }),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/lib/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: state.warn, error: vi.fn() },
}));
vi.mock("@/server/admin/primary-accounts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/admin/primary-accounts")>();
  return {
    ...actual,
    readPrimarySessionSecret: actual.readPrimarySessionSecret,
    resolvePrimaryAccounts: async () => state.accounts,
    revokePrimaryAccountSessions: state.revoke,
  };
});
vi.mock("@/server/admin/data-mode", () => ({ isExplicitSandbox: () => false }));
vi.mock("@/server/admin/admin-accounts", () => ({
  readOfficerSessionCookie: async () => undefined,
  resolveOfficerLogoutSession: async () => ({ status: "invalid" }),
  revokeOfficerSessions: vi.fn(async () => ({ ok: true })),
}));

beforeEach(() => {
  const account: AdminAccount = {
    username: "primary-test",
    email: null,
    passwordHash: `scrypt$${"b".repeat(32)}$${"c".repeat(128)}`,
    secret: "a".repeat(64),
    origin: "https://board.example",
    sessionEpoch: "1",
    secure: true,
    universal: false,
  };
  state.accounts = [account];
  state.jar.clear();
  state.jar.set("__Host-fte-local-admin", createAccountSession(account));
  state.sets.length = 0;
  state.origin = "https://board.example";
  state.warn.mockClear();
  state.revoke.mockReset().mockResolvedValue(true);
});
afterEach(() => vi.unstubAllEnvs());

describe("primary durable sign-out", () => {
  it.each(["false", "throw"])(
    "Given %s durable revocation, Then clears both cookies and reports partial sign-out",
    async (kind) => {
      if (kind === "false") state.revoke.mockResolvedValue(false);
      else state.revoke.mockRejectedValue(new Error("synthetic outage"));
      const { logout } = await import("../app/(site)/(public)/access/actions");
      await expect(logout()).rejects.toThrow("redirect:/access?signout=partial");
      expect(state.revoke).toHaveBeenCalledWith("primary-test", "https://board.example");
      expect(state.sets).toEqual(
        expect.arrayContaining([
          { name: "fte-local-admin", value: "", maxAge: 0 },
          { name: "__Host-fte-local-admin", value: "", maxAge: 0 },
        ]),
      );
    },
  );

  it("Given confirmed durable revocation, Then returns to the public homepage", async () => {
    const { logout } = await import("../app/(site)/(public)/access/actions");
    await expect(logout()).rejects.toThrow("redirect:/");
    expect(state.revoke).toHaveBeenCalledOnce();
  });

  it("Given unavailable primary state and a primary cookie, Then warns without unauthenticated revocation", async () => {
    state.accounts = [];
    const { logout } = await import("../app/(site)/(public)/access/actions");
    await expect(logout()).rejects.toThrow("redirect:/access?signout=partial");
    expect(state.revoke).not.toHaveBeenCalled();
  });

  it("Given malformed cookies, Then clears them and returns quietly", async () => {
    state.accounts = [];
    state.jar.set("__Host-fte-local-admin", "invalid");
    const { logout } = await import("../app/(site)/(public)/access/actions");
    await expect(logout()).rejects.toThrow("redirect:/");
    expect(state.revoke).not.toHaveBeenCalled();
  });

  it("preserves Primary B session and cookies on bound logout mismatch, while revoking on matching admissionId", async () => {
    const { deriveAdminAdmissionId } = await import("@/server/admin/admission");
    const account = state.accounts[0]!;
    const tokenA = createAccountSession(account);
    const tokenB = state.jar.get("__Host-fte-local-admin")!;
    const admA = deriveAdminAdmissionId("primary", account.username, tokenA, account.secret)!;
    const admB = deriveAdminAdmissionId("primary", account.username, tokenB, account.secret)!;
    expect(admA).not.toBe(admB);

    const { logout } = await import("../app/(site)/(public)/access/actions");

    // Stale Primary A mismatch leaves Primary B intact.
    await expect(logout(admA)).rejects.toThrow("redirect:/");
    expect(state.revoke).not.toHaveBeenCalled();
    expect(state.sets).toEqual([]);

    // Malformed bound admissionId leaves Primary B intact.
    await expect(logout("invalid-admission")).rejects.toThrow("redirect:/");
    expect(state.revoke).not.toHaveBeenCalled();
    expect(state.sets).toEqual([]);

    // Matching bound admissionId revokes and clears cookies cleanly.
    await expect(logout(admB)).rejects.toThrow("redirect:/");
    expect(state.revoke).toHaveBeenCalledOnce();
    expect(state.sets).toEqual(
      expect.arrayContaining([
        { name: "fte-local-admin", value: "", maxAge: 0 },
        { name: "__Host-fte-local-admin", value: "", maxAge: 0 },
      ]),
    );

    // No active session on server redirects cleanly without mutating cookies.
    state.jar.clear();
    state.sets.length = 0;
    state.revoke.mockClear();
    await expect(logout(admA)).rejects.toThrow("redirect:/");
    expect(state.revoke).not.toHaveBeenCalled();
    expect(state.sets).toEqual([]);
  });

  it("handles bound primary logout during hosted DB outage according to cryptographic admission ownership", async () => {
    const { deriveAdminAdmissionId } = await import("@/server/admin/admission");
    const account = state.accounts[0]!;
    const tokenA = createAccountSession(account);
    const tokenB = state.jar.get("__Host-fte-local-admin")!;
    const admA = deriveAdminAdmissionId("primary", account.username, tokenA, account.secret)!;
    const admB = deriveAdminAdmissionId("primary", account.username, tokenB, account.secret)!;
    state.accounts = [];

    const { logout } = await import("../app/(site)/(public)/access/actions");

    // (a) Matching admissionId during outage clears cookies, warns, and redirects to partial sign-out.
    vi.stubEnv("LOCAL_ADMIN_SESSION_SECRET", account.secret);
    await expect(logout(admB)).rejects.toThrow("redirect:/access?signout=partial");
    expect(state.revoke).not.toHaveBeenCalled();
    expect(state.warn).toHaveBeenCalledWith("primary_logout_revoke_failed", {
      reason: "accounts_unavailable",
    });
    expect(state.sets).toEqual(
      expect.arrayContaining([
        { name: "fte-local-admin", value: "", maxAge: 0 },
        { name: "__Host-fte-local-admin", value: "", maxAge: 0 },
      ]),
    );

    // (b) Mismatched admissionId (Primary A tab while Primary B cookie active) preserves Primary B cookies.
    state.sets.length = 0;
    state.warn.mockClear();
    await expect(logout(admA)).rejects.toThrow("redirect:/");
    expect(state.revoke).not.toHaveBeenCalled();
    expect(state.warn).not.toHaveBeenCalled();
    expect(state.sets).toEqual([]);

    // Disallowed origin during outage never clears cookies.
    state.origin = "https://evil.example";
    await expect(logout(admB)).rejects.toThrow("redirect:/");
    expect(state.sets).toEqual([]);
    state.origin = "https://board.example";

    // (c) Missing LOCAL_ADMIN_SESSION_SECRET with v2 primary cookie preserves cookies and warns partial.
    vi.stubEnv("LOCAL_ADMIN_SESSION_SECRET", "");
    state.sets.length = 0;
    state.warn.mockClear();
    await expect(logout(admB)).rejects.toThrow("redirect:/access?signout=partial");
    expect(state.revoke).not.toHaveBeenCalled();
    expect(state.sets).toEqual([]);
  });
});
