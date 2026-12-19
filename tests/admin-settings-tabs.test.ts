import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SITE_SETTINGS, SITE_SETTINGS_STRING_FIELDS } from "@/domain/site-settings";
import { Tabs } from "@/components/admin/ui/interactive";
import {
  availableSettingsTabs,
  dirtySettingsTabs,
  firstSettingsError,
  resolveSettingsTab,
  returnToSiteSettingsTab,
  settingsFieldTab,
  settingsHashTab,
  type SettingsCapabilities,
} from "@/components/admin/settings/settings-tab-state";

const capabilities = (overrides: Partial<SettingsCapabilities> = {}): SettingsCapabilities => ({
  canManageTerms: false,
  canManageAccounts: false,
  canManageRoster: false,
  canManageEmail: false,
  ...overrides,
});

const jsdomModule = process.env.FTE_JSDOM_MODULE;

it.skipIf(!jsdomModule)(
  "reveals the active tab on a deep link and after navigation without moving focus",
  async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    const dom = new JSDOM("<!doctype html><button>Outside tabs</button><div id='root'></div>");
    const { window } = dom;
    vi.stubGlobal("window", window);
    vi.stubGlobal("document", window.document);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    Object.defineProperties(window.HTMLElement.prototype, {
      scrollWidth: { value: 400 },
      clientWidth: { value: 160 },
    });
    const scrolled: Array<{ label: string | null; options: ScrollIntoViewOptions }> = [];
    window.HTMLElement.prototype.scrollIntoView = function (
      this: HTMLElement,
      options: ScrollIntoViewOptions,
    ) {
      scrolled.push({ label: this.textContent, options });
    };
    const root = createRoot(window.document.getElementById("root")!);
    const focusTarget = window.document.querySelector("button")!;
    const select = vi.fn();
    const items = [
      { id: "homepage", label: "Homepage", content: "Homepage settings" },
      { id: "history", label: "History", content: "Settings history" },
    ];
    const render = (activeId: string) =>
      act(() =>
        root.render(createElement(Tabs, { items, activeId, onChange: select, label: "Settings" })),
      );
    try {
      focusTarget.focus();
      await render("history");
      await render("homepage");
      const options = expect.objectContaining({ block: "nearest", inline: "nearest" });
      expect(scrolled).toEqual([
        { label: "History", options },
        { label: "Homepage", options },
      ]);
      expect(window.document.activeElement).toBe(focusTarget);
    } finally {
      await act(() => root.unmount());
      window.close();
      vi.unstubAllGlobals();
    }
  },
);

describe("settings tab routing and shared draft", () => {
  it("limits administration tabs to their capabilities and defaults invalid URLs to Homepage", () => {
    expect(availableSettingsTabs(capabilities()).map((tab) => tab.id)).toEqual([
      "homepage",
      "footer",
      "lists",
      "attendance-privacy",
      "history",
    ]);
    expect(
      availableSettingsTabs(capabilities({ canManageTerms: true })).map((tab) => tab.id),
    ).toEqual(["homepage", "footer", "terms", "lists", "attendance-privacy", "history"]);
    expect(
      availableSettingsTabs(
        capabilities({
          canManageTerms: true,
          canManageAccounts: true,
          canManageRoster: true,
          canManageEmail: true,
        }),
      ).map((tab) => tab.id),
    ).toEqual([
      "homepage",
      "footer",
      "terms",
      "lists",
      "attendance-privacy",
      "accounts",
      "roster",
      "email",
      "history",
    ]);
    for (const value of [undefined, null, "unknown", "", "terms", "accounts", "roster", "email"])
      expect(resolveSettingsTab(value, capabilities())).toBe("homepage");
    expect(resolveSettingsTab("terms", capabilities({ canManageTerms: true }))).toBe("terms");
    expect(resolveSettingsTab("accounts", capabilities({ canManageAccounts: true }))).toBe(
      "accounts",
    );
    expect(resolveSettingsTab("roster", capabilities({ canManageRoster: true }))).toBe("roster");
    expect(resolveSettingsTab("email", capabilities({ canManageEmail: true }))).toBe("email");
    expect(
      resolveSettingsTab(
        "email",
        capabilities({ canManageTerms: true, canManageAccounts: true, canManageRoster: true }),
      ),
    ).toBe("homepage");
    expect(resolveSettingsTab("history", capabilities())).toBe("history");
  });

  it("resolves every legacy anchor to its panel", () => {
    for (const hash of [
      "homepage-hero",
      "announcements",
      "section-titles",
      "homepage-sections",
      "amount-privacy",
    ])
      expect(settingsHashTab(hash)).toBe("homepage");
    for (const hash of ["recent-changes", "reset-everything"])
      expect(settingsHashTab(hash)).toBe("history");
    expect(settingsHashTab("footer")).toBe("footer");
    expect(settingsHashTab("terms")).toBe("terms");
    expect(settingsHashTab("lists")).toBe("lists");
    expect(settingsHashTab("attendance-privacy")).toBe("attendance-privacy");
    expect(settingsHashTab("officer-accounts")).toBe("accounts");
    expect(settingsHashTab("student-roster")).toBe("roster");
    expect(settingsHashTab("email-smtp")).toBe("email");
    expect(settingsHashTab("other")).toBeNull();
  });

  it("marks only the tab that owns each changed field", () => {
    const baseline = structuredClone(DEFAULT_SITE_SETTINGS);
    expect(dirtySettingsTabs(baseline, baseline, false)).toEqual({
      homepage: false,
      footer: false,
      terms: false,
      lists: false,
      "attendance-privacy": false,
      history: false,
    });
    for (const field of SITE_SETTINGS_STRING_FIELDS) {
      const tab = settingsFieldTab(field);
      if (!tab) continue;
      const dirty = dirtySettingsTabs({ ...baseline, [field]: "Changed text" }, baseline, false);
      expect(
        Object.entries(dirty)
          .filter(([, value]) => value)
          .map(([key]) => key),
        field,
      ).toEqual([tab]);
    }
    expect(
      dirtySettingsTabs({ ...baseline, showEvents: !baseline.showEvents }, baseline, false)
        .homepage,
    ).toBe(true);
    expect(dirtySettingsTabs({ ...baseline, sections: ["hero"] }, baseline, false).homepage).toBe(
      true,
    );
    const optionLists = structuredClone(baseline.optionLists!);
    optionLists.financeCategories[0]!.label = "Renamed";
    expect(dirtySettingsTabs({ ...baseline, optionLists }, baseline, false).lists).toBe(true);
    const attendancePrivacyNotice = { ...baseline.attendancePrivacyNotice!, version: "2026.2" };
    expect(dirtySettingsTabs({ ...baseline, attendancePrivacyNotice }, baseline, false)).toEqual({
      ...dirtySettingsTabs(baseline, baseline, false),
      "attendance-privacy": true,
    });
    expect(dirtySettingsTabs(baseline, baseline, true).history).toBe(true);
  });

  it("returns to a privacy-only draft and keeps the existing mixed-draft priority", () => {
    const baseline = structuredClone(DEFAULT_SITE_SETTINGS);
    const draft = {
      ...baseline,
      attendancePrivacyNotice: {
        ...baseline.attendancePrivacyNotice!,
        controller: "Test council desk",
      },
    };
    const privacyOnly = dirtySettingsTabs(draft, baseline, false);
    expect(returnToSiteSettingsTab(privacyOnly)).toBe("attendance-privacy");
    expect(returnToSiteSettingsTab({ ...privacyOnly, lists: true })).toBe("lists");
    expect(returnToSiteSettingsTab({ ...privacyOnly, lists: true, footer: true })).toBe("footer");
    expect(
      returnToSiteSettingsTab({ ...privacyOnly, lists: true, footer: true, homepage: true }),
    ).toBe("homepage");
  });

  it("reveals errors in tab order and handles version conflicts separately", () => {
    expect(
      firstSettingsError({
        optionLists: "Lists error",
        footerStatementLine1: "Footer error",
        heroCopy: "Homepage error",
      }),
    ).toBe("heroCopy");
    expect(
      firstSettingsError({ optionLists: "Lists error", footerStatementLine1: "Footer error" }),
    ).toBe("footerStatementLine1");
    expect(firstSettingsError({ version: "Reload" })).toBe("version");
    expect(settingsFieldTab("optionLists")).toBe("lists");
    expect(settingsFieldTab("attendancePrivacyNotice.controller")).toBe("attendance-privacy");
    expect(settingsFieldTab("sections")).toBe("homepage");
    expect(settingsFieldTab("version")).toBeNull();
  });
});
