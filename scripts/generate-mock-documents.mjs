/**
 * scripts/generate-mock-documents.mjs
 *
 * Standalone, zero-dependency PDF 1.4 document generator for FTE SSC Student Portal.
 * Generates visibly fictional, deterministic sample PDF files for document IDs
 * referenced in domain fixtures and publications.
 */

import fs from "fs";
import path from "path";
import { stripTypeScriptTypes } from "node:module";
import { inventory as withheldAssets } from "./assert-no-withheld-documents.mjs";

// Do not recreate withheld paths or publish replacement bytes through this tool.
// Any restoration needs a separate content review and inventory change.
if (withheldAssets.files.length > 0) {
  throw new Error("Fixture PDF generation is disabled while reviewed documents are withheld.");
}

// --- 1. Load domain fixtures via in-memory dynamic module loading ---

const rootDir = process.cwd();
// Resolve the fixture dependency graph, including source aliases, without
// writing transpiled modules or replacing real application data.
const moduleUris = new Map();
const visiting = new Set();
function fixtureModuleUri(filePath) {
  if (moduleUris.has(filePath)) return moduleUris.get(filePath);
  if (visiting.has(filePath)) throw new Error(`Circular fixture import: ${filePath}`);
  visiting.add(filePath);
  const source = stripTypeScriptTypes(fs.readFileSync(filePath, "utf8"));
  const resolved = source.replace(/from (["'])([^"']+)\1/g, (match, quote, specifier) => {
    if (!specifier.startsWith(".") && !specifier.startsWith("@/")) {
      throw new Error(`Unsupported fixture import: ${specifier}`);
    }
    const target = specifier.startsWith("@/")
      ? path.join(rootDir, "src", specifier.slice(2))
      : path.resolve(path.dirname(filePath), specifier);
    return `from "${fixtureModuleUri(`${target}.ts`)}"`;
  });
  const uri = `data:text/javascript;base64,${Buffer.from(resolved).toString("base64")}`;
  visiting.delete(filePath);
  moduleUris.set(filePath, uri);
  return uri;
}
const fixture = await import(fixtureModuleUri(path.join(rootDir, "src/domain/fixture.ts")));
const pbf = await import(fixtureModuleUri(path.join(rootDir, "src/domain/public-board-fixture.ts")));

// --- 1b. Fixture version contract (M3 data-layer seam) ---
// Regenerating PDFs against a mismatched fixture must fail loudly instead of
// shipping stale documents. Bump EXPECTED_FIXTURE_VERSION together with
// FIXTURE_VERSION in src/domain/fixture.ts.
const EXPECTED_FIXTURE_VERSION = "2026.09.1";
if (fixture.FIXTURE_VERSION !== EXPECTED_FIXTURE_VERSION) {
  throw new Error(
    `Fixture version mismatch: generator expects ${EXPECTED_FIXTURE_VERSION} but fixture reports ${fixture.FIXTURE_VERSION}. Bump both together or regenerate intent first.`,
  );
}

// --- 2. Low-level Zero-Dependency PDF 1.4 Builder ---

const CHAR_WIDTHS_HELVETICA = {
  " ": 278, "!": 278, "\"": 355, "#": 556, "$": 556, "%": 889, "&": 667, "'": 191, "(": 333, ")": 333,
  "*": 389, "+": 584, ",": 278, "-": 333, ".": 278, "/": 278,
  "0": 556, "1": 556, "2": 556, "3": 556, "4": 556, "5": 556, "6": 556, "7": 556, "8": 556, "9": 556,
  ":": 278, ";": 278, "<": 584, "=": 584, ">": 584, "?": 556, "@": 1015,
  "A": 667, "B": 667, "C": 722, "D": 722, "E": 667, "F": 611, "G": 778, "H": 722, "I": 278, "J": 500,
  "K": 667, "L": 556, "M": 833, "N": 722, "O": 778, "P": 667, "Q": 778, "R": 722, "S": 667, "T": 611,
  "U": 722, "V": 667, "W": 944, "X": 667, "Y": 667, "Z": 611,
  "[": 278, "\\": 278, "]": 278, "^": 469, "_": 556, "`": 222,
  "a": 556, "b": 556, "c": 500, "d": 556, "e": 556, "f": 278, "g": 556, "h": 556, "i": 222, "j": 222,
  "k": 500, "l": 222, "m": 833, "n": 556, "o": 556, "p": 556, "q": 556, "r": 333, "s": 500, "t": 278,
  "u": 556, "v": 500, "w": 722, "x": 500, "y": 500, "z": 500,
  "{": 334, "|": 260, "}": 334, "~": 584
};

function getTextWidth(text, fontSize, isBold = false) {
  let width = 0;
  const factor = isBold ? 1.06 : 1.0;
  for (const ch of String(text)) {
    const w = CHAR_WIDTHS_HELVETICA[ch] || 556;
    width += (w / 1000) * fontSize * factor;
  }
  return width;
}

function wrapText(text, maxWidth, fontSize, isBold = false) {
  if (!text) return [];
  const words = String(text).split(/\s+/);
  const lines = [];
  let currentLine = "";

  for (const word of words) {
    const candidate = currentLine ? `${currentLine} ${word}` : word;
    if (getTextWidth(candidate, fontSize, isBold) <= maxWidth) {
      currentLine = candidate;
    } else {
      if (currentLine) lines.push(currentLine);
      currentLine = word;
    }
  }
  if (currentLine) lines.push(currentLine);
  return lines;
}

function escapePdfText(str) {
  return String(str ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/–/g, "-")
    .replace(/—/g, "--")
    .replace(/₱/g, "PHP ")
    .replace(/·/g, "*")
    .replace(/•/g, "*")
    .replace(/[^\x20-\x7E]/g, " ");
}

class PdfPage {
  constructor(pageNumber, totalPages, docMeta) {
    this.pageNumber = pageNumber;
    this.totalPages = totalPages;
    this.docMeta = docMeta;
    this.ops = [];
    this.currentY = 744;
  }

  raw(op) {
    this.ops.push(op);
  }

  setFillColor(r, g, b) {
    this.ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`);
  }

  setStrokeColor(r, g, b) {
    this.ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG`);
  }

  setLineWidth(w) {
    this.ops.push(`${w.toFixed(2)} w`);
  }

  drawRect(x, y, w, h, fill = true, stroke = true) {
    this.ops.push(`${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`);
    if (fill && stroke) this.ops.push("B");
    else if (fill) this.ops.push("f");
    else if (stroke) this.ops.push("S");
  }

  drawLine(x1, y1, x2, y2) {
    this.ops.push(`${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
  }

  drawText(text, x, y, options = {}) {
    const font = options.bold ? "/F2" : options.italic ? "/F3" : "/F1";
    const size = options.size || 10;
    const escaped = escapePdfText(text);

    if (options.color) {
      this.setFillColor(...options.color);
    }
    this.ops.push(`BT ${font} ${size.toFixed(2)} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${escaped}) Tj ET`);
  }

  drawTextRight(text, rightX, y, options = {}) {
    const size = options.size || 10;
    const isBold = Boolean(options.bold);
    const width = getTextWidth(text, size, isBold);
    this.drawText(text, rightX - width, y, options);
  }

  drawOfficialHeader(eyebrow) {
    const leftX = 48;
    const rightX = 564;
    const topY = 746;

    this.drawText("REPUBLIC OF THE PHILIPPINES · VISAYAS STATE UNIVERSITY · BAYBAY CITY, LEYTE", leftX, topY, {
      bold: true,
      size: 7.5,
      color: [0.35, 0.4, 0.48],
    });

    this.drawText("FACULTY OF TEACHER EDUCATION — SUPREME STUDENT COUNCIL", leftX, topY - 14, {
      bold: true,
      size: 11,
      color: [0.039, 0.145, 0.251],
    });

    this.drawText("FTE SSC STUDENT PORTAL", leftX, topY - 26, {
      bold: true,
      size: 8.5,
      color: [0.0, 0.353, 0.831],
    });

    if (eyebrow) {
      this.drawTextRight(`[ ${eyebrow.toUpperCase()} ]`, rightX, topY - 26, {
        bold: true,
        size: 8,
        color: [0.0, 0.353, 0.831],
      });
    }

    this.setLineWidth(1.5);
    this.setStrokeColor(0.039, 0.145, 0.251);
    this.drawLine(leftX, topY - 33, rightX, topY - 33);
    this.setLineWidth(0.5);
    this.setStrokeColor(0.0, 0.353, 0.831);
    this.drawLine(leftX, topY - 36, rightX, topY - 36);

    this.drawText("SAMPLE - FICTIONAL DATA - NOT AN OFFICIAL RECORD", leftX, topY - 49, {
      bold: true, size: 10, color: [0.65, 0.12, 0.12],
    });
    this.currentY = topY - 67;
  }

  drawTitleBlock(title, id, status, date, termLabel) {
    const leftX = 48;
    const rightX = 564;
    const width = rightX - leftX;

    const titleLines = wrapText(title, width - 10, 14, true);
    for (const line of titleLines) {
      this.drawText(line, leftX, this.currentY, {
        bold: true,
        size: 14,
        color: [0.039, 0.145, 0.251],
      });
      this.currentY -= 17;
    }

    this.currentY -= 4;

    const cardHeight = 36;
    this.setFillColor(0.945, 0.965, 0.985);
    this.setStrokeColor(0.82, 0.86, 0.9);
    this.setLineWidth(0.75);
    this.drawRect(leftX, this.currentY - cardHeight, width, cardHeight, true, true);

    const colWidth = width / 4;
    const metaY = this.currentY - 14;
    const valY = this.currentY - 27;

    this.drawText("DOCUMENT ID", leftX + 8, metaY, { bold: true, size: 6.5, color: [0.38, 0.44, 0.52] });
    this.drawText(id, leftX + 8, valY, { bold: true, size: 9, color: [0.039, 0.145, 0.251] });

    this.drawText("STATUS", leftX + colWidth + 8, metaY, { bold: true, size: 6.5, color: [0.38, 0.44, 0.52] });
    this.drawText("Sample only", leftX + colWidth + 8, valY, {
      bold: true,
      size: 9,
      color: status === "Archived" ? [0.4, 0.45, 0.5] : [0.05, 0.42, 0.2],
    });

    this.drawText("EFFECTIVE DATE", leftX + colWidth * 2 + 8, metaY, { bold: true, size: 6.5, color: [0.38, 0.44, 0.52] });
    this.drawText(date, leftX + colWidth * 2 + 8, valY, { bold: true, size: 9, color: [0.15, 0.2, 0.25] });

    this.drawText("TERM / COUNCIL", leftX + colWidth * 3 + 8, metaY, { bold: true, size: 6.5, color: [0.38, 0.44, 0.52] });
    this.drawText(termLabel || "AY 2026-2027", leftX + colWidth * 3 + 8, valY, { bold: true, size: 8.5, color: [0.0, 0.353, 0.831] });

    this.currentY -= cardHeight + 14;
  }

  drawSectionHeading(title) {
    const leftX = 48;
    this.drawText(title.toUpperCase(), leftX, this.currentY, {
      bold: true,
      size: 10,
      color: [0.039, 0.145, 0.251],
    });
    this.setLineWidth(0.75);
    this.setStrokeColor(0.82, 0.86, 0.9);
    this.drawLine(leftX, this.currentY - 4, 564, this.currentY - 4);
    this.currentY -= 16;
  }

  drawTable({ headers, rows, colWidths, alignments }) {
    const leftX = 48;
    const rowHeight = 18;
    const headerHeight = 20;
    const tableWidth = colWidths.reduce((a, b) => a + b, 0);

    this.setFillColor(0.92, 0.945, 0.975);
    this.setStrokeColor(0.8, 0.84, 0.89);
    this.setLineWidth(0.75);
    this.drawRect(leftX, this.currentY - headerHeight, tableWidth, headerHeight, true, true);

    let curX = leftX;
    for (let i = 0; i < headers.length; i++) {
      const align = alignments ? alignments[i] : "left";
      const w = colWidths[i];
      if (align === "right") {
        this.drawTextRight(headers[i], curX + w - 6, this.currentY - 14, { bold: true, size: 7.5, color: [0.039, 0.145, 0.251] });
      } else {
        this.drawText(headers[i], curX + 6, this.currentY - 14, { bold: true, size: 7.5, color: [0.039, 0.145, 0.251] });
      }
      curX += w;
    }
    this.currentY -= headerHeight;

    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      const isEven = r % 2 === 1;
      if (isEven) {
        this.setFillColor(0.975, 0.985, 0.995);
        this.drawRect(leftX, this.currentY - rowHeight, tableWidth, rowHeight, true, false);
      }
      this.setStrokeColor(0.88, 0.91, 0.94);
      this.setLineWidth(0.5);
      this.drawLine(leftX, this.currentY - rowHeight, leftX + tableWidth, this.currentY - rowHeight);

      let rowX = leftX;
      for (let c = 0; c < row.length; c++) {
        const align = alignments ? alignments[c] : "left";
        const w = colWidths[c];
        const val = String(row[c]);
        if (align === "right") {
          this.drawTextRight(val, rowX + w - 6, this.currentY - 12, { size: 8, color: [0.12, 0.15, 0.2] });
        } else {
          this.drawText(val, rowX + 6, this.currentY - 12, { size: 8, color: [0.12, 0.15, 0.2] });
        }
        rowX += w;
      }
      this.currentY -= rowHeight;
    }
    this.currentY -= 10;
  }

  drawKeyValues(pairs, columns = 2) {
    const leftX = 48;
    const rightX = 564;
    const totalW = rightX - leftX;
    const colW = totalW / columns;
    const startY = this.currentY;

    for (let i = 0; i < pairs.length; i++) {
      const colIndex = i % columns;
      const rowIndex = Math.floor(i / columns);
      const x = leftX + colIndex * colW;
      const y = startY - rowIndex * 26;

      const [label, val] = pairs[i];
      this.drawText(label.toUpperCase(), x, y, { bold: true, size: 6.5, color: [0.38, 0.44, 0.52] });
      this.drawText(val, x, y - 11, { bold: true, size: 8.5, color: [0.1, 0.13, 0.18] });
    }

    const numRows = Math.ceil(pairs.length / columns);
    this.currentY = startY - numRows * 26 - 8;
  }

  drawParagraph(text, options = {}) {
    const leftX = 48;
    const maxWidth = 516;
    const size = options.size || 9;
    const isBold = Boolean(options.bold);
    const isItalic = Boolean(options.italic);
    const color = options.color || [0.15, 0.18, 0.22];
    const lineHeight = size * 1.35;

    const lines = wrapText(text, maxWidth, size, isBold);
    for (const line of lines) {
      this.drawText(line, leftX, this.currentY, {
        bold: isBold,
        italic: isItalic,
        size,
        color,
      });
      this.currentY -= lineHeight;
    }
    this.currentY -= options.spacingAfter ?? 6;
  }

  drawCalloutBox(title, text) {
    const leftX = 48;
    const width = 516;
    const lines = wrapText(text, width - 24, 8.5, false);
    const boxHeight = 22 + lines.length * 12;

    this.setFillColor(0.95, 0.97, 0.99);
    this.setStrokeColor(0.8, 0.85, 0.92);
    this.setLineWidth(0.75);
    this.drawRect(leftX, this.currentY - boxHeight, width, boxHeight, true, true);

    this.setFillColor(0.0, 0.353, 0.831);
    this.drawRect(leftX, this.currentY - boxHeight, 3.5, boxHeight, true, false);

    this.drawText(title.toUpperCase(), leftX + 12, this.currentY - 13, {
      bold: true,
      size: 7.5,
      color: [0.0, 0.353, 0.831],
    });

    let textY = this.currentY - 26;
    for (const line of lines) {
      this.drawText(line, leftX + 12, textY, {
        size: 8.5,
        color: [0.18, 0.22, 0.28],
      });
      textY -= 12;
    }

    this.currentY -= boxHeight + 10;
  }

  drawSignatures() {
    // Generated examples never attribute approval to an individual.
    this.currentY = Math.max(this.currentY, 130);
    this.drawCalloutBox("No official approval or signatures", "Fictional sample for software testing only. This document does not certify payments, attendance, approvals, or institutional decisions.");
  }

  drawOfficialFooter() {
    const leftX = 48;
    const rightX = 564;
    const footerY = 38;

    this.setLineWidth(0.5);
    this.setStrokeColor(0.82, 0.86, 0.9);
    this.drawLine(leftX, footerY + 12, rightX, footerY + 12);

    const pubId = this.docMeta.pubId || "PUB-2026-2027-01";
    this.drawText(`Publication ID: ${pubId}`, leftX, footerY, {
      bold: true,
      size: 7,
      color: [0.38, 0.44, 0.52],
    });

    const pageStr = `Page ${this.pageNumber} of ${this.totalPages}`;
    const midX = (leftX + rightX) / 2;
    this.drawText(pageStr, midX - getTextWidth(pageStr, 7) / 2, footerY, {
      size: 7,
      color: [0.38, 0.44, 0.52],
    });

    this.drawTextRight("SAMPLE ONLY - NOT VALID AS EVIDENCE", rightX, footerY, {
      italic: true,
      size: 7,
      color: [0.45, 0.5, 0.56],
    });
  }

  compileStream() {
    this.drawOfficialFooter();
    return this.ops.join("\n");
  }
}

function assemblePdf(pages) {
  const objects = [];
  function addObject(content) {
    objects.push(content);
    return objects.length;
  }

  const catalogObjNum = 1;
  const pagesObjNum = 2;
  const fontRegularNum = 3;
  const fontBoldNum = 4;
  const fontObliqueNum = 5;

  objects.push("");
  objects.push("");
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>");

  const pageObjNums = [];

  for (const page of pages) {
    const streamContent = page.compileStream();
    const streamLength = Buffer.byteLength(streamContent, "utf8");
    const streamObjNum = addObject(`<< /Length ${streamLength} >>\nstream\n${streamContent}\nendstream`);
    const pageObjNum = addObject(
      `<< /Type /Page /Parent ${pagesObjNum} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontRegularNum} 0 R /F2 ${fontBoldNum} 0 R /F3 ${fontObliqueNum} 0 R >> /ProcSet [/PDF /Text /ImageB /ImageC /ImageI] >> /Contents ${streamObjNum} 0 R >>`,
    );
    pageObjNums.push(pageObjNum);
  }

  objects[0] = `<< /Type /Catalog /Pages ${pagesObjNum} 0 R >>`;
  objects[1] = `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${pageObjNums.length} >>`;

  let out = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offsets = [];

  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(out, "utf8"));
    out += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(out, "utf8");
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 0; i < objects.length; i++) {
    const offStr = String(offsets[i]).padStart(10, "0");
    out += `${offStr} 00000 n \n`;
  }

  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogObjNum} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(out, "utf8");
}

// --- 3. Domain Context Helpers ---

function formatMoney(cents) {
  if (cents === null || cents === undefined) return "PHP 0.00";
  return `PHP ${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fixtureDate(value, referenceDate) {
  if (/\b\d{4}\b/.test(value)) return value;
  const year = referenceDate.match(/\b(\d{4})\b/)?.[1];
  if (!year) throw new Error(`Missing fixture calendar year for ${value}`);
  return `${value} ${year}`;
}

function getTermForPublication(pubId) {
  if (pubId === "PUB-2025-2026-SECOND-01") {
    return { name: "Second Semester", academicYear: "AY 2025-2026", termLabel: "AY 2025-2026 · Second Semester" };
  }
  if (pubId === "PUB-2025-2026-MIDYEAR-01") {
    return { name: "Midyear Term", academicYear: "AY 2025-2026", termLabel: "AY 2025-2026 · Midyear Term" };
  }
  return { name: "First Semester", academicYear: "AY 2026-2027", termLabel: "AY 2026-2027 · First Semester" };
}

const projectCatalog = new Map();
for (const pub of pbf.PUBLIC_BOARD_FIXTURE.publications) {
  for (const p of pub.projects) {
    projectCatalog.set(p.id, { ...p, pubId: pub.id });
    if (p.details?.linkedReceipt) {
      projectCatalog.set(`receipt:${p.details.linkedReceipt}`, { ...p, pubId: pub.id });
    }
  }
}

const expenseCatalog = new Map();
for (const pub of pbf.PUBLIC_BOARD_FIXTURE.publications) {
  for (const e of pub.expenses) {
    expenseCatalog.set(e.receipt, { ...e, pubId: pub.id });
  }
}

// --- 4. Specialized Document Builders ---

function buildReceiptPdf(docMeta) {
  const page = new PdfPage(1, 1, docMeta);
  const term = getTermForPublication(docMeta.pubId);
  const expense = expenseCatalog.get(docMeta.id) || {
    receipt: docMeta.id,
    description: docMeta.title || "Official disbursement transaction",
    category: docMeta.category || "Operations",
    amountCents: docMeta.amountCents || 100000,
    transacted: docMeta.transacted || "01 Aug",
    posted: docMeta.posted || "03 Aug",
    status: docMeta.status || "Approved",
  };

  const amountFormatted = formatMoney(expense.amountCents);
  const linkedProj = projectCatalog.get(`receipt:${expense.receipt}`);

  page.drawOfficialHeader("OFFICIAL DISBURSEMENT RECEIPT & VOUCHER");
  page.drawTitleBlock(
    `Official Receipt Voucher: ${expense.receipt}`,
    expense.receipt,
    "Sample only",
    fixtureDate(expense.posted, docMeta.date),
    term.termLabel,
  );

  page.drawSectionHeading("Transaction Voucher Particulars");
  page.drawKeyValues([
    ["Receipt Voucher Ref", expense.receipt],
    ["Disbursement Status", "Fictional sample"],
    ["Expense Category", expense.category],
    ["Approved Amount", amountFormatted],
    ["Transaction Date", fixtureDate(expense.transacted, docMeta.date)],
    ["Posting Date", fixtureDate(expense.posted, docMeta.date)],
    ["Funding Ledger", `${term.name} Fund Pool`],
    ["Associated Project", linkedProj ? linkedProj.title || linkedProj.name : "Council Operations"],
  ], 2);

  page.drawSectionHeading("Itemized Description & Justification");
  page.drawParagraph(
    `This fictional example illustrates ${amountFormatted} for "${expense.description}". It does not prove that any goods, services, or payment were received.`,
    { bold: false, size: 8.5 },
  );

  const half = Math.floor(expense.amountCents / 2);
  page.drawTable({
    headers: ["Item No.", "Particulars / Description", "Qty", "Unit", "Unit Price", "Total (PHP)"],
    colWidths: [45, 235, 36, 40, 75, 85],
    alignments: ["left", "left", "right", "left", "right", "right"],
    rows: [
      ["1", `${expense.description} - Primary procurement lot`, "1", "Lot", formatMoney(half), formatMoney(half)],
      ["2", `Supporting materials, logistics, and documentation supply`, "1", "Lot", formatMoney(expense.amountCents - half), formatMoney(expense.amountCents - half)],
      ["TOTAL", "Total Liquidated and Posted to Public Ledger", "", "", "", amountFormatted],
    ],
  });

  page.drawCalloutBox(
    "Sample data provenance",
    `Generated from software fixtures for publication ${docMeta.pubId}. No vendor invoice, payment confirmation, or audit was verified by this generator.`,
  );

  page.drawSignatures();
  return [page];
}

function buildLiquidationPdf(docMeta) {
  const page = new PdfPage(1, 1, docMeta);
  const term = getTermForPublication(docMeta.pubId);

  const receiptKey = docMeta.id.replace("LIQ-", "OR-");
  const expense = expenseCatalog.get(receiptKey) || {
    amountCents: 1245000,
    description: docMeta.title,
    transacted: "05 Aug",
    posted: "07 Aug",
  };

  const amountFormatted = formatMoney(expense.amountCents);
  const linkedProj = projectCatalog.get(`receipt:${receiptKey}`) || {
    title: docMeta.title,
    details: { owner: "Learning Facilities Committee" },
  };

  page.drawOfficialHeader("OFFICIAL DISBURSEMENT LIQUIDATION REPORT");
  page.drawTitleBlock(
    docMeta.title,
    docMeta.id,
    docMeta.status || "Published",
    docMeta.date,
    term.termLabel,
  );

  page.drawSectionHeading("Liquidation Summary");
  page.drawKeyValues([
    ["Liquidation Report ID", docMeta.id],
    ["Covered Expense", expense.description],
    ["Supporting Receipt Ref", receiptKey],
    ["Liquidated Total", amountFormatted],
    ["Managing Committee", linkedProj.details?.owner || "Standing Committee"],
    ["Liquidation Status", "Sample / not verified"],
  ], 2);

  page.drawSectionHeading("Disbursement Settlement Schedule");
  const item1 = Math.round(expense.amountCents * 0.65);
  const item2 = expense.amountCents - item1;

  page.drawTable({
    headers: ["Ref Code", "Expense Particulars", "Receipt Ref", "Date", "Liquidated Amount"],
    colWidths: [70, 226, 75, 65, 80],
    alignments: ["left", "left", "left", "left", "right"],
    rows: [
      [`${docMeta.id}-01`, `${expense.description} - Primary package`, receiptKey, docMeta.date, formatMoney(item1)],
      [`${docMeta.id}-02`, "Delivery, verification, and inspection log", receiptKey, docMeta.date, formatMoney(item2)],
      ["TOTAL", "Total Liquidated Disbursement", "", "", amountFormatted],
    ],
  });

  page.drawCalloutBox(
    "Sample liquidation source",
    `Fictional liquidation example for ${amountFormatted}: "${docMeta.title}". No expenditure, budget approval, or cash-advance settlement has been verified.`,
  );

  page.drawSignatures();
  return [page];
}

function buildFinancialReportPdf(docMeta) {
  const term = getTermForPublication(docMeta.pubId);
  const pub = pbf.PUBLIC_BOARD_FIXTURE.publications.find((p) => p.id === docMeta.pubId) || pbf.CURRENT_PUBLICATION;
  const funds = pub.funds;

  const page1 = new PdfPage(1, 2, docMeta);
  page1.drawOfficialHeader("OFFICIAL FINANCIAL REPORT & RECONCILIATION");
  page1.drawTitleBlock(docMeta.title, docMeta.id, docMeta.status || "Published", docMeta.date, term.termLabel);

  page1.drawSectionHeading("Statement of Fund Balance & Budget Equation");
  page1.drawKeyValues([
    ["Opening Fund Balance", formatMoney(funds.openingCents)],
    ["Published Inflows", formatMoney(funds.inflowCents)],
    ["Total Fund Pool", formatMoney((funds.openingCents || 0) + (funds.inflowCents || 0))],
    ["Total Outflow / Expenses", formatMoney(funds.outflowCents)],
    ["Committed Allocations", formatMoney(funds.committedCents)],
    ["Available Ending Balance", formatMoney(funds.availableCents)],
  ], 2);

  page1.drawSectionHeading("Sample fund calculation");
  page1.drawParagraph(
    `Opening Balance (${formatMoney(funds.openingCents)}) + Published Inflow (${formatMoney(funds.inflowCents)}) = Total Available Pool (${formatMoney((funds.openingCents || 0) + (funds.inflowCents || 0))}).`,
    { bold: true, size: 8.5 },
  );
  page1.drawParagraph(
    `Outflow Spent (${formatMoney(funds.outflowCents)}) + Committed (${formatMoney(funds.committedCents)}) + Available Balance (${formatMoney(funds.availableCents)}) = Total Reconciled (${formatMoney((funds.openingCents || 0) + (funds.inflowCents || 0))}). Illustrative fixture calculation only; no financial audit performed.`,
    { italic: true, size: 8.5 },
  );

  page1.drawSectionHeading("Expense Summary by Category");
  const categoryTotals = new Map();
  for (const exp of pub.expenses) {
    categoryTotals.set(exp.category, (categoryTotals.get(exp.category) || 0) + exp.amountCents);
  }

  const catRows = [];
  for (const [cat, cents] of categoryTotals.entries()) {
    const pct = funds.outflowCents ? ((cents / funds.outflowCents) * 100).toFixed(1) : "0.0";
    catRows.push([cat, formatMoney(cents), `${pct}%`, "Sample / not verified"]);
  }
  catRows.push(["TOTAL OUTFLOW", formatMoney(funds.outflowCents), "100.0%", "Reconciled"]);

  page1.drawTable({
    headers: ["Budget Category", "Total Spent (PHP)", "Share of Outflow", "Verification Status"],
    colWidths: [180, 110, 96, 130],
    alignments: ["left", "right", "right", "left"],
    rows: catRows,
  });

  const page2 = new PdfPage(2, 2, docMeta);
  page2.drawOfficialHeader("OFFICIAL FINANCIAL REPORT — TRANSACTION LEDGER");
  page2.drawSectionHeading("Published Expense Ledger Entries");

  const expRows = pub.expenses.slice(0, 14).map((e) => [e.receipt, e.description.slice(0, 36), e.category, e.posted, formatMoney(e.amountCents)]);
  page2.drawTable({
    headers: ["Receipt", "Description", "Category", "Posted", "Amount (PHP)"],
    colWidths: [80, 196, 95, 60, 85],
    alignments: ["left", "left", "left", "left", "right"],
    rows: expRows,
  });

  page2.drawCalloutBox(
    "Sample financial source",
    `All figures in this sample ${docMeta.title} (${docMeta.id}) are software fixtures for ${term.termLabel}. They do not represent verified bank accounts, disbursements, or cash ledgers.`,
  );

  page2.drawSignatures();
  return [page1, page2];
}

// Never invent institutional votes, approvals, orders, minutes, or sanctions.
// These fixture records demonstrate a document slot, not an official decision.
function buildGovernanceSamplePdf(docMeta) {
  const page = new PdfPage(1, 1, docMeta);
  const term = getTermForPublication(docMeta.pubId);
  page.drawOfficialHeader("GOVERNANCE DOCUMENT PLACEHOLDER");
  page.drawTitleBlock("Sample document placeholder", docMeta.id, "Sample only", docMeta.date, term.termLabel);
  page.drawSectionHeading("No official decision recorded");
  page.drawParagraph("This generated fixture demonstrates where an authorized source document may be linked. It does not record a meeting, vote, appointment, resolution, financial authorization, or policy directive.");
  page.drawParagraph("Replace this placeholder through the approved publication workflow with a verified source document. The generator must not invent signatories, votes, payments, approvals, or sanctions.");
  page.drawSignatures();
  return [page];
}
const buildResolutionPdf = buildGovernanceSamplePdf;
const buildExecutiveOrderPdf = buildGovernanceSamplePdf;
const buildMinutesPdf = buildGovernanceSamplePdf;
const buildMemorandumPdf = buildGovernanceSamplePdf;

function buildProjectReportPdf(docMeta) {
  const page = new PdfPage(1, 1, docMeta);
  const term = getTermForPublication(docMeta.pubId);

  let proj = null;
  for (const p of projectCatalog.values()) {
    if (p.details?.documents?.some((d) => d.id === docMeta.id)) {
      proj = p;
      break;
    }
  }
  if (!proj) {
    proj = {
      title: docMeta.title,
      status: "Not verified",
      details: {
        owner: "Learning Access Committee",
        budgetPlannedCents: 1832050,
        budgetSpentCents: 1832050,
        linkedReceipt: "OR-2026-040",
        timeline: "11 Aug 2026-04 Sep 2026",
        sdgs: "SDG 4 - Quality Education",
        accomplishment: [
          { label: "Completion evidence", value: "Not provided" },
          { label: "Student participants reached", value: "96+" },
        ],
      },
    };
  }

  const d = proj.details || {};
  page.drawOfficialHeader("PROJECT IMPLEMENTATION & EVALUATION REPORT");
  page.drawTitleBlock(docMeta.title, docMeta.id, docMeta.status || "Published", docMeta.date, term.termLabel);

  page.drawSectionHeading("Project Profile & Financial Summary");
  page.drawKeyValues([
    ["Project Name", proj.title || proj.name],
    ["Implementation Status", proj.status || "Not verified"],
    ["Lead Committee", d.owner || "Standing Committee"],
    ["Project Timeline", d.timeline || "August - September 2026"],
    ["Budget Planned", formatMoney(d.budgetPlannedCents || 1832050)],
    ["Budget Spent", formatMoney(d.budgetSpentCents || 1832050)],
    ["Linked Receipt", d.linkedReceipt || "OR-2026-040"],
    ["SDG Alignment", d.sdgs || "SDG 4 · Quality Education"],
  ], 2);

  page.drawSectionHeading("Reported Accomplishments & Output Metrics");
  const accRows = (d.accomplishment || []).map((a, i) => [String(i + 1), a.label, a.value, "Sample only"]);
  if (!accRows.length) {
    accRows.push(["1", "Completion evidence", "Not provided", "Not verified"]);
  }
  page.drawTable({
    headers: ["No.", "Indicator / Performance Measure", "Achieved Value", "Status"],
    colWidths: [35, 260, 111, 110],
    alignments: ["left", "left", "left", "left"],
    rows: accRows,
  });

  page.drawCalloutBox(
    "Sample project source",
    `Fictional completion example for ${proj.title || proj.name}. This generated sample ${docMeta.id} is not evidence of completed activities, procurement, or beneficiary interactions.`,
  );

  page.drawSignatures();
  return [page];
}

function buildStrategicPlanPdf(docMeta) {
  const page = new PdfPage(1, 1, docMeta);
  const term = getTermForPublication(docMeta.pubId);

  page.drawOfficialHeader("STRATEGIC GOVERNANCE PLAN");
  page.drawTitleBlock(docMeta.title, docMeta.id, docMeta.status || "Published", docMeta.date, term.termLabel);

  page.drawSectionHeading("Strategic Vision & Governance Framework");
  page.drawParagraph(
    `The Faculty of Teacher Education Supreme Student Council Strategic Plan sets out key priorities, resource allocations, and accountability targets for ${term.termLabel}.`,
    { size: 8.5, bold: true },
  );

  page.drawSectionHeading("Core Strategic Pillars");
  page.drawTable({
    headers: ["Pillar Code", "Strategic Focus Area", "Lead Committee", "Target Outcome"],
    colWidths: [70, 166, 140, 140],
    alignments: ["left", "left", "left", "left"],
    rows: [
      ["PILLAR 1", "Learning Facilities & Labs", "Learning Facilities", "Modernize classroom and lab equipment"],
      ["PILLAR 2", "Student Access & Mentoring", "Learning Access", "Peer mentoring and accessible reading toolkits"],
      ["PILLAR 3", "Community Engagement", "Community Outreach", "Partner clinics and outreach teaching practice"],
      ["PILLAR 4", "Transparency & Open Records", "Documentation / Finance", "100% published disbursements and minutes"],
    ],
  });

  page.drawSectionHeading("Resource Management & Performance Monitoring");
  page.drawParagraph(
    `All program allocations are strictly aligned with United Nations Sustainable Development Goals (SDG 3, 4, 9, 10, 16, 17). Regular quarterly evaluations assess spend efficiency, milestone delivery, and student participation rates.`,
    { size: 8.5 },
  );

  page.drawSignatures();
  return [page];
}

function buildAnnualReportPdf(docMeta) {
  const page = new PdfPage(1, 1, docMeta);
  const term = getTermForPublication(docMeta.pubId);
  const pub = pbf.PUBLIC_BOARD_FIXTURE.publications.find((p) => p.id === docMeta.pubId) || pbf.CURRENT_PUBLICATION;

  page.drawOfficialHeader("ANNUAL ACCOMPLISHMENT REPORT");
  page.drawTitleBlock(docMeta.title, docMeta.id, docMeta.status || "Published", docMeta.date, term.termLabel);

  page.drawSectionHeading("Executive Summary of Term Accomplishments");
  page.drawParagraph(
    `This fictional report illustrates a project summary for ${term.termLabel}. It does not verify institutional accomplishments, financial transparency, or project completion.`,
    { size: 8.5, bold: true },
  );

  page.drawSectionHeading("Major Project Deliverables");
  const projRows = pub.projects.slice(0, 5).map((p, i) => [
    String(i + 1),
    (p.title || p.name).slice(0, 38),
    p.status,
    formatMoney(p.details?.budgetSpentCents || 0),
    p.details?.sdgs?.slice(0, 20) || "SDG 4",
  ]);

  page.drawTable({
    headers: ["No.", "Project Title", "Status", "Expenditure", "SDG Focus"],
    colWidths: [30, 206, 80, 90, 110],
    alignments: ["left", "left", "center", "right", "left"],
    rows: projRows,
  });

  page.drawCalloutBox(
    "Institutional Governance Impact",
    `Illustrative impact section only. This generator does not verify public disclosure rates, audit findings, or beneficiary counts.`,
  );

  page.drawSignatures();
  return [page];
}

function buildTransparencyReportPdf(docMeta) {
  const page = new PdfPage(1, 1, docMeta);
  const term = getTermForPublication(docMeta.pubId);
  const pub = pbf.PUBLIC_BOARD_FIXTURE.publications.find((p) => p.id === docMeta.pubId) || pbf.CURRENT_PUBLICATION;

  page.drawOfficialHeader("TRANSPARENCY & OPEN GOVERNANCE REPORT");
  page.drawTitleBlock(docMeta.title, docMeta.id, docMeta.status || "Published", docMeta.date, term.termLabel);

  page.drawSectionHeading("Open Governance Charter & Metrics");
  page.drawKeyValues([
    ["Publication ID", docMeta.pubId],
    ["Published Expenses", `${pub.expenses.length} sample rows`],
    ["Finance Documents", `${pub.financeDocuments.length} published records`],
    ["Official Records", `${pub.records.length} published resolutions/minutes`],
    ["Transparency Index", "Not independently verified"],
    ["Public Access", "Unrestricted Student Inspection"],
  ], 2);

  page.drawSectionHeading("Disclosure Integrity Summary");
  page.drawTable({
    headers: ["Evidence Category", "Published Items", "Reconciliation Status", "Public Availability"],
    colWidths: [150, 100, 136, 130],
    alignments: ["left", "center", "left", "left"],
    rows: [
      ["Official Receipt Vouchers", `${pub.expenses.length} rows`, "Sample only", "Open Access"],
      ["Liquidation Ledgers", `${pub.financeDocuments.length} records`, "Sample only", "Open Access"],
      ["Resolutions & Directives", `${pub.records.length} records`, "Sample only", "Open Access"],
      ["Officer Attendance Logs", `${pub.attendance.length} entries`, "Not verified", "Open Access"],
    ],
  });

  page.drawCalloutBox(
    "Public Disclosure Commitment",
    `This sample demonstrates public-document navigation. Actual access rights and publication decisions must follow the institution's verified policies.`,
  );

  page.drawSignatures();
  return [page];
}

function buildEvidenceIndexPdf(docMeta) {
  const page = new PdfPage(1, 1, docMeta);
  const term = getTermForPublication(docMeta.pubId);
  const pub = pbf.PUBLIC_BOARD_FIXTURE.publications.find((p) => p.id === docMeta.pubId) || pbf.CURRENT_PUBLICATION;

  page.drawOfficialHeader("MASTER PUBLICATION & EVIDENCE INDEX");
  page.drawTitleBlock(docMeta.title, docMeta.id, docMeta.status || "Published", docMeta.date, term.termLabel);

  page.drawSectionHeading("Semester Evidence Catalog");
  const allItems = [
    ...pub.records.slice(0, 6).map((r) => [r.id, r.title.slice(0, 36), r.type, r.date]),
    ...pub.financeDocuments.slice(0, 4).map((d) => [d.id, d.title.slice(0, 36), "Finance", d.date]),
  ];

  page.drawTable({
    headers: ["Document ID", "Document Title", "Record Category", "Date Published"],
    colWidths: [100, 226, 95, 95],
    alignments: ["left", "left", "left", "left"],
    rows: allItems,
  });

  page.drawCalloutBox(
    "Sample index source",
    `This list illustrates fixture documents associated with ${docMeta.pubId}. It is not a certified, complete, or authoritative institutional record.`,
  );

  page.drawSignatures();
  return [page];
}

function buildAttendanceLogPdf(docMeta) {
  const page = new PdfPage(1, 1, docMeta);
  const term = getTermForPublication(docMeta.pubId);

  page.drawOfficialHeader("OFFICIAL ATTENDANCE LOG & SUMMARY");
  page.drawTitleBlock(docMeta.title, docMeta.id, docMeta.status || "Published", docMeta.date, term.termLabel);

  page.drawSectionHeading("Officer Attendance & Accountability Matrix");
  const offRows = fixture.OFFICERS.map((o) => [
    o.name,
    o.position,
    `${o.attended} of ${o.total}`,
    `${o.present}`,
    `${o.late}`,
    `${o.excused}`,
    `${o.unexcused}`,
    `${o.percentage}%`,
  ]);

  page.drawTable({
    headers: ["Officer Name", "Position", "Attended", "P", "L", "E", "U", "Rate"],
    colWidths: [110, 110, 66, 35, 35, 35, 35, 90],
    alignments: ["left", "left", "center", "center", "center", "center", "center", "right"],
    rows: offRows,
  });

  page.drawCalloutBox(
    "Sample attendance source",
    `The entries above are fictional software fixtures for ${term.termLabel}. This generator does not verify any person's attendance, attendance rate, excuse, or absence.`,
  );

  page.drawSignatures();
  return [page];
}

function buildAnnouncementPdf(docMeta) {
  const page = new PdfPage(1, 1, docMeta);
  const term = getTermForPublication(docMeta.pubId);

  page.drawOfficialHeader("OFFICIAL COUNCIL ANNOUNCEMENT");
  page.drawTitleBlock(docMeta.title, docMeta.id, docMeta.status || "Draft", docMeta.date, term.termLabel);

  page.drawSectionHeading("General Student Body Announcement");
  page.drawParagraph(
    `The Faculty of Teacher Education Supreme Student Council cordially invites all incoming first-year teacher education students to the First-Year Orientation Program.`,
    { size: 9, bold: true },
  );
  page.drawParagraph(
    `DATE: August 15, 2026 · VENUE: VSU FTE Gymnasium & Online Stream · TIME: 8:00 AM - 12:00 PM.`,
    { size: 8.5 },
  );
  page.drawParagraph(
    `PROGRAM HIGHLIGHTS: Introduction of Council Officers, Academic Program Briefing, Student Services Overview, Campus Tour, and Student Portal Walkthrough.`,
    { size: 8.5 },
  );

  page.drawSignatures();
  return [page];
}

// --- 5. Main Generation Routine ---

async function main() {
  const outDir = path.join(rootDir, "public/documents");
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  const allDocs = new Map();

  function recordDoc(id, data) {
    if (!id) return;
    const existing = allDocs.get(id) || { id };
    allDocs.set(id, { ...existing, ...data, id });
  }

  // 1. Current expenses
  fixture.EXPENSES.forEach((e) => {
    recordDoc(e.receipt, {
      kind: "receipt",
      termId: "TERM-2026-2027-FIRST",
      pubId: "PUB-2026-2027-01",
      title: `Official Receipt / Disbursement Voucher: ${e.receipt}`,
      description: e.description,
      category: e.category,
      amountCents: e.amountCents,
      transacted: e.transacted,
      posted: e.posted,
      date: `${e.posted} 2026`,
      status: e.status,
    });
  });

  // 2. Historical expenses
  pbf.HISTORICAL_PUBLICATION.expenses.forEach((e) => {
    recordDoc(e.receipt, {
      kind: "receipt",
      termId: "TERM-2025-2026-SECOND",
      pubId: "PUB-2025-2026-SECOND-01",
      title: `Official Receipt / Disbursement Voucher: ${e.receipt}`,
      description: e.description,
      category: e.category,
      amountCents: e.amountCents,
      transacted: e.transacted,
      posted: e.posted,
      date: `${e.posted} 2026`,
      status: e.status,
    });
  });

  // 3. Midyear expenses
  pbf.MIDYEAR_PUBLICATION.expenses.forEach((e) => {
    recordDoc(e.receipt, {
      kind: "receipt",
      termId: "TERM-2025-2026-MIDYEAR",
      pubId: "PUB-2025-2026-MIDYEAR-01",
      title: `Official Receipt / Disbursement Voucher: ${e.receipt}`,
      description: e.description,
      category: e.category,
      amountCents: e.amountCents,
      transacted: e.transacted,
      posted: e.posted,
      date: e.posted.includes("2026") ? e.posted : `${e.posted} 2026`,
      status: e.status,
    });
  });

  // 4. Finance documents across all terms
  fixture.FINANCE_DOCUMENTS.forEach((d) => {
    recordDoc(d.id, {
      kind: d.id.startsWith("LIQ-") ? "liquidation" : "finance",
      termId: "TERM-2026-2027-FIRST",
      pubId: "PUB-2026-2027-01",
      title: d.title,
      format: d.format,
      date: d.date,
      status: d.status,
    });
  });

  pbf.HISTORICAL_PUBLICATION.financeDocuments.forEach((d) => {
    recordDoc(d.id, {
      kind: d.id.startsWith("LIQ-") ? "liquidation" : "finance",
      termId: "TERM-2025-2026-SECOND",
      pubId: "PUB-2025-2026-SECOND-01",
      title: d.title,
      format: d.format,
      date: d.date,
      status: d.status,
    });
  });

  pbf.MIDYEAR_PUBLICATION.financeDocuments.forEach((d) => {
    recordDoc(d.id, {
      kind: d.id.startsWith("LIQ-") ? "liquidation" : "finance",
      termId: "TERM-2025-2026-MIDYEAR",
      pubId: "PUB-2025-2026-MIDYEAR-01",
      title: d.title,
      format: d.format,
      date: d.date,
      status: d.status,
    });
  });

  // 5. Official records across all terms
  pbf.CURRENT_PUBLICATION.records.forEach((r) => {
    recordDoc(r.id, {
      kind: r.type === "Resolution" ? "resolution" : r.type === "Executive Order" ? "executive_order" : r.type === "Minutes" ? "minutes" : r.type === "Memorandum" ? "memorandum" : r.type === "Project" ? "project_report" : r.id.startsWith("OTHER-") ? "evidence_index" : "record",
      termId: "TERM-2026-2027-FIRST",
      pubId: "PUB-2026-2027-01",
      title: r.title,
      type: r.type,
      date: r.date,
      status: r.status,
    });
  });

  pbf.HISTORICAL_PUBLICATION.records.forEach((r) => {
    recordDoc(r.id, {
      kind: r.type === "Resolution" ? "resolution" : r.type === "Executive Order" ? "executive_order" : r.type === "Minutes" ? "minutes" : r.type === "Memorandum" ? "memorandum" : r.type === "Project" ? "project_report" : r.id.startsWith("OTHER-") ? "evidence_index" : "record",
      termId: "TERM-2025-2026-SECOND",
      pubId: "PUB-2025-2026-SECOND-01",
      title: r.title,
      type: r.type,
      date: r.date,
      status: r.status,
    });
  });

  pbf.MIDYEAR_PUBLICATION.records.forEach((r) => {
    recordDoc(r.id, {
      kind: r.type === "Resolution" ? "resolution" : r.type === "Executive Order" ? "executive_order" : r.type === "Minutes" ? "minutes" : r.type === "Memorandum" ? "memorandum" : r.type === "Project" ? "project_report" : r.id.startsWith("OTHER-") ? "evidence_index" : "record",
      termId: "TERM-2025-2026-MIDYEAR",
      pubId: "PUB-2025-2026-MIDYEAR-01",
      title: r.title,
      type: r.type,
      date: r.date,
      status: r.status,
    });
  });

  // 6. Reports across all terms
  pbf.CURRENT_PUBLICATION.reports.forEach((r) => {
    recordDoc(r.id, {
      kind: r.type === "Annual Report" ? "annual_report" : r.type === "Financial Report" ? "finance" : r.type === "Strategic Plan" ? "strategic_plan" : r.type === "Transparency Report" ? "transparency_report" : "evidence_index",
      termId: "TERM-2026-2027-FIRST",
      pubId: "PUB-2026-2027-01",
      title: r.title,
      type: r.type,
      date: r.date,
      status: r.status,
    });
  });

  pbf.HISTORICAL_PUBLICATION.reports.forEach((r) => {
    recordDoc(r.id, {
      kind: r.type === "Annual Report" ? "annual_report" : r.type === "Financial Report" ? "finance" : r.type === "Strategic Plan" ? "strategic_plan" : r.type === "Transparency Report" ? "transparency_report" : "evidence_index",
      termId: "TERM-2025-2026-SECOND",
      pubId: "PUB-2025-2026-SECOND-01",
      title: r.title,
      type: r.type,
      date: r.date,
      status: r.status,
    });
  });

  pbf.MIDYEAR_PUBLICATION.reports.forEach((r) => {
    recordDoc(r.id, {
      kind: r.type === "Annual Report" ? "annual_report" : r.type === "Financial Report" ? "finance" : r.type === "Strategic Plan" ? "strategic_plan" : r.type === "Transparency Report" ? "transparency_report" : "evidence_index",
      termId: "TERM-2025-2026-MIDYEAR",
      pubId: "PUB-2025-2026-MIDYEAR-01",
      title: r.title,
      type: r.type,
      date: r.date,
      status: r.status,
    });
  });

  // 7. Extra Admin records
  fixture.ADMIN_RECORDS.forEach((r) => {
    if (!allDocs.has(r.id)) {
      recordDoc(r.id, {
        kind: r.type === "Attendance" ? "attendance" : r.type === "Announcement" ? "announcement" : "record",
        termId: "TERM-2026-2027-FIRST",
        pubId: "PUB-2026-2027-01",
        title: r.title,
        type: r.type,
        date: r.date,
        status: r.status,
      });
    }
  });

  // 8. Project documents
  for (const p of fixture.PROJECTS) {
    p.details?.documents?.forEach((d) => {
      if (!allDocs.has(d.id)) {
        recordDoc(d.id, {
          kind: d.id.startsWith("PR-") ? "project_report" : d.id.startsWith("RS-") ? "resolution" : d.id.startsWith("LIQ-") ? "liquidation" : "receipt",
          termId: "TERM-2026-2027-FIRST",
          pubId: "PUB-2026-2027-01",
          title: d.label,
          date: "04 Sep 2026",
          status: "Published",
        });
      }
    });
  }

  console.log(`Starting generation of ${allDocs.size} mock PDF documents...`);

  const generatedList = [];

  for (const [id, doc] of Array.from(allDocs.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
    let pages = [];

    if (id.startsWith("OR-") || id.startsWith("DOC-OR-")) {
      pages = buildReceiptPdf(doc);
    } else if (id.startsWith("LIQ-")) {
      pages = buildLiquidationPdf(doc);
    } else if (id.startsWith("FR-") || id.startsWith("AFR-")) {
      pages = buildFinancialReportPdf(doc);
    } else if (id.startsWith("RS-")) {
      pages = buildResolutionPdf(doc);
    } else if (id.startsWith("EO-")) {
      pages = buildExecutiveOrderPdf(doc);
    } else if (id.startsWith("MIN-")) {
      pages = buildMinutesPdf(doc);
    } else if (id.startsWith("MEMO-")) {
      pages = buildMemorandumPdf(doc);
    } else if (id.startsWith("PR-")) {
      pages = buildProjectReportPdf(doc);
    } else if (id.startsWith("SP-")) {
      pages = buildStrategicPlanPdf(doc);
    } else if (id.startsWith("AR-")) {
      pages = buildAnnualReportPdf(doc);
    } else if (id.startsWith("TR-")) {
      pages = buildTransparencyReportPdf(doc);
    } else if (id.startsWith("OTHER-") || id.startsWith("OTHER-REPORT-")) {
      pages = buildEvidenceIndexPdf(doc);
    } else if (id.startsWith("AC-")) {
      pages = buildAttendanceLogPdf(doc);
    } else if (id.startsWith("ANN-")) {
      pages = buildAnnouncementPdf(doc);
    } else {
      pages = buildReceiptPdf(doc);
    }

    const pdfBuffer = assemblePdf(pages);
    const filePath = path.join(outDir, `${id}.pdf`);
    fs.writeFileSync(filePath, pdfBuffer);
    generatedList.push({ id, size: pdfBuffer.length });
  }

  console.log(`Successfully generated ${generatedList.length} PDF files under public/documents/`);
}

main().catch((err) => {
  console.error("PDF generation failed:", err);
  process.exit(1);
});

