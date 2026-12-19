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

  it("keeps the ten-row list bound and internal scroll at desktop and mobile breakpoints", () => {
    const css = readFileSync(
      resolve(process.cwd(), "src/design-system/reference-documents.css"),
      "utf8",
    );

    expect(css).toMatch(
      /\.public-documents-list-region\[data-documents-scroll="true"\]\s*\{[^}]*max-height:\s*calc\(var\(--doc-row-height\)\s*\*\s*10[^}]*overflow-y:\s*auto;/,
    );
    expect(css).toMatch(
      /@media \(max-width: 720px\)[\s\S]*?\.public-documents-list-region\[data-documents-scroll="true"\]\s*\{[^}]*max-height:\s*calc\(var\(--doc-row-height\)\s*\*\s*10\);/,
    );
    expect(css).not.toMatch(
      /\.public-documents-list-region\[data-documents-scroll="true"\][^{]*\{[^}]*overflow-y:\s*visible;/,
    );
  });
});
