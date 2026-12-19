import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import inventory from "@/domain/withheld-document-assets.json";
import { isWithheldDocumentUrl, WITHHELD_DOCUMENT_MESSAGE } from "@/domain/withheld-documents";
import { normalizeDocumentOriginalUrl, normalizeDocumentPreviewPath } from "@/domain/document-url";
import { DocumentViewerDialog } from "@/components/public/document-viewer-dialog";
import { projectDocumentPreviewRecord } from "@/components/public/project-details";
import { ProjectsShowcase } from "@/components/public/projects-showcase";
import { CURRENT_PUBLICATION, PUBLIC_TERMS } from "@/domain/public-board-fixture";

let fetchGuard: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://board.example.test");
  fetchGuard = vi.fn(() => {
    throw new Error("No network in document source tests");
  });
  vi.stubGlobal("fetch", fetchGuard);
});
afterEach(() => {
  expect(fetchGuard).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function viewer(filePath?: string) {
  return renderToStaticMarkup(
    createElement(DocumentViewerDialog, {
      open: true,
      onOpenChange: () => {},
      document: {
        id: "metadata-preserved",
        title: "Record title",
        status: "Published",
        amountCents: 125000,
        filePath,
      },
    }),
  );
}

it("withholds all 90 exact paths and configured-origin absolute links", () => {
  expect(inventory.files).toHaveLength(90);
  for (const file of inventory.files) {
    for (const url of [file.urlPath, `https://board.example.test${file.urlPath}`]) {
      expect(isWithheldDocumentUrl(url), url).toBe(true);
      expect(normalizeDocumentPreviewPath(url), url).toBeNull();
      expect(normalizeDocumentOriginalUrl(url), url).toBeNull();
      const markup = viewer(url);
      expect(markup, url).toContain(WITHHELD_DOCUMENT_MESSAGE);
      expect(markup, url).not.toContain("Download file");
      expect(markup, url).not.toContain("Open original file");
      expect(markup, url).not.toContain("document-viewer-frame-container");
      expect(markup, url).not.toContain("<iframe");
      expect(markup, url).toContain("metadata-preserved");
      expect(markup, url).toContain("Published");
      expect(markup, url).toContain("1,250.00");
    }
  }
});

it.each([
  "/documents/OR-2026-041.pdf?download=1#page=1",
  "documents/OR-2026-041.pdf",
  "/documents/%4fR-2026-041.pdf",
  "/documents/%254fR-2026-041.pdf",
  `/documents/%${"25".repeat(12)}4fR-2026-041.pdf`,
  "/%64ocuments/OR-2026-041.pdf",
  "/documents%2fOR-2026-041.pdf",
  "/documents%5cOR-2026-041.pdf",
  "/elsewhere/../documents/OR-2026-041.pdf",
  "/elsewhere/%2e%2e%2fdocuments/OR-2026-041.pdf",
  "/documents//OR-2026-041.pdf",
  "/documents/OR-2026-041.pdf/",
  "/DOCUMENTS/or-2026-041.PDF",
  "//board.example.test/documents/OR-2026-041.pdf",
  "https://board.example.test:443/documents/OR-2026-041.pdf?download=1",
  "https://board.example.test./documents/OR-2026-041.pdf",
  "https://user:password@board.example.test/documents/OR-2026-041.pdf",
])("has no preview or original fallback for variant %s", (url) => {
  expect(isWithheldDocumentUrl(url)).toBe(true);
  expect(normalizeDocumentPreviewPath(url)).toBeNull();
  expect(normalizeDocumentOriginalUrl(url)).toBeNull();
  const markup = viewer(url);
  expect(markup).toContain(WITHHELD_DOCUMENT_MESSAGE);
  expect(markup).not.toContain("<a ");
  expect(markup).not.toContain("document-viewer-frame-container");
});

it("recognizes exact provider aliases and the current browser origin, not a host suffix", () => {
  vi.stubEnv("NEXT_PUBLIC_VERCEL_URL", "candidate-a.vercel.app");
  vi.stubEnv("NEXT_PUBLIC_VERCEL_BRANCH_URL", "candidate-branch.vercel.app");
  vi.stubEnv("NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL", "approved-board.vercel.app");
  for (const host of [
    "candidate-a.vercel.app",
    "candidate-branch.vercel.app",
    "approved-board.vercel.app",
  ]) {
    expect(normalizeDocumentOriginalUrl(`https://${host}/documents/OR-2026-041.pdf`)).toBeNull();
  }
  expect(
    normalizeDocumentOriginalUrl(
      "https://current-alias.test/documents/OR-2026-041.pdf",
      "https://current-alias.test",
    ),
  ).toBeNull();
  const external = "https://another-project.vercel.app/documents/OR-2026-041.pdf";
  expect(normalizeDocumentOriginalUrl(external)).toBe(external);
});

it.each([
  "https://external.test/documents/OR-2026-041.pdf",
  "https://board.example.test.external.test/documents/OR-2026-041.pdf",
  "https://external.test/receipt.pdf?next=/documents/OR-2026-041.pdf",
  "https://board.example.test/other/OR-2026-041.pdf",
  "https://board.example.test/documents/OR-2026-041.pdf.backup",
  "/documents/approved-future-record.pdf",
])("preserves unrelated real document links: %s", (url) => {
  expect(isWithheldDocumentUrl(url)).toBe(false);
  expect(normalizeDocumentOriginalUrl(url)).toBe(url);
  const markup = viewer(url);
  expect(markup).toContain("Open original file");
  expect(markup).toContain("Download file");
  expect(markup).not.toContain(WITHHELD_DOCUMENT_MESSAGE);
});

it("keeps missing/unsafe records distinct from withheld ones without inferring from an ID", () => {
  for (const url of [
    undefined,
    "javascript:alert(1)",
    "data:application/pdf;base64,test",
    "/documents/%broken.pdf",
  ]) {
    expect(viewer(url)).toContain("Document preview unavailable.");
    expect(viewer(url)).not.toContain(WITHHELD_DOCUMENT_MESSAGE);
    expect(viewer(url)).not.toContain("Open original file");
  }
  expect(
    projectDocumentPreviewRecord({ id: "OR-2026-041", label: "Metadata only" }).filePath,
  ).toBeUndefined();
  const url = "/documents/%4fR-2026-041.pdf";
  const record = projectDocumentPreviewRecord({
    id: "one",
    label: "Project record",
    filePath: url,
  });
  expect(record.filePath).toBe(url);
  expect(viewer(record.filePath)).toContain(WITHHELD_DOCUMENT_MESSAGE);
});

it("project cards preserve unrelated external and approved local file actions", () => {
  for (const url of [
    "/documents/approved-record.pdf",
    "https://external.test/documents/OR-2026-041.pdf",
  ]) {
    const project = CURRENT_PUBLICATION.projects[0]!;
    const publication = {
      ...CURRENT_PUBLICATION,
      projects: [
        {
          ...project,
          published: true,
          details: {
            ...project.details!,
            documents: [{ id: "approved", label: "Approved record", filePath: url }],
          },
        },
      ],
    };
    const markup = renderToStaticMarkup(
      createElement(ProjectsShowcase, {
        publication,
        term: { ...PUBLIC_TERMS[0]!, isCurrent: true },
      }),
    );
    expect(markup).toContain(`href="${url}"`);
    expect(markup).toContain("View document");
  }
});
