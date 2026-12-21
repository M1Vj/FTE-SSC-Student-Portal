const OFFICER_PORTRAIT_PREFIX = "/storage/v1/object/public/officer-portraits/";
const ADMIN_PUBLIC_MEDIA_PREFIX = "/storage/v1/object/public/admin-public-media/";

function configuredSupabaseOrigin(override?: string): string | null {
  const raw =
    override?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ORIGIN?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    process.env.SUPABASE_URL?.trim();
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

function parseRemoteUrl(src: string): URL | null {
  const trimmed = src.trim();
  if (!trimmed || trimmed.startsWith("/")) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed;
  } catch {
    return null;
  }
}

function hasObjectPath(pathname: string, prefix: string): boolean {
  return pathname.startsWith(prefix) && pathname.length > prefix.length;
}

function matchesAllowlistedSupabaseOrigin(parsed: URL, origin: string | null): boolean {
  if (!origin) return false;
  return parsed.origin === origin;
}

/**
 * Returns true only for remote Supabase officer-portrait URLs on the
 * allowlisted Supabase origin so Next.js Image Optimization can serve compact
 * responsive AVIF/WebP variants while local `/images/officers/*` and
 * `/api/sandbox/officer-portraits/*` keep their direct `src` contracts.
 */
export function isRemoteOfficerPortrait(src: string, supabaseOrigin?: string): boolean {
  const parsed = parseRemoteUrl(src);
  if (!parsed || parsed.search !== "") return false;
  const origin = configuredSupabaseOrigin(supabaseOrigin);
  if (!matchesAllowlistedSupabaseOrigin(parsed, origin)) return false;
  return hasObjectPath(parsed.pathname, OFFICER_PORTRAIT_PREFIX);
}

/**
 * Returns true when Next.js Image Optimization (`/_next/image`) is configured
 * to optimize `src` (local `/images/...`, `/brand/...`, `https://www.vsu.edu.ph/...`,
 * or allowlisted Supabase `officer-portraits` / `admin-public-media` objects).
 * Returns false for `/api/sandbox/...` and unconfigured hosts.
 */
export function canOptimizePublicImage(src: string, supabaseOrigin?: string): boolean {
  const trimmed = src.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/")) {
    if (trimmed.startsWith("//")) return false;
    try {
      const normalizedPath = new URL(trimmed, "https://local.invalid").pathname;
      return normalizedPath.startsWith("/images/") || normalizedPath.startsWith("/brand/");
    } catch {
      return false;
    }
  }
  const parsed = parseRemoteUrl(trimmed);
  if (!parsed) return false;
  if (parsed.protocol === "https:" && parsed.hostname === "www.vsu.edu.ph" && parsed.port === "") {
    return true;
  }
  if (parsed.search !== "") return false;
  const origin = configuredSupabaseOrigin(supabaseOrigin);
  if (!matchesAllowlistedSupabaseOrigin(parsed, origin)) return false;
  return (
    hasObjectPath(parsed.pathname, OFFICER_PORTRAIT_PREFIX) ||
    hasObjectPath(parsed.pathname, ADMIN_PUBLIC_MEDIA_PREFIX)
  );
}
