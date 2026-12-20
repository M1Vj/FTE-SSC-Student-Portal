import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { livePublicBoardRepository } from "../src/domain/live-public-board";
vi.mock("@/server/public/cache", () => ({
  cachePublicRead: (_key: string, _tags: string[], read: (...args: unknown[]) => unknown) => read,
}));
import sitemap from "../app/sitemap";
import { proxy } from "../proxy";
import { NextRequest } from "next/server";

const term = {
  id: "TERM-proof",
  council_id: "fte-ssc",
  slug: "proof",
  academic_year: "2026-2027",
  name: "First Semester",
  starts_on: "2026-08-01",
  ends_on: "2026-12-19",
  publication_status: "published",
  is_current: true,
  opening_cents: 12_000_000,
};
function setup(overrides: Record<string, unknown[]> = {}) {
  vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("SUPABASE_ANON_KEY", "local-only-anon");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-server-key");
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      const table = url.pathname.split("/rest/v1/")[1];
      expect(table).not.toBe("projects");
      const restricted = [
        "expenses",
        "rpc/public_project_details",
        "rpc/public_funds_snapshot",
      ].includes(table);
      const expectedKey = restricted ? "synthetic-server-key" : "local-only-anon";
      expect(new Headers(init?.headers).get("apikey")).toBe(expectedKey);
      expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${expectedKey}`);
      if (restricted) expect(init?.redirect).toBe("error");
      calls.push(table);
      const defaults: Record<string, unknown[]> = {
        academic_terms: [term],
        "rpc/public_funds_snapshot": [
          {
            term_id: term.id,
            opening_cents: term.opening_cents,
            published_spent_cents: 11_126_480,
            inflow_cents: "1500000",
            committed_cents: "1550000",
            spent_override_cents: null,
            spent_note: null,
          },
        ],
        expenses: [
          {
            receipt: "DB-only",
            description: "Supplies",
            category: "Supplies",
            transacted_on: null,
            posted_on: null,
            amount_cents: 11_126_480,
          },
        ],
        officers: [
          {
            id: "A",
            name: "Demo officer",
            email: "demo@fte-ssc.example",
            office_hours: "",
            position: "President",
            committee: "",
            portrait_path: "/images/officers/officer-1.webp",
          },
        ],
        "rpc/public_officer_attendance": [
          { officer_id: "A", held_count: "14", attended_count: "12" },
        ],
      };
      return Response.json(overrides[table] ?? defaults[table] ?? []);
    }),
  );
  return calls;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
describe("LIVEFIX live public evidence", () => {
  it("allows DB project slugs beyond fixture identities to reach the status-correct detail route", async () => {
    setup();
    const response = await proxy(new NextRequest("http://localhost:3011/projects/new-db-project"));
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });
  it("reconciles funds with the fixture equation using the live reader", async () => {
    setup();
    const result = await livePublicBoardRepository.getPublicBoard();
    expect(result.state).toBe("ready");
    if (result.state !== "ready") throw new Error("no board");
    expect(result.publication.funds).toMatchObject({
      openingCents: 12_000_000,
      inflowCents: 1_500_000,
      outflowCents: 11_126_480,
      committedCents: 1_550_000,
      availableCents: 823_520,
    });
  });
  it("keeps opening, inflow, commitments and available unavailable without a ledger row", async () => {
    setup({
      "rpc/public_funds_snapshot": [
        {
          term_id: term.id,
          opening_cents: null,
          inflow_cents: null,
          committed_cents: null,
          spent_override_cents: null,
          spent_note: null,
          published_spent_cents: 11_126_480,
        },
      ],
    });
    const result = await livePublicBoardRepository.getPublicBoard();
    if (result.state !== "ready") throw new Error("no board");
    expect(result.publication.funds).toMatchObject({
      openingCents: null,
      inflowCents: null,
      committedCents: null,
      availableCents: null,
      outflowCents: 11_126_480,
    });
  });
  it("maps portraits and only aggregate attendance; never requests raw meetings or attendance", async () => {
    const calls = setup();
    const result = await livePublicBoardRepository.getPublicBoard();
    if (result.state !== "ready") throw new Error("no board");
    expect(result.publication.people[0].portraitPath).toBe("/images/officers/officer-1.webp");
    expect(result.publication.officerAttendance).toEqual([
      { personId: "A", heldCount: 14, attendedCount: 12 },
    ]);
    expect(result.publication.meetings).toEqual([]);
    expect(result.publication.attendance).toEqual([]);
    expect(calls).not.toContain("meetings");
    expect(calls).not.toContain("meeting_attendance");
  });
  it("withholds unsafe live funds without hiding expense records", async () => {
    setup({
      "rpc/public_funds_snapshot": [
        {
          term_id: term.id,
          opening_cents: term.opening_cents,
          published_spent_cents: 11_126_480,
          inflow_cents: "9007199254740992",
          committed_cents: 0,
          spent_override_cents: null,
          spent_note: null,
        },
      ],
    });
    const board = await livePublicBoardRepository.getPublicBoard();
    expect(board).toMatchObject({
      state: "ready",
      publication: {
        funds: { outflowCents: null, availableCents: null },
        expenses: [{ receipt: "DB-only" }],
      },
    });
  });
  it("withholds amounts when safe inputs exceed precision before subtraction", async () => {
    setup({
      expenses: [],
      "rpc/public_funds_snapshot": [
        {
          term_id: term.id,
          opening_cents: Number.MAX_SAFE_INTEGER,
          inflow_cents: 2,
          committed_cents: 2,
          spent_override_cents: null,
          spent_note: null,
          published_spent_cents: 0,
        },
      ],
    });
    const board = await livePublicBoardRepository.getPublicBoard();
    expect(board).toMatchObject({
      state: "ready",
      publication: { funds: { openingCents: null, outflowCents: null, availableCents: null } },
    });
  });
  it("preserves receipts when a snapshot violates the nonnegative balance contract", async () => {
    setup({
      "rpc/public_funds_snapshot": [
        {
          term_id: term.id,
          opening_cents: 11_126_479,
          inflow_cents: 0,
          committed_cents: 0,
          spent_override_cents: null,
          spent_note: null,
          published_spent_cents: 11_126_480,
        },
      ],
    });
    const board = await livePublicBoardRepository.getPublicBoard();
    expect(board).toMatchObject({
      state: "ready",
      publication: {
        expenses: [{ receipt: "DB-only" }],
        funds: { outflowCents: null, availableCents: null },
      },
    });
  });
  it("builds the live sitemap from DB public slugs with current-term canonical URLs", async () => {
    setup({
      "rpc/public_project_details": [
        {
          id: "P",
          slug: "db-only",
          name: "Database project",
          status: "Completed",
          summary: "",
          details_public: true,
        },
        {
          id: "H",
          slug: "hidden",
          name: "Hidden",
          status: "Ongoing",
          summary: "",
          details_public: false,
        },
      ],
      events: [
        {
          id: "E",
          slug: "db-event",
          title: "DB event",
          event_date: "2026-10-01",
          location: "",
          summary: "",
          cover: "",
          image_description: "",
          published: true,
        },
      ],
    });
    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls.some((url) => url.endsWith("/projects/db-only"))).toBe(true);
    expect(urls.some((url) => url.endsWith("/events/db-event"))).toBe(true);
    expect(
      urls.some(
        (url) =>
          url.includes("hidden") ||
          url.includes("project-basa") ||
          url.includes("peer-mentors-workshop"),
      ),
    ).toBe(false);
  });
});
