const ascii = (value: string): Uint8Array =>
  Uint8Array.from(value, (character) => character.charCodeAt(0));

const concat = (...parts: Uint8Array[]): Uint8Array => {
  const output = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
};

const writeLe24 = (view: DataView, offset: number, value: number): void => {
  view.setUint8(offset, value & 0xff);
  view.setUint8(offset + 1, (value >>> 8) & 0xff);
  view.setUint8(offset + 2, (value >>> 16) & 0xff);
};

/**
 * Minimal JPEG with SOI, an APP0 segment, one SOF segment, and EOI. The SOF
 * carries the real dimensions so size sniffers can read this fixture.
 */
export function jpegPhoto(width = 800, height = 800, marker = 0xc0): Uint8Array {
  const sof = new Uint8Array(13);
  const view = new DataView(sof.buffer);
  sof.set([0xff, marker, 0x00, 0x0b, 0x08], 0);
  view.setUint16(5, height, false);
  view.setUint16(7, width, false);
  sof.set([0x01, 0x01, 0x11, 0x00], 9);
  return concat(
    new Uint8Array([0xff, 0xd8]),
    new Uint8Array([0xff, 0xe0, 0x00, 0x04, 0xff, 0x00]),
    sof,
    new Uint8Array([0xff, 0xd9]),
  );
}

/** PNG signature plus an IHDR chunk with a zero CRC placeholder. */
export function pngPhoto(width: number, height: number): Uint8Array {
  const ihdr = new Uint8Array(25);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, 13, false);
  ihdr.set(ascii("IHDR"), 4);
  view.setUint32(8, width, false);
  view.setUint32(12, height, false);
  ihdr.set([8, 2, 0, 0, 0], 16);
  return concat(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr);
}

export type WebpKind = "VP8 " | "VP8L" | "VP8X";

const webpPayload = (width: number, height: number, kind: WebpKind): Uint8Array => {
  if (kind === "VP8 ") {
    const payload = new Uint8Array(10);
    const view = new DataView(payload.buffer);
    payload.set([0x10, 0x00, 0x00, 0x9d, 0x01, 0x2a], 0);
    view.setUint16(6, width, true);
    view.setUint16(8, height, true);
    return payload;
  }
  if (kind === "VP8L") {
    const payload = new Uint8Array(5);
    const view = new DataView(payload.buffer);
    payload[0] = 0x2f;
    view.setUint32(1, ((width - 1) | ((height - 1) << 14)) >>> 0, true);
    return payload;
  }
  const payload = new Uint8Array(10);
  const view = new DataView(payload.buffer);
  writeLe24(view, 4, width - 1);
  writeLe24(view, 7, height - 1);
  return payload;
};

/** RIFF container with one VP8, VP8L, or VP8X chunk and odd-byte padding. */
export function webpPhoto(width: number, height: number, kind: WebpKind): Uint8Array {
  const payload = webpPayload(width, height, kind);
  const paddedLength = payload.length + (payload.length % 2);
  const riffSize = 12 + paddedLength;
  const output = new Uint8Array(8 + riffSize);
  const view = new DataView(output.buffer);
  output.set(ascii("RIFF"), 0);
  view.setUint32(4, riffSize, true);
  output.set(ascii("WEBP"), 8);
  output.set(ascii(kind), 12);
  view.setUint32(16, payload.length, true);
  output.set(payload, 20);
  return output;
}
