import { DEFAULT_SITE_SETTINGS, type SiteSectionKey, type SiteSettings } from "./site-settings";

export const NAVIGABLE_HOME_SECTIONS = ["projects", "funds", "documents", "officers"] as const;

export type NavigableHomeSection = (typeof NAVIGABLE_HOME_SECTIONS)[number];

export function homeSectionOrder(sections: readonly SiteSectionKey[]): SiteSectionKey[] {
  return sections.includes("hero") ? [...sections] : ["hero", ...sections];
}

export function visibleNavigableSections(
  sections: readonly SiteSectionKey[],
): NavigableHomeSection[] {
  return NAVIGABLE_HOME_SECTIONS.filter((section) => sections.includes(section));
}

export function customHeroHeadline(settings: SiteSettings) {
  const headline = settings.heroHeadline.trim();
  return headline || undefined;
}

export function hasCustomAnnouncement(settings: SiteSettings) {
  return (
    settings.showAnnouncements &&
    (settings.announcementTitle !== DEFAULT_SITE_SETTINGS.announcementTitle ||
      settings.announcementBody !== DEFAULT_SITE_SETTINGS.announcementBody)
  );
}
