import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import {
  actionFixturePublication,
  actionFixtureRecord,
  actionFixtureTerm,
} from "./fixtures/document-actions";
import { DocumentViewerDialog } from "../src/components/public/document-viewer-dialog";
import {
  documentShareUrl,
  libraryItemsForPublication,
} from "../src/components/public/documents-library";
import {
  normalizeDocumentOriginalUrl,
  normalizeDocumentPreviewPath,
} from "../src/domain/document-url";
import { isWithheldDocumentUrl } from "../src/domain/withheld-documents";

afterEach(() => vi.unstubAllGlobals());

it("isolates action coverage to one synthetic external record with no preview fetch", () => {
  const fetch = vi.fn(() => {
    throw new Error("Synthetic document actions must not fetch an external file.");
  });
  vi.stubGlobal("fetch", fetch);
  const items = libraryItemsForPublication(actionFixturePublication);
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ id: actionFixtureRecord.id, prefix: "records" });
  expect(new URL(actionFixtureRecord.filePath!).hostname).toBe("documents.example.invalid");
  expect(isWithheldDocumentUrl(actionFixtureRecord.filePath)).toBe(false);
  expect(normalizeDocumentPreviewPath(actionFixtureRecord.filePath)).toBeNull();
  expect(normalizeDocumentOriginalUrl(actionFixtureRecord.filePath)).toBe(
    actionFixtureRecord.filePath,
  );
  const markup = renderToStaticMarkup(
    createElement(DocumentViewerDialog, {
      open: true,
      onOpenChange: () => {},
      onCopyLink: async () => true,
      document: actionFixtureRecord,
    }),
  );
  expect(markup).toContain(`href="${actionFixtureRecord.filePath}"`);
  expect(markup).toContain("Open original file");
  expect(markup).toContain("Download file");
  expect(markup).toContain("Copy link");
  expect(markup).not.toContain("<iframe");
  expect(fetch).not.toHaveBeenCalled();
});

it("shares exact term-aware record metadata rather than the synthetic external file", () => {
  const item = libraryItemsForPublication(actionFixturePublication)[0]!;
  const share = documentShareUrl(
    "http://localhost:3002/__test/document-actions?term=other#documents",
    actionFixtureTerm.slug,
    item,
  );
  expect(share).toBe(
    `http://localhost:3002/__test/document-actions?term=${actionFixtureTerm.slug}#records-${actionFixtureRecord.id}`,
  );
  expect(share).not.toBe(actionFixtureRecord.filePath);
});
