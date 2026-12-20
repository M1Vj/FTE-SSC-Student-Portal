import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/public/cache", () => ({
  cachePublicRead: (_key: string, _tags: string[], read: (...args: unknown[]) => unknown) => read,
}));
import { getPublicBoardWithSettings } from "../src/domain/supabase-board-repository";
import {
  InvalidPublicEventArticleError,
  livePublicBoardRepository,
} from "../src/domain/live-public-board";
import { createSupabaseServerClient } from "../src/lib/supabase/server";
import { publicAmount, publicProject, publicPublication } from "../src/domain/amount-masking";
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
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-server-key");
  vi.stubGlobal("fetch", fetcher);
}
function rows(table: string) {
  if (table === "academic_terms") return [term];
  if (table === "site_settings")
    return [{ council_id: "fte-ssc", board_title: "Local database proof" }];
  if (table === "public_funds_snapshot")
    return [
      {
        term_id: term.id,
        opening_cents: null,
        inflow_cents: null,
        committed_cents: null,
        spent_override_cents: null,
        spent_note: null,
        published_spent_cents: 1250,
      },
    ];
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
  if (table === "public_project_details")
    return [
      {
        id: "P-page",
        council_id: "fte-ssc",
        slug: "page-project",
        name: "Page project",
        status: "Completed",
        summary: "Public page summary",
        details_public: true,
        card_meta_public: true,
        details: {
          sdgs: [4],
          owner: "Education Committee",
          timeline: "Sep–Dec 2026",
          budgetPlannedCents: 25000,
          linkedReceipts: ["DB-ONLY-RECEIPT"],
          budgetSpentCents: 1250,
          documents: [{ id: "DOC-PAGE", label: "Public report" }],
        },
        card_budget_spent_cents: null,
      },
      {
        id: "P-card",
        council_id: "fte-ssc",
        slug: "card-project",
        name: "Card-only project",
        status: "Ongoing",
        summary: "Card-only summary",
        details_public: false,
        card_meta_public: true,
        details: {
          sdgs: [4],
          owner: "Finance Committee",
          timeline: "Oct–Dec 2026",
        },
        card_budget_spent_cents: 1250,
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
  it("uses server credentials only for restricted records and still applies public amount privacy", async () => {
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      expect(url.pathname).not.toBe("/rest/v1/projects");
      const table = url.pathname.split("/").at(-1)!;
      const restricted = ["expenses", "public_project_details", "public_funds_snapshot"].includes(
        table,
      );
      const key = restricted ? "synthetic-server-key" : "local-demo-anon";
      expect(new Headers(init?.headers).get("apikey")).toBe(key);
      expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${key}`);
      if (restricted) {
        expect(init?.redirect).toBe("error");
        if (table === "public_project_details") {
          expect(url.pathname).toBe("/rest/v1/rpc/public_project_details");
          expect(url.searchParams.get("p_term_key")).toBe(term.id);
          expect(url.searchParams.get("council_id")).toBe("eq.fte-ssc");
        } else if (table === "public_funds_snapshot") {
          expect(url.pathname).toBe("/rest/v1/rpc/public_funds_snapshot");
          expect(url.searchParams.get("p_term_key")).toBe(term.id);
        } else {
          expect(url.searchParams.get("term_id")).toBe(`eq.${term.id}`);
          expect(url.searchParams.get("select")).toContain("academic_terms!inner(");
          expect(url.searchParams.get("academic_terms.publication_status")).toBe("eq.published");
          expect(url.searchParams.get("academic_terms.council_id")).toBe("eq.fte-ssc");
          if (table === "expenses") expect(url.searchParams.get("status")).toBe("eq.Published");
        }
      }
      return Response.json(rows(table));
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
    const displayed = publicPublication(board.publication, settings.amountMasking);
    expect(displayed.expenses[0].amountCents).toMatchObject({ masked: true });
    expect(displayed.expenses[0].amountCents).not.toHaveProperty("cents");
    const unmasked = publicPublication(board.publication, "off");
    expect(unmasked.expenses[0].amountCents.cents).toBe(1250);

    const cardOnly = displayed.projects.find((project) => project.id === "P-card")!;
    expect(cardOnly).not.toHaveProperty("cardBudgetSpentCents");
    expect(cardOnly.details).not.toHaveProperty("linkedReceipts");
    expect(cardOnly.details?.budgetSpentCents).toEqual(publicAmount(1250, settings.amountMasking));
    expect(cardOnly.details?.budgetSpentCents).not.toHaveProperty("cents");
    expect(JSON.stringify(cardOnly)).not.toMatch(/DB-ONLY-RECEIPT|1250/);
    expect(
      unmasked.projects.find((project) => project.id === "P-card")?.details?.budgetSpentCents,
    ).toEqual(publicAmount(1250, "off"));
    expect(displayed.projectDocumentLinks).toEqual([
      { receipts: ["DB-ONLY-RECEIPT"], documentIds: ["DOC-PAGE"] },
    ]);

    const pageProject = board.publication.projects.find((project) => project.id === "P-page")!;
    for (const mode of ["leading", "thousands", "all", "off"] as const) {
      const story = publicProject(pageProject, mode);
      expect(story.details?.budgetPlannedCents).toEqual(publicAmount(25000, mode));
      expect(story.details?.budgetSpentCents).toEqual(publicAmount(1250, mode));
      expect(story.details?.budgetVariance).toEqual(publicAmount(23750, mode));
      if (mode !== "off") {
        expect(story.details?.budgetPlannedCents).not.toHaveProperty("cents");
        expect(story.details?.budgetSpentCents).not.toHaveProperty("cents");
        expect(story.details?.budgetVariance).not.toHaveProperty("cents");
        expect(JSON.stringify(story)).not.toMatch(/25000|1250|23750/);
      }
    }
  });
  it.each<{
    label: string;
    listSpend: number;
    snapshotSpend: number | null;
    available: number | null;
    snapshotTerm?: string;
    override?: number;
  }>([
    {
      label: "same snapshot",
      listSpend: 130,
      snapshotSpend: 130,
      available: 200,
    },
    {
      label: "publication changed between reads",
      listSpend: 100,
      snapshotSpend: 130,
      available: null,
    },
    {
      label: "rollout before the migration cannot recover the existing override",
      listSpend: 100,
      snapshotSpend: null,
      available: null,
    },
    {
      label: "an unexpected term in the snapshot",
      listSpend: 130,
      snapshotSpend: 130,
      snapshotTerm: "other",
      available: null,
    },
    {
      label: "a coherent manual zero despite itemized drift",
      listSpend: 100,
      snapshotSpend: 130,
      override: 0,
      available: 330,
    },
  ])(
    "keeps a coherent available balance: $label",
    async ({ listSpend, snapshotSpend, available, snapshotTerm, override }) => {
      const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/").at(-1)!;
        if (table === "term_funds") throw new Error("Unexpected independent ledger read");
        if (table === "expenses") {
          return Response.json(rows(table).map((row) => ({ ...row, amount_cents: listSpend })));
        }
        if (table === "public_funds_snapshot") {
          expect(url.pathname).toBe("/rest/v1/rpc/public_funds_snapshot");
          expect(url.searchParams.get("p_term_key")).toBe(term.id);
          expect(new Headers(init?.headers).get("apikey")).toBe("synthetic-server-key");
          expect(init?.redirect).toBe("error");
          return snapshotSpend === null
            ? Response.json({ code: "PGRST202" }, { status: 404 })
            : Response.json([
                {
                  term_id: snapshotTerm ?? term.id,
                  opening_cents: 300,
                  inflow_cents: 100,
                  committed_cents: 70,
                  spent_override_cents: override ?? null,
                  spent_note: override === undefined ? null : "Audited zero",
                  published_spent_cents: snapshotSpend,
                },
              ]);
        }
        return Response.json(rows(table));
      });
      live(fetcher);
      const { board } = await getPublicBoardWithSettings("local-proof");
      if (board.state !== "ready") throw new Error("Expected live board");
      expect(board.publication.funds.availableCents).toBe(available);
      expect(board.publication.funds.outflowCents).toBe(
        available === null ? null : (override ?? listSpend),
      );
      expect(board.publication.funds.spentNote).toBe(
        override === undefined ? undefined : "Audited zero",
      );
      expect(board.publication.expenses[0]?.amountCents).toBe(listSpend);
      expect(board.publication.funds.committedCents).toBe(available === null ? null : 70);
      const requests = fetcher.mock.calls.map(([input]) => new URL(String(input)).pathname);
      expect(requests.filter((path) => path.endsWith("/public_funds_snapshot"))).toHaveLength(1);
      expect(requests.some((path) => path.endsWith("/term_funds"))).toBe(false);
    },
  );
  it("isolates a malformed event article to that event detail across healthy, fault, and recovery states", async () => {
    const validA = [{ heading: "Overview A", paragraphs: ["Healthy sibling A."] }];
    const validB = [{ heading: "Overview B", paragraphs: ["Healthy sibling B."] }];
    const restoredB = [{ heading: "Restored B", paragraphs: ["Restored sibling B."] }];
    let articleB: unknown = validB;
    const seenEventTables: string[] = [];
    live(async (input, init) => {
      const url = new URL(String(input));
      const table = url.pathname.split("/").at(-1)!;
      if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
        seenEventTables.push(table);
        expect(new Headers(init?.headers).get("apikey")).toBe("local-demo-anon");
        expect(new Headers(init?.headers).get("authorization")).toBe("Bearer local-demo-anon");
      }
      if (table !== "events") return Response.json(rows(table));
      return Response.json([
        {
          id: "EVT-A",
          slug: "assembly-a",
          title: "Assembly A",
          event_date: "2026-10-15",
          location: "Main Hall",
          summary: "Healthy assembly A",
          cover: "/cover-a.webp",
          image_description: "Main Hall",
          published: true,
          article: validA,
        },
        {
          id: "EVT-B",
          slug: "assembly-b",
          title: "Assembly B",
          event_date: "2026-10-10",
          location: "Auditorium",
          summary: "Sibling assembly B",
          cover: "/cover-b.webp",
          image_description: "Auditorium",
          published: true,
          ...(articleB === undefined ? {} : { article: articleB }),
        },
        {
          id: "EVT-DRAFT",
          slug: "draft-assembly",
          title: "Draft Assembly",
          event_date: "2026-10-05",
          location: "Room",
          summary: "Draft",
          cover: "",
          image_description: "",
          published: false,
          article: { invalid: "draft-only" },
        },
      ]);
    });

    for (const [candidate, valid] of [
      [validB, true],
      [[], true],
      [undefined, true],
      [null, false],
      [[{ heading: "   ", paragraphs: ["Blank heading."] }], false],
      [[{ heading: "Overview B", paragraphs: [] }], false],
      [[{ heading: "Overview B", paragraphs: ["Valid.", " \t\n "] }], false],
      [{}, false],
      ["not-an-array", false],
      [[...validB, { heading: "Bad", paragraphs: [1] }], false],
      [restoredB, true],
    ] as const) {
      articleB = candidate;
      const expectedArticle = valid ? (candidate ?? []) : [];
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-server-key");
      const board = await livePublicBoardRepository.getPublicBoard();
      if (board.state !== "ready") throw new Error("Expected live board");
      expect(board.publication.funds.outflowCents).toBe(1250);
      expect(board.publication.projects.map((project) => project.id)).toContain("P-card");
      expect(board.publication.events).toMatchObject([
        { id: "EVT-A", article: validA },
        { id: "EVT-B", article: expectedArticle },
      ]);

      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", undefined);
      const events = await livePublicBoardRepository.getPublicEvents();
      if (events.state !== "ready") throw new Error("Expected live events");
      expect(Object.keys(events.publication)).toEqual(["events"]);
      expect("invalidArticleIds" in events).toBe(false);
      expect(events.publication.events).toMatchObject([
        { id: "EVT-A", article: validA },
        { id: "EVT-B", article: expectedArticle },
      ]);

      const healthyA = await livePublicBoardRepository.getPublicEvent("assembly-a");
      if (healthyA.state !== "ready") throw new Error("Expected healthy event A");
      expect("invalidArticleIds" in healthyA).toBe(false);
      expect(healthyA.event).toMatchObject({ id: "EVT-A", article: validA });

      const missing = await livePublicBoardRepository.getPublicEvent("missing-assembly");
      if (missing.state !== "ready") throw new Error("Expected ready missing event lookup");
      expect(missing.event).toBeUndefined();

      const targetB = livePublicBoardRepository.getPublicEvent("assembly-b");
      if (valid) {
        await expect(targetB).resolves.toMatchObject({
          state: "ready",
          event: { id: "EVT-B", article: expectedArticle },
        });
      } else {
        await expect(targetB).rejects.toThrow(InvalidPublicEventArticleError);
      }
    }
    expect(seenEventTables.every((table) => table === "academic_terms" || table === "events")).toBe(
      true,
    );
  });

  it("fails closed for restricted reads when the server key is missing", async () => {
    const fetcher = vi.fn(async (input: string | URL | Request) =>
      Response.json(rows(new URL(String(input)).pathname.split("/").at(-1)!)),
    );
    live(fetcher);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", undefined);
    await expect(getPublicBoardWithSettings()).rejects.toThrow("configuration is unavailable");
    for (const [input] of fetcher.mock.calls) {
      expect(new URL(String(input)).pathname).not.toMatch(
        /\/(expenses|projects|public_project_details|public_funds_snapshot|term_funds)$/,
      );
    }
  });
  it("fails closed without a raw projects fallback when rpc/public_project_details fails", async () => {
    const warning = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const paths: string[] = [];
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      paths.push(url.pathname);
      const table = url.pathname.split("/").at(-1)!;
      if (table === "public_project_details") {
        expect(init?.redirect).toBe("error");
        expect(new Headers(init?.headers).get("apikey")).toBe("synthetic-server-key");
        return Response.json(
          {
            code: "42501",
            message: "rpc denied for synthetic-server-key and local-demo-anon",
          },
          { status: 403 },
        );
      }
      return Response.json(rows(table));
    });
    live(fetcher);
    await expect(getPublicBoardWithSettings("local-proof")).rejects.toThrow(
      "Supabase REST request failed (403)",
    );
    expect(paths).not.toContain("/rest/v1/projects");
    expect(warning).toHaveBeenCalledWith("supabase_rest_error", {
      status: 403,
      code: "42501",
      message: "rpc denied for [redacted] and [redacted]",
    });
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
  it("redacts service-role and anon keys from service-client errors", async () => {
    const syntheticAnonKey = "inert-synthetic-anon-placeholder";
    const syntheticServiceKey = "inert-synthetic-service-placeholder";
    const warning = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      expect(url.origin).toBe("https://redaction-test.invalid");
      expect(url.pathname).toBe("/rest/v1/expenses");
      expect(init?.redirect).toBe("error");
      expect(new Headers(init?.headers).get("apikey")).toBe(syntheticServiceKey);
      expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${syntheticServiceKey}`);
      return Response.json(
        {
          code: "42501",
          message:
            `expenses denied: ${syntheticServiceKey} / ${syntheticAnonKey}; ` +
            `retry ${syntheticServiceKey} / ${syntheticAnonKey} blocked`,
          details: `private detail ${syntheticServiceKey} ${syntheticAnonKey}`,
          hint: `private hint ${syntheticServiceKey}`,
        },
        { status: 403 },
      );
    });
    vi.stubEnv("SUPABASE_URL", "https://redaction-test.invalid");
    vi.stubEnv("SUPABASE_ANON_KEY", syntheticAnonKey);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", syntheticServiceKey);
    vi.stubGlobal("fetch", fetcher);

    const client = createSupabaseServerClient("service-role");
    expect(client).not.toBeNull();
    if (!client) throw new Error("Expected service-role client");

    let thrown: unknown;
    try {
      await client.rest("expenses?select=amount_cents");
    } catch (error) {
      thrown = error;
    }
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(thrown).toBeInstanceOf(Error);
    if (!(thrown instanceof Error)) throw new Error("Expected REST error");
    expect(thrown.message).toBe("Supabase REST request failed (403)");
    expect(thrown.message).not.toContain(syntheticServiceKey);
    expect(thrown.message).not.toContain(syntheticAnonKey);
    expect(thrown.message).not.toContain("private detail");
    expect(thrown.message).not.toContain("private hint");

    expect(warning).toHaveBeenCalledTimes(1);
    expect(warning).toHaveBeenCalledWith("supabase_rest_error", {
      status: 403,
      code: "42501",
      message: "expenses denied: [redacted] / [redacted]; retry [redacted] / [redacted] blocked",
    });
    const logged = JSON.stringify(warning.mock.calls);
    expect(logged).not.toContain(syntheticServiceKey);
    expect(logged).not.toContain(syntheticAnonKey);
    expect(logged).not.toContain("private detail");
    expect(logged).not.toContain("private hint");
  });
  it("redacts keys before truncation and keeps restricted board errors clean", async () => {
    const syntheticAnonKey = "inert-synthetic-anon-placeholder";
    const syntheticServiceKey = "inert-synthetic-service-placeholder";
    const warning = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const prefix = `column expenses.amount_cents denied: ${"x".repeat(148)}`;
    vi.stubEnv("SUPABASE_URL", "https://redaction-test.invalid");
    vi.stubEnv("SUPABASE_ANON_KEY", syntheticAnonKey);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", syntheticServiceKey);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        expect(new URL(String(input)).pathname).toBe("/rest/v1/term_funds");
        expect(init?.redirect).toBe("error");
        expect(new Headers(init?.headers).get("apikey")).toBe(syntheticServiceKey);
        return Response.json(
          {
            code: "42501",
            message: `${prefix}${syntheticServiceKey} ${syntheticAnonKey}`,
          },
          { status: 500 },
        );
      }),
    );

    const client = createSupabaseServerClient("service-role");
    expect(client).not.toBeNull();
    if (!client) throw new Error("Expected service-role client");

    let boundaryError: unknown;
    try {
      await client.rest("term_funds?select=inflow_cents");
    } catch (error) {
      boundaryError = error;
    }
    expect(boundaryError).toBeInstanceOf(Error);
    if (!(boundaryError instanceof Error)) throw new Error("Expected boundary REST error");
    expect(boundaryError.message).toBe("Supabase REST request failed (500)");
    expect(boundaryError.message).not.toContain(syntheticServiceKey);
    expect(boundaryError.message).not.toContain(syntheticAnonKey);

    const boundaryFields = warning.mock.calls[0]?.[1] as
      { status: number; code: string; message: string } | undefined;
    expect(boundaryFields?.status).toBe(500);
    expect(boundaryFields?.code).toBe("42501");
    expect(boundaryFields?.message.length).toBeLessThanOrEqual(200);
    expect(boundaryFields?.message).toContain("column expenses.amount_cents denied:");
    expect(boundaryFields?.message).toContain("[redacted]");
    expect(boundaryFields?.message).not.toContain(syntheticServiceKey.slice(0, 12));
    expect(boundaryFields?.message).not.toContain(syntheticAnonKey.slice(0, 12));

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/").at(-1)!;
        if (table === "expenses") {
          expect(init?.redirect).toBe("error");
          expect(new Headers(init?.headers).get("apikey")).toBe(syntheticServiceKey);
          expect(new Headers(init?.headers).get("authorization")).toBe(
            `Bearer ${syntheticServiceKey}`,
          );
          return Response.json(
            {
              code: "PGRST301",
              message: `expenses denied for ${syntheticServiceKey} and ${syntheticAnonKey}`,
              details: `private detail ${syntheticServiceKey}`,
            },
            { status: 503 },
          );
        }
        return Response.json(rows(table));
      }),
    );

    let boardError: unknown;
    try {
      await getPublicBoardWithSettings("local-proof");
    } catch (error) {
      boardError = error;
    }
    expect(boardError).toBeInstanceOf(Error);
    if (!(boardError instanceof Error)) throw new Error("Expected board failure");
    expect(boardError.message).toBe("Supabase REST request failed (503)");
    expect(boardError.message).not.toContain(syntheticServiceKey);
    expect(boardError.message).not.toContain(syntheticAnonKey);
    expect(boardError.message).not.toContain("private detail");
    expect(warning).toHaveBeenCalledWith("supabase_rest_error", {
      status: 503,
      code: "PGRST301",
      message: "expenses denied for [redacted] and [redacted]",
    });
    const allLogged = JSON.stringify(warning.mock.calls);
    expect(allLogged).not.toContain(syntheticServiceKey);
    expect(allLogged).not.toContain(syntheticAnonKey);
    expect(allLogged).not.toContain("private detail");
  });

  it("reads scoped public events with anon access only, preserving mapping and rejecting malformed rows", async () => {
    const pastTerm = {
      ...term,
      id: "TERM-past",
      slug: "past-proof",
      academic_year: "2025-2026",
      starts_on: "2025-08-01",
      ends_on: "2025-12-19",
      is_current: false,
    };
    const eventRow = {
      id: "EVT-1",
      slug: "public-assembly",
      title: "Public Assembly",
      event_date: "2025-10-15",
      location: "Main Hall",
      summary: "Council assembly",
      cover: "/images/cover.webp",
      image_description: "Assembly hall",
      published: true,
      article: [{ heading: "Overview", paragraphs: ["Opened to all students."] }],
      event_images: [
        { position: 2, src: "/images/two.webp", alt: "Second", caption: "Later", is_cover: false },
        { position: 0, src: "/images/cover.webp", alt: "Cover", caption: "", is_cover: true },
      ],
    };
    const seen: string[] = [];
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      const table = url.pathname.split("/rest/v1/")[1]!;
      seen.push(table);
      expect(new Headers(init?.headers).get("apikey")).toBe("local-demo-anon");
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer local-demo-anon");
      if (table === "academic_terms") return Response.json([pastTerm]);
      if (table === "events") {
        expect(url.searchParams.get("council_id")).toBe("eq.fte-ssc");
        expect(url.searchParams.get("term_id")).toBe(`eq.${pastTerm.id}`);
        expect(url.searchParams.get("published")).toBe("eq.true");
        return Response.json([
          eventRow,
          { ...eventRow, id: "EVT-draft", slug: "draft", published: false },
        ]);
      }
      throw new Error(`Unexpected table read: ${table}`);
    });
    live(fetcher);

    expect(await livePublicBoardRepository.getPublicEvents()).toEqual({
      state: "no-current-publication",
      councilId: "fte-ssc",
      terms: [
        {
          id: pastTerm.id,
          councilId: "fte-ssc",
          slug: pastTerm.slug,
          academicYear: pastTerm.academic_year,
          name: "First Semester",
          startsOn: pastTerm.starts_on,
          endsOn: pastTerm.ends_on,
          publicationStatus: "published",
          isCurrent: false,
        },
      ],
    });
    expect(await livePublicBoardRepository.getPublicEvents("unknown-slug")).toMatchObject({
      state: "no-current-publication",
      requestedTermSlug: "unknown-slug",
    });

    const selected = await livePublicBoardRepository.getPublicEvents(pastTerm.slug);
    expect(selected.state).toBe("ready");
    if (selected.state !== "ready") throw new Error("Expected ready events");
    expect(selected.requestedTermSlug).toBe(pastTerm.slug);
    expect(selected.requestedTermFound).toBe(true);
    expect(Object.keys(selected.publication)).toEqual(["events"]);
    expect(selected.publication.events).toEqual([
      {
        id: "EVT-1",
        termId: pastTerm.id,
        slug: "public-assembly",
        title: "Public Assembly",
        date: "2025-10-15",
        location: "Main Hall",
        summary: "Council assembly",
        cover: "/images/cover.webp",
        imageDescription: "Assembly hall",
        published: true,
        images: [
          { src: "/images/cover.webp", alt: "Cover", caption: "", isCover: true },
          { src: "/images/two.webp", alt: "Second", caption: "Later", isCover: false },
        ],
        article: [{ heading: "Overview", paragraphs: ["Opened to all students."] }],
      },
    ]);
    expect(seen.every((table) => table === "academic_terms" || table === "events")).toBe(true);

    for (const badImageRow of [
      { ...eventRow, event_images: "not-an-array" },
      { ...eventRow, event_images: [{ position: "NaN", src: "/a.webp", alt: "A", caption: "" }] },
    ]) {
      fetcher.mockImplementationOnce(async () => Response.json([pastTerm]));
      fetcher.mockImplementationOnce(async () => Response.json([pastTerm]));
      fetcher.mockImplementationOnce(async () => Response.json([badImageRow]));
      await expect(livePublicBoardRepository.getPublicEvents(pastTerm.slug)).rejects.toThrow(
        /Invalid public event/,
      );
      fetcher.mockImplementationOnce(async () => Response.json([pastTerm]));
      fetcher.mockImplementationOnce(async () => Response.json([pastTerm]));
      fetcher.mockImplementationOnce(async () => Response.json([badImageRow]));
      await expect(
        livePublicBoardRepository.getPublicEvent("public-assembly", pastTerm.slug),
      ).rejects.toThrow(/Invalid public event/);
    }
    for (const badArticleRow of [
      { ...eventRow, article: "not-an-array" },
      { ...eventRow, article: [{ heading: 42, paragraphs: ["bad"] }] },
      { ...eventRow, article: null },
      { ...eventRow, article: [{ heading: "   ", paragraphs: ["Blank heading."] }] },
      { ...eventRow, article: [{ heading: "Overview", paragraphs: [] }] },
      { ...eventRow, article: [{ heading: "Overview", paragraphs: ["   "] }] },
    ]) {
      fetcher.mockImplementationOnce(async () => Response.json([pastTerm]));
      fetcher.mockImplementationOnce(async () => Response.json([pastTerm]));
      fetcher.mockImplementationOnce(async () => Response.json([badArticleRow]));
      await expect(livePublicBoardRepository.getPublicEvents(pastTerm.slug)).resolves.toMatchObject(
        {
          state: "ready",
          publication: { events: [{ id: "EVT-1", article: [] }] },
        },
      );
      fetcher.mockImplementationOnce(async () => Response.json([pastTerm]));
      fetcher.mockImplementationOnce(async () => Response.json([pastTerm]));
      fetcher.mockImplementationOnce(async () => Response.json([badArticleRow]));
      await expect(
        livePublicBoardRepository.getPublicEvent("public-assembly", pastTerm.slug),
      ).rejects.toThrow(InvalidPublicEventArticleError);
    }
  });
});
