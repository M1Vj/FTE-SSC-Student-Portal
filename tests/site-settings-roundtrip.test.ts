import { describe, expect, it } from "vitest";
import {
  DEFAULT_SITE_SETTINGS,
  parseSiteSettings,
  siteSettingsToRow,
  validateSiteSettings,
} from "@/domain/site-settings";

// Round-trip: admin form payload → validate → public read (Supabase row
// shape) → render-override readiness (mirrors app/(site)/(public)/page.tsx flags).
describe("site settings contract round-trip", () => {
  const formPayload = {
    ...DEFAULT_SITE_SETTINGS,
    sections: [...DEFAULT_SITE_SETTINGS.sections],
    heroHeadline: "Students First. Records Open.",
    announcementTitle: "Midterm audit published",
    projectsTitle: "Council initiatives",
    projectsSubtitle: "Follow the work behind every project.",
    footerOrganization: "FTE Student Council",
    footerAddress: "Baybay City, Leyte",
    attendancePrivacyNotice: {
      ...DEFAULT_SITE_SETTINGS.attendancePrivacyNotice!,
      version: "2026.2",
    },
  };

  it("validates a form payload without errors", () => {
    const result = validateSiteSettings(formPayload);
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.value).toMatchObject({
      councilId: "fte-ssc",
      heroHeadline: "Students First. Records Open.",
    });
  });

  it.each([{ sections: ["projects"] }, { sections: ["projects", "hero"] }])(
    "rejects a new section order without Hero first: $sections",
    ({ sections }) => {
      const checked = validateSiteSettings({ ...formPayload, sections });
      expect(checked.ok).toBe(false);
      expect(checked.value).toBeNull();
      expect(checked.errors).toContain("Keep Hero first in the homepage section order.");
    },
  );

  it.each([{ sections: ["hero"] }, { sections: ["hero", "projects"] }])(
    "preserves a valid new section order: $sections",
    ({ sections }) => {
      expect(validateSiteSettings({ ...formPayload, sections }).value?.sections).toEqual(sections);
    },
  );

  it("can save an old section order after reading it", () => {
    const fromOldRow = parseSiteSettings({ ...formPayload, sections: ["projects"] });
    expect(fromOldRow.sections).toEqual(["hero", "projects"]);
    expect(validateSiteSettings(fromOldRow).value?.sections).toEqual(fromOldRow.sections);
  });

  it("survives validate → snake_case row → public parse unchanged", () => {
    const validated = validateSiteSettings(formPayload);
    expect(validated.ok).toBe(true);
    if (!validated.ok || !validated.value) throw new Error("must validate");
    const value = validated.value;

    // Supabase `select=*` returns snake_case columns.
    const dbRow = {
      council_id: value.councilId,
      academic_year: value.academicYear,
      current_term: value.currentTerm,
      board_title: value.boardTitle,
      tagline: value.tagline,
      footer_quote: value.footerQuote,
      hero_headline: value.heroHeadline,
      hero_copy: value.heroCopy,
      primary_cta: value.primaryCta,
      secondary_cta: value.secondaryCta,
      featured_initiative: value.featuredInitiative,
      featured_event: value.featuredEvent,
      announcement_title: value.announcementTitle,
      announcement_body: value.announcementBody,
      projects_title: value.projectsTitle,
      projects_subtitle: value.projectsSubtitle,
      funds_title: value.fundsTitle,
      funds_subtitle: value.fundsSubtitle,
      documents_title: value.documentsTitle,
      documents_subtitle: value.documentsSubtitle,
      officers_title: value.officersTitle,
      officers_subtitle: value.officersSubtitle,
      events_title: value.eventsTitle,
      events_subtitle: value.eventsSubtitle,
      footer_organization: value.footerOrganization,
      footer_address: value.footerAddress,
      show_announcements: value.showAnnouncements,
      show_events: value.showEvents,
      announcement_count: value.announcementCount,
      option_lists: value.optionLists,
      attendance_privacy_notice: value.attendancePrivacyNotice,
      sections: [...value.sections],
    };
    expect(parseSiteSettings(dbRow, "fte-ssc")).toEqual(value);
    expect(parseSiteSettings(siteSettingsToRow(value), "fte-ssc")).toEqual(value);
  });

  it("drives the page render-override flags", () => {
    const parsed = parseSiteSettings(
      {
        ...DEFAULT_SITE_SETTINGS,
        hero_headline: "Students First. Records Open.",
        sections: [...DEFAULT_SITE_SETTINGS.sections],
      },
      "fte-ssc",
    );
    // Same predicates as app/(site)/(public)/page.tsx readiness flags.
    expect(parsed.heroHeadline).not.toBe(DEFAULT_SITE_SETTINGS.heroHeadline);
    const pristine = parseSiteSettings(undefined, "fte-ssc");
    expect(pristine.heroHeadline).toBe(DEFAULT_SITE_SETTINGS.heroHeadline);
    expect(pristine).toEqual({ ...DEFAULT_SITE_SETTINGS, councilId: "fte-ssc" });
  });

  it("rejects bad payloads and falls back on bad rows, never throwing", () => {
    expect(validateSiteSettings(null).ok).toBe(false);
    expect(validateSiteSettings({ ...formPayload, councilId: "other" }).ok).toBe(false);
    expect(
      validateSiteSettings({ ...formPayload, sections: ["hero", "hero"] }).errors.join(" "),
    ).toMatch(/duplicate/i);
    expect(parseSiteSettings({ heroHeadline: "<script>" })).toEqual({
      ...DEFAULT_SITE_SETTINGS,
      optionListsAvailable: false,
    });
  });

  it("keeps current public section and footer copy as defaults", () => {
    expect(DEFAULT_SITE_SETTINGS).toMatchObject({
      heroHeadline: "Open governance. Informed students.",
      heroCopy: "Follow your council’s projects, spending, documents, and events.",
      tagline: "Student Portal",
      primaryCta: "Explore the Student Portal",
      projectsTitle: "Projects",
      projectsSubtitle: "Browse project status, timelines, spending, and supporting documents.",
      fundsTitle: "Public Finance",
      fundsSubtitle: "Where the council's funds came from and where every peso went this term.",
      documentsTitle: "Documents",
      documentsSubtitle: "Supporting records stay linked to the finance view.",
      officersTitle: "Officers",
      officersSubtitle:
        "The student leaders accountable for this term, with their meeting attendance.",
      eventsTitle: "Events",
      eventsSubtitle: "",
      footerOrganization: "Faculty of Teacher Education Supreme Student Council",
      footerAddress: "Visayas State University · Baybay City, Leyte",
    });
  });

  it("validates new copy with the same no-markup and length rules", () => {
    expect(
      validateSiteSettings({ ...formPayload, projectsTitle: "<b>Projects</b>" }).errors,
    ).toContain("projectsTitle must not contain markup or script content.");
    expect(
      validateSiteSettings({ ...formPayload, footerAddress: "x".repeat(281) }).errors,
    ).toContain("footerAddress must be at most 280 characters.");
    expect(parseSiteSettings({ projects_title: "javascript:alert(1)" }).projectsTitle).toBe(
      DEFAULT_SITE_SETTINGS.projectsTitle,
    );
  });
});
