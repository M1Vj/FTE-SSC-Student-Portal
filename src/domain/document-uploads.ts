export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const DOCUMENT_CHUNK_BYTES = 4 * 1024 * 1024;

export const DOCUMENT_TYPES = {
  "application/pdf": { label: "PDF", extension: "pdf" },
  "image/jpeg": { label: "JPG", extension: "jpg" },
  "image/png": { label: "PNG", extension: "png" },
  "image/webp": { label: "WebP", extension: "webp" },
} as const;

export type DocumentMime = keyof typeof DOCUMENT_TYPES;
export type DocumentSection = "projects" | "finances" | "meetings";
export type DocumentParent = { section: DocumentSection; id: string };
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

export function isDocumentMime(value: string): value is DocumentMime {
  return Object.hasOwn(DOCUMENT_TYPES, value);
}

export function documentMetadata(type: DocumentMime, bytes: number) {
  const units = bytes >= 1024 * 1024 ? 1024 * 1024 : bytes >= 1024 ? 1024 : 1;
  const label = units === 1 ? "B" : units === 1024 ? "KB" : "MB";
  return `${DOCUMENT_TYPES[type].label} · ${Number((bytes / units).toFixed(1))} ${label}`;
}
