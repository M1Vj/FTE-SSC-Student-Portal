import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SITE_SETTINGS, type SiteSettings } from "@/domain/site-settings";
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
  useToast: () => vi.fn(),
  useUnsavedChangesGuard: () => undefined,
}));

describe("settings initial render", () => {
  it("renders the selected panel in server HTML and omits Terms for non-super editors", async () => {
    const { SettingsClient } = await import("@/components/admin/settings/settings-client");
    const html = renderToStaticMarkup(
      createElement(SettingsClient, {
        initial: DEFAULT_SITE_SETTINGS,
        initialTab: "history",
        recentChanges: [],
        auditUnavailable: false,
        terms: [],
        termsUnavailable: false,
        capabilities: capabilities({ canManageRoster: true }),
        allowCorrections: false,
      }),
    );
    expect(html).toMatch(/<button[^>]*role="tab"[^>]*aria-selected="true"[^>]*>History<\/button>/);
    expect(html).toMatch(/role="tabpanel"[^>]*aria-labelledby="[^"]+-tab-homepage"[^>]*hidden=""/);
    expect(html).not.toMatch(/role="tab"[^>]*>Terms<\/button>/);
    expect(html).not.toContain('id="terms"');
    expect(html).toMatch(/role="tab"[^>]*aria-label="Student roster"[^>]*>Roster<\/button>/);
  });

  it("renders every administration tab in order on Home without mounting supplied panels", async () => {
    const { SettingsClient } = await import("@/components/admin/settings/settings-client");
    const html = renderToStaticMarkup(
      createElement(SettingsClient, {
        initial: DEFAULT_SITE_SETTINGS,
        initialTab: "homepage",
        recentChanges: [],
        auditUnavailable: false,
        terms: [],
        termsUnavailable: false,
        capabilities: capabilities({
          canManageTerms: true,
          canManageAccounts: true,
          canManageRoster: true,
          canManageEmail: true,
        }),
        accountsPanel: createElement("div", null, "Accounts sentinel"),
        rosterPanel: createElement("div", null, "Roster sentinel"),
        emailPanel: createElement("div", null, "Email sentinel"),
        allowCorrections: false,
      }),
    );
    const tabs = [...html.matchAll(/role="tab"[^>]*aria-label="([^"]+)"[^>]*>([^<]+)<\/button>/g)];
    expect(tabs.map((match) => match[1])).toEqual([
      "Homepage",
      "Footer",
      "Terms",
      "Lists",
      "Attendance privacy",
      "Officer accounts",
      "Student roster",
      "Email (SMTP)",
      "History",
    ]);
    expect(tabs.map((match) => match[2])).toEqual([
      "Homepage",
      "Footer",
      "Terms",
      "Lists",
      "Privacy",
      "Accounts",
      "Roster",
      "Email",
      "History",
    ]);
    expect(html).not.toContain("Workspace administration");
    expect(html).not.toContain("Accounts sentinel");
    expect(html).not.toContain("Roster sentinel");
    expect(html).not.toContain("Email sentinel");
    expect(html).toMatch(/<textarea[^>]*id="settings-heroHeadline"[^>]*>/);
  });

  it("omits obvious helpers and counters until the 80% boundary", async () => {
    const { SettingsClient } = await import("@/components/admin/settings/settings-client");
    const render = (
      heroHeadline: string,
      announcementTitle = DEFAULT_SITE_SETTINGS.announcementTitle,
    ) =>
      renderToStaticMarkup(
        createElement(SettingsClient, {
          initial: {
            ...DEFAULT_SITE_SETTINGS,
            heroHeadline,
            announcementTitle,
            version: "2026-10-03T00:00:00Z",
          },
          initialTab: "homepage",
          recentChanges: [],
          auditUnavailable: false,
          terms: [],
          termsUnavailable: false,
          capabilities: capabilities(),
          allowCorrections: false,
        }),
      );
    const short = render("x".repeat(223));
    expect(short).not.toContain("admin-settings-counter");
    expect(short).not.toContain("adm-help-tip");
    expect(short).not.toContain("Shown at the top of the homepage.");
    expect(short).toContain("Add your own announcement title or message to show it.");
    expect(short).toContain("Awaiting text");
    const announced = render("Short headline", "Caravan schedule");
    expect(announced).toContain("Shown on the public homepage.");
    expect(announced).not.toContain("Add your own announcement title or message to show it.");
    expect(short).toContain("Live preview");
    expect(short).not.toContain('href="#terms"');
    const near = render("x".repeat(224));
    expect(near).toContain('id="settings-heroHeadline-count"');
    expect(near).toContain('aria-describedby="settings-heroHeadline-count"');
    expect(near).toContain("224/280 characters");
    expect(render("x".repeat(281))).toContain("Too long by 1 character");
  });
  it("offers the shared Retry state when settings history is unavailable", async () => {
    const { SettingsClient } = await import("@/components/admin/settings/settings-client");
    const html = renderToStaticMarkup(
      createElement(SettingsClient, {
        initial: { ...DEFAULT_SITE_SETTINGS, version: "2026-10-03T00:00:00Z" },
        initialTab: "homepage",
        recentChanges: [],
        auditUnavailable: true,
        terms: [],
        termsUnavailable: false,
        capabilities: capabilities(),
        allowCorrections: false,
      }),
    );
    expect(html).toContain("Could not load recent settings changes");
    expect(html).toContain("Retry");
    expect(html).not.toContain("No settings changes yet");
  });
  it("renders defaults for every footer input on an older settings object", async () => {
    const { SettingsClient } = await import("@/components/admin/settings/settings-client");
    const legacy = { ...DEFAULT_SITE_SETTINGS, version: "2026-10-03T00:00:00Z" };
    for (const key of [
      "footerStatementLine1",
      "footerStatementLine2",
      "footerStatementLine3",
      "footerStatementLine4",
    ] as const)
      Reflect.deleteProperty(legacy, key);
    const html = renderToStaticMarkup(
      createElement(SettingsClient, {
        initial: legacy as SiteSettings,
        initialTab: "homepage",
        recentChanges: [],
        auditUnavailable: false,
        terms: [],
        termsUnavailable: false,
        capabilities: capabilities(),
        allowCorrections: false,
      }),
    );
    for (const key of [
      "footerStatementLine1",
      "footerStatementLine2",
      "footerStatementLine3",
      "footerStatementLine4",
    ] as const) {
      const input = html.match(new RegExp(`<input[^>]*name="${key}"[^>]*>`))?.[0];
      expect(input).toContain(`value="${DEFAULT_SITE_SETTINGS[key]}"`);
    }
    expect(html).not.toContain("Unsaved changes");
    expect(html).toContain('name="version" value="2026-10-03T00:00:00Z"');
  });
});
