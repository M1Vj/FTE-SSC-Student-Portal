import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";
const state = vi.hoisted(() => ({
  guard: vi.fn(),
  settingsGuard: vi.fn(),
  reader: vi.fn(),
  list: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Error(`redirect:${url}`);
  },
}));
vi.mock("@/server/admin/permissions", () => ({
  requireSuperAdmin: state.guard,
  requireAdminSection: state.settingsGuard,
}));
vi.mock("@/server/admin/reader", () => ({ adminReader: { for: state.reader } }));
vi.mock("@/server/admin/get-store", () => ({
  getAdminStore: () => ({ getOptionListUsage: async () => null }),
}));
vi.mock("@/server/admin/settings-roster-access", () => ({
  getSettingsRosterAccess: async () => ({ canManageRoster: false }),
}));
vi.mock("@/components/admin/settings/account-setup-client", () => ({
  AccountSetupClient: "account-client",
}));
import AccountsRedirect from "../app/(admin)/admin/settings/accounts/page";
import SettingsPage from "../app/(admin)/admin/settings/page";

async function openAccounts() {
  const page = await SettingsPage({ searchParams: Promise.resolve({ tab: "accounts" }) });
  return page.props.children[0].props;
}

beforeEach(() => {
  vi.resetAllMocks();
  const access = { isSuperAdmin: true, sections: ["settings"] };
  state.guard.mockResolvedValue(access);
  state.settingsGuard.mockResolvedValue(access);
  state.reader.mockReturnValue({
    getSiteSettings: async () => DEFAULT_SITE_SETTINGS,
    listAudit: async () => [],
    listTerms: async () => [],
    getAdminSettings: async () => ({ allowCorrections: false }),
    listAdminAccounts: state.list,
  });
  state.list.mockResolvedValue([]);
});
describe("primary account tab private reads", () => {
  it("Scenario: Given a non-primary session, Then the old route denies access before any read", async () => {
    state.guard.mockRejectedValue(Error("redirect:/admin"));
    await expect(AccountsRedirect()).rejects.toThrow("redirect:/admin");
    expect(state.reader).not.toHaveBeenCalled();
    expect(state.list).not.toHaveBeenCalled();
  });
  it("Scenario: Given primary access, Then the old route redirects to the Settings tab without reading accounts", async () => {
    await expect(AccountsRedirect()).rejects.toThrow("redirect:/admin/settings?tab=accounts");
    expect(state.guard).toHaveBeenCalledTimes(1);
    expect(state.list).not.toHaveBeenCalled();
  });
  it("Scenario: Given primary access, Then initial props contain only public account data and refresh rechecks the guard", async () => {
    const settings = await openAccounts();
    expect(settings.initialTab).toBe("accounts");
    const panel = settings.accountsPanel as ReactElement<{
      initialAccounts: unknown;
      refreshAccounts: () => Promise<unknown>;
    }>;
    expect(panel.props.initialAccounts).toEqual([]);
    expect(Object.keys(panel.props).sort()).toEqual(["initialAccounts", "refreshAccounts"]);
    expect(state.reader).toHaveBeenCalledWith(await state.settingsGuard.mock.results[0].value);
    state.guard.mockRejectedValueOnce(Error("expired"));
    await expect(panel.props.refreshAccounts()).rejects.toThrow("expired");
    expect(state.list).toHaveBeenCalledTimes(1);
  });
  it("Scenario: Given an account read failure, Then the page passes unavailable rather than an empty account list", async () => {
    state.list.mockRejectedValueOnce(Error("unavailable"));
    const panel = (await openAccounts()).accountsPanel as ReactElement<{
      initialAccounts: unknown;
    }>;
    expect(panel.props.initialAccounts).toBeNull();
  });
});
