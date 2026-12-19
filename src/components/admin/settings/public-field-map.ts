import type { SiteSettingsStringField } from "@/domain/site-settings";
export type PublicSettingField = {
  key: SiteSettingsStringField;
  label: string;
  route: string;
  selector: string;
  attribute?: string;
};
/** Each editable text field names one observable public output. */
export const PUBLIC_SETTING_FIELDS: readonly PublicSettingField[] = [
  { key: "heroHeadline", label: "Big headline", route: "/", selector: "#hero-title" },
  { key: "heroCopy", label: "Short introduction", route: "/", selector: ".home-hero-lede" },
  {
    key: "announcementTitle",
    label: "Announcement title",
    route: "/",
    selector: "#public-announcement-title",
  },
  {
    key: "announcementBody",
    label: "Announcement message",
    route: "/",
    selector: ".public-announcement > p",
  },
  {
    key: "projectsTitle",
    label: "Projects section heading (homepage)",
    route: "/",
    selector: "#projects-heading",
  },
  {
    key: "projectsSubtitle",
    label: "Projects section introduction (homepage)",
    route: "/",
    selector: "#projects .hero-copy",
  },
  {
    key: "fundsTitle",
    label: "Finance section heading (homepage)",
    route: "/",
    selector: "#funds-title",
  },
  {
    key: "fundsSubtitle",
    label: "Finance section introduction (homepage)",
    route: "/",
    selector: "#funds .public-section-heading > p",
  },
  {
    key: "documentsTitle",
    label: "Documents section heading (homepage)",
    route: "/",
    selector: "#documents-title",
  },
  {
    key: "documentsSubtitle",
    label: "Documents section introduction (homepage)",
    route: "/",
    selector: "#documents .docs-section-head > div > p",
  },
  {
    key: "officersTitle",
    label: "Officers section heading (homepage)",
    route: "/",
    selector: "#officers-title",
  },
  {
    key: "officersSubtitle",
    label: "Officers section introduction (homepage)",
    route: "/",
    selector: "#officers .section-head > p",
  },
  {
    key: "eventsTitle",
    label: "Events page heading",
    route: "/events",
    selector: "#events-heading",
  },
  {
    key: "eventsSubtitle",
    label: "Events page introduction",
    route: "/events",
    selector: ".event-index-heading > p",
  },
  {
    key: "footerStatementLine1",
    label: "Footer statement line 1",
    route: "/",
    selector: ".public-footer-statement",
  },
  {
    key: "footerStatementLine2",
    label: "Footer statement line 2",
    route: "/",
    selector: ".public-footer-statement",
  },
  {
    key: "footerStatementLine3",
    label: "Footer statement line 3",
    route: "/",
    selector: ".public-footer-statement",
  },
  {
    key: "footerStatementLine4",
    label: "Footer statement line 4",
    route: "/",
    selector: ".public-footer-statement",
  },
  {
    key: "footerOrganization",
    label: "Organization name",
    route: "/",
    selector: ".public-footer-meta > strong",
  },
  {
    key: "footerAddress",
    label: "Address line",
    route: "/",
    selector: ".public-footer-meta > span",
  },
  { key: "tagline", label: "Tagline", route: "/", selector: ".public-footer-brand-copy > small" },
  {
    key: "boardTitle",
    label: "Portal title",
    route: "/",
    selector: ".public-footer-brand",
    attribute: "aria-label",
  },
];
export const PUBLIC_SETTING_FIELD_MAP = new Map(PUBLIC_SETTING_FIELDS.map((f) => [f.key, f]));
