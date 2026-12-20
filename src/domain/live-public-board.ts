import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";
import { portraitUrl } from "@/server/admin/officer-portraits";
import { formatPublicDate } from "@/lib/public-format";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { pickCurrentTerm } from "./terms";
import { resolveProjectDetailsPublic, resolveProjectCardMetaPublic } from "./public-board";
import type {
  AcademicTerm,
  PublicBoardResult,
  PublicEventBoardReady,
  PublicEventBoardResult,
  PublicEventResult,
  TermPublication,
} from "./public-board";
import type { CouncilEvent, EventArticleSection } from "./events";
import type { PublicBoardRepository } from "./repository";
import type { ProjectStatus } from "./fixture";
import {
  normalizePublicProjectDetails,
  projectWithPublicSections,
  withProjectReceiptSpend,
} from "./project-public-details";
import { cachePublicRead } from "@/server/public/cache";
import {
  PUBLIC_BOARD_TAGS,
  PUBLIC_EVENTS_TAGS,
  PUBLIC_SITE_ACTIVITY_TAG,
  PUBLIC_TERMS_TAG,
} from "@/server/public/cache-tags";
import { NO_PUBLIC_SITE_ACTIVITY, type PublicSiteActivity } from "./site-activity";
import { isPublicSpentNote, publicAvailableCents } from "./public-funds";

export class InvalidPublicEventArticleError extends Error {
  constructor() {
    super("Invalid public event article");
    this.name = "InvalidPublicEventArticleError";
  }
}

const boardReadSignal = new AsyncLocalStorage<AbortSignal>();

/** Scopes an AbortSignal to live board reads without changing cache keys or global timeouts. */
export function withPublicBoardAbortSignal<T>(
  signal: AbortSignal,
  read: () => Promise<T>,
): Promise<T> {
  return boardReadSignal.run(signal, read);
}

type Row = Record<string, unknown>;
function text(row: Row, key: string): string {
  if (typeof row[key] !== "string") throw new Error(`Invalid public ${key} column`);
  return row[key];
}
function cents(value: unknown): number {
  const amount = typeof value === "number" || typeof value === "string" ? Number(value) : NaN;
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error("Invalid public amount");
  return amount;
}
function dateLabel(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value !== "string") throw new Error("Invalid public date");
  return formatPublicDate(value);
}
function file(row: Row): { filePath?: string } {
  return typeof row.file_path === "string" &&
    /^\/documents\/[A-Za-z0-9._-]+\.pdf$/.test(row.file_path)
    ? { filePath: row.file_path }
    : {};
}
async function rows(
  table: string,
  query: string,
  optional = false,
  signal?: AbortSignal,
): Promise<Row[]> {
  const effectiveSignal = signal ?? boardReadSignal.getStore();
  effectiveSignal?.throwIfAborted();
  const restricted =
    table === "expenses" || table === "rpc/public_project_details" || table === "term_funds";
  const client = createSupabaseServerClient(restricted ? "service-role" : "anon");
  if (!client) throw new Error("Public database configuration is unavailable");
  const result: Row[] = [];
  for (let offset = 0; offset < 100_000; offset += 1000) {
    effectiveSignal?.throwIfAborted();
    const path = `${table}?${query}&limit=1000&offset=${offset}`;
    // Optional projections must degrade quietly before their migration is deployed.
    const page: unknown = optional
      ? await fetch(`${client.env.url.replace(/\/+$/, "")}/rest/v1/${path}`, {
          cache: "no-store",
          signal: effectiveSignal,
          headers: {
            Accept: "application/json",
            apikey: client.env.anonKey,
            Authorization: `Bearer ${client.env.anonKey}`,
          },
        }).then((response) => {
          if (!response.ok) throw new Error("Optional public projection unavailable");
          return response.json();
        })
      : await client.rest<unknown>(path, effectiveSignal ? { signal: effectiveSignal } : undefined);
    effectiveSignal?.throwIfAborted();
    if (
      !Array.isArray(page) ||
      page.some((row) => !row || typeof row !== "object" || Array.isArray(row))
    )
      throw new Error(`Invalid public ${table} response`);
    result.push(...(page as Row[]));
    if (page.length < 1000) return result;
  }
  throw new Error("Public database result exceeds the supported page limit");
}
async function officerMeetingAttendance(
  termId: string,
): Promise<Pick<TermPublication, "meetings" | "attendance" | "officerAttendanceDetailsAvailable">> {
  // Optional detail must not hold the entire board open if its transport stalls.
  // One budget covers every page and response body; required ledger reads are unchanged.
  const parentSignal = boardReadSignal.getStore();
  if (parentSignal?.aborted) {
    return { meetings: [], attendance: [], officerAttendanceDetailsAvailable: false };
  }
  const controller = new AbortController();
  const abortFromParent = () => controller.abort(parentSignal?.reason);
  parentSignal?.addEventListener("abort", abortFromParent, { once: true });
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const result = await rows(
      "rpc/public_officer_meeting_attendance",
      `p_term_key=${encodeURIComponent(termId)}`,
      true,
      controller.signal,
    );
    const meetings = new Map<string, TermPublication["meetings"][number]>();
    const attendance = result.map((row) => {
      const meetingId = text(row, "meeting_id");
      const personId = text(row, "officer_id");
      const status = row.status === null ? undefined : text(row, "status");
      if (status !== undefined && !["Present", "Late", "Excused", "Unexcused"].includes(status))
        throw new Error("Invalid public attendance status");
      meetings.set(meetingId, {
        id: meetingId,
        termId,
        date: text(row, "meeting_date"),
        type: text(row, "meeting_type"),
        title: text(row, "meeting_title"),
      });
      return {
        id: `${meetingId}-${personId}`,
        termId,
        meetingId,
        personId,
        status: status as TermPublication["attendance"][number]["status"],
      };
    });
    return {
      officerAttendanceDetailsAvailable: true,
      meetings: [...meetings.values()].sort(
        (a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id),
      ),
      attendance,
    };
  } catch {
    return { meetings: [], attendance: [], officerAttendanceDetailsAvailable: false };
  } finally {
    clearTimeout(timeout);
    parentSignal?.removeEventListener("abort", abortFromParent);
  }
}
// A signal opts fetch out of React's request memoization. Keep identical metadata/page
// reads sharing one optional request and deadline, without retaining it across renders.
const cachedOfficerMeetingAttendance = cache(officerMeetingAttendance);
async function terms(): Promise<AcademicTerm[]> {
  const result = await rows(
    "academic_terms",
    "council_id=eq.fte-ssc&publication_status=eq.published&select=id,council_id,slug,academic_year,name,starts_on,ends_on,publication_status,is_current&order=starts_on.desc,id.asc",
  );
  const current = pickCurrentTerm(
    result.map((row) => ({
      id: text(row, "id"),
      isCurrent: row.is_current === true,
      isPublished: row.publication_status === "published",
      startsOn: text(row, "starts_on"),
      endsOn: text(row, "ends_on"),
    })),
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date()),
  );
  return result
    .filter((row) => row.publication_status === "published")
    .map((row) => {
      const name = text(row, "name"),
        status = text(row, "publication_status");
      if (
        !["First Semester", "Second Semester", "Midyear"].includes(name) ||
        status !== "published"
      )
        throw new Error("Invalid public term");
      return {
        id: text(row, "id"),
        councilId: text(row, "council_id"),
        slug: text(row, "slug"),
        academicYear: text(row, "academic_year"),
        name: name as AcademicTerm["name"],
        startsOn: text(row, "starts_on"),
        endsOn: text(row, "ends_on"),
        publicationStatus: status as AcademicTerm["publicationStatus"],
        isCurrent: current?.id === row.id,
      };
    });
}
const publishedTerms = cachePublicRead("terms", [PUBLIC_TERMS_TAG], terms);
async function selectPublishedTerm(requestedTermSlug?: string) {
  // A cache miss must not renew the lifetime of an older terms cache entry.
  const available = await terms();
  const requested = available.find((term) => term.slug === requestedTermSlug);
  const term = requested ?? available.find((term) => term.isCurrent);
  const selection = requestedTermSlug === undefined ? {} : { requestedTermSlug };
  return { available, requested, term, selection };
}
function eventQuery(scope: string): string {
  return `${scope}&published=eq.true&select=id,slug,title,event_date,location,summary,cover,image_description,article,event_images(*)&order=event_date.desc,id.asc`;
}
function mapEventArticle(raw: unknown) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return null;
  const sections: EventArticleSection[] = [];
  for (const section of raw) {
    if (!section || typeof section !== "object" || Array.isArray(section)) return null;
    const { heading, paragraphs } = section as Row;
    if (
      typeof heading !== "string" ||
      !heading.trim() ||
      !Array.isArray(paragraphs) ||
      !paragraphs.length ||
      paragraphs.some((paragraph) => typeof paragraph !== "string" || !paragraph.trim())
    ) {
      return null;
    }
    sections.push({ heading, paragraphs });
  }
  return sections;
}

type MappedPublicEvents = Readonly<{
  events: CouncilEvent[];
  invalidArticleIds: string[];
}>;

function mapPublicEvents(termId: string, eventRows: Row[]): MappedPublicEvents {
  const invalidArticleIds: string[] = [];
  const events = eventRows
    .filter((row) => row.published !== false)
    .map((row) => {
      if (row.event_images != null && !Array.isArray(row.event_images)) {
        throw new Error("Invalid public event images");
      }
      const id = text(row, "id");
      // Keep term summaries and healthy sibling details usable when one event article is malformed.
      const article = mapEventArticle(row.article);
      if (article === null) {
        invalidArticleIds.push(id);
      }
      const images = Array.isArray(row.event_images)
        ? [...row.event_images]
            .map((image) => {
              if (!image || typeof image !== "object" || Array.isArray(image)) {
                throw new Error("Invalid public event image");
              }
              const record = image as Row;
              if (record.position !== undefined && !Number.isFinite(Number(record.position))) {
                throw new Error("Invalid public event image position");
              }
              return record;
            })
            .sort((a, b) => Number(a.position) - Number(b.position))
            .map((image) => ({
              src: text(image, "src"),
              alt: text(image, "alt"),
              caption: text(image, "caption"),
              isCover: image.is_cover === true,
            }))
        : undefined;
      return {
        id,
        termId,
        slug: text(row, "slug"),
        title: text(row, "title"),
        date: text(row, "event_date"),
        location: text(row, "location"),
        summary: text(row, "summary"),
        cover: text(row, "cover"),
        imageDescription: text(row, "image_description"),
        published: true,
        images,
        article: article ?? [],
      };
    });
  return { events, invalidArticleIds };
}

type CachedPublicEventBoardReady = PublicEventBoardReady &
  Readonly<{
    invalidArticleIds?: readonly string[];
  }>;

type CachedPublicEventBoardResult =
  CachedPublicEventBoardReady | Exclude<PublicEventBoardResult, PublicEventBoardReady>;

function publicEventBoardReady(result: CachedPublicEventBoardReady): PublicEventBoardReady {
  return {
    state: "ready",
    councilId: result.councilId,
    ...(result.requestedTermSlug === undefined
      ? {}
      : { requestedTermSlug: result.requestedTermSlug }),
    requestedTermFound: result.requestedTermFound,
    term: result.term,
    terms: result.terms,
    publication: result.publication,
  };
}
async function resolveCachedTermRead<Result extends PublicBoardResult | PublicEventBoardResult>(
  requestedTermSlug: string | undefined,
  read: (termSlug?: string) => Promise<Result>,
): Promise<Result> {
  const requested = (await publishedTerms()).find((term) => term.slug === requestedTermSlug);
  const result = await read(requested?.slug);
  if (requestedTermSlug === undefined || requested) return result;
  return {
    ...result,
    requestedTermSlug,
    ...(result.state === "ready" ? { requestedTermFound: false } : {}),
  };
}
async function board(requestedTermSlug?: string): Promise<PublicBoardResult> {
  const { available, requested, term, selection } = await selectPublishedTerm(requestedTermSlug);
  if (!term)
    return {
      state: "no-current-publication",
      councilId: "fte-ssc",
      terms: available,
      ...selection,
    };
  const scope = `council_id=eq.fte-ssc&term_id=eq.${encodeURIComponent(term.id)}`;
  // Service-role reads bypass RLS. Check the current parent publication state in
  // each restricted read, even if the term changed after terms() returned.
  const publishedParent =
    "academic_terms.publication_status=eq.published&academic_terms.council_id=eq.fte-ssc";
  const [
    expenseRows,
    projectRows,
    financeRows,
    recordRows,
    reportRows,
    officerRows,
    eventRows,
    fundRows,
    attendanceRows,
    meetingAttendance,
  ] = await Promise.all([
    rows(
      "expenses",
      `${scope}&status=eq.Published&${publishedParent}&select=receipt,description,category,transacted_on,posted_on,amount_cents,status,file_path,academic_terms!inner()&order=receipt.asc`,
    ),
    rows(
      "rpc/public_project_details",
      `p_term_key=${encodeURIComponent(term.id)}&council_id=eq.fte-ssc&order=id.asc`,
    ),
    rows(
      "finance_documents",
      `${scope}&status=eq.Published&select=id,title,format,doc_date,status,file_path&order=id.asc`,
    ),
    rows(
      "official_records",
      `${scope}&status=eq.Published&select=id,title,type,doc_date,status,file_path&order=id.asc`,
    ),
    rows(
      "reports",
      `${scope}&status=eq.Published&select=id,title,type,doc_date,status,file_path&order=id.asc`,
    ),
    rows(
      "officers",
      `${scope}&active=eq.true&select=id,name,position,committee,email,office_hours,portrait_path,sort_order&order=sort_order.asc,name.asc,id.asc`,
    ),
    rows("events", eventQuery(scope)),
    rows(
      "term_funds",
      `term_id=eq.${encodeURIComponent(term.id)}&${publishedParent}&select=inflow_cents,committed_cents,spent_override_cents,spent_note,academic_terms!inner(opening_cents)`,
    ),
    rows("rpc/public_officer_attendance", `p_term_key=${encodeURIComponent(term.id)}`),
    cachedOfficerMeetingAttendance(term.id),
  ]);
  const expenses: TermPublication["expenses"] = expenseRows.map((row) => ({
    receipt: text(row, "receipt"),
    description: text(row, "description"),
    category: text(row, "category"),
    transacted: dateLabel(row.transacted_on),
    posted: dateLabel(row.posted_on),
    amountCents: cents(row.amount_cents),
    status: "Published",
    termId: term.id,
    ...file(row),
  }));
  const amounts = new Map(expenses.map(({ receipt, amountCents }) => [receipt, amountCents]));
  const projects: TermPublication["projects"] = projectRows.map((row) => {
    const status = text(row, "status");
    if (!["Completed", "Ongoing", "Proposed"].includes(status))
      throw new Error("Invalid public project status");
    const detailsPublic = resolveProjectDetailsPublic(status as ProjectStatus, row.details_public);
    const cardMetaPublic = resolveProjectCardMetaPublic(row.card_meta_public);
    const projectDetails = normalizePublicProjectDetails(row.details);
    const cardBudgetSpentCents =
      !detailsPublic && cardMetaPublic && projectDetails && row.card_budget_spent_cents != null
        ? cents(row.card_budget_spent_cents)
        : undefined;
    return projectWithPublicSections({
      id: text(row, "id"),
      slug: text(row, "slug"),
      name: text(row, "name"),
      title: text(row, "name"),
      status: status as ProjectStatus,
      published: true,
      summary: text(row, "summary"),
      termId: term.id,
      detailsPublic,
      cardMetaPublic,
      ...(cardBudgetSpentCents !== undefined ? { cardBudgetSpentCents } : {}),
      ...(projectDetails ? { details: withProjectReceiptSpend(projectDetails, amounts) } : {}),
    });
  });
  const documents = (items: Row[]): TermPublication["records"] =>
    items.map((row) => ({
      id: text(row, "id"),
      title: text(row, "title"),
      type: text(row, "type"),
      date: dateLabel(row.doc_date),
      status: "Published",
      termId: term.id,
      ...file(row),
    }));
  const publishedSpentCents = expenses.reduce((sum, expense) => sum + expense.amountCents, 0);
  if (!Number.isSafeInteger(publishedSpentCents))
    throw new Error("Public expense total exceeds safe precision");
  const fund = fundRows[0];
  const openingCents = fund ? cents((fund.academic_terms as Row | undefined)?.opening_cents) : null;
  const inflowCents = fund ? cents(fund.inflow_cents) : null;
  const committedCents = fund ? cents(fund.committed_cents) : null;
  const spentOverrideCents =
    fund?.spent_override_cents == null ? undefined : cents(fund.spent_override_cents);
  const spentNote = fund?.spent_note;
  if (spentOverrideCents !== undefined && !isPublicSpentNote(spentNote))
    throw new Error("Invalid public Spent note");
  const outflowCents = spentOverrideCents ?? publishedSpentCents;
  // Same reconciliation equation enforced by validateTermPublication.
  const availableCents =
    openingCents !== null && inflowCents !== null && committedCents !== null
      ? publicAvailableCents(openingCents, inflowCents, outflowCents, committedCents)
      : null;
  if (availableCents !== null && !Number.isSafeInteger(availableCents))
    throw new Error("Public available amount exceeds safe precision");
  const publication: TermPublication = {
    id: `live-${term.id}`,
    councilId: "fte-ssc",
    termId: term.id,
    revision: 1,
    schemaVersion: 1,
    publishedAt: new Date().toISOString(),
    // A missing ledger remains unavailable rather than implying zero inflows or commitments.
    funds: {
      currency: "PHP",
      termId: term.id,
      openingCents,
      inflowCents,
      outflowCents,
      ...(spentOverrideCents !== undefined && typeof spentNote === "string"
        ? { spentOverrideCents, spentNote }
        : {}),
      committedCents,
      availableCents,
    },
    expenses,
    projects,
    financeDocuments: financeRows.map((row) => ({
      id: text(row, "id"),
      title: text(row, "title"),
      format: text(row, "format"),
      date: dateLabel(row.doc_date),
      status: "Published",
      termId: term.id,
      ...file(row),
    })),
    records: documents(recordRows),
    reports: documents(reportRows),
    people: officerRows.map((row) => ({
      id: text(row, "id"),
      name: text(row, "name"),
      email: text(row, "email"),
      officeHours: text(row, "office_hours"),
      portraitPath: portraitUrl(row.portrait_path, text(row, "id")),
    })),
    appointments: officerRows.map((row) => ({
      id: `${term.id}-${text(row, "id")}`,
      termId: term.id,
      personId: text(row, "id"),
      position: text(row, "position"),
      committee: text(row, "committee"),
      sortOrder: typeof row.sort_order === "number" ? row.sort_order : undefined,
    })),
    ...meetingAttendance,
    officerAttendance: attendanceRows.map((row) => {
      const heldCount = cents(row.held_count);
      const attendedCount = cents(row.attended_count);
      if (attendedCount > heldCount) throw new Error("Invalid public attendance counts");
      return { personId: text(row, "officer_id"), heldCount, attendedCount };
    }),
    events: mapPublicEvents(term.id, eventRows).events,
  };
  boardReadSignal.getStore()?.throwIfAborted();
  return {
    state: "ready",
    councilId: "fte-ssc",
    terms: available,
    term,
    publication,
    ...selection,
    requestedTermFound: requestedTermSlug === undefined || requested !== undefined,
  };
}
const PUBLIC_BOARD_CACHE_KEY = "board-v2";
const cachedPublicBoard = cachePublicRead(PUBLIC_BOARD_CACHE_KEY, PUBLIC_BOARD_TAGS, board);
async function publicBoard(requestedTermSlug?: string): Promise<PublicBoardResult> {
  return resolveCachedTermRead(requestedTermSlug, cachedPublicBoard);
}
async function eventBoard(requestedTermSlug?: string): Promise<CachedPublicEventBoardResult> {
  const { available, requested, term, selection } = await selectPublishedTerm(requestedTermSlug);
  if (!term)
    return {
      state: "no-current-publication",
      councilId: "fte-ssc",
      terms: available,
      ...selection,
    };
  const scope = `council_id=eq.fte-ssc&term_id=eq.${encodeURIComponent(term.id)}`;
  const eventRows = await rows("events", eventQuery(scope));
  const { events, invalidArticleIds } = mapPublicEvents(term.id, eventRows);
  return {
    state: "ready",
    councilId: "fte-ssc",
    terms: available,
    term,
    publication: {
      events,
    },
    ...(invalidArticleIds.length > 0 ? { invalidArticleIds } : {}),
    ...selection,
    requestedTermFound: requestedTermSlug === undefined || requested !== undefined,
  };
}
const cachedPublicEvents = cachePublicRead("events", PUBLIC_EVENTS_TAGS, eventBoard);
async function publicEvents(requestedTermSlug?: string): Promise<PublicEventBoardResult> {
  const result = await resolveCachedTermRead(requestedTermSlug, cachedPublicEvents);
  return result.state === "ready" ? publicEventBoardReady(result) : result;
}
async function publicEvent(
  eventSlug: string,
  requestedTermSlug?: string,
): Promise<PublicEventResult> {
  const result = await resolveCachedTermRead(requestedTermSlug, cachedPublicEvents);
  if (result.state !== "ready") return result;
  const event = result.publication.events.find(
    (candidate) => candidate.slug === eventSlug && candidate.published !== false,
  );
  if (
    event &&
    Array.isArray(result.invalidArticleIds) &&
    result.invalidArticleIds.includes(event.id)
  ) {
    throw new InvalidPublicEventArticleError();
  }
  return {
    ...publicEventBoardReady(result),
    ...(event ? { event } : {}),
  };
}

/** Cached footer freshness read; strict field checks, silent null fallback. */
async function siteActivity(): Promise<PublicSiteActivity> {
  try {
    const result = await rows("rpc/public_site_activity", "");
    const row = result[0];
    return {
      lastEditAt: row && typeof row.last_edit_at === "string" ? (row.last_edit_at as string) : null,
      lastAccessAt:
        row && typeof row.last_access_at === "string" ? (row.last_access_at as string) : null,
    };
  } catch {
    return NO_PUBLIC_SITE_ACTIVITY;
  }
}
const cachedSiteActivity = cachePublicRead(
  "public-site-activity",
  [PUBLIC_SITE_ACTIVITY_TAG],
  siteActivity,
);

export const livePublicBoardRepository: PublicBoardRepository = {
  getPublishedTerms: publishedTerms,
  async getCurrentPublishedTerm() {
    return (await publishedTerms()).find((term) => term.isCurrent);
  },
  getPublicBoard: publicBoard,
  getPublicEvents: publicEvents,
  getPublicEvent: publicEvent,
  getPublicSiteActivity: async () => {
    try {
      return await cachedSiteActivity();
    } catch {
      return NO_PUBLIC_SITE_ACTIVITY;
    }
  },
  async getProjectStory(slug, termSlug) {
    const result = await publicBoard(termSlug);
    if (result.state !== "ready") return undefined;
    const project = result.publication.projects.find((project) => project.slug === slug);
    if (!project || !project.detailsPublic) return undefined;
    if (project.details)
      return {
        state: "ready",
        councilId: result.councilId,
        term: result.term,
        terms: result.terms,
        publicationId: result.publication.id,
        publicationRevision: result.publication.revision,
        project,
      };
    return {
      state: "unavailable-for-term",
      councilId: result.councilId,
      term: result.term,
      terms: result.terms,
      project: {
        id: project.id,
        slug: project.slug,
        title: project.name,
        detailsPublic: project.detailsPublic,
        cardMetaPublic: project.cardMetaPublic,
      },
    };
  },
};
