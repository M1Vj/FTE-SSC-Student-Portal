import {
  DOCUMENT_CHUNK_BYTES,
  DOCUMENT_SIZE_ERROR,
  DOCUMENT_TYPE_ERROR,
  isDocumentMime,
  MAX_DOCUMENT_BYTES,
  type DocumentParent,
  type UploadedDocument,
} from "@/domain/document-uploads";
import { MAX_COMPRESSED_IMAGE_BYTES, isCompressibleImageFile } from "@/lib/images/compress-image";
import { MAX_RAW_UPLOAD_BYTES, compressUploadFile } from "@/lib/files/compress-upload";

export class UploadFailure extends Error {
  constructor(
    message: string,
    readonly retryable = false,
  ) {
    super(message);
  }
}

export async function loadDocuments(
  parent: DocumentParent,
  signal: AbortSignal,
): Promise<UploadedDocument[]> {
  const query = new URLSearchParams({ section: parent.section, parent: parent.id });
  const response = await fetch(`/api/admin/documents?${query}`, { signal, cache: "no-store" });
  const result = await response.json().catch(() => null);
  if (response.ok && result?.ok && Array.isArray(result.data)) return result.data;
  throw new Error(result?.error?.message ?? "Documents could not be loaded. Try again.");
}

export async function uploadDocument(
  parent: DocumentParent,
  id: string,
  file: File,
  onProgress: (percent: number) => void,
  onStage?: (stage: "compressing" | "uploading") => void,
) {
  if (!file.size) throw new UploadFailure(DOCUMENT_TYPE_ERROR);
  if (file.size > MAX_RAW_UPLOAD_BYTES) throw new UploadFailure("Choose a file up to 25 MB.");
  const mime = file.type.trim().toLowerCase();
  const isPdf =
    mime === "application/pdf" ||
    ((!mime || mime === "application/octet-stream") && /\.pdf$/i.test(file.name.trim()));
  if (!isPdf && !isCompressibleImageFile(file)) throw new UploadFailure(DOCUMENT_TYPE_ERROR);

  onStage?.("compressing");
  const { file: source } = await compressUploadFile(file, {
    maxImageBytes: MAX_COMPRESSED_IMAGE_BYTES,
    maxOutputBytes: MAX_DOCUMENT_BYTES,
  });

  if (!source.size || !isDocumentMime(source.type)) throw new UploadFailure(DOCUMENT_TYPE_ERROR);
  if (source.type.startsWith("image/") && source.size > MAX_COMPRESSED_IMAGE_BYTES) {
    throw new UploadFailure("Compressed image is still over 1 MB. Choose a smaller image.");
  }
  if (source.size > MAX_DOCUMENT_BYTES) throw new UploadFailure(DOCUMENT_SIZE_ERROR);

  onStage?.("uploading");
  for (let offset = 0; offset < source.size; offset += DOCUMENT_CHUNK_BYTES) {
    const result = await sendPart(parent, source, id, offset, onProgress);
    if (result) return result;
  }
  throw new UploadFailure("The file could not be uploaded. Try again.", true);
}

function sendPart(
  parent: DocumentParent,
  source: File,
  id: string,
  offset: number,
  onProgress: (percent: number) => void,
) {
  return new Promise<UploadedDocument | null>((resolve, reject) => {
    const request = new XMLHttpRequest();
    const query = new URLSearchParams({
      section: parent.section,
      parent: parent.id,
      name: source.name,
      upload: id,
      size: String(source.size),
      index: String(offset / DOCUMENT_CHUNK_BYTES),
    });
    request.open("POST", `/api/admin/documents?${query}`);
    request.setRequestHeader("Content-Type", source.type);
    request.responseType = "json";
    request.timeout = 60_000;
    request.upload.onprogress = ({ loaded, lengthComputable }) => {
      if (lengthComputable)
        onProgress(Math.min(99, Math.floor(((loaded + offset) / source.size) * 100)));
    };
    const defaultError = "The file could not be uploaded. Try again.";
    const failed = () => reject(new UploadFailure(defaultError, true));
    request.onerror = failed;
    request.ontimeout = failed;
    request.onabort = failed;
    request.onload = () => {
      const result = request.response;
      if (request.status === 201 && result?.ok) resolve(result.data as UploadedDocument);
      else if (request.status === 202 && result?.ok) resolve(null);
      else {
        const message =
          typeof result?.error?.message === "string" ? result.error.message : defaultError;
        reject(new UploadFailure(message, request.status >= 500 && request.status < 600));
      }
    };
    request.send(source.slice(offset, offset + DOCUMENT_CHUNK_BYTES, source.type));
  });
}
