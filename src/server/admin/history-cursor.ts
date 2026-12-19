import { isEntityVersionStamp } from "./validation";

/**
 * Opaque history-page cursor (lane DAL4). The cursor carries the newest
 * timestamp already seen plus the id of the event at that timestamp, so a
 * page boundary inside one timestamp drops nothing (tie-break on id).
 */
export function encodeHistoryCursor(at: string, id: string): string {
  return `${at}|${id}`;
}

/**
 * Characters a history cursor id may carry. Audit ids are
 * `${iso}#${sequence}`, so letters, digits and `_ . : # + -` cover every id
 * the stores mint. The `|` separator, whitespace, quotes, parens and `%` are
 * rejected so a cursor cannot smuggle PostgREST filter syntax into the live
 * `or=` predicate.
 */
const CURSOR_ID_PATTERN = /^[A-Za-z0-9_.:#+-]{1,128}$/;

/** Parses a page cursor back into store options, or null when malformed. */
export function parseHistoryCursor(cursor: unknown): { before: string; beforeId: string } | null {
  if (typeof cursor !== "string" || !cursor) return null;
  if (cursor.length > 256) return null;
  const separator = cursor.lastIndexOf("|");
  if (separator < 0) return null;
  const before = cursor.slice(0, separator).trim();
  const beforeId = cursor.slice(separator + 1).trim();
  if (!before || !beforeId) return null;
  // The zone is mandatory and Date.parse is deliberately NOT used: it
  // accepts non-ISO input like "January 1, 2020", which would pass
  // validation and then match nothing in either store, yielding a silently
  // empty page. The stamp validator is the one both stores also use for a
  // compare-and-swap version, so a cursor and a version accept the same set.
  if (before.length > 64 || !isEntityVersionStamp(before)) return null;
  if (!CURSOR_ID_PATTERN.test(beforeId)) return null;
  return { before, beforeId };
}
