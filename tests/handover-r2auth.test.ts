import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as accounts from "@/server/admin/admin-accounts";
import { hashSetupToken } from "@/server/admin/account-crypto";
import { completeSetupAction, resendInviteAction } from "@/server/admin/actions/access";
import { login } from "../app/(site)/(public)/access/actions";
import SetupPage from "../app/(site)/(public)/access/setup/page";
import { AccountSetupClient } from "@/components/admin/settings/account-setup-client";

const state = vi.hoisted(() => ({
  live: true,
  fetch: vi.fn(),
  password: vi.fn(),
  ctx: { actor: "admin@example.invalid", requestId: "synthetic" },
}));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3002", origin: "http://localhost:3002" }),
}));
vi.mock("@/server/admin/permissions", () => ({
  getAdminAccess: async () => ({ isSuperAdmin: true }),
}));
vi.mock("@/server/admin/get-store", () => ({
  getWriteCapability: () => ({ mode: state.live ? "live" : "sandbox" }),
  getAdminStore: () => ({ appendAudit: async () => undefined }),
}));
vi.mock("@/server/admin/primary-accounts", () => ({
  primaryOwnsIdentifier: async () => false,
  resolvePrimaryAccounts: async () => [{ username: "primary", origin: "http://localhost:3002" }],
}));
vi.mock("@/lib/auth/local-auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth/local-auth")>()),
  consumeLoginAttempt: () => true,
  verifyAccountCredentials: async () => null,
  isAccountLoginLocked: () => false,
  recordFailedAccountLogin: vi.fn(),
}));
vi.mock("@/server/admin/account-crypto", async (original) => ({
  ...(await original<typeof import("@/server/admin/account-crypto")>()),
  verifyOfficerPassword: state.password,
}));
vi.mock("@/lib/supabase/env", () => ({ getSupabaseEnv: () => ({ url: "https://db.invalid" }) }));
vi.mock("@/lib/supabase/service-role", () => ({ readServiceRoleKey: () => "synthetic" }));

const email = "example@example.invalid";
const stamp = "2026-10-04T00:00:00Z";
const row = {
  id: "account-id",
  email,
  council_id: "fte-ssc",
  sections: ["dashboard"],
  active: true,
  session_epoch: 1,
  created_at: stamp,
  updated_at: stamp,
  version: 3,
  password_hash: null,
};
beforeEach(() => {
  state.live = true;
  state.password.mockReset().mockResolvedValue(false);
  vi.stubGlobal("fetch", state.fetch.mockReset());
  accounts.__resetOfficerAccountsForTests();
  accounts.__resetOfficerLocksForTests();
});
afterEach(() => vi.unstubAllGlobals());

function signIn(identifier: string) {
  const form = new FormData();
  form.set("username", identifier);
  form.set("password", "synthetic-password");
  return login("", form);
}

it("Given unavailable officer reads, when sign-in repeats, then no lock accrues or identity leaks", async () => {
  state.fetch.mockImplementation(async () => Response.json([], { status: 503 }));
  const message = await signIn(email);
  expect(message).toMatch(/try again later/i);
  for (let i = 0; i < 4; i++) expect(await signIn(email)).toBe(message);
  expect(accounts.isOfficerLoginLocked(email)).toBe(false);
  expect(state.password).toHaveBeenCalledTimes(5);
  expect(await signIn("other@example.invalid")).toBe(message);
  expect(await signIn("primary")).toBe(message);
  const syntheticHash = `scrypt$${"a".repeat(32)}$${"b".repeat(128)}`;
  state.fetch.mockResolvedValueOnce(Response.json([{ ...row, password_hash: syntheticHash }]));
  state.password.mockResolvedValueOnce(true);
  expect(await accounts.verifyOfficerCredentials(email, "synthetic-password")).toMatchObject({
    id: row.id,
  });
  state.fetch.mockImplementation(async () => Response.json([]));
  for (let i = 0; i < 4; i++) expect(await signIn(email)).toBe(message);
  state.fetch.mockResolvedValueOnce(Response.json([{ ...row, password_hash: "malformed" }]));
  expect(await signIn(email)).toBe(message);
  expect(accounts.isOfficerLoginLocked(email)).toBe(false);
  expect(await signIn(email)).toBe(message);
  expect(accounts.isOfficerLoginLocked(email)).toBe(true);
});

it.each([
  { status: 503, data: [] },
  { status: 200, data: null },
  { status: 200, data: [{}] },
  {
    status: 200,
    data: [{ ...row, setup_token_hash: "wrong", setup_expires_at: "2099-01-01T00:00:00Z" }],
  },
])(
  "Given an unreadable setup result, then the page and submit allow retry without claiming expiry (%#)",
  async ({ status, data }) => {
    state.fetch.mockImplementation(async () => Response.json(data, { status }));
    const token = "synthetic-link";
    const html = renderToStaticMarkup(
      await SetupPage({ searchParams: Promise.resolve({ token }) }),
    );
    expect(html).toMatch(/try again/i);
    expect(html).not.toMatch(/expired|synthetic-link|@|<form/i);
    const form = new FormData();
    form.set("token", token);
    form.set("newPassword", "synthetic-password");
    form.set("confirmPassword", "synthetic-password");
    expect(await completeSetupAction("", form)).toMatch(/unavailable/i);
    expect(state.fetch.mock.calls.map(([, init]) => init.method)).toEqual(["GET", "GET"]);
    state.fetch.mockResolvedValueOnce(
      Response.json([
        {
          ...row,
          setup_token_hash: hashSetupToken(token),
          setup_expires_at: "2099-01-01T00:00:00Z",
        },
      ]),
    );
    expect(await accounts.peekSetupToken(token)).toEqual({ valid: true });
  },
);

it("Given a missing token, then the public page gives the generic expiry notice", async () => {
  state.fetch.mockResolvedValueOnce(Response.json([]));
  const html = renderToStaticMarkup(
    await SetupPage({ searchParams: Promise.resolve({ token: "unused" }) }),
  );
  expect(html).toContain(accounts.OFFICER_SETUP_EXPIRED_MESSAGE);
});

it("Given a new security version under the same timestamp, then stale edits, revocations and resends fail", async () => {
  state.fetch.mockImplementation(async () => Response.json([{ ...row, version: 4 }]));
  const reviewed = { ...state.ctx, expectedVersion: 3, reason: "End of term." };
  const edits: accounts.UpdateAdminAccessInput[] = [
    { active: false },
    { sections: ["dashboard", "records"] },
  ];
  for (const patch of edits) {
    expect(await accounts.updateAdminAccess(row.id, patch, reviewed)).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
  }
  expect(await accounts.resendInvite(row.id, reviewed)).toMatchObject({
    ok: false,
    error: { code: "conflict" },
  });
  expect(state.fetch.mock.calls.map(([, init]) => init.method)).toEqual(["GET", "GET", "GET"]);
});

it("Given a telemetry-only timestamp change, then revocation still uses the reviewed security version", async () => {
  const changed = {
    ...row,
    updated_at: "2026-10-04T00:01:00Z",
    last_sign_in_at: "2026-10-04T00:01:00Z",
  };
  state.fetch
    .mockResolvedValueOnce(Response.json([changed]))
    .mockResolvedValueOnce(
      Response.json([{ ...changed, active: false, version: 4, session_epoch: 2 }]),
    );
  const result = await accounts.updateAdminAccess(
    row.id,
    { active: false },
    {
      ...state.ctx,
      expectedVersion: row.version,
      reason: "End of term.",
    },
  );
  expect(result).toMatchObject({ ok: true, data: { active: false, version: 4 } });
  expect(JSON.parse(state.fetch.mock.calls[1][1].body).p_expected_version).toBe(row.version);
});

it("Given sign-in telemetry, when revoking and re-enabling an unclaimed account, then it still needs a new link", async () => {
  state.live = false;
  const invite = await accounts.inviteAdmin({ email, sections: ["dashboard"] }, state.ctx);
  if (!invite.ok) throw Error("Fixture invite failed");
  const account = invite.data.account;
  await accounts.recordOfficerSignIn(account.id);
  const off = await accounts.updateAdminAccess(
    account.id,
    { active: false },
    {
      ...state.ctx,
      expectedVersion: account.version,
      reason: "End of term.",
    },
  );
  if (!off.ok) throw Error("Revocation failed after telemetry");
  const on = await accounts.updateAdminAccess(
    account.id,
    { active: true },
    {
      ...state.ctx,
      expectedVersion: off.data.version,
    },
  );
  if (!on.ok) throw Error("Reactivation failed");
  expect(on.data).toMatchObject({
    state: "setup_required",
    inviteExpiresAt: null,
    version: account.version + 2,
  });
  expect(await accounts.peekSetupToken(invite.data.setupUrl.split("=")[1])).toEqual({
    valid: false,
  });
  const html = renderToStaticMarkup(
    createElement(AccountSetupClient, {
      initialAccounts: [on.data],
      refreshAccounts: accounts.listAdminAccounts,
    }),
  );
  expect(html).toContain("Password setup required");
  expect(html).not.toContain("Access enabled — no outstanding setup link");
});

it("Given stale or malformed form versions, then no resend is attempted", async () => {
  const form = new FormData();
  form.set("id", row.id);
  for (const version of ["", "-1", "0", "01", "1e1", "9007199254740992", stamp]) {
    form.set("expectedVersion", version);
    expect((await resendInviteAction(null, form)).ok).toBe(false);
  }
  expect(state.fetch).not.toHaveBeenCalled();
});
