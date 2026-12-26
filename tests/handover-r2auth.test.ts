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
  origin: "http://localhost:3002",
  attempt: vi.fn(),
  cookie: vi.fn(),
  fetch: vi.fn(),
  password: vi.fn(),
  ctx: { actor: "admin@example.invalid", requestId: "synthetic" },
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3002", origin: state.origin }),
  cookies: async () => ({ set: state.cookie, get: () => undefined }),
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
  consumeLoginAttempt: state.attempt,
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
  state.origin = "http://localhost:3002";
  state.attempt.mockReset().mockReturnValue(true);
  state.cookie.mockReset();
  state.password.mockReset().mockResolvedValue(false);
  vi.stubGlobal("fetch", state.fetch.mockReset());
  accounts.__resetOfficerAccountsForTests();
  accounts.__resetOfficerLocksForTests();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function signIn(identifier: string, password = "synthetic-password") {
  const form = new FormData();
  form.set("username", identifier);
  form.set("password", password);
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

const setupToken = "synthetic-setup-token";
const setupPassword = "synthetic-chosen-password";
const pending = {
  ...row,
  setup_token_hash: hashSetupToken(setupToken),
  setup_expires_at: "2099-01-01T00:00:00Z",
};

function setupForm(confirm = setupPassword) {
  const form = new FormData();
  form.set("token", setupToken);
  form.set("newPassword", setupPassword);
  form.set("confirmPassword", confirm);
  return form;
}

it("charges only matching, same-origin setup attempts and still limits before lookup", async () => {
  state.attempt.mockReturnValue(false);
  expect(await completeSetupAction("", setupForm("different"))).toMatch(/do not match/i);
  state.origin = "https://elsewhere.invalid";
  expect(await completeSetupAction("", setupForm())).toBe(accounts.OFFICER_SETUP_EXPIRED_MESSAGE);
  expect(state.attempt).not.toHaveBeenCalled();
  state.origin = "http://localhost:3002";
  expect(await completeSetupAction("", setupForm())).toMatch(/too many attempts/i);
  expect(state.attempt).toHaveBeenCalledTimes(1);
  expect(state.fetch).not.toHaveBeenCalled();
  expect(state.cookie).not.toHaveBeenCalled();
});

it.each([{ id: " " }, { active: 1 }, { session_epoch: undefined }, { session_epoch: 0 }])(
  "does not submit an indeterminate setup lookup to the claim RPC (%#)",
  async (change) => {
    state.fetch.mockImplementation(async () => Response.json([{ ...pending, ...change }]));
    expect(await accounts.peekSetupToken(setupToken)).toEqual({ valid: false, unavailable: true });
    expect(await completeSetupAction("", setupForm())).toMatch(/unavailable/i);
    expect(state.fetch.mock.calls.map(([, init]) => init.method)).toEqual(["GET", "GET"]);
  },
);

it("keeps a valid inactive account ineligible for setup", async () => {
  state.fetch.mockImplementation(async () => Response.json([{ ...pending, active: false }]));
  expect(await accounts.peekSetupToken(setupToken)).toEqual({ valid: false });
  expect(await completeSetupAction("", setupForm())).toBe(accounts.OFFICER_SETUP_EXPIRED_MESSAGE);
  expect(state.fetch.mock.calls.map(([, init]) => init.method)).toEqual(["GET", "GET"]);
});

it("offers ordinary sign-in first after a lost setup response, even on a consumed link", async () => {
  vi.stubEnv("LOCAL_ADMIN_SESSION_SECRET", "c".repeat(64));
  let savedHash = "";
  state.fetch.mockImplementation(async (url: string, init: RequestInit) => {
    if (init.method === "POST") {
      savedHash = JSON.parse(String(init.body)).p_password_hash;
      throw new Error("synthetic response loss after commit");
    }
    if (!savedHash) return Response.json([pending]);
    if (url.includes("setup_token_hash=")) return Response.json([]);
    return Response.json([{ ...row, session_epoch: 2, password_hash: savedHash }]);
  });
  const render = async () =>
    renderToStaticMarkup(await SetupPage({ searchParams: Promise.resolve({ token: setupToken }) }));
  const form = await render();
  expect(form).toContain("<form");
  expect(form).toMatch(/href="\/access".*sign in.*password you (chose|just chose)/i);
  const message = await completeSetupAction("", setupForm());
  expect(message).toMatch(/unavailable/i);
  expect(message).not.toContain(email);
  expect(state.cookie).not.toHaveBeenCalled();
  expect(savedHash).toBeTruthy();
  const expired = await render();
  expect(expired).not.toMatch(/<form|synthetic-setup-token|@/);
  expect(expired).toMatch(
    /href="\/access".*sign in.*password you (chose|just chose).*ask a council admin/i,
  );
  expect(expired).toBe(await render());
  expect(await completeSetupAction("", setupForm())).toBe(accounts.OFFICER_SETUP_EXPIRED_MESSAGE);
  expect(state.fetch.mock.calls.filter(([, init]) => init.method === "POST")).toHaveLength(1);
  expect(state.cookie).not.toHaveBeenCalled();
  const crypto = await vi.importActual<typeof import("@/server/admin/account-crypto")>(
    "@/server/admin/account-crypto",
  );
  state.password.mockImplementationOnce(crypto.verifyOfficerPassword);
  expect(await accounts.verifyOfficerCredentials(email, setupPassword)).toMatchObject({
    id: row.id,
    sessionEpoch: 2,
  });
  state.password.mockImplementationOnce(crypto.verifyOfficerPassword);
  await expect(signIn(email, setupPassword)).rejects.toThrow("redirect:/admin");
  const [, token] = state.cookie.mock.calls.at(-1)!;
  expect(await accounts.resolveOfficerSession(token)).toMatchObject({
    id: row.id,
    sessionEpoch: 2,
  });
});
