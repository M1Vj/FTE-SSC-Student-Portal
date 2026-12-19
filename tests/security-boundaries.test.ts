import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DocumentViewerDialog } from "../src/components/public/document-viewer-dialog";
import { buildExpensesCsv } from "../src/components/public/funds-overview";
import { CURRENT_PUBLICATION } from "../src/domain/public-board-fixture";
import {
  normalizeDocumentOriginalUrl,
  normalizeDocumentPreviewPath,
} from "../src/domain/document-url";

describe("document preview URL boundary", () => {
  it("normalizes the published same-origin PDF path", () => {
    expect(normalizeDocumentPreviewPath("  /documents/approved-record.pdf  ")).toBe(
      "/documents/approved-record.pdf",
    );
  });

  it.each([
    "https://example.test/documents/receipt.pdf",
    "//example.test/documents/receipt.pdf",
    "javascript:alert(document.domain)",
    "data:application/pdf;base64,JVBERi0x",
    "/documents/../private/receipt.pdf",
    "/documents/%2e%2e/private/receipt.pdf",
    "/documents/receipt.pdf?download=1",
    "/documents/receipt.pdf#page=2",
    "/documents/receipt.html",
    "/documents/receipt.pdf/other",
    "/documents/%72eceipt.pdf",
    "/documents/überweisung.pdf",
    "/documents/.pdf",
  ])("rejects an unsafe preview URL: %s", (value) => {
    expect(normalizeDocumentPreviewPath(value)).toBeNull();
  });

  it("does not render a rejected URL as an iframe or link", () => {
    const markup = renderToStaticMarkup(
      createElement(DocumentViewerDialog, {
        open: true,
        onOpenChange: () => undefined,
        title: "Receipt preview",
        document: {
          id: "OR-2026-041",
          title: "Teaching laboratory assessment materials",
          filePath: "javascript:alert(document.domain)",
        },
      }),
    );

    expect(markup).not.toContain("javascript:");
    expect(markup).not.toContain("<iframe");
    expect(markup).not.toContain("<a ");
    expect(markup).toContain("Document preview unavailable.");
  });

  it("defers a valid PDF until verification and morph settle and suppresses link referrers", () => {
    const markup = renderToStaticMarkup(
      createElement(DocumentViewerDialog, {
        open: true,
        onOpenChange: () => undefined,
        title: "Receipt preview",
        document: {
          id: "OR-2026-041",
          title: "Teaching laboratory assessment materials",
          filePath: "/documents/approved-receipt.pdf",
        },
      }),
    );

    expect(markup).not.toContain("<iframe");
    expect(markup).toContain('href="/documents/approved-receipt.pdf"');
    expect(markup).toMatch(/referrerpolicy="no-referrer"/i);
  });

  it.each([
    "javascript:alert(document.domain)",
    "data:text/html,hello",
    "//unknown.example/receipt.pdf",
    "http://unknown.example/receipt.pdf",
    "https://user:password@unknown.example/receipt.pdf",
    "/documents/../private/receipt.pdf",
    "/documents/receipt.html",
  ])("rejects unsafe original-file navigation: %s", (value) => {
    expect(normalizeDocumentOriginalUrl(value)).toBeNull();
  });

  it("allows an external HTTPS original without widening the preview allowlist", () => {
    const url = "https://storage.example/receipt.pdf?signature=example";
    expect(normalizeDocumentOriginalUrl(url)).toBe(url);
    expect(normalizeDocumentPreviewPath(url)).toBeNull();
  });

  it("does not mount a PDF preview while the dialog is closed", () => {
    const markup = renderToStaticMarkup(
      createElement(DocumentViewerDialog, {
        open: false,
        onOpenChange: () => undefined,
        title: "Receipt preview",
        document: {
          id: "OR-2026-041",
          title: "Teaching laboratory assessment materials",
          filePath: "/documents/OR-2026-041.pdf",
        },
      }),
    );

    expect(markup).not.toContain("document-viewer-iframe");
    expect(markup).not.toContain('src="/documents/OR-2026-041.pdf"');
  });
});

describe("CSV formula-injection boundary", () => {
  it.each(["=SUM(A1:A2)", "+cmd|' /C calc'!A0", "-2+3", "@SUM(A1)"])(
    "prefixes a formula-leading string with a literal apostrophe: %s",
    (hostileValue) => {
      const csv = buildExpensesCsv([
        {
          ...CURRENT_PUBLICATION.expenses[0],
          description: hostileValue,
        },
      ]);

      expect(csv).toContain(`"'${hostileValue}"`);
    },
  );

  it("guards formulas after leading whitespace while preserving the original text", () => {
    const hostileValue = ' \t=HYPERLINK("https://example.test")';
    const csv = buildExpensesCsv([
      {
        ...CURRENT_PUBLICATION.expenses[0],
        description: hostileValue,
      },
    ]);

    expect(csv).toContain(`"'${hostileValue.replaceAll('"', '""')}"`);
  });

  it("keeps numeric amounts numeric instead of prefixing a negative sign", () => {
    const csv = buildExpensesCsv([
      {
        ...CURRENT_PUBLICATION.expenses[0],
        amountCents: -1250,
      },
    ]);

    expect(csv).toContain('"-12.50"');
    expect(csv).not.toContain('"\'-12.50"');
  });
});
