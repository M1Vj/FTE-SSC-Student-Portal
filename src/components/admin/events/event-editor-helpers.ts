import type { AdminEvent, CreateEventInput } from "@/domain/events";
import type { AdminTerm } from "@/domain/terms";
import { termSlug } from "@/domain/terms";
import {
  parseEventArticle,
  parseEventImages,
  parseEventPatch,
  parseId,
} from "@/server/admin/validation";
import { formatAdminDate } from "../shared/format-date";

export type ImageDraft = {
  key: string;
  src: string;
  alt: string;
  caption: string;
  isCover: boolean;
};

export type BlockDraft = {
  key: string;
  heading: string;
  paragraphs: string;
};

export type EventDraft = {
  termId: string;
  title: string;
  slug: string;
  date: string;
  location: string;
  summary: string;
  article: BlockDraft[];
  images: ImageDraft[];
};

export type EventErrorShape = {
  code?: string;
  message: string;
  fieldErrors?: Record<string, string>;
  mutationApplied?: boolean;
};

export type EventRecoveryState =
  | {
      kind: "reload";
      message: string;
    }
  | {
      kind: "create-unknown";
      message: string;
      attemptedSlug: string;
      attemptedTitle: string;
      attemptedTermId: string;
      reviewed: boolean;
    };

export type IncomingEventSyncResult =
  | { action: "ignore" }
  | { action: "adopt"; event: AdminEvent }
  | { action: "queue"; event: AdminEvent };

export type EventCorrectionChange = {
  label: string;
  from: string;
  to: string;
};

export const UNKNOWN_CREATE_MUTATION_APPLIED_MESSAGE =
  "This event may already have been created, but the editor could not verify the saved response. Your draft is still here. Check the Events list in a new tab before retrying so you do not create a duplicate.";
export const UNKNOWN_CREATE_NETWORK_MESSAGE =
  "The connection was interrupted before the editor could confirm whether this event was created. Your draft is still here. Check the Events list in a new tab before retrying so you do not create a duplicate.";
export const UNKNOWN_UPDATE_NETWORK_MESSAGE =
  "The connection was interrupted before the editor could confirm whether your changes were saved. Reload and review before trying again.";
export const UNKNOWN_PUBLISH_NETWORK_MESSAGE =
  "The connection was interrupted before the editor could confirm whether the publication status changed. Reload and review before trying again.";
export const UNKNOWN_RELOAD_NETWORK_MESSAGE =
  "The connection was interrupted before the latest event could be loaded. Check your connection and try again.";

const CREATED_EVENT_NOTICE_KEY = "fte-admin-created-event-notice";
let fallbackCreatedEventNotice: { id: string; message: string } | undefined;

export function rememberCreatedEventNotice(id: string, message: string): void {
  const payload = { id, message };
  fallbackCreatedEventNotice = payload;
  try {
    window.sessionStorage.setItem(CREATED_EVENT_NOTICE_KEY, JSON.stringify(payload));
  } catch {
    // Fall back to in-memory handoff when sessionStorage is unavailable.
  }
}

export function consumeCreatedEventNotice(id: string | undefined): string | null {
  if (!id) return null;
  let stored = fallbackCreatedEventNotice;
  try {
    const raw = window.sessionStorage.getItem(CREATED_EVENT_NOTICE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed === "object" &&
        typeof (parsed as { id?: unknown }).id === "string" &&
        typeof (parsed as { message?: unknown }).message === "string"
      ) {
        stored = parsed as { id: string; message: string };
      }
    }
  } catch {
    // Ignore storage read failures and rely on fallbackCreatedEventNotice.
  }
  if (!stored || stored.id !== id) return null;
  fallbackCreatedEventNotice = undefined;
  try {
    window.sessionStorage.removeItem(CREATED_EVENT_NOTICE_KEY);
  } catch {
    // Ignore storage removal failures.
  }
  return stored.message;
}

export function draftFor(event: AdminEvent | null, termId: string): EventDraft {
  return {
    termId: event?.termId ?? termId,
    title: event?.title ?? "",
    slug: event?.slug ?? "",
    date: event?.date ?? "",
    location: event?.location ?? "",
    summary: event?.summary ?? "",
    article:
      event?.article.map((block, index) => ({
        key: `block-${index}`,
        heading: block.heading,
        paragraphs: block.paragraphs.join("\n\n"),
      })) ?? [],
    images:
      event?.images.map((image, index) => ({
        ...image,
        caption: image.caption ?? "",
        key: `image-${index}`,
      })) ?? [],
  };
}

export function payloadFor(draft: EventDraft): CreateEventInput {
  return {
    ...draft,
    article: draft.article.map((block) => ({
      heading: block.heading,
      paragraphs: block.paragraphs
        .split(/\n\s*\n/)
        .map((value) => value.trim())
        .filter(Boolean),
    })),
    images: draft.images.map(({ src, alt, caption, isCover }) => ({
      src,
      alt,
      caption,
      isCover,
    })),
  };
}

export function slugForEventTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

export function applyEventTitleChange(
  current: EventDraft,
  nextTitle: string,
  isSaved: boolean,
): { draft: EventDraft; slugUpdated: boolean } {
  const autoSlug = !isSaved && (!current.slug || current.slug === slugForEventTitle(current.title));
  if (!autoSlug) return { draft: { ...current, title: nextTitle }, slugUpdated: false };
  return {
    draft: { ...current, title: nextTitle, slug: slugForEventTitle(nextTitle) },
    slugUpdated: true,
  };
}

export function patchEventImageByKey(
  images: readonly ImageDraft[],
  key: string,
  patch: Partial<ImageDraft>,
): ImageDraft[] {
  return images.map((image) => (image.key === key ? { ...image, ...patch } : image));
}

export function removeEventImageByKey(images: readonly ImageDraft[], key: string): ImageDraft[] {
  const removed = images.find((entry) => entry.key === key);
  const remaining = images.filter((entry) => entry.key !== key);
  if (!remaining.length) return [];
  const needsCover = removed?.isCover === true || !remaining.some((entry) => entry.isCover);
  if (!needsCover) return remaining;
  return remaining.map((entry, index) => ({ ...entry, isCover: index === 0 }));
}

export function reorderEventImages(
  images: readonly ImageDraft[],
  index: number,
  direction: -1 | 1,
): ImageDraft[] {
  const next = [...images];
  const to = index + direction;
  if (index < 0 || index >= next.length || to < 0 || to >= next.length) return next;
  [next[index], next[to]] = [next[to]!, next[index]!];
  return next;
}

export function eventFieldId(field: string): string {
  return `evt-${field.replaceAll(".", "-")}`;
}

export function eventFieldLabel(field: string): string {
  switch (field) {
    case "title":
      return "Title";
    case "slug":
      return "Web address";
    case "date":
      return "Date";
    case "location":
      return "Location";
    case "termId":
      return "Term";
    case "summary":
      return "Summary";
    case "article":
      return "Story";
    case "images":
      return "Images";
    default: {
      const articleMatch = /^article\.(\d+)\.(heading|paragraphs)$/.exec(field);
      if (articleMatch) {
        const index = Number(articleMatch[1]) + 1;
        return articleMatch[2] === "heading"
          ? `Section ${index} heading`
          : `Section ${index} paragraphs`;
      }
      const imageMatch = /^images\.(\d+)\.(src|alt|caption)$/.exec(field);
      if (imageMatch) {
        const index = Number(imageMatch[1]) + 1;
        if (imageMatch[2] === "src") return `Image ${index}`;
        if (imageMatch[2] === "alt") return `Image ${index} alt text`;
        return `Image ${index} caption`;
      }
      return field;
    }
  }
}

export function isTermPublished(term: AdminTerm | undefined): boolean {
  return (
    term?.publicationStatus === "published" ||
    (term?.publicationStatus === undefined && term?.isPublished === true)
  );
}

export function eventPublicHref(
  saved: AdminEvent | null,
  term: AdminTerm | undefined,
): string | undefined {
  if (!saved?.published || !isTermPublished(term)) return undefined;
  const termQuery = term
    ? `?term=${encodeURIComponent(termSlug(term.academicYear, term.semester))}`
    : "";
  return `/events/${encodeURIComponent(saved.slug)}${termQuery}`;
}

export function eventDateHint(term: AdminTerm | undefined): string | undefined {
  if (!term?.startsOn || !term.endsOn) return undefined;
  return `Choose a date between ${formatAdminDate(term.startsOn)} and ${formatAdminDate(term.endsOn)}.`;
}

type TermVisibility = "published" | "draft" | "archived" | "unknown";

function termVisibility(term: AdminTerm | undefined): TermVisibility {
  if (isTermPublished(term)) return "published";
  if (term?.publicationStatus === "archived") return "archived";
  if (term) return "draft";
  return "unknown";
}

export function eventPublishStatusCopy({
  saved,
  term,
  correcting,
}: {
  saved: AdminEvent | null;
  term: AdminTerm | undefined;
  correcting: boolean;
}): string {
  const visibility = termVisibility(term);
  if (!saved) {
    if (visibility === "published") {
      return "Save this draft before publishing it. Students cannot see drafts; once published in this term, students will see it immediately.";
    }
    if (visibility === "archived") {
      return "Save this draft before publishing it. Students cannot see drafts, and because its term is archived, publishing later will still keep it hidden from students.";
    }
    if (visibility === "draft") {
      return "Save this draft before publishing it. Students cannot see drafts, and because its term is still a draft, publishing later will keep it hidden until the term is published.";
    }
    return "Save this draft before publishing it. Students cannot see drafts.";
  }
  if (saved.published) {
    if (visibility === "published") {
      return correcting
        ? "This event stays visible to students with its current details while you edit. Saving your correction updates the public page immediately."
        : "This event is published and visible to students now. Ordinary edits are locked.";
    }
    if (visibility === "archived") {
      return correcting
        ? "This event is hidden from students because its term is archived. Saving your correction updates the archived event without showing it to students."
        : "This event is published, but students cannot see it because its term is archived. Ordinary edits are locked.";
    }
    if (visibility === "draft") {
      return correcting
        ? "This event is hidden from students until its term is published. Saving your correction updates what students will see when the term is published."
        : "This event is published, but students cannot see it until its term is published. Ordinary edits are locked.";
    }
    return correcting
      ? "Saving your correction updates this published event. Students only see it while its term is published."
      : "This event is published. Ordinary edits are locked. Students only see it while its term is published.";
  }
  if (visibility === "published") {
    return "This event is a draft. Students cannot see it. Publishing it now makes it visible to students immediately.";
  }
  if (visibility === "archived") {
    return "This event is a draft. Students cannot see it. Its term is archived, so publishing it will still keep it hidden from students.";
  }
  if (visibility === "draft") {
    return "This event is a draft. Students cannot see it. Its term is still a draft, so publishing it will keep it hidden until the term is published.";
  }
  return "This event is a draft. Students cannot see it.";
}

const LOCK_NOTICE_COPY: Record<TermVisibility, string> = {
  published:
    "This event is published. Ordinary edits are locked. Students can see it on the public events page. You can still unpublish it.",
  archived:
    "This event is published. Ordinary edits are locked. Students cannot see it because its term is archived. You can still unpublish it.",
  draft:
    "This event is published. Ordinary edits are locked. Students cannot see it until its term is published. You can still unpublish it.",
  unknown:
    "This event is published. Ordinary edits are locked. Students only see it while its term is published. You can still unpublish it.",
};

const CORRECTION_BANNER_COPY: Record<TermVisibility, string> = {
  published:
    "Correcting a published event. Students keep seeing the current version until you save; saving updates the public page immediately. Review your changes and give a reason before saving.",
  archived:
    "Correcting a published event in an archived term. Students cannot see it because its term is archived; saving updates the archived event without making it public. Review your changes and give a reason before saving.",
  draft:
    "Correcting a published event in a draft term. Students cannot see it yet; saving updates what students will see once the term is published. Review your changes and give a reason before saving.",
  unknown:
    "Correcting a published event. Students only see it while its term is published. Review your changes and give a reason before saving.",
};

const CORRECTION_DIALOG_COPY: Record<TermVisibility, string> = {
  published:
    "Students see this event now. Saving this correction updates the public events page immediately and records your reason in history.",
  archived:
    "This event is in an archived term, so students cannot see it. Saving updates the archived event without showing it to students and records your reason in history.",
  draft:
    "This event is in a draft term, so students cannot see it yet. Saving updates what students will see once the term is published and records your reason in history.",
  unknown:
    "Saving this correction updates this published event and records your reason in history. Students only see it while its term is published.",
};

const UNPUBLISH_IMPACT_COPY: Record<TermVisibility, string> = {
  published:
    "Unpublishing removes this event from the public events list immediately and makes its public page unavailable to students.",
  archived:
    "Students cannot see this event because its term is archived. Unpublishing returns it to a draft so it stays hidden if the term is published again.",
  draft:
    "Students cannot see this event yet because its term is still a draft. Unpublishing returns it to a draft so it stays hidden when the term is published.",
  unknown: "Unpublishing returns this event to a draft so students cannot see it.",
};

export function eventLockNoticeCopy(term: AdminTerm | undefined): string {
  return LOCK_NOTICE_COPY[termVisibility(term)];
}

export function eventCorrectionBannerCopy(term: AdminTerm | undefined): string {
  return CORRECTION_BANNER_COPY[termVisibility(term)];
}

export function eventCorrectionDialogDescription(term: AdminTerm | undefined): string {
  return CORRECTION_DIALOG_COPY[termVisibility(term)];
}

export function eventUnpublishImpactCopy(term: AdminTerm | undefined): string {
  return UNPUBLISH_IMPACT_COPY[termVisibility(term)];
}

export function eventPublishToastCopy(
  published: boolean,
  term: AdminTerm | undefined,
  sandbox: boolean,
): string {
  const suffix = sandbox ? " in test mode" : "";
  if (!published) return `Event unpublished${suffix}`;
  const visibility = termVisibility(term);
  if (visibility === "published") {
    return `Event published${suffix}. Students can see it now only if the term is still published.`;
  }
  if (visibility === "archived") {
    return `Event published${suffix}. It stays hidden because its term is archived.`;
  }
  if (visibility === "draft") {
    return `Event published${suffix}. It stays hidden until its term is published.`;
  }
  return `Event published${suffix}`;
}

function patchFieldError(
  field: "title" | "slug" | "location" | "summary",
  value: string,
  emptyMessage: string,
): string | undefined {
  if (!value.trim()) return emptyMessage;
  const checked = parseEventPatch({ [field]: value });
  return checked.ok ? undefined : checked.fieldErrors[field];
}

export function validateEventDraft(
  draft: EventDraft,
  terms: readonly AdminTerm[],
  options: { savedTermId?: string } = {},
): Record<string, string> {
  const errors: Record<string, string> = {};
  const payload = payloadFor(draft);

  const titleError = patchFieldError("title", payload.title, "Enter a title.");
  if (titleError) errors.title = titleError;

  const slugError = patchFieldError("slug", payload.slug, "Enter a web address.");
  if (slugError) errors.slug = slugError;

  const effectiveTermId = options.savedTermId ?? draft.termId;
  const effectiveTerm = terms.find((term) => term.id === effectiveTermId);

  const dateValue = payload.date.trim();
  if (!dateValue) {
    errors.date = "Choose a date for this event.";
  } else {
    const dateChecked = parseEventPatch({ date: payload.date });
    if (!dateChecked.ok && dateChecked.fieldErrors.date) {
      errors.date = dateChecked.fieldErrors.date;
    } else if (
      effectiveTerm?.startsOn &&
      effectiveTerm.endsOn &&
      (dateValue < effectiveTerm.startsOn || dateValue > effectiveTerm.endsOn)
    ) {
      errors.date = eventDateHint(effectiveTerm) ?? "Use a date between the term start and end.";
    }
  }

  const locationError = patchFieldError("location", payload.location, "Enter a location.");
  if (locationError) errors.location = locationError;

  if (!options.savedTermId) {
    const termChecked = parseId(draft.termId, 128);
    if (!termChecked.ok || (terms.length > 0 && !effectiveTerm)) {
      errors.termId = "Choose an existing term.";
    }
  }

  const summaryError = patchFieldError("summary", payload.summary, "Enter a summary.");
  if (summaryError) errors.summary = summaryError;

  if (payload.article.length > 12) {
    const checked = parseEventArticle(payload.article);
    if (!checked.ok && checked.fieldErrors.article) errors.article = checked.fieldErrors.article;
  } else {
    for (const [index, section] of payload.article.entries()) {
      if (!section.heading.trim()) {
        errors[`article.${index}.heading`] = "Enter a section heading.";
      } else {
        const headingChecked = parseEventArticle([{ heading: section.heading, paragraphs: ["a"] }]);
        if (!headingChecked.ok && headingChecked.fieldErrors["article.0.heading"]) {
          errors[`article.${index}.heading`] = headingChecked.fieldErrors["article.0.heading"];
        }
      }
      const paragraphsChecked = parseEventArticle([
        { heading: "a", paragraphs: section.paragraphs },
      ]);
      if (!paragraphsChecked.ok && paragraphsChecked.fieldErrors["article.0.paragraphs"]) {
        errors[`article.${index}.paragraphs`] =
          paragraphsChecked.fieldErrors["article.0.paragraphs"];
      }
    }
    const storyBudgetChecked = parseEventArticle(
      payload.article.map((section) => ({
        heading: "a",
        paragraphs: section.paragraphs.length
          ? section.paragraphs.map((paragraph) => paragraph.slice(0, 4000))
          : ["a"],
      })),
    );
    if (!storyBudgetChecked.ok && storyBudgetChecked.fieldErrors.article) {
      errors.article = storyBudgetChecked.fieldErrors.article;
    }
  }

  if (payload.images.length > 12) {
    const checked = parseEventImages(payload.images);
    if (!checked.ok && checked.fieldErrors.images) errors.images = checked.fieldErrors.images;
  } else {
    let hasImageFieldErrors = false;
    for (const [index, image] of payload.images.entries()) {
      if (!image.src.trim()) {
        errors[`images.${index}.src`] = "Upload an image or remove this entry.";
        hasImageFieldErrors = true;
      } else {
        const srcChecked = parseEventImages([
          { src: image.src, alt: "a", caption: "", isCover: true },
        ]);
        if (!srcChecked.ok && srcChecked.fieldErrors["images.0.src"]) {
          errors[`images.${index}.src`] = srcChecked.fieldErrors["images.0.src"];
          hasImageFieldErrors = true;
        }
      }
      const altChecked = parseEventImages([
        { src: "/images/valid.jpg", alt: image.alt, caption: "", isCover: true },
      ]);
      if (!altChecked.ok && altChecked.fieldErrors["images.0.alt"]) {
        errors[`images.${index}.alt`] = altChecked.fieldErrors["images.0.alt"];
        hasImageFieldErrors = true;
      }
      if (image.caption) {
        const captionChecked = parseEventImages([
          { src: "/images/valid.jpg", alt: "a", caption: image.caption, isCover: true },
        ]);
        if (!captionChecked.ok && captionChecked.fieldErrors["images.0.caption"]) {
          errors[`images.${index}.caption`] = captionChecked.fieldErrors["images.0.caption"];
          hasImageFieldErrors = true;
        }
      }
    }
    const coverChecked = parseEventImages(
      payload.images.map((image) => ({
        src: "/images/valid.jpg",
        alt: "a",
        caption: "",
        isCover: image.isCover,
      })),
    );
    if (!coverChecked.ok && coverChecked.fieldErrors.images) {
      errors.images = coverChecked.fieldErrors.images;
    } else if (!hasImageFieldErrors) {
      const budgetChecked = parseEventImages(payload.images);
      if (!budgetChecked.ok && budgetChecked.fieldErrors.images) {
        errors.images = budgetChecked.fieldErrors.images;
      }
    }
  }

  return errors;
}

export function clearEventFieldErrors(
  current: Record<string, string>,
  fields: readonly string[],
): Record<string, string> {
  if (!Object.keys(current).length) return current;
  let changed = false;
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(current)) {
    const matches = fields.some((field) => {
      if (key === field) return true;
      if (!key.startsWith(`${field}.`)) return false;
      return !fields.some((other) => other.startsWith(`${field}.`));
    });
    if (matches) changed = true;
    else next[key] = value;
  }
  return changed ? next : current;
}

export function inferServerFieldErrors(
  error: Pick<EventErrorShape, "message" | "fieldErrors">,
  term?: AdminTerm,
): Record<string, string> {
  if (error.fieldErrors && Object.keys(error.fieldErrors).length > 0) {
    return error.fieldErrors;
  }
  if (/web address/i.test(error.message)) {
    return { slug: "Choose a different web address." };
  }
  if (/date within this term/i.test(error.message)) {
    return { date: eventDateHint(term) ?? "Use a date between the term start and end." };
  }
  if (/existing term/i.test(error.message)) {
    return { termId: "Choose an existing term." };
  }
  return {};
}

export function isUnknownMutationResult(
  error: Pick<EventErrorShape, "code" | "message" | "mutationApplied">,
): boolean {
  if (error.mutationApplied) return true;
  if (error.code === "upstream_error") return true;
  if (/could not be verified|could not be read/i.test(error.message)) return true;
  return false;
}

export function needsEventReload(
  error: Pick<EventErrorShape, "code" | "message" | "mutationApplied">,
): boolean {
  if (isUnknownMutationResult(error)) return true;
  if (/reload/i.test(error.message)) return true;
  if (error.code === "conflict" && !/web address/i.test(error.message)) return true;
  return false;
}

export function eventReconciliationHref({
  slug,
  title,
  termId,
}: {
  slug: string;
  title: string;
  termId?: string;
}): string {
  const params = new URLSearchParams();
  const query = slug.trim() || title.trim();
  if (query) params.set("q", query);
  const trimmedTerm = termId?.trim() ?? "";
  if (trimmedTerm) params.set("term", trimmedTerm);
  return `/admin/events${params.size ? `?${params}` : ""}`;
}

export function eventVersionKey(event: AdminEvent | null): string {
  return event ? `${event.id}:${event.updatedAt}:${event.published ? "1" : "0"}` : "";
}

function parseEventTimestamp(updatedAt: string): number | null {
  const parsed = Date.parse(updatedAt);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isStaleIncomingEvent(
  incoming: AdminEvent,
  current: AdminEvent | null,
  acknowledgedPropKey?: string,
): boolean {
  if (!current || incoming.id !== current.id) return false;
  const incomingKey = eventVersionKey(incoming);
  if (incomingKey === eventVersionKey(current)) return true;
  if (acknowledgedPropKey && incomingKey === acknowledgedPropKey) return true;
  const incomingTime = parseEventTimestamp(incoming.updatedAt);
  const currentTime = parseEventTimestamp(current.updatedAt);
  if (incomingTime !== null && currentTime !== null && incomingTime < currentTime) {
    return true;
  }
  return false;
}

export function reconcileIncomingEvent({
  incoming,
  saved,
  pendingIncoming,
  acknowledgedPropKey,
  preserveDraft,
}: {
  incoming: AdminEvent | null;
  saved: AdminEvent | null;
  pendingIncoming: AdminEvent | null;
  acknowledgedPropKey: string;
  preserveDraft: boolean;
}): IncomingEventSyncResult {
  if (!incoming) return { action: "ignore" };
  if (isStaleIncomingEvent(incoming, saved, acknowledgedPropKey)) {
    return { action: "ignore" };
  }
  if (pendingIncoming && isStaleIncomingEvent(incoming, pendingIncoming)) {
    return { action: "ignore" };
  }
  if (preserveDraft) {
    return { action: "queue", event: incoming };
  }
  return { action: "adopt", event: incoming };
}

export function isNextRedirectError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof (error as { digest?: unknown }).digest === "string" &&
    (error as { digest: string }).digest.startsWith("NEXT_REDIRECT")
  );
}

function normalizeInlineText(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function truncateEnd(value: string, maxLength: number): string {
  const chars = Array.from(value);
  if (chars.length <= maxLength) return value;
  const slice = chars.slice(0, Math.max(1, maxLength - 1));
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace >= Math.floor(maxLength * 0.6) ? slice.slice(0, lastSpace) : slice;
  return `${cut.join("").trimEnd()}…`;
}

function formatFocusedExcerpt(
  chars: readonly string[],
  sharedStart: number,
  prefix: number,
  suffix: number,
  maxLength: number,
): string {
  const leading = sharedStart > 0 ? "…" : "";
  const budget = Math.max(24, maxLength - (leading ? 1 : 0));
  const diffEnd = chars.length - suffix;
  const leadLen = prefix - sharedStart;
  const changedLen = diffEnd - prefix;
  const rem = Math.max(16, budget - leadLen);

  if (changedLen + suffix <= rem) {
    return `${leading}${chars.slice(sharedStart).join("")}`;
  }

  let end = Math.min(chars.length, sharedStart + budget - 1);
  if (changedLen <= rem - 8) {
    const targetEnd = Math.min(chars.length, diffEnd + Math.min(suffix, rem - changedLen - 1));
    const tailSlice = chars.slice(diffEnd, targetEnd);
    const tailSpace = tailSlice.lastIndexOf(" ");
    end = tailSpace > 4 ? diffEnd + tailSpace : targetEnd;
  }
  const snippet = chars.slice(sharedStart, end).join("").trimEnd();
  return `${leading}${snippet}…`;
}

function formatFocusedTextDiff(
  beforeRaw: string,
  afterRaw: string,
  maxLength = 96,
): { from: string; to: string } {
  const before = normalizeInlineText(beforeRaw);
  const after = normalizeInlineText(afterRaw);
  if (!before && !after) {
    return { from: "Original spacing", to: "Updated spacing" };
  }
  if (!before) return { from: "None", to: truncateEnd(after, maxLength) };
  if (!after) return { from: truncateEnd(before, maxLength), to: "None" };
  if (before === after) {
    const label = truncateEnd(before, 72);
    return { from: `${label} (original spacing)`, to: `${label} (updated spacing)` };
  }

  const a = Array.from(before);
  const b = Array.from(after);
  if (a.length <= maxLength && b.length <= maxLength) {
    return { from: before, to: after };
  }

  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix += 1;

  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  let sharedStart = Math.max(0, prefix - 24);
  if (sharedStart > 0) {
    const windowEnd = Math.min(prefix, sharedStart + 10);
    const spaceOffset = a.slice(sharedStart, windowEnd).indexOf(" ");
    if (spaceOffset >= 0 && prefix - (sharedStart + spaceOffset + 1) >= 8) {
      sharedStart += spaceOffset + 1;
    }
  }

  const from = formatFocusedExcerpt(a, sharedStart, prefix, suffix, maxLength);
  const to = formatFocusedExcerpt(b, sharedStart, prefix, suffix, maxLength);
  if (from === to) {
    return { from: `${from} (${a.length} chars)`, to: `${to} (${b.length} chars)` };
  }
  return { from, to };
}

type SafeImageRef = {
  short: string;
  full: string;
};

function safeDecodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function sanitizeImageRef(src: string): SafeImageRef {
  const trimmed = src.trim();
  if (!trimmed) return { short: "None", full: "None" };
  if (/^data:/i.test(trimmed)) return { short: "Uploaded image", full: "Uploaded image" };

  if (trimmed.startsWith("/")) {
    const cleanPath = trimmed.split(/[?#]/, 1)[0] ?? "";
    const segments = cleanPath.split("/").filter(Boolean).map(safeDecodeSegment);
    const short = segments.at(-1) || "Local image";
    const full = segments.length > 1 ? segments.slice(-3).join("/") : short;
    return { short, full };
  }

  try {
    const parsed = new URL(trimmed);
    const segments = parsed.pathname.split("/").filter(Boolean).map(safeDecodeSegment);
    const host = parsed.hostname;
    const short = segments.at(-1) || host || "Image file";
    const pathTail = segments.slice(-3).join("/");
    const full = host ? (pathTail ? `${host}/${pathTail}` : host) : pathTail || short;
    return { short, full };
  } catch {
    const cleaned =
      trimmed.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/@]*@/i, "").split(/[?#]/, 1)[0] ?? "";
    const segments = cleaned.split("/").filter(Boolean);
    const short = segments.at(-1) || "Image file";
    return { short: truncateEnd(short, 60), full: truncateEnd(cleaned || short, 80) };
  }
}

function formatImageSrcPair(beforeSrc: string, afterSrc: string): { from: string; to: string } {
  const before = sanitizeImageRef(beforeSrc);
  const after = sanitizeImageRef(afterSrc);
  if (before.short !== after.short) {
    return formatFocusedTextDiff(before.short, after.short, 80);
  }
  if (before.full !== after.full) {
    return formatFocusedTextDiff(before.full, after.full, 80);
  }
  const label = truncateEnd(before.short, 60);
  return { from: `${label} (previous file)`, to: `${label} (updated file)` };
}

function describeSingleSection(section: CreateEventInput["article"][number]): string {
  const heading = normalizeInlineText(section.heading) || "Untitled section";
  const count = `${section.paragraphs.length} ${section.paragraphs.length === 1 ? "paragraph" : "paragraphs"}`;
  const lead = section.paragraphs[0] ? normalizeInlineText(section.paragraphs[0]) : "";
  return lead
    ? `${truncateEnd(heading, 40)} (${count}: ${truncateEnd(lead, 48)})`
    : `${truncateEnd(heading, 40)} (${count})`;
}

function formatSectionOrder(sections: ReadonlyArray<{ heading: string; index: number }>): string {
  return sections
    .map(
      (section, pos) =>
        `${pos + 1}. ${truncateEnd(normalizeInlineText(section.heading) || `Section ${section.index + 1}`, 32)}`,
    )
    .join("; ");
}

function diffSectionFields(
  sectionNumber: number,
  beforeSection: CreateEventInput["article"][number],
  afterSection: CreateEventInput["article"][number],
  out: EventCorrectionChange[],
): void {
  if (beforeSection.heading !== afterSection.heading) {
    out.push({
      label: `Section ${sectionNumber} heading`,
      ...formatFocusedTextDiff(beforeSection.heading, afterSection.heading),
    });
  }
  const maxParagraphs = Math.max(beforeSection.paragraphs.length, afterSection.paragraphs.length);
  for (let p = 0; p < maxParagraphs; p += 1) {
    const beforeParagraph = beforeSection.paragraphs[p];
    const afterParagraph = afterSection.paragraphs[p];
    if (beforeParagraph === afterParagraph) continue;
    const label = `Section ${sectionNumber} paragraph ${p + 1}`;
    if (beforeParagraph === undefined) {
      out.push({
        label,
        from: "None",
        to: truncateEnd(normalizeInlineText(afterParagraph ?? ""), 96) || "Empty",
      });
    } else if (afterParagraph === undefined) {
      out.push({
        label,
        from: truncateEnd(normalizeInlineText(beforeParagraph), 96) || "Empty",
        to: "Removed",
      });
    } else {
      out.push({ label, ...formatFocusedTextDiff(beforeParagraph, afterParagraph) });
    }
  }
}

function diffKeyedItems<T extends { key: string; index: number }>({
  beforeItems,
  afterItems,
  removedLabel,
  addedLabel,
  orderLabel,
  describe,
  formatOrder,
  diffFields,
  out,
}: {
  beforeItems: readonly T[];
  afterItems: readonly T[];
  removedLabel: (oldNumber: number) => string;
  addedLabel: (newNumber: number) => string;
  orderLabel: string;
  describe: (item: T) => string;
  formatOrder: (
    beforeSurviving: readonly T[],
    afterSurviving: readonly T[],
    beforeByKey: ReadonlyMap<string, T>,
  ) => { from: string; to: string };
  diffFields: (num: number, beforeItem: T, afterItem: T, out: EventCorrectionChange[]) => void;
  out: EventCorrectionChange[];
}): boolean {
  const beforeByKey = new Map(beforeItems.map((item) => [item.key, item]));
  const afterKeySet = new Set(afterItems.map((item) => item.key));
  const hasKeyOverlap = afterItems.some((item) => beforeByKey.has(item.key));

  if (!hasKeyOverlap) {
    const maxLen = Math.max(beforeItems.length, afterItems.length);
    for (let i = 0; i < maxLen; i += 1) {
      const b = beforeItems[i];
      const a = afterItems[i];
      if (!b && a) out.push({ label: addedLabel(i + 1), from: "None", to: describe(a) });
      else if (b && !a) out.push({ label: removedLabel(i + 1), from: describe(b), to: "Removed" });
      else if (b && a) diffFields(i + 1, b, a, out);
    }
    return false;
  }

  for (const item of beforeItems) {
    if (!afterKeySet.has(item.key)) {
      out.push({ label: removedLabel(item.index + 1), from: describe(item), to: "Removed" });
    }
  }

  const beforeSurviving = beforeItems.filter((item) => afterKeySet.has(item.key));
  const afterSurviving = afterItems.filter((item) => beforeByKey.has(item.key));
  if (
    beforeSurviving.length > 1 &&
    beforeSurviving.map((item) => item.key).join("\0") !==
      afterSurviving.map((item) => item.key).join("\0")
  ) {
    out.push({
      label: orderLabel,
      ...formatOrder(beforeSurviving, afterSurviving, beforeByKey),
    });
  }

  for (const [afterIndex, item] of afterItems.entries()) {
    const prev = beforeByKey.get(item.key);
    if (!prev) {
      out.push({ label: addedLabel(afterIndex + 1), from: "None", to: describe(item) });
    } else {
      diffFields(afterIndex + 1, prev, item, out);
    }
  }
  return true;
}

function diffArticleChanges(
  baseline: EventDraft,
  draft: EventDraft,
  before: CreateEventInput["article"],
  after: CreateEventInput["article"],
  out: EventCorrectionChange[],
): void {
  const beforeItems = before.map((section, index) => ({
    ...section,
    key: baseline.article[index]?.key ?? `before-block-${index}`,
    index,
  }));
  const afterItems = after.map((section, index) => ({
    ...section,
    key: draft.article[index]?.key ?? `after-block-${index}`,
    index,
  }));

  diffKeyedItems({
    beforeItems,
    afterItems,
    removedLabel: (n) => `Story section ${n} (removed)`,
    addedLabel: (n) => `Section ${n} (added)`,
    orderLabel: "Story section order",
    describe: describeSingleSection,
    formatOrder: (beforeSurviving, afterSurviving, beforeByKey) => {
      const from = formatSectionOrder(beforeSurviving);
      const to = formatSectionOrder(afterSurviving);
      if (from !== to) return { from, to };
      const withPos = (list: typeof beforeSurviving) =>
        list
          .map((item, pos) => {
            const orig = (beforeByKey.get(item.key)?.index ?? item.index) + 1;
            return `${pos + 1}. ${truncateEnd(normalizeInlineText(item.heading) || "Section", 24)} (was ${orig})`;
          })
          .join("; ");
      return { from: withPos(beforeSurviving), to: withPos(afterSurviving) };
    },
    diffFields: diffSectionFields,
    out,
  });
}

type IndexedImage = CreateEventInput["images"][number] & {
  key: string;
  index: number;
};

function imageFingerprint(image: CreateEventInput["images"][number]): string {
  return `${image.src}\0${image.alt}\0${image.caption ?? ""}\0${image.isCover ? "1" : "0"}`;
}

function describeSingleImage(image: CreateEventInput["images"][number]): string {
  const alt = normalizeInlineText(image.alt);
  const file = truncateEnd(sanitizeImageRef(image.src).short, 40);
  const caption = normalizeInlineText(image.caption ?? "");
  const parts = [alt ? truncateEnd(alt, 44) : file];
  if (alt && file && file !== "None") parts.push(`(${file})`);
  if (caption) parts.push(`— ${truncateEnd(caption, 32)}`);
  if (image.isCover) parts.push("[cover]");
  return parts.join(" ");
}

function formatCoverRef(image: IndexedImage | undefined, positionIndex: number): string {
  if (!image) return "None";
  const alt = normalizeInlineText(image.alt);
  const file = truncateEnd(sanitizeImageRef(image.src).short, 32);
  const label = alt ? `${truncateEnd(alt, 40)} (${file})` : file;
  return `Image ${positionIndex + 1}: ${label}`;
}

function formatImageOrderPair(
  beforeList: readonly IndexedImage[],
  afterList: readonly IndexedImage[],
  originIndexByKey?: ReadonlyMap<string, number>,
): { from: string; to: string } {
  const labelsWith = (list: readonly IndexedImage[], mode: "alt" | "file" | "origin") =>
    list.map((img) => {
      const alt = truncateEnd(normalizeInlineText(img.alt) || "Untitled", 28);
      const file = truncateEnd(sanitizeImageRef(img.src).short, 28);
      if (mode === "alt") return alt;
      if (mode === "file") return `${alt} (${file})`;
      const orig = (originIndexByKey?.get(img.key) ?? img.index) + 1;
      return `${alt} (${file}, photo ${orig})`;
    });
  const isUnique = (labels: readonly string[]) => new Set(labels).size === labels.length;
  const numbered = (labels: readonly string[]) =>
    labels.map((label, pos) => `${pos + 1}. ${label}`).join("; ");

  for (const mode of ["alt", "file", "origin"] as const) {
    const fromLabels = labelsWith(beforeList, mode);
    const toLabels = labelsWith(afterList, mode);
    if (!isUnique(fromLabels) || !isUnique(toLabels)) continue;
    const from = numbered(fromLabels);
    const to = numbered(toLabels);
    if (from !== to) return { from, to };
  }
  return {
    from: `${beforeList.length} images (previous order)`,
    to: `${afterList.length} images (updated order)`,
  };
}

function diffImageFields(
  imageNumber: number,
  beforeImage: IndexedImage,
  afterImage: IndexedImage,
  out: EventCorrectionChange[],
): void {
  if (beforeImage.src !== afterImage.src) {
    out.push({
      label: `Image ${imageNumber} file`,
      ...formatImageSrcPair(beforeImage.src, afterImage.src),
    });
  }
  if (beforeImage.alt !== afterImage.alt) {
    out.push({
      label: `Image ${imageNumber} alt text`,
      ...formatFocusedTextDiff(beforeImage.alt, afterImage.alt),
    });
  }
  const beforeCaption = beforeImage.caption ?? "";
  const afterCaption = afterImage.caption ?? "";
  if (beforeCaption !== afterCaption) {
    out.push({
      label: `Image ${imageNumber} caption`,
      ...formatFocusedTextDiff(beforeCaption, afterCaption),
    });
  }
}

function diffImageChanges(
  baseline: EventDraft,
  draft: EventDraft,
  before: CreateEventInput["images"],
  after: CreateEventInput["images"],
  out: EventCorrectionChange[],
): void {
  const beforeItems: IndexedImage[] = before.map((image, index) => ({
    ...image,
    key: baseline.images[index]?.key ?? `before-image-${index}`,
    index,
  }));
  const afterItems: IndexedImage[] = after.map((image, index) => ({
    ...image,
    key: draft.images[index]?.key ?? `after-image-${index}`,
    index,
  }));

  const originByKey = new Map(beforeItems.map((item) => [item.key, item.index]));

  // Detect pure reorder even if caller rebuilt positional keys via draftFor().
  if (beforeItems.length > 1 && beforeItems.length === afterItems.length) {
    const beforePrints = beforeItems.map(imageFingerprint);
    const afterPrints = afterItems.map(imageFingerprint);
    const orderChanged = beforePrints.some((fp, idx) => fp !== afterPrints[idx]);
    if (
      orderChanged &&
      [...beforePrints].sort().join("\u0001") === [...afterPrints].sort().join("\u0001")
    ) {
      out.push({
        label: "Image order",
        ...formatImageOrderPair(beforeItems, afterItems, originByKey),
      });
      return;
    }
  }

  const hasKeyOverlap = diffKeyedItems({
    beforeItems,
    afterItems,
    removedLabel: (n) => `Image ${n} (removed)`,
    addedLabel: (n) => `Image ${n} (added)`,
    orderLabel: "Image order",
    describe: describeSingleImage,
    formatOrder: (beforeSurviving, afterSurviving) =>
      formatImageOrderPair(beforeSurviving, afterSurviving, originByKey),
    diffFields: diffImageFields,
    out,
  });

  const beforeCoverIndex = beforeItems.findIndex((item) => item.isCover);
  const afterCoverIndex = afterItems.findIndex((item) => item.isCover);
  const beforeCover = beforeCoverIndex >= 0 ? beforeItems[beforeCoverIndex] : undefined;
  const afterCover = afterCoverIndex >= 0 ? afterItems[afterCoverIndex] : undefined;
  const coverChanged = hasKeyOverlap
    ? beforeCover?.key !== afterCover?.key
    : beforeCoverIndex !== afterCoverIndex ||
      (beforeCover && !afterCover) ||
      (!beforeCover && afterCover);

  if (coverChanged) {
    let fromCover = formatCoverRef(beforeCover, beforeCoverIndex);
    let toCover = formatCoverRef(afterCover, afterCoverIndex);
    if (fromCover === toCover) {
      fromCover = `${fromCover} (previous)`;
      toCover = `${toCover} (updated)`;
    }
    out.push({ label: "Cover image", from: fromCover, to: toCover });
  }
}

function ensureUniqueChangeLabels(
  changes: readonly EventCorrectionChange[],
): EventCorrectionChange[] {
  const seen = new Map<string, number>();
  return changes.map((change) => {
    const count = seen.get(change.label) ?? 0;
    seen.set(change.label, count + 1);
    return count === 0 ? change : { ...change, label: `${change.label} (${count + 1})` };
  });
}

export function describeEventCorrectionChanges(
  baseline: EventDraft,
  draft: EventDraft,
): EventCorrectionChange[] {
  const before = payloadFor(baseline);
  const after = payloadFor(draft);
  const changes: EventCorrectionChange[] = [];

  for (const key of ["title", "slug", "date", "location", "summary"] as const) {
    if (before[key] === after[key]) continue;
    const label = eventFieldLabel(key);
    if (key === "date") {
      changes.push({
        label,
        from: before.date ? formatAdminDate(before.date) : "None",
        to: after.date ? formatAdminDate(after.date) : "None",
      });
    } else if (key === "slug") {
      changes.push({
        label,
        ...formatFocusedTextDiff(
          before.slug ? `/events/${before.slug}` : "",
          after.slug ? `/events/${after.slug}` : "",
        ),
      });
    } else {
      changes.push({
        label,
        ...formatFocusedTextDiff(before[key], after[key]),
      });
    }
  }

  if (JSON.stringify(before.article) !== JSON.stringify(after.article)) {
    diffArticleChanges(baseline, draft, before.article, after.article, changes);
  }
  if (JSON.stringify(before.images) !== JSON.stringify(after.images)) {
    diffImageChanges(baseline, draft, before.images, after.images, changes);
  }

  return ensureUniqueChangeLabels(changes);
}
