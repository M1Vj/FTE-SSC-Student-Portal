import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const secret = "a".repeat(64);
const hash = `scrypt$${"b".repeat(32)}$${"c".repeat(128)}`;
const row = (overrides: Record<string, unknown> = {}) => ({
  id: "11111111-1111-1111-1111-111111111111",
  council_id: "fte-ssc",
  username: "fte-admin",
  email: "admin@example.edu",
  password_hash: hash,
  active: true,
  session_epoch: 1,
  updated_at: "2026-10-05T00:00:00Z",
  ...overrides,
});

function liveEnv() {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("FTE_DATA_MODE", "");
  vi.stubEnv("SUPABASE_URL", "https://board.example.supabase.co");
  vi.stubEnv("SUPABASE_ANON_KEY", "public-test-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-test-key");
  vi.stubEnv("LOCAL_ADMIN_SESSION_SECRET", secret);
  vi.stubEnv("LOCAL_ADMIN_USERNAME", "env-only");
  vi.stubEnv("LOCAL_ADMIN_PASSWORD_HASH", hash);
  vi.stubEnv("LOCAL_ADMIN_ORIGIN", "http://localhost:3002");
}

function response(data: unknown, ok = true) {
  return { ok, json: async () => data } as Response;
}

beforeEach(() => {
  vi.resetModules();
  liveEnv();
  // No test may fall through to the network.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => response([], false)),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("shared primary accounts", () => {
  it("Given hosted rows, When resolving two domains, Then sessions bind to each origin", async () => {
    vi.mocked(fetch).mockResolvedValue(response([row()]));
    const { resolvePrimaryAccounts } = await import("../src/server/admin/primary-accounts");
    const { createAccountSession, verifyAccountSession } = await import(
      "../src/lib/auth/local-auth"
    );
    const [a] = await resolvePrimaryAccounts("https://a.example");
    const [b] = await resolvePrimaryAccounts("https://b.example");
    expect(a?.origin).toBe("https://a.example");
    expect(b?.origin).toBe("https://b.example");
    expect(a?.secure).toBe(true);
    const token = createAccountSession(a!);
    expect(verifyAccountSession(token, [a!])).toBe(a);
    expect(verifyAccountSession(token, [b!])).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(vi.mocked(fetch).mock.calls[0]?.[1]).toMatchObject({
      cache: "no-store",
      redirect: "error",
    });
  });

  it("Given changed password or epoch, When rereading hosted state, Then old tokens fail", async () => {
    vi.mocked(fetch).mockResolvedValue(response([row()]));
    const { resolvePrimaryAccounts } = await import("../src/server/admin/primary-accounts");
    const { createAccountSession, verifyAccountSession } = await import(
      "../src/lib/auth/local-auth"
    );
    const [account] = await resolvePrimaryAccounts("https://a.example");
    const token = createAccountSession(account!);
    for (const change of [
      { session_epoch: 2 },
      { password_hash: `scrypt$${"d".repeat(32)}$${"e".repeat(128)}` },
      { active: false },
    ]) {
      vi.mocked(fetch).mockResolvedValue(response([row(change)]));
      expect(
        verifyAccountSession(token, await resolvePrimaryAccounts("https://a.example")),
      ).toBeNull();
    }
  });

  it("Given disabled identity, Then login refuses it and ownership stays reserved", async () => {
    vi.mocked(fetch).mockResolvedValue(response([row({ active: false })]));
    const { resolvePrimaryAccounts, primaryOwnsIdentifier } = await import(
      "../src/server/admin/primary-accounts"
    );
    expect(await resolvePrimaryAccounts("https://a.example")).toEqual([]);
    expect(await primaryOwnsIdentifier("ADMIN@example.edu")).toBe(true);
    expect(await primaryOwnsIdentifier("fte-admin")).toBe(true);
  });

  it("Given malformed or ambiguous hosted rows, Then authorization and ownership fail closed", async () => {
    const { resolvePrimaryAccounts, primaryOwnsIdentifier } = await import(
      "../src/server/admin/primary-accounts"
    );
    for (const rows of [
      [row(), row({ id: "invalid" })],
      [row(), row({ id: "22222222-2222-2222-2222-222222222222" })],
    ]) {
      vi.mocked(fetch).mockResolvedValue(response(rows));
      expect(await resolvePrimaryAccounts("https://a.example")).toEqual([]);
      expect(await primaryOwnsIdentifier("other@example.edu")).toBeNull();
    }
  });

  it("Given unavailable hosted state, Then env credentials never become a fallback", async () => {
    const { resolvePrimaryAccounts, primaryOwnsIdentifier } = await import(
      "../src/server/admin/primary-accounts"
    );
    expect(await resolvePrimaryAccounts("http://localhost:3002")).toEqual([]);
    expect(await primaryOwnsIdentifier("other@example.edu")).toBeNull();
    vi.mocked(fetch).mockRejectedValue(new Error("synthetic outage"));
    expect(await resolvePrimaryAccounts("https://a.example")).toEqual([]);
  });

  it("Given a primary session, When revoking, Then success requires the atomic RPC row", async () => {
    const { revokePrimaryAccountSessions } = await import("../src/server/admin/primary-accounts");
    vi.mocked(fetch).mockResolvedValue(response([{ session_epoch: 2 }]));
    expect(await revokePrimaryAccountSessions("fte-admin", "https://a.example")).toBe(true);
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining("/rpc/admin_bump_primary_session_epoch"),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ p_council_id: "fte-ssc", p_username: "fte-admin" }),
      }),
    );
    vi.mocked(fetch).mockResolvedValue(response([]));
    expect(await revokePrimaryAccountSessions("fte-admin", "https://a.example")).toBe(false);
    vi.mocked(fetch).mockResolvedValue(response(null, false));
    expect(await revokePrimaryAccountSessions("fte-admin", "https://a.example")).toBe(false);
  });

  it("Given unknown or disabled primary ownership, Then officer invitations stop before writes", async () => {
    const { inviteAdmin } = await import("../src/server/admin/admin-accounts");
    const ctx = { actor: "synthetic-admin", requestId: "primary-ownership" };
    const input = { email: "admin@example.edu", sections: ["dashboard"] };
    let result = await inviteAdmin(input, ctx);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("upstream_error");
    expect(
      vi.mocked(fetch).mock.calls.every(([, init]) => !init?.method || init.method === "GET"),
    ).toBe(true);
    vi.mocked(fetch)
      .mockClear()
      .mockResolvedValue(response([row({ active: false })]));
    result = await inviteAdmin(input, ctx);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("conflict");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("Given ordinary missing configuration, Then fixtures require explicit isolated sandbox", async () => {
    for (const key of [
      "SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_URL",
      "SUPABASE_ANON_KEY",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
    ])
      vi.stubEnv(key, "");
    const { getAdminStore } = await import("../src/server/admin/get-store");
    expect(() => getAdminStore()).toThrow("Database is unavailable");
    vi.stubEnv("FTE_DATA_MODE", "sandbox");
    expect(() => getAdminStore()).not.toThrow();
    vi.stubEnv("NODE_ENV", "production");
    expect(() => getAdminStore()).toThrow("Database is unavailable");
  });
});

describe("serving origin policy", () => {
  it("Given production, Then HTTPS exact origin is required and unsafe hosts reject", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { resolveRequestOrigin, isAllowedRequestOrigin } = await import(
      "../src/lib/auth/request-origin"
    );
    expect(resolveRequestOrigin("board.example")).toBe("https://board.example");
    expect(isAllowedRequestOrigin("https://board.example", "board.example")).toBe(true);
    for (const origin of [
      "http://board.example",
      "https://foreign.example",
      "https://board.example/path",
    ])
      expect(isAllowedRequestOrigin(origin, "board.example")).toBe(false);
    for (const host of [
      "localhost:3002",
      "127.0.0.2",
      "[::1]",
      "[evil]",
      "board.example:65536",
      "user@board.example",
      "board.example/path",
    ])
      expect(resolveRequestOrigin(host)).toBeNull();
  });

  it("Given loopback development, Then origin and officer cookie policy agree", async () => {
    const { resolveRequestOrigin } = await import("../src/lib/auth/request-origin");
    const { officerSessionCookieFlagsForOrigin } = await import("../src/lib/auth/officer-session");
    expect(officerSessionCookieFlagsForOrigin(resolveRequestOrigin("localhost:3002"))).toEqual({
      name: "fte-local-admin",
      secure: false,
    });
    expect(officerSessionCookieFlagsForOrigin(resolveRequestOrigin("preview.example"))).toEqual({
      name: "__Host-fte-local-admin",
      secure: true,
    });
  });
});
