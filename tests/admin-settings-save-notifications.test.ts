import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";
import type { SettingsCapabilities } from "@/components/admin/settings/settings-tab-state";

const capabilities = (overrides: Partial<SettingsCapabilities> = {}): SettingsCapabilities => ({
  canManageTerms: false,
  canManageAccounts: false,
  canManageRoster: false,
  canManageEmail: false,
  ...overrides,
});

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("../app/(admin)/admin/settings/actions", () => ({ saveSiteSettingsAction: vi.fn() }));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui")>()),
  usePageTitle: () => undefined,
  useUnsavedChangesGuard: () => undefined,
}));

describe("settings save notifications", () => {
  it("renders its own notification region above the bottom save controls", async () => {
    const { SettingsClient } = await import("@/components/admin/settings/settings-client");
    const html = renderToStaticMarkup(
      createElement(SettingsClient, {
        initial: { ...DEFAULT_SITE_SETTINGS, version: "2026-10-04T00:00:00Z" },
        initialTab: "homepage",
        recentChanges: [],
        auditUnavailable: false,
        terms: [],
        termsUnavailable: false,
        capabilities: capabilities(),
        allowCorrections: false,
      }),
    );
    expect(html).toContain('data-position="top-right"');
    expect(html).toContain('aria-label="Settings notifications"');
    expect(html).not.toContain('data-position="bottom-right"');
  });
});
