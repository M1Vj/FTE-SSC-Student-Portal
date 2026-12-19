import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { AdminAccess } from "@/server/admin/permissions";
import {
  resolveSettingsTab,
  type SettingsCapabilities,
} from "@/components/admin/settings/settings-tab-state";

const capabilities = (overrides: Partial<SettingsCapabilities> = {}): SettingsCapabilities => ({
  canManageTerms: false,
  canManageAccounts: false,
  canManageRoster: false,
  canManageEmail: false,
  ...overrides,
});

const { access, deskAccess, setupAvailable, operatorSession, rosterAccess, listTrash } = vi.hoisted(
  () => ({
    deskAccess: vi.fn(async () => false),
    setupAvailable: vi.fn(() => false),
    operatorSession: vi.fn(async () => ({ subject: "officer:synthetic", officerEpoch: 1 })),
    rosterAccess: vi.fn(async () => false),
    listTrash: vi.fn(async () => [{ id: "trash-1" }, { id: "trash-2" }]),
    access: {
      isSuperAdmin: false,
      sections: ["settings"],
      email: "fixture@example.test",
      displayName: "Fixture officer",
    } as AdminAccess,
  }),
);
vi.mock("@/server/admin/permissions", () => ({ getAdminAccess: async () => access }));
vi.mock("@/server/admin/actions/trash", () => ({ listTrash }));
vi.mock("@/domain/repository", () => ({
  fixtureRepository: { getOrg: async () => ({ period: "Fixture term" }) },
}));
vi.mock("@/server/admin/get-store", () => ({
  getWriteCapability: () => ({ mode: "sandbox" }),
  getAdminStore: () => ({
    getCurrentTerm: async () => {
      throw new Error("No fixture term");
    },
    getSiteSettings: async () => {
      throw new Error("Use defaults");
    },
  }),
}));
vi.mock("@/server/clearance/installed-runtime", () => ({
  clearanceReleaseAvailable: () => true,
  clearanceSetupAvailable: setupAvailable,
  hasClearanceOfficerAccess: deskAccess,
}));
vi.mock("@/server/clearance/operator-session", () => ({
  readClearanceOperatorSession: operatorSession,
}));
vi.mock("@/server/clearance/roster-settings-runtime", () => ({
  hasRosterOperatorAccess: rosterAccess,
}));
vi.mock("@/components/admin/admin-shell", () => ({ AdminShell: () => null }));
vi.mock("@/components/admin/settings/lists-context", () => ({ ListsProvider: () => null }));
vi.mock("@/components/public/route-pending-overlay", () => ({ RoutePendingIndicator: () => null }));
import AdminLayout from "../app/(admin)/admin/layout";

describe("admin shell term shortcut authorization", () => {
  it("keeps Settings access without offering an inaccessible Terms shortcut", async () => {
    access.isSuperAdmin = false;
    access.sections = ["settings"];
    listTrash.mockClear();
    const shell = await AdminLayout({ children: null });
    expect(shell.props.allowedSections).toEqual(["settings"]);
    expect(shell.props.termHref).toBeUndefined();
    expect(shell.props.trashCount).toBeUndefined();
    expect(listTrash).not.toHaveBeenCalled();
    expect(resolveSettingsTab("terms", capabilities())).toBe("homepage");
  });
  it("retains the Terms shortcut and destination for superadmins", async () => {
    access.isSuperAdmin = true;
    access.sections = ["settings"];
    listTrash.mockClear();
    const shell = await AdminLayout({ children: null });
    expect(shell.props.termHref).toBe("/admin/settings?tab=terms");
    expect(shell.props.clearanceSetupVisible).toBe(true);
    expect(shell.props.trashCount).toBe(2);
    expect(listTrash).toHaveBeenCalledExactlyOnceWith({ limit: 100 });
    expect(resolveSettingsTab("terms", capabilities({ canManageTerms: true }))).toBe("terms");
  });
  it("does not add Settings access or a shortcut for an unrelated officer", async () => {
    access.isSuperAdmin = false;
    access.sections = ["events"];
    const shell = await AdminLayout({ children: null });
    expect(shell.props.allowedSections).toEqual(["events"]);
    expect(shell.props.termHref).toBeUndefined();
  });

  it("uses the officer account section to show Clearance", async () => {
    access.isSuperAdmin = false;
    access.sections = ["dashboard", "settings", "finances"];
    setupAvailable.mockReturnValue(true);
    const layout = () => AdminLayout({ children: null });
    expect((await layout()).props.clearanceSetupVisible).toBe(false);

    access.sections.push("clearance");
    expect((await layout()).props.clearanceSetupVisible).toBe(true);

    access.sections = ["dashboard", "settings"];
    expect((await layout()).props.clearanceSetupVisible).toBe(false);
    expect(deskAccess).not.toHaveBeenCalled();
    expect(rosterAccess).not.toHaveBeenCalled();
    expect(operatorSession).not.toHaveBeenCalled();
  });

  it("hides the clearance destination from env-only super admins", async () => {
    access.isSuperAdmin = true;
    access.sections = ["dashboard", "clearance"];
    access.accountId = "env:local-admin";
    try {
      expect((await AdminLayout({ children: null })).props.clearanceSetupVisible).toBe(false);
    } finally {
      delete access.accountId;
    }
  });
});
