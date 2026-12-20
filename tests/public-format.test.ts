import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/public/cache", () => ({
  cachePublicRead: (_key: string, _tags: string[], read: unknown) => read,
}));

import { RecordsArchive } from "@/components/public/records-archive";
import { TransparencyReports } from "@/components/public/transparency-reports";
import { livePublicBoardRepository } from "@/domain/live-public-board";
import { formatPublicDate, formatPublicIsoDate } from "@/lib/public-format";

const testTerm = {
  id: "TERM-format-test",
  council_id: "fte-ssc",
  slug: "format-test",
  academic_year: "2026-2027",
  name: "First Semester",
  starts_on: "2026-08-01",
  ends_on: "2026-12-19",
  publication_status: "published",
  is_current: true,
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("public date formatting and ISO metadata (#419, #435)", () => {
  it("validates literal calendar dates on zoned ISO timestamps before Asia/Manila formatting", () => {
    expect(formatPublicDate("2026-02-30T12:00:00Z")).toBe("2026-02-30T12:00:00Z");
    expect(formatPublicIsoDate("2026-02-30T12:00:00Z")).toBeNull();

    expect(formatPublicDate("2025-02-29T12:00:00Z")).toBe("2025-02-29T12:00:00Z");
    expect(formatPublicIsoDate("2025-02-29T12:00:00Z")).toBeNull();

    expect(formatPublicDate("2026-04-31T08:00:00+08:00")).toBe("2026-04-31T08:00:00+08:00");
    expect(formatPublicIsoDate("2026-04-31T08:00:00+08:00")).toBeNull();

    expect(formatPublicDate("2026-02-30")).toBe("2026-02-30");
    expect(formatPublicIsoDate("2026-02-30")).toBeNull();
  });

  it("preserves valid leap dates and valid Manila timezone day crossings", () => {
    expect(formatPublicDate("2026-02-28T18:00:00Z")).toBe("1 Mar 2026");
    expect(formatPublicIsoDate("2026-02-28T18:00:00Z")).toBe("2026-03-01");

    expect(formatPublicDate("2024-02-29T12:00:00Z")).toBe("29 Feb 2024");
    expect(formatPublicIsoDate("2024-02-29T12:00:00Z")).toBe("2024-02-29");
  });

  it("formats valid legacy dates to ISO and returns null for yearless or invalid month tokens", () => {
    expect(formatPublicIsoDate("20 Aug 2026")).toBe("2026-08-20");
    expect(formatPublicIsoDate("10 Sep 2026")).toBe("2026-09-10");
    expect(formatPublicIsoDate("3 Sept 2026")).toBe("2026-09-03");
    expect(formatPublicIsoDate("15 Sep")).toBeNull();
    expect(formatPublicIsoDate("03 Sepjunk 2026")).toBeNull();
  });

  it("preserves impossible timestamps across live projection and rendering for Records and Reports", async () => {
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("SUPABASE_ANON_KEY", "test-anon");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-role");

    const recordRows = [
      {
        id: "RS-BAD-TS",
        title: "Impossible timestamp record",
        type: "Resolution",
        doc_date: "2026-02-30T12:00:00Z",
        file_path: null,
      },
      {
        id: "RS-MANILA-CROSS",
        title: "Manila crossing record",
        type: "Resolution",
        doc_date: "2026-02-28T18:00:00Z",
        file_path: null,
      },
      {
        id: "RS-LEAP",
        title: "Leap day record",
        type: "Resolution",
        doc_date: "2024-02-29T12:00:00Z",
        file_path: null,
      },
    ];
    const reportRows = [
      {
        id: "RP-BAD-TS",
        title: "Impossible timestamp report",
        type: "Annual Report",
        doc_date: "2026-02-30T12:00:00Z",
        file_path: null,
      },
      {
        id: "RP-MANILA-CROSS",
        title: "Manila crossing report",
        type: "Annual Report",
        doc_date: "2026-02-28T18:00:00Z",
        file_path: null,
      },
      {
        id: "RP-LEAP",
        title: "Leap day report",
        type: "Annual Report",
        doc_date: "2024-02-29T12:00:00Z",
        file_path: null,
      },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const name = new URL(String(input)).pathname.split("/").at(-1);
        if (name === "academic_terms") return Response.json([testTerm]);
        if (name === "official_records") return Response.json(recordRows);
        if (name === "reports") return Response.json(reportRows);
        return Response.json([]);
      }),
    );

    const board = await livePublicBoardRepository.getPublicBoard("format-test");
    if (board.state !== "ready") throw new Error("Expected ready board");

    expect(board.publication.records.map((r) => [r.id, r.date])).toEqual([
      ["RS-BAD-TS", "2026-02-30T12:00:00Z"],
      ["RS-MANILA-CROSS", "1 Mar 2026"],
      ["RS-LEAP", "29 Feb 2024"],
    ]);
    expect(board.publication.reports.map((r) => [r.id, r.date])).toEqual([
      ["RP-BAD-TS", "2026-02-30T12:00:00Z"],
      ["RP-MANILA-CROSS", "1 Mar 2026"],
      ["RP-LEAP", "29 Feb 2024"],
    ]);

    const recordsMarkup = renderToStaticMarkup(createElement(RecordsArchive, board));
    const reportsMarkup = renderToStaticMarkup(createElement(TransparencyReports, board));

    expect(recordsMarkup).toContain(
      '<span class="public-record-meta-date">2026-02-30T12:00:00Z</span>',
    );
    expect(recordsMarkup).not.toContain("2 Mar 2026");
    expect(recordsMarkup).not.toMatch(/datetime="2026-03-02"/i);
    expect(recordsMarkup).toMatch(
      /<time dateTime="2026-03-01" class="public-record-meta-date">1 Mar 2026<\/time>/i,
    );
    expect(recordsMarkup).toMatch(
      /<time dateTime="2024-02-29" class="public-record-meta-date">29 Feb 2024<\/time>/i,
    );

    expect(reportsMarkup).toContain(
      '<span class="public-report-row-date">2026-02-30T12:00:00Z</span>',
    );
    expect(reportsMarkup).not.toContain("2 Mar 2026");
    expect(reportsMarkup).not.toMatch(/datetime="2026-03-02"/i);
    expect(reportsMarkup).toMatch(
      /<time dateTime="2026-03-01" class="public-report-row-date">1 Mar 2026<\/time>/i,
    );
    expect(reportsMarkup).toMatch(
      /<time dateTime="2024-02-29" class="public-report-row-date">29 Feb 2024<\/time>/i,
    );
  });
});
