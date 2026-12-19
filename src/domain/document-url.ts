import { isWithheldDocumentUrl } from "./withheld-documents";

/**
 * Normalize a public document path before it reaches an iframe.
 *
 * Published files are static, same-origin PDFs. Keeping this allowlist narrow
 * prevents protocol URLs, protocol-relative URLs, encoded traversal, query
 * strings, and non-PDF files from becoming framing targets.
 */
const PUBLIC_DOCUMENT_PATH = /^\/documents\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.pdf$/u;

export function normalizeDocumentPreviewPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (isWithheldDocumentUrl(value)) return null;

  const candidate = value.trim();
  if (!candidate || candidate.length > 143) return null;
  if (!PUBLIC_DOCUMENT_PATH.test(candidate)) return null;

  return candidate;
}

export function normalizeDocumentOriginalUrl(
  value: unknown,
  currentOrigin?: string,
): string | null {
  if (isWithheldDocumentUrl(value, currentOrigin)) return null;
  const previewPath = normalizeDocumentPreviewPath(value);
  if (previewPath) return previewPath;
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}
