export const MAX_OFFICER_PHOTO_BYTES = 2 * 1024 * 1024;
export const MIN_OFFICER_PHOTO_SIDE = 200;
const legacy = /^\/images\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/;
const stored =
  /^officer-portraits\/([A-Za-z0-9_-]+)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|jpeg|png|webp)$/;

export function isOfficerPortraitPath(value: unknown, officerId: string): value is string {
  return (
    typeof value === "string" &&
    value === value.trim() &&
    (legacy.test(value) || stored.exec(value)?.[1] === officerId)
  );
}

export function photoType(bytes: Uint8Array): { mime: string; ext: string } | null {
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
    return { mime: "image/jpeg", ext: "jpg" };
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte))
    return { mime: "image/png", ext: "png" };
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.slice(start, end));
  if (
    bytes.length >= 16 &&
    ascii(0, 4) === "RIFF" &&
    ascii(8, 12) === "WEBP" &&
    ["VP8 ", "VP8L", "VP8X"].includes(ascii(12, 16))
  )
    return { mime: "image/webp", ext: "webp" };
  return null;
}

export function isWebpFile(bytes: Uint8Array): boolean {
  return (
    photoType(bytes)?.mime === "image/webp" &&
    new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true) + 8 ===
      bytes.length
  );
}

type PhotoDimensions = { width: number; height: number };

function dimensions(width: number, height: number): PhotoDimensions | null {
  return width > 0 && height > 0 ? { width, height } : null;
}

function jpegDimensions(view: DataView): PhotoDimensions | null {
  let offset = 2;
  while (offset < view.byteLength && view.getUint8(offset++) === 0xff) {
    while (offset < view.byteLength && view.getUint8(offset) === 0xff) offset++;
    if (offset >= view.byteLength) break;
    const marker = view.getUint8(offset++);
    if (marker === 0xda || marker === 0xd9 || marker < 0xc0) break;
    if (marker >= 0xd0 && marker <= 0xd8) return null;
    if (offset + 2 > view.byteLength) break;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > view.byteLength) break;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (length < 11 || length !== 8 + 3 * view.getUint8(offset + 7)) break;
      return dimensions(view.getUint16(offset + 5), view.getUint16(offset + 3));
    }
    offset += length;
  }
  return null;
}

function pngDimensions(view: DataView): PhotoDimensions | null {
  if (view.byteLength < 33 || view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452)
    return null;
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  return width <= 0x7fffffff && height <= 0x7fffffff ? dimensions(width, height) : null;
}

function webpDimensions(view: DataView): PhotoDimensions | null {
  if (view.byteLength < 20) return null;
  const riffEnd = view.getUint32(4, true) + 8;
  const chunkSize = view.getUint32(16, true);
  if (riffEnd > view.byteLength || riffEnd % 2 || 20 + chunkSize + (chunkSize % 2) > riffEnd)
    return null;
  switch (view.getUint32(12)) {
    case 0x56503820: // VP8
      if (
        chunkSize < 10 ||
        (view.getUint8(20) & 1) !== 0 ||
        view.getUint16(23) !== 0x9d01 ||
        view.getUint8(25) !== 0x2a
      )
        return null;
      return dimensions(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff);
    case 0x5650384c: {
      // VP8L
      if (chunkSize < 5 || view.getUint8(20) !== 0x2f) return null;
      const bits = view.getUint32(21, true);
      return bits >>> 29 ? null : dimensions((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
    }
    case 0x56503858: {
      // VP8X
      if (chunkSize !== 10) return null;
      const uint24 = (offset: number) =>
        view.getUint16(offset, true) + view.getUint8(offset + 2) * 65536;
      return dimensions(uint24(24) + 1, uint24(27) + 1);
    }
    default:
      return null;
  }
}

export function photoDimensions(bytes: Uint8Array): PhotoDimensions | null {
  const mime = photoType(bytes)?.mime;
  if (!mime) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (mime === "image/jpeg") return jpegDimensions(view);
  if (mime === "image/png") return pngDimensions(view);
  return webpDimensions(view);
}
