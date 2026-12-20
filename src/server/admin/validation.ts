import { optionValues } from "@/domain/site-settings";
import { type MessageStatus, type ProjectStatus } from "@/domain/fixture";
import {
  MAX_PROJECT_RECEIPTS,
  MAX_PROJECT_RECEIPT_LENGTH,
  UNKNOWN_PROJECT_RECEIPT,
} from "@/domain/project-receipts";
import type { AdminTerm, TermSemester } from "@/domain/terms";
import {
  TERM_SEMESTERS,
  validateCreateTerm,
  validateTermPatch,
  type CreateTermInput,
  type ExistingTermSpan,
  type TermPatch,
} from "@/domain/terms";

export type { CreateTermInput, TermPatch } from "@/domain/terms";
import type {
  AdminAttendanceStatus,
  AdminMeetingType,
  AdminRecordStatus,
} from "@/domain/admin-data";
import {
  validateProjectVisibilityInput,
  type ProjectVisibilityUpdate,
} from "@/domain/public-board";
import { isAdminSection, type AdminSection } from "@/components/admin/ui/sections";
import { isValidAdminEmail, normalizeAdminEmail } from "@/lib/auth/admin-email";
import {
  isEventImageSource,
  type CreateEventInput,
  type EventPatch,
  type EventImage,
  type EventArticleSection,
} from "@/domain/events";
export type { CreateEventInput, EventPatch } from "@/domain/events";

export type ValidationResult<T> =
  { ok: true; value: T } | { ok: false; fieldErrors: Record<string, string> };

const EVENT_IMAGE_BUDGET_MESSAGE =
  "Images exceed the combined size limit. Shorten image URLs, captions or alt text.";

export function parseEventImages(raw: unknown): ValidationResult<readonly EventImage[]> {
  if (!Array.isArray(raw) || raw.length > 12) return failField("images", "Use up to 12 images.");
  const images: EventImage[] = [];
  for (const [i, value] of raw.entries()) {
    const row = inputRecord(value, ["src", "alt", "caption", "isCover"]);
    if (!row.ok) return failField(`images.${i}`, "Image input is invalid.");
    const src = text(row.value.src, `images.${i}.src`, 1, 2048);
    if (!src.ok) return src;
    if (!isEventImageSource(src.value))
      return failField(`images.${i}.src`, "Use an HTTPS URL or a local image path.");
    const alt = text(row.value.alt, `images.${i}.alt`, 1, 300);
    if (!alt.ok)
      return failField(`images.${i}.alt`, "Describe this image for people who cannot see it.");
    const caption = text(row.value.caption ?? "", `images.${i}.caption`, 0, 500, {
      allowEmpty: true,
    });
    if (!caption.ok) return caption;
    if (typeof row.value.isCover !== "boolean") return failField("images", "Choose a cover image.");
    images.push({
      src: src.value,
      alt: alt.value,
      caption: caption.value,
      isCover: row.value.isCover,
    });
  }
  if (images.length && images.filter((image) => image.isCover).length !== 1)
    return failField("images", "Choose exactly one cover image.");
  if (JSON.stringify(raw).length > MAX_FORM_FIELD_LENGTH)
    return failField("images", EVENT_IMAGE_BUDGET_MESSAGE);
  return { ok: true, value: images };
}

export function parseEventArticle(raw: unknown): ValidationResult<readonly EventArticleSection[]> {
  if (!Array.isArray(raw) || raw.length > 12)
    return failField("article", "Use up to 12 story sections.");
  const article: EventArticleSection[] = [];
  let characters = 0;
  for (const [i, value] of raw.entries()) {
    const row = inputRecord(value, ["heading", "paragraphs"]);
    if (!row.ok) return failField("article", "Story section input is invalid.");
    const heading = text(row.value.heading, `article.${i}.heading`, 1, 160);
    if (!heading.ok) return heading;
    if (
      !Array.isArray(row.value.paragraphs) ||
      !row.value.paragraphs.length ||
      row.value.paragraphs.length > 20
    )
      return failField(`article.${i}.paragraphs`, "Add 1–20 paragraphs.");
    const paragraphs: string[] = [];
    for (const rawParagraph of row.value.paragraphs) {
      const paragraph = text(rawParagraph, `article.${i}.paragraphs`, 1, 4000);
      if (!paragraph.ok) return paragraph;
      characters += paragraph.value.length;
      paragraphs.push(paragraph.value);
    }
    article.push({ heading: heading.value, paragraphs });
  }
  if (characters > 12000)
    return failField("article", "Keep the story to 12,000 characters or fewer.");
  return { ok: true, value: article };
}

export function parseEventPatch(raw: unknown): ValidationResult<EventPatch> {
  const row = inputRecord(raw, [
    "slug",
    "title",
    "date",
    "location",
    "summary",
    "article",
    "images",
  ]);
  if (!row.ok) return row;
  if (!Object.keys(row.value).length) return failField("input", "Provide event changes.");
  const patch: EventPatch = {};
  for (const [field, max] of [
    ["title", 160],
    ["location", 200],
    ["summary", 1000],
    ["slug", 80],
  ] as const) {
    if (!Object.hasOwn(row.value, field)) continue;
    const checked = text(row.value[field], field, 1, max);
    if (!checked.ok) return checked;
    if (field === "slug" && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(checked.value))
      return failField("slug", "Use lowercase letters, numbers and single hyphens.");
    patch[field] = checked.value;
  }
  if (Object.hasOwn(row.value, "date")) {
    const value = row.value.date;
    const parsed =
      typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
        ? Date.parse(`${value}T00:00:00Z`)
        : NaN;
    if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== value)
      return failField("date", "Enter a valid calendar date.");
    patch.date = value as string;
  }
  if (Object.hasOwn(row.value, "article")) {
    const checked = parseEventArticle(row.value.article);
    if (!checked.ok) return checked;
    patch.article = checked.value;
  }
  if (Object.hasOwn(row.value, "images")) {
    const checked = parseEventImages(row.value.images);
    if (!checked.ok) return checked;
    patch.images = checked.value;
  }
  return { ok: true, value: patch };
}

export function parseCreateEvent(raw: unknown): ValidationResult<CreateEventInput> {
  const row = inputRecord(raw, [
    "termId",
    "slug",
    "title",
    "date",
    "location",
    "summary",
    "article",
    "images",
  ]);
  if (!row.ok) return row;
  const { termId, ...rest } = row.value;
  const term = parseId(termId, 128);
  if (!term.ok) return failField("termId", "Choose an existing term.");
  for (const field of ["slug", "title", "date", "location", "summary", "article", "images"])
    if (!Object.hasOwn(rest, field)) return failField(field, "This field is required.");
  const checked = parseEventPatch(rest);
  if (!checked.ok) return checked;
  return { ok: true, value: { termId: term.value, ...checked.value } as CreateEventInput };
}

/**
 * Normalizes an optimistic-concurrency stamp (lane DAL2, item V4). A missing
 * value and an empty/blank string both mean "no version was supplied", so a
 * writer can never bypass the conflict check by sending "".
 */
export function normalizeExpectedUpdatedAt(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

export type CreateProjectInput = {
  name: string;
  slug?: string;
  status: ProjectStatus;
  summary: string;
  published: boolean;
};

export type ProjectPatch = Partial<CreateProjectInput> & {
  description?: string;
  objectives?: readonly string[];
  owner?: string;
  budgetPlannedCents?: number;
  budgetSpentCents?: number;
  linkedReceipts?: readonly string[];
  timeline?: string;
  sdgs?: readonly number[];
  milestones?: readonly { label: string; date: string }[];
  publicSections?: { overview: boolean; results: boolean; evidence: boolean; documents: boolean };
};

export type CreateExpenseInput = {
  receipt: string;
  description: string;
  category: string;
  transactedOn: string;
  amountCents: number;
  filePath?: string;
};

export type ExpensePatch = {
  receipt?: string;
  description?: string;
  category?: string;
  transactedOn?: string;
  amountCents?: number;
};

export type VoidExpenseInput = { receipt: string; reason: string };

export type CreateRecordInput = {
  title: string;
  type: string;
  docDate: string;
  filePath?: string;
};

export type RecordPatch = Partial<Pick<CreateRecordInput, "title" | "type" | "docDate">>;

export type CreateMeetingInput = {
  title: string;
  date: string;
  timeLabel: string;
  location: string;
  meetingType: AdminMeetingType;
};

export type MeetingPatch = Partial<CreateMeetingInput> & {
  agenda?: readonly { time: string; label: string }[];
};

export type CreateOfficerInput = {
  name: string;
  position: string;
  committee?: string;
  email?: string;
  officeHours: string;
};

export type OfficerPatch = Partial<CreateOfficerInput>;

export type MessageNoteInput = { id: string; note: string };

export const EXPENSE_CATEGORIES = optionValues(undefined, "financeCategories");
export const RECORD_TYPES = optionValues(undefined, "documentTypes");

const MESSAGE_STATUSES: readonly MessageStatus[] = ["New", "In review", "Resolved"];
const PROJECT_STATUSES: readonly ProjectStatus[] = ["Completed", "Ongoing", "Proposed"];
const RECORD_STATUSES: readonly AdminRecordStatus[] = [
  "Published",
  "Archived",
  "Draft",
  "Needs review",
];
const MEETING_TYPES = optionValues(undefined, "meetingTypes");
const ATTENDANCE_STATUSES: readonly AdminAttendanceStatus[] = [
  "Present",
  "Late",
  "Excused",
  "Unexcused",
];
const MAX_CENTS = 10_000_000_000;
const MAX_FORM_FIELD_LENGTH = 16_384;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

type InputRecord = Record<string, unknown>;

function inputRecord(value: unknown, allowed: readonly string[]): ValidationResult<InputRecord> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, fieldErrors: { input: "Input must be an object." } };
  }
  const keys = Object.keys(value);
  const unsafe = keys.find((key) => FORBIDDEN_KEYS.has(key));
  if (unsafe) return { ok: false, fieldErrors: { input: "Input contains an unsupported key." } };
  const unknown = keys.find((key) => !allowed.includes(key));
  if (unknown) return { ok: false, fieldErrors: { [unknown]: "This field is not supported." } };
  const result = Object.create(null) as InputRecord;
  for (const key of keys) result[key] = (value as InputRecord)[key];
  return { ok: true, value: result };
}

function failField(field: string, message: string): ValidationResult<never> {
  return { ok: false, fieldErrors: { [field]: message } };
}

function text(
  value: unknown,
  field: string,
  min: number,
  max: number,
  options: { allowEmpty?: boolean } = {},
): ValidationResult<string> {
  if (typeof value !== "string") return failField(field, "Enter text for this field.");
  if (value.length > max * 2 + 512) return failField(field, `Use no more than ${max} characters.`);
  const normalized = value.trim();
  const normalizedLength = Array.from(normalized).length;
  if (normalizedLength < min && !(options.allowEmpty && normalizedLength === 0))
    return failField(field, `Use at least ${min} characters.`);
  if (normalizedLength > max) return failField(field, `Use no more than ${max} characters.`);
  return { ok: true, value: normalized };
}

function enumValue<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string,
  message: string,
): ValidationResult<T> {
  if (typeof value === "string") {
    const normalized = value.trim();
    if (allowed.includes(normalized as T)) return { ok: true, value: normalized as T };
  }
  return failField(field, message);
}

function booleanValue(value: unknown, field: string): ValidationResult<boolean> {
  if (typeof value === "boolean") return { ok: true, value };
  return failField(field, "Choose yes or no.");
}

function integer(
  value: unknown,
  field: string,
  min: number,
  max: number,
): ValidationResult<number> {
  if (typeof value === "number" && Number.isInteger(value) && value >= min && value <= max) {
    return { ok: true, value };
  }
  return failField(field, `Enter a whole number from ${min} to ${max}.`);
}

function isoDate(value: unknown, field: string): ValidationResult<string> {
  if (typeof value !== "string") {
    return failField(field, "Use a date in YYYY-MM-DD format.");
  }
  const normalized = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    return failField(field, "Use a date in YYYY-MM-DD format.");
  }
  const parsed = new Date(`${normalized}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== normalized) {
    return failField(field, "Enter a real calendar date.");
  }
  return { ok: true, value: normalized };
}

function todayInManila(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function addDays(date: string, days: number): string {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

export function parseMoneyText(value: unknown, field = "amount"): ValidationResult<number> {
  if (typeof value !== "string")
    return failField(field, "Enter an amount in pesos, such as 1,234.50.");
  if (value.length > 32) return failField(field, "The amount is over the allowed limit.");
  const normalized = value.trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(normalized)) {
    return failField(field, "Enter an amount with up to two decimal places.");
  }
  const [whole = "0", fraction = ""] = normalized.replaceAll(",", "").split(".");
  const significantWhole = whole.replace(/^0+(?=\d)/, "");
  if (significantWhole.length > 9) return failField(field, "The amount is over the allowed limit.");
  const cents = BigInt(significantWhole) * 100n + BigInt(fraction.padEnd(2, "0") || "0");
  if (cents > BigInt(MAX_CENTS)) return failField(field, "The amount is over the allowed limit.");
  return { ok: true, value: Number(cents) };
}

function filePath(value: unknown, field = "filePath"): ValidationResult<string | undefined> {
  if (value === undefined || value === null || value === "") return { ok: true, value: undefined };
  const checked = text(value, field, 1, 200);
  if (!checked.ok) return checked;
  const hasControlCharacter = Array.from(checked.value).some((character) => {
    const code = character.codePointAt(0);
    return code !== undefined && code <= 31;
  });
  if (
    !(checked.value.startsWith("/documents/") || checked.value.startsWith("/images/")) ||
    checked.value.includes("..") ||
    checked.value.includes("\\") ||
    hasControlCharacter
  )
    return failField(field, "Choose a file path under /documents/ or /images/.");
  return { ok: true, value: checked.value };
}

export function hasFields(record: InputRecord): boolean {
  return Object.keys(record).length > 0;
}

function validateObjectives(value: unknown): ValidationResult<readonly string[]> {
  if (!Array.isArray(value) || value.length > 12)
    return failField("objectives", "Use up to 12 objectives.");
  const values: string[] = [];
  for (const item of value) {
    const checked = text(item, "objectives", 3, 200);
    if (!checked.ok) return checked;
    values.push(checked.value);
  }
  return { ok: true, value: values };
}

function validateSdgs(value: unknown): ValidationResult<readonly number[]> {
  if (!Array.isArray(value) || value.length > 5)
    return failField("sdgs", "Choose up to 5 unique SDGs.");
  const values: number[] = [];
  for (const item of value) {
    const checked = integer(item, "sdgs", 1, 17);
    if (!checked.ok) return checked;
    if (values.includes(checked.value)) return failField("sdgs", "Each SDG can appear only once.");
    values.push(checked.value);
  }
  return { ok: true, value: values };
}

function validateMilestones(
  value: unknown,
): ValidationResult<readonly { label: string; date: string }[]> {
  if (!Array.isArray(value) || value.length > 20)
    return failField("milestones", "Use up to 20 milestones.");
  const milestones: { label: string; date: string }[] = [];
  for (const milestone of value) {
    const record = inputRecord(milestone, ["label", "date"]);
    if (!record.ok) return failField("milestones", "Each milestone needs a label and date.");
    const label = text(record.value.label, "milestones", 3, 120);
    if (!label.ok) return label;
    const date = isoDate(record.value.date, "milestones");
    if (!date.ok) return date;
    milestones.push({ label: label.value, date: date.value });
  }
  return { ok: true, value: milestones };
}

function validatePublicSections(value: unknown): ValidationResult<{
  overview: boolean;
  results: boolean;
  evidence: boolean;
  documents: boolean;
}> {
  const record = inputRecord(value, ["overview", "results", "evidence", "documents"]);
  if (!record.ok) return failField("publicSections", "Choose a value for each public section.");
  const result: { overview: boolean; results: boolean; evidence: boolean; documents: boolean } = {
    overview: false,
    results: false,
    evidence: false,
    documents: false,
  };
  for (const field of ["overview", "results", "evidence", "documents"] as const) {
    const checked = booleanValue(record.value[field], `publicSections.${field}`);
    if (!checked.ok) return checked;
    result[field] = checked.value;
  }
  return { ok: true, value: result };
}

function projectFields(value: unknown): ValidationResult<InputRecord> {
  return inputRecord(value, [
    "name",
    "slug",
    "status",
    "summary",
    "published",
    "description",
    "objectives",
    "owner",
    "budgetPlannedCents",
    "budgetSpentCents",
    "linkedReceipt",
    "linkedReceipts",
    "timeline",
    "sdgs",
    "milestones",
    "publicSections",
  ]);
}

function generatedSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

function parseProjectValues(record: InputRecord, partial: boolean): ValidationResult<ProjectPatch> {
  if (partial && !hasFields(record))
    return failField("input", "Provide at least one field to update.");
  const value: ProjectPatch = {};
  if (Object.hasOwn(record, "name")) {
    const checked = text(record.name, "name", 3, 120);
    if (!checked.ok) return checked;
    value.name = checked.value;
  }
  if (Object.hasOwn(record, "slug")) {
    const checked = text(record.slug, "slug", 1, 60);
    if (!checked.ok || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(checked.value)) {
      return failField("slug", "Use lowercase letters, numbers and single hyphens.");
    }
    value.slug = checked.value;
  }
  if (Object.hasOwn(record, "status")) {
    const checked = enumValue(
      record.status,
      PROJECT_STATUSES,
      "status",
      "Choose Completed, Ongoing or Proposed.",
    );
    if (!checked.ok) return checked;
    value.status = checked.value;
  }
  if (Object.hasOwn(record, "summary")) {
    const checked = text(record.summary, "summary", 0, 280, { allowEmpty: true });
    if (!checked.ok) return checked;
    value.summary = checked.value;
  }
  if (Object.hasOwn(record, "published")) {
    const checked = booleanValue(record.published, "published");
    if (!checked.ok) return checked;
    value.published = checked.value;
  }
  for (const [field, max] of [
    ["description", 4000],
    ["owner", 120],
    ["timeline", 120],
  ] as const) {
    if (!Object.hasOwn(record, field)) continue;
    const checked = text(record[field], field, 0, max, { allowEmpty: true });
    if (!checked.ok) return checked;
    if (field === "description") value.description = checked.value;
    if (field === "owner") value.owner = checked.value;
    if (field === "timeline") value.timeline = checked.value;
  }
  if (Object.hasOwn(record, "objectives")) {
    const checked = validateObjectives(record.objectives);
    if (!checked.ok) return checked;
    value.objectives = checked.value;
  }
  for (const field of ["budgetPlannedCents", "budgetSpentCents"] as const) {
    if (!Object.hasOwn(record, field)) continue;
    const checked = integer(record[field], field, 0, MAX_CENTS);
    if (!checked.ok) return checked;
    value[field] = checked.value;
  }
  if (Object.hasOwn(record, "linkedReceipts") || Object.hasOwn(record, "linkedReceipt")) {
    const legacy = record.linkedReceipt;
    const receipts = Object.hasOwn(record, "linkedReceipts")
      ? record.linkedReceipts
      : typeof legacy === "string" && legacy.trim() === ""
        ? []
        : [legacy];
    if (!Array.isArray(receipts) || receipts.length > MAX_PROJECT_RECEIPTS) {
      return failField("linkedReceipts", `Choose up to ${MAX_PROJECT_RECEIPTS} receipts.`);
    }
    const valid: string[] = [];
    for (const receipt of receipts) {
      const checked = text(receipt, "linkedReceipts", 1, MAX_PROJECT_RECEIPT_LENGTH);
      if (!checked.ok) return failField("linkedReceipts", UNKNOWN_PROJECT_RECEIPT);
      valid.push(checked.value);
    }
    if (new Set(valid).size !== valid.length) {
      return failField("linkedReceipts", "Choose each receipt only once.");
    }
    value.linkedReceipts = valid;
  }
  if (Object.hasOwn(record, "sdgs")) {
    const checked = validateSdgs(record.sdgs);
    if (!checked.ok) return checked;
    value.sdgs = checked.value;
  }
  if (Object.hasOwn(record, "milestones")) {
    const checked = validateMilestones(record.milestones);
    if (!checked.ok) return checked;
    value.milestones = checked.value;
  }
  if (Object.hasOwn(record, "publicSections")) {
    const checked = validatePublicSections(record.publicSections);
    if (!checked.ok) return checked;
    value.publicSections = checked.value;
  }
  return { ok: true, value };
}

export function parseCreateProject(value: unknown): ValidationResult<CreateProjectInput> {
  const record = inputRecord(value, ["name", "slug", "status", "summary", "published"]);
  if (!record.ok) return record;
  if (typeof record.value.slug === "string" && record.value.slug.trim() === "")
    delete record.value.slug;
  const parsed = parseProjectValues(record.value, false);
  if (!parsed.ok) return parsed;
  const name = parsed.value.name;
  const status = parsed.value.status;
  const published = parsed.value.published;
  if (!name) return failField("name", "Enter a project name.");
  if (!status) return failField("status", "Choose a project status.");
  if (typeof published !== "boolean")
    return failField("published", "Choose whether this project is published.");
  const slug = parsed.value.slug ?? generatedSlug(name);
  if (!slug) return failField("name", "Use a project name with letters or numbers.");
  return {
    ok: true,
    value: {
      name,
      slug,
      status,
      summary: parsed.value.summary ?? "",
      published,
    },
  };
}

export function parseProjectPatch(value: unknown): ValidationResult<ProjectPatch> {
  const record = projectFields(value);
  if (!record.ok) return record;
  return parseProjectValues(record.value, true);
}

export function parseCreateExpense(
  value: unknown,
  categories: readonly string[] = EXPENSE_CATEGORIES,
): ValidationResult<CreateExpenseInput> {
  const record = inputRecord(value, [
    "receipt",
    "description",
    "category",
    "transactedOn",
    "amountCents",
    "filePath",
  ]);
  if (!record.ok) return record;
  const receipt = text(record.value.receipt, "receipt", 1, 11);
  if (!receipt.ok || !/^OR-\d{4}-\d{3}$/.test(receipt.value))
    return failField("receipt", "Use a receipt number like OR-2026-041.");
  const description = text(record.value.description, "description", 3, 160);
  if (!description.ok) return description;
  const category = enumValue(
    record.value.category,
    categories,
    "category",
    "Choose a listed expense category.",
  );
  if (!category.ok) return category;
  const transactedOn = isoDate(record.value.transactedOn, "transactedOn");
  if (!transactedOn.ok) return transactedOn;
  if (transactedOn.value > addDays(todayInManila(), 1))
    return failField("transactedOn", "The transaction date cannot be more than one day ahead.");
  const amountCents = integer(record.value.amountCents, "amountCents", 1, MAX_CENTS);
  if (!amountCents.ok) return amountCents;
  const path = filePath(record.value.filePath);
  if (!path.ok) return path;
  return {
    ok: true,
    value: {
      receipt: receipt.value,
      description: description.value,
      category: category.value,
      transactedOn: transactedOn.value,
      amountCents: amountCents.value,
      ...(path.value ? { filePath: path.value } : {}),
    },
  };
}

export function parseExpensePatch(
  value: unknown,
  categories: readonly string[] = EXPENSE_CATEGORIES,
  allowReceiptChange = false,
): ValidationResult<ExpensePatch> {
  const record = inputRecord(value, [
    "description",
    "category",
    "transactedOn",
    "amountCents",
    ...(allowReceiptChange ? ["receipt"] : []),
  ]);
  if (!record.ok) return record;
  if (!hasFields(record.value)) return failField("input", "Provide at least one field to update.");
  const parsed: ExpensePatch = {};
  if (Object.hasOwn(record.value, "receipt")) {
    const receipt = text(record.value.receipt, "receipt", 11, 11);
    if (!receipt.ok || !/^OR-\d{4}-\d{3}$/.test(receipt.value))
      return failField("receipt", "Use a receipt number like OR-2026-041.");
    parsed.receipt = receipt.value;
  }
  if (Object.hasOwn(record.value, "description")) {
    const checked = text(record.value.description, "description", 3, 160);
    if (!checked.ok) return checked;
    parsed.description = checked.value;
  }
  if (Object.hasOwn(record.value, "category")) {
    const checked = enumValue(
      record.value.category,
      categories,
      "category",
      "Choose a listed expense category.",
    );
    if (!checked.ok) return checked;
    parsed.category = checked.value;
  }
  if (Object.hasOwn(record.value, "transactedOn")) {
    const checked = isoDate(record.value.transactedOn, "transactedOn");
    if (!checked.ok) return checked;
    if (checked.value > addDays(todayInManila(), 1))
      return failField("transactedOn", "The transaction date cannot be more than one day ahead.");
    parsed.transactedOn = checked.value;
  }
  if (Object.hasOwn(record.value, "amountCents")) {
    const checked = integer(record.value.amountCents, "amountCents", 1, MAX_CENTS);
    if (!checked.ok) return checked;
    parsed.amountCents = checked.value;
  }
  return { ok: true, value: parsed };
}

export function parseVoidExpenseInput(value: unknown): ValidationResult<VoidExpenseInput> {
  const record = inputRecord(value, ["receipt", "reason"]);
  if (!record.ok) return record;
  const receipt = text(record.value.receipt, "receipt", 11, 11);
  if (!receipt.ok || !/^OR-\d{4}-\d{3}$/.test(receipt.value)) {
    return failField("receipt", "Use a receipt number like OR-2026-041.");
  }
  const reason = parseReasonText(record.value.reason);
  if (!reason.ok) return reason;
  if (Array.from(reason.value).length > 200) {
    return failField("reason", "Use no more than 200 characters.");
  }
  return { ok: true, value: { receipt: receipt.value, reason: reason.value } };
}

export function parseCreateRecord(
  value: unknown,
  recordTypes: readonly string[] = RECORD_TYPES,
): ValidationResult<CreateRecordInput> {
  const record = inputRecord(value, ["title", "type", "docDate", "filePath"]);
  if (!record.ok) return record;
  const title = text(record.value.title, "title", 3, 160);
  if (!title.ok) return title;
  const type = enumValue(record.value.type, recordTypes, "type", "Choose a listed record type.");
  if (!type.ok) return type;
  const docDate = isoDate(record.value.docDate, "docDate");
  if (!docDate.ok) return docDate;
  const path = filePath(record.value.filePath);
  if (!path.ok) return path;
  return {
    ok: true,
    value: {
      title: title.value,
      type: type.value,
      docDate: docDate.value,
      ...(path.value ? { filePath: path.value } : {}),
    },
  };
}

export function parseRecordPatch(
  value: unknown,
  recordTypes: readonly string[] = RECORD_TYPES,
): ValidationResult<RecordPatch> {
  const record = inputRecord(value, ["title", "type", "docDate"]);
  if (!record.ok) return record;
  if (!hasFields(record.value)) return failField("input", "Provide at least one field to update.");
  const parsed: RecordPatch = {};
  if (Object.hasOwn(record.value, "title")) {
    const checked = text(record.value.title, "title", 3, 160);
    if (!checked.ok) return checked;
    parsed.title = checked.value;
  }
  if (Object.hasOwn(record.value, "type")) {
    const checked = enumValue(
      record.value.type,
      recordTypes,
      "type",
      "Choose a listed record type.",
    );
    if (!checked.ok) return checked;
    parsed.type = checked.value;
  }
  if (Object.hasOwn(record.value, "docDate")) {
    const checked = isoDate(record.value.docDate, "docDate");
    if (!checked.ok) return checked;
    parsed.docDate = checked.value;
  }
  return { ok: true, value: parsed };
}

export function parseRecordStatus(value: unknown): ValidationResult<AdminRecordStatus> {
  return enumValue(
    value,
    RECORD_STATUSES,
    "status",
    "Choose Draft, Needs review, Published or Archived.",
  );
}

export function parseCreateMeeting(
  value: unknown,
  meetingTypes: readonly string[] = MEETING_TYPES,
): ValidationResult<CreateMeetingInput> {
  const record = inputRecord(value, ["title", "date", "timeLabel", "location", "meetingType"]);
  if (!record.ok) return record;
  const title = text(record.value.title, "title", 3, 120);
  if (!title.ok) return title;
  const date = isoDate(record.value.date, "date");
  if (!date.ok) return date;
  const timeLabel = text(record.value.timeLabel, "timeLabel", 0, 40, { allowEmpty: true });
  if (!timeLabel.ok) return timeLabel;
  const location = text(record.value.location, "location", 0, 120, { allowEmpty: true });
  if (!location.ok) return location;
  const meetingType = enumValue(
    record.value.meetingType,
    meetingTypes,
    "meetingType",
    "Choose a listed meeting type.",
  );
  if (!meetingType.ok) return meetingType;
  return {
    ok: true,
    value: {
      title: title.value,
      date: date.value,
      timeLabel: timeLabel.value,
      location: location.value,
      meetingType: meetingType.value,
    },
  };
}

function validateAgenda(
  value: unknown,
): ValidationResult<readonly { time: string; label: string }[]> {
  if (!Array.isArray(value) || value.length > 30)
    return failField("agenda", "Use up to 30 agenda items.");
  const items: { time: string; label: string }[] = [];
  for (const item of value) {
    const record = inputRecord(item, ["time", "label"]);
    if (!record.ok) return failField("agenda", "Each item needs a time and label.");
    const time = text(record.value.time, "agenda", 0, 20, { allowEmpty: true });
    if (!time.ok) return time;
    const label = text(record.value.label, "agenda", 2, 160);
    if (!label.ok) return label;
    items.push({ time: time.value, label: label.value });
  }
  return { ok: true, value: items };
}

export function parseMeetingPatch(
  value: unknown,
  meetingTypes: readonly string[] = MEETING_TYPES,
): ValidationResult<MeetingPatch> {
  const record = inputRecord(value, [
    "title",
    "date",
    "timeLabel",
    "location",
    "meetingType",
    "agenda",
  ]);
  if (!record.ok) return record;
  if (!hasFields(record.value)) return failField("input", "Provide at least one field to update.");
  const parsed: MeetingPatch = {};
  for (const field of ["title", "date", "timeLabel", "location", "meetingType"] as const) {
    if (!Object.hasOwn(record.value, field)) continue;
    if (field === "date") {
      const checked = isoDate(record.value.date, "date");
      if (!checked.ok) return checked;
      parsed.date = checked.value;
    } else if (field === "meetingType") {
      const checked = enumValue(
        record.value.meetingType,
        meetingTypes,
        "meetingType",
        "Choose a listed meeting type.",
      );
      if (!checked.ok) return checked;
      parsed.meetingType = checked.value;
    } else {
      const limits =
        field === "title"
          ? ([3, 120] as const)
          : field === "timeLabel"
            ? ([0, 40] as const)
            : ([0, 120] as const);
      const checked = text(record.value[field], field, limits[0], limits[1], {
        allowEmpty: limits[0] === 0,
      });
      if (!checked.ok) return checked;
      parsed[field] = checked.value;
    }
  }
  if (Object.hasOwn(record.value, "agenda")) {
    const checked = validateAgenda(record.value.agenda);
    if (!checked.ok) return checked;
    parsed.agenda = checked.value;
  }
  return { ok: true, value: parsed };
}

export function parseAttendanceStatus(value: unknown): ValidationResult<AdminAttendanceStatus> {
  return enumValue(
    value,
    ATTENDANCE_STATUSES,
    "status",
    "Choose Present, Late, Excused or Unexcused.",
  );
}

export function parseCreateOfficer(
  value: unknown,
): ValidationResult<CreateOfficerInput & { committee: string }> {
  const record = inputRecord(value, ["name", "position", "committee", "email", "officeHours"]);
  if (!record.ok) return record;
  const name = text(record.value.name, "name", 2, 80);
  if (!name.ok) return name;
  const position = text(record.value.position, "position", 2, 80);
  if (!position.ok) return position;
  const committee = text(
    record.value.committee === undefined ? "" : record.value.committee,
    "committee",
    2,
    120,
    { allowEmpty: true },
  );
  if (!committee.ok) return committee;
  const officeHours = text(record.value.officeHours ?? "", "officeHours", 0, 80, {
    allowEmpty: true,
  });
  if (!officeHours.ok) return officeHours;
  const emailValue = record.value.email;
  let email: string | undefined;
  if (emailValue !== undefined && emailValue !== "") {
    const checked = text(emailValue, "email", 3, 254);
    if (!checked.ok || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(checked.value))
      return failField("email", "Enter a valid email address.");
    email = checked.value;
  }
  return {
    ok: true,
    value: {
      name: name.value,
      position: position.value,
      committee: committee.value,
      officeHours: officeHours.value,
      ...(email ? { email } : {}),
    },
  };
}

export function parseOfficerPatch(value: unknown): ValidationResult<OfficerPatch> {
  const record = inputRecord(value, ["name", "position", "committee", "email", "officeHours"]);
  if (!record.ok) return record;
  if (!hasFields(record.value)) return failField("input", "Provide at least one field to update.");
  const parsed: OfficerPatch = {};
  for (const [field, min, max] of [
    ["name", 2, 80],
    ["position", 2, 80],
    ["committee", 2, 120],
    ["officeHours", 0, 80],
  ] as const) {
    if (!Object.hasOwn(record.value, field)) continue;
    const checked = text(record.value[field], field, min, max, {
      allowEmpty: field === "committee",
    });
    if (!checked.ok) return checked;
    parsed[field] = checked.value;
  }
  if (Object.hasOwn(record.value, "email")) {
    if (record.value.email === "") parsed.email = "";
    else {
      const checked = text(record.value.email, "email", 3, 254);
      if (!checked.ok || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(checked.value))
        return failField("email", "Enter a valid email address.");
      parsed.email = checked.value;
    }
  }
  return { ok: true, value: parsed };
}

export function parseActive(value: unknown): ValidationResult<boolean> {
  return booleanValue(value, "active");
}

// The live cap is enforced by admin_add_message_note under the database row lock.
export const MESSAGE_NOTE_LIMIT = 100;
export const MESSAGE_NOTE_LIMIT_MESSAGE = `This message already has the maximum of ${MESSAGE_NOTE_LIMIT} internal notes.`;

export function parseMessageNote(value: unknown): ValidationResult<string> {
  return text(value, "note", 1, 1000);
}

export function parseMessageNoteInput(value: unknown): ValidationResult<MessageNoteInput> {
  const record = inputRecord(value, ["id", "note"]);
  if (!record.ok) return record;
  const id = parseId(record.value.id);
  if (!id.ok) return id;
  const note = parseMessageNote(record.value.note);
  if (!note.ok) return note;
  return { ok: true, value: { id: id.value, note: note.value } };
}

export function parseFormData(
  formData: FormData,
  allowedKeys: readonly string[],
): ValidationResult<Record<string, string>> {
  const parsed = Object.create(null) as Record<string, string>;
  let failure: Record<string, string> | null = null;
  formData.forEach((value, key) => {
    if (failure) return;
    // React and Next add $ACTION_* fields to progressively enhanced server-action forms.
    if (key.startsWith("$ACTION")) return;
    if (FORBIDDEN_KEYS.has(key)) {
      failure = { input: "Input contains an unsupported key." };
      return;
    }
    if (!allowedKeys.includes(key)) {
      failure = { [key]: "This field is not supported." };
      return;
    }
    if (Object.hasOwn(parsed, key)) {
      failure = { [key]: "Provide this field only once." };
      return;
    }
    if (typeof value !== "string") {
      failure = { [key]: "File uploads are not supported here; attach later." };
      return;
    }
    if (value.length > MAX_FORM_FIELD_LENGTH) {
      failure = {
        [key]: key === "images" ? EVENT_IMAGE_BUDGET_MESSAGE : "This field is too long.",
      };
      return;
    }
    parsed[key] = value.trim();
  });
  return failure ? { ok: false, fieldErrors: failure } : { ok: true, value: parsed };
}

export function parseFormBoolean(
  value: string | undefined,
  field: string,
): ValidationResult<boolean> {
  if (value === "true") return { ok: true, value: true };
  if (value === "false") return { ok: true, value: false };
  return failField(field, "Choose yes or no.");
}

export function parseId(value: unknown, max = 64): ValidationResult<string> {
  if (typeof value !== "string") return failField("id", "ID must be a string.");
  const id = value.trim();
  if (id.length === 0) return failField("id", "ID is required.");
  if (id.length > max) return failField("id", `ID must be at most ${max} characters.`);
  // Allowlist for every PostgREST path and LIKE filter an id can reach:
  // letters, digits and `._:-` only. `*`, `%`, `(`, `)`, `,` and `|` stay
  // rejected so an id cannot smuggle filter syntax into `in.(...)`, `like.`
  // or `or=(...)` predicates (the store encodeURIComponent-quotes on top).
  if (!/^[A-Za-z0-9._:-]+$/.test(id)) return failField("id", "ID contains unsupported characters.");
  return { ok: true, value: id };
}

export function parseOfficerOrder(value: unknown): ValidationResult<string[]> {
  if (!Array.isArray(value) || value.length === 0 || value.length > 500) {
    return failField("order", "Provide between 1 and 500 officer IDs.");
  }
  const ids = new Set<string>();
  for (const item of value) {
    const id = parseId(item, 128);
    if (!id.ok) return id;
    if (ids.has(id.value)) return failField("order", "Officer IDs must be unique.");
    ids.add(id.value);
  }
  return { ok: true, value: [...ids] };
}

export function parseMessageStatus(value: unknown): ValidationResult<MessageStatus> {
  return enumValue(value, MESSAGE_STATUSES, "status", "Status must be New, In review or Resolved.");
}

function visibilityErrorField(message: string): string {
  if (message.toLowerCase().includes("project id")) return "id";
  if (message.includes("detailsPublic")) return "detailsPublic";
  if (message.includes("cardMetaPublic")) return "cardMetaPublic";
  return "body";
}

export function parseVisibilityInput(value: unknown): ValidationResult<ProjectVisibilityUpdate> {
  const checked = validateProjectVisibilityInput(value);
  if (checked.ok) return { ok: true, value: checked.value };
  const fieldErrors: Record<string, string> = {};
  for (const message of checked.errors) {
    const field = visibilityErrorField(message);
    fieldErrors[field] = fieldErrors[field] ? `${fieldErrors[field]} ${message}` : message;
  }
  return { ok: false, fieldErrors };
}

export const REASON_MIN_LENGTH = 10;
export const REASON_MAX_LENGTH = 500;
export const REASON_TOO_SHORT = "Write at least 10 characters.";

/**
 * Version stamps accepted as a compare-and-swap token (lane DAL4).
 *
 * Both stores must accept exactly the same set of stamps, or the same write
 * returns `invalid_input` live and `conflict` in the sandbox. Two shapes are
 * minted: the live database writes an ISO timestamptz string, and the sandbox
 * writes `${iso}#${sequence}` so two writes inside one millisecond still
 * differ. Anything else can never match a rendered stamp and must fail
 * closed. The shape also keeps a crafted version out of the live PostgREST
 * predicate, where `(` `)` and `,` carry filter meaning.
 */
const VERSION_STAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})(#\d{1,12})?$/;

/** True when the value is a stamp both stores would accept. */
export function isEntityVersionStamp(value: unknown): value is string {
  return typeof value === "string" && VERSION_STAMP_PATTERN.test(value);
}

export function isProjectVisibilityVersion(value: unknown): value is string {
  return (
    isEntityVersionStamp(value) &&
    isoDate(value.slice(0, 10), "version").ok &&
    Number.isFinite(Date.parse(value.split("#", 1)[0]!))
  );
}

export function parseReasonText(value: unknown): ValidationResult<string> {
  if (typeof value !== "string") return failField("reason", REASON_TOO_SHORT);
  const normalized = value.trim();
  if (Array.from(normalized).length < REASON_MIN_LENGTH)
    return failField("reason", REASON_TOO_SHORT);
  if (Array.from(normalized).length > REASON_MAX_LENGTH) {
    return failField("reason", `Use no more than ${REASON_MAX_LENGTH} characters.`);
  }
  return { ok: true, value: normalized };
}

export type AdminSettingsPatch = {
  allowCorrections?: boolean;
};

export function parseTermSemester(value: unknown): ValidationResult<TermSemester> {
  return enumValue(
    value,
    TERM_SEMESTERS,
    "semester",
    "Choose First Semester, Second Semester or Midyear.",
  );
}

function parseAcademicYear(value: unknown): ValidationResult<string> {
  if (typeof value !== "string")
    return failField("academicYear", "Use consecutive years like 2027-2028.");
  const normalized = value.trim();
  const match = /^(\d{4})-(\d{4})$/.exec(normalized);
  if (!match || Number(match[2]) !== Number(match[1]) + 1) {
    return failField("academicYear", "Use consecutive years like 2027-2028.");
  }
  return { ok: true, value: normalized };
}

export type TermDateBounds = {
  startsOn: string;
  endsOn: string;
};

function parseTermDateBounds(record: InputRecord): ValidationResult<TermDateBounds> {
  const startsOn = isoDate(record.startsOn, "startsOn");
  if (!startsOn.ok) return startsOn;
  const endsOn = isoDate(record.endsOn, "endsOn");
  if (!endsOn.ok) return endsOn;
  if (startsOn.value > endsOn.value) {
    return failField("endsOn", "The end date is before the start date.");
  }
  return { ok: true, value: { startsOn: startsOn.value, endsOn: endsOn.value } };
}

function parseOpeningCents(value: unknown): ValidationResult<number> {
  const checked = integer(value, "openingCents", 0, MAX_CENTS);
  if (!checked.ok) return failField("openingCents", "Use a peso amount of 0 or more.");
  return { ok: true, value: checked.value };
}

export function parseCreateTerm(
  value: unknown,
  existing: readonly ExistingTermSpan[] = [],
): ValidationResult<CreateTermInput> {
  const record = inputRecord(value, [
    "academicYear",
    "semester",
    "startsOn",
    "endsOn",
    "openingCents",
  ]);
  if (!record.ok) return record;
  const academicYear = parseAcademicYear(record.value.academicYear);
  if (!academicYear.ok) return academicYear;
  const semester = parseTermSemester(record.value.semester);
  if (!semester.ok) return semester;
  const bounds = parseTermDateBounds(record.value);
  if (!bounds.ok) return bounds;
  const openingCents =
    record.value.openingCents === undefined
      ? { ok: true as const, value: 0 }
      : parseOpeningCents(record.value.openingCents);
  if (!openingCents.ok) return openingCents;
  const formatted: CreateTermInput = {
    academicYear: academicYear.value,
    semester: semester.value,
    startsOn: bounds.value.startsOn,
    endsOn: bounds.value.endsOn,
    openingCents: openingCents.value,
  };
  const semantic = validateCreateTerm(formatted, existing);
  if (!semantic.ok) return semantic;
  return { ok: true, value: formatted };
}

export function parseTermPatch(
  value: unknown,
  current: Pick<AdminTerm, "academicYear" | "semester" | "startsOn" | "endsOn">,
  existing: readonly ExistingTermSpan[] = [],
): ValidationResult<TermPatch> {
  const record = inputRecord(value, [
    "startsOn",
    "endsOn",
    "openingCents",
    "published",
    "isPublished",
  ]);
  if (!record.ok) return record;
  if (Object.hasOwn(record.value, "published") && !Object.hasOwn(record.value, "isPublished")) {
    record.value.isPublished = record.value.published;
  }
  if (!hasFields(record.value)) return failField("input", "Provide at least one field to update.");
  const candidate: {
    startsOn?: string;
    endsOn?: string;
    openingCents?: number;
    isPublished?: boolean;
  } = {};
  if (Object.hasOwn(record.value, "startsOn") || Object.hasOwn(record.value, "endsOn")) {
    if (!Object.hasOwn(record.value, "startsOn") || !Object.hasOwn(record.value, "endsOn")) {
      return failField("endsOn", "Change the start and end dates together.");
    }
    const bounds = parseTermDateBounds(record.value);
    if (!bounds.ok) return bounds;
    candidate.startsOn = bounds.value.startsOn;
    candidate.endsOn = bounds.value.endsOn;
  }
  if (Object.hasOwn(record.value, "openingCents")) {
    const checked = parseOpeningCents(record.value.openingCents);
    if (!checked.ok) return checked;
    candidate.openingCents = checked.value;
  }
  if (Object.hasOwn(record.value, "isPublished")) {
    const checked = booleanValue(record.value.isPublished, "isPublished");
    if (!checked.ok) return checked;
    candidate.isPublished = checked.value;
  } else if (Object.hasOwn(record.value, "published")) {
    const checked = booleanValue(record.value.published, "published");
    if (!checked.ok) return checked;
    candidate.isPublished = checked.value;
  }
  const semantic = validateTermPatch(current, candidate, existing);
  if (!semantic.ok) return semantic;
  return { ok: true, value: semantic.value };
}

export function parseAdminSettingsPatch(value: unknown): ValidationResult<AdminSettingsPatch> {
  const record = inputRecord(value, ["allowCorrections"]);
  if (!record.ok) return record;
  if (!hasFields(record.value)) return failField("input", "Provide at least one field to update.");
  const checked = booleanValue(record.value.allowCorrections, "allowCorrections");
  if (!checked.ok) return checked;
  return { ok: true, value: { allowCorrections: checked.value } };
}

// --- DAL3b: officer access, email settings, feedback (2026-09-29) ---

export const SETUP_PASSWORD_MIN_LENGTH = 12;
export const SETUP_PASSWORD_MAX_LENGTH = 128;
export const SETUP_PASSWORD_TOO_SHORT = "Use at least 12 characters.";

export function parseSetupPassword(value: unknown, email: string): ValidationResult<string> {
  if (typeof value !== "string") return failField("password", SETUP_PASSWORD_TOO_SHORT);
  if (value.length < SETUP_PASSWORD_MIN_LENGTH)
    return failField("password", SETUP_PASSWORD_TOO_SHORT);
  if (value.length > SETUP_PASSWORD_MAX_LENGTH) {
    return failField("password", `Use no more than ${SETUP_PASSWORD_MAX_LENGTH} characters.`);
  }
  if (value === email || value.toLowerCase() === email.toLowerCase()) {
    return failField("password", "Choose a password that is not your email.");
  }
  return { ok: true, value };
}

export function parseOfficerSections(value: unknown): ValidationResult<AdminSection[]> {
  if (!Array.isArray(value)) return failField("sections", "Choose at least one section.");
  const sections: AdminSection[] = [];
  for (const entry of value) {
    if (typeof entry !== "string" || !isAdminSection(entry)) {
      return failField("sections", "Choose a valid section.");
    }
    if (!sections.includes(entry)) sections.push(entry);
  }
  if (sections.length === 0) return failField("sections", "Choose at least one section.");
  if (!sections.includes("dashboard"))
    return failField("sections", "Officer access always includes the dashboard.");
  return { ok: true, value: sections };
}

export type InviteAdminInput = {
  email: string;
  officerId?: string;
  sections: AdminSection[];
};

export function parseInviteAdminInput(value: unknown): ValidationResult<InviteAdminInput> {
  const record = inputRecord(value, ["email", "officerId", "sections"]);
  if (!record.ok) return record;
  if (typeof record.value.email !== "string" || !isValidAdminEmail(record.value.email)) {
    return failField("email", "Enter a valid email address.");
  }
  const sections = parseOfficerSections(record.value.sections);
  if (!sections.ok) return sections;
  const result: InviteAdminInput = {
    email: normalizeAdminEmail(record.value.email),
    sections: sections.value,
  };
  if (record.value.officerId !== undefined) {
    const officerId = parseId(record.value.officerId);
    if (!officerId.ok) return officerId;
    result.officerId = officerId.value;
  }
  return { ok: true, value: result };
}

export type UpdateAdminAccessInput = {
  sections?: AdminSection[];
  active?: boolean;
};

export function parseUpdateAdminAccessInput(
  value: unknown,
): ValidationResult<UpdateAdminAccessInput> {
  const record = inputRecord(value, ["sections", "active"]);
  if (!record.ok) return record;
  if (!hasFields(record.value)) return failField("input", "Provide at least one field to update.");
  const result: UpdateAdminAccessInput = {};
  if (Object.hasOwn(record.value, "sections")) {
    const sections = parseOfficerSections(record.value.sections);
    if (!sections.ok) return sections;
    result.sections = sections.value;
  }
  if (Object.hasOwn(record.value, "active")) {
    const active = booleanValue(record.value.active, "active");
    if (!active.ok) return active;
    result.active = active.value;
  }
  return { ok: true, value: result };
}

export type EmailSettingsPatch = {
  emailFrom?: string;
  emailNotifyTo?: string[];
  notifyOnFeedback?: boolean;
  allowEmailReplies?: boolean;
  askEmailOnFeedback?: boolean;
};

function parseEmailFrom(value: unknown): ValidationResult<string> {
  if (typeof value !== "string" || !isValidAdminEmail(value)) {
    return failField("emailFrom", "Enter a valid sender email address.");
  }
  return { ok: true, value: normalizeAdminEmail(value) };
}

function parseEmailNotifyTo(value: unknown): ValidationResult<string[]> {
  if (!Array.isArray(value) || value.length === 0 || value.length > 5) {
    return failField("emailNotifyTo", "Add between 1 and 5 notification addresses.");
  }
  const addresses: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string" || !isValidAdminEmail(entry)) {
      return failField("emailNotifyTo", "Enter valid notification email addresses.");
    }
    const normalized = normalizeAdminEmail(entry);
    if (!addresses.includes(normalized)) addresses.push(normalized);
  }
  return { ok: true, value: addresses };
}

export function parseEmailSettingsPatch(value: unknown): ValidationResult<EmailSettingsPatch> {
  const record = inputRecord(value, [
    "emailFrom",
    "emailNotifyTo",
    "notifyOnFeedback",
    "allowEmailReplies",
    "askEmailOnFeedback",
  ]);
  if (!record.ok) return record;
  if (!hasFields(record.value)) return failField("input", "Provide at least one field to update.");
  const result: EmailSettingsPatch = {};
  if (Object.hasOwn(record.value, "emailFrom")) {
    const from = parseEmailFrom(record.value.emailFrom);
    if (!from.ok) return from;
    result.emailFrom = from.value;
  }
  if (Object.hasOwn(record.value, "emailNotifyTo")) {
    const to = parseEmailNotifyTo(record.value.emailNotifyTo);
    if (!to.ok) return to;
    result.emailNotifyTo = to.value;
  }
  for (const key of ["notifyOnFeedback", "allowEmailReplies", "askEmailOnFeedback"] as const) {
    if (Object.hasOwn(record.value, key)) {
      const flag = booleanValue(record.value[key], key);
      if (!flag.ok) return flag;
      result[key] = flag.value;
    }
  }
  return { ok: true, value: result };
}

export type ReplyToMessageInput = { subject: string; body: string };
export function parseReplyToMessageInput(value: unknown): ValidationResult<ReplyToMessageInput> {
  const record = inputRecord(value, ["subject", "body"]);
  if (!record.ok) return record;
  const subject = text(record.value.subject, "subject", 1, 120);
  if (!subject.ok) return subject;
  if (/[\r\n]/.test(subject.value)) {
    return failField("subject", "Subject must not contain line breaks.");
  }
  const body = text(record.value.body, "body", 1, 5000);
  if (!body.ok) return body;
  return { ok: true, value: { subject: subject.value, body: body.value } };
}

export type FeedbackInput = {
  name?: string;
  email?: string;
  topic: string;
  message: string;
};

/** Provider API key (write-only): 8–200 chars, never logged or returned. */
export function parseEmailProviderKey(value: unknown): ValidationResult<string> {
  if (typeof value !== "string") return failField("providerKey", "Enter the provider key.");
  const normalized = value.trim();
  if (normalized.length < 8 || normalized.length > 200) {
    return failField("providerKey", "Enter the full provider key.");
  }
  return { ok: true, value: normalized };
}

export const FEEDBACK_MESSAGE_MAX_LENGTH = 8000;

export function parseFeedbackInput(value: unknown): ValidationResult<FeedbackInput> {
  const record = inputRecord(value, ["name", "email", "topic", "message", "website"]);
  if (!record.ok) return record;
  const result: FeedbackInput = { topic: "", message: "" };
  if (record.value.name !== undefined && record.value.name !== "") {
    const name = text(record.value.name, "name", 1, 100);
    if (!name.ok) return name;
    result.name = name.value;
  }
  if (record.value.email !== undefined && record.value.email !== "") {
    if (typeof record.value.email !== "string" || !isValidAdminEmail(record.value.email)) {
      return failField("email", "Enter a valid email address.");
    }
    result.email = normalizeAdminEmail(record.value.email);
  }
  const topic = text(record.value.topic, "topic", 1, 60);
  if (!topic.ok) return topic;
  result.topic = topic.value;
  const message = text(record.value.message, "message", 1, FEEDBACK_MESSAGE_MAX_LENGTH);
  if (!message.ok) return message;
  result.message = message.value;
  return { ok: true, value: result };
}
