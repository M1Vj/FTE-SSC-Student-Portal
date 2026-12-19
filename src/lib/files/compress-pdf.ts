export type JpegRecompressor = (
  jpegBytes: Uint8Array<ArrayBuffer>,
  width?: number,
  height?: number,
) => Promise<{ bytes: Uint8Array; width: number; height: number } | null>;

export type CompressPdfOptions = {
  recompressJpeg?: JpegRecompressor;
  minStreamBytes?: number;
  minJpegBytes?: number;
};

type XrefEntry = {
  objNum: number;
  genNum: number;
  offset: number;
};

type DictEntry = {
  key: string;
  valStart: number;
  valEnd: number;
  rawValue: string;
};

const PDF_HEADER = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // %PDF-
const DEFAULT_MIN_STREAM_BYTES = 64;
const DEFAULT_MIN_JPEG_BYTES = 64 * 1024;
const MAX_XREF_OBJ_NUM = 200_000;
const encoder = new TextEncoder();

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

function hasPdfHeader(bytes: Uint8Array): boolean {
  if (bytes.byteLength < PDF_HEADER.length) return false;
  return PDF_HEADER.every((byte, idx) => bytes[idx] === byte);
}

function isPdfWhitespace(code: number): boolean {
  return (
    code === 0x00 ||
    code === 0x09 ||
    code === 0x0a ||
    code === 0x0c ||
    code === 0x0d ||
    code === 0x20
  );
}

function isPdfDelimiter(code: number): boolean {
  return (
    code === 0x28 || // (
    code === 0x29 || // )
    code === 0x3c || // <
    code === 0x3e || // >
    code === 0x5b || // [
    code === 0x5d || // ]
    code === 0x7b || // {
    code === 0x7d || // }
    code === 0x2f || // /
    code === 0x25 // %
  );
}

function skipWsAndComments(text: string, start: number, limit: number): number {
  let i = start;
  while (i < limit) {
    const ch = text.charCodeAt(i);
    if (isPdfWhitespace(ch)) {
      i++;
      continue;
    }
    if (ch === 0x25) {
      while (i < limit && text.charCodeAt(i) !== 0x0a && text.charCodeAt(i) !== 0x0d) i++;
      continue;
    }
    break;
  }
  return i;
}

function scanLiteralString(text: string, start: number, limit: number): number {
  let i = start + 1;
  let depth = 1;
  while (i < limit && depth > 0) {
    const ch = text.charCodeAt(i);
    if (ch === 0x5c) {
      i += 2;
      continue;
    }
    if (ch === 0x28) depth++;
    else if (ch === 0x29) depth--;
    i++;
  }
  return depth === 0 ? i : -1;
}

function scanPdfDictEnd(text: string, start: number, limit: number): number {
  if (start + 2 > limit || text.charCodeAt(start) !== 0x3c || text.charCodeAt(start + 1) !== 0x3c) {
    return -1;
  }
  let i = start + 2;
  let depth = 1;
  while (i < limit && depth > 0) {
    const ch = text.charCodeAt(i);
    if (ch === 0x28) {
      i = scanLiteralString(text, i, limit);
      if (i < 0) return -1;
      continue;
    }
    if (ch === 0x25) {
      while (i < limit && text.charCodeAt(i) !== 0x0a && text.charCodeAt(i) !== 0x0d) i++;
      continue;
    }
    if (ch === 0x3c && i + 1 < limit && text.charCodeAt(i + 1) === 0x3c) {
      depth++;
      i += 2;
      continue;
    }
    if (ch === 0x3e && i + 1 < limit && text.charCodeAt(i + 1) === 0x3e) {
      depth--;
      i += 2;
      continue;
    }
    i++;
  }
  return depth === 0 ? i : -1;
}

function scanPdfArrayEnd(text: string, start: number, limit: number): number {
  if (start >= limit || text.charCodeAt(start) !== 0x5b) return -1;
  let i = start + 1;
  let depth = 1;
  while (i < limit && depth > 0) {
    const ch = text.charCodeAt(i);
    if (ch === 0x28) {
      i = scanLiteralString(text, i, limit);
      if (i < 0) return -1;
      continue;
    }
    if (ch === 0x25) {
      while (i < limit && text.charCodeAt(i) !== 0x0a && text.charCodeAt(i) !== 0x0d) i++;
      continue;
    }
    if (ch === 0x5b) depth++;
    else if (ch === 0x5d) depth--;
    i++;
  }
  return depth === 0 ? i : -1;
}

function scanPdfValueEnd(text: string, start: number, limit: number): number {
  if (start >= limit) return -1;
  const ch = text.charCodeAt(start);
  if (ch === 0x3c) {
    if (start + 1 < limit && text.charCodeAt(start + 1) === 0x3c) {
      return scanPdfDictEnd(text, start, limit);
    }
    const end = text.indexOf(">", start + 1);
    return end >= 0 && end < limit ? end + 1 : -1;
  }
  if (ch === 0x5b) return scanPdfArrayEnd(text, start, limit);
  if (ch === 0x28) return scanLiteralString(text, start, limit);
  if (ch === 0x2f) {
    let i = start + 1;
    while (
      i < limit &&
      !isPdfWhitespace(text.charCodeAt(i)) &&
      !isPdfDelimiter(text.charCodeAt(i))
    ) {
      i++;
    }
    return i;
  }
  let i = start;
  while (i < limit && !isPdfWhitespace(text.charCodeAt(i)) && !isPdfDelimiter(text.charCodeAt(i))) {
    i++;
  }
  if (i === start) return -1;
  const firstToken = text.slice(start, i);
  if (/^\d+$/.test(firstToken)) {
    const afterFirst = skipWsAndComments(text, i, limit);
    let j = afterFirst;
    while (j < limit && text.charCodeAt(j) >= 0x30 && text.charCodeAt(j) <= 0x39) j++;
    if (j > afterFirst) {
      const afterSecond = skipWsAndComments(text, j, limit);
      if (
        afterSecond < limit &&
        text.charCodeAt(afterSecond) === 0x52 && // R
        (afterSecond + 1 >= limit ||
          isPdfWhitespace(text.charCodeAt(afterSecond + 1)) ||
          isPdfDelimiter(text.charCodeAt(afterSecond + 1)))
      ) {
        return afterSecond + 1;
      }
    }
  }
  return i;
}

function parseTopLevelDict(dictStr: string): Map<string, DictEntry> | null {
  if (!dictStr.startsWith("<<") || !dictStr.endsWith(">>")) return null;
  const limit = dictStr.length - 2;
  let i = 2;
  const entries = new Map<string, DictEntry>();
  while (i < limit) {
    i = skipWsAndComments(dictStr, i, limit);
    if (i >= limit) break;
    if (dictStr.charCodeAt(i) !== 0x2f) return null;
    const keyStart = i;
    i++;
    while (
      i < limit &&
      !isPdfWhitespace(dictStr.charCodeAt(i)) &&
      !isPdfDelimiter(dictStr.charCodeAt(i))
    ) {
      i++;
    }
    const key = dictStr.slice(keyStart, i);
    i = skipWsAndComments(dictStr, i, limit);
    if (i >= limit) return null;
    const valStart = i;
    const valEnd = scanPdfValueEnd(dictStr, valStart, limit);
    if (valEnd < 0 || valEnd > limit) return null;
    entries.set(key, {
      key,
      valStart,
      valEnd,
      rawValue: dictStr.slice(valStart, valEnd).trim(),
    });
    i = valEnd;
  }
  return entries;
}

function updatePdfDict(
  dictStr: string,
  entries: Map<string, DictEntry>,
  updates: Record<string, string>,
): string {
  const replacements: Array<{ start: number; end: number; value: string }> = [];
  const additions: string[] = [];

  for (const [key, value] of Object.entries(updates)) {
    const existing = entries.get(key);
    if (existing) {
      replacements.push({ start: existing.valStart, end: existing.valEnd, value });
    } else {
      additions.push(`${key} ${value}`);
    }
  }

  replacements.sort((a, b) => b.start - a.start);
  let out = dictStr;
  for (const rep of replacements) {
    out = out.slice(0, rep.start) + rep.value + out.slice(rep.end);
  }
  if (additions.length) {
    const prefix = out.slice(0, -2);
    const sep = prefix.length > 0 && !/\s$/.test(prefix) ? " " : "";
    out = `${prefix}${sep}${additions.join(" ")} >>`;
  }
  return out;
}

function parseDirectInt(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : null;
}

export async function deflateBytes(
  input: Uint8Array,
  format: "deflate" | "deflate-raw",
): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new CompressionStream(format);
  const writer = stream.writable.getWriter();
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  const writePromise = writer.write(copy).then(() => writer.close());
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
    await writePromise;
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function parseClassicXref(
  text: string,
  xrefOffset: number,
  startXrefIndex: number,
): { entries: XrefEntry[]; trailerDict: string } | null {
  if (!text.startsWith("xref", xrefOffset)) return null;
  let pos = xrefOffset + 4;
  while (pos < startXrefIndex && isPdfWhitespace(text.charCodeAt(pos))) pos++;

  const entries: XrefEntry[] = [];
  const seen = new Set<number>();

  while (pos < startXrefIndex && !text.startsWith("trailer", pos)) {
    const headerSlice = text.slice(pos, Math.min(startXrefIndex, pos + 64));
    const headerMatch = /^(\d+)[ \t]+(\d+)[ \t]*\r?\n/.exec(headerSlice);
    if (!headerMatch) return null;
    const firstObj = Number(headerMatch[1]);
    const count = Number(headerMatch[2]);
    if (
      !Number.isSafeInteger(firstObj) ||
      !Number.isSafeInteger(count) ||
      firstObj + count > MAX_XREF_OBJ_NUM
    ) {
      return null;
    }
    pos += headerMatch[0].length;
    for (let i = 0; i < count; i++) {
      const entrySlice = text.slice(pos, Math.min(startXrefIndex, pos + 32));
      const entryMatch = /^(\d{10}) (\d{5}) ([nf])[ \t]*\r?\n/.exec(entrySlice);
      if (!entryMatch) return null;
      const objNum = firstObj + i;
      const offset = Number(entryMatch[1]);
      const genNum = Number(entryMatch[2]);
      const flag = entryMatch[3];
      if (flag === "n") {
        if (seen.has(objNum) || offset <= 0 || offset >= xrefOffset) return null;
        seen.add(objNum);
        entries.push({ objNum, genNum, offset });
      }
      pos += entryMatch[0].length;
    }
    while (pos < startXrefIndex && isPdfWhitespace(text.charCodeAt(pos))) pos++;
  }

  if (!text.startsWith("trailer", pos)) return null;
  pos += 7;
  pos = skipWsAndComments(text, pos, startXrefIndex);
  const trailerEnd = scanPdfDictEnd(text, pos, startXrefIndex);
  if (trailerEnd < 0) return null;
  return { entries, trailerDict: text.slice(pos, trailerEnd) };
}

function buildXrefTable(
  inUseSortedByObjNum: Array<{ objNum: number; genNum: number; offset: number }>,
): string {
  const lines: string[] = ["xref\n"];
  const all: Array<{ objNum: number; line: string }> = [
    { objNum: 0, line: "0000000000 65535 f \n" },
    ...inUseSortedByObjNum.map((entry) => ({
      objNum: entry.objNum,
      line: `${String(entry.offset).padStart(10, "0")} ${String(entry.genNum).padStart(5, "0")} n \n`,
    })),
  ];

  let idx = 0;
  while (idx < all.length) {
    const startObj = all[idx]!.objNum;
    let endIdx = idx + 1;
    while (endIdx < all.length && all[endIdx]!.objNum === all[endIdx - 1]!.objNum + 1) {
      endIdx++;
    }
    lines.push(`${startObj} ${endIdx - idx}\n`);
    for (let j = idx; j < endIdx; j++) {
      lines.push(all[j]!.line);
    }
    idx = endIdx;
  }
  return lines.join("");
}

function concatChunks(chunks: Uint8Array[]): Uint8Array<ArrayBuffer> {
  let total = 0;
  for (const chunk of chunks) total += chunk.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function compressPdfBytes(
  input: Uint8Array,
  options: CompressPdfOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const original = toOwnedBytes(input);
  if (original.byteLength < 32 || !hasPdfHeader(original)) return original;

  const tailWindow = original.subarray(Math.max(0, original.byteLength - 1024));
  if (!new TextDecoder("latin1").decode(tailWindow).includes("%%EOF")) return original;

  const canDeflate = typeof CompressionStream === "function";
  if (!canDeflate && !options.recompressJpeg) return original;

  const text = new TextDecoder("latin1").decode(original);
  if (text.length !== original.byteLength) return original;

  // Safety skip guards: encrypted, digitally signed, xref/object streams, or incremental updates.
  if (
    /\/Encrypt\b/.test(text) ||
    /\/ByteRange\b/.test(text) ||
    /\/Type\s*\/XRef\b/.test(text) ||
    /\/XRefStm\b/.test(text) ||
    /\/ObjStm\b/.test(text)
  ) {
    return original;
  }

  const allStartXrefs = text.match(/(?:^|[\r\n])startxref(?:\r\n|\r|\n)/g);
  if (!allStartXrefs || allStartXrefs.length !== 1) return original;

  const startXrefMatch = /(?:^|[\r\n])(startxref(?:\r\n|\r|\n)\s*(\d+)\s*(?:\r\n|\r|\n)%%EOF)/.exec(
    text,
  );
  if (!startXrefMatch) return original;

  const startXrefIndex = startXrefMatch.index + (startXrefMatch[0].startsWith("startxref") ? 0 : 1);
  const xrefOffset = Number(startXrefMatch[2]);
  if (!Number.isSafeInteger(xrefOffset) || xrefOffset <= 0 || xrefOffset >= startXrefIndex) {
    return original;
  }

  const parsedXref = parseClassicXref(text, xrefOffset, startXrefIndex);
  if (!parsedXref || parsedXref.entries.length === 0) return original;

  const trailerEntries = parseTopLevelDict(parsedXref.trailerDict);
  if (
    !trailerEntries ||
    trailerEntries.has("/Prev") ||
    trailerEntries.has("/Encrypt") ||
    trailerEntries.has("/XRefStm")
  ) {
    return original;
  }

  const sortedByOffset = [...parsedXref.entries].sort((a, b) => a.offset - b.offset);
  const minStreamBytes = options.minStreamBytes ?? DEFAULT_MIN_STREAM_BYTES;
  const minJpegBytes = options.minJpegBytes ?? DEFAULT_MIN_JPEG_BYTES;

  let changed = false;
  const rebuiltObjects: Array<{ objNum: number; genNum: number; bytes: Uint8Array }> = [];

  for (let idx = 0; idx < sortedByOffset.length; idx++) {
    const entry = sortedByOffset[idx]!;
    const objStart = entry.offset;
    const objEnd = idx + 1 < sortedByOffset.length ? sortedByOffset[idx + 1]!.offset : xrefOffset;
    if (objEnd <= objStart) return original;

    const headerSlice = text.slice(objStart, Math.min(objEnd, objStart + 64));
    const objHeader = new RegExp(
      `^${entry.objNum}[ \\t\\r\\n]+${entry.genNum}[ \\t\\r\\n]+obj(?=\\s|[<\\[/(\\)])`,
    ).exec(headerSlice);
    if (!objHeader) return original;

    const rawSlice = original.subarray(objStart, objEnd);
    const bodyStart = skipWsAndComments(text, objStart + objHeader[0].length, objEnd);
    if (
      bodyStart + 2 > objEnd ||
      text.charCodeAt(bodyStart) !== 0x3c ||
      text.charCodeAt(bodyStart + 1) !== 0x3c
    ) {
      rebuiltObjects.push({ objNum: entry.objNum, genNum: entry.genNum, bytes: rawSlice });
      continue;
    }

    const dictEnd = scanPdfDictEnd(text, bodyStart, objEnd);
    if (dictEnd < 0) {
      rebuiltObjects.push({ objNum: entry.objNum, genNum: entry.genNum, bytes: rawSlice });
      continue;
    }

    const afterDict = skipWsAndComments(text, dictEnd, objEnd);
    if (!text.startsWith("stream", afterDict)) {
      rebuiltObjects.push({ objNum: entry.objNum, genNum: entry.genNum, bytes: rawSlice });
      continue;
    }

    let streamDataStart = afterDict + 6;
    if (
      text.charCodeAt(streamDataStart) === 0x0d &&
      text.charCodeAt(streamDataStart + 1) === 0x0a
    ) {
      streamDataStart += 2;
    } else if (text.charCodeAt(streamDataStart) === 0x0a) {
      streamDataStart += 1;
    } else {
      rebuiltObjects.push({ objNum: entry.objNum, genNum: entry.genNum, bytes: rawSlice });
      continue;
    }

    const dictStr = text.slice(bodyStart, dictEnd);
    const dictEntries = parseTopLevelDict(dictStr);
    const streamLength = parseDirectInt(dictEntries?.get("/Length")?.rawValue);
    if (!dictEntries || streamLength === null || streamDataStart + streamLength > objEnd) {
      rebuiltObjects.push({ objNum: entry.objNum, genNum: entry.genNum, bytes: rawSlice });
      continue;
    }

    const streamDataEnd = streamDataStart + streamLength;
    let afterStream = streamDataEnd;
    if (text.charCodeAt(afterStream) === 0x0d && text.charCodeAt(afterStream + 1) === 0x0a) {
      afterStream += 2;
    } else if (text.charCodeAt(afterStream) === 0x0a || text.charCodeAt(afterStream) === 0x0d) {
      afterStream += 1;
    }
    if (!text.startsWith("endstream", afterStream)) {
      rebuiltObjects.push({ objNum: entry.objNum, genNum: entry.genNum, bytes: rawSlice });
      continue;
    }
    const afterEndstream = skipWsAndComments(text, afterStream + 9, objEnd);
    if (!text.startsWith("endobj", afterEndstream)) {
      rebuiltObjects.push({ objNum: entry.objNum, genNum: entry.genNum, bytes: rawSlice });
      continue;
    }

    const streamBytes = original.subarray(streamDataStart, streamDataEnd);
    const filter = dictEntries.get("/Filter")?.rawValue;

    let replacementDict: string | null = null;
    let replacementStream: Uint8Array | null = null;

    if (!filter && canDeflate && streamBytes.byteLength >= minStreamBytes) {
      try {
        const deflated = await deflateBytes(streamBytes, "deflate");
        if (deflated.byteLength < streamBytes.byteLength) {
          replacementDict = updatePdfDict(dictStr, dictEntries, {
            "/Length": String(deflated.byteLength),
            "/Filter": "/FlateDecode",
          });
          replacementStream = deflated;
        }
      } catch {
        // Leave stream untouched on unexpected CompressionStream failure.
      }
    } else if (
      filter === "/DCTDecode" &&
      options.recompressJpeg &&
      streamBytes.byteLength >= minJpegBytes &&
      dictEntries.get("/Subtype")?.rawValue === "/Image" &&
      (dictEntries.get("/ColorSpace")?.rawValue === "/DeviceRGB" ||
        dictEntries.get("/ColorSpace")?.rawValue === "/DeviceGray") &&
      !dictEntries.has("/SMask") &&
      !dictEntries.has("/Mask") &&
      !dictEntries.has("/Decode")
    ) {
      const width = parseDirectInt(dictEntries.get("/Width")?.rawValue) ?? undefined;
      const height = parseDirectInt(dictEntries.get("/Height")?.rawValue) ?? undefined;
      try {
        const jpegCopy = toOwnedBytes(streamBytes);
        const reencoded = await options.recompressJpeg(jpegCopy, width, height);
        if (
          reencoded &&
          reencoded.bytes.byteLength >= 4 &&
          reencoded.bytes.byteLength < streamBytes.byteLength &&
          reencoded.bytes[0] === 0xff &&
          reencoded.bytes[1] === 0xd8 &&
          reencoded.bytes[2] === 0xff &&
          Number.isInteger(reencoded.width) &&
          reencoded.width > 0 &&
          Number.isInteger(reencoded.height) &&
          reencoded.height > 0
        ) {
          replacementDict = updatePdfDict(dictStr, dictEntries, {
            "/Length": String(reencoded.bytes.byteLength),
            "/Width": String(reencoded.width),
            "/Height": String(reencoded.height),
          });
          replacementStream = reencoded.bytes;
        }
      } catch {
        // Leave embedded JPEG untouched if browser decode/re-encode fails.
      }
    }

    if (replacementDict && replacementStream) {
      changed = true;
      const prefixBytes = encoder.encode(
        `${entry.objNum} ${entry.genNum} obj\n${replacementDict}\nstream\n`,
      );
      const suffixBytes = encoder.encode("\nendstream\nendobj\n");
      rebuiltObjects.push({
        objNum: entry.objNum,
        genNum: entry.genNum,
        bytes: concatChunks([prefixBytes, replacementStream, suffixBytes]),
      });
    } else {
      rebuiltObjects.push({ objNum: entry.objNum, genNum: entry.genNum, bytes: rawSlice });
    }
  }

  if (!changed) return original;

  const chunks: Uint8Array[] = [];
  const headerPrefix = original.subarray(0, sortedByOffset[0]!.offset);
  chunks.push(headerPrefix);
  let cursor = headerPrefix.byteLength;

  const newEntries: XrefEntry[] = [];
  let maxObjNum = 0;
  for (const obj of rebuiltObjects) {
    newEntries.push({ objNum: obj.objNum, genNum: obj.genNum, offset: cursor });
    if (obj.objNum > maxObjNum) maxObjNum = obj.objNum;
    chunks.push(obj.bytes);
    cursor += obj.bytes.byteLength;
    const lastByte = obj.bytes[obj.bytes.byteLength - 1];
    if (lastByte !== 0x0a && lastByte !== 0x0d) {
      chunks.push(new Uint8Array([0x0a]));
      cursor += 1;
    }
  }

  const newXrefOffset = cursor;
  newEntries.sort((a, b) => a.objNum - b.objNum);
  const xrefStr = buildXrefTable(newEntries);
  const updatedTrailerDict = updatePdfDict(parsedXref.trailerDict, trailerEntries, {
    "/Size": String(maxObjNum + 1),
  });
  const tailBytes = encoder.encode(
    `${xrefStr}trailer\n${updatedTrailerDict}\nstartxref\n${newXrefOffset}\n%%EOF\n`,
  );
  chunks.push(tailBytes);

  const out = concatChunks(chunks);
  if (
    out.byteLength >= original.byteLength ||
    !hasPdfHeader(out) ||
    !new TextDecoder("latin1")
      .decode(out.subarray(Math.max(0, out.byteLength - 32)))
      .trimEnd()
      .endsWith("%%EOF")
  ) {
    return original;
  }

  return out;
}
