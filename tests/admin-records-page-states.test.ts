import { beforeEach, expect, it, vi } from "vitest";
import { createElement, isValidElement, Suspense, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { requireAdminSection } from "@/server/admin/permissions";
import type { AdminAccess } from "@/server/admin/permissions";
import type { LegacyDocumentEntry } from "@/domain/legacy-documents";

const reader = vi.hoisted(() => ({
  getCurrentTerm: vi.fn(),
  listRecords: vi.fn(),
  getAdminSettings: vi.fn(),
  listLegacyDocumentCatalog: vi.fn(),
}));
vi.mock("@/server/admin/permissions", () => ({ requireAdminSection: vi.fn() }));
vi.mock("@/server/admin/reader", () => ({
  adminReader: { for: () => reader },
}));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: () => reader }));
vi.mock("@/components/admin/records/records-helpers", () => ({ manilaToday: () => "2026-10-03" }));
vi.mock("@/components/admin/records/records-explorer", () => ({
  RecordsExplorer: ({ reports }: { reports: ReactNode }) =>
    createElement("div", { className: "rec-page" }, reports),
}));
vi.mock("@/components/admin/shared/legacy-document-list", () => ({
  LegacyDocumentList: () => null,
}));
vi.mock("@/components/admin/records/records-load-error", () => ({
  RecordsLoadError: () => createElement("div", { className: "rec-page" }, "Retry"),
  RecordsLoading: () => createElement("div", { className: "rec-page" }, "Loading records"),
}));

async function pageWrappers(node: ReactNode): Promise<number> {
  if (Array.isArray(node))
    return (await Promise.all(node.map(pageWrappers))).reduce((a, b) => a + b, 0);
  if (!isValidElement<{ children?: ReactNode; className?: string }>(node)) return 0;
  if (typeof node.type === "function") {
    const component = node.type as (props: {
      children?: ReactNode;
      className?: string;
    }) => ReactNode | Promise<ReactNode>;
    return pageWrappers(await component(node.props));
  }
  if ((node.type as unknown) === Suspense) return pageWrappers(node.props.children);
  return Number(node.props.className === "rec-page") + (await pageWrappers(node.props.children));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAdminSection).mockResolvedValue({
    sections: ["records", "finances"],
  } as AdminAccess);
  reader.listRecords.mockResolvedValue([]);
  reader.getCurrentTerm.mockResolvedValue({
    id: "TERM-2026-2027-FIRST",
    semester: "First Semester",
    academicYear: "2026-2027",
  });
  reader.getAdminSettings.mockResolvedValue({ allowCorrections: false });
  reader.listLegacyDocumentCatalog.mockResolvedValue({
    termId: "TERM-2026-2027-FIRST",
    entries: [],
  });
});

it.each([
  { scenario: "has access and legacy finance documents", allowed: true, hasDocuments: true },
  { scenario: "has access and an empty finance catalog", allowed: true, hasDocuments: false },
  { scenario: "lacks Finance access", allowed: false, hasDocuments: true },
])(
  "signposts the Finance catalog only when the Records admin $scenario",
  async ({ allowed, hasDocuments }) => {
    const financeEntry: LegacyDocumentEntry = {
      id: "LIQ-2026-029",
      title: "Planning ledger",
      type: "PDF",
      date: "2026-09-01",
      status: "Published",
      fileKind: "bundled",
    };
    vi.mocked(requireAdminSection).mockResolvedValue({
      sections: allowed ? ["records", "finances"] : ["records"],
    } as AdminAccess);
    reader.listLegacyDocumentCatalog.mockImplementation(async (section) => ({
      termId: "TERM-2026-2027-FIRST",
      entries: section === "finances" && hasDocuments ? [financeEntry] : [],
    }));
    const { default: page } = await import("../app/(admin)/admin/records/page");
    const wrapper = page() as React.ReactElement<{ children: React.ReactElement }>;
    const loader = wrapper.props.children.type as () => Promise<React.ReactElement>;
    const loaded = await loader();
    const markup = renderToStaticMarkup(loaded);
    const href = 'href="/admin/finances#legacy-finance-documents"';

    const termId = "TERM-2026-2027-FIRST";
    expect(reader.getCurrentTerm).toHaveBeenCalledOnce();
    expect(reader.listRecords).toHaveBeenCalledExactlyOnceWith(termId);
    expect(loaded.props).toMatchObject({
      term: { id: termId, label: "First Semester · AY 2026-2027" },
    });
    expect(reader.listLegacyDocumentCatalog.mock.calls).toEqual(
      allowed
        ? [
            ["records", termId],
            ["finances", termId],
          ]
        : [["records", termId]],
    );
    if (allowed && hasDocuments) {
      expect(markup).toContain(href);
      expect(markup).toContain("Manage legacy finance documents");
    } else {
      expect(markup).not.toContain(href);
    }
  },
);

it.each([true, false, null])(
  "keeps correction setting %s distinct on a usable register",
  async (setting) => {
    if (setting === null) reader.getAdminSettings.mockRejectedValueOnce(new Error("unavailable"));
    else reader.getAdminSettings.mockResolvedValueOnce({ allowCorrections: setting });
    const { default: page } = await import("../app/(admin)/admin/records/page");
    const wrapper = page() as React.ReactElement<{ children: React.ReactElement }>;
    const loader = wrapper.props.children.type as () => Promise<React.ReactElement>;
    expect((await loader()).props).toMatchObject({ records: [], allowCorrections: setting });
    expect(reader.getAdminSettings).toHaveBeenCalledExactlyOnceWith({
      requireCorrectionsFlag: true,
    });
  },
);

it("mounts one records page wrapper on successful loading", async () => {
  const { default: page } = await import(
    process.env.REC_PAGE_PREIMAGE ?? "../app/(admin)/admin/records/page"
  );
  expect(await pageWrappers(page())).toBe(1);
});

it("mounts one records page wrapper when loading fails", async () => {
  reader.listRecords.mockRejectedValue(new Error("private upstream details"));
  const { default: page } = await import(
    process.env.REC_PAGE_PREIMAGE ?? "../app/(admin)/admin/records/page"
  );
  expect(await pageWrappers(page())).toBe(1);
  expect(reader.getAdminSettings).not.toHaveBeenCalled();
});
