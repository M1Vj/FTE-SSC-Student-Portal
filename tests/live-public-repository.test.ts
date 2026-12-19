import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/public/cache", () => ({
  cachePublicRead: (_key: string, _tags: string[], read: (...args: unknown[]) => unknown) => read,
}));
import { getPublicBoardWithSettings } from "../src/domain/supabase-board-repository";
import { createSupabaseServerClient } from "../src/lib/supabase/server";
import { logger } from "../src/lib/logger";

const term = {
  id: "TERM-local-proof",
  council_id: "fte-ssc",
  slug: "local-proof",
  academic_year: "2026-2027",
  name: "First Semester",
  starts_on: "2026-08-01",
  ends_on: "2026-12-19",
  publication_status: "published",
  is_current: true,
  opening_cents: 10000,
};
function live(fetcher: typeof fetch) {
  vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("SUPABASE_ANON_KEY", "local-demo-anon");
  vi.stubGlobal("fetch", fetcher);
}
function rows(table: string) {
  if (table === "academic_terms") return [term];
  if (table === "site_settings")
    return [{ council_id: "fte-ssc", board_title: "Local database proof" }];
  if (table === "expenses")
    return [
      {
        receipt: "DB-ONLY-RECEIPT",
        description: "Database expense",
        category: "Supplies",
        amount_cents: 1250,
        status: "Published",
        transacted_on: "2026-09-01",
        posted_on: "2026-09-02",
        term_id: term.id,
        file_path: null,
      },
    ];
  return [];
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
describe("configured public reads", () => {
  it("serves database evidence rather than fixture evidence with only the anon key", async () => {
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      expect(new Headers(init?.headers).get("apikey")).toBe("local-demo-anon");
      const url = new URL(String(input));
      return Response.json(rows(url.pathname.split("/").at(-1)!));
    });
    live(fetcher);
    const { board, settings } = await getPublicBoardWithSettings("local-proof");
    expect(board.state).toBe("ready");
    if (board.state !== "ready") throw new Error("Expected live board");
    expect(board.term.id).toBe(term.id);
    expect(board.publication.expenses.map((row) => row.receipt)).toEqual(["DB-ONLY-RECEIPT"]);
    expect(board.publication.funds.outflowCents).toBe(1250);
    expect(board.publication.funds.inflowCents).toBeNull();
    expect(settings.boardTitle).toBe("Local database proof");
  });
  it("does not replace an unavailable live database with fixture evidence", async () => {
    live(
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    await expect(getPublicBoardWithSettings()).rejects.toThrow();
  });
  it("logs the bounded PostgREST status, code and message without logging keys", async () => {
    const warning = vi.spyOn(logger, "warn").mockImplementation(() => {});
    live(
      vi.fn(async () =>
        Response.json(
          {
            code: "42703",
            message: "column projects.missing does not exist",
            details: "private detail",
          },
          { status: 400 },
        ),
      ),
    );
    await expect(createSupabaseServerClient()!.rest("projects?select=missing")).rejects.toThrow();
    expect(warning).toHaveBeenCalledWith("supabase_rest_error", {
      status: 400,
      code: "42703",
      message: "column projects.missing does not exist",
    });
    expect(JSON.stringify(warning.mock.calls)).not.toContain("local-demo-anon");
    expect(JSON.stringify(warning.mock.calls)).not.toContain("private detail");
  });
});
