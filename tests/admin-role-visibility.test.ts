import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";
import { availableSettingsTabs } from "@/components/admin/settings/settings-tab-state";
import type { ClearanceGrant } from "@/server/clearance/access";
import { displayContextSql } from "@/server/clearance/display-snapshot";
import { hasClearanceOfficerAccess } from "@/server/clearance/installed-runtime";
import SettingsPage from "../app/(admin)/admin/settings/page";
import EmailSettingsPage from "../app/(admin)/admin/settings/email/page";

const m = vi.hoisted(() => ({
  requireAdminSection: vi.fn(),
  requireSuperAdmin: vi.fn(),
  officerSession: vi.fn(),
  operatorSession: vi.fn(),
  rosterAccess: vi.fn(),
  listAccounts: vi.fn(),
  connect: vi.fn(),
  query: vi.fn(),
  release: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Error(`redirect:${url}`);
  },
}));
vi.mock("@/server/admin/permissions", () => ({
  requireAdminSection: m.requireAdminSection,
  requireSuperAdmin: m.requireSuperAdmin,
}));
vi.mock("@/server/admin/get-store", () => ({
  getAdminStore: () => ({ getOptionListUsage: async () => null }),
}));
vi.mock("@/server/admin/reader", () => ({
  adminReader: {
    for: () => ({
      getSiteSettings: async () => DEFAULT_SITE_SETTINGS,
      listAudit: async () => [],
      listTerms: async () => [],
      getAdminSettings: async () => ({ allowCorrections: false }),
      listAdminAccounts: m.listAccounts,
    }),
  },
}));
vi.mock("@/components/admin/settings/settings-client", () => ({ SettingsClient: () => null }));
vi.mock("@/components/admin/settings/corrections-e2e-test-control", () => ({
  CorrectionsE2ETestControl: () => null,
}));
vi.mock("@/server/clearance/runtime-guard", () => ({
  guardClearanceRequest: vi.fn(),
  readClearanceOfficerSession: m.officerSession,
}));
vi.mock("@/server/clearance/operator-session", () => ({
  readClearanceOperatorSession: m.operatorSession,
}));
vi.mock("@/server/clearance/roster-settings-runtime", () => ({
  hasRosterOperatorAccess: m.rosterAccess,
}));
vi.mock("@/server/clearance/postgres-pool", () => ({
  createClearancePostgresPool: () => ({ connect: m.connect }),
}));

const setupScope = { termId: "term", termLabel: "Term", templateId: "template" };
const session = { subject: "officer:00000000-0000-4000-8000-000000000071", officerEpoch: 1 };
const readGrant: ClearanceGrant = {
  subject: session.subject,
  termId: setupScope.termId,
  action: "read",
  role: null,
  active: true,
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("CLEARANCE_SETUP_ENABLED", "true");
  vi.stubEnv("CLEARANCE_SETUP_SCOPE", JSON.stringify(setupScope));
  vi.stubEnv("CLEARANCE_RELEASE_ENABLED", "true");
  vi.stubEnv(
    "CLEARANCE_RELEASE_SCOPE",
    JSON.stringify({ ...setupScope, templateLabel: "Template", templateRevision: 2, role: null }),
  );
  vi.stubEnv("CLEARANCE_OFFICER_DATABASE_URL", "postgres://synthetic");
  m.requireAdminSection.mockResolvedValue({
    isSuperAdmin: false,
    sections: ["dashboard", "settings"],
  });
  m.officerSession.mockResolvedValue(session);
  m.operatorSession.mockResolvedValue(session);
  m.rosterAccess.mockResolvedValue(false);
  m.listAccounts.mockResolvedValue([]);
  m.connect.mockResolvedValue({ query: m.query, release: m.release });
});

afterEach(() => vi.unstubAllEnvs());

describe("Clearance desk visibility", () => {
  it.each([
    ["active read", [readGrant], true],
    ["inactive read", [{ ...readGrant, active: false }], false],
    ["read for another term", [{ ...readGrant, termId: "another-term" }], false],
    ["read for another officer", [{ ...readGrant, subject: "officer:other" }], false],
    ["signing without read", [{ ...readGrant, action: "sign", role: "finance" }], false],
    ["no grants", [], false],
    ["malformed grants", {}, false],
  ])(
    "checks %s through the officer RPC for the released scope",
    async (_label, grants, expected) => {
      m.query.mockImplementation(async (sql: string) => ({
        rows:
          sql === displayContextSql
            ? [{ result: grants }]
            : sql.includes("clearance_assert_runtime_acl")
              ? [{ allowed: true }]
              : [],
      }));
      expect(await hasClearanceOfficerAccess()).toBe(expected);
      expect(m.query).toHaveBeenCalledWith(displayContextSql, [
        session.subject,
        "term",
        "template",
        2,
        "grants",
        null,
        null,
      ]);
    },
  );

  it("fails closed without release, a connection, or a valid session", async () => {
    vi.stubEnv("CLEARANCE_RELEASE_ENABLED", "false");
    expect(await hasClearanceOfficerAccess()).toBe(false);
    vi.stubEnv("CLEARANCE_RELEASE_ENABLED", "true");
    vi.stubEnv("CLEARANCE_OFFICER_DATABASE_URL", "");
    expect(await hasClearanceOfficerAccess()).toBe(false);
    vi.stubEnv("CLEARANCE_OFFICER_DATABASE_URL", "postgres://synthetic");
    m.officerSession.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("unavailable"));
    expect(await hasClearanceOfficerAccess()).toBe(false);
    expect(await hasClearanceOfficerAccess()).toBe(false);
    expect(m.connect).not.toHaveBeenCalled();
    m.connect.mockRejectedValueOnce(new Error("unavailable"));
    expect(await hasClearanceOfficerAccess()).toBe(false);
  });
});

describe("Settings tab access", () => {
  const settings = (tab?: string) => SettingsPage({ searchParams: Promise.resolve({ tab }) });

  it.each([
    { isSuperAdmin: false, rosterGrant: false, expectedRoster: false },
    { isSuperAdmin: false, rosterGrant: true, expectedRoster: true },
    { isSuperAdmin: true, rosterGrant: false, expectedRoster: true },
  ])(
    "shows restricted tabs according to $isSuperAdmin/$rosterGrant",
    async ({ isSuperAdmin, rosterGrant, expectedRoster }) => {
      m.requireAdminSection.mockResolvedValue({
        isSuperAdmin,
        sections: ["dashboard", "settings"],
      });
      m.rosterAccess.mockResolvedValue(rosterGrant);
      const page = await settings();
      const tabs = availableSettingsTabs(page.props.children[0].props.capabilities).map(
        ({ id }) => id,
      );
      expect(tabs.includes("roster")).toBe(expectedRoster);
      expect(tabs.includes("email")).toBe(isSuperAdmin);
      expect(tabs.includes("accounts")).toBe(isSuperAdmin);
      expect(tabs.includes("terms")).toBe(isSuperAdmin);
      expect(renderToStaticMarkup(page)).not.toContain("Workspace administration");
      expect(m.listAccounts).not.toHaveBeenCalled();
    },
  );

  it.each(["accounts", "email", "roster", "terms", "unknown"])(
    "falls back to Homepage without loading restricted data for a Settings editor opening %s",
    async (tab) => {
      const { props } = (await settings(tab)).props.children[0];
      expect(props.initialTab).toBe("homepage");
      expect(props.accountsPanel).toBeNull();
      expect(props.rosterPanel).toBeNull();
      expect(props.emailPanel).toBeNull();
      expect(m.listAccounts).not.toHaveBeenCalled();
    },
  );

  it("hides roster management when setup or the operator session is unavailable", async () => {
    m.rosterAccess.mockResolvedValue(true);
    vi.stubEnv("CLEARANCE_SETUP_ENABLED", "false");
    expect((await settings()).props.children[0].props.capabilities.canManageRoster).toBe(false);
    expect(m.operatorSession).not.toHaveBeenCalled();
    vi.stubEnv("CLEARANCE_SETUP_ENABLED", "true");
    m.operatorSession.mockRejectedValueOnce(new Error("unavailable"));
    expect((await settings()).props.children[0].props.capabilities.canManageRoster).toBe(false);
    expect(m.rosterAccess).not.toHaveBeenCalled();
  });

  it("guards direct SMTP visits with the super-admin check", async () => {
    m.requireSuperAdmin.mockRejectedValueOnce(new Error("redirect:/admin"));
    await expect(EmailSettingsPage()).rejects.toThrow("redirect:/admin");
    expect(m.requireSuperAdmin).toHaveBeenCalledTimes(1);
    m.requireSuperAdmin.mockResolvedValueOnce({ isSuperAdmin: true });
    await expect(EmailSettingsPage()).rejects.toThrow("redirect:/admin/settings?tab=email");
    m.requireAdminSection.mockResolvedValueOnce({ isSuperAdmin: true, sections: ["settings"] });
    const { props } = (await settings("email")).props.children[0];
    expect(props.initialTab).toBe("email");
    expect(renderToStaticMarkup(props.emailPanel)).toContain("Email (SMTP)");
    expect(m.listAccounts).not.toHaveBeenCalled();
  });
});
