import {
  ALLOWED_SECTIONS,
  validateOptionLists,
  validateAttendancePrivacyNotice,
  DEFAULT_SITE_SETTINGS,
  SITE_SETTINGS_STRING_FIELDS,
  SITE_SETTINGS_STRING_LIMIT,
  type AllowedSection,
  type SiteSettings,
  type SiteSettingsStringField,
} from "@/domain/site-settings";
import {
  validateStudentDetailPlaceholders,
  type StudentDetailPlaceholderField,
} from "@/domain/student-detail-placeholders";

export type SettingsFieldErrors = Partial<
  Record<
    | SiteSettingsStringField
    | "announcementCount"
    | "sections"
    | "optionLists"
    | "studentDetailPlaceholders"
    | `studentDetailPlaceholders.${StudentDetailPlaceholderField}`
    | "attendancePrivacyNotice"
    | `attendancePrivacyNotice.${keyof NonNullable<SiteSettings["attendancePrivacyNotice"]>}`,
    string
  >
>;

/** Visible labels for the settings form fields, shared by the form and change descriptions. */
export const FIELD_LABELS: Readonly<
  Partial<
    Record<
      | SiteSettingsStringField
      | "sections"
      | "showAnnouncements"
      | "showEvents"
      | "showPayments"
      | "showAttendance"
      | "optionLists"
      | "studentDetailPlaceholders"
      | "attendancePrivacyNotice"
      | "amountMasking",
      string
    >
  >
> = {
  optionLists: "Lists",
  studentDetailPlaceholders: "Student detail placeholders",
  attendancePrivacyNotice: "Attendance privacy notice",
  boardTitle: "Portal title",
  tagline: "Tagline",
  footerQuote: "Footer quote",
  footerStatementLine1: "Footer statement line 1",
  footerStatementLine2: "Footer statement line 2",
  footerStatementLine3: "Footer statement line 3",
  footerStatementLine4: "Footer statement line 4",
  footerOrganization: "Organization name",
  footerAddress: "Address line",
  heroHeadline: "Big headline",
  heroCopy: "Short introduction",
  announcementTitle: "Announcement title",
  announcementBody: "Announcement message",
  projectsTitle: "Projects title",
  projectsSubtitle: "Projects introduction",
  fundsTitle: "Finances title",
  fundsSubtitle: "Finances introduction",
  documentsTitle: "Documents title",
  documentsSubtitle: "Documents introduction",
  officersTitle: "Officers title",
  officersSubtitle: "Officers introduction",
  eventsTitle: "Events title",
  eventsSubtitle: "Events introduction",
  sections: "Homepage sections",
  showAnnouncements: "Show the announcement on the homepage",
  showEvents: "Show events in the homepage hero",
  showPayments: "Show Payments in Student services",
  showAttendance: "Show Attendance in Student services",
  amountMasking: "Amount privacy",
};

export function hasUnsavedSettingsEdits(current: SiteSettings, baseline: SiteSettings): boolean {
  return (
    JSON.stringify(current.optionLists) !== JSON.stringify(baseline.optionLists) ||
    JSON.stringify(current.studentDetailPlaceholders) !==
      JSON.stringify(baseline.studentDetailPlaceholders) ||
    JSON.stringify(current.attendancePrivacyNotice) !==
      JSON.stringify(baseline.attendancePrivacyNotice) ||
    SITE_SETTINGS_STRING_FIELDS.some((field) => current[field] !== baseline[field]) ||
    current.showAnnouncements !== baseline.showAnnouncements ||
    current.showEvents !== baseline.showEvents ||
    current.showPayments !== baseline.showPayments ||
    current.showAttendance !== baseline.showAttendance ||
    current.amountMasking !== baseline.amountMasking ||
    current.announcementCount !== baseline.announcementCount ||
    current.sections.join("\u0000") !== baseline.sections.join("\u0000")
  );
}

export function moveHomepageSection(
  sections: readonly AllowedSection[],
  section: AllowedSection,
  direction: -1 | 1,
): AllowedSection[] {
  const index = sections.indexOf(section);
  if (index <= 0 || section === "hero") return [...sections];
  const target = index + direction;
  if (target < 1 || target >= sections.length) return [...sections];
  const next = [...sections];
  const current = next[index];
  const adjacent = next[target];
  if (!current || !adjacent) return next;
  next[index] = adjacent;
  next[target] = current;
  return next;
}

export function validHomepageSectionOrder(value: unknown): value is AllowedSection[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > ALLOWED_SECTIONS.length)
    return false;
  if (value[0] !== "hero" || new Set(value).size !== value.length) return false;
  return value.every((section) => ALLOWED_SECTIONS.some((allowed) => allowed === section));
}

export function settingsCounter(value: string | undefined, limit = SITE_SETTINGS_STRING_LIMIT) {
  const length = (value ?? "").length;
  const tooLongBy = Math.max(0, length - limit);
  return {
    length,
    tooLongBy,
    text: tooLongBy
      ? `Too long by ${tooLongBy} ${tooLongBy === 1 ? "character" : "characters"}`
      : `${length}/${limit} characters`,
  };
}

export function validateSettingsDraft(settings: SiteSettings): SettingsFieldErrors {
  const errors: SettingsFieldErrors = {};
  for (const field of SITE_SETTINGS_STRING_FIELDS) {
    // Older settings objects can lack newer keys: report them instead of throwing.
    const value = settings[field];
    if (typeof value !== "string") {
      errors[field] = `${FIELD_LABELS[field] ?? field} must be a string.`;
      continue;
    }
    if (value.length > SITE_SETTINGS_STRING_LIMIT) {
      errors[field] = `Use no more than ${SITE_SETTINGS_STRING_LIMIT} characters.`;
    } else if (field.startsWith("footerStatementLine") && value.trim() === "") {
      errors[field] = "Enter text for this line.";
    } else if (/[<>]/.test(value) || /javascript:/i.test(value)) {
      errors[field] = "Use plain text without markup or script content.";
    }
  }
  if (
    !Number.isInteger(settings.announcementCount) ||
    settings.announcementCount < 1 ||
    settings.announcementCount > 10
  ) {
    errors.announcementCount = "Enter a whole number from 1 to 10.";
  }
  if (!validHomepageSectionOrder(settings.sections)) {
    errors.sections = "Keep Hero first and choose each section once.";
  }
  if (settings.optionLists) {
    const optionErrors = validateOptionLists(settings.optionLists);
    if (optionErrors.length) errors.optionLists = optionErrors.join(" ");
  }
  if (settings.studentDetailPlaceholders !== undefined) {
    for (const message of validateStudentDetailPlaceholders(settings.studentDetailPlaceholders)) {
      const key = message.split(" ", 1)[0] as keyof SettingsFieldErrors;
      errors[key] = key.startsWith("studentDetailPlaceholders.")
        ? message.slice(key.length + 1)
        : message;
    }
  }
  if (settings.attendancePrivacyNotice !== undefined) {
    const notice = validateAttendancePrivacyNotice(settings.attendancePrivacyNotice);
    if (!notice.ok) errors[notice.field] = notice.message;
  }
  return errors;
}

export function settingsErrorEntries(
  errors: SettingsFieldErrors,
): readonly { fieldId: string; label: string; message: string }[] {
  return Object.entries(errors).map(([field, message]) => ({
    fieldId: `settings-${field}`,
    label:
      field === "announcementCount"
        ? "Number of announcements"
        : field === "sections"
          ? "Homepage sections"
          : field,
    message: message ?? "Check this value.",
  }));
}

export type AnnouncementVisibility = "shown" | "hidden" | "waiting-for-custom-text";

export function ensureAnnouncementsSection(draft: SiteSettings): SiteSettings {
  if (draft.sections.includes("announcements")) return draft;
  return { ...draft, sections: [...draft.sections, "announcements"] };
}

export function setAnnouncementVisible(draft: SiteSettings, visible: boolean): SiteSettings {
  return ensureAnnouncementsSection({ ...draft, showAnnouncements: visible });
}

export function announcementVisibility(draft: SiteSettings): AnnouncementVisibility {
  if (!draft.showAnnouncements) return "hidden";
  if (
    draft.announcementTitle === DEFAULT_SITE_SETTINGS.announcementTitle &&
    draft.announcementBody === DEFAULT_SITE_SETTINGS.announcementBody
  ) {
    return "waiting-for-custom-text";
  }
  return "shown";
}

/**
 * Field keys in the order officers meet them in the settings form, so change
 * descriptions read top-to-bottom like the page.
 */
const COMPARED_SETTINGS_KEYS: readonly string[] = [
  "optionLists",
  "studentDetailPlaceholders",
  "attendancePrivacyNotice",
  "heroHeadline",
  "heroCopy",
  "showAnnouncements",
  "announcementTitle",
  "announcementBody",
  "projectsTitle",
  "projectsSubtitle",
  "fundsTitle",
  "fundsSubtitle",
  "documentsTitle",
  "documentsSubtitle",
  "officersTitle",
  "officersSubtitle",
  "eventsTitle",
  "eventsSubtitle",
  "showEvents",
  "showPayments",
  "showAttendance",
  "amountMasking",
  "sections",
  "footerQuote",
  "footerStatementLine1",
  "footerStatementLine2",
  "footerStatementLine3",
  "footerStatementLine4",
  "footerOrganization",
  "footerAddress",
  "tagline",
  "boardTitle",
  "announcementCount",
  "academicYear",
  "currentTerm",
  "primaryCta",
  "secondaryCta",
  "featuredInitiative",
  "featuredEvent",
];

function settingsValuesEqual(first: unknown, second: unknown): boolean {
  if (Array.isArray(first) && Array.isArray(second)) {
    return first.join("\u0000") === second.join("\u0000");
  }
  return typeof first === "object" && first !== null
    ? JSON.stringify(first) === JSON.stringify(second)
    : first === second;
}

function isSettingsRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Audit payloads come straight from the database, so a Supabase row is
 * snake_case while the admin reader is camelCase. Reading only the camelCase
 * key would compare undefined with undefined and report every save as an
 * unnamed change.
 */
function settingsAuditValue(row: Record<string, unknown>, key: string): unknown {
  if (key in row) return row[key];
  const snake = key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
  return snake in row ? row[snake] : undefined;
}

export function describeSettingsChange(before: unknown, after: unknown): string {
  if (!isSettingsRecord(before) || !isSettingsRecord(after)) return "admin saved settings";
  const changed: string[] = [];
  for (const key of COMPARED_SETTINGS_KEYS) {
    if (!settingsValuesEqual(settingsAuditValue(before, key), settingsAuditValue(after, key))) {
      const label = FIELD_LABELS[key as keyof typeof FIELD_LABELS];
      if (label) changed.push(label);
    }
  }
  if (changed.length === 0) return "admin saved settings";
  const defaults = DEFAULT_SITE_SETTINGS as unknown as Record<string, unknown>;
  if (
    COMPARED_SETTINGS_KEYS.every((key) =>
      settingsValuesEqual(settingsAuditValue(after, key), settingsAuditValue(defaults, key)),
    )
  ) {
    return "admin reset all settings to their starting values";
  }
  if (changed.length <= 3) return `admin changed ${changed.join(", ")}`;
  return `admin changed ${changed.slice(0, 2).join(", ")} and ${changed.length - 2} more`;
}
