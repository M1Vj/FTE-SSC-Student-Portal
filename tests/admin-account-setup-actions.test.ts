import { existsSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const auth = vi.hoisted(() => ({ super: true, guard: vi.fn() }));
vi.mock("@/server/admin/permissions", () => ({
  getAdminAccess: async () => ({ isSuperAdmin: auth.super }),
}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: auth.guard }));
import {
  updateAdminAccessAction,
  inviteAdminAction,
  resendInviteAction,
} from "@/server/admin/actions/access";
import {
  __resetOfficerAccountsForTests,
  inviteAdmin,
  listAdminAccounts,
} from "@/server/admin/admin-accounts";
const ctx = { actor: "primary@synthetic.invalid", requestId: "account-setup-test" };
beforeEach(() => {
  __resetOfficerAccountsForTests();
  auth.super = true;
  auth.guard.mockReset().mockResolvedValue({ ok: true, mode: "sandbox", data: ctx });
});
describe("mounted account setup and existing actions", () => {
  it("Scenario: Given council account setup, Then an actual settings/accounts page is mounted", () => {
    expect(existsSync("app/(admin)/admin/settings/accounts/page.tsx")).toBe(true);
  });
  it("Scenario: an Event attendance invitation persists exactly Dashboard and Event attendance", async () => {
    const form = new FormData();
    form.set("email", "scanner@synthetic.invalid");
    form.set("sections", "dashboard,event-attendance");
    const result = await inviteAdminAction(null, form);
    expect(result.ok).toBe(true);
    const accounts = await listAdminAccounts();
    expect(accounts).toHaveLength(1);
    expect(accounts[0].sections).toEqual(["dashboard", "event-attendance"]);
  });
  it("Scenario: Given an account and a deactivation reason, When the existing action runs, Then access is turned off", async () => {
    const invited = await inviteAdmin(
      { email: "officer@synthetic.invalid", sections: ["dashboard"] },
      ctx,
    );
    if (!invited.ok) throw Error("Synthetic fixture failed");
    const form = new FormData();
    form.set("id", invited.data.account.id);
    form.set("expectedVersion", String(invited.data.account.version));
    form.set("active", "false");
    form.set("reason", "Officer term has ended");
    const result = await updateAdminAccessAction(null, form);
    expect(result.ok).toBe(true);
    expect((await listAdminAccounts())[0].active).toBe(false);
  });
  it.each([inviteAdminAction, resendInviteAction, updateAdminAccessAction])(
    "Scenario: Given a non-primary session, Then account writes are refused before the mutation guard",
    async (action) => {
      auth.super = false;
      const result = await action(null, new FormData());
      expect(result).toMatchObject({ ok: false, error: { code: "forbidden" } });
      expect(auth.guard).not.toHaveBeenCalled();
    },
  );
  it("Scenario: Given an invalid reason, Then no guarded account write is attempted", async () => {
    const form = new FormData();
    form.set("id", "account-id");
    form.set("active", "false");
    form.set("reason", "short");
    const result = await updateAdminAccessAction(null, form);
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { reason: expect.any(String) } },
    });
    expect(auth.guard).not.toHaveBeenCalled();
  });
  it("Scenario: Given a denied mutation guard, Then an otherwise valid invite cannot write", async () => {
    auth.guard.mockResolvedValue({
      ok: false,
      error: { code: "forbidden_origin", message: "Origin denied" },
    });
    const form = new FormData();
    form.set("email", "officer@synthetic.invalid");
    form.set("sections", "dashboard");
    const result = await inviteAdminAction(null, form);
    expect(result).toMatchObject({ ok: false, error: { code: "forbidden_origin" } });
    expect(await listAdminAccounts()).toEqual([]);
  });
});
