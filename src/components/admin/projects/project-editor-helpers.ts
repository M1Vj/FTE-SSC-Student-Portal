import {
  formatDateInput,
  MONTH_NAMES,
  MONTH_SHORT,
  toISODate,
} from "@/components/admin/shared/date";
import {
  MAX_PROJECT_RECEIPTS,
  readProjectReceipts,
  type ProjectReceiptFields,
} from "@/domain/project-receipts";
import { MAX_SDGS } from "./sdgs";

export type MilestoneDraft = {
  key: string;
  label: string;
  date: string;
};

export type PhotoDraft = {
  key: string;
  src: string;
  caption: string;
};

export type PhotoSource = {
  src: string;
  caption: string;
};

export type LinkedDocDraft = {
  id: string;
  title: string;
  type: string;
  date: string;
};

export type PublicSectionsDraft = {
  overview: boolean;
  results: boolean;
  evidence: boolean;
  documents: boolean;
};

export const DEFAULT_PUBLIC_SECTIONS: PublicSectionsDraft = {
  overview: true,
  results: true,
  evidence: true,
  documents: true,
};

export type EditorSection = { id: string; label: string };

export type EditorDraft = {
  name: string;
  slug: string;
  slugChanged: boolean;
  showSlugField: boolean;
  status: string;
  committee: string;
  summary: string;
  description: string;
  detailsPublic: boolean;
  cardMetaPublic: boolean;
  sdgs: readonly number[];
  tags: readonly string[];
  tagInput: string;
  objectives: readonly string[];
  startDate: string;
  endDate: string;
  unparsedTimeline: string;
  milestones: readonly MilestoneDraft[];
  progress: string;
  budgetPlannedCents: number | null;
  budgetSpentCents: number | null;
  linkedReceipts: readonly string[];
  coverFileName: string;
  photos: readonly PhotoDraft[];
  evidenceFileName: string;
  linkedDocs: readonly LinkedDocDraft[];
  linkCandidate: string;
  publicSections: PublicSectionsDraft;
};

export type EditorSource = ProjectReceiptFields & {
  name: string;
  slug: string;
  status: string;
  summary: string;
  detailsPublic: boolean;
  cardMetaPublic: boolean;
  description: string;
  objectives: readonly string[];
  owner: string;
  budgetPlannedCents: number | null;
  budgetSpentCents: number | null;
  timeline: string;
  sdgsText: string;
  milestones: readonly { label: string; date: string }[];
  currentStatus: string;
  publicSections: PublicSectionsDraft | null;
  photos: readonly PhotoSource[];
  documents: readonly { id: string; label: string }[];
};

export type RecordOption = {
  id: string;
  title: string;
  type: string;
  date: string;
};

let draftKey = 0;

function nextKey(prefix: string): string {
  draftKey += 1;
  return `${prefix}-${draftKey}`;
}

export function parseSdgNumbers(sdgsText: string | undefined): number[] {
  if (!sdgsText) return [];
  const found = Array.from(sdgsText.matchAll(/SDG\s*(\d{1,2})/g)).map((match) => Number(match[1]));
  const unique: number[] = [];
  for (const number of found) {
    if (Number.isInteger(number) && number >= 1 && number <= 17 && !unique.includes(number)) {
      unique.push(number);
    }
  }
  return unique.slice(0, MAX_SDGS);
}

const VALID_MONTH_NAMES = new Set(
  [...MONTH_NAMES, ...MONTH_SHORT, "Sept"].map((month) => month.toLowerCase()),
);
const NAMED_DATE = /^\d{1,2}\s+([A-Za-z]{3,9})\s+\d{4}$/;

function parseSingleCalendarDate(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (isCalendarDate(trimmed)) return trimmed;
  const match = trimmed.match(NAMED_DATE);
  if (!match || !VALID_MONTH_NAMES.has(match[1].toLowerCase())) return "";
  const iso = toISODate(trimmed);
  return isCalendarDate(iso) ? iso : "";
}

export type ParsedTimeline = {
  start: string;
  end: string;
  malformed: boolean;
  startUnreadable: boolean;
  endUnreadable: boolean;
  raw: string;
};

export function inspectTimeline(timeline: string | undefined): ParsedTimeline {
  const raw = timeline ?? "";
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      start: "",
      end: "",
      malformed: false,
      startUnreadable: false,
      endUnreadable: false,
      raw,
    };
  }
  const endOnly = trimmed.match(/^End date:\s*(.+)$/i);
  if (endOnly) {
    const end = parseSingleCalendarDate(endOnly[1]);
    return {
      start: "",
      end,
      malformed: end === "",
      startUnreadable: false,
      endUnreadable: end === "",
      raw,
    };
  }
  // Some saved ranges have no spaces around the hyphen. Match two named-month
  // dates so a hyphen inside a single ISO date is never treated as a separator.
  const range =
    trimmed.match(/^(.+?)\s*[–—−]\s*(.+)$/) ??
    trimmed.match(/^(.+?)\s+-\s+(.+)$/) ??
    trimmed.match(/^(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})\s*-\s*(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})$/);
  if (range) {
    const start = parseSingleCalendarDate(range[1]);
    const end = parseSingleCalendarDate(range[2]);
    return {
      start,
      end,
      malformed: start === "" || end === "",
      startUnreadable: start === "",
      endUnreadable: end === "",
      raw,
    };
  }
  const start = parseSingleCalendarDate(trimmed);
  return {
    start,
    end: "",
    malformed: start === "",
    startUnreadable: start === "",
    endUnreadable: false,
    raw,
  };
}

export function parseTimelineRange(timeline: string | undefined): { start: string; end: string } {
  const { start, end } = inspectTimeline(timeline);
  return { start, end };
}

export function formatTimeline(start: string, end: string): string {
  if (start && end) return `${formatDateInput(start)} – ${formatDateInput(end)}`;
  if (start) return formatDateInput(start);
  if (end) return `End date: ${formatDateInput(end)}`;
  return "";
}

const pesoFormatter = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 2,
});

export function formatPeso(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return "₱0.00";
  return pesoFormatter.format(cents / 100);
}

export function budgetUsage(spentCents: number | null, plannedCents: number | null) {
  const planned = plannedCents ?? 0;
  const spent = spentCents ?? 0;
  const percent = planned > 0 ? Math.round((spent / planned) * 100) : 0;
  return {
    planned,
    percent,
    over: planned > 0 && spent > planned,
    barWidth: Math.min(100, Math.max(0, percent)),
  };
}

export function isImagePath(value: string): boolean {
  const normalized = value.trim().toLowerCase().split(/[?#]/, 1)[0] ?? "";
  if (normalized.startsWith("/")) {
    try {
      const decoded = decodeURIComponent(normalized);
      if (/[\\%]/.test(decoded) || Array.from(decoded).some((char) => char.charCodeAt(0) < 32))
        return false;
      if (decoded.split("/").some((segment) => segment === "." || segment === "..")) return false;
      return /^\/(?:images|documents)\/.+\.(?:avif|gif|jpe?g|png|svg|webp)$/.test(decoded);
    } catch {
      return false;
    }
  }
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.hostname === "www.vsu.edu.ph" &&
      /\.(?:avif|gif|jpe?g|png|svg|webp)$/i.test(url.pathname)
    );
  } catch {
    return false;
  }
}

export function nextMenuIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key === "ArrowDown") return current < 0 ? 0 : (current + 1) % count;
  if (key === "ArrowUp") return current < 0 ? count - 1 : (current + count - 1) % count;
  return null;
}

const PROJECT_PHOTO_ASSET_COUNTS: Readonly<Record<string, number>> = {
  "community-teaching-clinic": 3,
  "digital-portfolio-lab": 3,
  "learning-access-toolkit": 3,
  "peer-mentoring-hub": 1,
  "practice-teaching-exchange": 3,
  "project-basa": 6,
  "student-accessibility-wayfinding": 3,
  "teaching-laboratory-revitalization": 2,
};

export function projectPhotoSource(slug: string, index: number, value: string): string {
  if (isImagePath(value)) return value;
  const imageCount = PROJECT_PHOTO_ASSET_COUNTS[slug] ?? 0;
  return index < imageCount
    ? `/images/projects/${slug}-${index + 1}.jpg`
    : `/images/projects/${slug}-cover.jpg`;
}

export function sortMilestones(milestones: readonly MilestoneDraft[]): MilestoneDraft[] {
  return [...milestones].sort((a, b) => {
    if (!a.date && !b.date) return 0;
    if (!a.date) return 1;
    if (!b.date) return -1;
    return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
  });
}

export const sortMilestonesByDate = sortMilestones;

export function newMilestoneKey(): string {
  return nextKey("milestone");
}

export function committeesFrom(
  officerCommittees: readonly string[],
  owners: readonly string[],
): string[] {
  const seen = new Set<string>();
  for (const name of [...officerCommittees, ...owners]) {
    const trimmed = name.trim();
    if (trimmed) seen.add(trimmed);
  }
  return [...seen].sort((a, b) => a.localeCompare(b, "en"));
}

export function initialDraft(source: EditorSource, records: readonly RecordOption[]): EditorDraft {
  const range = inspectTimeline(source.timeline);
  const progressMatch = source.currentStatus.match(/\b(\d{1,3})%/);
  const byId = new Map(records.map((record) => [record.id, record]));
  return {
    name: source.name,
    slug: source.slug,
    slugChanged: false,
    showSlugField: false,
    status: source.status,
    committee: source.owner,
    summary: source.summary,
    description: source.description,
    detailsPublic: source.detailsPublic,
    cardMetaPublic: source.cardMetaPublic,
    sdgs: parseSdgNumbers(source.sdgsText),
    tags: [],
    tagInput: "",
    objectives: [...source.objectives],
    startDate: range.start,
    endDate: range.end,
    unparsedTimeline: range.malformed ? range.raw : "",
    milestones: source.milestones.map((milestone) => ({
      key: nextKey("milestone"),
      label: milestone.label,
      date: milestone.date,
    })),
    progress: progressMatch?.[1] ?? "",
    budgetPlannedCents: source.budgetPlannedCents,
    budgetSpentCents: source.budgetSpentCents,
    linkedReceipts: readProjectReceipts(source),
    coverFileName: "",
    photos: source.photos.map((entry) => ({
      key: nextKey("photo"),
      src: isImagePath(entry.src) ? entry.src : "",
      caption: entry.caption,
    })),
    evidenceFileName: "",
    linkedDocs: source.documents.map((document) => {
      const match = byId.get(document.id);
      return {
        id: document.id,
        title: match?.title ?? document.label,
        type: match?.type ?? "",
        date: match?.date ?? "",
      };
    }),
    linkCandidate: "",
    publicSections: { ...DEFAULT_PUBLIC_SECTIONS, ...(source.publicSections ?? {}) },
  };
}

export function snapshotDraft(draft: EditorDraft): string {
  return JSON.stringify({
    ...draft,
    tagInput: "",
    showSlugField: false,
    linkCandidate: "",
  });
}

export function projectContentPersistenceSnapshot(draft: EditorDraft): string {
  return JSON.stringify({
    name: draft.name,
    slug: draft.slug,
    slugChanged: draft.slugChanged,
    status: draft.status,
    committee: draft.committee,
    summary: draft.summary,
    description: draft.description,
    sdgs: draft.sdgs,
    objectives: draft.objectives,
    startDate: draft.startDate,
    endDate: draft.endDate,
    unparsedTimeline: draft.unparsedTimeline,
    milestones: draft.milestones.map(({ label, date }) => ({ label, date })),
    budgetPlannedCents: draft.budgetPlannedCents,
    budgetSpentCents: draft.budgetSpentCents,
    linkedReceipts: draft.linkedReceipts,
    publicSections: draft.publicSections,
  });
}

export function projectPersistenceSnapshot(draft: EditorDraft): string {
  return JSON.stringify({
    name: draft.name,
    slug: draft.slug,
    slugChanged: draft.slugChanged,
    status: draft.status,
    committee: draft.committee,
    summary: draft.summary,
    description: draft.description,
    detailsPublic: draft.detailsPublic,
    cardMetaPublic: draft.cardMetaPublic,
    sdgs: draft.sdgs,
    objectives: draft.objectives,
    startDate: draft.startDate,
    endDate: draft.endDate,
    unparsedTimeline: draft.unparsedTimeline,
    milestones: draft.milestones.map(({ label, date }) => ({ label, date })),
    budgetPlannedCents: draft.budgetPlannedCents,
    budgetSpentCents: draft.budgetSpentCents,
    linkedReceipts: draft.linkedReceipts,
    publicSections: draft.publicSections,
  });
}

export function unsupportedProjectChanges(initial: EditorDraft, draft: EditorDraft): string[] {
  const changes: string[] = [];
  if (JSON.stringify(initial.tags) !== JSON.stringify(draft.tags)) changes.push("tags");
  if (initial.progress !== draft.progress) changes.push("progress");
  if (JSON.stringify(initial.photos) !== JSON.stringify(draft.photos)) changes.push("photo edits");
  if (JSON.stringify(initial.linkedDocs) !== JSON.stringify(draft.linkedDocs))
    changes.push("linked records");
  if (
    initial.coverFileName !== draft.coverFileName ||
    initial.evidenceFileName !== draft.evidenceFileName
  ) {
    changes.push("selected files");
  }
  return changes;
}

export type FieldErrors = Record<string, string>;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isCalendarDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function fieldLength(value: string): number {
  return value.length;
}

function timelineResolution(draft: EditorDraft, baseline?: EditorDraft) {
  const startDate = draft.startDate.trim();
  const endDate = draft.endDate.trim();
  const raw = draft.unparsedTimeline;
  const parsed = inspectTimeline(raw);
  if (!parsed.malformed) {
    return { unresolvedStart: false, unresolvedEnd: false, unchangedRaw: false };
  }
  const unchangedRaw =
    baseline !== undefined &&
    baseline.unparsedTimeline === raw &&
    startDate === baseline.startDate.trim() &&
    endDate === baseline.endDate.trim();
  // Only the explicit clear action removes an unreadable date when both inputs are empty.
  return {
    unresolvedStart: parsed.startUnreadable && startDate === "",
    unresolvedEnd: parsed.endUnreadable && endDate === "",
    unchangedRaw,
  };
}

export function validateDraft(
  draft: EditorDraft,
  baseline?: EditorDraft,
  options: { allowUnchangedLegacyOrder?: boolean } = {},
): FieldErrors {
  const errors: FieldErrors = {};
  const name = draft.name.trim();
  if (fieldLength(name) < 3 || fieldLength(name) > 120) {
    errors["edit-name"] = "Project name must be 3 to 120 characters.";
  }
  if (draft.slugChanged) {
    const slug = draft.slug.trim();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 60) {
      errors["edit-slug"] =
        "Use lowercase letters, numbers and single hyphens, up to 60 characters.";
    }
  }
  if (!["Proposed", "Ongoing", "Completed"].includes(draft.status)) {
    errors["edit-status"] = "Choose Proposed, Ongoing or Completed.";
  }
  if (fieldLength(draft.summary.trim()) > 280) {
    errors["edit-summary"] = "Use no more than 280 characters.";
  }
  if (fieldLength(draft.description.trim()) > 4000) {
    errors["edit-description"] = "Use no more than 4000 characters.";
  }
  if (fieldLength(draft.committee.trim()) > 120) {
    errors["edit-committee"] = "Use no more than 120 characters.";
  }
  if (draft.objectives.length > 12) {
    errors["edit-objectives"] = "Use up to 12 objectives.";
  }
  draft.objectives.forEach((objective, index) => {
    const length = fieldLength(objective.trim());
    if (length < 3 || length > 200) {
      errors[`edit-objective-${index}`] = `Objective ${index + 1} must be 3 to 200 characters.`;
    }
  });
  const startDate = draft.startDate.trim();
  const endDate = draft.endDate.trim();
  if (startDate && !isCalendarDate(startDate)) {
    errors["edit-start"] = "Use a valid date.";
  }
  if (endDate && !isCalendarDate(endDate)) {
    errors["edit-end"] = "Use a valid date.";
  }
  const keepsLegacyOrder =
    options.allowUnchangedLegacyOrder === true &&
    baseline !== undefined &&
    startDate === baseline.startDate.trim() &&
    endDate === baseline.endDate.trim() &&
    draft.unparsedTimeline === baseline.unparsedTimeline;
  const resolution = timelineResolution(draft, baseline);
  const keepsUnchangedMalformed =
    options.allowUnchangedLegacyOrder === true && resolution.unchangedRaw;
  if (!keepsUnchangedMalformed) {
    if (!errors["edit-start"] && resolution.unresolvedStart) {
      errors["edit-start"] = "Enter a valid start date, or replace or clear the saved timeline.";
    }
    if (!errors["edit-end"] && resolution.unresolvedEnd) {
      errors["edit-end"] = "Enter a valid end date, or replace or clear the saved timeline.";
    }
  }
  if (
    !errors["edit-start"] &&
    !errors["edit-end"] &&
    !keepsLegacyOrder &&
    startDate &&
    endDate &&
    endDate < startDate
  ) {
    errors["edit-end"] = "End date must be on or after the start date";
  }
  if (draft.milestones.length > 20) {
    errors["edit-milestones"] = "Use up to 20 milestones.";
  }
  draft.milestones.forEach((milestone, index) => {
    const length = fieldLength(milestone.label.trim());
    if (length < 3 || length > 120) {
      errors[`edit-milestone-label-${index}`] =
        `Milestone ${index + 1} needs a label of 3 to 120 characters.`;
    }
    if (!isCalendarDate(milestone.date.trim())) {
      errors[`edit-milestone-date-${index}`] = `Milestone ${index + 1} needs a valid date.`;
    }
  });
  const progress = draft.progress.trim();
  if (progress) {
    const number = Number(progress);
    if (!Number.isInteger(number) || number < 0 || number > 100) {
      errors["edit-progress"] = "Progress must be a whole number from 0 to 100.";
    }
  }
  for (const [field, cents] of [
    ["edit-budget-planned", draft.budgetPlannedCents],
    ["edit-budget-spent", draft.budgetSpentCents],
  ] as const) {
    if (field === "edit-budget-spent" && draft.linkedReceipts.length > 0) continue;
    if (cents !== null && (!Number.isSafeInteger(cents) || cents < 0 || cents > 10_000_000_000)) {
      errors[field] = "Enter a valid amount from ₱0 to ₱100,000,000.00.";
    }
  }
  if (
    draft.budgetPlannedCents === null &&
    baseline?.budgetPlannedCents !== null &&
    baseline?.budgetPlannedCents !== undefined
  ) {
    errors["edit-budget-planned"] = "Enter ₱0.00 to clear this amount.";
  }
  if (
    draft.linkedReceipts.length === 0 &&
    draft.budgetSpentCents === null &&
    baseline?.budgetSpentCents !== null &&
    baseline?.budgetSpentCents !== undefined
  ) {
    errors["edit-budget-spent"] = "Enter ₱0.00 to clear this amount.";
  }
  if (draft.linkedReceipts.length > MAX_PROJECT_RECEIPTS) {
    errors["edit-receipt"] = `Choose up to ${MAX_PROJECT_RECEIPTS} receipts.`;
  }
  if (draft.sdgs.length > MAX_SDGS || new Set(draft.sdgs).size !== draft.sdgs.length) {
    errors["edit-sdgs"] = `Choose no more than ${MAX_SDGS} different goals.`;
  }
  if (draft.tags.length > 8) {
    errors["edit-tags"] = "Use up to 8 tags.";
  }
  draft.tags.forEach((tag) => {
    if (fieldLength(tag) > 24) {
      errors["edit-tags"] = "Each tag must be no more than 24 characters.";
    }
  });
  draft.photos.forEach((photo, index) => {
    if (fieldLength(photo.caption.trim()) > 80) {
      errors[`edit-photo-caption-${index}`] =
        `Photo ${index + 1} caption must be no more than 80 characters.`;
    }
  });
  return errors;
}

export function buildProjectFormData(
  id: string,
  draft: EditorDraft,
  version?: string,
  baseline?: EditorDraft,
): FormData {
  const form = new FormData();
  form.set("id", id);
  // Lane PROJ V2 (lesson 17): every direct edit carries the stamp it
  // loaded. An empty stamp is sent as-is; the server normalizes "" to
  // missing and rejects it, so a writer can never overwrite blind.
  form.set("version", version ?? "");
  form.set("name", draft.name.trim());
  if (draft.slugChanged) form.set("slug", draft.slug.trim());
  form.set("status", draft.status);
  form.set("summary", draft.summary.trim());
  form.set("description", draft.description.trim());
  form.set("owner", draft.committee.trim());
  form.set(
    "objectives",
    draft.objectives
      .map((objective) => objective.trim())
      .filter(Boolean)
      .join("\n"),
  );
  form.set("sdgs", draft.sdgs.join(","));
  form.set(
    "milestones",
    JSON.stringify(
      draft.milestones
        .filter((milestone) => milestone.label.trim() || milestone.date.trim())
        .map((milestone) => ({ label: milestone.label.trim(), date: milestone.date.trim() })),
    ),
  );
  form.set("publicSections", JSON.stringify(draft.publicSections));
  const startDate = draft.startDate.trim();
  const endDate = draft.endDate.trim();
  const resolution = timelineResolution(draft, baseline);
  const timelineChanged =
    !baseline ||
    startDate !== baseline.startDate.trim() ||
    endDate !== baseline.endDate.trim() ||
    draft.unparsedTimeline !== baseline.unparsedTimeline;
  if (timelineChanged && !resolution.unresolvedStart && !resolution.unresolvedEnd) {
    form.set("timeline", formatTimeline(startDate, endDate));
  }
  if (draft.budgetPlannedCents !== null) {
    form.set("budgetPlanned", (draft.budgetPlannedCents / 100).toFixed(2));
  }
  if (draft.linkedReceipts.length === 0 && draft.budgetSpentCents !== null) {
    form.set("budgetSpent", (draft.budgetSpentCents / 100).toFixed(2));
  }
  if (
    !baseline ||
    JSON.stringify(baseline.linkedReceipts) !== JSON.stringify(draft.linkedReceipts)
  ) {
    form.set("linkedReceipts", JSON.stringify(draft.linkedReceipts));
  }
  return form;
}

/**
 * Whether the editor may fire a compare-and-swap write. Saves and the delete
 * dialog share one gate so a missing stamp or a stamp mid-refresh can never
 * reach the store as a blind overwrite.
 */
export function canSubmitProjectSave(input: {
  supportedDirty: boolean;
  hasErrors: boolean;
  pending: boolean;
  versionKnown: boolean;
  stampRefreshing: boolean;
  stampBlocked?: boolean;
}): boolean {
  return (
    input.supportedDirty &&
    !input.hasErrors &&
    !input.pending &&
    input.versionKnown &&
    !input.stampRefreshing &&
    !input.stampBlocked
  );
}

export function isProjectTermPublished(
  term: { publicationStatus?: string; isPublished?: boolean } | null | undefined,
): boolean {
  return (
    term?.publicationStatus === "published" ||
    (term?.publicationStatus === undefined && term?.isPublished === true)
  );
}

export function projectPublicHref(input: {
  published: boolean;
  savedDetailsPublic: boolean;
  savedSlug: string;
  publicPageReady?: boolean;
  visibilityUncertain?: boolean;
  stampStale?: boolean;
}): string | undefined {
  if (!input.published || !input.savedDetailsPublic) return undefined;
  if (
    input.publicPageReady === false ||
    input.visibilityUncertain === true ||
    input.stampStale === true
  ) {
    return undefined;
  }
  const slug = input.savedSlug.trim();
  if (!slug) return undefined;
  return `/projects/${encodeURIComponent(slug)}`;
}

export type ProjectVisibilityPatchPayload = {
  id: string;
  expectedUpdatedAt: string;
  detailsPublic?: boolean;
  cardMetaPublic?: boolean;
  reason?: string;
};

export function buildProjectVisibilityPatch(input: {
  id: string;
  baseline: Pick<EditorDraft, "detailsPublic" | "cardMetaPublic">;
  draft: Pick<EditorDraft, "detailsPublic" | "cardMetaPublic">;
  expectedUpdatedAt: string;
  reason?: string;
}): ProjectVisibilityPatchPayload | null {
  const expectedUpdatedAt = input.expectedUpdatedAt.trim();
  if (!expectedUpdatedAt) return null;
  const detailsChanged = input.draft.detailsPublic !== input.baseline.detailsPublic;
  const cardMetaChanged = input.draft.cardMetaPublic !== input.baseline.cardMetaPublic;
  if (!detailsChanged && !cardMetaChanged) return null;
  const reason = input.reason?.trim() ?? "";
  return {
    id: input.id,
    expectedUpdatedAt,
    ...(detailsChanged ? { detailsPublic: input.draft.detailsPublic } : {}),
    ...(cardMetaChanged ? { cardMetaPublic: input.draft.cardMetaPublic } : {}),
    ...(reason ? { reason } : {}),
  };
}

export type VisibilityPatchClassification =
  | {
      kind: "success";
      mode: "live" | "sandbox";
      detailsPublic?: boolean;
      cardMetaPublic?: boolean;
    }
  | { kind: "conflict" }
  | {
      kind: "failed";
      message: string;
      versionInvalid: boolean;
      reasonError?: string;
    }
  | { kind: "uncertain" };

export function classifyVisibilityPatchResponse(
  status: number,
  payload: unknown,
  requested: Pick<ProjectVisibilityPatchPayload, "detailsPublic" | "cardMetaPublic">,
  hiding: boolean,
): VisibilityPatchClassification {
  const record =
    typeof payload === "object" && payload !== null && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : null;

  if (status >= 200 && status < 300) {
    const isSaved = record?.saved === true;
    const isPreview = record?.preview === true;
    if (!isSaved && !isPreview) return { kind: "uncertain" };
    const returnedProject =
      typeof record?.project === "object" &&
      record.project !== null &&
      !Array.isArray(record.project)
        ? (record.project as Record<string, unknown>)
        : null;
    if (
      requested.detailsPublic !== undefined &&
      returnedProject &&
      typeof returnedProject.detailsPublic === "boolean" &&
      returnedProject.detailsPublic !== requested.detailsPublic
    ) {
      return { kind: "uncertain" };
    }
    if (
      requested.cardMetaPublic !== undefined &&
      returnedProject &&
      typeof returnedProject.cardMetaPublic === "boolean" &&
      returnedProject.cardMetaPublic !== requested.cardMetaPublic
    ) {
      return { kind: "uncertain" };
    }
    return {
      kind: "success",
      mode: isPreview ? "sandbox" : "live",
      ...(typeof returnedProject?.detailsPublic === "boolean"
        ? { detailsPublic: returnedProject.detailsPublic }
        : requested.detailsPublic !== undefined
          ? { detailsPublic: requested.detailsPublic }
          : {}),
      ...(typeof returnedProject?.cardMetaPublic === "boolean"
        ? { cardMetaPublic: returnedProject.cardMetaPublic }
        : requested.cardMetaPublic !== undefined
          ? { cardMetaPublic: requested.cardMetaPublic }
          : {}),
    };
  }

  if (status === 409) return { kind: "conflict" };

  if (status === 400 || status === 401 || status === 403 || status === 404 || status === 429) {
    const serverErrors = Array.isArray(record?.errors)
      ? record.errors.filter(
          (entry): entry is string => typeof entry === "string" && entry.trim().length > 0,
        )
      : [];
    const firstError = serverErrors[0];
    if (status === 429) {
      return {
        kind: "failed",
        message: "Too many changes. Wait a moment and try again.",
        versionInvalid: false,
      };
    }
    if (status === 401) {
      return {
        kind: "failed",
        message: "Your admin session expired. Sign in again before saving.",
        versionInvalid: false,
      };
    }
    if (status === 403) {
      return {
        kind: "failed",
        message: "You do not have permission to change page visibility.",
        versionInvalid: false,
      };
    }
    if (status === 404) {
      return {
        kind: "failed",
        message: "Project was not found.",
        versionInvalid: false,
      };
    }
    const versionInvalid =
      firstError !== undefined && /reload|version/i.test(firstError) && !/reason/i.test(firstError);
    const reasonError =
      hiding && firstError !== undefined && /characters|reason/i.test(firstError)
        ? firstError
        : undefined;
    return {
      kind: "failed",
      message: firstError ?? "Page visibility was not saved.",
      versionInvalid,
      ...(reasonError ? { reasonError } : {}),
    };
  }

  return { kind: "uncertain" };
}

export const STALE_PROJECT_NOTICE = "Someone changed this item. Reload and review.";
export const VISIBILITY_REFRESH_STALE_NOTICE =
  "Page visibility was saved, but the latest project version did not load. Reload to get the latest version before making another change.";
export const COMBINED_CONFLICT_RELOAD_NOTICE =
  "Project details were saved, but page visibility could not be saved because the project changed. Reload to get the latest version, then review the switches.";
export const COMBINED_CONFLICT_RETRY_NOTICE =
  "Project details were saved, but page visibility could not be saved. Review the switches and save again.";

export type ProjectStampState =
  | { kind: "ready" }
  | {
      kind: "refreshing";
      previousVersion: string;
      reason: "visibility-saved" | "combined-conflict";
    }
  | { kind: "stale" }
  | { kind: "uncertain" };

export function reconcileProjectStampRefresh(input: {
  stampState: ProjectStampState;
  currentVersion: string;
  loadedServerVersion: string;
  serverVersion: string;
  baselineMatchesServer: boolean;
  currentNotice: string;
}): {
  stampState: ProjectStampState;
  version: string;
  notice: string;
} {
  const {
    stampState,
    currentVersion,
    loadedServerVersion,
    serverVersion,
    baselineMatchesServer,
    currentNotice,
  } = input;
  const serverKnown = serverVersion.trim() !== "";
  const versionChanged = serverVersion !== loadedServerVersion;

  if (stampState.kind === "ready") {
    if (versionChanged && serverKnown) {
      if (currentNotice === COMBINED_CONFLICT_RETRY_NOTICE && serverVersion !== currentVersion) {
        return {
          stampState: { kind: "stale" },
          version: currentVersion,
          notice: COMBINED_CONFLICT_RELOAD_NOTICE,
        };
      }
      if (baselineMatchesServer) {
        return { stampState, version: serverVersion, notice: currentNotice };
      }
      return {
        stampState: { kind: "stale" },
        version: currentVersion,
        notice:
          currentNotice === COMBINED_CONFLICT_RETRY_NOTICE
            ? COMBINED_CONFLICT_RELOAD_NOTICE
            : STALE_PROJECT_NOTICE,
      };
    }
    return { stampState, version: currentVersion, notice: currentNotice };
  }

  if (stampState.kind === "refreshing") {
    if (stampState.reason === "combined-conflict") {
      if (
        serverKnown &&
        versionChanged &&
        serverVersion === currentVersion &&
        baselineMatchesServer
      ) {
        return {
          stampState: { kind: "ready" },
          version: serverVersion,
          notice: COMBINED_CONFLICT_RETRY_NOTICE,
        };
      }
      return {
        stampState: { kind: "stale" },
        version: currentVersion,
        notice: /reload|changed|conflict|version/i.test(currentNotice)
          ? currentNotice
          : COMBINED_CONFLICT_RELOAD_NOTICE,
      };
    }

    // reason === "visibility-saved": clear refreshing on every completed server
    // refresh (even unchanged!) so controls can never stall disabled forever.
    if (serverKnown && baselineMatchesServer) {
      return { stampState: { kind: "ready" }, version: serverVersion, notice: "" };
    }
    const staleNotice =
      serverKnown && serverVersion !== stampState.previousVersion
        ? STALE_PROJECT_NOTICE
        : VISIBILITY_REFRESH_STALE_NOTICE;
    return { stampState: { kind: "stale" }, version: currentVersion, notice: staleNotice };
  }

  if (stampState.kind === "stale") {
    if (versionChanged && serverKnown && baselineMatchesServer) {
      return { stampState: { kind: "ready" }, version: serverVersion, notice: "" };
    }
    return { stampState, version: currentVersion, notice: currentNotice };
  }

  // "uncertain": stay fail-closed until an explicit full page reload.
  return { stampState, version: currentVersion, notice: currentNotice };
}

export function canAllowUnchangedLegacyTimeline(input: {
  published: boolean;
  publicLocked: boolean;
  correcting: boolean;
  version: string;
  supportedDirty: boolean;
  formHasTimeline: boolean;
}): boolean {
  return (
    input.published === false &&
    !input.publicLocked &&
    !input.correcting &&
    input.version.trim() !== "" &&
    input.supportedDirty &&
    !input.formHasTimeline
  );
}
/**
 * Payload for deleteEntityAction (lane PROJ). Lesson 4: only the fields the
 * action accepts, and lesson 17: the stamp the form loaded, so a stale delete
 * is refused instead of racing another officer's change.
 */
export function buildProjectDeletePayload(
  id: string,
  reason: string,
  expectedUpdatedAt: string,
): { kind: "project"; id: string; reason: string; expectedUpdatedAt: string } {
  return { kind: "project", id: id.trim(), reason: reason.trim(), expectedUpdatedAt };
}

export function projectCorrectionFields(draft: EditorDraft): Record<string, unknown> {
  const resolution = timelineResolution(draft);
  return {
    name: draft.name.trim(),
    slug: draft.slug.trim(),
    status: draft.status,
    summary: draft.summary.trim(),
    description: draft.description.trim(),
    owner: draft.committee.trim(),
    objectives: draft.objectives.map((value) => value.trim()).filter(Boolean),
    sdgs: [...draft.sdgs],
    milestones: draft.milestones
      .filter((item) => item.label.trim() || item.date.trim())
      .map((item) => ({ label: item.label.trim(), date: item.date.trim() })),
    publicSections: draft.publicSections,
    timeline:
      resolution.unresolvedStart || resolution.unresolvedEnd
        ? draft.unparsedTimeline
        : formatTimeline(draft.startDate.trim(), draft.endDate.trim()),
    ...(draft.budgetPlannedCents !== null ? { budgetPlannedCents: draft.budgetPlannedCents } : {}),
    ...(draft.linkedReceipts.length === 0 && draft.budgetSpentCents !== null
      ? { budgetSpentCents: draft.budgetSpentCents }
      : {}),
    linkedReceipts: draft.linkedReceipts,
  };
}

export function buildProjectCorrectionPatch(
  baseline: EditorDraft,
  draft: EditorDraft,
): Record<string, unknown> {
  const before = projectCorrectionFields(baseline);
  return Object.fromEntries(
    Object.entries(projectCorrectionFields(draft)).filter(
      ([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key]),
    ),
  );
}
