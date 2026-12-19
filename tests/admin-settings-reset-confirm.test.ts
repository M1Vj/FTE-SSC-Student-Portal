import { describe, expect, it } from "vitest";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";
import { hasUnsavedSettingsEdits } from "@/components/admin/settings/settings-helpers";

describe("settings dirty and reset state", () => {
  it("treats defaults as clean", () => {
    expect(
      hasUnsavedSettingsEdits({ ...DEFAULT_SITE_SETTINGS }, { ...DEFAULT_SITE_SETTINGS }),
    ).toBe(false);
  });

  it("marks every supported setting category as dirty", () => {
    expect(
      hasUnsavedSettingsEdits(
        { ...DEFAULT_SITE_SETTINGS, boardTitle: "A different board" },
        DEFAULT_SITE_SETTINGS,
      ),
    ).toBe(true);
    expect(
      hasUnsavedSettingsEdits(
        { ...DEFAULT_SITE_SETTINGS, showAnnouncements: false },
        DEFAULT_SITE_SETTINGS,
      ),
    ).toBe(true);
    expect(
      hasUnsavedSettingsEdits(
        { ...DEFAULT_SITE_SETTINGS, announcementCount: 4 },
        DEFAULT_SITE_SETTINGS,
      ),
    ).toBe(true);
    expect(
      hasUnsavedSettingsEdits(
        {
          ...DEFAULT_SITE_SETTINGS,
          sections: ["hero", "funds", "projects", "documents", "officers", "announcements"],
        },
        DEFAULT_SITE_SETTINGS,
      ),
    ).toBe(true);
  });

  it("resetting a draft to the shared defaults clears its dirty state", () => {
    const edited = { ...DEFAULT_SITE_SETTINGS, footerQuote: "A new footer quote" };
    expect(hasUnsavedSettingsEdits(edited, DEFAULT_SITE_SETTINGS)).toBe(true);
    expect(hasUnsavedSettingsEdits({ ...DEFAULT_SITE_SETTINGS }, DEFAULT_SITE_SETTINGS)).toBe(
      false,
    );
  });
});
