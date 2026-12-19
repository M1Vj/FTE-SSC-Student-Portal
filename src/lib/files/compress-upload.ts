import {
  MAX_COMPRESSED_IMAGE_BYTES,
  MAX_RAW_IMAGE_BYTES,
  compressImage,
  decodeImage,
  isCompressibleImageFile,
} from "@/lib/images/compress-image";
import { compressPdfBytes, deflateBytes, type JpegRecompressor } from "./compress-pdf";

export const MAX_RAW_UPLOAD_BYTES = MAX_RAW_IMAGE_BYTES;

export type UploadCompressionKind = "image" | "pdf" | "archive" | "text" | "other";

export type UploadCompressionResult = {
  file: File;
  compressed: boolean;
  originalBytes: number;
  kind: UploadCompressionKind;
};

const PDF_JPEG_MAX_LONG_SIDE = 1600;
const PDF_JPEG_QUALITY = 0.72;
const ZIP_LOCAL_SIG = 0x04034b50;
const ZIP_CD_SIG = 0x02014b50;
const ZIP_EOCD_SIG = 0x06054b50;
const ZIP64_LOCATOR_SIG = 0x07064b50;

const ZIP_EXTENSIONS = /\.(?:zip|xlsx|docx|pptx|odt|ods|odp|epub)$/i;
const ZIP_MIMES = new Set([
  "application/zip",
  "application/x-zip-compressed",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.oasis.opendocument.text",
  "application/vnd.oasis.opendocument.spreadsheet",
  "application/vnd.oasis.opendocument.presentation",
  "application/epub+zip",
]);

const TEXT_MIMES = new Set([
  "text/plain",
  "text/csv",
  "text/tab-separated-values",
  "application/json",
]);
const TEXT_EXTENSIONS = /\.(?:txt|csv|tsv|json)$/i;

function toOwnedBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes as Uint8Array<ArrayBuffer>;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

function isPdfFile(file: Pick<File, "type" | "name">): boolean {
  const mime = file.type.trim().toLowerCase();
  if (mime === "application/pdf") return true;
  return (!mime || mime === "application/octet-stream") && /\.pdf$/i.test(file.name.trim());
}

function isZipCandidate(file: Pick<File, "type" | "name">): boolean {
  const mime = file.type.trim().toLowerCase();
  return ZIP_MIMES.has(mime) || ZIP_EXTENSIONS.test(file.name.trim());
}

function isTextCandidate(file: Pick<File, "type" | "name">): boolean {
  const mime = file.type.trim().toLowerCase();
  if (TEXT_MIMES.has(mime)) return true;
  return (!mime || mime === "application/octet-stream") && TEXT_EXTENSIONS.test(file.name.trim());
}

const recompressEmbeddedJpeg: JpegRecompressor = async (jpegBytes) => {
  if (typeof document === "undefined") return null;
  const blob = new Blob([jpegBytes], { type: "image/jpeg" });
  const decoded = await decodeImage(blob);
  try {
    const longSide = Math.max(decoded.width, decoded.height);
    if (!longSide) return null;
    const scale = Math.min(1, PDF_JPEG_MAX_LONG_SIDE / longSide);
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.imageSmoothingQuality = "high";
    context.drawImage(decoded.image, 0, 0, width, height);
    const outBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", PDF_JPEG_QUALITY),
    );
    if (!outBlob || outBlob.type !== "image/jpeg" || outBlob.size >= jpegBytes.byteLength) {
      return null;
    }
    return {
      bytes: new Uint8Array(await outBlob.arrayBuffer()),
      width,
      height,
    };
  } finally {
    decoded.release();
  }
};

function findEocdOffset(bytes: Uint8Array, view: DataView): number {
  const minOffset = Math.max(0, bytes.byteLength - 65557);
  for (let offset = bytes.byteLength - 22; offset >= minOffset; offset--) {
    if (view.getUint32(offset, true) === ZIP_EOCD_SIG) {
      const commentLength = view.getUint16(offset + 20, true);
      if (offset + 22 + commentLength === bytes.byteLength) return offset;
    }
  }
  return -1;
}

export async function compressZipBytes(input: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const original = toOwnedBytes(input);
  if (typeof CompressionStream !== "function" || original.byteLength < 22) return original;
  const view = new DataView(original.buffer, original.byteOffset, original.byteLength);
  if (view.getUint32(0, true) !== ZIP_LOCAL_SIG) return original;

  const eocdOffset = findEocdOffset(original, view);
  if (eocdOffset < 0) return original;

  // Skip ZIP64 or multi-disk archives safely.
  if (eocdOffset >= 20 && view.getUint32(eocdOffset - 20, true) === ZIP64_LOCATOR_SIG) {
    return original;
  }
  const diskNumber = view.getUint16(eocdOffset + 4, true);
  const cdStartDisk = view.getUint16(eocdOffset + 6, true);
  const entriesOnDisk = view.getUint16(eocdOffset + 8, true);
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const commentLength = view.getUint16(eocdOffset + 20, true);

  if (
    diskNumber !== 0 ||
    cdStartDisk !== 0 ||
    entriesOnDisk !== totalEntries ||
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff ||
    cdOffset + cdSize > eocdOffset
  ) {
    return original;
  }

  type ParsedCdEntry = {
    cdStart: number;
    cdEnd: number;
    flags: number;
    method: number;
    compressedSize: number;
    uncompressedSize: number;
    localHeaderOffset: number;
  };

  const cdEntries: ParsedCdEntry[] = [];
  let cdCursor = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (cdCursor + 46 > cdOffset + cdSize) return original;
    if (view.getUint32(cdCursor, true) !== ZIP_CD_SIG) return original;
    const flags = view.getUint16(cdCursor + 8, true);
    const method = view.getUint16(cdCursor + 10, true);
    const compressedSize = view.getUint32(cdCursor + 20, true);
    const uncompressedSize = view.getUint32(cdCursor + 24, true);
    const nameLen = view.getUint16(cdCursor + 28, true);
    const extraLen = view.getUint16(cdCursor + 30, true);
    const entryCommentLen = view.getUint16(cdCursor + 32, true);
    const localHeaderOffset = view.getUint32(cdCursor + 42, true);

    // Skip encrypted, data-descriptor, or ZIP64-sentinel entries safely.
    if (
      (flags & 0x0001) !== 0 ||
      (flags & 0x0008) !== 0 ||
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      return original;
    }

    const cdEnd = cdCursor + 46 + nameLen + extraLen + entryCommentLen;
    if (cdEnd > cdOffset + cdSize) return original;
    cdEntries.push({
      cdStart: cdCursor,
      cdEnd,
      flags,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    cdCursor = cdEnd;
  }

  if (cdCursor !== cdOffset + cdSize) return original;

  const localChunks: Uint8Array[] = [];
  const cdChunks: Uint8Array[] = [];
  let outOffset = 0;
  let changed = false;

  for (const entry of cdEntries) {
    const lh = entry.localHeaderOffset;
    if (lh + 30 > cdOffset || view.getUint32(lh, true) !== ZIP_LOCAL_SIG) return original;
    const localFlags = view.getUint16(lh + 6, true);
    if ((localFlags & 0x0001) !== 0 || (localFlags & 0x0008) !== 0) return original;
    const localNameLen = view.getUint16(lh + 26, true);
    const localExtraLen = view.getUint16(lh + 28, true);
    const dataStart = lh + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + entry.compressedSize;
    if (dataEnd > cdOffset) return original;

    const newLocalHeader = new Uint8Array(original.subarray(lh, dataStart));
    const newCdEntry = new Uint8Array(original.subarray(entry.cdStart, entry.cdEnd));
    let payload: Uint8Array = original.subarray(dataStart, dataEnd);

    if (
      entry.method === 0 &&
      entry.uncompressedSize > 0 &&
      entry.compressedSize === entry.uncompressedSize
    ) {
      try {
        const deflated = await deflateBytes(payload, "deflate-raw");
        if (deflated.byteLength < payload.byteLength) {
          payload = deflated;
          const lhView = new DataView(
            newLocalHeader.buffer,
            newLocalHeader.byteOffset,
            newLocalHeader.byteLength,
          );
          lhView.setUint16(8, 8, true); // method = deflate
          lhView.setUint32(18, deflated.byteLength, true); // compressed size

          const cdView = new DataView(
            newCdEntry.buffer,
            newCdEntry.byteOffset,
            newCdEntry.byteLength,
          );
          cdView.setUint16(10, 8, true); // method = deflate
          cdView.setUint32(20, deflated.byteLength, true); // compressed size
          changed = true;
        }
      } catch {
        // Keep stored entry untouched if deflate fails.
      }
    }

    const cdView = new DataView(newCdEntry.buffer, newCdEntry.byteOffset, newCdEntry.byteLength);
    cdView.setUint32(42, outOffset, true);

    localChunks.push(newLocalHeader, payload);
    outOffset += newLocalHeader.byteLength + payload.byteLength;
    cdChunks.push(newCdEntry);
  }

  if (!changed) return original;

  const newCdOffset = outOffset;
  let newCdSize = 0;
  for (const chunk of cdChunks) newCdSize += chunk.byteLength;

  const newEocd = new Uint8Array(original.subarray(eocdOffset, eocdOffset + 22 + commentLength));
  const eocdView = new DataView(newEocd.buffer, newEocd.byteOffset, newEocd.byteLength);
  eocdView.setUint32(12, newCdSize, true);
  eocdView.setUint32(16, newCdOffset, true);

  const totalBytes = outOffset + newCdSize + newEocd.byteLength;
  if (totalBytes >= original.byteLength) return original;

  const out = new Uint8Array(totalBytes);
  let writePos = 0;
  for (const chunk of localChunks) {
    out.set(chunk, writePos);
    writePos += chunk.byteLength;
  }
  for (const chunk of cdChunks) {
    out.set(chunk, writePos);
    writePos += chunk.byteLength;
  }
  out.set(newEocd, writePos);
  return out;
}

export async function compressUploadFile(
  file: File,
  options?: { maxImageBytes?: number; maxImageWidth?: number; maxOutputBytes?: number },
): Promise<UploadCompressionResult> {
  const originalBytes = file.size;
  if (originalBytes > MAX_RAW_UPLOAD_BYTES) {
    throw new Error("Choose a file up to 25 MB.");
  }

  if (isCompressibleImageFile(file)) {
    const targetBytes = Math.min(
      options?.maxImageBytes ?? MAX_COMPRESSED_IMAGE_BYTES,
      options?.maxOutputBytes ?? MAX_COMPRESSED_IMAGE_BYTES,
      MAX_COMPRESSED_IMAGE_BYTES,
    );
    const out = await compressImage(file, {
      maxBytes: targetBytes,
      maxWidth: options?.maxImageWidth,
    });
    return {
      file: out,
      compressed: out !== file,
      originalBytes,
      kind: "image",
    };
  }

  if (isPdfFile(file)) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const out = await compressPdfBytes(bytes, {
      recompressJpeg: typeof document !== "undefined" ? recompressEmbeddedJpeg : undefined,
    });
    if (out.byteLength < bytes.byteLength) {
      const next = new File([out], file.name, {
        type: "application/pdf",
        lastModified: file.lastModified,
      });
      return { file: next, compressed: true, originalBytes, kind: "pdf" };
    }
    return { file, compressed: false, originalBytes, kind: "pdf" };
  }

  if (isZipCandidate(file)) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (
      bytes.byteLength >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      bytes[2] === 0x03 &&
      bytes[3] === 0x04
    ) {
      const out = await compressZipBytes(bytes);
      if (out.byteLength < bytes.byteLength) {
        const next = new File([out], file.name, {
          type: file.type,
          lastModified: file.lastModified,
        });
        return { file: next, compressed: true, originalBytes, kind: "archive" };
      }
    }
    return { file, compressed: false, originalBytes, kind: "archive" };
  }

  if (isTextCandidate(file)) {
    const text = await file.text();
    const normalized = text.replace(/\r\n/g, "\n").replace(/[ \t]+$/gm, "");
    const encoded = new TextEncoder().encode(normalized);
    if (encoded.byteLength > 0 && encoded.byteLength < originalBytes) {
      const next = new File([encoded], file.name, {
        type: file.type,
        lastModified: file.lastModified,
      });
      return { file: next, compressed: true, originalBytes, kind: "text" };
    }
    return { file, compressed: false, originalBytes, kind: "text" };
  }

  return { file, compressed: false, originalBytes, kind: "other" };
}
