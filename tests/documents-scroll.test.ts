import { publicPublication } from "../src/domain/amount-masking";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DocumentsLibrary } from "../src/components/public/documents-library";
import {
  CURRENT_PUBLICATION as RAW_CURRENT_PUBLICATION,
  PUBLIC_TERMS,
} from "../src/domain/public-board-fixture";

const CURRENT_PUBLICATION = publicPublication(RAW_CURRENT_PUBLICATION, "off");

describe("document library collection and scrolling contract", () => {
  it("renders one complete catalog behind one seven-option scope filter", () => {
    const markup = renderToStaticMarkup(
      createElement(DocumentsLibrary, {
        publication: CURRENT_PUBLICATION,
        term: { ...PUBLIC_TERMS[0], isCurrent: true },
      }),
    );
    expect(markup).toContain('aria-label="Document list"');
    expect(markup).toContain('data-documents-scroll="true"');
    expect(markup).toContain('id="public-documents-scope"');
    expect(markup.match(/<option /g)?.length).toBe(7);
    expect(markup).toContain("Filter documents");
    expect(markup).not.toContain('role="tablist"');
    expect(markup).not.toContain("data-documents-expand");
    for (const record of CURRENT_PUBLICATION.records) {
      expect(markup).toContain(`data-document-id="${record.id}"`);
    }
    expect(markup.match(/data-public-document="true"/g)?.length).toBe(
      CURRENT_PUBLICATION.records.length +
        CURRENT_PUBLICATION.reports.length +
        CURRENT_PUBLICATION.financeDocuments.length +
        CURRENT_PUBLICATION.expenses.length,
    );
    expect(markup).toContain("public-documents-column-headings");
    expect(markup).toContain("public-document-library-row-date");
  });

  function stripMediaPrintBlocks(css: string): string {
    let result = "";
    let index = 0;
    while (index < css.length) {
      const start = css.indexOf("@media print", index);
      if (start === -1) {
        result += css.slice(index);
        break;
      }
      result += css.slice(index, start);
      const openBrace = css.indexOf("{", start);
      if (openBrace === -1) break;
      let depth = 1;
      let cursor = openBrace + 1;
      while (cursor < css.length && depth > 0) {
        if (css[cursor] === "{") depth += 1;
        else if (css[cursor] === "}") depth -= 1;
        cursor += 1;
      }
      index = cursor;
    }
    return result;
  }

  it("bounds the desktop list, uses page scrolling on phones and prints every row (#442)", () => {
    const css = readFileSync(
      resolve(process.cwd(), "src/design-system/reference-documents.css"),
      "utf8",
    );
    const screenCss = stripMediaPrintBlocks(css);

    expect(screenCss).toMatch(
      /\.public-documents-list-region\[data-documents-scroll="true"\]\s*\{[^}]*max-height:\s*calc\(var\(--doc-row-height\)\s*\*\s*10[^}]*overflow-y:\s*auto;/,
    );
    expect(screenCss).toMatch(
      /@media screen and \(max-width: 768px\)\s*\{\s*\.public-documents-section \.public-documents-list-region\[data-documents-scroll="true"\]\s*\{[^}]*max-height:\s*none;[^}]*overflow:\s*visible;/,
    );
    expect(screenCss).toMatch(
      /@media screen and \(max-width: 768px\)[\s\S]*?\[data-preview\] #docTable > \.record-row\[data-after-preview\] \{\s*display: none;/,
    );
    expect(css).toMatch(
      /@media print\s*\{[\s\S]*?\.public-documents-section\s+\.public-documents-list-region\[data-documents-scroll="true"\]\s*\{[^}]*max-height:\s*none;[^}]*overflow-y:\s*visible;[^}]*\}/,
    );
    expect(css.lastIndexOf("@media print")).toBeGreaterThan(
      css.indexOf("@media (max-width: 720px)"),
    );
  });

  it("mounts every row for a long 11-document list so print can include the last row (#442)", () => {
    const baseRecord = CURRENT_PUBLICATION.records[0]!;
    const elevenRecords = Array.from({ length: 11 }, (_, idx) => ({
      ...baseRecord,
      id: `RS-PRINT-${String(idx + 1).padStart(2, "0")}`,
      title: `Print verification record ${idx + 1}`,
      date: `${String(idx + 1).padStart(2, "0")} Sep 2026`,
    }));
    const publication = {
      ...CURRENT_PUBLICATION,
      records: elevenRecords,
      reports: [],
      financeDocuments: [],
      expenses: [],
    };
    const markup = renderToStaticMarkup(
      createElement(DocumentsLibrary, {
        publication,
        term: { ...PUBLIC_TERMS[0], isCurrent: true },
      }),
    );

    expect(markup.match(/data-public-document="true"/g)?.length).toBe(11);
    expect(markup).toContain('data-document-id="RS-PRINT-01"');
    expect(markup).toContain('data-document-id="RS-PRINT-11"');
  });
});
