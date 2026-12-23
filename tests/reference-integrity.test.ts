import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  DocumentViewerDialog,
  type DocumentViewerItem,
} from "@/components/public/document-viewer-dialog";
import PublicLoading from "../app/(site)/(public)/loading";
import AdminLoading from "../app/(admin)/admin/loading";

const record: DocumentViewerItem = {
  id: "REGRESSION-RECORD",
  title: "Published expense summary",
  type: "Financial report",
  date: "2025-11-18",
  status: "Published",
  // DocumentViewerItem does not declare allowFallbackPath.
};

function renderDocument(document: DocumentViewerItem) {
  return renderToStaticMarkup(
    createElement(DocumentViewerDialog, {
      document,
      open: true,
      onOpenChange: () => undefined,
    }),
  );
}

describe("document preview evidence integrity", () => {
  it.each([undefined, "/documents/regression-record.pdf"])(
    "does not manufacture resolution prose when the file is %s",
    (filePath) => {
      const markup = renderDocument({ ...record, filePath });

      expect(markup).toContain(record.id);
      expect(markup).not.toMatch(/WHEREAS|BE IT RESOLVED|adopted unanimously/iu);
      expect(markup).not.toMatch(/EXCERPTS FROM THE REGULAR SESSION MINUTES/iu);
      expect(markup).not.toContain("AY 2026–2027 · First Semester");
    },
  );

  it("does not offer simulated PDF controls outside the embedded file viewer", () => {
    const markup = renderDocument({ ...record, filePath: "/documents/regression-record.pdf" });

    expect(markup).toContain("/documents/regression-record.pdf");
    expect(markup).not.toMatch(
      /<button\b[^>]*aria-label="(?:Previous page|Next page|Zoom out|Zoom in|Rotate|Print)"/iu,
    );
    expect(markup).not.toMatch(/class="(?:page-box|zoom-box)"/u);
  });

  it("reports an unavailable preview when no file was supplied", () => {
    const markup = renderDocument(record);

    expect(markup).toMatch(/preview unavailable/iu);
    expect(markup).not.toContain("<iframe");
    expect(markup).not.toContain("/documents/REGRESSION-RECORD.pdf");
  });
});

describe("route loading presentation", () => {
  it.each([
    ["public", PublicLoading],
    ["admin", AdminLoading],
  ] as const)("keeps the %s fallback to an indeterminate loading indicator", (_name, Loading) => {
    const markup = renderToStaticMarkup(createElement(Loading));

    expect(markup).not.toMatch(/<h1\b/iu);
    expect(markup).not.toMatch(/Preparing (?:the publication|council access)/iu);
    expect(markup).toMatch(/role="(?:progressbar|status)"/u);
    expect(markup).toMatch(/loading/iu);
    expect(markup).not.toContain("aria-valuenow");
  });
});
