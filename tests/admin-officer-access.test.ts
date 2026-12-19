import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

process.env.LOCAL_ADMIN_SESSION_SECRET = "c".repeat(64);

const ctx = { actor: "super-admin@example.test", requestId: "request-officer-test" };

async function accounts() {
  return import("../src/server/admin/admin-accounts");
}

async function freshAccount(email = "rhea@vsu.edu.ph", sections = ["dashboard", "records"]) {
  const mod = await accounts();
  mod.__resetOfficerAccountsForTests();
  const invited = await mod.inviteAdmin({ email, sections }, ctx);
  if (!invited.ok) throw new Error("invite failed in setup");
  return { mod, invited: invited.data };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("officer invites and setup", () => {
  it("returns the setup URL once and stores only the token hash", async () => {
    const { mod, invited } = await freshAccount();
    expect(invited.setupUrl).toMatch(/^\/access\/setup\?token=[A-Za-z0-9_-]+$/);
    const raw = invited.setupUrl.split("token=")[1] ?? "";
    expect(raw.length).toBeGreaterThan(20);
    const listed = await mod.listAdminAccounts();
    expect(listed).toHaveLength(1);
    expect(JSON.stringify(listed[0])).not.toContain(raw);
    expect(JSON.stringify(listed[0])).not.toContain("scrypt$");
    const peek = await mod.peekSetupToken(raw);
    expect(peek.valid).toBe(true);
  });

  it("requires dashboard in the granted sections", async () => {
    const mod = await accounts();
    mod.__resetOfficerAccountsForTests();
    const result = await mod.inviteAdmin(
      { email: "nodash@vsu.edu.ph", sections: ["records"] },
      ctx,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("invalid_input");
  });

  it("updates the existing account on a duplicate invite instead of duplicating", async () => {
    const { mod, invited } = await freshAccount();
    const oldRaw = invited.setupUrl.split("token=")[1] ?? "";
    const again = await mod.inviteAdmin({ email: "RHEA@vsu.edu.ph", sections: ["dashboard"] }, ctx);
    // DAL3c #16: the duplicate check updates the account and resends.
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    const listed = await mod.listAdminAccounts();
    expect(listed).toHaveLength(1);
    expect(again.data.account.inviteExpiresAt).toEqual(expect.any(String));
    expect(again.data.emailStatus).toBe("test_mode");
    const oldPeek = await mod.peekSetupToken(oldRaw);
    expect(oldPeek.valid).toBe(false);
    const newRaw = again.data.setupUrl.split("token=")[1] ?? "";
    expect(newRaw).not.toBe(oldRaw);
    expect((await mod.peekSetupToken(newRaw)).valid).toBe(true);
  });

  it("validates an optional linked officer id", async () => {
    const { mod } = await accounts().then(async (m) => {
      m.__resetOfficerAccountsForTests();
      return { mod: m };
    });
    const bad = await mod.inviteAdmin(
      { email: "ghost@vsu.edu.ph", officerId: "no-such-officer", sections: ["dashboard"] },
      ctx,
    );
    expect(bad.ok).toBe(false);
  });

  it("completes setup, then signs in with the new password", async () => {
    const { mod, invited } = await freshAccount();
    const raw = invited.setupUrl.split("token=")[1] ?? "";
    const done = await mod.completeSetup(raw, "a-strong-passphrase-12");
    expect(done.ok).toBe(true);
    if (!done.ok) return;
    const session = await mod.resolveOfficerSession(done.data.sessionToken);
    expect(session?.email).toBe("rhea@vsu.edu.ph");
    expect(session?.sections).toEqual(["dashboard", "records"]);
    const login = await mod.verifyOfficerCredentials("RHEA@vsu.edu.ph", "a-strong-passphrase-12");
    expect(login?.email).toBe("rhea@vsu.edu.ph");
  });

  it("rejects token reuse with the expired message", async () => {
    const { mod, invited } = await freshAccount();
    const raw = invited.setupUrl.split("token=")[1] ?? "";
    const first = await mod.completeSetup(raw, "a-strong-passphrase-12");
    expect(first.ok).toBe(true);
    const second = await mod.completeSetup(raw, "another-strong-pass-12");
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.error.message).toBe(
        "This link has expired. Ask a council admin for a new one.",
      );
    }
  });

  it("rejects unknown tokens with the expired message", async () => {
    const { mod } = await freshAccount();
    const result = await mod.completeSetup("not-a-real-token", "a-strong-passphrase-12");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toBe(
        "This link has expired. Ask a council admin for a new one.",
      );
    }
  });

  it("rejects weak and email-equal passwords", async () => {
    const { mod, invited } = await freshAccount("abcdefghijk@vsu.edu.ph");
    const raw = invited.setupUrl.split("token=")[1] ?? "";
    const weak = await mod.completeSetup(raw, "only-11-ch");
    expect(weak.ok).toBe(false);
    if (!weak.ok) expect(weak.error.message).toBe("Use at least 12 characters.");
    const sameAsEmail = await mod.completeSetup(raw, "abcdefghijk@vsu.edu.ph");
    expect(sameAsEmail.ok).toBe(false);
  });
});
