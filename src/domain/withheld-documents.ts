import assets from "./withheld-document-assets.json";
import { siteUrl } from "@/lib/site-url";

const withheldPaths = new Set(assets.files.map((file) => file.urlPath.toLowerCase()));
export const WITHHELD_DOCUMENT_MESSAGE = "Supporting document unavailable pending verification.";

function origin(value: string | undefined): string | null {
  try {
    if (!value) return null;
    const url = new URL(value);
    // A DNS trailing dot names the same application host, not a separate source.
    url.hostname = url.hostname.replace(/\.$/, "");
    return url.origin;
  } catch {
    return null;
  }
}

/** Match reviewed application paths, never a document ID or an unrelated host. */
export function isWithheldDocumentUrl(value: unknown, currentOrigin?: string): boolean {
  if (typeof value !== "string" || !value.trim()) return false;
  const applicationOrigins = new Set(
    [
      siteUrl(),
      currentOrigin,
      ...[
        process.env.NEXT_PUBLIC_VERCEL_URL,
        process.env.NEXT_PUBLIC_VERCEL_BRANCH_URL,
        process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL,
      ].map((host) => (host ? `https://${host}` : undefined)),
    ]
      .map(origin)
      .filter((value): value is string => value !== null),
  );
  try {
    const url = new URL(value.trim(), currentOrigin || siteUrl());
    if (!["http:", "https:"].includes(url.protocol) || !applicationOrigins.has(origin(url.href)!)) {
      return false;
    }
    // Decode before normalization to catch encoded separators/dot segments too.
    // This is a denial match only; it never makes a URL safe to render.
    let pathname = url.pathname;
    for (let depth = 0; depth < url.pathname.length; depth++) {
      const decoded = decodeURIComponent(pathname);
      if (decoded === pathname) break;
      pathname = decoded;
    }
    pathname = pathname.replace(/\\/g, "/").replace(/\/{2,}/g, "/");
    pathname = new URL(pathname, "https://normalization.invalid").pathname.replace(/\/+$/, "");
    return withheldPaths.has(pathname.toLowerCase());
  } catch {
    return false;
  }
}
