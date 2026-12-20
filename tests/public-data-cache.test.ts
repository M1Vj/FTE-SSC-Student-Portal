import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cache = vi.hoisted(() => ({
  entries: new Map<string, { value: unknown; tags: string[] }>(),
  options: [] as { revalidate: number; tags: string[] }[],
  calls: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  unstable_cache: (
    read: (...args: unknown[]) => Promise<unknown>,
    keys: string[],
    options: { revalidate: number; tags: string[] },
  ) => {
    cache.options.push(options);
    return async (...args: unknown[]) => {
      cache.calls(keys[1], ...args);
      const key = JSON.stringify([keys, args]);
      const hit = cache.entries.get(key);
      if (hit) return hit.value;
      const value = await read(...args);
      cache.entries.set(key, { value, tags: options.tags });
      return value;
    };
  },
  updateTag: vi.fn((tag: string) => {
    for (const [key, entry] of cache.entries) {
      if (entry.tags.includes(tag)) cache.entries.delete(key);
    }
  }),
  revalidateTag: vi.fn((tag: string) => {
    for (const [key, entry] of cache.entries) {
      if (entry.tags.includes(tag)) cache.entries.delete(key);
    }
  }),
  revalidatePath: vi.fn(),
}));

import { cachePublicRead, PUBLIC_CACHE_SECONDS } from "@/server/public/cache";
import { PUBLIC_BOARD_TAGS, publicTagsForAdminSection } from "@/server/public/cache-tags";
import { revalidateAfterAdminChange } from "@/server/admin/revalidate";
import { revalidateTag, updateTag } from "next/cache";
import { livePublicBoardRepository } from "@/domain/live-public-board";
import { publicBoardRepository } from "@/domain/supabase-board-repository";
import { publicAmount, publicPublication } from "@/domain/amount-masking";
import { logger } from "@/lib/logger";
import sitemap from "../app/sitemap";

function configure(url = "http://127.0.0.1:54321") {
  vi.stubEnv("SUPABASE_URL", url);
  vi.stubEnv("SUPABASE_ANON_KEY", "local-test-anon");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-server-key");
}

describe("public data caching", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.clearAllMocks();
    cache.entries.clear();
    cache.options.length = 0;
  });

  it("reuses warm reads and separates term, slug and database inputs", async () => {
    configure();
    const read = vi.fn(async (term: string, slug: string) => ({ term, slug }));
    const cached = cachePublicRead("stories", ["public-board"], read);
    await cached("first", "project-a");
    await cached("first", "project-a");
    expect(read).toHaveBeenCalledTimes(1);
    await cached("second", "project-a");
    await cached("first", "project-b");
    configure("http://127.0.0.1:54322");
    await cached("first", "project-a");
    expect(read).toHaveBeenCalledTimes(4);
    expect(cache.options).toEqual([{ revalidate: 300, tags: ["public-board"] }]);
  });

  it("bypasses persistent caching for editable fixtures", async () => {
    let count = 0;
    const read = vi.fn(async () => ++count);
    const cached = cachePublicRead("fixture", ["public-board"], read);
    expect(await cached()).toBe(1);
    expect(await cached()).toBe(2);
    expect(cache.entries.size).toBe(0);
    expect(cache.options).toEqual([]);
  });

  function configurePublishedTerms() {
    configure();
    const current = {
      id: "T-A",
      council_id: "fte-ssc",
      slug: "A",
      academic_year: "2026–2027",
      name: "First Semester",
      starts_on: "2026-08-01",
      ends_on: "2026-12-31",
      publication_status: "published",
      is_current: true,
    };
    const past = {
      ...current,
      id: "T-B",
      slug: "B",
      academic_year: "2025–2026",
      starts_on: "2025-08-01",
      ends_on: "2025-12-31",
      is_current: false,
    };
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/academic_terms")) return Response.json([current, past]);
      if (url.pathname.endsWith("/public_funds_snapshot")) {
        return Response.json([
          {
            term_id: url.searchParams.get("p_term_key"),
            opening_cents: null,
            inflow_cents: null,
            committed_cents: null,
            spent_override_cents: null,
            spent_note: null,
            published_spent_cents: 0,
          },
        ]);
      }
      return Response.json([]);
    });
    vi.stubGlobal("fetch", fetcher);
    return fetcher;
  }

  it("does not replay a cached balance from the old reader after rollout", async () => {
    const fetcher = configurePublishedTerms();
    const readTerms = fetcher.getMockImplementation()!;
    fetcher.mockImplementation(async (input) =>
      new URL(String(input)).pathname.endsWith("/public_funds_snapshot")
        ? Response.json([], { status: 503 })
        : readTerms(input),
    );
    const fromOldRelease = cachePublicRead(
      "board",
      ["public-board"],
      async (term: string | undefined) => {
        expect(term).toBeUndefined();
        return {
          state: "ready",
          publication: { funds: { availableCents: 230, outflowCents: 100 } },
        };
      },
    );
    const fromPreSnapshotRelease = cachePublicRead(
      "board-v2",
      ["public-board"],
      async (term: string | undefined) => {
        expect(term).toBeUndefined();
        return {
          state: "ready",
          publication: { funds: { availableCents: 230, outflowCents: 100 } },
        };
      },
    );
    await fromOldRelease(undefined);
    await fromPreSnapshotRelease(undefined);
    const board = await livePublicBoardRepository.getPublicBoard();
    expect(board).toMatchObject({
      state: "ready",
      publication: { funds: { availableCents: null, outflowCents: null } },
    });
    expect(await fromOldRelease(undefined)).toMatchObject({
      publication: { funds: { availableCents: 230 } },
    });
    expect(await fromPreSnapshotRelease(undefined)).toMatchObject({
      publication: { funds: { availableCents: 230 } },
    });
  });

  it("retries an empty RPC without inventing zero spending", async () => {
    const fetcher = configurePublishedTerms();
    const read = fetcher.getMockImplementation()!;
    let attempts = 0;
    fetcher.mockImplementation(async (input) => {
      if (new URL(String(input)).pathname.endsWith("/public_funds_snapshot") && ++attempts === 1)
        return Response.json([]);
      return read(input);
    });
    const board = () => livePublicBoardRepository.getPublicBoard("B");
    expect(await board()).toMatchObject({
      state: "ready",
      publication: { funds: { outflowCents: null, availableCents: null } },
    });
    const recovered = await board();
    expect(recovered).toMatchObject({
      state: "ready",
      publication: { termId: "T-B", funds: { outflowCents: 0, availableCents: null } },
    });
    expect(await board()).toEqual(recovered);
    expect(attempts).toBe(2);
  });

  it.each(["HTTP failure", "missing amount", "partial ledger", "bad note"] as const)(
    "retries an unavailable finance snapshot on the next read: %s",
    async (defect) => {
      const fetcher = configurePublishedTerms();
      const readTerms = fetcher.getMockImplementation()!;
      let attempts = 0;
      fetcher.mockImplementation(async (input) => {
        const path = new URL(String(input)).pathname;
        if (path.endsWith("/public_funds_snapshot")) {
          const good = {
            term_id: "T-A",
            opening_cents: 700,
            inflow_cents: 300,
            committed_cents: 0,
            spent_override_cents: null,
            spent_note: null,
            published_spent_cents: 800,
          };
          if (++attempts !== 1) return Response.json([good]);
          switch (defect) {
            case "HTTP failure":
              return Response.json({ code: "PGRST202" }, { status: 404 });
            case "missing amount":
              return Response.json([{ ...good, published_spent_cents: undefined }]);
            case "partial ledger":
              return Response.json([{ ...good, opening_cents: null }]);
            case "bad note":
              return Response.json([{ ...good, spent_override_cents: 0, spent_note: "   " }]);
          }
        }
        if (path.endsWith("/expenses"))
          return Response.json([
            {
              receipt: "RECEIPT-SNAPSHOT-RETRY",
              description: "Fictional expense",
              category: "Operations",
              amount_cents: 800,
            },
          ]);
        return readTerms(input);
      });
      const first = await livePublicBoardRepository.getPublicBoard();
      expect(first).toMatchObject({
        state: "ready",
        publication: {
          expenses: [{ receipt: "RECEIPT-SNAPSHOT-RETRY" }],
          funds: { outflowCents: null, availableCents: null },
        },
      });
      const second = await livePublicBoardRepository.getPublicBoard();
      expect(second).toMatchObject({
        state: "ready",
        publication: { funds: { outflowCents: 800, availableCents: 200 } },
      });
      expect(await livePublicBoardRepository.getPublicBoard()).toEqual(second);
      expect(attempts).toBe(2);
    },
  );

  it("bounds a stalled finance snapshot and still serves published expenses", async () => {
    vi.useFakeTimers();
    const fetcher = configurePublishedTerms();
    const readTerms = fetcher.getMockImplementation()!;
    let observedSignal: AbortSignal | undefined;
    fetcher.mockImplementation(async (input, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith("/public_funds_snapshot")) {
        observedSignal = init?.signal ?? undefined;
        return new Promise<Response>((_, reject) => {
          observedSignal?.addEventListener("abort", () => reject(new Error("Aborted")), {
            once: true,
          });
        });
      }
      if (path.endsWith("/expenses"))
        return Response.json([
          {
            receipt: "RECEIPT-DURING-TIMEOUT",
            description: "Fictional expense",
            category: "Operations",
            amount_cents: 800,
          },
        ]);
      return readTerms(input);
    });
    const read = livePublicBoardRepository.getPublicBoard();
    await vi.advanceTimersByTimeAsync(0);
    expect(observedSignal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(4999);
    expect(observedSignal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(observedSignal?.aborted).toBe(true);
    expect(await read).toMatchObject({
      state: "ready",
      publication: {
        expenses: [{ receipt: "RECEIPT-DURING-TIMEOUT" }],
        funds: { outflowCents: null, availableCents: null },
      },
    });
  });

  it("does not keep a stale nonzero balance after a finance commit", async () => {
    const fetcher = configurePublishedTerms();
    const readTerms = fetcher.getMockImplementation()!;
    let committed = { openingCents: 700, inflowCents: 300, spentCents: 800 };
    fetcher.mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/public_funds_snapshot")) {
        expect(url.searchParams.get("p_term_key")).toBe("T-A");
        return Response.json([
          {
            term_id: "T-A",
            opening_cents: committed.openingCents,
            inflow_cents: committed.inflowCents,
            committed_cents: 0,
            spent_override_cents: null,
            spent_note: null,
            published_spent_cents: committed.spentCents,
          },
        ]);
      }
      if (url.pathname.endsWith("/expenses")) {
        return Response.json([
          {
            receipt: "SYNTHETIC-FINANCE-001",
            description: "Test expense",
            category: "Operations",
            amount_cents: committed.spentCents,
          },
        ]);
      }
      return readTerms(input);
    });

    const readBalance = async () => {
      const board = await livePublicBoardRepository.getPublicBoard();
      if (board.state !== "ready") throw new Error("Expected a published board");
      return board.publication.funds.availableCents;
    };
    expect(await readBalance()).toBe(200);

    committed = { openingCents: 900, inflowCents: 400, spentCents: 1030 };
    expect(await readBalance()).toBe(200);
    revalidateAfterAdminChange("finances");
    expect(await readBalance()).toBe(270);
    expect(
      fetcher.mock.calls.filter(([input]) =>
        new URL(String(input)).pathname.endsWith("/public_funds_snapshot"),
      ),
    ).toHaveLength(2);
  });

  it("shares the current-term cached reader for unknown terms and preserves each selection", async () => {
    const fetcher = configurePublishedTerms();
    const first = await livePublicBoardRepository.getPublicBoard("zzz-junk");
    const requests = fetcher.mock.calls.length;
    const second = await livePublicBoardRepository.getPublicBoard("yyy-junk");
    expect(cache.calls.mock.calls.filter(([key]) => key === "board-funds-snapshot-v2")).toEqual([
      ["board-funds-snapshot-v2", "http://127.0.0.1:54321", undefined],
      ["board-funds-snapshot-v2", "http://127.0.0.1:54321", undefined],
    ]);
    expect(fetcher).toHaveBeenCalledTimes(requests);
    expect(first).toMatchObject({
      state: "ready",
      term: { slug: "A" },
      requestedTermSlug: "zzz-junk",
      requestedTermFound: false,
    });
    expect(second).toEqual({ ...first, requestedTermSlug: "yyy-junk" });
    const current = await livePublicBoardRepository.getPublicBoard();
    expect(current).not.toHaveProperty("requestedTermSlug");
    expect(current).toMatchObject({ requestedTermFound: true });
  });

  it("keeps a known past term and its selection in its own cached reader", async () => {
    const fetcher = configurePublishedTerms();
    const first = await livePublicBoardRepository.getPublicBoard("B");
    const requests = fetcher.mock.calls.length;
    expect(await livePublicBoardRepository.getPublicBoard("B")).toEqual(first);
    expect(fetcher).toHaveBeenCalledTimes(requests);
    expect(cache.calls.mock.calls.filter(([key]) => key === "board-funds-snapshot-v2")).toEqual([
      ["board-funds-snapshot-v2", "http://127.0.0.1:54321", "B"],
      ["board-funds-snapshot-v2", "http://127.0.0.1:54321", "B"],
    ]);
    expect(first).toMatchObject({
      state: "ready",
      term: { id: "T-B", slug: "B", isCurrent: false },
      publication: { id: "live-T-B", termId: "T-B" },
      requestedTermSlug: "B",
      requestedTermFound: true,
    });
  });

  it("refetches at the five-minute safety ceiling even if Next returns a stale entry", async () => {
    configure();
    let now = 1000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    let count = 0;
    const read = vi.fn(async () => ++count);
    const cached = cachePublicRead("expiry", ["public-board"], read);
    expect(await cached()).toBe(1);
    now += PUBLIC_CACHE_SECONDS * 1000 - 1;
    expect(await cached()).toBe(1);
    now += 1;
    expect(await cached()).toBe(2);
  });

  it("does not persist rejected reads or a fixture fallback from a failed live read", async () => {
    configure();
    const read = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue("live");
    const cached = cachePublicRead("retry", ["public-board"], read);
    await expect(cached()).rejects.toThrow("offline");
    expect(await cached()).toBe("live");
    expect(read).toHaveBeenCalledTimes(2);
  });

  it.each([
    "projects",
    "events",
    "officers",
    "meetings",
    "finances",
    "records",
    "settings",
  ] as const)(
    "expires the public aggregate immediately after a successful %s write",
    async (section) => {
      configure();
      let revision = 1;
      const cached = cachePublicRead("aggregate", ["public-board"], async () => revision);
      expect(await cached()).toBe(1);
      revision = 2;
      revalidateAfterAdminChange(section);
      expect(await cached()).toBe(2);
      for (const tag of publicTagsForAdminSection(section)) {
        expect(updateTag).toHaveBeenCalledWith(tag);
      }
      expect(revalidateTag).not.toHaveBeenCalled();
    },
  );

  it("expires API writes synchronously with the explicit expire-zero profile", async () => {
    revalidateAfterAdminChange("projects", "route");
    expect(updateTag).not.toHaveBeenCalled();
    expect(revalidateTag).toHaveBeenCalledWith("public-board", { expire: 0 });
    expect(revalidateTag).toHaveBeenCalledWith("public-projects", { expire: 0 });
  });

  it("keeps private message and dashboard changes out of public cache invalidation", () => {
    revalidateAfterAdminChange("messages");
    revalidateAfterAdminChange("dashboard");
    expect(updateTag).not.toHaveBeenCalled();
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("keeps draft projects and events out of warmed payloads, detail reads and the sitemap", async () => {
    configure();
    const term = {
      id: "T-public",
      council_id: "fte-ssc",
      slug: "public-term",
      academic_year: "2026–2027",
      name: "First Semester",
      starts_on: "2026-08-01",
      ends_on: "2026-12-31",
      publication_status: "published",
      is_current: true,
      opening_cents: 0,
    };
    const project = {
      id: "P-public",
      council_id: "fte-ssc",
      term_id: term.id,
      slug: "public-project",
      name: "Published project",
      status: "Completed",
      published: true,
      summary: "Public evidence",
      details_public: true,
    };
    const event = {
      id: "E-public",
      council_id: "fte-ssc",
      term_id: term.id,
      slug: "public-event",
      published: true,
      title: "Published event",
      event_date: "2026-10-01",
      location: "VSU",
      summary: "Public evidence",
      cover: "",
      image_description: "",
      article: [],
    };
    const cardProject = {
      id: "P-card",
      council_id: "fte-ssc",
      term_id: term.id,
      slug: "card-only-project",
      name: "Card-only project",
      status: "Ongoing",
      published: true,
      summary: "Card-only summary",
      details_public: false,
      card_meta_public: true,
      details: { sdgs: [4], owner: "Finance Committee", timeline: "2026" },
      card_budget_spent_cents: 4567,
    };
    const draftTerm = {
      ...term,
      id: "T-draft",
      slug: "draft-term",
      publication_status: "draft",
      is_current: false,
    };
    const store: Record<string, Record<string, unknown>[]> = {
      academic_terms: [term, draftTerm],
      public_funds_snapshot: [
        {
          term_id: term.id,
          opening_cents: null,
          inflow_cents: null,
          committed_cents: null,
          spent_override_cents: null,
          spent_note: null,
          published_spent_cents: 0,
        },
      ],
      public_project_details: [
        project,
        cardProject,
        { ...project, id: "P-draft", slug: "private-project", published: false },
        { ...project, id: "P-draft-term", term_id: draftTerm.id, slug: "draft-term-project" },
      ],
      events: [event, { ...event, id: "E-draft", slug: "private-event", published: false }],
    };
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      expect(url.origin).toBe("http://127.0.0.1:54321");
      expect(url.pathname).not.toBe("/rest/v1/projects");
      const endpoint = url.pathname.split("/").at(-1)!;
      const restricted = ["expenses", "public_project_details", "public_funds_snapshot"].includes(
        endpoint,
      );
      const key = restricted ? "synthetic-server-key" : "local-test-anon";
      expect(new Headers(init?.headers).get("apikey")).toBe(key);
      if (restricted) expect(init?.redirect).toBe("error");
      let rows = store[endpoint] ?? [];
      if (endpoint === "public_project_details") {
        expect(url.pathname).toBe("/rest/v1/rpc/public_project_details");
        rows = rows.filter(
          (row) => row.published && row.term_id === url.searchParams.get("p_term_key"),
        );
      }
      if (endpoint === "public_funds_snapshot") {
        expect(url.pathname).toBe("/rest/v1/rpc/public_funds_snapshot");
        rows = rows.filter((row) => row.term_id === url.searchParams.get("p_term_key"));
      }
      for (const [field, filter] of url.searchParams) {
        if (filter.startsWith("eq.") && !field.includes("."))
          rows = rows.filter((row) => String(row[field]) === filter.slice(3));
      }
      return Response.json(rows);
    });
    vi.stubGlobal("fetch", fetcher);
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    await livePublicBoardRepository.getPublishedTerms();
    now += (PUBLIC_CACHE_SECONDS - 1) * 1000;
    term.academic_year = "2027–2028";
    const first = await livePublicBoardRepository.getPublicBoard("public-term");
    expect(first.state).toBe("ready");
    if (first.state === "ready") {
      expect(first.term.academicYear).toBe("2027–2028");
      const masked = publicPublication(first.publication, "leading");
      const card = masked.projects.find((item) => item.id === "P-card")!;
      expect(card).not.toHaveProperty("cardBudgetSpentCents");
      expect(card.details).not.toHaveProperty("linkedReceipts");
      expect(card.details?.budgetSpentCents).toEqual(publicAmount(4567, "leading"));
      expect(JSON.stringify(card)).not.toContain("4567");
      expect(masked.projectDocumentLinks).toEqual([]);
    }
    const requests = fetcher.mock.calls.length;
    expect(await livePublicBoardRepository.getPublicBoard("public-term")).toEqual(first);
    expect(fetcher).toHaveBeenCalledTimes(requests);
    expect(JSON.stringify([...cache.entries.values()])).not.toContain("private-project");
    expect(JSON.stringify([...cache.entries.values()])).not.toContain("private-event");
    expect(JSON.stringify([...cache.entries.values()])).not.toContain("draft-term");
    expect(
      await livePublicBoardRepository.getProjectStory("private-project", "public-term"),
    ).toBeUndefined();
    expect(
      await livePublicBoardRepository.getProjectStory("card-only-project", "public-term"),
    ).toBeUndefined();
    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls.some((url) => url.includes("public-project"))).toBe(true);
    expect(urls.some((url) => url.includes("public-event"))).toBe(true);
    expect(
      urls.some(
        (url) =>
          url.includes("private-project") ||
          url.includes("private-event") ||
          url.includes("card-only-project") ||
          url.includes("draft-term"),
      ),
    ).toBe(false);
  });

  it("revokes metadata and document links on both warm board keys", async () => {
    const fetcher = configurePublishedTerms();
    const fallback = fetcher.getMockImplementation();
    if (!fallback) throw new Error("Missing synthetic term fixture");
    vi.spyOn(Date, "now").mockReturnValue(1000);
    const summary = "Cache summary";
    const owner = "CACHE-OWNER-ONLY";
    const receipt = "RC-CACHE-01";
    const documentId = "CACHE-DOC-ONLY";
    let projectRow: Record<string, unknown> = {
      id: "P-cache",
      slug: "cache-project",
      name: "Cache project",
      status: "Completed",
      published: true,
      summary,
      details_public: true,
      card_meta_public: true,
      details: {
        owner,
        sdgs: "SDG 4",
        linkedReceipts: [receipt],
        documents: [{ id: documentId, label: "Synthetic evidence" }],
      },
      card_budget_spent_cents: null,
    };
    let projectReads = 0;
    fetcher.mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      expect(url.origin).toBe("http://127.0.0.1:54321");
      expect(url.pathname).not.toBe("/rest/v1/projects");
      if (url.pathname === "/rest/v1/rpc/public_project_details") {
        expect(new Headers(init?.headers).get("apikey")).toBe("synthetic-server-key");
        expect(init?.redirect).toBe("error");
        expect(url.searchParams.get("p_term_key")).toBe("T-A");
        expect(url.searchParams.get("council_id")).toBe("eq.fte-ssc");
        projectReads++;
        return Response.json([projectRow]);
      }
      if (url.pathname === "/rest/v1/rpc/public_funds_snapshot") {
        expect(new Headers(init?.headers).get("apikey")).toBe("synthetic-server-key");
        expect(init?.redirect).toBe("error");
        expect(url.searchParams.get("p_term_key")).toBe("T-A");
        return Response.json([
          {
            term_id: "T-A",
            opening_cents: null,
            inflow_cents: null,
            committed_cents: null,
            spent_override_cents: null,
            spent_note: null,
            published_spent_cents: 12345,
          },
        ]);
      }
      if (url.pathname.endsWith("/expenses")) {
        expect(new Headers(init?.headers).get("apikey")).toBe("synthetic-server-key");
        expect(init?.redirect).toBe("error");
        return Response.json([
          {
            receipt,
            description: "Public expense",
            category: "Supplies",
            amount_cents: 12345,
            status: "Published",
          },
        ]);
      }
      return fallback(input, init);
    });
    async function read(slug?: string) {
      const board = await livePublicBoardRepository.getPublicBoard(slug);
      if (board.state !== "ready") throw new Error("Unexpected board: " + board.state);
      expect(board.term.id).toBe("T-A");
      expect(board.requestedTermSlug).toBe(slug);
      return publicPublication(board.publication);
    }
    const both = async () => [await read(), await read("A")];
    const before = await both();
    expect(projectReads).toBe(2);
    for (const board of before) {
      expect(board.projects).toMatchObject([{ summary, details: { owner } }]);
      expect(board.projectDocumentLinks).toEqual([
        { receipts: [receipt], documentIds: [documentId] },
      ]);
    }
    projectRow = {
      ...projectRow,
      details_public: false,
      card_meta_public: true,
      details: { owner, sdgs: "SDG 4" },
      card_budget_spent_cents: 12345,
    };
    expect(await both()).toEqual(before);
    expect(projectReads).toBe(2);
    revalidateAfterAdminChange("projects", "route");
    for (const tag of ["public-board", "public-projects"]) {
      expect(revalidateTag).toHaveBeenCalledWith(tag, { expire: 0 });
    }
    const cardOnly = await both();
    expect(projectReads).toBe(4);
    for (const board of cardOnly) {
      expect(board.projects).toMatchObject([
        {
          summary,
          detailsPublic: false,
          cardMetaPublic: true,
          details: { owner, sdgs: "SDG 4", budgetSpentCents: publicAmount(12345, "leading") },
        },
      ]);
      expect(board.projects[0]).not.toHaveProperty("cardBudgetSpentCents");
      expect(board.projects[0]?.details).not.toHaveProperty("linkedReceipts");
      expect(board.projectDocumentLinks).toEqual([]);
      expect(JSON.stringify(board.projects)).not.toMatch(/RC-CACHE-01|CACHE-DOC-ONLY|12345/);
    }
    expect(await livePublicBoardRepository.getProjectStory("cache-project", "A")).toBeUndefined();

    projectRow = {
      ...projectRow,
      details_public: false,
      card_meta_public: false,
      details: { sdgs: "SDG 4" },
      card_budget_spent_cents: null,
    };
    revalidateAfterAdminChange("projects", "route");
    const after = await both();
    expect(projectReads).toBe(6);
    for (const board of after) {
      expect(board.projects).toMatchObject([
        { summary, detailsPublic: false, cardMetaPublic: false },
      ]);
      expect(board.projects[0]?.details).toEqual({ sdgs: "SDG 4" });
      expect(board.projectDocumentLinks).toEqual([]);
      expect(JSON.stringify(board)).not.toContain(owner);
      expect(JSON.stringify(board)).not.toContain(documentId);
      expect(board.expenses).toMatchObject([{ receipt }]);
    }
    expect(await both()).toEqual(after);
    expect(projectReads).toBe(6);
  });

  it("caches anon-only public events with shared unknown-term keys and existing event/term invalidation tags", async () => {
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("SUPABASE_ANON_KEY", "local-test-anon");
    let currentTitle = "Initial Assembly";
    let termYear = "2026–2027";
    const current = {
      id: "T-A",
      council_id: "fte-ssc",
      slug: "A",
      academic_year: termYear,
      name: "First Semester",
      starts_on: "2026-08-01",
      ends_on: "2026-12-31",
      publication_status: "published",
      is_current: true,
    };
    const past = {
      ...current,
      id: "T-B",
      slug: "B",
      academic_year: "2025–2026",
      starts_on: "2025-08-01",
      ends_on: "2025-12-31",
      is_current: false,
    };
    let eventReads = 0;
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      const endpoint = url.pathname.split("/").at(-1)!;
      expect(["academic_terms", "events"]).toContain(endpoint);
      expect(new Headers(init?.headers).get("apikey")).toBe("local-test-anon");
      if (endpoint === "academic_terms") {
        return Response.json([{ ...current, academic_year: termYear }, past]);
      }
      eventReads++;
      const termId = url.searchParams.get("term_id")?.slice(3);
      return Response.json([
        {
          id: `E-${termId}`,
          slug: `event-${termId?.toLowerCase()}`,
          title: termId === "T-A" ? currentTitle : "Past Assembly",
          event_date: "2026-10-01",
          location: "Hall",
          summary: "Summary",
          cover: "",
          image_description: "",
          published: true,
        },
        {
          id: `E-draft-${termId}`,
          slug: "private-event",
          title: "Draft Event",
          event_date: "2026-10-02",
          location: "Hall",
          summary: "Draft",
          cover: "",
          image_description: "",
          published: false,
        },
      ]);
    });
    vi.stubGlobal("fetch", fetcher);
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);

    // Warm terms cache, advance time, then miss events cache to verify fresh terms read.
    await livePublicBoardRepository.getPublishedTerms();
    now += (PUBLIC_CACHE_SECONDS - 1) * 1000;
    termYear = "2027–2028";

    const first = await livePublicBoardRepository.getPublicEvents("zzz-junk");
    expect(first).toMatchObject({
      state: "ready",
      term: { slug: "A", academicYear: "2027–2028" },
      requestedTermSlug: "zzz-junk",
      requestedTermFound: false,
      publication: { events: [{ id: "E-T-A", title: "Initial Assembly" }] },
    });
    const warmRequests = fetcher.mock.calls.length;
    const second = await livePublicBoardRepository.getPublicEvents("yyy-junk");
    expect(second).toEqual({ ...first, requestedTermSlug: "yyy-junk" });
    expect(fetcher).toHaveBeenCalledTimes(warmRequests);
    expect(cache.calls.mock.calls.filter(([key]) => key === "events")).toEqual([
      ["events", "http://127.0.0.1:54321", undefined],
      ["events", "http://127.0.0.1:54321", undefined],
    ]);

    const pastFirst = await livePublicBoardRepository.getPublicEvents("B");
    const pastRequests = fetcher.mock.calls.length;
    expect(await livePublicBoardRepository.getPublicEvents("B")).toEqual(pastFirst);
    expect(fetcher).toHaveBeenCalledTimes(pastRequests);
    expect(pastFirst).toMatchObject({
      state: "ready",
      term: { id: "T-B", slug: "B", isCurrent: false },
      requestedTermSlug: "B",
      requestedTermFound: true,
      publication: { events: [{ id: "E-T-B", title: "Past Assembly" }] },
    });

    expect(JSON.stringify([...cache.entries.values()])).not.toContain("private-event");
    expect(cache.options).toContainEqual({
      revalidate: PUBLIC_CACHE_SECONDS,
      tags: ["public-terms", "public-events"],
    });

    currentTitle = "Updated Assembly";
    revalidateAfterAdminChange("events");
    const refreshed = await livePublicBoardRepository.getPublicEvents();
    expect(refreshed).toMatchObject({
      state: "ready",
      requestedTermFound: true,
      publication: { events: [{ id: "E-T-A", title: "Updated Assembly" }] },
    });
    expect(refreshed).not.toHaveProperty("requestedTermSlug");
    expect(eventReads).toBe(3);

    currentTitle = "Term-Refreshed Assembly";
    revalidateAfterAdminChange("settings", "route");
    const termRefreshed = await livePublicBoardRepository.getPublicEvents();
    expect(termRefreshed).toMatchObject({
      state: "ready",
      publication: { events: [{ id: "E-T-A", title: "Term-Refreshed Assembly" }] },
    });
    expect(eventReads).toBe(4);
  });

  it("reuses warm events cache for sibling article isolation, legacy cache entries, sitemap fallback, and recovery", async () => {
    configure();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://board.example.edu");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    vi.spyOn(logger, "warn").mockImplementation(() => {});
    const term = {
      id: "T-A",
      council_id: "fte-ssc",
      slug: "A",
      academic_year: "2026–2027",
      name: "First Semester",
      starts_on: "2026-08-01",
      ends_on: "2026-12-31",
      publication_status: "published",
      is_current: true,
    };
    const validA = [{ heading: "Overview A", paragraphs: ["Healthy A."] }];
    const restoredB = [{ heading: "Restored B", paragraphs: ["Recovered B."] }];
    let articleB: unknown = {};
    const seenEndpoints: string[] = [];
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      const endpoint = url.pathname.split("/").at(-1)!;
      seenEndpoints.push(endpoint);
      expect(new Headers(init?.headers).get("apikey")).toBe("local-test-anon");
      if (endpoint === "academic_terms") return Response.json([term]);
      if (endpoint !== "events") return Response.json([]);
      return Response.json([
        {
          id: "EVT-A",
          slug: "event-a",
          title: "Healthy Event A",
          event_date: "2026-10-15",
          location: "Main Hall",
          summary: "Summary A",
          cover: "",
          image_description: "",
          published: true,
          article: validA,
        },
        {
          id: "EVT-B",
          slug: "event-b",
          title: "Sibling Event B",
          event_date: "2026-10-10",
          location: "Auditorium",
          summary: "Summary B",
          cover: "",
          image_description: "",
          published: true,
          article: articleB,
        },
        {
          id: "EVT-DRAFT",
          slug: "draft-event",
          title: "Draft Event",
          event_date: "2026-10-05",
          location: "Room",
          summary: "Draft",
          cover: "",
          image_description: "",
          published: false,
          article: { invalid: "draft" },
        },
      ]);
    });
    vi.stubGlobal("fetch", fetcher);

    const warmEvents = await livePublicBoardRepository.getPublicEvents();
    expect(warmEvents.state).toBe("ready");
    if (warmEvents.state !== "ready") throw new Error("Expected warm events");
    expect(Object.keys(warmEvents.publication)).toEqual(["events"]);
    expect("invalidArticleIds" in warmEvents).toBe(false);
    expect(JSON.stringify([...cache.entries.values()])).not.toContain("draft-event");
    const callsAfterWarm = fetcher.mock.calls.length;

    const healthyA = await livePublicBoardRepository.getPublicEvent("event-a");
    expect(healthyA).toMatchObject({ state: "ready", event: { id: "EVT-A", article: validA } });
    expect(fetcher).toHaveBeenCalledTimes(callsAfterWarm);

    await expect(livePublicBoardRepository.getPublicEvent("event-b")).rejects.toThrow(
      "Invalid public event article",
    );
    expect(fetcher).toHaveBeenCalledTimes(callsAfterWarm);

    const missing = await livePublicBoardRepository.getPublicEvent("missing-slug");
    expect(missing.state).toBe("ready");
    if (missing.state !== "ready") throw new Error("Expected ready missing lookup");
    expect(missing.event).toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(callsAfterWarm);

    const unk = await livePublicBoardRepository.getPublicEvents("zzz-junk");
    expect(unk).toMatchObject({
      state: "ready",
      requestedTermSlug: "zzz-junk",
      requestedTermFound: false,
    });
    expect("invalidArticleIds" in unk).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(callsAfterWarm);
    expect(seenEndpoints.every((ep) => ep === "academic_terms" || ep === "events")).toBe(true);

    const sitemapUrls = (await sitemap()).map((entry) => entry.url);
    expect(sitemapUrls).toContain("https://board.example.edu/events/event-a");
    expect(sitemapUrls).toContain("https://board.example.edu/events/event-b");
    expect(sitemapUrls.some((url) => url.includes("draft-event"))).toBe(false);

    seenEndpoints.length = 0;
    articleB = restoredB;
    revalidateAfterAdminChange("events");
    const recoveredB = await livePublicBoardRepository.getPublicEvent("event-b");
    expect(recoveredB).toMatchObject({
      state: "ready",
      event: { id: "EVT-B", article: restoredB },
    });
    expect(seenEndpoints.every((ep) => ep === "academic_terms" || ep === "events")).toBe(true);

    cache.entries.clear();
    cache.entries.set(
      JSON.stringify([
        ["public-read-v1", "events"],
        ["http://127.0.0.1:54321", undefined],
      ]),
      {
        value: {
          value: {
            state: "ready",
            councilId: "fte-ssc",
            terms: [
              {
                id: term.id,
                councilId: "fte-ssc",
                slug: term.slug,
                academicYear: term.academic_year,
                name: term.name,
                startsOn: term.starts_on,
                endsOn: term.ends_on,
                publicationStatus: "published",
                isCurrent: true,
              },
            ],
            term: {
              id: term.id,
              councilId: "fte-ssc",
              slug: term.slug,
              academicYear: term.academic_year,
              name: term.name,
              startsOn: term.starts_on,
              endsOn: term.ends_on,
              publicationStatus: "published",
              isCurrent: true,
            },
            publication: {
              events: [
                {
                  id: "EVT-A",
                  termId: term.id,
                  slug: "event-a",
                  title: "Legacy Cached A",
                  date: "2026-10-15",
                  location: "Main Hall",
                  summary: "Summary A",
                  cover: "",
                  imageDescription: "",
                  published: true,
                  article: validA,
                },
              ],
            },
            requestedTermFound: true,
          },
          cachedAt: Date.now(),
        },
        tags: ["public-terms", "public-events"],
      },
    );
    const fromLegacy = await livePublicBoardRepository.getPublicEvent("event-a");
    expect(fromLegacy).toMatchObject({
      state: "ready",
      event: { id: "EVT-A", title: "Legacy Cached A", article: validA },
    });
  });

  function configureSitemapLive(
    options: {
      withServiceKey?: boolean;
      includePastTerm?: boolean;
      failTable?: { table: string; status: number; termId?: string };
      failAll?: boolean;
    } = {},
  ) {
    const { withServiceKey = true, includePastTerm = true, failTable, failAll = false } = options;
    const fetcher = configurePublishedTerms();
    const baseFallback = fetcher.getMockImplementation();
    if (!baseFallback) throw new Error("Missing synthetic term fixture");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://board.example.edu");
    if (!withServiceKey) vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const calls: { table: string; apikey: string | null }[] = [];
    const makeProject = (id: string, slug: string, detailsPublic: boolean, termId: string) => ({
      id,
      council_id: "fte-ssc",
      term_id: termId,
      slug,
      name: slug,
      status: detailsPublic ? "Completed" : "Ongoing",
      published: true,
      summary: "",
      details_public: detailsPublic,
    });
    const makeEvent = (id: string, slug: string, published: boolean) => ({
      id,
      slug,
      title: slug,
      event_date: "2026-10-01",
      location: "Hall",
      summary: "",
      cover: "",
      image_description: "",
      published,
      article: [],
    });
    fetcher.mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      const table = url.pathname.split("/rest/v1/")[1] ?? "";
      const termId =
        url.searchParams.get("term_id")?.replace(/^eq\./, "") ??
        url.searchParams.get("p_term_key") ??
        "";
      calls.push({ table, apikey: new Headers(init?.headers).get("apikey") });
      if (failAll) return Response.json({ message: "offline" }, { status: 503 });
      if (
        failTable &&
        failTable.table === table &&
        (!failTable.termId || failTable.termId === termId)
      ) {
        return Response.json(
          { code: "42501", message: `${table} unavailable` },
          { status: failTable.status },
        );
      }
      if (table === "academic_terms") {
        const rows = (await (await baseFallback(input, init)).json()) as Record<string, unknown>[];
        const visible = includePastTerm ? rows : rows.filter((row) => row.id === "T-A");
        return Response.json([
          ...visible,
          {
            ...rows[0],
            id: "T-D",
            slug: "draft-term",
            publication_status: "draft",
            is_current: false,
          },
        ]);
      }
      if (table === "rpc/public_project_details") {
        const slug = termId === "T-A" ? "project-a" : "project-b";
        return Response.json([
          makeProject(`P-${termId}`, slug, true, termId),
          makeProject(`P-priv-${termId}`, `private-${slug}`, false, termId),
        ]);
      }
      if (table === "events") {
        const slug = termId === "T-A" ? "event-a" : "event-b";
        return Response.json([
          makeEvent(`E-${termId}`, slug, true),
          makeEvent(`E-draft-${termId}`, `draft-${slug}`, false),
        ]);
      }
      return baseFallback(input, init);
    });
    return { calls };
  }

  it("keeps healthy sitemap coverage without duplicate events reads or warnings", async () => {
    const warning = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const { calls } = configureSitemapLive({ withServiceKey: true });

    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls).toContain("https://board.example.edu/");
    expect(urls).toContain("https://board.example.edu/?term=B");
    expect(urls).not.toContain("https://board.example.edu/?term=A");
    expect(urls).toContain("https://board.example.edu/projects/project-a");
    expect(urls).toContain("https://board.example.edu/projects/project-b?term=B");
    expect(urls).toContain("https://board.example.edu/events/event-a");
    expect(urls).toContain("https://board.example.edu/events/event-b?term=B");
    expect(urls.some((url) => /private-project|draft-event|draft-term/.test(url))).toBe(false);
    expect(calls.filter((call) => call.table === "events")).toHaveLength(2);
    expect(cache.calls.mock.calls.filter(([key]) => key === "events")).toEqual([]);
    expect(warning).not.toHaveBeenCalled();
  });

  it("falls back to anon sitemap events with term-only warnings when finance fails", async () => {
    const warning = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const { calls } = configureSitemapLive({ withServiceKey: false });

    const anonUrls = (await sitemap()).map((entry) => entry.url);
    expect(anonUrls).toContain("https://board.example.edu/");
    expect(anonUrls).toContain("https://board.example.edu/events");
    expect(anonUrls).toContain("https://board.example.edu/?term=B");
    expect(anonUrls).toContain("https://board.example.edu/events/event-a");
    expect(anonUrls).toContain("https://board.example.edu/events/event-b?term=B");
    expect(anonUrls.some((url) => /\/projects\/|draft-event|draft-term/.test(url))).toBe(false);
    expect(
      calls.some((call) =>
        [
          "expenses",
          "term_funds",
          "projects",
          "rpc/public_project_details",
          "rpc/public_funds_snapshot",
        ].includes(call.table),
      ),
    ).toBe(false);
    expect(calls.every((call) => call.apikey === "local-test-anon")).toBe(true);
    expect(warning.mock.calls).toEqual([
      ["sitemap_board_fallback", { termSlug: "A" }],
      ["sitemap_board_fallback", { termSlug: "B" }],
    ]);

    for (const [table, status] of [
      ["expenses", 503],
      ["rpc/public_project_details", 403],
    ] as const) {
      cache.entries.clear();
      warning.mockClear();
      configureSitemapLive({ withServiceKey: true, failTable: { table, status } });

      const urls = (await sitemap()).map((entry) => entry.url);
      expect(urls).toContain("https://board.example.edu/events/event-a");
      expect(urls).toContain("https://board.example.edu/events/event-b?term=B");
      expect(urls.some((url) => /\/projects\/|draft-event|draft-term/.test(url))).toBe(false);
      expect(warning.mock.calls.filter(([event]) => event === "sitemap_board_fallback")).toEqual([
        ["sitemap_board_fallback", { termSlug: "A" }],
        ["sitemap_board_fallback", { termSlug: "B" }],
      ]);
    }
  });

  it("logs only the published term id when sitemap fallback catches a private error", async () => {
    vi.stubEnv("LOG_LEVEL", "warn");
    const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const warning = vi.spyOn(logger, "warn");
    configureSitemapLive({ withServiceKey: true });
    const privateMarker = "PRIVATE_UPSTREAM_MARKER_9412 student Alice Reyes row 42";
    vi.spyOn(publicBoardRepository, "getPublicBoard").mockRejectedValue(new Error(privateMarker));

    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls).toContain("https://board.example.edu/events/event-a");
    expect(urls).toContain("https://board.example.edu/events/event-b?term=B");
    expect(urls.some((url) => /\/projects\/|draft-event|draft-term/.test(url))).toBe(false);
    expect(warning.mock.calls).toEqual([
      ["sitemap_board_fallback", { termSlug: "A" }],
      ["sitemap_board_fallback", { termSlug: "B" }],
    ]);
    const stderrLines = write.mock.calls.map(([chunk]) => String(chunk));
    const records = stderrLines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(records.map((record) => Object.keys(record).sort())).toEqual([
      ["event", "level", "service", "termSlug", "ts"],
      ["event", "level", "service", "termSlug", "ts"],
    ]);
    expect(records.map((record) => ({ event: record.event, termSlug: record.termSlug }))).toEqual([
      { event: "sitemap_board_fallback", termSlug: "A" },
      { event: "sitemap_board_fallback", termSlug: "B" },
    ]);
    const emitted = stderrLines.join("");
    expect(emitted).not.toContain("PRIVATE_UPSTREAM_MARKER_9412");
    expect(emitted).not.toContain("Alice Reyes");
    expect(JSON.stringify(warning.mock.calls)).not.toContain("PRIVATE_UPSTREAM_MARKER_9412");
  });

  it("isolates single-term sitemap fallback and rejects broad outages uncached", async () => {
    const warning = vi.spyOn(logger, "warn").mockImplementation(() => {});
    configureSitemapLive({ failTable: { table: "expenses", status: 503, termId: "T-B" } });

    const mixed = (await sitemap()).map((entry) => entry.url);
    expect(mixed).toContain("https://board.example.edu/projects/project-a");
    expect(mixed).toContain("https://board.example.edu/events/event-a");
    expect(mixed).toContain("https://board.example.edu/?term=B");
    expect(mixed).toContain("https://board.example.edu/events/event-b?term=B");
    expect(mixed.some((url) => url.includes("/projects/project-b"))).toBe(false);
    expect(cache.calls.mock.calls.filter(([key]) => key === "events")).toEqual([
      ["events", "http://127.0.0.1:54321", "B"],
    ]);
    expect(warning.mock.calls.filter(([event]) => event === "sitemap_board_fallback")).toEqual([
      ["sitemap_board_fallback", { termSlug: "B" }],
    ]);

    cache.entries.clear();
    warning.mockClear();
    configureSitemapLive({ failAll: true });
    await expect(sitemap()).rejects.toThrow("Supabase REST request failed (503)");
    expect(cache.entries.size).toBe(0);
    expect(warning.mock.calls.filter(([event]) => event === "sitemap_board_fallback")).toEqual([]);

    configureSitemapLive({ withServiceKey: true });
    await publicBoardRepository.getPublishedTerms();
    configureSitemapLive({ failAll: true });
    await expect(sitemap()).rejects.toThrow("Supabase REST request failed (503)");
    expect(
      [...cache.entries.keys()].some(
        (key) =>
          key.includes('"board-funds-snapshot-v2"') ||
          key.includes('"board-v2"') ||
          key.includes('"board"') ||
          key.includes('"events"'),
      ),
    ).toBe(false);

    vi.spyOn(publicBoardRepository, "getPublishedTerms").mockResolvedValueOnce([
      {
        id: "T-A",
        councilId: "fte-ssc",
        slug: "A",
        academicYear: "2026–2027",
        name: "First Semester",
        startsOn: "2026-08-01",
        endsOn: "2026-12-31",
        publicationStatus: "published",
        isCurrent: true,
      },
    ]);
    vi.spyOn(publicBoardRepository, "getPublicBoard").mockRejectedValueOnce(
      new Error("Board read failed"),
    );
    vi.spyOn(publicBoardRepository, "getPublicEvents").mockResolvedValueOnce({
      state: "unavailable",
      councilId: "fte-ssc",
      requestedTermSlug: "A",
      terms: [],
    });
    await expect(sitemap()).rejects.toThrow("Board read failed");
  });

  it("recovers sitemap coverage after outage, reuses cache, and skips hidden terms", async () => {
    vi.spyOn(logger, "warn").mockImplementation(() => {});
    configureSitemapLive({ failTable: { table: "expenses", status: 503 } });
    const degraded = (await sitemap()).map((entry) => entry.url);
    expect(degraded).toContain("https://board.example.edu/events/event-a");
    expect(degraded.some((url) => url.includes("/projects/"))).toBe(false);

    const { calls } = configureSitemapLive({ withServiceKey: true });
    const recovered = (await sitemap()).map((entry) => entry.url);
    expect(recovered).toContain("https://board.example.edu/projects/project-a");
    expect(recovered).toContain("https://board.example.edu/projects/project-b?term=B");
    expect(recovered).toContain("https://board.example.edu/events/event-a");
    expect(recovered).toContain("https://board.example.edu/events/event-b?term=B");
    const callsAfterWarm = calls.length;
    expect((await sitemap()).map((entry) => entry.url)).toEqual(recovered);
    expect(calls).toHaveLength(callsAfterWarm);

    cache.entries.clear();
    configureSitemapLive({ withServiceKey: false });
    await publicBoardRepository.getPublishedTerms();
    configureSitemapLive({ withServiceKey: false, includePastTerm: false });
    const raced = (await sitemap()).map((entry) => entry.url);
    expect(raced.some((url) => url.includes("?term=B") || url.includes("event-b"))).toBe(false);
    expect(raced.filter((url) => url.endsWith("/events/event-a"))).toHaveLength(1);
  });

  it("aborts stalled restricted sitemap reads within budget without stranding healthy terms or timers", async () => {
    const deadlineMs = 5000;
    const warning = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const cleanups: (() => void)[] = [];
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);

    const stalledHeaders = (signal?: AbortSignal | null) =>
      new Promise<Response>((_resolve, reject) => {
        const abort = () => reject(signal?.reason ?? new Error("Test transport cleanup"));
        if (signal?.aborted) abort();
        else signal?.addEventListener("abort", abort, { once: true });
        cleanups.push(() => {
          signal?.removeEventListener("abort", abort);
          abort();
        });
      });

    const stalledBody = (signal?: AbortSignal | null) => {
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("["));
          const abort = () => controller.error(signal?.reason ?? new Error("Test stream cleanup"));
          if (signal?.aborted) abort();
          else signal?.addEventListener("abort", abort, { once: true });
          cleanups.push(() => {
            signal?.removeEventListener("abort", abort);
            try {
              controller.error(new Error("Test stream cleanup"));
            } catch {
              // already errored
            }
          });
        },
      });
      return Promise.resolve(
        new Response(body, { headers: { "Content-Type": "application/json" } }),
      );
    };

    try {
      vi.useFakeTimers();

      // 1. Stalled restricted read (headers and JSON body) on Term B must not strand healthy Term A
      for (const [stalledTable, stallKind] of [
        ["expenses", "headers"],
        ["expenses", "body"],
        ["rpc/public_project_details", "headers"],
      ] as const) {
        cache.entries.clear();
        warning.mockClear();
        configureSitemapLive({ withServiceKey: true });
        const baseFetch = vi.mocked(globalThis.fetch).getMockImplementation()!;
        let stalledSignal: AbortSignal | null | undefined;
        vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
          const url = new URL(String(input));
          const table = url.pathname.split("/rest/v1/")[1] ?? "";
          const termId =
            url.searchParams.get("term_id")?.replace(/^eq\./, "") ??
            url.searchParams.get("p_term_key") ??
            "";
          if (table === stalledTable && termId === "T-B") {
            stalledSignal = init?.signal;
            return stallKind === "body" ? stalledBody(init?.signal) : stalledHeaders(init?.signal);
          }
          return baseFetch(input, init);
        });

        let settled = false;
        const pending = sitemap().then((entries) => {
          settled = true;
          return entries.map((entry) => entry.url);
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(settled).toBe(false);
        await vi.advanceTimersByTimeAsync(deadlineMs - 1);
        expect(settled).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(settled).toBe(true);
        const urls = await pending;
        expect(stalledSignal?.aborted).toBe(true);
        expect(urls).toContain("https://board.example.edu/projects/project-a");
        expect(urls).toContain("https://board.example.edu/events/event-a");
        expect(urls).toContain("https://board.example.edu/?term=B");
        expect(urls).toContain("https://board.example.edu/events/event-b?term=B");
        expect(
          urls.some((url) =>
            /\/projects\/project-b|private-project|draft-event|draft-term/.test(url),
          ),
        ).toBe(false);
        expect(warning.mock.calls.filter(([event]) => event === "sitemap_board_fallback")).toEqual([
          ["sitemap_board_fallback", { termSlug: "B" }],
        ]);
        expect(
          [...cache.entries.keys()].some(
            (key) => key.includes('"board-funds-snapshot-v2"') && key.includes('"B"'),
          ),
        ).toBe(false);
        expect(vi.getTimerCount()).toBe(0);
      }

      // 2. All terms stalled settle concurrently in one budget with published-only events
      cache.entries.clear();
      warning.mockClear();
      configureSitemapLive({ withServiceKey: true });
      const allBaseFetch = vi.mocked(globalThis.fetch).getMockImplementation()!;
      const allSignals: (AbortSignal | null | undefined)[] = [];
      vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
        const table = new URL(String(input)).pathname.split("/rest/v1/")[1] ?? "";
        if (table === "expenses") {
          allSignals.push(init?.signal);
          return stalledHeaders(init?.signal);
        }
        return allBaseFetch(input, init);
      });
      const allPending = sitemap();
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(deadlineMs);
      const allUrls = (await allPending).map((entry) => entry.url);
      expect(allUrls).toContain("https://board.example.edu/events/event-a");
      expect(allUrls).toContain("https://board.example.edu/events/event-b?term=B");
      expect(allUrls.some((url) => /\/projects\/|draft-event|draft-term/.test(url))).toBe(false);
      expect(allSignals).toHaveLength(2);
      expect(allSignals.every((signal) => signal?.aborted === true)).toBe(true);
      expect(vi.getTimerCount()).toBe(0);

      // 3. Signal-ignoring stall with late rejection causes zero unhandled rejections
      cache.entries.clear();
      warning.mockClear();
      configureSitemapLive({ withServiceKey: true });
      const ignoreBaseFetch = vi.mocked(globalThis.fetch).getMockImplementation()!;
      vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/rest/v1/")[1] ?? "";
        const termId = url.searchParams.get("term_id")?.replace(/^eq\./, "") ?? "";
        if (table === "expenses" && termId === "T-B") {
          return new Promise<Response>((_resolve, reject) => {
            setTimeout(() => reject(new Error("late failure")), deadlineMs * 2);
          });
        }
        return ignoreBaseFetch(input, init);
      });
      const ignorePending = sitemap();
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(deadlineMs);
      const ignoreUrls = (await ignorePending).map((entry) => entry.url);
      expect(ignoreUrls).toContain("https://board.example.edu/projects/project-a");
      expect(ignoreUrls).toContain("https://board.example.edu/events/event-b?term=B");
      await vi.advanceTimersByTimeAsync(deadlineMs * 2);
      expect(vi.getTimerCount()).toBe(0);

      // 4. Stalled restricted read + failing events still rejects
      cache.entries.clear();
      configureSitemapLive({ withServiceKey: true });
      const failBaseFetch = vi.mocked(globalThis.fetch).getMockImplementation()!;
      vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
        const table = new URL(String(input)).pathname.split("/rest/v1/")[1] ?? "";
        if (table === "expenses") return stalledHeaders(init?.signal);
        if (table === "events") return Response.json({ message: "offline" }, { status: 503 });
        return failBaseFetch(input, init);
      });
      const rejecting = sitemap();
      const rejection = expect(rejecting).rejects.toThrow("Supabase REST request failed (503)");
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(deadlineMs);
      await rejection;
      expect(vi.getTimerCount()).toBe(0);

      // 5. Recovery restores healthy project links and reuses warm cache
      warning.mockClear();
      const { calls } = configureSitemapLive({ withServiceKey: true });
      const recovered = (await sitemap()).map((entry) => entry.url);
      expect(recovered).toContain("https://board.example.edu/projects/project-a");
      expect(recovered).toContain("https://board.example.edu/projects/project-b?term=B");
      expect(recovered).toContain("https://board.example.edu/events/event-a");
      expect(recovered).toContain("https://board.example.edu/events/event-b?term=B");
      expect(warning).not.toHaveBeenCalled();
      const warmCount = calls.length;
      expect((await sitemap()).map((entry) => entry.url)).toEqual(recovered);
      expect(calls).toHaveLength(warmCount);
      expect(vi.getTimerCount()).toBe(0);

      // 6. Timely slow restricted read preserves project links and clears timer without later abort
      cache.entries.clear();
      configureSitemapLive({ withServiceKey: true });
      const slowBaseFetch = vi.mocked(globalThis.fetch).getMockImplementation()!;
      let slowSignal: AbortSignal | null | undefined;
      vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/rest/v1/")[1] ?? "";
        const termId = url.searchParams.get("term_id")?.replace(/^eq\./, "") ?? "";
        if (table === "expenses" && termId === "T-B") {
          slowSignal = init?.signal;
          await new Promise((resolve) => setTimeout(resolve, deadlineMs - 1));
          return Response.json([]);
        }
        return slowBaseFetch(input, init);
      });
      const slowPending = sitemap();
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(deadlineMs - 1);
      const slowUrls = (await slowPending).map((entry) => entry.url);
      expect(slowUrls).toContain("https://board.example.edu/projects/project-b?term=B");
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(deadlineMs);
      expect(slowSignal?.aborted).toBe(false);

      // 7. Direct board reads outside sitemap receive no global abort signal
      cache.entries.clear();
      configureSitemapLive({ withServiceKey: true });
      const directBaseFetch = vi.mocked(globalThis.fetch).getMockImplementation()!;
      const directRestrictedSignals: (AbortSignal | null | undefined)[] = [];
      vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
        const table = new URL(String(input)).pathname.split("/rest/v1/")[1] ?? "";
        if (["expenses", "rpc/public_project_details"].includes(table)) {
          directRestrictedSignals.push(init?.signal);
        }
        return directBaseFetch(input, init);
      });
      expect((await livePublicBoardRepository.getPublicBoard("A")).state).toBe("ready");
      expect(directRestrictedSignals).toEqual([undefined, undefined]);
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
      for (const release of cleanups) release();
      if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0);
      vi.useRealTimers();
    }
  });

  it("aborts stalled restricted sitemap siblings when a board dependency rejects immediately", async () => {
    const deadlineMs = 5000;
    const warning = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const cleanups: (() => void)[] = [];
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);

    const activeAbortListeners = new Map<
      AbortSignal,
      Map<EventListenerOrEventListenerObject, boolean>
    >();
    const origAdd = AbortSignal.prototype.addEventListener;
    const origRemove = AbortSignal.prototype.removeEventListener;
    vi.spyOn(AbortSignal.prototype, "addEventListener").mockImplementation(function (
      this: AbortSignal,
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | AddEventListenerOptions,
    ) {
      if (!listener) return;
      if (type === "abort") {
        const once = typeof options === "object" && options !== null && options.once === true;
        let listeners = activeAbortListeners.get(this);
        if (!listeners) {
          listeners = new Map();
          activeAbortListeners.set(this, listeners);
        }
        listeners.set(listener, once);
      }
      return origAdd.call(this, type, listener, options);
    });
    vi.spyOn(AbortSignal.prototype, "removeEventListener").mockImplementation(function (
      this: AbortSignal,
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | EventListenerOptions,
    ) {
      if (!listener) return;
      if (type === "abort") {
        activeAbortListeners.get(this)?.delete(listener);
      }
      return origRemove.call(this, type, listener, options);
    });
    const remainingAbortListeners = (signal: AbortSignal | null | undefined) => {
      if (!signal) return 0;
      const listeners = activeAbortListeners.get(signal);
      if (!listeners) return 0;
      let count = 0;
      for (const once of listeners.values()) {
        if (!signal.aborted || !once) count += 1;
      }
      return count;
    };

    const stalledHeaders = (signal?: AbortSignal | null, onAbortSeen?: () => void) =>
      new Promise<Response>((_resolve, reject) => {
        const abort = () => {
          onAbortSeen?.();
          reject(signal?.reason ?? new Error("Test transport cleanup"));
        };
        if (signal?.aborted) abort();
        else signal?.addEventListener("abort", abort, { once: true });
        cleanups.push(() => {
          signal?.removeEventListener("abort", abort);
          reject(new Error("Test transport cleanup"));
        });
      });

    const stalledBody = (signal?: AbortSignal | null, onAbortSeen?: () => void) => {
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("["));
          const abort = () => {
            onAbortSeen?.();
            try {
              controller.error(signal?.reason ?? new Error("Test stream cleanup"));
            } catch {
              // already errored
            }
          };
          if (signal?.aborted) abort();
          else signal?.addEventListener("abort", abort, { once: true });
          cleanups.push(() => {
            signal?.removeEventListener("abort", abort);
            try {
              controller.error(new Error("Test stream cleanup"));
            } catch {
              // already errored
            }
          });
        },
      });
      return Promise.resolve(
        new Response(body, { headers: { "Content-Type": "application/json" } }),
      );
    };

    try {
      vi.useFakeTimers();

      // 1. Immediate sibling rejection must abort stalled restricted siblings before cleanup
      for (const [rejectTable, rejectStatus, stallTable, stallKind] of [
        ["rpc/public_project_details", 503, "expenses", "headers"],
        ["finance_documents", 503, "rpc/public_funds_snapshot", "body"],
        ["expenses", 403, "rpc/public_project_details", "headers"],
      ] as const) {
        cache.entries.clear();
        warning.mockClear();
        configureSitemapLive({ withServiceKey: true });
        const baseFetch = vi.mocked(globalThis.fetch).getMockImplementation()!;
        let stalledSignal: AbortSignal | null | undefined;
        let healthySignal: AbortSignal | null | undefined;
        let abortFired = false;
        vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
          const url = new URL(String(input));
          const table = url.pathname.split("/rest/v1/")[1] ?? "";
          const termId =
            url.searchParams.get("term_id")?.replace(/^eq\./, "") ??
            url.searchParams.get("p_term_key") ??
            "";
          if (table === "expenses" && termId === "T-A") {
            healthySignal = init?.signal;
          }
          if (table === rejectTable && termId === "T-B") {
            return Response.json({ message: `${rejectTable} failed` }, { status: rejectStatus });
          }
          if (table === stallTable && termId === "T-B") {
            stalledSignal = init?.signal;
            return stallKind === "body"
              ? stalledBody(init?.signal, () => {
                  abortFired = true;
                })
              : stalledHeaders(init?.signal, () => {
                  abortFired = true;
                });
          }
          return baseFetch(input, init);
        });

        const urls = (await sitemap()).map((entry) => entry.url);
        expect(stalledSignal).toBeDefined();
        expect(stalledSignal?.aborted).toBe(true);
        expect(abortFired).toBe(true);
        expect(remainingAbortListeners(stalledSignal)).toBe(0);
        expect(healthySignal).toBeDefined();
        expect(healthySignal?.aborted).toBe(false);
        expect(remainingAbortListeners(healthySignal)).toBe(0);
        expect(vi.getTimerCount()).toBe(0);
        expect(urls).toContain("https://board.example.edu/projects/project-a");
        expect(urls).toContain("https://board.example.edu/events/event-a");
        expect(urls).toContain("https://board.example.edu/?term=B");
        expect(urls).toContain("https://board.example.edu/events/event-b?term=B");
        expect(
          urls.some((url) =>
            /\/projects\/project-b|private-project|draft-event|draft-term/.test(url),
          ),
        ).toBe(false);
        expect(warning.mock.calls.filter(([event]) => event === "sitemap_board_fallback")).toEqual([
          ["sitemap_board_fallback", { termSlug: "B" }],
        ]);
        expect(
          [...cache.entries.keys()].some(
            (key) => key.includes('"board-funds-snapshot-v2"') && key.includes('"B"'),
          ),
        ).toBe(false);
        await vi.advanceTimersByTimeAsync(deadlineMs * 2);
        expect(healthySignal?.aborted).toBe(false);
        expect(vi.getTimerCount()).toBe(0);
      }

      // 2. Original board error is preserved when event fallback is unavailable, while stalled sibling aborts
      cache.entries.clear();
      warning.mockClear();
      configureSitemapLive({ withServiceKey: true, includePastTerm: false });
      const origBaseFetch = vi.mocked(globalThis.fetch).getMockImplementation()!;
      let origStalledSignal: AbortSignal | null | undefined;
      let origAbortFired = false;
      vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/rest/v1/")[1] ?? "";
        const termId =
          url.searchParams.get("term_id")?.replace(/^eq\./, "") ??
          url.searchParams.get("p_term_key") ??
          "";
        if (table === "rpc/public_project_details" && termId === "T-A") {
          return Response.json({ message: "upstream unavailable" }, { status: 503 });
        }
        if (table === "expenses" && termId === "T-A") {
          origStalledSignal = init?.signal;
          return stalledHeaders(init?.signal, () => {
            origAbortFired = true;
          });
        }
        return origBaseFetch(input, init);
      });
      vi.spyOn(publicBoardRepository, "getPublicEvents").mockResolvedValueOnce({
        state: "unavailable",
        councilId: "fte-ssc",
        requestedTermSlug: "A",
        terms: [],
      });
      await expect(sitemap()).rejects.toThrow("Supabase REST request failed (503)");
      expect(origStalledSignal).toBeDefined();
      expect(origStalledSignal?.aborted).toBe(true);
      expect(origAbortFired).toBe(true);
      expect(remainingAbortListeners(origStalledSignal)).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
      expect(
        [...cache.entries.keys()].some((key) => key.includes('"board-funds-snapshot-v2"')),
      ).toBe(false);

      // 3. Signal-ignoring sibling rejecting late after immediate rejection leaves no unhandled rejections or cache pollution
      cache.entries.clear();
      warning.mockClear();
      configureSitemapLive({ withServiceKey: true });
      const lateBaseFetch = vi.mocked(globalThis.fetch).getMockImplementation()!;
      let lateStalledSignal: AbortSignal | null | undefined;
      vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/rest/v1/")[1] ?? "";
        const termId =
          url.searchParams.get("term_id")?.replace(/^eq\./, "") ??
          url.searchParams.get("p_term_key") ??
          "";
        if (table === "rpc/public_project_details" && termId === "T-B") {
          return Response.json({ message: "denied" }, { status: 503 });
        }
        if (table === "expenses" && termId === "T-B") {
          lateStalledSignal = init?.signal;
          return new Promise<Response>((_resolve, reject) => {
            setTimeout(() => reject(new Error("late sibling rejection")), deadlineMs * 2);
          });
        }
        return lateBaseFetch(input, init);
      });
      const lateUrls = (await sitemap()).map((entry) => entry.url);
      expect(lateStalledSignal?.aborted).toBe(true);
      expect(remainingAbortListeners(lateStalledSignal)).toBe(0);
      expect(lateUrls).toContain("https://board.example.edu/projects/project-a");
      expect(lateUrls).toContain("https://board.example.edu/events/event-b?term=B");
      await vi.advanceTimersByTimeAsync(deadlineMs * 2);
      expect(vi.getTimerCount()).toBe(0);
      expect(
        [...cache.entries.keys()].some(
          (key) => key.includes('"board-funds-snapshot-v2"') && key.includes('"B"'),
        ),
      ).toBe(false);

      // 4. Healthy resolution does not abort signals or leak listeners or timers
      cache.entries.clear();
      warning.mockClear();
      configureSitemapLive({ withServiceKey: true });
      const healthyBaseFetch = vi.mocked(globalThis.fetch).getMockImplementation()!;
      const healthySignals: (AbortSignal | null | undefined)[] = [];
      vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
        const table = new URL(String(input)).pathname.split("/rest/v1/")[1] ?? "";
        if (table === "expenses") healthySignals.push(init?.signal);
        return healthyBaseFetch(input, init);
      });
      const healthyUrls = (await sitemap()).map((entry) => entry.url);
      expect(healthyUrls).toContain("https://board.example.edu/projects/project-a");
      expect(healthyUrls).toContain("https://board.example.edu/projects/project-b?term=B");
      expect(healthySignals).toHaveLength(2);
      expect(healthySignals.every((signal) => signal?.aborted === false)).toBe(true);
      expect(healthySignals.every((signal) => remainingAbortListeners(signal) === 0)).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(deadlineMs * 2);
      expect(healthySignals.every((signal) => signal?.aborted === false)).toBe(true);
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
      for (const release of cleanups) release();
      if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0);
      vi.useRealTimers();
    }
  });

  function configureCardOnlyProjection() {
    const fetcher = configurePublishedTerms();
    const fallback = fetcher.getMockImplementation();
    if (!fallback) throw new Error("Missing synthetic term fixture");
    let rpcReads = 0;
    const projectRow = {
      id: "P-card",
      council_id: "fte-ssc",
      term_id: "T-A",
      slug: "card-only-project",
      name: "Card-only project",
      status: "Ongoing",
      published: true,
      summary: "Card-only summary",
      details_public: false,
      card_meta_public: true,
      details: { sdgs: [4], owner: "Finance Committee", timeline: "2026" },
      card_budget_spent_cents: 4567,
    };
    fetcher.mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === "/rest/v1/rpc/public_project_details") {
        rpcReads += 1;
        return Response.json([projectRow]);
      }
      if (url.pathname === "/rest/v1/rpc/public_funds_snapshot") {
        return Response.json([
          {
            term_id: "T-A",
            opening_cents: null,
            inflow_cents: null,
            committed_cents: null,
            spent_override_cents: null,
            spent_note: null,
            published_spent_cents: 4567,
          },
        ]);
      }
      if (url.pathname.endsWith("/expenses")) {
        return Response.json([
          {
            receipt: "RC-CARD-01",
            description: "Card-only expense",
            category: "Supplies",
            amount_cents: 4567,
            status: "Published",
          },
        ]);
      }
      return fallback(input, init);
    });
    return { getRpcReads: () => rpcReads };
  }

  it("ignores legacy warm board cache entries so new reads cannot be bypassed", async () => {
    const now = 2_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const { getRpcReads } = configureCardOnlyProjection();
    const baseDetails = {
      description: "",
      objectives: [],
      owner: "Finance Committee",
      budgetPlannedCents: 0,
      budgetSpentCents: 0,
      linkedReceipts: [] as string[],
      timeline: "2026",
      sdgs: "SDG 4 · Quality Education",
      currentStatus: "",
      accomplishment: [],
      photos: [],
      documents: [] as { id: string; label: string }[],
    };
    const makeLegacyBoard = (details: typeof baseDetails) => ({
      state: "ready" as const,
      councilId: "fte-ssc",
      terms: [],
      term: {
        id: "T-A",
        councilId: "fte-ssc",
        slug: "A",
        academicYear: "2026–2027",
        name: "First Semester" as const,
        startsOn: "2026-08-01",
        endsOn: "2026-12-31",
        publicationStatus: "published" as const,
        isCurrent: true,
      },
      publication: {
        id: "legacy-live-T-A",
        councilId: "fte-ssc",
        termId: "T-A",
        revision: 1,
        schemaVersion: 1,
        publishedAt: "2026-10-01T00:00:00.000Z",
        funds: {
          currency: "PHP" as const,
          termId: "T-A",
          openingCents: null,
          inflowCents: null,
          outflowCents: 4567,
          committedCents: null,
          availableCents: null,
        },
        expenses: [
          {
            receipt: "RC-CARD-01",
            description: "Card-only expense",
            category: "Supplies",
            transacted: "",
            posted: "",
            amountCents: 4567,
            status: "Published" as const,
            termId: "T-A",
          },
        ],
        projects: [
          {
            id: "P-card",
            slug: "card-only-project",
            name: "Card-only project",
            title: "Card-only project",
            status: "Ongoing" as const,
            published: true,
            summary: "Card-only summary",
            termId: "T-A",
            detailsPublic: false,
            cardMetaPublic: true,
            details,
          },
        ],
        financeDocuments: [],
        records: [],
        reports: [],
        people: [],
        appointments: [],
        meetings: [],
        attendance: [],
        officerAttendanceDetailsAvailable: false,
        officerAttendance: [],
        events: [],
      },
      requestedTermFound: true,
    });

    // Legacy default-term entry built from new projection (card spend discarded)
    const legacyDefaultKey = JSON.stringify([
      ["public-read-v1", "board"],
      ["http://127.0.0.1:54321", undefined],
    ]);
    cache.entries.set(legacyDefaultKey, {
      value: { value: makeLegacyBoard(baseDetails), cachedAt: now },
      tags: PUBLIC_BOARD_TAGS,
    });

    // Legacy named-term entry built from legacy projects table (unstripped private details)
    const legacyTermKey = JSON.stringify([
      ["public-read-v1", "board"],
      ["http://127.0.0.1:54321", "A"],
    ]);
    cache.entries.set(legacyTermKey, {
      value: {
        value: makeLegacyBoard({
          ...baseDetails,
          description: "LEGACY_PRIVATE_DESCRIPTION",
          linkedReceipts: ["RC-CARD-01"],
          budgetSpentCents: 4567,
          documents: [{ id: "LEGACY-PRIV-DOC", label: "Private document" }],
        }),
        cachedAt: now,
      },
      tags: PUBLIC_BOARD_TAGS,
    });

    const currentBoard = await livePublicBoardRepository.getPublicBoard();
    const namedBoard = await livePublicBoardRepository.getPublicBoard("A");
    expect(getRpcReads()).toBe(2);

    for (const board of [currentBoard, namedBoard]) {
      expect(board.state).toBe("ready");
      if (board.state !== "ready") throw new Error("Expected ready board");
      expect(board.publication.id).toBe("live-T-A");
      expect(board.publication.projects[0]).toMatchObject({
        id: "P-card",
        detailsPublic: false,
        cardMetaPublic: true,
        cardBudgetSpentCents: 4567,
      });
      expect(JSON.stringify(board.publication)).not.toMatch(
        /LEGACY_PRIVATE_DESCRIPTION|LEGACY-PRIV-DOC/,
      );
      const masked = publicPublication(board.publication, "leading");
      expect(masked.projects[0]?.details?.budgetSpentCents).toEqual(publicAmount(4567, "leading"));
    }

    // Subsequent reads hit the warm versioned board entries, not the legacy keys
    await livePublicBoardRepository.getPublicBoard();
    await livePublicBoardRepository.getPublicBoard("A");
    expect(getRpcReads()).toBe(2);

    const v2Keys = [...cache.entries.keys()].filter((key) =>
      key.includes('"board-funds-snapshot-v2"'),
    );
    expect(v2Keys).toHaveLength(2);
    for (const key of v2Keys) {
      expect(cache.entries.get(key)?.tags).toEqual(PUBLIC_BOARD_TAGS);
    }

    // Retained board invalidation tags still evict the versioned keys (action and route)
    revalidateAfterAdminChange("projects");
    expect(updateTag).toHaveBeenCalledWith("public-board");
    expect(updateTag).toHaveBeenCalledWith("public-projects");
    await livePublicBoardRepository.getPublicBoard();
    expect(getRpcReads()).toBe(3);

    revalidateAfterAdminChange("finances", "route");
    expect(revalidateTag).toHaveBeenCalledWith("public-board", { expire: 0 });
    expect(revalidateTag).toHaveBeenCalledWith("public-finances", { expire: 0 });
    await livePublicBoardRepository.getPublicBoard("A");
    expect(getRpcReads()).toBe(4);
  });

  it("isolates new board cache entries so they cannot replace legacy rollback reads", async () => {
    const now = 2_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const { getRpcReads } = configureCardOnlyProjection();

    const legacyPayload = (slug?: string) => ({
      state: "ready" as const,
      marker: `legacy-${slug ?? "default"}`,
      cardSpentCents: 4567,
      linkedReceipts: ["RC-CARD-01"],
    });
    const legacyRead = vi.fn(async (slug?: string) => legacyPayload(slug));
    const legacyCachedBoard = cachePublicRead("board", PUBLIC_BOARD_TAGS, legacyRead);

    // 1. Pre-warm legacy entries; new board reads must populate board-v2 without replacing them
    const warmLegacyDefault = await legacyCachedBoard(undefined);
    const warmLegacyNamed = await legacyCachedBoard("A");
    expect(legacyRead).toHaveBeenCalledTimes(2);

    const newDefault = await livePublicBoardRepository.getPublicBoard();
    const newNamed = await livePublicBoardRepository.getPublicBoard("A");
    expect(getRpcReads()).toBe(2);
    for (const board of [newDefault, newNamed]) {
      expect(board.state).toBe("ready");
      if (board.state !== "ready") throw new Error("Expected ready board");
      const project = board.publication.projects[0]!;
      expect(project.cardBudgetSpentCents).toBe(4567);
      // Confirm the new projection strips linkedReceipts so a legacy mapper would discard spend
      expect(project.details?.linkedReceipts).toEqual([]);
      expect(project.details?.budgetSpentCents).toBe(0);
    }

    // Rollback reads still hit the intact, unreplaced legacy entries
    expect(await legacyCachedBoard(undefined)).toEqual(warmLegacyDefault);
    expect(await legacyCachedBoard("A")).toEqual(warmLegacyNamed);
    expect(legacyRead).toHaveBeenCalledTimes(2);

    // 2. Cold legacy cache after new release warms board-v2: rollback must miss and run legacy read
    cache.entries.clear();
    legacyRead.mockClear();

    await livePublicBoardRepository.getPublicBoard();
    await livePublicBoardRepository.getPublicBoard("A");
    expect(getRpcReads()).toBe(4);
    expect([...cache.entries.keys()].some((key) => key.includes('"board"'))).toBe(false);
    expect(
      [...cache.entries.keys()].filter((key) => key.includes('"board-funds-snapshot-v2"')),
    ).toHaveLength(2);

    expect(await legacyCachedBoard(undefined)).toEqual(legacyPayload());
    expect(await legacyCachedBoard("A")).toEqual(legacyPayload("A"));
    expect(legacyRead).toHaveBeenCalledTimes(2);
  });
});
