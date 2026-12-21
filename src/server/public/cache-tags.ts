export const PUBLIC_BOARD_TAG = "public-board";
export const PUBLIC_TERMS_TAG = "public-terms";
export const PUBLIC_EVENTS_TAG = "public-events";
export const SITE_SETTINGS_TAG = "site-settings";
export const PUBLIC_SITE_ACTIVITY_TAG = "public-site-activity";
export const PUBLIC_PAYABLES_TAG = "public-payables";
export const PUBLIC_ATTENDANCE_LINKS_TAG = "event-attendance-public";

export const PUBLIC_EVENTS_TAGS = [PUBLIC_TERMS_TAG, PUBLIC_EVENTS_TAG];

export const PUBLIC_BOARD_TAGS = [
  PUBLIC_BOARD_TAG,
  PUBLIC_TERMS_TAG,
  "public-projects",
  PUBLIC_EVENTS_TAG,
  "public-officers",
  "public-finances",
  "public-documents",
];

export function publicTagsForAdminSection(section: string): readonly string[] {
  switch (section) {
    case "projects":
      return [PUBLIC_BOARD_TAG, "public-projects"];
    case "events":
      return [PUBLIC_BOARD_TAG, PUBLIC_EVENTS_TAG];
    case "officers":
    case "meetings":
      return [PUBLIC_BOARD_TAG, "public-officers"];
    case "finances":
      return [PUBLIC_BOARD_TAG, "public-finances"];
    case "records":
      return [PUBLIC_BOARD_TAG, "public-documents"];
    case "settings":
      return [PUBLIC_BOARD_TAG, PUBLIC_TERMS_TAG, SITE_SETTINGS_TAG];
    case "payments":
      return [PUBLIC_PAYABLES_TAG];
    case "event-attendance":
      return [PUBLIC_ATTENDANCE_LINKS_TAG];
    default:
      return [];
  }
}
