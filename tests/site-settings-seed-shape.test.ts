import { describe, expect, it } from "vitest";
import { COUNCIL_ID, DEFAULT_SITE_SETTINGS, parseSiteSettings } from "@/domain/site-settings";

// Real-shape seed test: parses a row shaped exactly like the
// public.site_settings row in supabase/seed.sql (snake_case canonical columns
// from 20260926000003_site_settings_canonical.sql plus the legacy columns) and
// asserts the seed's non-default values survive the parse. If seed.sql changes
// these values, update both sides together.
const SEED_ROW = {
  council_id: "fte-ssc",
  hero_eyebrow: "Open governance · informed students",
  hero_title_line1: "Open governance.",
  hero_title_line2: "Informed students.",
  announcement: null,
  sections: ["projects", "funds", "documents", "officers"],
  academic_year: "AY 2026–2027",
  current_term: "First Semester · Local Seed",
  board_title: "FTE-SSC Transparency Board — Local Seed",
  tagline: "Open books. Verified spending.",
  footer_quote: "Seed footer: transparency creates trust.",
  hero_headline: "Open governance. Informed students.",
  hero_copy: "Follow your council’s projects, spending, documents, and events.",
  primary_cta: "Browse Projects",
  secondary_cta: "See the Spending",
  featured_initiative: "teaching-laboratory-revitalization",
  featured_event: "FTE Learning Caravan 2026",
  announcement_title: "Seed announcement",
  announcement_body: "Seeded while the local stack is up.",
  show_announcements: true,
  announcement_count: 4,
};

describe("site settings seed row (real shape)", () => {
  it("parses the seeded canonical values, not the defaults", () => {
    const settings = parseSiteSettings(SEED_ROW, COUNCIL_ID);
    expect(settings.boardTitle).toBe("FTE-SSC Transparency Board — Local Seed");
    expect(settings.boardTitle).not.toBe(DEFAULT_SITE_SETTINGS.boardTitle);
    expect(settings.currentTerm).toBe("First Semester · Local Seed");
    expect(settings.tagline).toBe("Open books. Verified spending.");
    expect(settings.tagline).not.toBe(DEFAULT_SITE_SETTINGS.tagline);
    expect(settings.heroHeadline).toBe("Open governance. Informed students.");
    expect(settings.heroCopy).toBe(
      "Follow your council’s projects, spending, documents, and events.",
    );
    expect(settings.primaryCta).toBe("Browse Projects");
    expect(settings.secondaryCta).toBe("See the Spending");
    expect(settings.announcementTitle).toBe("Seed announcement");
    expect(settings.announcementBody).toBe("Seeded while the local stack is up.");
    expect(settings.announcementCount).toBe(4);
    expect(settings.showAnnouncements).toBe(true);
    // The seeded row (like the column default in core.sql) omits Hero. The
    // reader puts Hero back first, because a hero-less order is one the admin
    // form cannot submit.
    expect(settings.sections).toEqual(["hero", "projects", "funds", "documents", "officers"]);
    expect(settings.sections).not.toEqual(["projects", "funds", "documents", "officers"]);
  });
});
