import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as accounts from "@/server/admin/admin-accounts";
import { resendInviteAction, updateAdminAccessAction } from "@/server/admin/actions/access";

const fixture = vi.hoisted(() => ({
  live: false,
  headers: new Headers(),
  mail: vi.fn(),
  audit: vi.fn(),
  ctx: { actor: "admin@example.invalid", requestId: "synthetic-access" },
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => fixture.headers }));
vi.mock("@/server/admin/permissions", () => ({
  getAdminAccess: async () => ({ isSuperAdmin: true }),
}));
vi.mock("@/server/admin/guard", () => ({
  guardMutation: async () => ({ ok: true, data: fixture.ctx }),
}));
vi.mock("@/server/admin/get-store", () => ({
  getWriteCapability: () => ({ mode: fixture.live ? "live" : "sandbox" }),
  getAdminStore: () => ({ appendAudit: fixture.audit }),
}));
vi.mock("@/server/admin/primary-accounts", () => ({ primaryOwnsIdentifier: async () => false }));
vi.mock("@/lib/supabase/env", () => ({ getSupabaseEnv: () => ({ url: "https://db.invalid" }) }));
vi.mock("@/lib/supabase/service-role", () => ({ readServiceRoleKey: () => "synthetic" }));
vi.mock("@/server/admin/email", () => ({
  getEmailSettings: async () => ({ keyConfigured: true }),
  sendEmail: fixture.mail,
}));

const stamp = "2026-09-01T00:00:00.123456+00:00";
const input = { email: "officer@example.invalid", sections: ["dashboard"] };
const row = {
  ...input,
  id: "account-id",
  council_id: "fte-ssc",
  created_at: stamp,
  updated_at: stamp,
  session_epoch: 2,
  version: 4,
  active: true,
};
const conflict = { ok: false, error: { code: "conflict" } };
const fetchMock = vi.fn();
beforeEach(() => {
  fixture.live = false;
  fixture.audit.mockClear();
  fixture.mail.mockReset().mockResolvedValue({ ok: true, data: { testMode: false } });
  fixture.headers = new Headers({
    host: "portal.example.invalid",
    origin: "https://portal.example.invalid",
    "x-forwarded-host": "ignored.invalid",
  });
  vi.stubGlobal("fetch", fetchMock.mockReset());
  accounts.__resetOfficerAccountsForTests();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function invite() {
  const result = await accounts.inviteAdmin(input, fixture.ctx);
  if (!result.ok) throw Error("Synthetic invitation failed");
  return result.data.account;
}

it("Given a frozen clock, when two saves use one version, then only the first can change access or rotate the link", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(stamp));
  const account = await invite();
  const form = new FormData();
  form.set("id", account.id);
  form.set("expectedVersion", String(account.version));
  form.set("sections", "dashboard,records");
  const saved = await updateAdminAccessAction(null, form);
  expect(saved.ok).toBe(true);
  if (!saved.ok) return;
  expect(saved.data.version).not.toBe(account.version);
  form.set("sections", "dashboard");
  expect(await updateAdminAccessAction(null, form)).toMatchObject(conflict);
  form.delete("sections");
  expect(await resendInviteAction(null, form)).toMatchObject(conflict);
  form.set("expectedVersion", String(saved.data.version));
  expect((await resendInviteAction(null, form)).ok).toBe(true);
  expect(await resendInviteAction(null, form)).toMatchObject(conflict);
  expect(fixture.audit).toHaveBeenCalledTimes(3);
});

it("Given no reviewed version, then both the actions and the store refuse writes", async () => {
  const account = await invite();
  const form = new FormData();
  form.set("id", account.id);
  expect((await resendInviteAction(null, form)).ok).toBe(false);
  form.set("sections", "dashboard,records");
  expect((await updateAdminAccessAction(null, form)).ok).toBe(false);
  expect((await accounts.resendInvite(account.id, fixture.ctx)).ok).toBe(false);
  const off = await accounts.updateAdminAccess(
    account.id,
    { active: false },
    {
      ...fixture.ctx,
      reason: "End of term.",
    },
  );
  expect(off.ok).toBe(false);
  expect(await accounts.listAdminAccounts()).toEqual([account]);
});

it("Given overlapping sandbox writes, then revocation still clears the replacement link", async () => {
  const account = await invite();
  const ctx = { ...fixture.ctx, expectedVersion: account.version, reason: "End of term." };
  const [resent, revoked] = await Promise.all([
    accounts.resendInvite(account.id, ctx),
    accounts.updateAdminAccess(account.id, { active: false }, ctx),
  ]);
  expect(resent.ok).toBe(true);
  expect(revoked).toMatchObject({ ok: true, data: { active: false, inviteExpiresAt: null } });
  if (resent.ok) {
    const token = resent.data.setupUrl.split("token=")[1];
    expect((await accounts.peekSetupToken(token)).valid).toBe(false);
  }
});

it("Given a rejected write, then only a reviewed revocation retries and it preserves the winner's sections", async () => {
  fixture.live = true;
  const winner = {
    ...row,
    sections: ["dashboard", "records"],
    version: 5,
    updated_at: "2026-09-01T00:00:01Z",
  };
  const ctx = { ...fixture.ctx, expectedVersion: row.version, reason: "End of term." };
  for (const active of [true, false]) {
    fetchMock
      .mockReset()
      .mockResolvedValueOnce(Response.json([row]))
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json([winner]))
      .mockResolvedValueOnce(
        Response.json([
          {
            ...winner,
            version: 6,
            session_epoch: 3,
            active: false,
            updated_at: "2026-09-01T00:00:02Z",
          },
        ]),
      );
    const result = await accounts.updateAdminAccess(
      row.id,
      { active, sections: ["dashboard", "meetings"] },
      ctx,
    );
    if (active) {
      expect(result).toMatchObject(conflict);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } else {
      expect(result.ok).toBe(true);
      expect(JSON.parse(fetchMock.mock.calls[3][1].body)).toMatchObject({
        p_expected_version: 5,
        p_account: {
          active: false,
          sections: winner.sections,
          setup_token_hash: null,
          setup_expires_at: null,
        },
      });
    }
  }
});

it("Given a stale revocation or absent database generation, then no RPC is attempted", async () => {
  fixture.live = true;
  for (const current of [
    { ...row, version: row.version + 1 },
    { ...row, version: undefined },
  ]) {
    fetchMock.mockReset().mockResolvedValueOnce(Response.json([current]));
    const result = await accounts.updateAdminAccess(
      row.id,
      { active: false },
      {
        ...fixture.ctx,
        expectedVersion: row.version,
        reason: "End of term.",
      },
    );
    expect(result.ok).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  }
});

it("Given an unavailable lookup, then no invite is issued and no false absence is reported", async () => {
  fixture.live = true;
  fetchMock.mockImplementation(async () => Response.json([], { status: 503 }));
  const ctx = { ...fixture.ctx, expectedVersion: row.version };
  const unavailable = { ok: false, error: { code: "upstream_error" } };
  expect(await accounts.inviteAdmin(input, ctx)).toMatchObject(unavailable);
  expect(await accounts.resendInvite(row.id, ctx)).toMatchObject(unavailable);
  expect(await accounts.updateAdminAccess(row.id, { active: true }, ctx)).toMatchObject(
    unavailable,
  );
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(fixture.mail).not.toHaveBeenCalled();
});

it("Given competing first invitations, then a database uniqueness conflict cannot trigger delivery", async () => {
  fixture.live = true;
  fetchMock
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json({ code: "23505" }, { status: 409 }));
  expect(await accounts.inviteAdmin(input, fixture.ctx)).toMatchObject(conflict);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fixture.mail).not.toHaveBeenCalled();
});

it("Given a committed first invitation, then a mail outage preserves the setup link for manual delivery", async () => {
  fixture.live = true;
  fixture.mail.mockRejectedValueOnce(new Error("Synthetic mail outage"));
  fetchMock.mockResolvedValueOnce(Response.json([])).mockImplementationOnce(async (_url, init) => {
    const { p_account } = JSON.parse(init.body);
    return Response.json([{ ...row, ...p_account, version: 1 }]);
  });
  const result = await accounts.inviteAdmin(input, fixture.ctx);
  if (!result.ok) throw Error("Synthetic invitation failed");
  expect(result.data.emailStatus).toBe("failed");
  expect(
    fixture.mail.mock.calls[0][0].text.endsWith(
      "https://portal.example.invalid" + result.data.setupUrl,
    ),
  ).toBe(true);
});

it.each(["https://portal.example.invalid", "https://other.invalid"])(
  "Given a saved invitation and origin %s, then only the validated absolute link can be emailed",
  async (origin) => {
    fixture.live = true;
    fixture.headers.set("origin", origin);
    fetchMock
      .mockResolvedValueOnce(Response.json([row]))
      .mockResolvedValueOnce(
        Response.json([
          { ...row, version: 5, session_epoch: 3, updated_at: "2026-09-01T00:00:01Z" },
        ]),
      );
    const result = await accounts.resendInvite(row.id, {
      ...fixture.ctx,
      expectedVersion: row.version,
    });
    if (!result.ok) throw Error("Synthetic resend failed");
    if (origin === "https://portal.example.invalid") {
      expect(result.data.emailStatus).toBe("sent");
      expect(fixture.mail.mock.calls[0][0].text.endsWith(origin + result.data.setupUrl)).toBe(true);
    } else {
      expect(result.data.emailStatus).toBe("failed");
      expect(fixture.mail).not.toHaveBeenCalled();
    }
  },
);

it("requires the requested officer profile on a linked-account lookup", async () => {
  fixture.live = true;
  fetchMock
    .mockResolvedValueOnce(Response.json([{ ...row, officer_id: "other" }]))
    .mockResolvedValueOnce(Response.json([{ ...row, officer_id: "requested", active: false }]));
  await expect(accounts.findAccountByOfficerId("requested")).rejects.toThrow(/unavailable/i);
  expect(await accounts.findAccountByOfficerId("requested")).toMatchObject({
    id: row.id,
    active: false,
    state: "off",
  });
});
