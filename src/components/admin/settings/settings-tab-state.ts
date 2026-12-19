import { SITE_SETTINGS_STRING_FIELDS, type SiteSettings } from "@/domain/site-settings";

const SETTINGS_TABS = [
  { id: "homepage", label: "Homepage", short: "Homepage" },
  { id: "footer", label: "Footer", short: "Footer" },
  { id: "terms", label: "Terms", short: "Terms", capability: "canManageTerms" },
  { id: "lists", label: "Lists", short: "Lists" },
  { id: "attendance-privacy", label: "Attendance privacy", short: "Privacy" },
  { id: "accounts", label: "Officer accounts", short: "Accounts", capability: "canManageAccounts" },
  { id: "roster", label: "Student roster", short: "Roster", capability: "canManageRoster" },
  { id: "email", label: "Email (SMTP)", short: "Email", capability: "canManageEmail" },
  { id: "history", label: "History", short: "History" },
] as const;

export type SettingsTab = (typeof SETTINGS_TABS)[number]["id"];
export type SiteSettingsTab = Exclude<SettingsTab, "accounts" | "roster" | "email">;

export type SettingsCapabilities = Readonly<{
  canManageTerms: boolean;
  canManageAccounts: boolean;
  canManageRoster: boolean;
  canManageEmail: boolean;
}>;

export function isSiteSettingsTab(tab: string): tab is SiteSettingsTab {
  return (
    tab === "homepage" ||
    tab === "footer" ||
    tab === "terms" ||
    tab === "lists" ||
    tab === "attendance-privacy" ||
    tab === "history"
  );
}

export function availableSettingsTabs(capabilities: SettingsCapabilities) {
  return SETTINGS_TABS.filter((tab) => !("capability" in tab) || capabilities[tab.capability]);
}

export function resolveSettingsTab(
  value: string | null | undefined,
  capabilities: SettingsCapabilities,
): SettingsTab {
  return availableSettingsTabs(capabilities).find((tab) => tab.id === value)?.id ?? "homepage";
}

export function settingsHashTab(hash: string): SettingsTab | null {
  switch (hash) {
    case "homepage-hero":
    case "announcements":
    case "homepage-sections":
    case "amount-privacy":
    case "section-titles":
      return "homepage";
    case "footer":
      return "footer";
    case "terms":
      return "terms";
    case "lists":
    case "student-detail-placeholders":
      return "lists";
    case "attendance-privacy":
      return "attendance-privacy";
    case "officer-accounts":
      return "accounts";
    case "student-roster":
      return "roster";
    case "email-smtp":
      return "email";
    case "recent-changes":
    case "reset-everything":
      return "history";
    default:
      return null;
  }
}

export function settingsFieldTab(field: string): SiteSettingsTab | null {
  if (
    field === "optionLists" ||
    field === "studentDetailPlaceholders" ||
    field.startsWith("studentDetailPlaceholders.") ||
    field.startsWith("studentDetailPlaceholders-")
  )
    return "lists";
  if (field.split(".")[0] === "attendancePrivacyNotice") return "attendance-privacy";
  if (field === "resetAll") return "history";
  if (field.startsWith("footer") || field === "tagline" || field === "boardTitle") return "footer";
  if (
    field === "sections" ||
    field === "showEvents" ||
    field === "showPayments" ||
    field === "showAttendance" ||
    field === "amountMasking" ||
    field === "showAnnouncements" ||
    field === "announcementCount" ||
    SITE_SETTINGS_STRING_FIELDS.some((key) => key === field)
  )
    return "homepage";
  return null;
}

export function dirtySettingsTabs(
  draft: SiteSettings,
  baseline: SiteSettings,
  resetAll: boolean,
): Record<SiteSettingsTab, boolean> {
  const dirty = {
    homepage: false,
    footer: false,
    terms: false,
    lists: false,
    "attendance-privacy":
      JSON.stringify(draft.attendancePrivacyNotice) !==
      JSON.stringify(baseline.attendancePrivacyNotice),
    history: resetAll,
  };
  for (const field of SITE_SETTINGS_STRING_FIELDS) {
    const tab = settingsFieldTab(field);
    if (tab && draft[field] !== baseline[field]) dirty[tab] = true;
  }
  dirty.homepage ||=
    draft.showEvents !== baseline.showEvents ||
    draft.showPayments !== baseline.showPayments ||
    draft.showAttendance !== baseline.showAttendance ||
    draft.amountMasking !== baseline.amountMasking ||
    draft.showAnnouncements !== baseline.showAnnouncements ||
    draft.announcementCount !== baseline.announcementCount ||
    draft.sections.join("\u0000") !== baseline.sections.join("\u0000");
  dirty.lists =
    JSON.stringify(draft.optionLists) !== JSON.stringify(baseline.optionLists) ||
    JSON.stringify(draft.studentDetailPlaceholders) !==
      JSON.stringify(baseline.studentDetailPlaceholders);
  return dirty;
}

export function returnToSiteSettingsTab(dirty: Readonly<Record<SiteSettingsTab, boolean>>) {
  if (dirty.homepage) return "homepage";
  if (dirty.footer) return "footer";
  if (dirty.lists) return "lists";
  return dirty["attendance-privacy"] ? "attendance-privacy" : "lists";
}

export function firstSettingsError(errors: Readonly<Record<string, unknown>>): string | undefined {
  const fields = Object.keys(errors);
  for (const tab of SETTINGS_TABS) {
    const field = fields.find((field) => settingsFieldTab(field) === tab.id);
    if (field) return field;
  }
  return fields[0];
}
