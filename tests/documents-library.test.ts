import { publicPublication } from "../src/domain/amount-masking";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";
import { PublicCopyProvider } from "@/components/public/public-copy";
import {
  DocumentsLibrary,
  documentItemsForView,
  hashForDocumentScope,
  hashAfterClearingSelection,
  libraryItemsForPublication,
  parseDocumentHash,
  resolveDocumentHashSelection,
  sortLibraryDocuments,
  type LibraryDocument,
} from "../src/components/public/documents-library";
import { parseDocumentDate } from "../src/components/public/documents-library-helpers";
import {
  CURRENT_PUBLICATION as RAW_CURRENT_PUBLICATION,
  HISTORICAL_PUBLICATION,
  PUBLIC_TERMS,
} from "../src/domain/public-board-fixture";

const CURRENT_PUBLICATION = publicPublication(RAW_CURRENT_PUBLICATION, "off");

const currentTerm = { ...PUBLIC_TERMS[0], isCurrent: true };

describe("DocumentsLibrary finance links", () => {
  it("keeps fixed type filters working after renames and offers published custom types only", () => {
    const settings = structuredClone(DEFAULT_SITE_SETTINGS);
    settings.optionLists!.documentTypes.find((option) => option.value === "Minutes")!.label =
      "Session notes";
    settings.optionLists!.documentTypes.push(
      { value: "Resolution", label: "Resolutions", archived: false },
      { value: "Unused", label: "Unused type", archived: false },
    );
    const publication = {
      ...CURRENT_PUBLICATION,
      records: [
        ...CURRENT_PUBLICATION.records,
        {
          ...CURRENT_PUBLICATION.records[0]!,
          id: "RES-001",
          type: "Resolution",
          title: "New resolution",
        },
      ],
    };
    const items = libraryItemsForPublication(publication, settings);
    expect(documentItemsForView(items, "", "minutes").map((item) => item.type)).toEqual([
      "Session notes",
    ]);
    expect(documentItemsForView(items, "", "type:Resolution").map((item) => item.id)).toEqual([
      ...publication.records
        .filter((record) => record.type === "Resolution")
        .map((record) => record.id),
    ]);
    const html = renderToStaticMarkup(
      createElement(
        PublicCopyProvider,
        { settings },
        createElement(DocumentsLibrary, { publication, term: currentTerm }),
      ),
    );
    expect(html).toContain('value="minutes">Session notes</option>');
    expect(html).toContain('value="type:Resolution">Resolutions</option>');
    expect(html).not.toContain(">Unused type</option>");
    expect(parseDocumentHash(hashForDocumentScope("type:Resolution"))).toMatchObject({
      scope: "type:Resolution",
    });
    const minutes = publication.records.find((record) => record.type === "Minutes")!;
    expect(
      resolveDocumentHashSelection(
        publication,
        `#records-${encodeURIComponent(minutes.id)}`,
        settings,
      )?.type,
    ).toBe("Session notes");
  });
  it("retains every document's metadata, status and named preview action in compact rows", () => {
    const markup = renderToStaticMarkup(
      createElement(DocumentsLibrary, { publication: CURRENT_PUBLICATION, term: currentTerm }),
    );
    for (const item of libraryItemsForPublication(CURRENT_PUBLICATION)) {
      const escaped = (value: string) =>
        value
          .replaceAll("&", "&amp;")
          .replaceAll('"', "&quot;")
          .replaceAll("'", "&#x27;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;");
      const row = markup.split(`data-document-id="${escaped(item.id)}"`)[1]?.split("</article>")[0];
      expect(row, item.id).toBeDefined();
      expect(row).toContain(
        `class="record-meta sr-only">${escaped(item.type)} ${escaped(item.date.replace(/^0/, ""))}${item.format ? ` ${escaped(item.format)}` : ""}`,
      );
      expect(row).toContain(`${escaped(item.status)}</p>`);
      expect(row).toContain(`for ${escaped(item.title)}"`);
    }
    expect(markup).not.toContain("public-document-library-status-dot");
  });
  it("sorts documents without changing the publication source order", () => {
    const items = libraryItemsForPublication(CURRENT_PUBLICATION);
    const ascending = sortLibraryDocuments(items, "title-asc");
    const descending = sortLibraryDocuments(items, "title-desc");
    expect(ascending[0]?.title.localeCompare(ascending[1]?.title ?? "")).toBeLessThanOrEqual(0);
    expect(descending[0]?.title).toBe(ascending.at(-1)?.title);
    expect(
      sortLibraryDocuments(items, "newest")[0]?.date >=
        sortLibraryDocuments(items, "oldest")[0]?.date,
    ).toBe(true);
    expect(items).toEqual(libraryItemsForPublication(CURRENT_PUBLICATION));
  });
  it("keeps transaction and posting dates when Documents becomes the only receipt viewer", () => {
    const expense = CURRENT_PUBLICATION.expenses[0];
    const item = libraryItemsForPublication(CURRENT_PUBLICATION).find(
      (item) => item.prefix === "receipts" && item.id === expense.receipt,
    );
    expect(item).toMatchObject({
      transacted: expense.transacted,
      posted: expense.posted,
      amountCents: expense.amountCents,
    });
  });
  it("returns the full document collection before applying search and scope", () => {
    const items = libraryItemsForPublication(CURRENT_PUBLICATION);
    const records = items.filter((item) => item.kind === "records");
    const reports = items.filter((item) => item.kind === "reports");
    const finance = items.filter((item) => item.kind === "finance");

    expect(documentItemsForView(records, "", "all")).toHaveLength(records.length);
    expect(documentItemsForView(reports, "", "all")).toHaveLength(reports.length);
    expect(documentItemsForView(finance, "", "all")).toHaveLength(finance.length);
    expect(documentItemsForView(finance, "OR-2026-029", "all").map((item) => item.id)).toEqual([
      "OR-2026-029",
    ]);
    expect(documentItemsForView(items, "", "all")).toHaveLength(items.length);
    expect(
      documentItemsForView(items, "", "financial-records").every((item) => item.kind === "finance"),
    ).toBe(true);
    expect(
      documentItemsForView(items, "", "reports").every((item) => item.kind === "reports"),
    ).toBe(true);
    expect(
      documentItemsForView(items, "", "executive-orders").every(
        (item) => item.type === "Executive Order",
      ),
    ).toBe(true);
    expect(
      documentItemsForView(items, "", "minutes").every((item) => item.type === "Minutes"),
    ).toBe(true);
    expect(
      documentItemsForView(items, "", "memoranda").every((item) => item.type === "Memorandum"),
    ).toBe(true);
    expect(
      documentItemsForView(items, "", "projects").every((item) => item.type === "Project"),
    ).toBe(true);
  });

  it("returns the active scope hash when clearing an item selection", () => {
    expect(hashAfterClearingSelection("#receipts-OR-2026-040", "all")).toBe("#records");
    expect(hashAfterClearingSelection("#reports-TR-2026-27", "reports")).toBe("#reports");
    expect(hashAfterClearingSelection("#finance", "financial-records")).toBeNull();
    expect(hashAfterClearingSelection("#funds", "financial-records")).toBeNull();
  });

  it("keeps public hashes compatible while representing all seven scopes", () => {
    expect(hashForDocumentScope("all")).toBe("#records");
    expect(hashForDocumentScope("financial-records")).toBe("#finance");
    expect(hashForDocumentScope("reports")).toBe("#reports");
    expect(hashForDocumentScope("executive-orders")).toBe("#executive-orders");
    expect(hashForDocumentScope("minutes")).toBe("#minutes");
    expect(hashForDocumentScope("memoranda")).toBe("#memoranda");
    expect(hashForDocumentScope("projects")).toBe("#document-scope-projects");
    expect(parseDocumentHash("#projects")).toBeNull();
    expect(parseDocumentHash("#documents")).toBeNull();
    expect(parseDocumentHash(hashForDocumentScope("projects"))).toEqual({
      kind: "records",
      prefix: "records",
      scope: "projects",
    });
  });

  it("resolves exact finance and receipt hashes without fuzzy matches", () => {
    const finance = CURRENT_PUBLICATION.financeDocuments[0];
    const expense = CURRENT_PUBLICATION.expenses[0];
    expect(finance).toBeTruthy();
    expect(expense).toBeTruthy();

    expect(parseDocumentHash(`#finance-${encodeURIComponent(finance.id)}`)).toEqual({
      kind: "finance",
      prefix: "finance",
      id: finance.id,
    });
    expect(parseDocumentHash(`#receipts-${encodeURIComponent(expense.receipt)}`)).toEqual({
      kind: "finance",
      prefix: "receipts",
      id: expense.receipt,
    });
    expect(parseDocumentHash("#finance-unknown")).toEqual({
      kind: "finance",
      prefix: "finance",
      id: "unknown",
    });
    expect(parseDocumentHash("#records")).toMatchObject({ scope: "all" });
    expect(parseDocumentHash("#finance")).toMatchObject({ scope: "financial-records" });
    expect(parseDocumentHash("#executive-orders")).toMatchObject({ scope: "executive-orders" });

    expect(resolveDocumentHashSelection(CURRENT_PUBLICATION, `#finance-${finance.id}`)?.id).toBe(
      finance.id,
    );
    expect(
      resolveDocumentHashSelection(CURRENT_PUBLICATION, `#receipts-${expense.receipt}`)?.id,
    ).toBe(expense.receipt);
    expect(resolveDocumentHashSelection(CURRENT_PUBLICATION, "#finance-unknown")).toBeNull();
  });

  it("does not resolve a current finance hash against another term", () => {
    const currentFinanceId = CURRENT_PUBLICATION.financeDocuments[0]?.id;
    expect(currentFinanceId).toBeTruthy();
    expect(
      resolveDocumentHashSelection(
        publicPublication(HISTORICAL_PUBLICATION, "off"),
        `#finance-${currentFinanceId}`,
      ),
    ).toBeNull();
  });

  it("keeps finance and receipt rows distinct and term-owned", () => {
    const items = libraryItemsForPublication(CURRENT_PUBLICATION);
    expect(items.filter((item) => item.kind === "finance")).toHaveLength(
      CURRENT_PUBLICATION.financeDocuments.length + CURRENT_PUBLICATION.expenses.length,
    );
    expect(items.filter((item) => item.prefix === "receipts")).toHaveLength(
      CURRENT_PUBLICATION.expenses.length,
    );
    expect(items.some((item) => item.id === HISTORICAL_PUBLICATION.financeDocuments[0]?.id)).toBe(
      false,
    );
  });

  it("renders the full document library with legacy hash targets", () => {
    const markup = renderToStaticMarkup(
      createElement(DocumentsLibrary, { publication: CURRENT_PUBLICATION, term: currentTerm }),
    );
    expect(markup).toContain('id="public-documents-scope"');
    expect(markup).toContain("Financial records");
    expect(markup).not.toContain('role="tablist"');
    expect(markup).toContain('data-document-kind="finance"');
    expect(
      libraryItemsForPublication(CURRENT_PUBLICATION).some((item) => item.prefix === "receipts"),
    ).toBe(true);
    expect(markup).toContain('id="finance" class="public-documents-hash-anchor"');
    expect(markup.match(/data-public-document="true"/g)?.length).toBe(
      CURRENT_PUBLICATION.records.length +
        CURRENT_PUBLICATION.reports.length +
        CURRENT_PUBLICATION.financeDocuments.length +
        CURRENT_PUBLICATION.expenses.length,
    );
    expect(markup).not.toContain(" entries</span>");
    expect(markup).not.toContain('id="financeLink"');
    expect(markup).toContain('id="documents-title"');
    expect(markup).not.toContain(" published</span>");
    expect(markup).not.toContain("document-viewer-iframe");
    expect(markup.match(/data-document-kind="records"/g)?.length).toBe(
      CURRENT_PUBLICATION.records.length,
    );
    expect(markup.match(/data-document-kind="reports"/g)?.length).toBeGreaterThanOrEqual(
      CURRENT_PUBLICATION.reports.length,
    );
    expect(markup.match(/data-document-kind="finance"/g)?.length).toBeGreaterThanOrEqual(
      CURRENT_PUBLICATION.financeDocuments.length + CURRENT_PUBLICATION.expenses.length,
    );
    expect(markup).not.toContain("data-documents-expand");
  });

  it("marks unsupported file paths as metadata-only", () => {
    const publication = {
      ...CURRENT_PUBLICATION,
      records: CURRENT_PUBLICATION.records.map((record, index) =>
        index === 0
          ? { ...record, date: "2099-01-01", filePath: "/documents/not-a-pdf.txt" }
          : record,
      ),
    };
    const markup = renderToStaticMarkup(
      createElement(DocumentsLibrary, { publication, term: currentTerm }),
    );

    expect(markup).toContain('data-document-file="metadata-only"');
  });

  it("sorts yearless document dates using the selected semester start year (#461)", () => {
    const items: LibraryDocument[] = [
      {
        kind: "records",
        prefix: "records",
        id: "RS-AUG",
        title: "August record",
        type: "Resolution",
        date: "20 Aug 2026",
        status: "Published",
      },
      {
        kind: "records",
        prefix: "records",
        id: "RS-SEP",
        title: "September record",
        type: "Resolution",
        date: "15 Sep",
        status: "Published",
      },
    ];

    expect(
      sortLibraryDocuments(items, "date-desc", { startsOn: "2026-08-01" }).map((i) => i.id),
    ).toEqual(["RS-SEP", "RS-AUG"]);
    expect(
      sortLibraryDocuments(items, "date-asc", { startsOn: "2026-08-01" }).map((i) => i.id),
    ).toEqual(["RS-AUG", "RS-SEP"]);
    expect(
      sortLibraryDocuments(items, "date-desc", { startsOn: "2025-08-01" }).map((i) => i.id),
    ).toEqual(["RS-AUG", "RS-SEP"]);

    const crossYear: LibraryDocument[] = [
      {
        kind: "records",
        prefix: "records",
        id: "RS-DEC",
        title: "December record",
        type: "Resolution",
        date: "31 Dec",
        status: "Published",
      },
      {
        kind: "records",
        prefix: "records",
        id: "RS-JAN",
        title: "January record",
        type: "Resolution",
        date: "15 Jan 2026",
        status: "Published",
      },
    ];
    expect(
      sortLibraryDocuments(crossYear, "date-desc", { startsOn: "2025-12-01" }).map((i) => i.id),
    ).toEqual(["RS-JAN", "RS-DEC"]);
    expect(
      sortLibraryDocuments(crossYear, "date-asc", { startsOn: "2025-12-01" }).map((i) => i.id),
    ).toEqual(["RS-DEC", "RS-JAN"]);

    // Leap day, impossible date, missing/malformed term, and same-day UTC equality controls.
    expect(parseDocumentDate("29 Feb", 2024)).toBe(Date.UTC(2024, 1, 29));
    expect(parseDocumentDate("29 Feb", 2026)).toBe(0);
    expect(parseDocumentDate("31 Feb", 2026)).toBe(0);
    expect(parseDocumentDate("15 Sep")).toBe(0);
    expect(parseDocumentDate("15 Sep", 2026)).toBe(Date.parse("2026-09-15"));
    expect(
      sortLibraryDocuments(items, "date-desc", { startsOn: "2026junk" }).map((i) => i.id),
    ).toEqual(["RS-AUG", "RS-SEP"]);
    expect(
      sortLibraryDocuments(items, "date-desc", { startsOn: "2026-02-31" }).map((i) => i.id),
    ).toEqual(["RS-AUG", "RS-SEP"]);

    // SSR renders yearless September row before August row while preserving visible "15 Sep" label.
    const baseRecord = CURRENT_PUBLICATION.records[0]!;
    const ssrPublication = {
      ...CURRENT_PUBLICATION,
      records: [
        { ...baseRecord, id: "RS-AUG", title: "August record", date: "20 Aug 2026" },
        { ...baseRecord, id: "RS-SEP", title: "September record", date: "15 Sep" },
      ],
      reports: [],
      financeDocuments: [],
      expenses: [],
    };
    const markup = renderToStaticMarkup(
      createElement(DocumentsLibrary, { publication: ssrPublication, term: currentTerm }),
    );
    expect(markup.indexOf('data-document-id="RS-SEP"')).toBeLessThan(
      markup.indexOf('data-document-id="RS-AUG"'),
    );
    expect(markup).toContain(">15 Sep</time>");
  });
});
