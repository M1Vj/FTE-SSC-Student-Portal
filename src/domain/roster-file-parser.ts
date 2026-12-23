import { readStudentId, STUDENT_ID_EXAMPLE } from "./student-id";
import { studentCsvColumn } from "./student-roster-csv";
import { MAX_ROSTER_PREVIEW_ROWS } from "./student-roster-import";

export const MAX_ROSTER_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_ROSTER_BATCH_ROWS = 2000;
const MAX_ZIP_ENTRIES = 500;
const MAX_UNCOMPRESSED_ENTRY_BYTES = 32 * 1024 * 1024; // 32 MB ZIP-bomb guard
const MAX_UNCOMPRESSED_WORKBOOK_BYTES = 64 * 1024 * 1024;
const MAX_COLUMNS = 201;
const MAX_STORED_SHEET_ROWS = MAX_ROSTER_PREVIEW_ROWS + 20;

export type RosterFileFormat = "xlsx" | "csv" | "tsv";

export type ParsedRosterSheet = {
  name: string;
  rows: string[][];
  columnCount: number;
  truncated: boolean;
};

export type RosterColumnMapping = {
  sheetIndex: number;
  hasHeader: boolean;
  headerRowIndex: number;
  studentIdColumn: number;
  nameMode: "full" | "split";
  fullNameColumn: number;
  lastNameColumn: number;
  firstNameColumn: number;
  middleNameColumn: number;
  suffixColumn: number;
  programColumn: number;
  yearColumn: number;
  evidenceColumn: number;
};

export type ParsedRosterWorkbook = {
  fileName: string;
  format: RosterFileFormat;
  sheets: ParsedRosterSheet[];
  suggestedMapping: RosterColumnMapping;
};

export type MappedRosterRow = {
  sourceLine: number;
  studentId: string;
  name: string;
  /** Undefined when no column was chosen. */
  program?: string;
  year?: string;
  evidence: string;
};

export type MappedRosterResult = {
  rows: MappedRosterRow[];
  skippedBlankRows: number;
  exceedsLimit: boolean;
  totalDataRows: number;
};

export class RosterFileParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RosterFileParseError";
  }
}

const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const;

function hasMagic(bytes: Uint8Array, magic: readonly number[]): boolean {
  if (bytes.length < magic.length) return false;
  for (let i = 0; i < magic.length; i += 1) {
    if (bytes[i] !== magic[i]) return false;
  }
  return true;
}

function isZipSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06))
  );
}

const MAX_XML_DEPTH = 256;
const XML_NS_URI = "http://www.w3.org/XML/1998/namespace";
const XMLNS_NS_URI = "http://www.w3.org/2000/xmlns/";
const OFFICE_DOC_REL_TRANSITIONAL_URI =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const OFFICE_DOC_REL_STRICT_URI = "http://purl.oclc.org/ooxml/officeDocument/relationships";
const SPREADSHEETML_TRANSITIONAL_URI = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const SPREADSHEETML_STRICT_URI = "http://purl.oclc.org/ooxml/spreadsheetml/main";
const PACKAGE_REL_URI = "http://schemas.openxmlformats.org/package/2006/relationships";
const UNBOUND_NS_ID = 0;
const XML_NS_ID = 1;
const XMLNS_NS_ID = 2;
const OFFICE_DOC_REL_TRANSITIONAL_ID = 3;
const OFFICE_DOC_REL_STRICT_ID = 4;
const SPREADSHEETML_TRANSITIONAL_ID = 5;
const SPREADSHEETML_STRICT_ID = 6;
const PACKAGE_REL_ID = 7;
const FIRST_DYNAMIC_NS_ID = PACKAGE_REL_ID + 1;
const REL_ID_SYMBOL = Symbol("ooxmlRelId");
const XML_NAMED_ENTITIES: Record<string, string> = {
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  amp: "&",
};

export type XmlScanMetrics = {
  steps: number;
  namespaceOps?: number;
};

function countNamespaceOps(metrics: XmlScanMetrics | undefined, delta: number): void {
  if (metrics?.namespaceOps !== undefined) metrics.namespaceOps += delta;
}

export type ScannedXmlElement = {
  name: string;
  attributes?: Record<string, string>;
  body: string;
};

function malformedXmlError(): RosterFileParseError {
  return new RosterFileParseError("This Excel file contains malformed worksheet XML.");
}

function isValidXmlChar(code: number): boolean {
  return (
    code === 0x09 ||
    code === 0x0a ||
    code === 0x0d ||
    (code >= 0x20 && code <= 0xd7ff) ||
    (code >= 0xe000 && code <= 0xfffd) ||
    (code >= 0x10000 && code <= 0x10ffff)
  );
}

function parseXmlCharCode(digits: string, radix: 10 | 16): number {
  const trimmed = digits.replace(/^0+/, "");
  if (!trimmed || trimmed.length > (radix === 16 ? 6 : 7)) return -1;
  return Number.parseInt(trimmed, radix);
}

function validateXmlCharStep(xml: string, index: number, end: number): number {
  const code = xml.charCodeAt(index);
  if (code < 0x20) {
    if (code !== 0x09 && code !== 0x0a && code !== 0x0d) throw malformedXmlError();
    return 1;
  }
  if (code >= 0xd800) {
    if (code <= 0xdbff) {
      if (index + 1 >= end) throw malformedXmlError();
      const low = xml.charCodeAt(index + 1);
      if (low < 0xdc00 || low > 0xdfff) throw malformedXmlError();
      return 2;
    }
    if (code <= 0xdfff || code === 0xfffe || code === 0xffff) throw malformedXmlError();
  }
  return 1;
}

function validateXmlChars(xml: string, start: number, end: number): void {
  for (let i = start; i < end;) i += validateXmlCharStep(xml, i, end);
}

function validateXmlEntityAt(xml: string, ampIndex: number, end: number): number {
  const semi = xml.indexOf(";", ampIndex + 1);
  if (semi === -1 || semi >= end || semi === ampIndex + 1) throw malformedXmlError();
  const bodyStart = ampIndex + 1;
  if (xml.charCodeAt(bodyStart) === 0x23) {
    if (bodyStart + 1 >= semi) throw malformedXmlError();
    const isHex = xml.charCodeAt(bodyStart + 1) === 0x78;
    const digitsStart = isHex ? bodyStart + 2 : bodyStart + 1;
    if (digitsStart >= semi) throw malformedXmlError();
    for (let i = digitsStart; i < semi; i += 1) {
      const c = xml.charCodeAt(i);
      const ok = isHex
        ? (c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x46) || (c >= 0x61 && c <= 0x66)
        : c >= 0x30 && c <= 0x39;
      if (!ok) throw malformedXmlError();
    }
    const code = parseXmlCharCode(xml.slice(digitsStart, semi), isHex ? 16 : 10);
    if (!isValidXmlChar(code)) throw malformedXmlError();
    return semi;
  }
  const name = xml.slice(bodyStart, semi);
  if (name !== "lt" && name !== "gt" && name !== "quot" && name !== "apos" && name !== "amp") {
    throw malformedXmlError();
  }
  return semi;
}

function validateXmlTextSegment(
  xml: string,
  start: number,
  end: number,
  whitespaceOnly: boolean,
): void {
  if (whitespaceOnly) {
    for (let i = start; i < end; i += 1) {
      if (!isXmlWhitespace(xml.charCodeAt(i))) throw malformedXmlError();
    }
    return;
  }
  for (let i = start; i < end;) {
    const code = xml.charCodeAt(i);
    if (code === 0x26) {
      i = validateXmlEntityAt(xml, i, end) + 1;
    } else if (
      code === 0x5d &&
      i + 2 < end &&
      xml.charCodeAt(i + 1) === 0x5d &&
      xml.charCodeAt(i + 2) === 0x3e
    ) {
      throw malformedXmlError();
    } else {
      i += validateXmlCharStep(xml, i, end);
    }
  }
}

function decodeXmlEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(
    /&(?:#x([0-9a-fA-F]+);|#([0-9]+);|(lt|gt|quot|apos|amp);)?/g,
    (_, hex: string | undefined, dec: string | undefined, named: string | undefined) => {
      if (named) return XML_NAMED_ENTITIES[named];
      if (hex !== undefined || dec !== undefined) {
        const code = hex !== undefined ? parseXmlCharCode(hex, 16) : parseXmlCharCode(dec!, 10);
        if (!isValidXmlChar(code)) throw malformedXmlError();
        return String.fromCodePoint(code);
      }
      throw malformedXmlError();
    },
  );
}

type ScannedXmlSpecialToken = {
  kind: "comment" | "cdata" | "pi";
  contentStart: number;
  contentEnd: number;
  next: number;
};

function scanXmlSpecialToken(
  xml: string,
  start: number,
  allowCdata: boolean,
  allowXmlDecl: boolean,
  metrics?: XmlScanMetrics,
): ScannedXmlSpecialToken | null {
  const nextChar = xml.charCodeAt(start + 1);
  if (nextChar !== 0x21 && nextChar !== 0x3f) return null;

  if (nextChar === 0x21) {
    if (xml.startsWith("<!--", start)) {
      const doubleHyphen = xml.indexOf("--", start + 4);
      if (doubleHyphen === -1) {
        if (metrics) metrics.steps += xml.length - start - 1;
        throw malformedXmlError();
      }
      if (doubleHyphen + 2 >= xml.length || xml.charCodeAt(doubleHyphen + 2) !== 0x3e) {
        if (metrics) metrics.steps += Math.min(xml.length, doubleHyphen + 3) - start - 1;
        throw malformedXmlError();
      }
      validateXmlChars(xml, start + 4, doubleHyphen);
      const next = doubleHyphen + 3;
      if (metrics) metrics.steps += next - start - 1;
      return { kind: "comment", contentStart: start + 4, contentEnd: doubleHyphen, next };
    }
    if (xml.startsWith("<![CDATA[", start)) {
      if (!allowCdata) throw malformedXmlError();
      const endIndex = xml.indexOf("]]>", start + 9);
      if (endIndex === -1) {
        if (metrics) metrics.steps += xml.length - start - 1;
        throw malformedXmlError();
      }
      validateXmlChars(xml, start + 9, endIndex);
      const next = endIndex + 3;
      if (metrics) metrics.steps += next - start - 1;
      return { kind: "cdata", contentStart: start + 9, contentEnd: endIndex, next };
    }
    return null;
  }

  const targetStart = start + 2;
  const targetEnd = readXmlNcName(xml, targetStart);
  if (targetEnd < 0) {
    if (metrics) metrics.steps += Math.min(xml.length, targetStart + 1) - start - 1;
    throw malformedXmlError();
  }
  if (targetEnd >= xml.length) {
    if (metrics) metrics.steps += xml.length - start - 1;
    throw malformedXmlError();
  }
  const delim = xml.charCodeAt(targetEnd);
  if (
    targetEnd - targetStart === 3 &&
    (xml.charCodeAt(targetStart) | 0x20) === 0x78 &&
    (xml.charCodeAt(targetStart + 1) | 0x20) === 0x6d &&
    (xml.charCodeAt(targetStart + 2) | 0x20) === 0x6c &&
    (!allowXmlDecl ||
      xml.charCodeAt(targetStart) !== 0x78 ||
      xml.charCodeAt(targetStart + 1) !== 0x6d ||
      xml.charCodeAt(targetStart + 2) !== 0x6c ||
      !isXmlWhitespace(delim))
  ) {
    if (metrics) metrics.steps += targetEnd - start;
    throw malformedXmlError();
  }

  let endIndex: number;
  if (delim === 0x3f && targetEnd + 1 < xml.length && xml.charCodeAt(targetEnd + 1) === 0x3e) {
    endIndex = targetEnd;
  } else if (isXmlWhitespace(delim)) {
    endIndex = xml.indexOf("?>", targetEnd + 1);
    if (endIndex === -1) {
      if (metrics) metrics.steps += xml.length - start - 1;
      throw malformedXmlError();
    }
    validateXmlChars(xml, targetEnd + 1, endIndex);
  } else {
    if (metrics) metrics.steps += targetEnd - start;
    throw malformedXmlError();
  }
  const next = endIndex + 2;
  if (metrics) metrics.steps += next - start - 1;
  return { kind: "pi", contentStart: targetStart, contentEnd: endIndex, next };
}

function decodeXmlText(fragment: string): string {
  if (!fragment.includes("<")) {
    validateXmlTextSegment(fragment, 0, fragment.length, false);
    return decodeXmlEntities(fragment);
  }
  const parts: string[] = [];
  let cursor = 0;
  while (cursor < fragment.length) {
    const lt = fragment.indexOf("<", cursor);
    if (lt === -1) {
      validateXmlTextSegment(fragment, cursor, fragment.length, false);
      parts.push(decodeXmlEntities(fragment.slice(cursor)));
      break;
    }
    if (lt > cursor) {
      validateXmlTextSegment(fragment, cursor, lt, false);
      parts.push(decodeXmlEntities(fragment.slice(cursor, lt)));
    }
    const special = scanXmlSpecialToken(fragment, lt, true, false);
    if (!special) throw malformedXmlError();
    if (special.kind === "cdata") {
      parts.push(fragment.slice(special.contentStart, special.contentEnd));
    }
    cursor = special.next;
  }
  return parts.join("");
}

type InternalXmlAttributes = Record<string, string> & {
  [REL_ID_SYMBOL]?: string;
};

type XmlNamespaceInterner = {
  ids: Map<string, number> | null;
  nextId: number;
};

type XmlNamespaceScope = {
  parent: XmlNamespaceScope | null;
  prefix: string | null;
  nsId: number;
  bindings: ReadonlyMap<string, number> | null;
};

type XmlNamespaceUndo = {
  depth: number;
  prev: [string, number | undefined][];
  prevScope: XmlNamespaceScope | null;
};

type PendingXmlAttribute = {
  key: string;
  prefix: string | null;
  local: string;
  value: string;
};

function restoreXmlNamespaces(
  localNamespaces: Map<string, number>,
  prev: readonly [string, number | undefined][],
  metrics?: XmlScanMetrics,
): void {
  countNamespaceOps(metrics, prev.length);
  for (let i = prev.length - 1; i >= 0; i -= 1) {
    const [prefix, previousId] = prev[i];
    if (previousId === undefined) localNamespaces.delete(prefix);
    else localNamespaces.set(prefix, previousId);
  }
}

function pushXmlNamespaceScope(
  parent: XmlNamespaceScope | null,
  localNamespaces: Map<string, number>,
  tagNamespaceUndo: readonly [string, number | undefined][],
  metrics?: XmlScanMetrics,
): XmlNamespaceScope {
  countNamespaceOps(metrics, tagNamespaceUndo.length);
  if (tagNamespaceUndo.length === 1) {
    const prefix = tagNamespaceUndo[0][0];
    return {
      parent,
      prefix,
      nsId: localNamespaces.get(prefix)!,
      bindings: null,
    };
  }
  const bindings = new Map<string, number>();
  for (let i = 0; i < tagNamespaceUndo.length; i += 1) {
    const prefix = tagNamespaceUndo[i][0];
    bindings.set(prefix, localNamespaces.get(prefix)!);
  }
  return {
    parent,
    prefix: null,
    nsId: UNBOUND_NS_ID,
    bindings,
  };
}

function resolveXmlNamespaceId(
  prefix: string,
  localNamespaces: Map<string, number> | null,
  parentScope: XmlNamespaceScope | null,
  metrics?: XmlScanMetrics,
): number | undefined {
  if (prefix === "xml") {
    countNamespaceOps(metrics, 1);
    return XML_NS_ID;
  }
  if (prefix === "xmlns") {
    countNamespaceOps(metrics, 1);
    return XMLNS_NS_ID;
  }
  if (localNamespaces !== null) {
    countNamespaceOps(metrics, 1);
    const localId = localNamespaces.get(prefix);
    if (localId !== undefined) return localId;
  }
  for (let scope = parentScope; scope !== null; scope = scope.parent) {
    countNamespaceOps(metrics, 1);
    const id =
      scope.bindings !== null
        ? scope.bindings.get(prefix)
        : scope.prefix === prefix
          ? scope.nsId
          : undefined;
    if (id !== undefined) return id;
  }
  return undefined;
}

type XmlNamespaceMode = "spreadsheetml" | "package-rels";

type XmlNamespaceContext = {
  scope: XmlNamespaceScope | null;
  interner: XmlNamespaceInterner;
  allowUnnamespaced: boolean;
};

type XmlScanOptions = {
  namespaceMode?: XmlNamespaceMode;
  parentPaths?: readonly (readonly string[])[];
  fragmentContext?: XmlNamespaceContext;
  captureContext?: boolean;
  rejectUnboundAttrs?: readonly string[];
};

type InternalScannedXmlElement = ScannedXmlElement & {
  context?: XmlNamespaceContext;
};

function getKnownXmlNamespaceId(uri: string): number | undefined {
  switch (uri) {
    case XML_NS_URI:
      return XML_NS_ID;
    case XMLNS_NS_URI:
      return XMLNS_NS_ID;
    case OFFICE_DOC_REL_TRANSITIONAL_URI:
      return OFFICE_DOC_REL_TRANSITIONAL_ID;
    case OFFICE_DOC_REL_STRICT_URI:
      return OFFICE_DOC_REL_STRICT_ID;
    case SPREADSHEETML_TRANSITIONAL_URI:
      return SPREADSHEETML_TRANSITIONAL_ID;
    case SPREADSHEETML_STRICT_URI:
      return SPREADSHEETML_STRICT_ID;
    case PACKAGE_REL_URI:
      return PACKAGE_REL_ID;
    default:
      return undefined;
  }
}

function isOfficeDocRelNamespaceId(id: number | undefined): boolean {
  return id === OFFICE_DOC_REL_TRANSITIONAL_ID || id === OFFICE_DOC_REL_STRICT_ID;
}

function isSpreadsheetMlNamespaceId(id: number | undefined): boolean {
  return id === SPREADSHEETML_TRANSITIONAL_ID || id === SPREADSHEETML_STRICT_ID;
}

function isCoreXmlNamespaceId(mode: XmlNamespaceMode, id: number | undefined): boolean {
  return mode === "spreadsheetml" ? isSpreadsheetMlNamespaceId(id) : id === PACKAGE_REL_ID;
}

function isExpectedElementNamespace(
  prefix: string | null,
  localNamespaces: Map<string, number> | null,
  parentScope: XmlNamespaceScope | null,
  mode: XmlNamespaceMode,
  allowUnnamespaced: boolean,
  rejectUnboundPrefix: boolean,
  metrics?: XmlScanMetrics,
): boolean {
  if (prefix !== null) {
    const nsId = resolveXmlNamespaceId(prefix, localNamespaces, parentScope, metrics);
    if (nsId === undefined && rejectUnboundPrefix) throw malformedXmlError();
    return isCoreXmlNamespaceId(mode, nsId);
  }
  const defaultNsId = resolveXmlNamespaceId("", localNamespaces, parentScope, metrics);
  if (defaultNsId === undefined || defaultNsId === UNBOUND_NS_ID) return allowUnnamespaced;
  return isCoreXmlNamespaceId(mode, defaultNsId);
}

function matchesParentPaths(
  pathStack: readonly (string | null)[],
  parentPaths: readonly (readonly string[])[],
  nextName?: string,
): boolean {
  for (const expected of parentPaths) {
    if (
      nextName === undefined
        ? pathStack.length !== expected.length
        : pathStack.length >= expected.length || expected[pathStack.length] !== nextName
    ) {
      continue;
    }
    let ok = true;
    for (let i = 0; i < pathStack.length; i += 1) {
      if (pathStack[i] !== expected[i]) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

function applyXmlAttributes(
  attrs: InternalXmlAttributes,
  pendingAttrs: readonly PendingXmlAttribute[],
  localNamespaces: Map<string, number> | null,
  parentScope: XmlNamespaceScope | null,
  metrics?: XmlScanMetrics,
  rejectUnboundAttrs?: readonly string[],
  namespaceMode?: XmlNamespaceMode,
): void {
  let explicitId: string | undefined;
  let declaredRelId: string | undefined;
  let undeclaredRId: string | undefined;
  let undeclaredFallbackId: string | undefined;
  let hasAmbiguousFallbackId = false;

  for (const attr of pendingAttrs) {
    attrs[attr.key] = attr.value;
    if (attr.prefix === null) {
      if (attr.local === "id") explicitId = attr.value;
    } else if (attr.prefix !== "xmlns") {
      const rejectQualified = rejectUnboundAttrs?.includes(attr.local) === true;
      if (rejectQualified || attr.local === "id") {
        const nsId = resolveXmlNamespaceId(attr.prefix, localNamespaces, parentScope, metrics);
        if (
          rejectQualified &&
          (nsId === undefined ||
            nsId === UNBOUND_NS_ID ||
            (namespaceMode !== undefined && isCoreXmlNamespaceId(namespaceMode, nsId)))
        ) {
          throw malformedXmlError();
        }
        if (attr.local === "id") {
          if (isOfficeDocRelNamespaceId(nsId)) {
            if (declaredRelId !== undefined) throw malformedXmlError();
            declaredRelId = attr.value;
          } else if (isSpreadsheetMlNamespaceId(nsId) || nsId === PACKAGE_REL_ID) {
            throw malformedXmlError();
          } else if (nsId === undefined) {
            if (attr.prefix === "r") undeclaredRId = attr.value;
            else if (undeclaredFallbackId === undefined) undeclaredFallbackId = attr.value;
            else if (undeclaredFallbackId !== attr.value) hasAmbiguousFallbackId = true;
          }
        }
      }
    }
  }

  // Sheet relationship IDs can use a different prefix bound to the OOXML
  // relationships namespace. Cell coordinates and types are unqualified, so
  // extension attributes must never override their defaults, an undeclared
  // foreign :id must never hijack a namespace-bound relationship ID or r:id,
  // ambiguous core/legacy sheet ID combinations fail closed, and distinct
  // undeclared non-r :id fallbacks fail closed unless a stronger tier wins.
  if (explicitId !== undefined && (declaredRelId !== undefined || undeclaredRId !== undefined)) {
    throw malformedXmlError();
  }
  const strongRelId = declaredRelId ?? undeclaredRId ?? explicitId;
  if (strongRelId === undefined && hasAmbiguousFallbackId) throw malformedXmlError();
  const relId = strongRelId ?? undeclaredFallbackId;
  if (relId !== undefined) {
    attrs[REL_ID_SYMBOL] = relId;
    if (explicitId === undefined) attrs.id = relId;
  }
}

function isXmlWhitespace(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
}

function isXmlNcNameStart(cp: number): boolean {
  if ((cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a) || cp === 0x5f) return true;
  if (cp < 0xc0) return false;
  return (
    (cp >= 0xc0 && cp <= 0xd6) ||
    (cp >= 0xd8 && cp <= 0xf6) ||
    (cp >= 0xf8 && cp <= 0x2ff) ||
    (cp >= 0x370 && cp <= 0x37d) ||
    (cp >= 0x37f && cp <= 0x1fff) ||
    cp === 0x200c ||
    cp === 0x200d ||
    (cp >= 0x2070 && cp <= 0x218f) ||
    (cp >= 0x2c00 && cp <= 0x2fef) ||
    (cp >= 0x3001 && cp <= 0xd7ff) ||
    (cp >= 0xf900 && cp <= 0xfdcf) ||
    (cp >= 0xfdf0 && cp <= 0xfffd) ||
    (cp >= 0x10000 && cp <= 0xeffff)
  );
}

function isXmlNcNameChar(cp: number): boolean {
  if ((cp >= 0x30 && cp <= 0x39) || cp === 0x2d || cp === 0x2e || isXmlNcNameStart(cp)) {
    return true;
  }
  return cp === 0xb7 || (cp >= 0x0300 && cp <= 0x036f) || cp === 0x203f || cp === 0x2040;
}

function readXmlNcName(xml: string, start: number, metrics?: XmlScanMetrics): number {
  if (start >= xml.length) return -1;
  const first = xml.codePointAt(start);
  if (first === undefined) return -1;
  if (metrics) metrics.steps += 1;
  if (!isXmlNcNameStart(first)) return -1;
  let cursor = start + (first > 0xffff ? 2 : 1);
  while (cursor < xml.length) {
    const cp = xml.codePointAt(cursor);
    if (cp === undefined || !isXmlNcNameChar(cp)) break;
    if (metrics) metrics.steps += 1;
    cursor += cp > 0xffff ? 2 : 1;
  }
  return cursor;
}

function readXmlQName(
  xml: string,
  start: number,
  metrics?: XmlScanMetrics,
): { end: number; colonIndex: number } | null {
  const firstEnd = readXmlNcName(xml, start, metrics);
  if (firstEnd < 0) return null;
  if (firstEnd < xml.length && xml.charCodeAt(firstEnd) === 0x3a) {
    if (metrics) metrics.steps += 1;
    const secondEnd = readXmlNcName(xml, firstEnd + 1, metrics);
    if (secondEnd < 0) return null;
    return { end: secondEnd, colonIndex: firstEnd };
  }
  return { end: firstEnd, colonIndex: -1 };
}

// Scan OOXML markup in a single forward pass with bounded linear work,
// validating tag balance, XML names, quotes, comments, CDATA, and PIs.
function* scanXmlElementsInternal(
  xml: string,
  names: readonly string[],
  readAttributes = false,
  metrics?: XmlScanMetrics,
  options?: XmlScanOptions,
): Generator<InternalScannedXmlElement> {
  const isFragment = options?.fragmentContext !== undefined;
  const namespaceMode = options?.namespaceMode;
  const parentPaths = options?.parentPaths;
  const captureContext = options?.captureContext === true;
  const stack: string[] = [];
  const pathStack: (string | null)[] | null = namespaceMode ? [] : null;
  const interner: XmlNamespaceInterner = options?.fragmentContext?.interner ?? {
    ids: null,
    nextId: FIRST_DYNAMIC_NS_ID,
  };
  const parentScope: XmlNamespaceScope | null = options?.fragmentContext?.scope ?? null;
  let currentScope: XmlNamespaceScope | null = parentScope;
  let localNamespaces: Map<string, number> | null = null;
  let allowUnnamespaced = options?.fragmentContext?.allowUnnamespaced ?? false;
  let nsUndoStack: XmlNamespaceUndo[] | null = null;
  let rootCount = 0;
  let cursor = 0;
  let open: {
    qualifiedName: string;
    name: string;
    depth: number;
    attributes?: Record<string, string>;
    bodyStart: number;
    context?: XmlNamespaceContext;
  } | null = null;

  const ensureLocalNamespaces = (): Map<string, number> => {
    if (!localNamespaces) localNamespaces = new Map<string, number>();
    return localNamespaces;
  };

  const internNamespaceId = (uri: string): number => {
    countNamespaceOps(metrics, 1);
    const known = getKnownXmlNamespaceId(uri);
    if (known !== undefined) return known;
    const existing = interner.ids?.get(uri);
    if (existing !== undefined) return existing;
    if (!interner.ids) interner.ids = new Map<string, number>();
    const id = interner.nextId;
    interner.nextId += 1;
    interner.ids.set(uri, id);
    return id;
  };

  const snapshotContext = (scope: XmlNamespaceScope | null): XmlNamespaceContext => ({
    scope,
    interner,
    allowUnnamespaced,
  });

  while (cursor < xml.length) {
    const start = xml.indexOf("<", cursor);
    if (start === -1) {
      if (metrics) metrics.steps += xml.length - cursor;
      if (cursor < xml.length) {
        validateXmlTextSegment(xml, cursor, xml.length, !isFragment && stack.length === 0);
      }
      break;
    }
    if (metrics) metrics.steps += start - cursor + 1;
    if (start > cursor) {
      validateXmlTextSegment(xml, cursor, start, !isFragment && stack.length === 0);
    }
    cursor = start;

    const special = scanXmlSpecialToken(
      xml,
      cursor,
      isFragment || stack.length > 0,
      !isFragment && cursor === 0,
      metrics,
    );
    if (special) {
      cursor = special.next;
      continue;
    }

    cursor += 1;
    const closing = cursor < xml.length && xml.charCodeAt(cursor) === 0x2f;
    if (closing) {
      if (metrics) metrics.steps += 1;
      cursor += 1;
    }

    const qname = readXmlQName(xml, cursor, metrics);
    if (!qname) throw malformedXmlError();
    const qualifiedName = xml.slice(cursor, qname.end);
    const tagPrefix = qname.colonIndex >= 0 ? xml.slice(cursor, qname.colonIndex) : null;
    if (tagPrefix === "xmlns") throw malformedXmlError();
    const name = qname.colonIndex >= 0 ? xml.slice(qname.colonIndex + 1, qname.end) : qualifiedName;
    cursor = qname.end;

    if (!closing && !isFragment && stack.length === 0) {
      if (rootCount > 0) throw malformedXmlError();
      rootCount = 1;
    }

    const nameMatches = names.includes(name);
    const pathMatches =
      !parentPaths || (pathStack !== null && matchesParentPaths(pathStack, parentPaths));
    let attributes: InternalXmlAttributes | undefined;
    let isExpectedNs = true;
    let selected = false;

    let selfClosing = false;
    let tagNamespaceUndo: [string, number | undefined][] | null = null;
    if (closing) {
      while (cursor < xml.length && isXmlWhitespace(xml.charCodeAt(cursor))) {
        if (metrics) metrics.steps += 1;
        cursor += 1;
      }
      if (cursor >= xml.length || xml.charCodeAt(cursor) !== 0x3e) throw malformedXmlError();
      if (metrics) metrics.steps += 1;
      cursor += 1;
    } else {
      let tagClosed = false;
      let firstAttrKey: string | null = null;
      let seenAttrKeys: Set<string> | null = null;
      let prefixedAttrs: { prefix: string; local: string }[] | null = null;
      const pendingAttrs: PendingXmlAttribute[] | null =
        nameMatches && pathMatches && !open && readAttributes ? [] : null;
      while (cursor < xml.length) {
        const wsStart = cursor;
        while (cursor < xml.length && isXmlWhitespace(xml.charCodeAt(cursor))) {
          if (metrics) metrics.steps += 1;
          cursor += 1;
        }
        if (cursor >= xml.length) throw malformedXmlError();
        const ch = xml.charCodeAt(cursor);
        if (ch === 0x3e) {
          if (metrics) metrics.steps += 1;
          cursor += 1;
          tagClosed = true;
          break;
        }
        if (ch === 0x2f) {
          if (cursor + 1 >= xml.length || xml.charCodeAt(cursor + 1) !== 0x3e) {
            throw malformedXmlError();
          }
          if (metrics) metrics.steps += 2;
          cursor += 2;
          selfClosing = true;
          tagClosed = true;
          break;
        }
        if (cursor === wsStart) throw malformedXmlError();

        const attrStart = cursor;
        const attrName = readXmlQName(xml, cursor, metrics);
        if (!attrName) throw malformedXmlError();
        const key = xml.slice(attrStart, attrName.end);
        if (firstAttrKey === null) {
          firstAttrKey = key;
        } else if (seenAttrKeys === null) {
          if (key === firstAttrKey) throw malformedXmlError();
          seenAttrKeys = new Set([firstAttrKey, key]);
        } else {
          if (seenAttrKeys.has(key)) throw malformedXmlError();
          seenAttrKeys.add(key);
        }
        cursor = attrName.end;

        while (cursor < xml.length && isXmlWhitespace(xml.charCodeAt(cursor))) {
          if (metrics) metrics.steps += 1;
          cursor += 1;
        }
        if (cursor >= xml.length || xml.charCodeAt(cursor) !== 0x3d) throw malformedXmlError();
        if (metrics) metrics.steps += 1;
        cursor += 1;

        while (cursor < xml.length && isXmlWhitespace(xml.charCodeAt(cursor))) {
          if (metrics) metrics.steps += 1;
          cursor += 1;
        }
        if (cursor >= xml.length) throw malformedXmlError();
        const quote = xml.charCodeAt(cursor);
        if (quote !== 0x22 && quote !== 0x27) throw malformedXmlError();
        if (metrics) metrics.steps += 1;
        cursor += 1;

        const valueStart = cursor;
        let hasAmp = false;
        while (cursor < xml.length) {
          const c = xml.charCodeAt(cursor);
          if (c === quote) {
            if (metrics) metrics.steps += 1;
            break;
          }
          if (c === 0x3c) throw malformedXmlError();
          if (c === 0x26) {
            hasAmp = true;
            if (metrics) metrics.steps += 1;
            cursor += 1;
          } else {
            const step = validateXmlCharStep(xml, cursor, xml.length);
            if (metrics) metrics.steps += step;
            cursor += step;
          }
        }
        if (cursor >= xml.length) throw malformedXmlError();
        const prefix = attrName.colonIndex >= 0 ? xml.slice(attrStart, attrName.colonIndex) : null;
        const local =
          attrName.colonIndex >= 0 ? xml.slice(attrName.colonIndex + 1, attrName.end) : key;
        if (pendingAttrs || prefix === "xmlns" || key === "xmlns" || hasAmp) {
          const raw = xml.slice(valueStart, cursor);
          const value = hasAmp ? decodeXmlEntities(raw) : raw;
          if (prefix === "xmlns") {
            if (!value || local === "xmlns") throw malformedXmlError();
            if (local === "xml") {
              if (value !== XML_NS_URI) throw malformedXmlError();
              countNamespaceOps(metrics, 1);
            } else {
              const nsId = internNamespaceId(value);
              if (nsId === XML_NS_ID || nsId === XMLNS_NS_ID) throw malformedXmlError();
              const active = ensureLocalNamespaces();
              if (!tagNamespaceUndo) tagNamespaceUndo = [];
              tagNamespaceUndo.push([local, active.get(local)]);
              active.set(local, nsId);
              countNamespaceOps(metrics, 1);
            }
          } else if (key === "xmlns") {
            const nsId = value === "" ? UNBOUND_NS_ID : internNamespaceId(value);
            if (nsId === XML_NS_ID || nsId === XMLNS_NS_ID) throw malformedXmlError();
            const active = ensureLocalNamespaces();
            if (!tagNamespaceUndo) tagNamespaceUndo = [];
            tagNamespaceUndo.push(["", active.get("")]);
            active.set("", nsId);
            countNamespaceOps(metrics, 1);
          }
          if (pendingAttrs) {
            pendingAttrs.push({ key, prefix, local, value });
          }
        }
        if (prefix !== null && prefix !== "xmlns") {
          if (!prefixedAttrs) prefixedAttrs = [];
          prefixedAttrs.push({ prefix, local });
        }
        cursor += 1;
      }
      if (!tagClosed) throw malformedXmlError();
      if (prefixedAttrs && prefixedAttrs.length > 1) {
        const seenByNs = new Map<number, string | Set<string>>();
        for (const attr of prefixedAttrs) {
          const nsId = resolveXmlNamespaceId(attr.prefix, localNamespaces, parentScope, metrics);
          if (nsId === undefined) continue;
          const existing = seenByNs.get(nsId);
          if (existing === undefined) {
            seenByNs.set(nsId, attr.local);
          } else if (typeof existing === "string") {
            if (existing === attr.local) throw malformedXmlError();
            seenByNs.set(nsId, new Set([existing, attr.local]));
          } else {
            if (existing.has(attr.local)) throw malformedXmlError();
            existing.add(attr.local);
          }
        }
      }
      if (namespaceMode) {
        if (!isFragment && stack.length === 0) {
          const rootDefaultNs = resolveXmlNamespaceId("", localNamespaces, parentScope, metrics);
          allowUnnamespaced =
            tagPrefix === null && (rootDefaultNs === undefined || rootDefaultNs === UNBOUND_NS_ID);
        }
        const rejectUnboundPrefix =
          tagPrefix !== null &&
          !open &&
          ((nameMatches && pathMatches) ||
            (parentPaths !== undefined &&
              pathStack !== null &&
              matchesParentPaths(pathStack, parentPaths, name)));
        isExpectedNs = isExpectedElementNamespace(
          tagPrefix,
          localNamespaces,
          parentScope,
          namespaceMode,
          allowUnnamespaced,
          rejectUnboundPrefix,
          metrics,
        );
      }
      selected = nameMatches && pathMatches && isExpectedNs;
      if (selected && pendingAttrs) {
        attributes = Object.create(null) as InternalXmlAttributes;
        applyXmlAttributes(
          attributes,
          pendingAttrs,
          localNamespaces,
          parentScope,
          metrics,
          options?.rejectUnboundAttrs,
          namespaceMode,
        );
      }
    }

    if (closing) {
      const top = stack.pop();
      if (top !== qualifiedName) throw malformedXmlError();
      if (pathStack) pathStack.pop();
      if (nsUndoStack && localNamespaces) {
        const topNs = nsUndoStack[nsUndoStack.length - 1];
        if (topNs && topNs.depth === stack.length + 1) {
          nsUndoStack.pop();
          restoreXmlNamespaces(localNamespaces, topNs.prev, metrics);
          currentScope = topNs.prevScope;
        }
      }
      if (open && open.depth === stack.length + 1) {
        if (open.qualifiedName !== qualifiedName) throw malformedXmlError();
        const element: InternalScannedXmlElement = {
          name: open.name,
          attributes: open.attributes,
          body: xml.slice(open.bodyStart, start),
        };
        if (open.context) element.context = open.context;
        yield element;
        open = null;
      }
    } else if (selfClosing) {
      let yielded: InternalScannedXmlElement | null = null;
      if (open) {
        if (name === open.name && isExpectedNs && (!namespaceMode || open.depth === stack.length)) {
          throw malformedXmlError();
        }
      } else if (selected) {
        yielded = { name, attributes, body: "" };
        if (captureContext) {
          const scope =
            tagNamespaceUndo && localNamespaces
              ? pushXmlNamespaceScope(currentScope, localNamespaces, tagNamespaceUndo, metrics)
              : currentScope;
          yielded.context = snapshotContext(scope);
        }
      }
      if (tagNamespaceUndo && localNamespaces) {
        restoreXmlNamespaces(localNamespaces, tagNamespaceUndo, metrics);
      }
      if (yielded) yield yielded;
    } else {
      if (
        open &&
        name === open.name &&
        isExpectedNs &&
        (!namespaceMode || open.depth === stack.length)
      ) {
        throw malformedXmlError();
      }
      if (stack.length >= MAX_XML_DEPTH) throw malformedXmlError();
      stack.push(qualifiedName);
      if (pathStack) pathStack.push(isExpectedNs ? name : null);
      if (tagNamespaceUndo) {
        const prevScope = currentScope;
        if (captureContext && !open && localNamespaces) {
          currentScope = pushXmlNamespaceScope(
            currentScope,
            localNamespaces,
            tagNamespaceUndo,
            metrics,
          );
        }
        if (!nsUndoStack) nsUndoStack = [];
        nsUndoStack.push({ depth: stack.length, prev: tagNamespaceUndo, prevScope });
      }
      if (selected && !open) {
        open = {
          name,
          qualifiedName,
          depth: stack.length,
          attributes,
          bodyStart: cursor,
          context: captureContext ? snapshotContext(currentScope) : undefined,
        };
      }
    }
  }

  if (open || stack.length > 0) throw malformedXmlError();
  if (!isFragment && rootCount === 0) throw malformedXmlError();
}

export function scanXmlElements(
  xml: string,
  names: readonly string[],
  readAttributes = false,
  metrics?: XmlScanMetrics,
): Generator<ScannedXmlElement> {
  return scanXmlElementsInternal(xml, names, readAttributes, metrics);
}

function columnLettersToIndex(letters: string): number {
  let index = 0;
  for (let i = 0; i < letters.length; i += 1) {
    const code = letters.charCodeAt(i);
    const upper = code >= 97 && code <= 122 ? code - 32 : code;
    if (upper < 65 || upper > 90) return -1;
    index = index * 26 + (upper - 64);
  }
  return index - 1;
}

export function columnIndexToLetters(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out || "A";
}

function normalizeZipPath(path: string): string {
  const parts = path.replaceAll("\\", "/").replace(/^\/+/, "").split("/");
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") stack.pop();
    else stack.push(part);
  }
  return stack.join("/");
}

type ZipEntry = {
  flags: number;
  method: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
  directoryOffset: number;
};

function readZipCentralDirectory(bytes: Uint8Array): Map<string, ZipEntry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minEocdOffset = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let offset = bytes.length - 22; offset >= minEocdOffset; offset -= 1) {
    if (
      view.getUint32(offset, true) === 0x06054b50 &&
      offset + 22 + view.getUint16(offset + 20, true) === bytes.length
    ) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new RosterFileParseError("This Excel file appears corrupted or incomplete.");
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const cdEnd = cdOffset + cdSize;
  if (
    view.getUint32(eocdOffset + 4, true) !== 0 ||
    view.getUint16(eocdOffset + 8, true) !== entryCount ||
    entryCount === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff ||
    entryCount > MAX_ZIP_ENTRIES ||
    cdEnd > eocdOffset
  ) {
    throw new RosterFileParseError("This Excel workbook exceeds supported archive limits.");
  }

  const decoder = new TextDecoder("utf-8", { fatal: false });
  const entries = new Map<string, ZipEntry>();
  let cursor = cdOffset;
  for (let i = 0; i < entryCount; i += 1) {
    if (cursor + 46 > cdEnd || view.getUint32(cursor, true) !== 0x02014b50) {
      throw new RosterFileParseError("This Excel file has an unreadable archive directory.");
    }
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const crc32 = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);
    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLength;
    const next = nameEnd + extraLength + commentLength;
    if (next > cdEnd || view.getUint16(cursor + 34, true) !== 0) {
      throw new RosterFileParseError("This Excel file has an unreadable archive entry.");
    }
    const name = normalizeZipPath(decoder.decode(bytes.subarray(nameStart, nameEnd)));
    if (entries.has(name)) {
      throw new RosterFileParseError("This Excel file has duplicate archive entries.");
    }
    entries.set(name, {
      flags,
      method,
      crc32,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      directoryOffset: cdOffset,
    });
    cursor = next;
  }
  return entries;
}

const CRC32_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  return crc;
});

function zipCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ CRC32_TABLE[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

async function inflateRawBounded(compressed: Uint8Array, maxBytes: number): Promise<Uint8Array> {
  if (typeof DecompressionStream !== "function") {
    throw new RosterFileParseError(
      "This browser does not support Excel (.xlsx) decompression. Save the file as CSV (.csv) and upload again.",
    );
  }
  let decompressor: DecompressionStream;
  try {
    decompressor = new DecompressionStream("deflate-raw");
  } catch {
    throw new RosterFileParseError(
      "This browser cannot open this Excel file. Save it as CSV (.csv) and upload again.",
    );
  }
  const stream = new Blob([new Uint8Array(compressed)]).stream().pipeThrough(decompressor);
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new RosterFileParseError(
          "An Excel worksheet inside this file is too large to process safely.",
        );
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof RosterFileParseError) throw error;
    throw new RosterFileParseError("Could not decompress this Excel (.xlsx) file.");
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

async function extractZipEntryText(bytes: Uint8Array, entry: ZipEntry): Promise<string> {
  if (entry.uncompressedSize > MAX_UNCOMPRESSED_ENTRY_BYTES) {
    throw new RosterFileParseError(
      "An Excel worksheet inside this file is too large to process safely.",
    );
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const local = entry.localHeaderOffset;
  if (
    local + 30 > entry.directoryOffset ||
    view.getUint32(local, true) !== 0x04034b50 ||
    view.getUint16(local + 6, true) !== entry.flags ||
    view.getUint16(local + 8, true) !== entry.method
  ) {
    throw new RosterFileParseError("This Excel file has a damaged worksheet entry.");
  }
  const localNameLength = view.getUint16(local + 26, true);
  const localExtraLength = view.getUint16(local + 28, true);
  const dataStart = local + 30 + localNameLength + localExtraLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (entry.flags & 1) {
    throw new RosterFileParseError("Save a copy of the Excel workbook without encryption.");
  }
  if (dataEnd > entry.directoryOffset) {
    throw new RosterFileParseError("This Excel file is truncated.");
  }
  const payload = bytes.subarray(dataStart, dataEnd);
  let raw: Uint8Array;
  if (entry.method === 0) {
    raw = payload;
  } else if (entry.method === 8) {
    raw = await inflateRawBounded(payload, entry.uncompressedSize);
  } else {
    throw new RosterFileParseError(
      "This Excel file uses an unsupported compression method. Re-save as .xlsx or .csv.",
    );
  }
  if (raw.byteLength !== entry.uncompressedSize || zipCrc32(raw) !== entry.crc32) {
    throw new RosterFileParseError("This Excel file has a damaged worksheet entry.");
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(raw);
  } catch {
    throw new RosterFileParseError("This Excel file contains unreadable worksheet text.");
  }
}

function extractTextRuns(
  xmlFragment: string,
  fragmentContext: XmlNamespaceContext,
  metrics?: XmlScanMetrics,
): string {
  const parts: string[] = [];
  let directTextCount = 0;
  for (const item of scanXmlElementsInternal(xmlFragment, ["t", "r"], false, metrics, {
    namespaceMode: "spreadsheetml",
    parentPaths: [[]],
    fragmentContext,
    captureContext: true,
  })) {
    if (item.name === "t") {
      directTextCount += 1;
      if (directTextCount > 1) throw malformedXmlError();
      if (item.body) parts.push(decodeXmlText(item.body));
    } else {
      if (!item.body || !item.context) throw malformedXmlError();
      let runTextCount = 0;
      for (const runText of scanXmlElementsInternal(item.body, ["t"], false, metrics, {
        namespaceMode: "spreadsheetml",
        parentPaths: [[]],
        fragmentContext: item.context,
      })) {
        runTextCount += 1;
        if (runTextCount > 1) throw malformedXmlError();
        if (runText.body) parts.push(decodeXmlText(runText.body));
      }
      if (runTextCount !== 1) throw malformedXmlError();
    }
  }
  return parts.join("");
}

function parseSharedStrings(xml: string, metrics?: XmlScanMetrics): string[] {
  const strings: string[] = [];
  for (const { body, context } of scanXmlElementsInternal(xml, ["si"], false, metrics, {
    namespaceMode: "spreadsheetml",
    parentPaths: [["sst"]],
    captureContext: true,
  })) {
    strings.push(body && context ? extractTextRuns(body, context, metrics) : "");
  }
  return strings;
}

function formatExcelNumeric(rawValue: string): string {
  const trimmed = rawValue.trim();
  if (!trimmed) return "";
  if (/^[+-]?\d+$/.test(trimmed)) return trimmed;
  if (/^[+-]?\d+\.0+$/.test(trimmed)) return trimmed.split(".")[0];
  const scientific = /^([+-]?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(trimmed);
  if (scientific) {
    const [, sign, whole, fraction = "", power] = scientific;
    const digits = whole + fraction;
    const decimalIndex = whole.length + Number(power);
    if (decimalIndex > 0 && decimalIndex <= 64 && !/[1-9]/.test(digits.slice(decimalIndex))) {
      const integer = digits.slice(0, decimalIndex).padEnd(decimalIndex, "0");
      return (sign === "-" ? sign : "") + integer.replace(/^0+(?=\d)/, "");
    }
  }
  return trimmed;
}

function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (
      code >= 0xd800 &&
      code <= 0xdbff &&
      i + 1 < text.length &&
      text.charCodeAt(i + 1) >= 0xdc00 &&
      text.charCodeAt(i + 1) <= 0xdfff
    ) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

type XlsxCellType = "b" | "d" | "e" | "inlineStr" | "n" | "s" | "str";

function parseCellType(attributes: Record<string, string> | undefined): XlsxCellType {
  if (!attributes || !("t" in attributes)) return "n";
  const rawType = attributes.t;
  switch (rawType) {
    case "b":
    case "d":
    case "e":
    case "inlineStr":
    case "n":
    case "s":
    case "str":
      return rawType;
    default:
      throw malformedXmlError();
  }
}

function parseWorksheetXml(
  xml: string,
  sharedStrings: readonly string[],
  chargeSharedString: (index: number, value: string) => void,
  metrics?: XmlScanMetrics,
): { rows: string[][]; columnCount: number; truncated: boolean } {
  const rows: string[][] = [];
  let columnCount = 0;
  let truncated = false;
  let contiguousMaxRow = 0;
  let extraSeenRows: Set<number> | null = null;
  let lastRowNumber = 0;

  function claimRowNumber(rowNumber: number): void {
    if (rowNumber <= contiguousMaxRow) throw malformedXmlError();
    if (rowNumber === contiguousMaxRow + 1) {
      if (extraSeenRows?.has(rowNumber)) throw malformedXmlError();
      contiguousMaxRow = rowNumber;
      if (extraSeenRows) {
        while (extraSeenRows.delete(contiguousMaxRow + 1)) {
          contiguousMaxRow += 1;
        }
      }
    } else {
      if (!extraSeenRows) extraSeenRows = new Set<number>();
      if (extraSeenRows.has(rowNumber)) throw malformedXmlError();
      extraSeenRows.add(rowNumber);
    }
    lastRowNumber = rowNumber;
  }

  for (const {
    attributes: rowAttributes,
    body: rowBody,
    context: rowContext,
  } of scanXmlElementsInternal(xml, ["row"], true, metrics, {
    namespaceMode: "spreadsheetml",
    parentPaths: [["worksheet", "sheetData"]],
    captureContext: true,
    rejectUnboundAttrs: ["r"],
  })) {
    let rowNumber: number | null = null;
    if (rowAttributes && "r" in rowAttributes) {
      if (!/^[1-9]\d*$/.test(rowAttributes.r)) throw malformedXmlError();
      const parsedRow = Number(rowAttributes.r);
      if (!Number.isSafeInteger(parsedRow)) throw malformedXmlError();
      rowNumber = parsedRow;
      claimRowNumber(rowNumber);
    }
    if (truncated || !rowBody || !rowContext) continue;
    const cells: string[] = [];
    const seenColumns = new Set<number>();
    let lastColIndex = -1;
    let hasAnyCell = false;
    for (const { attributes, body, context: cellContext } of scanXmlElementsInternal(
      rowBody,
      ["c"],
      true,
      metrics,
      {
        namespaceMode: "spreadsheetml",
        parentPaths: [[]],
        fragmentContext: rowContext,
        captureContext: true,
        rejectUnboundAttrs: ["r", "t"],
      },
    )) {
      hasAnyCell = true;
      let colIndex = lastColIndex + 1;
      if (attributes && "r" in attributes) {
        const refMatch = /^([A-Za-z]{1,3})([1-9]\d*)$/.exec(attributes.r);
        if (!refMatch) throw malformedXmlError();
        const parsedCol = columnLettersToIndex(refMatch[1]);
        const cellRow = Number(refMatch[2]);
        if (parsedCol < 0 || !Number.isSafeInteger(cellRow)) throw malformedXmlError();
        if (rowNumber === null) {
          rowNumber = cellRow;
          claimRowNumber(rowNumber);
        } else if (rowNumber !== cellRow) {
          throw malformedXmlError();
        }
        colIndex = parsedCol;
      }
      if (seenColumns.has(colIndex)) throw malformedXmlError();
      seenColumns.add(colIndex);
      lastColIndex = colIndex;
      const cellType = parseCellType(attributes);
      if (colIndex >= MAX_COLUMNS) {
        if (body)
          throw new RosterFileParseError("Keep roster columns within the first 201 columns.");
        continue;
      }

      let value = "";
      let raw = "";
      let valueCount = 0;
      let inlineBody = "";
      let inlineContext: XmlNamespaceContext | undefined;
      let inlineCount = 0;

      if (body && cellContext) {
        for (const item of scanXmlElementsInternal(body, ["v", "is"], false, metrics, {
          namespaceMode: "spreadsheetml",
          parentPaths: [[]],
          fragmentContext: cellContext,
          captureContext: true,
        })) {
          if (item.name === "v") {
            valueCount += 1;
            if (valueCount > 1) throw malformedXmlError();
            raw = decodeXmlText(item.body);
          } else {
            inlineCount += 1;
            if (inlineCount > 1) throw malformedXmlError();
            inlineBody = item.body;
            inlineContext = item.context;
          }
        }
      }

      if (cellType === "inlineStr") {
        if (valueCount > 0) throw malformedXmlError();
        value =
          inlineBody && inlineContext ? extractTextRuns(inlineBody, inlineContext, metrics) : "";
      } else {
        if (inlineCount > 0) throw malformedXmlError();
        if (cellType === "s") {
          if (valueCount === 0) {
            value = "";
          } else {
            const trimmed = raw.trim();
            const idx = /^\d+$/.test(trimmed) ? Number(trimmed) : -1;
            if (!Number.isSafeInteger(idx) || idx < 0 || idx >= sharedStrings.length) {
              throw malformedXmlError();
            }
            value = sharedStrings[idx];
            chargeSharedString(idx, value);
          }
        } else if (cellType === "str") {
          value = raw;
        } else if (cellType === "b") {
          value = valueCount === 0 ? "" : raw.trim() === "1" ? "TRUE" : "FALSE";
        } else if (cellType === "e") {
          value = "";
        } else if (cellType === "d") {
          value = raw.trim();
        } else {
          value = formatExcelNumeric(raw);
        }
      }

      cells[colIndex] = value;
    }

    if (rowNumber === null && hasAnyCell) {
      claimRowNumber(lastRowNumber + 1);
    }

    if (!cells.some((c) => c.trim().length > 0)) continue;
    if (rows.length >= MAX_STORED_SHEET_ROWS) {
      truncated = true;
      continue;
    }
    if (cells.length > columnCount) columnCount = cells.length;
    rows.push(cells);
  }

  return { rows, columnCount, truncated };
}

async function parseXlsxWorkbook(
  bytes: Uint8Array,
  fileName: string,
  metrics?: XmlScanMetrics,
): Promise<ParsedRosterWorkbook> {
  const entries = readZipCentralDirectory(bytes);
  let expandedSize = 0;
  function chargeExpandedSize(delta: number): void {
    expandedSize += delta;
    if (expandedSize > MAX_UNCOMPRESSED_WORKBOOK_BYTES) {
      throw new RosterFileParseError("This Excel workbook is too large to process safely.");
    }
  }
  async function readPart(entry: ZipEntry) {
    chargeExpandedSize(entry.uncompressedSize);
    return extractZipEntryText(bytes, entry);
  }
  const workbookEntry = entries.get("xl/workbook.xml");
  if (!workbookEntry) {
    throw new RosterFileParseError(
      "This file is not a valid Excel (.xlsx) workbook (missing xl/workbook.xml).",
    );
  }

  const workbookXml = await readPart(workbookEntry);
  const relsEntry = entries.get("xl/_rels/workbook.xml.rels");
  const relTargets = new Map<string, string>();
  const externalRelIds = new Set<string>();
  if (relsEntry) {
    const relsXml = await readPart(relsEntry);
    const seenRelIds = new Set<string>();
    for (const { attributes } of scanXmlElementsInternal(relsXml, ["Relationship"], true, metrics, {
      namespaceMode: "package-rels",
      parentPaths: [["Relationships"]],
      rejectUnboundAttrs: ["Id", "Target", "TargetMode"],
    })) {
      if (attributes && "Id" in attributes) {
        if (seenRelIds.has(attributes.Id)) throw malformedXmlError();
        seenRelIds.add(attributes.Id);
      }
      const mode = attributes?.TargetMode ?? "Internal";
      if (mode !== "Internal" && mode !== "External") throw malformedXmlError();
      if (attributes?.Id && attributes.Target) {
        if (mode === "External") {
          if (attributes.Target.trim()) externalRelIds.add(attributes.Id);
        } else {
          const target = attributes.Target.startsWith("/")
            ? normalizeZipPath(attributes.Target)
            : normalizeZipPath(`xl/${attributes.Target}`);
          if (target) relTargets.set(attributes.Id, target);
        }
      }
    }
  }

  const sharedEntry = entries.get("xl/sharedStrings.xml");
  const sharedStrings = sharedEntry ? parseSharedStrings(await readPart(sharedEntry), metrics) : [];
  const sharedStringBytes = new Int32Array(sharedStrings.length).fill(-2);
  function chargeSharedString(index: number, value: string): void {
    let cached = sharedStringBytes[index];
    if (cached === -2) {
      sharedStringBytes[index] = -1;
      return;
    }
    if (cached === -1) {
      if (expandedSize + value.length > MAX_UNCOMPRESSED_WORKBOOK_BYTES) {
        chargeExpandedSize(value.length);
      }
      cached = utf8ByteLength(value);
      sharedStringBytes[index] = cached;
    }
    if (cached > 0) chargeExpandedSize(cached);
  }

  const sheetDefs: { name: string; path: string }[] = [];
  let fallbackIndex = 1;
  for (const { attributes } of scanXmlElementsInternal(workbookXml, ["sheet"], true, metrics, {
    namespaceMode: "spreadsheetml",
    parentPaths: [["workbook", "sheets"]],
    rejectUnboundAttrs: ["name", "sheetId"],
  })) {
    if (fallbackIndex > MAX_ZIP_ENTRIES) {
      throw new RosterFileParseError("This Excel workbook contains too many worksheets.");
    }
    const name = attributes?.name?.trim() || `Sheet ${fallbackIndex}`;
    const relId =
      (attributes as InternalXmlAttributes | undefined)?.[REL_ID_SYMBOL] ?? attributes?.id ?? "";
    if (relsEntry) {
      if (!relId) throw malformedXmlError();
      if (!externalRelIds.has(relId)) {
        const target = relTargets.get(relId);
        if (!target || !entries.has(target)) throw malformedXmlError();
        sheetDefs.push({ name, path: target });
      }
    } else {
      const target = `xl/worksheets/sheet${fallbackIndex}.xml`;
      if (!entries.has(target)) throw malformedXmlError();
      sheetDefs.push({ name, path: target });
    }
    fallbackIndex += 1;
  }

  const sheets: ParsedRosterSheet[] = [];
  const seenSheetPaths = new Set<string>();
  for (const def of sheetDefs) {
    if (seenSheetPaths.has(def.path)) continue;
    seenSheetPaths.add(def.path);
    const sheetXml = await readPart(entries.get(def.path)!);
    const parsed = parseWorksheetXml(sheetXml, sharedStrings, chargeSharedString, metrics);
    sheets.push({
      name: def.name,
      rows: parsed.rows,
      columnCount: parsed.columnCount,
      truncated: parsed.truncated,
    });
  }

  const nonEmptyIndex = sheets.findIndex((s) => s.rows.length > 0);
  if (sheets.length === 0 || nonEmptyIndex < 0) {
    throw new RosterFileParseError("This Excel workbook has no student rows.");
  }

  const headerSheetIndex = sheets.findIndex((sheet, i) => detectRosterColumns(sheet, i).hasHeader);
  const sheetIndex = headerSheetIndex < 0 ? nonEmptyIndex : headerSheetIndex;
  const suggestedMapping = detectRosterColumns(sheets[sheetIndex], sheetIndex);
  return {
    fileName,
    format: "xlsx",
    sheets,
    suggestedMapping,
  };
}

function detectCsvDelimiter(text: string, preferTab: boolean): "," | ";" | "\t" {
  if (preferTab) return "\t";
  const sampleLines = text
    .slice(0, 65536)
    .split(/\r\n|\n|\r/)
    .filter((l) => l.trim().length > 0)
    .slice(0, 12);
  const candidates: ("," | ";" | "\t")[] = [",", "\t", ";"];
  let best: "," | ";" | "\t" = ",";
  let bestScore = -1;
  for (const delim of candidates) {
    let score = 0;
    for (const line of sampleLines) {
      const headers = line.split(delim, MAX_COLUMNS).map(normalizeHeader);
      if (
        headers.some((header) => ID_HEADERS.has(header)) &&
        (headers.some((header) => FULL_NAME_HEADERS.has(header)) ||
          (headers.some((header) => LAST_NAME_HEADERS.has(header)) &&
            headers.some((header) => FIRST_NAME_HEADERS.has(header))))
      )
        score += 20;
      let quoted = false;
      let separators = 0;
      for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (ch === '"') quoted = !quoted;
        else if (!quoted && ch === delim) separators += 1;
      }
      if (separators) score += 1 + Math.min(separators, 4) / 5;
    }
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return bestScore > 0 ? best : ",";
}

export function parseDelimitedText(
  text: string,
  delimiter: "," | ";" | "\t",
  keepBlankRows = false,
): { rows: string[][]; columnCount: number; truncated: boolean } {
  const input = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let columnCount = 0;
  let truncated = false;
  let currentRow: string[] = [];
  let cell = "";
  let inQuotes = false;

  const pushRow = () => {
    currentRow.push(cell);
    cell = "";
    if (keepBlankRows || currentRow.some((c) => c.trim().length > 0)) {
      if (rows.length >= MAX_STORED_SHEET_ROWS) {
        truncated = true;
        currentRow = [];
        return false;
      }
      if (currentRow.length > columnCount) columnCount = currentRow.length;
      rows.push(currentRow);
    }
    currentRow = [];
    return true;
  };

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell.trim() === "") {
      cell = "";
      inQuotes = true;
    } else if (ch === delimiter) {
      if (currentRow.length >= MAX_COLUMNS - 1) {
        throw new RosterFileParseError("Keep roster columns within the first 201 columns.");
      }
      currentRow.push(cell);
      cell = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && input[i + 1] === "\n") i += 1;
      if (!pushRow()) break;
    } else {
      cell += ch;
    }
  }

  if (inQuotes) throw new RosterFileParseError("This CSV file has an unclosed quoted field.");
  if (
    !truncated &&
    (cell.length > 0 || currentRow.length > 0 || (keepBlankRows && input.endsWith('"')))
  ) {
    pushRow();
  }

  return { rows, columnCount, truncated };
}

const ID_HEADERS = new Set([
  "studentid",
  "id",
  "idnumber",
  "idno",
  "idnum",
  "studentnumber",
  "studentno",
  "studentnum",
  "studentidnumber",
  "schoolid",
  "lrn",
  "usn",
  "matriculation",
  "matriculationno",
  "matriculationnumber",
  "originalstudentid",
]);

const FULL_NAME_HEADERS = new Set([
  "name",
  "fullname",
  "studentname",
  "completename",
  "student",
  "learnername",
]);

const LAST_NAME_HEADERS = new Set(["lastname", "surname", "familyname", "lname"]);
const FIRST_NAME_HEADERS = new Set(["firstname", "givenname", "fname"]);
const MIDDLE_NAME_HEADERS = new Set(["middlename", "middleinitial", "mi", "mname", "middle"]);
const SUFFIX_HEADERS = new Set(["suffix", "ext", "extension", "nameextension"]);
const EVIDENCE_HEADERS = new Set([
  "sourcenote",
  "evidence",
  "evidencereference",
  "exactidevidencereference",
  "source",
  "reference",
  "sourcereference",
]);

function normalizeHeader(cell: string): string {
  return cell.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function looksLikeStudentId(value: string): boolean {
  const trimmed = value.trim();
  return (
    readStudentId(trimmed) !== null ||
    (trimmed.length > 0 &&
      trimmed.length <= 40 &&
      /\d/.test(trimmed) &&
      /^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(trimmed))
  );
}

const looksLikeYear = (value: string) =>
  /^(?:(?:year\s*)?[1-6]|(?:[1-6](?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth)\s*(?:year|yr\.?))$/i.test(
    value,
  );
// Degree names and codes only: "BSEd-English", "BEEd", "AB English", "Bachelor of ...".
const looksLikeProgram = (value: string) =>
  /^(?:(?:[Bb]achelor|BACHELOR)\b.*|(?:(?:AB|BA|BS)|BS[A-Z][A-Za-z]{0,6}|B[A-Za-z]{1,5}E[Dd])(?:[\s.(/-].*)?)$/.test(
    value,
  );

/** The one free column whose every filled cell passes. Two candidates are a guess, so neither wins. */
function onlyColumnOf(
  sheet: ParsedRosterSheet,
  startRow: number,
  test: (value: string, column: number) => boolean,
): number {
  let found = -1;
  for (let column = 0; column < sheet.columnCount; column += 1) {
    let filled = false;
    let matches = true;
    for (let r = startRow; matches && r < sheet.rows.length; r += 1) {
      const value = (sheet.rows[r][column] ?? "").trim();
      if (!value) continue;
      filled = true;
      matches = test(value, column);
    }
    if (!filled || !matches) continue;
    if (found >= 0) return -1;
    found = column;
  }
  return found;
}

type StudentColumns = Omit<RosterColumnMapping, "programColumn" | "yearColumn">;

function withDetailColumns(sheet: ParsedRosterSheet, columns: StudentColumns): RosterColumnMapping {
  const headings = columns.hasHeader ? sheet.rows[columns.headerRowIndex] : null;
  const startRow = headings ? columns.headerRowIndex + 1 : 0;
  const firstStudentColumn = Math.min(columns.studentIdColumn, columns.fullNameColumn);
  const taken = new Set([
    columns.studentIdColumn,
    ...(columns.nameMode === "full"
      ? [columns.fullNameColumn]
      : [
          columns.lastNameColumn,
          columns.firstNameColumn,
          columns.middleNameColumn,
          columns.suffixColumn,
        ]),
    columns.evidenceColumn,
  ]);
  const find = (field: "program" | "year", test: (value: string, column: number) => boolean) => {
    const named = headings
      ? Array.from(headings, (cell) => studentCsvColumn(cell ?? "")).findIndex(
          (known, column) => known === field && !taken.has(column),
        )
      : -1;
    const column =
      named >= 0
        ? named
        : onlyColumnOf(sheet, startRow, (value, c) => !taken.has(c) && test(value, c));
    taken.add(column);
    return column;
  };
  return {
    ...columns,
    programColumn: find("program", looksLikeProgram),
    // Small numbers can also be sections, semesters or row numbers.
    yearColumn: find(
      "year",
      (value, column) =>
        looksLikeYear(value) &&
        (headings
          ? /year|yr|level|lvl/i.test(headings[column] ?? "")
          : column > firstStudentColumn),
    ),
  };
}

export function detectRosterColumns(sheet: ParsedRosterSheet, sheetIndex = 0): RosterColumnMapping {
  const scanLimit = Math.min(sheet.rows.length, 6);
  let bestRowIndex = -1;
  let bestScore = 0;
  let bestMatch = {
    studentIdColumn: -1,
    fullNameColumn: -1,
    lastNameColumn: -1,
    firstNameColumn: -1,
    middleNameColumn: -1,
    suffixColumn: -1,
    evidenceColumn: -1,
  };

  for (let r = 0; r < scanLimit; r += 1) {
    const row = sheet.rows[r];
    let studentIdColumn = -1;
    let fullNameColumn = -1;
    let lastNameColumn = -1;
    let firstNameColumn = -1;
    let middleNameColumn = -1;
    let suffixColumn = -1;
    let evidenceColumn = -1;

    for (let c = 0; c < row.length; c += 1) {
      const key = normalizeHeader(row[c] ?? "");
      if (!key) continue;
      if (studentIdColumn < 0 && ID_HEADERS.has(key)) studentIdColumn = c;
      else if (fullNameColumn < 0 && FULL_NAME_HEADERS.has(key)) fullNameColumn = c;
      else if (lastNameColumn < 0 && LAST_NAME_HEADERS.has(key)) lastNameColumn = c;
      else if (firstNameColumn < 0 && FIRST_NAME_HEADERS.has(key)) firstNameColumn = c;
      else if (middleNameColumn < 0 && MIDDLE_NAME_HEADERS.has(key)) middleNameColumn = c;
      else if (suffixColumn < 0 && SUFFIX_HEADERS.has(key)) suffixColumn = c;
      else if (evidenceColumn < 0 && EVIDENCE_HEADERS.has(key)) evidenceColumn = c;
    }

    const score =
      (studentIdColumn >= 0 ? 3 : 0) +
      (fullNameColumn >= 0 ? 3 : 0) +
      (lastNameColumn >= 0 && firstNameColumn >= 0 ? 4 : 0) +
      (middleNameColumn >= 0 ? 1 : 0) +
      (evidenceColumn >= 0 ? 1 : 0);

    if (score > bestScore && score >= 3) {
      bestScore = score;
      bestRowIndex = r;
      bestMatch = {
        studentIdColumn,
        fullNameColumn,
        lastNameColumn,
        firstNameColumn,
        middleNameColumn,
        suffixColumn,
        evidenceColumn,
      };
    }
  }

  if (bestRowIndex >= 0) {
    const useSplit =
      bestMatch.fullNameColumn < 0 &&
      bestMatch.lastNameColumn >= 0 &&
      bestMatch.firstNameColumn >= 0;
    const headings = sheet.rows[bestRowIndex];
    // A column headed Program or Year is never a stand-in for the ID or name.
    const standIn = (column: number) =>
      column < sheet.columnCount && !studentCsvColumn(headings[column] ?? "") ? column : -1;
    const idColumn =
      bestMatch.studentIdColumn >= 0
        ? bestMatch.studentIdColumn
        : standIn(bestMatch.fullNameColumn === 0 ? 1 : 0);
    const nameColumn =
      bestMatch.fullNameColumn >= 0 ? bestMatch.fullNameColumn : standIn(idColumn === 0 ? 1 : 0);

    return withDetailColumns(sheet, {
      sheetIndex,
      hasHeader: true,
      headerRowIndex: bestRowIndex,
      studentIdColumn: idColumn,
      nameMode: useSplit ? "split" : "full",
      fullNameColumn: nameColumn,
      lastNameColumn: bestMatch.lastNameColumn,
      firstNameColumn: bestMatch.firstNameColumn,
      middleNameColumn: bestMatch.middleNameColumn,
      suffixColumn: bestMatch.suffixColumn,
      evidenceColumn: bestMatch.evidenceColumn,
    });
  }

  // No heading was recognized: read the cells below the first row to tell the columns apart.
  const cell = (row: string[], column: number) => (row[column] ?? "").trim();
  const sample = sheet.rows.slice(0, 6);
  const body = sample.length > 1 ? sample.slice(1) : sample;
  const countIn = (rows: string[][], column: number, test: (value: string) => boolean) =>
    rows.filter((row) => test(cell(row, column))).length;
  let idCol = -1;
  let mostIds = 0;
  for (let c = 0; c < sheet.columnCount; c += 1) {
    const ids = countIn(body, c, (value) => readStudentId(value) !== null);
    if (ids > mostIds) {
      idCol = c;
      mostIds = ids;
    }
  }
  if (idCol < 0) {
    const col0Ids = countIn(sample, 0, looksLikeStudentId);
    const col1Ids = countIn(sample, 1, looksLikeStudentId);
    idCol = col1Ids > col0Ids ? 1 : col0Ids === 0 && sheet.columnCount === 1 ? -1 : 0;
  }
  const looksLikeName = (value: string) => /\p{L}{2}/u.test(value) && !looksLikeProgram(value);
  const nextToId = idCol === 0 ? (sheet.columnCount > 1 ? 1 : -1) : 0;
  let nameCol = nextToId;
  if (nextToId >= 0 && !countIn(body, nextToId, looksLikeName)) {
    nameCol = Array.from({ length: sheet.columnCount }, (_, c) => c).findIndex(
      (c) => c !== idCol && countIn(body, c, looksLikeName) > 0,
    );
    if (nameCol < 0 && !countIn(body, nextToId, looksLikeProgram)) nameCol = nextToId;
  }

  const columns: StudentColumns = {
    sheetIndex,
    hasHeader: false,
    headerRowIndex: 0,
    studentIdColumn: idCol,
    nameMode: "full",
    fullNameColumn: nameCol,
    lastNameColumn: -1,
    firstNameColumn: -1,
    middleNameColumn: -1,
    suffixColumn: -1,
    evidenceColumn: -1,
  };
  // Unfamiliar headings give themselves away when only the first row breaks a program or year column.
  // A first row with digits in its ID may be a real student, so it always stays.
  const first = sheet.rows[0] ?? [];
  if (sheet.rows.length > 1 && idCol >= 0 && cell(first, idCol) && !/\d/.test(cell(first, idCol))) {
    const free = (c: number) => c !== idCol && c !== nameCol;
    const headed = [looksLikeProgram, looksLikeYear].some((test) => {
      const column = onlyColumnOf(sheet, 1, (value, c) => free(c) && test(value));
      return column >= 0 && cell(first, column) !== "" && !test(cell(first, column));
    });
    if (headed) return withDetailColumns(sheet, { ...columns, hasHeader: true });
  }
  return withDetailColumns(sheet, columns);
}

function cleanDisplayText(raw: string): string {
  return raw
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildSplitName(last: string, first: string, middle: string, suffix: string): string {
  const parts = [first, middle, suffix].filter(Boolean).join(" ");
  if (last && parts) return `${last}, ${parts}`;
  return last || parts;
}

export function mapRosterSheetRows(
  sheet: ParsedRosterSheet,
  mapping: RosterColumnMapping,
  defaultEvidence = "",
): MappedRosterResult {
  const startIndex = mapping.hasHeader ? mapping.headerRowIndex + 1 : 0;
  const trimmedDefault = cleanDisplayText(defaultEvidence);
  const rows: MappedRosterRow[] = [];
  let skippedBlankRows = 0;
  let totalDataRows = 0;

  for (let i = startIndex; i < sheet.rows.length; i += 1) {
    const cells = sheet.rows[i];
    const studentId =
      mapping.studentIdColumn >= 0 ? (cells[mapping.studentIdColumn] ?? "").trim() : "";
    let name = "";
    if (mapping.nameMode === "split") {
      const last =
        mapping.lastNameColumn >= 0 ? cleanDisplayText(cells[mapping.lastNameColumn] ?? "") : "";
      const first =
        mapping.firstNameColumn >= 0 ? cleanDisplayText(cells[mapping.firstNameColumn] ?? "") : "";
      const middle =
        mapping.middleNameColumn >= 0
          ? cleanDisplayText(cells[mapping.middleNameColumn] ?? "")
          : "";
      const suffix =
        mapping.suffixColumn >= 0 ? cleanDisplayText(cells[mapping.suffixColumn] ?? "") : "";
      name = buildSplitName(last, first, middle, suffix);
    } else {
      name =
        mapping.fullNameColumn >= 0 ? cleanDisplayText(cells[mapping.fullNameColumn] ?? "") : "";
    }
    const detail = (column: number) =>
      column >= 0 ? cleanDisplayText(cells[column] ?? "") : undefined;
    const rowEvidence =
      mapping.evidenceColumn >= 0 ? cleanDisplayText(cells[mapping.evidenceColumn] ?? "") : "";
    if (!studentId && !name) {
      skippedBlankRows += 1;
      continue;
    }
    totalDataRows += 1;
    if (rows.length < MAX_ROSTER_PREVIEW_ROWS) {
      rows.push({
        sourceLine: i + 1,
        studentId,
        name,
        program: detail(mapping.programColumn),
        year: detail(mapping.yearColumn),
        evidence: (rowEvidence || trimmedDefault).slice(0, 200),
      });
    }
  }

  return {
    rows,
    skippedBlankRows,
    exceedsLimit: sheet.truncated || totalDataRows > MAX_ROSTER_PREVIEW_ROWS,
    totalDataRows,
  };
}

export async function parseRosterFileBytes(
  bytes: Uint8Array,
  fileName: string,
  metrics?: XmlScanMetrics,
): Promise<ParsedRosterWorkbook> {
  if (bytes.byteLength === 0) {
    throw new RosterFileParseError("The selected file is empty.");
  }
  if (bytes.byteLength > MAX_ROSTER_FILE_BYTES) {
    throw new RosterFileParseError(
      "This file is larger than the 10 MB upload limit. Split the list into smaller files and try again.",
    );
  }
  if (hasMagic(bytes, OLE2_MAGIC)) {
    throw new RosterFileParseError(
      "Legacy .xls (Excel 97–2003) files cannot be read directly. In Excel, choose File → Save As → Excel Workbook (.xlsx) or CSV (.csv), then upload again.",
    );
  }

  const lowerName = fileName.trim().toLowerCase();
  const isXlsx = lowerName.endsWith(".xlsx") || isZipSignature(bytes);
  if (isXlsx) {
    if (!isZipSignature(bytes)) {
      throw new RosterFileParseError(
        "This file does not appear to be a valid .xlsx workbook. Re-save it as Excel Workbook (.xlsx) or CSV (.csv).",
      );
    }
    return parseXlsxWorkbook(bytes, fileName, metrics);
  }

  if (lowerName.endsWith(".xls")) {
    throw new RosterFileParseError(
      "Legacy .xls files are not supported directly. Save as Excel Workbook (.xlsx) or CSV (.csv), then upload again.",
    );
  }

  // Reject arbitrary binary files masquerading as CSV/TSV.
  if (bytes.includes(0)) {
    throw new RosterFileParseError(
      "This file does not look like a CSV or Excel (.xlsx) spreadsheet.",
    );
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new RosterFileParseError("Save the CSV file as UTF-8 and upload it again.");
  }

  return parseRosterText(text, fileName, lowerName.endsWith(".tsv") ? "tsv" : "csv");
}

function parseRosterText(
  text: string,
  fileName: string,
  format: "csv" | "tsv",
): ParsedRosterWorkbook {
  const parsed = parseDelimitedText(text, detectCsvDelimiter(text, format === "tsv"));
  if (parsed.rows.length === 0) {
    throw new RosterFileParseError("This CSV file has no student rows.");
  }

  const sheet: ParsedRosterSheet = {
    name: format === "tsv" ? "TSV" : "CSV",
    rows: parsed.rows,
    columnCount: parsed.columnCount,
    truncated: parsed.truncated,
  };
  return {
    fileName,
    format,
    sheets: [sheet],
    suggestedMapping: detectRosterColumns(sheet, 0),
  };
}

/** Cells copied from a spreadsheet. Without headings they follow ID, name, program, year. */
export function parseRosterPaste(text: string): ParsedRosterWorkbook {
  if (text.length > 4 * 1024 * 1024) {
    throw new RosterFileParseError("Paste a shorter list, or choose a file instead.");
  }
  let book: ParsedRosterWorkbook;
  try {
    book = parseRosterText(text, "", text.includes("\t") ? "tsv" : "csv");
  } catch (error) {
    if (error instanceof RosterFileParseError && /unclosed quoted/.test(error.message)) {
      throw new RosterFileParseError('Close the quotation mark (") in the pasted list.');
    }
    throw error;
  }
  const mapping = book.suggestedMapping;
  if (!mapping.hasHeader && mapping.studentIdColumn === 0 && mapping.fullNameColumn === 1) {
    const inOrder = (column: number, other: number) =>
      column < book.sheets[0].columnCount && column !== other ? column : -1;
    if (mapping.programColumn < 0) mapping.programColumn = inOrder(2, mapping.yearColumn);
    if (mapping.yearColumn < 0) mapping.yearColumn = inOrder(3, mapping.programColumn);
  }
  return book;
}

export function buildRosterCsvTemplate(details = false): string {
  return (
    details
      ? [
          "Student ID,Name,Program,Year",
          `${STUDENT_ID_EXAMPLE},"Dela Cruz, Juan",BSEd-English,3`,
          '23-1-00242,"Santos, Maria",BEEd,1',
        ]
      : [
          "student_id,name,source_note",
          `${STUDENT_ID_EXAMPLE},"Dela Cruz, Juan",Registrar Enrollment List AY 2026-2027`,
          '23-1-00242,"Santos, Maria",Registrar Enrollment List AY 2026-2027',
        ]
  ).join("\r\n");
}
