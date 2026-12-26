import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  live: false,
  audit: vi.fn().mockResolvedValue(undefined),
  hash: vi.fn<() => Promise<string>>(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/get-store", () => ({
  getWriteCapability: () => ({ mode: state.live ? "live" : "sandbox" }),
  getAdminStore: () => ({ appendAudit: state.audit }),
}));
vi.mock("@/lib/supabase/env", () => ({
  getSupabaseEnv: () => ({ url: "https://db.example.invalid" }),
}));
vi.mock("@/lib/supabase/service-role", () => ({ readServiceRoleKey: () => "disposable-test-key" }));
vi.mock("@/server/admin/account-crypto", async (original) => ({
  ...(await original<typeof import("../src/server/admin/account-crypto")>()),
  hashOfficerPassword: state.hash,
}));
import * as accounts from "../src/server/admin/admin-accounts";
import { hashSetupToken } from "../src/server/admin/account-crypto";

const passwordHash = `scrypt$${"a".repeat(32)}$${"b".repeat(128)}`;
const ctx = { actor: "admin@example.invalid", requestId: "setup-test" };
async function invite() {
  const result = await accounts.inviteAdmin(
    { email: "officer@example.invalid", sections: ["dashboard"] },
    ctx,
  );
  if (!result.ok) throw new Error("Fixture invite failed");
  return {
    id: result.data.account.id,
    expectedVersion: result.data.account.version,
    token: new URL(result.data.setupUrl, "http://localhost:3002").searchParams.get("token")!,
  };
}

beforeEach(() => {
  state.live = false;
  state.audit.mockClear();
  state.hash.mockReset().mockResolvedValue(passwordHash);
  vi.stubEnv("LOCAL_ADMIN_SESSION_SECRET", "c".repeat(64));
  accounts.__resetOfficerAccountsForTests();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("sandbox setup claims", () => {
  it.each(["officer@example.invalid", " OFFICER@EXAMPLE.INVALID "])(
    "serializes overlapping first invites including normalized alias %s (#106)",
    async (alias) => {
      const started = Promise.withResolvers<void>();
      const audit = Promise.withResolvers<void>();
      state.audit.mockImplementationOnce(async () => {
        started.resolve();
        await audit.promise;
      });
      const first = accounts.inviteAdmin(
        { email: "officer@example.invalid", sections: ["dashboard"] },
        ctx,
      );
      await started.promise;
      const second = accounts.inviteAdmin({ email: alias, sections: ["dashboard"] }, ctx);
      audit.resolve();
      const results = await Promise.all([first, second]);
      expect(results[1]).toMatchObject({ ok: false, error: { code: "conflict" } });
      if (!results[0].ok) throw new Error("First invite failed");
      expect(await accounts.listAdminAccounts()).toEqual([results[0].data.account]);
      const token = new URL(results[0].data.setupUrl, "http://localhost:3002").searchParams.get(
        "token",
      )!;
      expect((await accounts.peekSetupToken(token)).valid).toBe(true);
      expect(accounts.__pendingSetupClaimsForTests()).toBe(0);
    },
  );

  it("recovers a failed first-invite audit without duplicates or stranded email queues (#106)", async () => {
    state.audit.mockRejectedValueOnce(new Error("synthetic audit failure"));
    const results = await Promise.all([
      accounts.inviteAdmin({ email: "officer@example.invalid", sections: ["dashboard"] }, ctx),
      accounts.inviteAdmin({ email: "OFFICER@example.invalid", sections: ["dashboard"] }, ctx),
    ]);
    expect(results.map((result) => result.ok)).toEqual([false, true]);
    expect(await accounts.listAdminAccounts()).toHaveLength(1);
    expect(accounts.__pendingSetupClaimsForTests()).toBe(0);
  });

  it("keeps one account during an alias burst and refuses duplicate invites after access-off (#106)", async () => {
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        accounts.inviteAdmin(
          {
            email: i % 2 ? "OFFICER@example.invalid" : "officer@example.invalid",
            sections: ["dashboard"],
          },
          ctx,
        ),
      ),
    );
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok && result.error.code === "conflict")).toHaveLength(
      5,
    );
    const rows = await accounts.listAdminAccounts();
    expect(rows).toHaveLength(1);
    expect(rows[0].sessionEpoch).toBe(1);
    expect(
      (
        await accounts.updateAdminAccess(
          rows[0].id,
          { active: false },
          {
            ...ctx,
            expectedVersion: rows[0].version,
            reason: "Turn off the synthetic account access",
          },
        )
      ).ok,
    ).toBe(true);
    const refused = await accounts.inviteAdmin(
      { email: "officer@example.invalid", sections: ["dashboard"] },
      ctx,
    );
    expect(refused).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect((await accounts.listAdminAccounts())[0].active).toBe(false);
    expect(accounts.__pendingSetupClaimsForTests()).toBe(0);
  });

  it("releases completed claim chains", async () => {
    const { token } = await invite();
    expect((await accounts.completeSetup(token, "a-long-test-password")).ok).toBe(true);
    expect(accounts.__pendingSetupClaimsForTests()).toBe(0);
  });

  it("allows one concurrent winner and increments the epoch once", async () => {
    const { id, token } = await invite();
    const results = await Promise.all([
      accounts.completeSetup(token, "a-long-test-password"),
      accounts.completeSetup(token, "another-test-password"),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect((await accounts.loadOfficerAccount(id))?.sessionEpoch).toBe(2);
    expect(accounts.__pendingSetupClaimsForTests()).toBe(0);
  });

  it("cannot reactivate access revoked while password hashing is pending", async () => {
    const { id, token, expectedVersion } = await invite();
    const started = Promise.withResolvers<void>();
    const hash = Promise.withResolvers<string>();
    state.hash.mockImplementationOnce(() => {
      started.resolve();
      return hash.promise;
    });
    const setup = accounts.completeSetup(token, "a-long-test-password");
    await started.promise;
    expect(
      (
        await accounts.updateAdminAccess(
          id,
          { active: false },
          { ...ctx, expectedVersion, reason: "Access revoked during setup" },
        )
      ).ok,
    ).toBe(true);
    hash.resolve(passwordHash);
    expect((await setup).ok).toBe(false);
    expect((await accounts.loadOfficerAccount(id))?.active).toBe(false);
    expect((await accounts.peekSetupToken(token)).valid).toBe(false);
  });
});

describe("live setup RPC boundary (mocked transport)", () => {
  function liveResponse(status: number, rows: unknown, claim?: Record<string, unknown>) {
    state.live = true;
    const token = "disposable-setup-token";
    const row = {
      id: "00000000-0000-4000-8000-000000000001",
      email: "officer@example.invalid",
      council_id: "fte-ssc",
      sections: ["dashboard"],
      active: true,
      session_epoch: 1,
      setup_token_hash: hashSetupToken(token),
      setup_expires_at: new Date(Date.now() + 60000).toISOString(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json([row]))
      .mockResolvedValueOnce(
        Response.json(
          rows === "claimed"
            ? [
                {
                  ...row,
                  password_hash: passwordHash,
                  setup_token_hash: null,
                  setup_expires_at: null,
                  session_epoch: 2,
                  ...claim,
                },
              ]
            : rows,
          { status },
        ),
      );
    vi.stubGlobal("fetch", fetch);
    return { token, fetch };
  }

  it("lets the transaction own the audit instead of appending after commit", async () => {
    const { token, fetch } = liveResponse(200, "claimed");
    expect(await accounts.completeSetup(token, "a-long-test-password")).toMatchObject({
      ok: true,
      data: { email: "officer@example.invalid", sessionToken: expect.stringMatching(/\S/) },
    });
    expect(fetch.mock.calls[1]?.[0]).toBe(
      "https://db.example.invalid/rest/v1/rpc/admin_complete_setup",
    );
    expect(state.audit).not.toHaveBeenCalled();
  });

  it.each([
    { council_id: "other-council" },
    { council_id: undefined },
    { id: "another-id" },
    { officer_id: "another-profile" },
    { email: "different@example.invalid" },
    { active: undefined },
    { active: "true" },
    { active: false },
    { session_epoch: undefined },
    { session_epoch: "2" },
    { session_epoch: 1 },
    { session_epoch: 0 },
    { session_epoch: 2.5 },
    { session_epoch: 3 },
    { password_hash: null },
    { password_hash: passwordHash.replaceAll("b", "c") },
    { setup_token_hash: "still-present" },
    { setup_expires_at: "2099-01-01T00:00:00Z" },
    { setup_token_hash: undefined },
    { setup_expires_at: undefined },
  ])("withholds the session for an unconfirmed setup claim (%#)", async (change) => {
    const { token, fetch } = liveResponse(200, "claimed", change);
    const result = await accounts.completeSetup(token, "a-long-test-password");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1]?.[0]).toBe(
      "https://db.example.invalid/rest/v1/rpc/admin_complete_setup",
    );
    expect(result).toMatchObject({ ok: false, error: { code: "upstream_error" } });
    expect(result).not.toHaveProperty("data");
    expect(state.audit).not.toHaveBeenCalled();
  });

  it("reports database failure as unavailable rather than an expired link", async () => {
    const { token } = liveResponse(500, { message: "disposable failure" });
    const result = await accounts.completeSetup(token, "a-long-test-password");
    expect(result).toMatchObject({ ok: false, error: { code: "upstream_error" } });
  });

  it("rejects a token lost to a concurrent claim", async () => {
    const { token } = liveResponse(200, []);
    const result = await accounts.completeSetup(token, "a-long-test-password");
    expect(result).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(state.audit).not.toHaveBeenCalled();
  });
});
