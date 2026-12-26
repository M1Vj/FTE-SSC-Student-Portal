import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SamplePreviewProvider } from "@/components/ui/sample-preview";
import {
  fixturePublicBoardRepository,
  HISTORICAL_TERM_ID,
  HISTORICAL_TERM_SLUG,
} from "@/domain/public-board-fixture";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";
import HomePage from "../app/(site)/(public)/page";
import Dashboard from "../app/(admin)/admin/page";

const reads = vi.hoisted(() => ({
  board: vi.fn(),
  uploads: vi.fn(),
  settings: vi.fn(),
  store: {
    listAudit: vi.fn(),
    listMessages: vi.fn(),
    listExpenses: vi.fn(),
    listRecords: vi.fn(async () => [
      {
        id: "REC-1",
        title: "Minutes awaiting review",
        status: "Needs review",
        docDate: "2026-05-01",
      },
    ]),
    getCurrentTerm: vi.fn(async () => ({
      id: "midyear",
      academicYear: "2031-2032",
      semester: "Midyear",
    })),
  },
}));
vi.mock("server-only", () => ({}));
vi.mock("@/domain/supabase-board-repository", () => ({
  getPublicBoardWithSettings: reads.board,
  publicBoardRepository: {
    getPublishedTerms: () => fixturePublicBoardRepository.getPublishedTerms(),
  },
}));
vi.mock("@/components/public/public-site-settings", () => ({
  getRenderedSiteSettings: reads.settings,
}));
vi.mock("@/server/admin/document-uploads", () => ({ publicUploadedDocuments: reads.uploads }));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: () => reads.store }));
vi.mock("@/server/admin/permissions", () => ({
  requireAdminSection: async () => ({
    sections: ["dashboard", "records"],
    isSuperAdmin: false,
    displayName: "Test officer",
    email: "viewer@example.test",
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  reads.settings.mockResolvedValue({
    ...DEFAULT_SITE_SETTINGS,
    sections: ["funds", "documents"],
    showEvents: false,
    amountMasking: "all",
  });
  reads.board.mockReset().mockImplementation(async (term?: string) => ({
    board: await fixturePublicBoardRepository.getPublicBoard(term),
  }));
  reads.uploads.mockResolvedValue([]);
  reads.store.listAudit.mockResolvedValue([]);
});

async function home(term?: string) {
  const page = await HomePage({ params: Promise.resolve({ term }) });
  return renderToStaticMarkup(createElement(SamplePreviewProvider, null, page));
}

describe("semester and publication recovery", () => {
  it("offers only published semesters when no current semester is set", async () => {
    const terms = await fixturePublicBoardRepository.getPublishedTerms();
    const past = terms.find((term) => term.id === HISTORICAL_TERM_ID)!;
    reads.board.mockResolvedValueOnce({
      board: {
        state: "no-current-publication",
        terms: [
          past,
          { ...past, id: "hidden", slug: "private-term", publicationStatus: "archived" },
        ],
      },
    });
    const html = await home();
    expect(html).toContain("No current semester");
    expect(html).toContain(`href="/?term=${HISTORICAL_TERM_SLUG}"`);
    expect(html).toContain("Second Semester · AY 2025–26");
    expect(html).toContain('href="/contact"');
    expect(html).not.toMatch(/private-term|Publication has not begun/);
    expect(reads.uploads).not.toHaveBeenCalled();
  });

  it("distinguishes no published semesters from a records outage", async () => {
    reads.board
      .mockResolvedValueOnce({ board: { state: "no-current-publication", terms: [] } })
      .mockResolvedValueOnce({ board: { state: "unavailable", terms: [] } });
    const empty = await home();
    expect(empty).toContain("No semesters are published");
    expect(empty).toContain('href="/contact"');
    const failed = await home();
    expect(failed).toContain("<h1>Public records are temporarily unavailable.</h1>");
    expect(failed).toContain('role="status"');
    expect(failed).toContain('href="/contact"');
    expect(failed).toContain("Try again");
    expect(failed).not.toContain("No semesters are published");
    expect(reads.uploads).not.toHaveBeenCalled();
  });

  it.each([
    ["finances", "Finance", "meetings", "funds"],
    ["meetings", "Meeting", "finances", "documents"],
  ])(
    "keeps the selected semester and sibling uploads during a %s failure",
    async (failed, label, sibling, anchor) => {
      reads.uploads.mockImplementation(async (section: string) => {
        if (section === failed) throw new Error("private upload error");
        return [{ id: "file-1", name: "Published minutes", type: "application/pdf", bytes: 42 }];
      });
      const html = await home(HISTORICAL_TERM_SLUG);
      for (const section of [failed, sibling]) {
        expect(reads.uploads).toHaveBeenCalledWith(section, { termId: HISTORICAL_TERM_ID });
      }
      expect(html).toContain(`${label} uploads are temporarily unavailable.`);
      expect(html).toContain(`action="/#${anchor}"`);
      expect(html).toContain(`name="term" value="${HISTORICAL_TERM_SLUG}"`);
      expect(html).toContain(`href="/contact?term=${HISTORICAL_TERM_SLUG}"`);
      expect(html).toContain(`href="/api/documents/${sibling}/file-1"`);
      expect(html).toContain('data-term-context="past"');
      expect(html).not.toMatch(/private upload error|12,500\.00/);
      reads.uploads.mockResolvedValue([]);
      const recovered = await home(HISTORICAL_TERM_SLUG);
      expect(recovered).not.toContain("uploads are temporarily unavailable");
      expect(recovered).not.toContain("file-1");
    },
  );

  it("keeps a double outage distinct from an empty library on the current semester", async () => {
    const board = await fixturePublicBoardRepository.getPublicBoard();
    if (board.state !== "ready") throw new Error("Missing current board fixture");
    reads.board.mockResolvedValueOnce({
      board: {
        ...board,
        publication: {
          ...board.publication,
          records: [],
          reports: [],
          financeDocuments: [],
          expenses: [],
        },
      },
    });
    reads.uploads.mockRejectedValue(new Error("private transport failure"));
    const html = await home();
    expect(html).toContain('data-term-context="current"');
    expect(html).toContain("Finance uploads are temporarily unavailable.");
    expect(html).toContain("Meeting uploads are temporarily unavailable.");
    expect(html).not.toMatch(/No documents in this list|private transport failure/);
    expect(html).toContain('id="documents"');
    expect(html).toContain('id="records"');
  });

  it("does not read hidden upload sections or echo an unresolved requested slug", async () => {
    reads.settings.mockResolvedValueOnce({
      ...DEFAULT_SITE_SETTINGS,
      sections: ["hero"],
      showEvents: false,
    });
    const board = await fixturePublicBoardRepository.getPublicBoard();
    reads.board.mockResolvedValueOnce({ board: { ...board, requestedTermFound: false } });
    const html = await home(HISTORICAL_TERM_SLUG);
    expect(html).toContain("Showing the header selection.");
    expect(html).not.toContain(HISTORICAL_TERM_SLUG);
    expect(reads.uploads).not.toHaveBeenCalled();
  });
});

describe("dashboard activity isolation", () => {
  it("retains permitted actions and period if audit fails, then shows a real empty result", async () => {
    reads.store.listAudit.mockRejectedValueOnce(new Error("private audit error"));
    const page = await Dashboard();
    const html = renderToStaticMarkup(page);
    expect(html).toContain('href="/admin/records?id=REC-1"');
    expect(html).toContain("Midyear 2031–32");
    expect(html).toContain("Recent activity is temporarily unavailable.");
    expect(html).toContain("Reload dashboard");
    expect(html).not.toContain("No recent activity to show you.");
    expect(JSON.stringify(page)).not.toMatch(/private audit error|viewer@example/);
    expect(reads.store.listMessages).not.toHaveBeenCalled();
    expect(reads.store.listExpenses).not.toHaveBeenCalled();
    expect(renderToStaticMarkup(await Dashboard())).toContain("No recent activity to show you.");
  });

  it("does not handle a failed term lookup as an audit failure", async () => {
    reads.store.getCurrentTerm.mockRejectedValueOnce(new Error("term lookup failed"));
    const html = renderToStaticMarkup(await Dashboard());
    expect(html).toContain("Current term unavailable");
    expect(html).toContain("No recent activity to show you.");
    expect(html).not.toMatch(/term lookup failed|Recent activity is temporarily unavailable/);
    expect(reads.store.listRecords).not.toHaveBeenCalled();
  });

  it("still filters a delayed activity response before sending it to the client", async () => {
    const pending = Promise.withResolvers<unknown[]>();
    reads.store.listAudit.mockReturnValueOnce(pending.promise);
    const page = Dashboard();
    await vi.waitFor(() => expect(reads.store.listRecords).toHaveBeenCalledWith("midyear"));
    expect(reads.store.listAudit).toHaveBeenCalledExactlyOnceWith(200);
    const entry = {
      id: "audit-1",
      action: "record.create",
      entityType: "official_record",
      actor: "private@example.test",
      entityId: "REC-1",
      after: { title: "Audited minutes" },
      occurredAt: "2026-05-01T00:00:00Z",
    };
    pending.resolve([
      entry,
      {
        ...entry,
        id: "hidden",
        action: "account.invite",
        entityType: "account",
        entityId: "secret",
      },
    ]);
    const serialized = JSON.stringify(await page);
    expect(serialized).toContain("Someone added Audited minutes");
    expect(serialized).not.toContain("Someone added Minutes awaiting review");
    expect(serialized).not.toMatch(/private@example|secret|account.invite/);
  });
});
