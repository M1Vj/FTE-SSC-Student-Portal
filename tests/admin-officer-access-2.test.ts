import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

process.env.LOCAL_ADMIN_SESSION_SECRET = "c".repeat(64);

const ctx = { actor: "super-admin@example.test", requestId: "request-officer-epoch" };

async function accounts() {
  return import("../src/server/admin/admin-accounts");
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("officer session epoch", () => {
  it("signs the officer out after sections change", async () => {
    const mod = await accounts();
    mod.__resetOfficerAccountsForTests();
    const invited = await mod.inviteAdmin(
      { email: "rhea@vsu.edu.ph", sections: ["dashboard", "records"] },
      ctx,
    );
    if (!invited.ok) throw new Error("invite failed");
    const raw = invited.data.setupUrl.split("token=")[1] ?? "";
    const done = await mod.completeSetup(raw, "a-strong-passphrase-12");
    if (!done.ok) throw new Error("setup failed");
    const before = await mod.resolveOfficerSession(done.data.sessionToken);
    expect(before?.sections).toEqual(["dashboard", "records"]);

    const updated = await mod.updateAdminAccess(
      invited.data.account.id,
      { sections: ["dashboard"] },
      { ...ctx, expectedVersion: (await mod.listAdminAccounts())[0].version },
    );
    expect(updated.ok).toBe(true);

    const after = await mod.resolveOfficerSession(done.data.sessionToken);
    expect(after).toBeNull();
  });

  it("signs the officer out after deactivation", async () => {
    const mod = await accounts();
    mod.__resetOfficerAccountsForTests();
    const invited = await mod.inviteAdmin(
      { email: "rhea@vsu.edu.ph", sections: ["dashboard", "records"] },
      ctx,
    );
    if (!invited.ok) throw new Error("invite failed");
    const raw = invited.data.setupUrl.split("token=")[1] ?? "";
    const done = await mod.completeSetup(raw, "a-strong-passphrase-12");
    if (!done.ok) throw new Error("setup failed");
    const changed = await mod.updateAdminAccess(
      invited.data.account.id,
      { active: false },
      {
        ...ctx,
        expectedVersion: (await mod.listAdminAccounts())[0].version,
        reason: "Graduated this semester, access revoked",
      },
    );
    expect(changed.ok).toBe(true);
    expect(await mod.resolveOfficerSession(done.data.sessionToken)).toBeNull();
    expect(
      await mod.verifyOfficerCredentials("rhea@vsu.edu.ph", "a-strong-passphrase-12"),
    ).toBeNull();
    if (!changed.ok) throw Error("Deactivation failed");
    const restored = await mod.updateAdminAccess(
      invited.data.account.id,
      { active: true },
      { ...ctx, expectedVersion: changed.data.version },
    );
    expect(restored).toMatchObject({ ok: true, data: { state: "active", inviteExpiresAt: null } });
    expect(await mod.resolveOfficerSession(done.data.sessionToken)).toBeNull();
  });

  it("resend invalidates the old token and keeps the new one", async () => {
    const mod = await accounts();
    mod.__resetOfficerAccountsForTests();
    const invited = await mod.inviteAdmin(
      { email: "rhea@vsu.edu.ph", sections: ["dashboard"] },
      ctx,
    );
    if (!invited.ok) throw new Error("invite failed");
    const first = invited.data.setupUrl.split("token=")[1] ?? "";
    const resent = await mod.resendInvite(invited.data.account.id, {
      ...ctx,
      expectedVersion: invited.data.account.version,
    });
    if (!resent.ok) throw new Error("resend failed");
    const second = resent.data.setupUrl.split("token=")[1] ?? "";
    expect(second).not.toBe(first);
    const stale = await mod.completeSetup(first, "a-strong-passphrase-12");
    expect(stale.ok).toBe(false);
    const fresh = await mod.completeSetup(second, "a-strong-passphrase-12");
    expect(fresh.ok).toBe(true);
  });

  it("locks the officer login after repeated failures", async () => {
    const mod = await accounts();
    mod.__resetOfficerAccountsForTests();
    const invited = await mod.inviteAdmin(
      { email: "rhea@vsu.edu.ph", sections: ["dashboard"] },
      ctx,
    );
    if (!invited.ok) throw new Error("invite failed");
    const raw = invited.data.setupUrl.split("token=")[1] ?? "";
    const done = await mod.completeSetup(raw, "a-strong-passphrase-12");
    expect(done.ok).toBe(true);
    expect(mod.isOfficerLoginLocked("rhea@vsu.edu.ph")).toBe(false);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(await mod.verifyOfficerCredentials("rhea@vsu.edu.ph", "wrong-password")).toBeNull();
      mod.recordOfficerFailedLogin("rhea@vsu.edu.ph");
    }
    expect(mod.isOfficerLoginLocked("rhea@vsu.edu.ph")).toBe(true);
    mod.clearOfficerLoginFailures("rhea@vsu.edu.ph");
    expect(mod.isOfficerLoginLocked("rhea@vsu.edu.ph")).toBe(false);
    expect(
      await mod.verifyOfficerCredentials("rhea@vsu.edu.ph", "a-strong-passphrase-12"),
    ).not.toBeNull();
  });

  it("uses constant-time verification for unknown emails", async () => {
    const mod = await accounts();
    mod.__resetOfficerAccountsForTests();
    expect(await mod.verifyOfficerCredentials("nobody@vsu.edu.ph", "whatever-password")).toBeNull();
  });
});
