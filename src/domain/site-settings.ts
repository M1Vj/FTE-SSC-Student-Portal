/**
 * Canonical SiteSettings contract (single source of truth).
 *
 * The admin settings form, the admin API route, and the public board reader
 * all import this module. Do NOT define a second SiteSettings type or a
 * second DEFAULT_SITE_SETTINGS anywhere else — import from here.
 *
 * Pure module (no server-only import) so server components, API routes, and
 * client components can share it. Every parse path falls back to
 * DEFAULT_SITE_SETTINGS; never throws.
 */

import { AMOUNT_MASKING_MODES, resolveAmountMasking, type AmountMasking } from "./amount-masking";
import {
  DEFAULT_ATTENDANCE_PRIVACY_NOTICE,
  parsePrivacyNotice,
  PrivacyNoticeValidationError,
  type PrivacyNotice,
} from "./event-attendance-privacy";
import {
  DEFAULT_STUDENT_DETAIL_PLACEHOLDERS,
  normalizeStudentDetailPlaceholders,
  validateStudentDetailPlaceholders,
  type StudentDetailPlaceholders,
} from "./student-detail-placeholders";

export const COUNCIL_ID = "fte-ssc" as const;

export const ALLOWED_SECTIONS = [
  "hero",
  "services",
  "projects",
  "funds",
  "documents",
  "officers",
  "announcements",
] as const;

export type AllowedSection = (typeof ALLOWED_SECTIONS)[number];

/** Section key accepted everywhere the public board renders sections. */
export type SiteSectionKey = AllowedSection;

export const OPTION_LIST_KEYS = [
  "financeCategories",
  "documentTypes",
  "meetingTypes",
  "payableCategories",
] as const;
export type OptionListKey = (typeof OPTION_LIST_KEYS)[number];
export type ListOption = { value: string; label: string; archived: boolean };
export type OptionLists = Record<OptionListKey, ListOption[]>;
export type OptionListUsage = Record<OptionListKey, Record<string, number>>;

export const DEFAULT_OPTION_LISTS: OptionLists = {
  financeCategories: [
    "Learning facilities",
    "Student support",
    "Student engagement",
    "Operations",
    "Training",
    "Communications",
    "Student services",
    "Community engagement",
  ].map((value) => ({ value, label: value, archived: false })),
  documentTypes: ["Executive Order", "Minutes", "Memorandum"].map((value) => ({
    value,
    label: value,
    archived: false,
  })),
  meetingTypes: ["Regular", "Special", "Committee"].map((value) => ({
    value,
    label: value,
    archived: false,
  })),
  payableCategories: [
    "Contributions",
    "Apparel",
    "Clearance",
    "Events",
    "Fines",
    "Membership",
    "Donation",
    "Other",
  ].map((value) => ({ value, label: value, archived: false })),
};

export function validateOptionLists(input: unknown): string[] {
  if (!isRecord(input) || Object.keys(input).length !== OPTION_LIST_KEYS.length)
    return ["optionLists must contain the four lists."];
  const errors: string[] = [];
  for (const key of OPTION_LIST_KEYS) {
    const list = input[key];
    if (!Array.isArray(list) || list.length < 1 || list.length > 100) {
      errors.push(`optionLists ${key}: use between 1 and 100 options.`);
      continue;
    }
    const labels = new Set<string>();
    const values = new Set<string>();
    for (const option of list) {
      if (
        !isRecord(option) ||
        Object.keys(option).sort().join(",") !== "archived,label,value" ||
        typeof option.value !== "string" ||
        !option.value.trim() ||
        option.value !== option.value.trim() ||
        option.value.length > 40 ||
        typeof option.label !== "string" ||
        !option.label.trim() ||
        option.label.trim().length > 40 ||
        /[<>]/.test(option.value + option.label) ||
        Array.from(option.value + option.label).some((character) => character.charCodeAt(0) < 32) ||
        /javascript:/i.test(option.value + option.label) ||
        typeof option.archived !== "boolean"
      ) {
        errors.push(`optionLists ${key}: labels must contain 1–40 plain-text characters.`);
        continue;
      }
      const label = option.label.trim().toLowerCase();
      if (labels.has(label) || values.has(option.value))
        errors.push(
          `optionLists ${key}: each label and value must be unique, including archived options.`,
        );
      labels.add(label);
      values.add(option.value);
    }
    if (!list.some((option) => isRecord(option) && option.archived === false))
      errors.push(`optionLists ${key}: keep at least one active option.`);
  }
  return errors;
}

export function optionList(
  settings: Pick<SiteSettings, "optionLists"> | undefined,
  key: OptionListKey,
  currentValue?: string,
): ListOption[] {
  const all = settings?.optionLists ?? DEFAULT_OPTION_LISTS;
  return all[key].filter((option) => !option.archived || option.value === currentValue);
}

export function allOptions(
  settings: Pick<SiteSettings, "optionLists"> | undefined,
  key: OptionListKey,
): ListOption[] {
  return (settings?.optionLists ?? DEFAULT_OPTION_LISTS)[key];
}

export function optionLabel(
  settings: Pick<SiteSettings, "optionLists"> | undefined,
  key: OptionListKey,
  value: string,
): string {
  return allOptions(settings, key).find((option) => option.value === value)?.label ?? value;
}

export function optionValues(
  settings: Pick<SiteSettings, "optionLists"> | undefined,
  key: OptionListKey,
  currentValue?: string,
): string[] {
  return optionList(settings, key, currentValue).map((option) => option.value);
}

export function optionListChangeError(
  before: SiteSettings,
  after: SiteSettings,
  usage: OptionListUsage,
): string | undefined {
  for (const key of OPTION_LIST_KEYS) {
    for (const [value, count] of Object.entries(usage[key])) {
      if (
        count > 0 &&
        !allOptions(after, key).some((option) => option.value === value) &&
        allOptions(before, key).some((option) => option.value === value)
      )
        return "Archive used options instead of removing them.";
    }
    for (const option of allOptions(after, key)) {
      if (
        !allOptions(before, key).some((previous) => previous.value === option.value) &&
        option.value !== option.label.trim()
      )
        return "New option values must match their label.";
    }
  }
}

export type SiteSettings = {
  optionLists?: OptionLists;
  optionListsAvailable?: boolean;
  attendancePrivacyNotice?: PrivacyNotice;
  attendancePrivacyNoticeAvailable?: boolean;
  studentDetailPlaceholders?: StudentDetailPlaceholders;
  studentDetailPlaceholdersAvailable?: boolean;
  /** Owning council. Validators enforce COUNCIL_ID on write; readers stay tolerant. */
  councilId: string;
  /** Authorized reader's compare-and-swap stamp; absent on static defaults. */
  version?: string;
  academicYear: string;
  currentTerm: string;
  boardTitle: string;
  tagline: string;
  footerQuote: string;
  footerStatementLine1: string;
  footerStatementLine2: string;
  footerStatementLine3: string;
  footerStatementLine4: string;
  heroHeadline: string;
  heroCopy: string;
  primaryCta: string;
  secondaryCta: string;
  featuredInitiative: string;
  featuredEvent: string;
  announcementTitle: string;
  announcementBody: string;
  projectsTitle: string;
  projectsSubtitle: string;
  fundsTitle: string;
  fundsSubtitle: string;
  documentsTitle: string;
  documentsSubtitle: string;
  officersTitle: string;
  officersSubtitle: string;
  eventsTitle: string;
  eventsSubtitle: string;
  footerOrganization: string;
  footerAddress: string;
  showAnnouncements: boolean;
  showEvents: boolean;
  showPayments: boolean;
  showAttendance: boolean;
  amountMasking: AmountMasking;
  announcementCount: number;
  sections: AllowedSection[];
};

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  optionLists: DEFAULT_OPTION_LISTS,
  attendancePrivacyNotice: DEFAULT_ATTENDANCE_PRIVACY_NOTICE,
  studentDetailPlaceholders: { ...DEFAULT_STUDENT_DETAIL_PLACEHOLDERS },
  councilId: COUNCIL_ID,
  academicYear: "AY 2026–2027",
  currentTerm: "First Semester",
  boardTitle: "FTE SSC Student Portal",
  tagline: "Student Portal",
  footerQuote: "Transparency Creates Trust. Accountability Builds Leadership.",
  footerStatementLine1: "Transparency creates",
  footerStatementLine2: "trust.",
  footerStatementLine3: "Accountability builds",
  footerStatementLine4: "leadership.",
  heroHeadline: "What your council is working on",
  heroCopy: "Follow your council’s projects, spending, documents, and events.",
  primaryCta: "Explore the Student Portal",
  secondaryCta: "Explore Spending",
  featuredInitiative: "teaching-laboratory-revitalization",
  featuredEvent: "FTE Learning Caravan 2026",
  announcementTitle: "Council announcements",
  announcementBody: "Verified updates from the FTE-SSC council.",
  projectsTitle: "Projects",
  projectsSubtitle: "Browse project status, timelines, spending, and supporting documents.",
  fundsTitle: "Public Finance",
  fundsSubtitle: "Where the council’s money came from this term and what it was spent on.",
  documentsTitle: "Documents",
  documentsSubtitle: "Resolutions, reports, receipts, and other files the council has published.",
  officersTitle: "Officers",
  officersSubtitle: "Your officers this term and how often they attended council meetings.",
  eventsTitle: "Events",
  eventsSubtitle: "",
  footerOrganization: "Faculty of Teacher Education Supreme Student Council",
  footerAddress: "Visayas State University · Baybay City, Leyte",
  showAnnouncements: true,
  showEvents: true,
  showPayments: true,
  showAttendance: true,
  amountMasking: "leading",
  announcementCount: 3,
  sections: ["hero", "services", "projects", "funds", "documents", "officers", "announcements"],
};

export function validateAttendancePrivacyNotice(value: unknown) {
  try {
    return { ok: true, notice: parsePrivacyNotice(value) } as const;
  } catch (error) {
    const field = error instanceof PrivacyNoticeValidationError ? error.field : undefined;
    return {
      ok: false,
      field: field ? (`attendancePrivacyNotice.${field}` as const) : "attendancePrivacyNotice",
      message: error instanceof Error ? error.message : "Enter a valid privacy notice.",
    } as const;
  }
}

export const SITE_SETTINGS_STRING_FIELDS = [
  "academicYear",
  "currentTerm",
  "boardTitle",
  "tagline",
  "footerQuote",
  "footerStatementLine1",
  "footerStatementLine2",
  "footerStatementLine3",
  "footerStatementLine4",
  "heroHeadline",
  "heroCopy",
  "primaryCta",
  "secondaryCta",
  "featuredInitiative",
  "featuredEvent",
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
  "footerOrganization",
  "footerAddress",
] as const;

export type SiteSettingsStringField = (typeof SITE_SETTINGS_STRING_FIELDS)[number];

export const SITE_SETTINGS_STRING_LIMIT = 280;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCleanString(raw: unknown): raw is string {
  return (
    typeof raw === "string" &&
    raw.length <= SITE_SETTINGS_STRING_LIMIT &&
    !/[<>]/.test(raw) &&
    !/javascript:/i.test(raw)
  );
}

function coerceAnnouncementCount(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.trim());
    if (Number.isInteger(parsed)) return parsed;
  }
  return null;
}

/** De-duplicated, order-preserving section list; falls back to default. */
export function normalizeSections(value: unknown): AllowedSection[] {
  if (!Array.isArray(value)) return [...DEFAULT_SITE_SETTINGS.sections];
  const allowed = new Set<string>(ALLOWED_SECTIONS);
  const seen = new Set<string>();
  const out: AllowedSection[] = [];
  for (const entry of value) {
    if (typeof entry !== "string" || !allowed.has(entry) || seen.has(entry)) {
      return [...DEFAULT_SITE_SETTINGS.sections];
    }
    seen.add(entry);
    out.push(entry as AllowedSection);
  }
  if (out.length < 1 || out.length > ALLOWED_SECTIONS.length) {
    return [...DEFAULT_SITE_SETTINGS.sections];
  }
  // Hero cannot be reordered or removed, so a stored order that omits it (the
  // seeded column default does) is repaired here instead of arriving at the
  // admin form as a page that can never be saved.
  if (out[0] !== "hero") {
    return ["hero", ...out.filter((section) => section !== "hero")] as AllowedSection[];
  }
  return out;
}

/**
 * Strict validator for admin writes (form payloads, PUT bodies).
 * Returns errors instead of throwing; echoes valid values verbatim.
 */
export function validateSiteSettings(input: unknown): {
  ok: boolean;
  errors: string[];
  value: SiteSettings | null;
} {
  const errors: string[] = [];
  if (!isRecord(input)) {
    return { ok: false, errors: ["Body must be a JSON object."], value: null };
  }

  if (input.councilId !== COUNCIL_ID) {
    errors.push(`councilId must be exactly "${COUNCIL_ID}".`);
  }

  const strings: Record<SiteSettingsStringField, string> = {} as Record<
    SiteSettingsStringField,
    string
  >;
  for (const field of SITE_SETTINGS_STRING_FIELDS) {
    const raw = input[field];
    if (typeof raw !== "string") {
      errors.push(`${field} must be a string.`);
      continue;
    }
    if (raw.length > SITE_SETTINGS_STRING_LIMIT) {
      errors.push(`${field} must be at most ${SITE_SETTINGS_STRING_LIMIT} characters.`);
      continue;
    }
    if (/[<>]/.test(raw) || /javascript:/i.test(raw)) {
      errors.push(`${field} must not contain markup or script content.`);
      continue;
    }
    if (field.startsWith("footerStatementLine") && raw.trim() === "") {
      errors.push(`${field} must not be empty.`);
      continue;
    }
    strings[field] = raw;
  }

  if (typeof input.showAnnouncements !== "boolean") {
    errors.push("showAnnouncements must be a boolean.");
  }

  if (input.showEvents !== undefined && typeof input.showEvents !== "boolean") {
    errors.push("showEvents must be a boolean.");
  }
  for (const field of ["showPayments", "showAttendance"] as const) {
    if (input[field] !== undefined && typeof input[field] !== "boolean")
      errors.push(`${field} must be a boolean.`);
  }

  const count = coerceAnnouncementCount(input.announcementCount);
  if (
    input.amountMasking !== undefined &&
    !AMOUNT_MASKING_MODES.some((mode) => mode === input.amountMasking)
  ) {
    errors.push("amountMasking must be leading, thousands, all, or off.");
  }
  if (count === null || count < 1 || count > 10) {
    errors.push("announcementCount must be an integer from 1 to 10.");
  }

  const sectionsRaw = input.sections;
  if (input.optionLists !== undefined) errors.push(...validateOptionLists(input.optionLists));
  if (input.studentDetailPlaceholders !== undefined) {
    errors.push(...validateStudentDetailPlaceholders(input.studentDetailPlaceholders));
  }
  const notice =
    input.attendancePrivacyNotice === undefined
      ? undefined
      : validateAttendancePrivacyNotice(input.attendancePrivacyNotice);
  if (notice && !notice.ok) errors.push(`${notice.field} ${notice.message}`);
  let sections: AllowedSection[] = [];
  if (!Array.isArray(sectionsRaw)) {
    errors.push("sections must be an array of section ids.");
  } else {
    const allowed = new Set<string>(ALLOWED_SECTIONS);
    const seen = new Set<string>();
    for (const entry of sectionsRaw) {
      if (typeof entry !== "string" || !allowed.has(entry)) {
        errors.push(`sections must only contain: ${ALLOWED_SECTIONS.join(", ")}.`);
        break;
      }
      if (seen.has(entry)) {
        errors.push("sections must not contain duplicates.");
        break;
      }
      seen.add(entry);
    }
    if (errors.length === 0) {
      if (sectionsRaw.length < 1 || sectionsRaw.length > ALLOWED_SECTIONS.length) {
        errors.push(`sections must contain between 1 and ${ALLOWED_SECTIONS.length} entries.`);
      } else if (sectionsRaw[0] !== "hero") {
        errors.push("Keep Hero first in the homepage section order.");
      } else {
        sections = sectionsRaw as AllowedSection[];
      }
    }
  }

  if (errors.length > 0 || count === null || typeof input.showAnnouncements !== "boolean") {
    return { ok: false, errors, value: null };
  }

  return {
    ok: true,
    errors: [],
    value: {
      councilId: COUNCIL_ID,
      ...(typeof input.version === "string" ? { version: input.version } : {}),
      ...strings,
      showAnnouncements: input.showAnnouncements as boolean,
      showEvents: input.showEvents === undefined ? true : (input.showEvents as boolean),
      showPayments: input.showPayments === undefined ? true : (input.showPayments as boolean),
      showAttendance: input.showAttendance === undefined ? true : (input.showAttendance as boolean),
      amountMasking: resolveAmountMasking(input.amountMasking),
      announcementCount: count,
      sections,
      ...(notice?.ok ? { attendancePrivacyNotice: notice.notice } : {}),
      ...(input.studentDetailPlaceholders !== undefined
        ? {
            studentDetailPlaceholders: normalizeStudentDetailPlaceholders(
              input.studentDetailPlaceholders,
            ),
          }
        : {}),
      ...(input.optionLists !== undefined
        ? {
            optionLists: Object.fromEntries(
              OPTION_LIST_KEYS.map((key) => [
                key,
                (input.optionLists as OptionLists)[key].map((option) => ({
                  ...option,
                  label: option.label.trim(),
                })),
              ]),
            ) as OptionLists,
          }
        : {}),
    },
  };
}

const SNAKE_CASE_ALIASES: Readonly<Record<SiteSettingsStringField, string>> = {
  academicYear: "academic_year",
  currentTerm: "current_term",
  boardTitle: "board_title",
  tagline: "tagline",
  footerQuote: "footer_quote",
  footerStatementLine1: "footer_statement_line1",
  footerStatementLine2: "footer_statement_line2",
  footerStatementLine3: "footer_statement_line3",
  footerStatementLine4: "footer_statement_line4",
  heroHeadline: "hero_headline",
  heroCopy: "hero_copy",
  primaryCta: "primary_cta",
  secondaryCta: "secondary_cta",
  featuredInitiative: "featured_initiative",
  featuredEvent: "featured_event",
  announcementTitle: "announcement_title",
  announcementBody: "announcement_body",
  projectsTitle: "projects_title",
  projectsSubtitle: "projects_subtitle",
  fundsTitle: "funds_title",
  fundsSubtitle: "funds_subtitle",
  documentsTitle: "documents_title",
  documentsSubtitle: "documents_subtitle",
  officersTitle: "officers_title",
  officersSubtitle: "officers_subtitle",
  eventsTitle: "events_title",
  eventsSubtitle: "events_subtitle",
  footerOrganization: "footer_organization",
  footerAddress: "footer_address",
};

export function siteSettingsToRow(settings: SiteSettings) {
  return {
    council_id: settings.councilId,
    ...Object.fromEntries(
      SITE_SETTINGS_STRING_FIELDS.map((field) => [SNAKE_CASE_ALIASES[field], settings[field]]),
    ),
    show_announcements: settings.showAnnouncements,
    show_events: settings.showEvents,
    show_payments: settings.showPayments,
    show_attendance: settings.showAttendance,
    amount_masking: resolveAmountMasking(settings.amountMasking),
    announcement_count: settings.announcementCount,
    sections: settings.sections,
    ...(settings.attendancePrivacyNotice === undefined
      ? {}
      : { attendance_privacy_notice: settings.attendancePrivacyNotice }),
    ...(settings.optionListsAvailable === false
      ? {}
      : { option_lists: settings.optionLists ?? DEFAULT_OPTION_LISTS }),
    ...(settings.studentDetailPlaceholdersAvailable === false ||
    settings.studentDetailPlaceholders === undefined
      ? {}
      : { student_detail_placeholders: settings.studentDetailPlaceholders }),
  };
}

function readSettingField(record: Record<string, unknown>, camel: string, snake: string): unknown {
  if (record[snake] !== undefined) return record[snake];
  return record[camel];
}

/**
 * Lenient public-read parser for `site_settings` rows (Supabase `select=*`
 * returns snake_case columns; fixtures use camelCase). Unknown, missing, or
 * dirty fields fall back to DEFAULT_SITE_SETTINGS per field. Never throws.
 */
export function parseSiteSettings(record: unknown, councilId: string = COUNCIL_ID): SiteSettings {
  const fallback: SiteSettings = { ...DEFAULT_SITE_SETTINGS, councilId };
  if (!isRecord(record)) return fallback;

  const settings: SiteSettings = { ...fallback };
  settings.amountMasking = resolveAmountMasking(record.amount_masking ?? record.amountMasking);
  for (const field of SITE_SETTINGS_STRING_FIELDS) {
    const raw = readSettingField(record, field, SNAKE_CASE_ALIASES[field]);
    settings[field] =
      isCleanString(raw) && (!field.startsWith("footerStatementLine") || raw.trim() !== "")
        ? raw
        : fallback[field];
  }
  const version = record.updated_at ?? record.version;
  if (typeof version === "string" && version.trim() !== "") settings.version = version;

  const showRaw = record.showAnnouncements ?? record.show_announcements;
  settings.showAnnouncements = typeof showRaw === "boolean" ? showRaw : fallback.showAnnouncements;

  const eventsRaw = record.showEvents ?? record.show_events;
  settings.showEvents = typeof eventsRaw === "boolean" ? eventsRaw : fallback.showEvents;
  for (const [field, column] of [
    ["showPayments", "show_payments"],
    ["showAttendance", "show_attendance"],
  ] as const) {
    const raw = readSettingField(record, field, column);
    settings[field] = typeof raw === "boolean" ? raw : fallback[field];
  }

  const countRaw = record.announcementCount ?? record.announcement_count;
  const count = coerceAnnouncementCount(countRaw);
  settings.announcementCount =
    count !== null && count >= 1 && count <= 10 ? count : fallback.announcementCount;

  settings.sections = normalizeSections(record.sections);
  const storedLists = record.option_lists ?? record.optionLists;
  const lists =
    isRecord(storedLists) && !Object.hasOwn(storedLists, "payableCategories")
      ? { ...storedLists, payableCategories: DEFAULT_OPTION_LISTS.payableCategories }
      : storedLists;
  const validLists = lists !== undefined && validateOptionLists(lists).length === 0;
  if (!validLists) settings.optionListsAvailable = false;
  settings.optionLists = validLists
    ? structuredClone(lists as OptionLists)
    : structuredClone(DEFAULT_OPTION_LISTS);
  const storedNotice = readSettingField(
    record,
    "attendancePrivacyNotice",
    "attendance_privacy_notice",
  );
  const notice =
    storedNotice === undefined ? undefined : validateAttendancePrivacyNotice(storedNotice);
  settings.attendancePrivacyNotice = notice?.ok
    ? notice.notice
    : { ...DEFAULT_ATTENDANCE_PRIVACY_NOTICE };
  const storedPlaceholders = readSettingField(
    record,
    "studentDetailPlaceholders",
    "student_detail_placeholders",
  );
  settings.studentDetailPlaceholders = normalizeStudentDetailPlaceholders(storedPlaceholders);
  return settings;
}

export type FooterStatementSource = Pick<
  SiteSettings,
  | "footerQuote"
  | "footerStatementLine1"
  | "footerStatementLine2"
  | "footerStatementLine3"
  | "footerStatementLine4"
>;

/**
 * SET/P11: the four footer statement lines in display order. Lines 2 and 4
 * render in the accent (<em>); each pair reads as one sentence.
 */
export function footerStatementLines(
  settings: FooterStatementSource,
): readonly [string, string, string, string] {
  return [
    settings.footerStatementLine1,
    settings.footerStatementLine2,
    settings.footerStatementLine3,
    settings.footerStatementLine4,
  ];
}

/** SET/P11: the full footer sentence used as the statement's aria-label. */
export function footerStatementSentence(settings: FooterStatementSource): string {
  return footerStatementLines(settings).join(" ").replace(/\s+/g, " ").trim();
}

function isDefaultFooterStatement(settings: FooterStatementSource): boolean {
  return footerStatementLines(settings).every(
    (line, index) => line === footerStatementLines(DEFAULT_SITE_SETTINGS)[index],
  );
}

/**
 * SET/P11: a customized legacy footerQuote keeps rendering as a single line
 * only while the four statement lines are still at their defaults. Once an
 * admin edits any statement line, the four-line statement owns the footer.
 */
export function usesLegacyFooterQuote(settings: FooterStatementSource): boolean {
  return (
    settings.footerQuote !== DEFAULT_SITE_SETTINGS.footerQuote && isDefaultFooterStatement(settings)
  );
}
