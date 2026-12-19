import type { NextRequest } from "next/server";

/** Proxy has a separate runtime; ask the public route instead of sharing sandbox globals. */
export async function eventRouteAvailability(
  request: NextRequest,
  slug: string,
): Promise<204 | 404 | 503> {
  let origin: string | null;
  try {
    const incoming = request.nextUrl;
    if (
      process.env.NODE_ENV !== "production" &&
      ["localhost", "127.0.0.1"].includes(incoming.hostname)
    )
      origin = incoming.origin;
    else origin = trustedSelfOrigin();
    if (!origin) return 503;
    const url = new URL(`/api/events/${encodeURIComponent(slug)}/availability`, origin);
    for (const term of request.nextUrl.searchParams.getAll("term"))
      url.searchParams.append("term", term);
    const response = await fetch(url, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 204 || response.status === 404) return response.status;
    return 503;
  } catch {
    return 503;
  }
}

/**
 * Previews ask their own deployment (VERCEL_URL is set by the platform, never by
 * the request), so a preview never depends on the older production routes.
 * Production keeps the configured site URL.
 */
export function trustedSelfOrigin(env: NodeJS.ProcessEnv = process.env): string | null {
  const deployment = env.VERCEL_URL?.trim();
  if (env.VERCEL_ENV === "preview" && deployment && /^[a-z0-9.-]+$/i.test(deployment))
    return `https://${deployment}`;
  try {
    const configured = new URL(env.NEXT_PUBLIC_SITE_URL ?? "");
    if (configured.username || configured.password) return null;
    const localSandbox =
      !env.VERCEL_ENV &&
      !env.VERCEL_URL &&
      configured.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(configured.hostname) &&
      env.LOCAL_ADMIN_ORIGIN === configured.origin;
    if (configured.protocol !== "https:" && !localSandbox) return null;
    return configured.origin;
  } catch {
    return null;
  }
}
