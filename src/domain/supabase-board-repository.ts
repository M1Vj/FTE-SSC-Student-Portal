import "server-only";

import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPublicDataMode, isSupabaseConfigured } from "@/lib/supabase/env";
import { NO_PUBLIC_SITE_ACTIVITY } from "./site-activity";
import { logger } from "@/lib/logger";
import { sandboxPublicBoardRepository } from "./sandbox-public-board";
import type { PublicBoardResult } from "./public-board";
import {
  resolveProjectDetailsPublic,
  resolveProjectCardMetaPublic,
  type ProjectVisibilityUpdate,
} from "./public-board";
import { AMOUNT_MASKING_MODES, type AmountMasking } from "./amount-masking";
import type { ProjectStatus } from "./fixture";
import { DEFAULT_SITE_SETTINGS, parseSiteSettings, type SiteSettings } from "./site-settings";
import { pickCurrentTerm } from "./terms";
import { livePublicBoardRepository } from "./live-public-board";
import type { PublicBoardRepository } from "./repository";
import { cachePublicRead } from "@/server/public/cache";
import { SITE_SETTINGS_TAG } from "@/server/public/cache-tags";

/** Safe build/runtime result when public records cannot be configured. */
const unavailablePublicBoardRepository: PublicBoardRepository = {
  async getPublishedTerms() {
    return [];
  },
  async getCurrentPublishedTerm() {
    return undefined;
  },
  async getPublicBoard(requestedTermSlug) {
    return { state: "unavailable", councilId: "fte-ssc", requestedTermSlug, terms: [] };
  },
  async getPublicEvents(requestedTermSlug) {
    return {
      state: "unavailable",
      councilId: "fte-ssc",
      ...(requestedTermSlug === undefined ? {} : { requestedTermSlug }),
      terms: [],
    };
  },
  async getPublicEvent(eventSlug, requestedTermSlug) {
    void eventSlug;
    return {
      state: "unavailable",
      councilId: "fte-ssc",
      ...(requestedTermSlug === undefined ? {} : { requestedTermSlug }),
      terms: [],
    };
  },
  async getProjectStory() {
    return undefined;
  },
  async getPublicSiteActivity() {
    return NO_PUBLIC_SITE_ACTIVITY;
  },
};

function selectedPublicRepository(): PublicBoardRepository {
  const mode = getPublicDataMode();
  if (mode === "live") return livePublicBoardRepository;
  if (mode === "sandbox") return sandboxPublicBoardRepository;
  return unavailablePublicBoardRepository;
}

/** Only wholly unconfigured, nonproduction sandboxes may serve fixture records. */
export const publicBoardRepository: PublicBoardRepository = {
  getPublishedTerms: async () => selectedPublicRepository().getPublishedTerms(),
  getCurrentPublishedTerm: async () => selectedPublicRepository().getCurrentPublishedTerm(),
  getPublicBoard: async (term) => selectedPublicRepository().getPublicBoard(term),
  getPublicEvents: async (term) => selectedPublicRepository().getPublicEvents(term),
  getPublicEvent: async (slug, term) => selectedPublicRepository().getPublicEvent(slug, term),
  getProjectStory: async (slug, term) => selectedPublicRepository().getProjectStory(slug, term),
  getPublicSiteActivity: async () => selectedPublicRepository().getPublicSiteActivity(),
};

export type PublicBoardWithSettings = Readonly<{
  board: PublicBoardResult;
  settings: SiteSettings;
}>;

/**
 * Where the served site settings came from. `"fixture"` means the built-in
 * defaults are served (Supabase unconfigured, unreachable, or row missing) —
 * the honest stale-source flag consumed by the health endpoint and deploy
 * docs. `"supabase"` means the live `site_settings` row was read.
 */
export type SettingsSource = "fixture" | "supabase";

export type SiteSettingsResult = Readonly<{
  settings: SiteSettings;
  source: SettingsSource;
}>;

const SITE_SETTINGS_CACHE_KEY = "site-settings-v2";

function isAmountMasking(value: unknown): value is AmountMasking {
  return typeof value === "string" && AMOUNT_MASKING_MODES.some((mode) => mode === value);
}

function hasMatchingLiveCouncilId(
  record: Record<string, unknown>,
  expectedCouncilId: string,
): boolean {
  return (
    Object.prototype.hasOwnProperty.call(record, "council_id") &&
    typeof record.council_id === "string" &&
    record.council_id === expectedCouncilId
  );
}

function readLiveAmountMasking(record: Record<string, unknown>): AmountMasking | undefined {
  if (!Object.prototype.hasOwnProperty.call(record, "amount_masking")) return undefined;
  return isAmountMasking(record.amount_masking) ? record.amount_masking : undefined;
}

function configuredFallbackSettings(councilId: string): SiteSettings {
  return { ...DEFAULT_SITE_SETTINGS, councilId, amountMasking: "all" };
}

class UncacheableSiteSettingsError extends Error {
  readonly settings: SiteSettings;

  constructor(settings: SiteSettings) {
    super("Public site settings are unavailable");
    this.settings = settings;
  }
}

/**
 * Reads one `site_settings` row for the council via anon REST.
 * Unconfigured environments use built-in defaults; configured live reads fail
 * closed to `amountMasking: "all"` whenever a trustworthy live policy cannot
 * be established. Never throws, never logs secrets.
 */
export async function getSiteSettings(
  councilId: string = DEFAULT_SITE_SETTINGS.councilId,
): Promise<SiteSettings> {
  if (!isSupabaseConfigured()) return (await getSiteSettingsWithSource(councilId)).settings;
  try {
    const result = await renderSiteSettings(councilId);
    if (
      result?.source !== "supabase" ||
      result.settings?.councilId !== councilId ||
      !isAmountMasking(result.settings?.amountMasking)
    ) {
      return configuredFallbackSettings(councilId);
    }
    return result.settings;
  } catch (error) {
    if (error instanceof UncacheableSiteSettingsError) {
      return { ...error.settings, amountMasking: "all" };
    }
    return configuredFallbackSettings(councilId);
  }
}

const cachedSiteSettings = cachePublicRead(
  SITE_SETTINGS_CACHE_KEY,
  [SITE_SETTINGS_TAG],
  async (councilId: string): Promise<SiteSettingsResult> => {
    const result = await getSiteSettingsWithSource(councilId);
    if (result.source !== "supabase") throw new UncacheableSiteSettingsError(result.settings);
    return result;
  },
);

// The layout and page share one lookup per council, only for this render.
const renderSiteSettings = cache(cachedSiteSettings);

/** Same as {@link getSiteSettings} plus the stale-source flag. */
export async function getSiteSettingsWithSource(
  councilId: string = DEFAULT_SITE_SETTINGS.councilId,
): Promise<SiteSettingsResult> {
  if (!isSupabaseConfigured()) {
    return { settings: { ...DEFAULT_SITE_SETTINGS, councilId }, source: "fixture" };
  }

  const fallback = configuredFallbackSettings(councilId);
  try {
    const client = createSupabaseServerClient();
    if (client === null) return { settings: fallback, source: "fixture" };
    const rows = await client.rest<unknown[]>(
      `site_settings?council_id=eq.${encodeURIComponent(councilId)}&select=*&limit=1`,
    );
    if (!Array.isArray(rows) || rows.length === 0) {
      logger.warn("site_settings_fallback", { councilId, reason: "missing_row" });
      return { settings: fallback, source: "fixture" };
    }
    const row = rows[0];
    if (typeof row !== "object" || row === null || Array.isArray(row)) {
      logger.warn("site_settings_fallback", { councilId, reason: "invalid_row" });
      return { settings: fallback, source: "fixture" };
    }
    const record = row as Record<string, unknown>;
    if (!hasMatchingLiveCouncilId(record, councilId)) {
      logger.warn("site_settings_fallback", { councilId, reason: "mismatched_council_id" });
      return { settings: fallback, source: "fixture" };
    }
    const liveAmountMasking = readLiveAmountMasking(record);
    const parsed = parseSiteSettings(record, councilId);
    if (!isAmountMasking(liveAmountMasking)) {
      logger.warn("site_settings_fallback", { councilId, reason: "invalid_amount_masking" });
      return { settings: { ...parsed, amountMasking: "all" }, source: "fixture" };
    }
    return { settings: { ...parsed, amountMasking: liveAmountMasking }, source: "supabase" };
  } catch {
    logger.warn("site_settings_fallback", { councilId, reason: "supabase_error" });
    return { settings: fallback, source: "fixture" };
  }
}

/**
 * Minimal shape of a `public.projects` row for the detail-visibility seam.
 * `details_public` is nullable: existing rows predate the column and resolve
 * through the status default instead of a backfill.
 */
export type SupabaseProjectRow = Readonly<{
  id: string;
  slug: string;
  status: string;
  details_public?: unknown;
  card_meta_public?: unknown;
}>;

/**
 * Maps a Supabase `public.projects` row to the effective public
 * `detailsPublic` flag: `details_public ?? (status === 'Completed')`.
 * Unknown status strings fall through to the hidden default.
 */
export function parseSupabaseProjectDetailsPublic(row: SupabaseProjectRow): boolean {
  const status = (
    row.status === "Completed" || row.status === "Ongoing" || row.status === "Proposed"
      ? row.status
      : "Proposed"
  ) as ProjectStatus;
  return resolveProjectDetailsPublic(status, row.details_public);
}

export function parseSupabaseProjectCardMetaPublic(row: SupabaseProjectRow): boolean {
  return resolveProjectCardMetaPublic(row.card_meta_public);
}

/**
 * Serializes an admin detail-visibility write to the `public.projects`
 * `details_public` column. The admin API route round-trips this shape.
 */
export function supabaseProjectDetailsPublicUpdate(
  update: ProjectVisibilityUpdate,
): Readonly<{ details_public?: boolean; card_meta_public?: boolean }> {
  return {
    ...(typeof update.detailsPublic === "boolean" ? { details_public: update.detailsPublic } : {}),
    ...(typeof update.cardMetaPublic === "boolean"
      ? { card_meta_public: update.cardMetaPublic }
      : {}),
  };
}

/**
 * Configured sites read published database evidence. Database failures
 * propagate rather than silently serving a fictional ledger.
 */
export async function getPublicBoardWithSettings(
  requestedTerm?: string,
  councilId: string = DEFAULT_SITE_SETTINGS.councilId,
): Promise<PublicBoardWithSettings> {
  const [board, settings] = await Promise.all([
    publicBoardRepository.getPublicBoard(requestedTerm),
    getSiteSettings(councilId),
  ]);
  return { board, settings };
}

/**
 * Current-term resolution for Supabase `academic_terms` rows (lane DAL3a).
 * This is the ONLY term resolution in this module: the stored `is_current`
 * flag wins, then the legacy wall-clock rule (published, starts_on <= today
 * <= ends_on). Incomplete rows are skipped. Returns the winning row id.
 */
export type SupabaseTermRow = {
  id: unknown;
  publication_status?: unknown;
  starts_on?: unknown;
  ends_on?: unknown;
  is_current?: unknown;
};

export function resolveSupabaseCurrentTermId(
  rows: readonly unknown[],
  today: string,
): string | null {
  const terms: {
    id: string;
    isCurrent: boolean;
    isPublished: boolean;
    startsOn: string;
    endsOn: string;
  }[] = [];
  for (const row of rows) {
    if (typeof row !== "object" || row === null || Array.isArray(row)) continue;
    const record = row as SupabaseTermRow;
    if (typeof record.id !== "string" || !record.id) continue;
    if (typeof record.starts_on !== "string" || typeof record.ends_on !== "string") continue;
    terms.push({
      id: record.id,
      isCurrent: record.is_current === true,
      isPublished: record.publication_status === "published",
      startsOn: record.starts_on,
      endsOn: record.ends_on,
    });
  }
  return pickCurrentTerm(terms, today)?.id ?? null;
}
