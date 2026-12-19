/**
 * Single source of truth for the canonical public URL. Reads
 * `NEXT_PUBLIC_SITE_URL` (validated to an origin) with a loopback fallback
 * for local dev. Used by root metadata (`metadataBase`), robots, sitemap,
 * and the manifest — never by auth, which keeps its own allowlist.
 */

const FALLBACK = "http://localhost:3000";

export function siteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (raw) {
    try {
      const url = new URL(raw);
      if (["http:", "https:"].includes(url.protocol)) return url.origin;
    } catch {
      // Fall through to the loopback default.
    }
  }
  return FALLBACK;
}
