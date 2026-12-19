import { describe, expect, it } from "vitest";
import {
  DEFAULT_SITE_SETTINGS,
  parseSiteSettings,
  type SiteSettings,
} from "@/domain/site-settings";
import {
  announcementVisibility,
  describeSettingsChange,
  ensureAnnouncementsSection,
  moveHomepageSection,
  setAnnouncementVisible,
  settingsCounter,
  validHomepageSectionOrder,
  validateSettingsDraft,
} from "@/components/admin/settings/settings-helpers";

describe("settings form helpers", () => {
  it("keeps the hero fixed while moving visible homepage sections", () => {
    const sections = [...DEFAULT_SITE_SETTINGS.sections];

    expect(moveHomepageSection(sections, "officers", -1)).toEqual([
      "hero",
      "services",
      "projects",
      "funds",
      "officers",
      "documents",
      "announcements",
    ]);
    expect(moveHomepageSection(sections, "hero", 1)).toEqual(sections);
    expect(moveHomepageSection(["hero", "projects"], "projects", 1)).toEqual(["hero", "projects"]);
  });

  it("reports validator-aligned UTF-16 limits", () => {
    expect(settingsCounter("hello", 5)).toEqual({
      length: 5,
      tooLongBy: 0,
      text: "5/5 characters",
    });
    expect(settingsCounter("123456", 5)).toEqual({
      length: 6,
      tooLongBy: 1,
      text: "Too long by 1 character",
    });
    expect(settingsCounter("😀", 1).length).toBe(2);
  });

  it("blocks overlong fields and invalid announcement counts", () => {
    const draft = {
      ...DEFAULT_SITE_SETTINGS,
      heroHeadline: "x".repeat(281),
      announcementCount: 11,
    };

    expect(validateSettingsDraft(draft)).toEqual({
      heroHeadline: "Use no more than 280 characters.",
      announcementCount: "Enter a whole number from 1 to 10.",
    });
  });

  it("rejects forged homepage orderings without Hero first or with duplicates", () => {
    expect(validHomepageSectionOrder(DEFAULT_SITE_SETTINGS.sections)).toBe(true);
    expect(validHomepageSectionOrder(["projects", "hero"])).toBe(false);
    expect(validHomepageSectionOrder(["hero", "projects", "projects"])).toBe(false);
    expect(validHomepageSectionOrder(["hero", "unknown"])).toBe(false);
  });
});

describe("announcement visibility", () => {
  it("keeps announcements in sections at the same position when toggled", () => {
    const sections = [...DEFAULT_SITE_SETTINGS.sections];
    const position = sections.indexOf("announcements");

    const hidden = setAnnouncementVisible(DEFAULT_SITE_SETTINGS, false);
    expect(hidden.showAnnouncements).toBe(false);
    expect(hidden.sections).toEqual(sections);
    expect(hidden.sections.indexOf("announcements")).toBe(position);

    const shown = setAnnouncementVisible(hidden, true);
    expect(shown.showAnnouncements).toBe(true);
    expect(shown.sections).toEqual(sections);
  });

  it("appends a legacy missing announcements section at the end", () => {
    const legacy: SiteSettings = {
      ...DEFAULT_SITE_SETTINGS,
      sections: ["hero", "projects", "funds", "documents", "officers"],
    };
    const ensured = ensureAnnouncementsSection(legacy);
    expect(ensured.sections).toEqual([
      "hero",
      "projects",
      "funds",
      "documents",
      "officers",
      "announcements",
    ]);
    expect(legacy.sections).toEqual(["hero", "projects", "funds", "documents", "officers"]);
  });

  it("leaves a draft that already lists announcements untouched", () => {
    expect(ensureAnnouncementsSection(DEFAULT_SITE_SETTINGS)).toBe(DEFAULT_SITE_SETTINGS);
  });

  it("reports shown, hidden and waiting-for-custom-text", () => {
    expect(announcementVisibility(DEFAULT_SITE_SETTINGS)).toBe("waiting-for-custom-text");
    expect(announcementVisibility({ ...DEFAULT_SITE_SETTINGS, showAnnouncements: false })).toBe(
      "hidden",
    );
    expect(
      announcementVisibility({
        ...DEFAULT_SITE_SETTINGS,
        announcementTitle: "Caravan starts Monday",
      }),
    ).toBe("shown");
    expect(
      announcementVisibility({
        ...DEFAULT_SITE_SETTINGS,
        announcementBody: "Meet at the gym at 8am.",
      }),
    ).toBe("shown");
  });
});

describe("describeSettingsChange", () => {
  it("names up to three changed fields by their visible labels", () => {
    expect(
      describeSettingsChange(DEFAULT_SITE_SETTINGS, {
        ...DEFAULT_SITE_SETTINGS,
        heroHeadline: "New headline",
        footerQuote: "New quote",
      }),
    ).toBe("admin changed Big headline, Footer quote");
  });

  it("summarises more than three changed fields with a count", () => {
    expect(
      describeSettingsChange(DEFAULT_SITE_SETTINGS, {
        ...DEFAULT_SITE_SETTINGS,
        heroHeadline: "New headline",
        footerQuote: "New quote",
        tagline: "New tagline",
        boardTitle: "New title",
        heroCopy: "New intro",
      }),
    ).toBe("admin changed Big headline, Short introduction and 3 more");
  });

  it("names a reset to defaults", () => {
    expect(
      describeSettingsChange(
        { ...DEFAULT_SITE_SETTINGS, heroHeadline: "Edited" },
        DEFAULT_SITE_SETTINGS,
      ),
    ).toBe("admin reset all settings to their starting values");
  });

  it("falls back to the generic text when nothing detectable changed", () => {
    expect(describeSettingsChange(DEFAULT_SITE_SETTINGS, { ...DEFAULT_SITE_SETTINGS })).toBe(
      "admin saved settings",
    );
  });

  it("never throws on unknown shapes", () => {
    expect(describeSettingsChange(null, 5)).toBe("admin saved settings");
    expect(describeSettingsChange(undefined, undefined)).toBe("admin saved settings");
    expect(describeSettingsChange("saved", ["hero"])).toBe("admin saved settings");
    expect(describeSettingsChange(null, null)).toBe("admin saved settings");
  });

  it("tolerates older settings objects that lack the footer statement keys", () => {
    const legacy = { ...DEFAULT_SITE_SETTINGS } as unknown as Record<string, unknown>;
    for (const key of [
      "footerStatementLine1",
      "footerStatementLine2",
      "footerStatementLine3",
      "footerStatementLine4",
    ])
      delete legacy[key];
    // The counter behind each footer field must not throw on undefined (rule 16).
    expect(settingsCounter(legacy.footerStatementLine4 as string | undefined)).toEqual({
      length: 0,
      tooLongBy: 0,
      text: "0/280 characters",
    });
    // An older stored record parses back to the four default lines.
    expect(parseSiteSettings(legacy)).toMatchObject({
      footerStatementLine1: "Transparency creates",
      footerStatementLine2: "trust.",
      footerStatementLine3: "Accountability builds",
      footerStatementLine4: "leadership.",
    });
    // Validation reports ordinary field errors for the missing lines, never throws.
    const errors = validateSettingsDraft(legacy as unknown as SiteSettings);
    for (const key of [
      "footerStatementLine1",
      "footerStatementLine2",
      "footerStatementLine3",
      "footerStatementLine4",
    ] as const)
      expect(errors[key]).toContain("Footer statement line");
  });
});
