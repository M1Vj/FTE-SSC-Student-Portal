import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  access: { isSuperAdmin: false, sections: ["settings"] as string[] },
  getSiteSettings: vi.fn(),
  listAudit: vi.fn(),
  scopedListAudit: vi.fn(),
  listTerms: vi.fn(),
  getAdminSettings: vi.fn(),
  requireAdminSection: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/permissions", () => ({
  requireAdminSection: mocks.requireAdminSection,
}));
vi.mock("@/server/admin/reader", () => ({
  adminReader: {
    getSiteSettings: mocks.getSiteSettings,
    listAudit: mocks.listAudit,
    listTerms: mocks.listTerms,
    getAdminSettings: mocks.getAdminSettings,
    for: (access: unknown) => {
      void access;
      return {
        getSiteSettings: mocks.getSiteSettings,
        listAudit: mocks.scopedListAudit,
        listTerms: mocks.listTerms,
        getAdminSettings: mocks.getAdminSettings,
      };
    },
  },
}));
vi.mock("@/domain/public-board-fixture", () => ({
  fixturePublicBoardRepository: { getCurrentPublishedTerm: async () => null },
}));
vi.mock("@/components/admin/settings/settings-client", () => ({
  SettingsClient: () => null,
}));
vi.mock("@/components/admin/settings/corrections-e2e-test-control", () => ({
  CorrectionsE2ETestControl: () => null,
}));

const auditRows = [
  { id: "a1", action: "site-settings.save", entityType: "site_settings" },
  { id: "a2", action: "record.update", entityType: "record" },
];

describe("Settings page audit scoping", () => {
  it("starts non-super editors on Homepage when Terms is requested", async () => {
    mocks.requireAdminSection.mockResolvedValue(mocks.access);
    mocks.getSiteSettings.mockResolvedValue({ councilId: "fte-ssc", sections: [] });
    mocks.scopedListAudit.mockResolvedValue([]);
    const { default: Page } = await import("../app/(admin)/admin/settings/page");
    const page = await Page({ searchParams: Promise.resolve({ tab: "terms" }) });
    expect(page.props.children[0].props.initialTab).toBe("homepage");
    expect(page.props.children[0].props.capabilities.canManageTerms).toBe(false);
  });

  it("reads recent changes through the access-scoped reader, never the unscoped one", async () => {
    mocks.requireAdminSection.mockResolvedValue(mocks.access);
    mocks.getSiteSettings.mockResolvedValue({ councilId: "fte-ssc", sections: [] });
    mocks.listAudit.mockResolvedValue(auditRows);
    mocks.scopedListAudit.mockResolvedValue([auditRows[1]]);

    const { default: Page } = await import("../app/(admin)/admin/settings/page");
    await Page({ searchParams: Promise.resolve({}) });

    // A non-super settings editor must not receive the super-only
    // site_settings audit rows, so the page must use the scoped reader.
    expect(mocks.scopedListAudit).toHaveBeenCalledWith(200);
    expect(mocks.listAudit).not.toHaveBeenCalled();
  });
});
