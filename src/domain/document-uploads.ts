export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const DOCUMENT_CHUNK_BYTES = 4 * 1024 * 1024;
export const DOCUMENT_LINK_SECONDS = 90;

export const DOCUMENT_TYPES = {
  "application/pdf": { label: "PDF", extension: "pdf" },
  "image/jpeg": { label: "JPG", extension: "jpg" },
  "image/png": { label: "PNG", extension: "png" },
  "image/webp": { label: "WebP", extension: "webp" },
} as const;

export type DocumentMime = keyof typeof DOCUMENT_TYPES;
export type DocumentSection = "projects" | "finances" | "meetings";
export type DocumentParent = { section: DocumentSection; id: string };
// A slug can be reused across terms. Lists and new uploads have no document ID
// yet, so the project editor must supply the identity it actually rendered.
export type DocumentUploadParent =
  | { section: "projects"; id: string; projectId: string; termId: string | null }
  | { section: "finances" | "meetings"; id: string; projectId?: never; termId?: never };
export type UploadedDocument = {
  id: string;
  name: string;
  type: DocumentMime;
  bytes: number;
  isPublic: boolean;
  wasPublic: boolean;
  removing: boolean;
};
export type PublishedDocument = Pick<UploadedDocument, "id" | "name" | "type" | "bytes"> & {
  parentTitle?: string;
};

export const DOCUMENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const DOCUMENT_SIZE_ERROR = "Choose a file up to 10 MB.";
export const DOCUMENT_TYPE_ERROR = "Choose a valid PDF, JPG, PNG or WebP file.";

export function documentNeedsCorrection(parentLocked: boolean, document: UploadedDocument) {
  return parentLocked || document.isPublic || document.wasPublic;
}

/** Distinguish same-named files without changing the stored or downloaded filename. */
export function documentLabels(names: readonly string[]) {
  const counts = new Map<string, number>();
  const seen = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return names.map((name) => {
    const total = counts.get(name);
    if (!total || total === 1) return name;
    const position = (seen.get(name) ?? 0) + 1;
    seen.set(name, position);
    return `${name} (${position} of ${total})`;
  });
}

export function isDocumentMime(value: string): value is DocumentMime {
  return Object.hasOwn(DOCUMENT_TYPES, value);
}

export function documentMetadata(type: DocumentMime, bytes: number) {
  const units = bytes >= 1024 * 1024 ? 1024 * 1024 : bytes >= 1024 ? 1024 : 1;
  const label = units === 1 ? "B" : units === 1024 ? "KB" : "MB";
  return `${DOCUMENT_TYPES[type].label} · ${Number((bytes / units).toFixed(1))} ${label}`;
}
