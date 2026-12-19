"use server";

import "server-only";

import { getAdminStore, getWriteCapability } from "@/server/admin/get-store";
import { getAdminAccess } from "@/server/admin/permissions";
import { encodeHistoryCursor, parseHistoryCursor } from "@/server/admin/history-cursor";
import { fail, ok, type AdminResult } from "@/server/admin/result";
import type { HistoryEvent, HistoryKind } from "@/server/admin/store";

const HISTORY_KINDS: readonly HistoryKind[] = [
  "expense",
  "record",
  "meeting",
  "message",
  "project",
  "event",
  "officer",
  "account",
  "settings",
  "term",
];

const KIND_SECTION = {
  expense: "finances",
  record: "records",
  meeting: "meetings",
  message: "messages",
  project: "projects",
  event: "events",
  officer: "officers",
  account: "settings",
  settings: "settings",
  term: "settings",
} as const;

export type HistoryPageResult = {
  events: readonly HistoryEvent[];
  hasOlder: boolean;
  /** Opaque cursor for the next page, or null when no older events remain. */
  cursor: string | null;
};

/**
 * Loads the latest critical history events for one item (lane DAL3a).
 * Read-only, but still needs a signed-in admin with that section: history
 * must never leak item metadata to the wrong role (DAL3b).
 */
export async function loadEntityHistoryAction(
  kind: string,
  id: string,
  limit = 10,
): Promise<AdminResult<readonly HistoryEvent[]>> {
  if (!HISTORY_KINDS.includes(kind as HistoryKind)) {
    return fail("invalid_input", "Unknown history item.");
  }
  const item = kind as HistoryKind;
  if (typeof id !== "string" || !id.trim() || id.length > 128) {
    return fail("invalid_input", "Item ID is invalid.");
  }
  const access = await getAdminAccess();
  // M4: account history is super-admin only (invite/access/reset activity
  // must not leak to Settings officers via IDOR). Site-text settings history
  // stays available to the settings section.
  if (item === "account" || item === "term") {
    if (!access.isSuperAdmin) {
      return fail("forbidden", "Only a council admin can view account history.");
    }
  } else if (!access.sections.includes(KIND_SECTION[item])) {
    return fail("forbidden", "This section is not available to your account.");
  }
  const rawLimit = typeof limit === "number" && Number.isFinite(limit) ? Math.floor(limit) : 10;
  // The stores cap a history read at 50 events. The legacy action clamps to
  // the same range instead of passing an unbounded limit through.
  const clampedLimit = Math.min(Math.max(rawLimit, 1), 50);
  const page = await getAdminStore().listEntityHistoryPageResult(item, id.trim(), {
    limit: clampedLimit,
    ...(item === "settings" && !access.isSuperAdmin ? { scope: "site_text" as const } : {}),
  });
  // Lane DAL4: the array-shaped contract carries no failure channel, so a
  // transport failure becomes an explicit empty result instead of a page
  // that renders as "no changes yet" (lesson 11).
  if (!page.ok) return fail("upstream_error", "History is unavailable. Reload and retry.");
  return ok(getWriteCapability().mode, page.data.events);
}

/**
 * Loads one authorized history page with a same-timestamp-safe cursor
 * (lane DAL4). The first page omits `cursor`; every later page passes the
 * previous result's `cursor` back unchanged. The legacy
 * `loadEntityHistoryAction` keeps working for existing callers.
 */
export async function loadEntityHistoryPageAction(
  kind: string,
  id: string,
  limit = 10,
  cursor?: string,
): Promise<AdminResult<HistoryPageResult>> {
  if (!HISTORY_KINDS.includes(kind as HistoryKind)) {
    return fail("invalid_input", "Unknown history item.");
  }
  const item = kind as HistoryKind;
  if (typeof id !== "string" || !id.trim() || id.length > 128) {
    return fail("invalid_input", "Item ID is invalid.");
  }
  const rawLimit = typeof limit === "number" && Number.isFinite(limit) ? Math.floor(limit) : 10;
  // Same range as the legacy action and the stores: an out-of-range page
  // size clamps instead of failing, so both history actions behave alike.
  const pageSize = Math.min(Math.max(rawLimit, 1), 50);
  let before: string | undefined;
  let beforeId = "";
  if (cursor !== undefined) {
    const parsed = parseHistoryCursor(cursor);
    if (!parsed) return fail("invalid_input", "History cursor is invalid.");
    before = parsed.before;
    beforeId = parsed.beforeId;
  }
  const access = await getAdminAccess();
  // Same boundary as the array action: account history is super-admin only,
  // every other kind needs its section.
  if (item === "account" || item === "term") {
    if (!access.isSuperAdmin) {
      return fail("forbidden", "Only a council admin can view account history.");
    }
  } else if (!access.sections.includes(KIND_SECTION[item])) {
    return fail("forbidden", "This section is not available to your account.");
  }
  const page = await getAdminStore().listEntityHistoryPageResult(item, id.trim(), {
    limit: pageSize,
    ...(before !== undefined ? { before } : {}),
    // Always pass the tie-breaker so the first page and later pages share
    // one ordering; "" means "from the newest event".
    beforeId,
    scope: item === "settings" && !access.isSuperAdmin ? "site_text" : "all",
  });
  // A transport failure surfaces as upstream_error so the UI renders the
  // unavailable/Retry state (lesson 11), never "no changes yet".
  if (!page.ok) return fail("upstream_error", "History is unavailable. Reload and retry.");
  const last = page.data.events[page.data.events.length - 1];
  // A capped walk with zero visible events anchors its resume on the oldest
  // examined row, so a hasOlder page never ships a null cursor (which would
  // dead-end the walk: no cursor, no next page, events still unlisted).
  const nextCursor = page.data.hasOlder
    ? last
      ? encodeHistoryCursor(last.at, last.id)
      : (page.data.resumeCursor ?? null)
    : null;
  return ok(getWriteCapability().mode, {
    events: page.data.events,
    hasOlder: page.data.hasOlder,
    cursor: nextCursor,
  });
}
