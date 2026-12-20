import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/public/cache", () => ({
  cachePublicRead: (_key: string, _tags: string[], read: unknown) => read,
}));
import { livePublicBoardRepository } from "../src/domain/live-public-board";
import { logger } from "../src/lib/logger";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { OfficerDirectory } from "@/components/public/officer-directory";

const term = {
  id: "TERM-offatt",
  council_id: "fte-ssc",
  slug: "offatt",
  academic_year: "2026-2027",
  name: "First Semester",
  starts_on: "2026-08-01",
  ends_on: "2026-12-19",
  publication_status: "published",
  is_current: true,
};
const details = Array.from({ length: 8 }, (_, index) => ({
  officer_id: "X",
  meeting_id: `M-${index + 1}`,
  meeting_date: `2026-09-${String(index + 1).padStart(2, "0")}`,
  meeting_type: "Regular",
  meeting_title: `Council session ${index + 1}`,
  status: index < 3 ? "Present" : index === 3 ? "Late" : null,
})).reverse();

function mockLive(
  response: () => Response | Promise<Response>,
  aggregates = [{ officer_id: "X", held_count: 8, attended_count: 4 }],
  officerOverrides: Partial<{
    committee: string;
    email: string;
    office_hours: string;
  }> = {},
) {
  vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("SUPABASE_ANON_KEY", "test-anon");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-server-key");
  const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const name = new URL(String(input)).pathname.split("/").at(-1);
    if (name === "public_officer_meeting_attendance") {
      expect(new Headers(init?.headers).get("apikey")).toBe("test-anon");
      return response();
    }
    if (name === "academic_terms") return Response.json([term]);
    if (name === "officers")
      return Response.json([
        {
          id: "X",
          name: "President X",
          position: "President",
          committee: "",
          email: "",
          office_hours: "",
          ...officerOverrides,
        },
      ]);
    if (name === "public_officer_attendance") return Response.json(aggregates);
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("public officer meeting attendance", () => {
  it("uses only this officer's details when the independent aggregate omits them (#76)", async () => {
    mockLive(
      () =>
        Response.json([
          ...details.slice(0, 2).map((row) => ({ ...row, status: "Present" })),
          ...details.map((row) => ({ ...row, officer_id: "Y" })),
        ]),
      [],
    );
    const board = await livePublicBoardRepository.getPublicBoard("offatt");
    if (board.state !== "ready") throw new Error("Expected board");
    const markup = renderToStaticMarkup(createElement(OfficerDirectory, board));
    expect(markup).toContain("Present 2 · 100%");
    expect(markup).not.toContain("Not recorded");
  });
  it("deduplicates detail rows and retains null statuses without inventing aggregate attendance (#76)", async () => {
    const rows = [
      { ...details[0], meeting_id: "one", status: null },
      { ...details[0], meeting_id: "two", status: "Excused" },
    ];
    mockLive(() => Response.json([...rows, ...rows]));
    const board = await livePublicBoardRepository.getPublicBoard("offatt");
    if (board.state !== "ready") throw new Error("Expected board");
    const markup = renderToStaticMarkup(createElement(OfficerDirectory, board));
    expect(markup).toContain("Excused 1 · 50%");
    expect(markup).toContain("Not recorded 1 · 50%");
    expect(markup).not.toContain("Present 4");
  });
  it.each([0, 2, 9])(
    "uses the collected detail set when it contains %i meetings (#76)",
    async (count) => {
      mockLive(() =>
        Response.json(
          Array.from({ length: count }, (_, i) => ({
            ...details[0],
            meeting_id: `coherent-${i}`,
            status: "Present",
          })),
        ),
      );
      const board = await livePublicBoardRepository.getPublicBoard("offatt");
      if (board.state !== "ready") throw new Error("Expected board");
      const markup = renderToStaticMarkup(createElement(OfficerDirectory, board));
      const noscript = markup.match(/<noscript>([\s\S]*?)<\/noscript>/)?.[1] ?? "";
      expect(noscript).toContain('aria-label="Officer contact details"');
      if (count) {
        expect(markup).toContain(`Present ${count} · 100%`);
        expect(noscript).toContain("<details>");
        expect(noscript).toContain("<dt>Attendance</dt>");
        expect(noscript).toContain(`Present ${count} · 100%`);
      } else {
        expect(markup).not.toContain("Present 4");
        expect(noscript).toContain("President X · President");
        expect(noscript).not.toContain("<details>");
        expect(noscript).not.toContain("<dt>Attendance</dt>");
        expect(noscript).not.toContain("<span>—</span>");
      }
      expect(markup).not.toContain("Not recorded");
    },
  );

  it.each([
    [
      "committee",
      { committee: "Executive Committee" },
      "<dt>Committee</dt><dd>Executive Committee</dd>",
    ],
    [
      "email",
      { email: "president@vsu.edu.ph" },
      '<dt>Email</dt><dd><a href="mailto:president@vsu.edu.ph">president@vsu.edu.ph</a></dd>',
    ],
    ["office hours", { office_hours: "Mon 2:00 PM" }, "<dt>Office hours</dt><dd>Mon 2:00 PM</dd>"],
  ] as const)(
    "keeps noscript contact disclosure for %s while hiding zero attendance (#438)",
    async (_label, overrides, expectedContact) => {
      mockLive(() => Response.json([]), [], overrides);
      const board = await livePublicBoardRepository.getPublicBoard("offatt");
      if (board.state !== "ready") throw new Error("Expected board");
      const markup = renderToStaticMarkup(createElement(OfficerDirectory, board));
      const noscript = markup.match(/<noscript>([\s\S]*?)<\/noscript>/)?.[1] ?? "";

      expect(noscript).toContain("<details>");
      expect(noscript).toContain("<summary>Contact President X · President</summary>");
      expect(noscript).toContain(expectedContact);
      expect(noscript).not.toContain("<dt>Attendance</dt>");
      expect(noscript).not.toContain("<span>—</span>");
    },
  );
  it("maps 8 held meetings and only Present/Late into 4 attended, without private fields", async () => {
    const fetcher = mockLive(() =>
      Response.json([...details, ...details.map((row) => ({ ...row, officer_id: "Y" }))]),
    );
    const board = await livePublicBoardRepository.getPublicBoard("offatt");
    if (board.state !== "ready") throw new Error("Expected board");
    expect(board.publication.meetings).toHaveLength(8);
    expect(board.publication.meetings[0]).toEqual({
      id: "M-8",
      termId: term.id,
      date: "2026-09-08",
      type: "Regular",
      title: "Council session 8",
    });
    const records = board.publication.attendance.filter((row) => row.personId === "X");
    expect(records).toHaveLength(8);
    expect(records.filter((row) => row.status === "Present" || row.status === "Late")).toHaveLength(
      4,
    );
    expect(records.filter((row) => row.status === "Present")).toHaveLength(3);
    expect(records.filter((row) => row.status === "Late")).toHaveLength(1);
    expect(records.filter((row) => row.status === undefined)).toHaveLength(4);
    expect(records.filter((row) => row.status === "Unexcused")).toHaveLength(0);
    expect(board.publication.officerAttendance).toEqual([
      { personId: "X", heldCount: 8, attendedCount: 4 },
    ]);
    expect(
      fetcher.mock.calls.some(([input]) =>
        /\/meetings\?|\/meeting_attendance\?/.test(String(input)),
      ),
    ).toBe(false);
  });

  it("preserves Unexcused returned for a legacy stored Absent row", async () => {
    mockLive(() => Response.json([{ ...details[0], status: "Unexcused" }]));
    const board = await livePublicBoardRepository.getPublicBoard("offatt");
    if (board.state !== "ready") throw new Error("Expected board");
    expect(board.publication.attendance).toHaveLength(1);
    expect(board.publication.attendance[0].status).toBe("Unexcused");
    expect(board.publication.officerAttendance?.[0]).toEqual({
      personId: "X",
      heldCount: 8,
      attendedCount: 4,
    });
  });

  it.each([404, 500])("silently preserves totals when details return HTTP %i", async (status) => {
    const warning = vi.spyOn(logger, "warn");
    const error = vi.spyOn(console, "error");
    const fetcher = mockLive(() =>
      Response.json({ code: "PGRST202", message: "missing function" }, { status }),
    );
    const board = await livePublicBoardRepository.getPublicBoard("offatt");
    if (board.state !== "ready") throw new Error("Expected board");
    expect(board.publication.meetings).toEqual([]);
    expect(board.publication.attendance).toEqual([]);
    expect(board.publication.officerAttendance?.[0]).toEqual({
      personId: "X",
      heldCount: 8,
      attendedCount: 4,
    });
    expect(warning).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(
      fetcher.mock.calls.some(([input]) =>
        String(input).includes("/rpc/public_officer_meeting_attendance?"),
      ),
    ).toBe(true);
  });

  it.each(["offline", "malformed"])("falls back for %s details", async (failure) => {
    const fetcher = mockLive(() => {
      if (failure === "offline") throw new Error("offline");
      return Response.json([{ ...details[0], status: "private-invalid-status" }]);
    });
    const board = await livePublicBoardRepository.getPublicBoard("offatt");
    if (board.state !== "ready") throw new Error("Expected board");
    expect(board.publication.meetings).toEqual([]);
    expect(board.publication.attendance).toEqual([]);
    expect(board.publication.officerAttendance?.[0].attendedCount).toBe(4);
    expect(
      fetcher.mock.calls.some(([input]) =>
        String(input).includes("/rpc/public_officer_meeting_attendance?"),
      ),
    ).toBe(true);
  });

  it("keeps the SQL projection scoped and read-only with both hardened overloads", () => {
    const sql = readFileSync(
      "supabase/migrations/20261016000101_public_officer_meeting_attendance.sql",
      "utf8",
    )
      .replace(/--[^\n]*/g, "")
      .toLowerCase();
    for (const signature of ["p_term_key text", "p_term_id uuid"]) {
      expect(sql).toContain(`public.public_officer_meeting_attendance(${signature})`);
    }
    expect(sql.match(/security definer set search_path = ''/g)).toHaveLength(2);
    expect(sql).toContain("o.term_id = t.id and o.council_id = t.council_id and o.active");
    expect(sql).toContain("m.term_id = t.id and m.council_id = t.council_id");
    expect(sql).toContain("m.meeting_date < (pg_catalog.now() at time zone 'asia/manila')::date");
    expect(sql).toContain("a.term_id = t.id and a.officer_id = o.id and a.meeting_id = m.id");
    expect(sql).toContain("t.id = p_term_key and t.publication_status = 'published'");
    expect(sql).toContain(
      "when a.status in ('present', 'late', 'excused', 'unexcused') then a.status",
    );
    expect(sql).toMatch(/when a\.status = 'absent' then 'unexcused'\s+else null end/);
    expect(sql).toContain("order by m.meeting_date desc, m.id asc, o.id asc");
    for (const signature of ["text", "uuid"]) {
      expect(sql).toContain(
        `revoke all on function public.public_officer_meeting_attendance(${signature}) from public, anon, authenticated, service_role`,
      );
      expect(sql).toContain(
        `grant execute on function public.public_officer_meeting_attendance(${signature}) to anon, authenticated, service_role`,
      );
    }
    expect(sql).not.toMatch(/\bgrant\s+select|\b(notes|reason|agenda|location|recorded_at)\b/);
  });
});
