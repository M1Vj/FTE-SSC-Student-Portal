"use server";

import "server-only";

import { revalidateAfterAdminChange } from "@/server/admin/revalidate";
import { DEFAULT_SITE_SETTINGS, validateSiteSettings } from "@/domain/site-settings";
import { DEFAULT_STUDENT_DETAIL_PLACEHOLDERS } from "@/domain/student-detail-placeholders";
import { adminReader } from "@/server/admin/reader";
import { getDataMode } from "@/server/admin/data-mode";
import { getAdminStore } from "@/server/admin/get-store";
import { guardMutation } from "@/server/admin/guard";
import { fail, type AdminResult } from "@/server/admin/result";
import type { SiteSettings } from "@/domain/site-settings";
import { validHomepageSectionOrder } from "@/components/admin/settings/settings-helpers";

const editableFields = [
  "boardTitle",
  "tagline",
  "footerQuote",
  "footerStatementLine1",
  "footerStatementLine2",
  "footerStatementLine3",
  "footerStatementLine4",
  "heroHeadline",
  "heroCopy",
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
  "showAnnouncements",
  "showEvents",
  "showPayments",
  "showAttendance",
  "amountMasking",
  "sections",
  "resetAll",
  "version",
  "optionLists",
  "attendancePrivacyNotice",
  "studentDetailPlaceholders",
] as const;

type EditableField = (typeof editableFields)[number];

function readSettingsForm(formData: FormData): {
  fields: Partial<Record<EditableField, string>>;
  errors: Record<string, string>;
} {
  const fields: Partial<Record<EditableField, string>> = {};
  const errors: Record<string, string> = {};
  formData.forEach((value, key) => {
    if (key.startsWith("$ACTION")) return;
    if (!editableFields.includes(key as EditableField)) {
      errors[key] = "This field is not supported.";
      return;
    }
    if (Object.hasOwn(fields, key)) {
      errors[key] = "Provide this field only once.";
      return;
    }
    if (typeof value !== "string") {
      errors[key] = "Files cannot be attached to site settings.";
      return;
    }
    const limit =
      key === "attendancePrivacyNotice"
        ? 90_000
        : key === "optionLists"
          ? 65_536
          : key === "studentDetailPlaceholders"
            ? 8_192
            : 16_384;
    if (value.length > limit) {
      errors[key] = "This field is too long.";
      return;
    }
    fields[key as EditableField] = value;
  });
  for (const field of editableFields) {
    if (
      field !== "optionLists" &&
      field !== "attendancePrivacyNotice" &&
      field !== "studentDetailPlaceholders" &&
      !Object.hasOwn(fields, field)
    )
      errors[field] = "This field is required.";
  }
  return { fields, errors };
}

function validationFieldErrors(messages: readonly string[]): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const message of messages) {
    const field = message.split(" ", 1)[0];
    errors[field] =
      field.startsWith("attendancePrivacyNotice") || field.startsWith("studentDetailPlaceholders.")
        ? message.slice(field.length + 1)
        : message;
  }
  return errors;
}

export async function saveSiteSettingsAction(
  _previous: AdminResult<SiteSettings> | null,
  formData: FormData,
): Promise<AdminResult<SiteSettings>> {
  // Authorization runs first so a restricted officer cannot use this action's
  // validation messages as an oracle for the stored settings.
  const guarded = await guardMutation("site-settings");
  if (!guarded.ok) return guarded;

  if (getDataMode() === "unavailable") {
    return fail("upstream_error", "Settings could not be saved. Please try again later.");
  }

  const submitted = readSettingsForm(formData);
  if (Object.keys(submitted.errors).length > 0) {
    return fail(
      "invalid_input",
      "Settings could not be saved. Check the highlighted fields.",
      submitted.errors,
    );
  }

  const sectionsText = submitted.fields.sections;
  for (const field of [
    "showAnnouncements",
    "showEvents",
    "showPayments",
    "showAttendance",
    "resetAll",
  ] as const) {
    if (submitted.fields[field] !== "true" && submitted.fields[field] !== "false") {
      return fail("invalid_input", "Settings could not be saved. Check the highlighted fields.", {
        [field]: "Choose on or off for this setting.",
      });
    }
  }
  let sections: unknown;
  try {
    sections = JSON.parse(sectionsText ?? "");
  } catch {
    return fail("invalid_input", "Settings could not be saved. Check the homepage sections.", {
      sections: "Choose a valid homepage section order.",
    });
  }

  if (!validHomepageSectionOrder(sections)) {
    return fail("invalid_input", "Settings could not be saved. Check the homepage sections.", {
      sections: "Keep Hero first and choose each section once.",
    });
  }

  const current = await adminReader.getSiteSettings();
  const resetting = submitted.fields.resetAll === "true";
  let attendancePrivacyNotice: unknown = current.attendancePrivacyNotice;
  if (!resetting && submitted.fields.attendancePrivacyNotice !== undefined) {
    try {
      attendancePrivacyNotice = JSON.parse(submitted.fields.attendancePrivacyNotice);
    } catch {
      return fail("invalid_input", "Check the attendance privacy notice.", {
        attendancePrivacyNotice: "Enter a valid privacy notice.",
      });
    }
  }
  let optionLists = current.optionLists;
  if (!resetting && submitted.fields.optionLists !== undefined) {
    try {
      optionLists = JSON.parse(submitted.fields.optionLists);
    } catch {
      return fail("invalid_input", "Check the lists.", {
        optionLists: "Choose valid list options.",
      });
    }
  }
  let studentDetailPlaceholders: unknown = resetting
    ? { ...DEFAULT_STUDENT_DETAIL_PLACEHOLDERS }
    : current.studentDetailPlaceholders;
  if (!resetting && submitted.fields.studentDetailPlaceholders !== undefined) {
    try {
      studentDetailPlaceholders = JSON.parse(submitted.fields.studentDetailPlaceholders);
    } catch {
      return fail("invalid_input", "Check the student detail placeholders.", {
        studentDetailPlaceholders: "Enter valid student detail placeholders.",
      });
    }
  }
  // A compare-and-swap stamp is mandatory once a row exists. A blank stamp from
  // a reader that found no persisted row is the first write, which the store
  // creates with its upsert branch.
  if (current.version?.trim() && !submitted.fields.version?.trim()) {
    return fail("invalid_input", "This item changed. Reload and review before saving.", {
      version: "This item changed. Reload and review before saving.",
    });
  }
  // Reset is authoritative: the stored values win, so a tampered form cannot
  // smuggle edits through the reset path.
  const baseline = resetting ? DEFAULT_SITE_SETTINGS : current;
  const candidate = {
    ...baseline,
    ...(resetting
      ? {}
      : Object.fromEntries(
          editableFields
            .filter(
              (field) =>
                ![
                  "showAnnouncements",
                  "showEvents",
                  "showPayments",
                  "showAttendance",
                  "sections",
                  "resetAll",
                  "version",
                  "optionLists",
                  "attendancePrivacyNotice",
                  "studentDetailPlaceholders",
                ].includes(field),
            )
            .map((field) => [field, submitted.fields[field]]),
        )),
    showAnnouncements: resetting
      ? DEFAULT_SITE_SETTINGS.showAnnouncements
      : submitted.fields.showAnnouncements === "true",
    showEvents: resetting
      ? DEFAULT_SITE_SETTINGS.showEvents
      : submitted.fields.showEvents === "true",
    showPayments: resetting
      ? DEFAULT_SITE_SETTINGS.showPayments
      : submitted.fields.showPayments === "true",
    showAttendance: resetting
      ? DEFAULT_SITE_SETTINGS.showAttendance
      : submitted.fields.showAttendance === "true",
    sections: resetting ? [...DEFAULT_SITE_SETTINGS.sections] : sections,
    version: submitted.fields.version,
    optionLists,
    attendancePrivacyNotice,
    studentDetailPlaceholders,
  };
  const checked = validateSiteSettings(candidate);
  if (!checked.ok || !checked.value) {
    return fail(
      "invalid_input",
      "Settings could not be saved. Check the highlighted fields.",
      validationFieldErrors(checked.errors),
    );
  }

  const store = getAdminStore();
  let result: AdminResult<SiteSettings>;
  try {
    result = await store.saveSiteSettings(checked.value, guarded.data);
  } catch (error) {
    revalidateAfterAdminChange("settings");
    throw error;
  }
  if (result.ok || result.error.mutationApplied || result.error.code === "upstream_error") {
    revalidateAfterAdminChange("settings");
  }
  return result;
}
