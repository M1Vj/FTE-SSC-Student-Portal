import { formatAdminDate } from "@/components/admin/shared/format-date";

/**
 * Public freshness stamps for the site footer.
 *
 * `lastEditAt` is the most recent admin change to anything the public site
 * shows; `lastAccessAt` is when an officer last signed in to the admin. Both
 * are plain UTC timestamps or `null` when nothing usable exists yet.
 */
export type PublicSiteActivity = Readonly<{
  lastEditAt: string | null;
  lastAccessAt: string | null;
}>;

export const NO_PUBLIC_SITE_ACTIVITY: PublicSiteActivity = Object.freeze({
  lastEditAt: null,
  lastAccessAt: null,
});

/**
 * Deterministic stand-in so unconfigured nonproduction sandboxes render
 * the reviewed Gherkin stamps. UTC values are exactly the brief's examples:
 * `2026-10-16T07:40Z` is "16 Oct 2026, 3:40 PM" in Asia/Manila, and
 * `2026-10-16T23:02Z` is "17 Oct 2026, 7:02 AM" the following local day.
 */
export const PUBLIC_SITE_ACTIVITY_FIXTURE: PublicSiteActivity = Object.freeze({
  lastEditAt: "2026-10-16T07:40:00.000Z",
  lastAccessAt: "2026-10-16T23:02:00.000Z",
});

/** Server-formatted footer stamp: browser-safe string plus its ISO `dateTime`. */
export type PublicFooterStamp = Readonly<{ iso: string; label: string }>;

/** Public footer freshness. Hide the line when there is no valid edit timestamp. */
export type PublicFooterActivity = PublicFooterStamp | null;

function footerStamp(value: string | null): PublicFooterStamp | null {
  if (value === null || typeof value !== "string") return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  // Formatting happens on the server so light/dark and hydration see exactly
  // one Manila label instead of per-browser Intl drift.
  const label = formatAdminDate(date, { time: true });
  if (!label || label === "Date unavailable") return null;
  return { iso: value, label };
}

export function footerActivity(activity: PublicSiteActivity): PublicFooterActivity {
  return footerStamp(activity?.lastEditAt ?? null);
}
