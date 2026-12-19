import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import nonPdfFixture from "./document-viewer-non-pdf.json";
import {
  DocumentViewerDialog,
  type DocumentViewerItem,
} from "../src/components/public/document-viewer-dialog";

const document: DocumentViewerItem = {
  id: "REGRESSION-PDF-001",
  title: "Published transparency report",
  type: "Transparency report",
  filePath: "/documents/approved-transparency-report.pdf",
};

describe("document preview embedding", () => {
  it("keeps the non-PDF browser sizing fixture equal to the actual fallback markup", () => {
    const markup = renderToStaticMarkup(
      createElement(DocumentViewerDialog, {
        document: {
          id: "FR-2026-08-001",
          title: "First Semester Financial Report",
          type: "Finance document",
          date: "18 Sep 2026",
          format: "PDF",
          status: "Published",
          filePath: "https://test.invalid/abc.docx",
        },
        title: "Finance metadata",
        closeLabel: "Close document preview",
        onCopyLink: () => undefined,
        open: true,
        onOpenChange: () => undefined,
      }),
    );
    expect(markup).toBe(nonPdfFixture.markup);
    expect(markup).not.toContain("document-viewer-frame-container");
    expect(markup).toContain("Document preview unavailable.");
    expect(markup).toContain("Open original file");
  });

  it("reserves preview space and keeps original actions while verification and morph settle", () => {
    const markup = renderToStaticMarkup(
      createElement(DocumentViewerDialog, {
        document,
        open: true,
        onOpenChange: () => undefined,
      }),
    );

    expect(markup).not.toContain("<iframe");
    expect(markup).not.toContain("sandbox=");
    expect(markup).toContain("Loading document preview…");
    expect(markup).toContain('class="document-viewer-iframe" aria-hidden="true"');
    expect(markup).toContain("Loading document preview");
    expect(markup).toContain('class="document-viewer-file-actions"');
    expect(markup).toContain('href="/documents/approved-transparency-report.pdf"');
    expect(markup).toContain("Open original file");
    expect(markup).not.toContain("is-collapsed");
  });

  it("offers original-file actions without embedding an unknown HTTPS host", () => {
    const markup = renderToStaticMarkup(
      createElement(DocumentViewerDialog, {
        document: { ...document, filePath: "https://unknown.example/receipt.pdf" },
        open: true,
        onOpenChange: () => undefined,
      }),
    );

    expect(markup).not.toContain("<iframe");
    expect(markup).toContain("Document preview unavailable.");
    expect(markup).toContain('href="https://unknown.example/receipt.pdf"');
    expect(markup).toContain("Open original file");
    expect(markup).toContain("Download file");
    expect(markup).toContain('rel="noopener noreferrer"');
  });

  it("uses the default preview layout without a resize interaction", () => {
    const markup = renderToStaticMarkup(
      createElement(DocumentViewerDialog, {
        document,
        open: true,
        onOpenChange: () => undefined,
      }),
    );

    expect(markup).not.toContain("document-viewer-resize-handle");
    expect(markup).not.toContain('role="separator"');
    expect(markup).not.toContain("Resize file preview");
    expect(markup).not.toContain("document-viewer-resize-grip");
  });
});
