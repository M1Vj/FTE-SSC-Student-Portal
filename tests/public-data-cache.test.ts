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
import { publicTagsForAdminSection } from "@/server/public/cache-tags";
import { revalidateAfterAdminChange } from "@/server/admin/revalidate";
import { revalidateTag, updateTag } from "next/cache";
import { livePublicBoardRepository } from "@/domain/live-public-board";
import { publicPublication } from "@/domain/amount-masking";
import sitemap from "../app/sitemap";

function configure(url = "http://127.0.0.1:54321") {
  vi.stubEnv("SUPABASE_URL", url);
  vi.stubEnv("SUPABASE_ANON_KEY", "local-test-anon");
}

describe("public data caching", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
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
    const fetcher = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      return Response.json(url.pathname.endsWith("/academic_terms") ? [current, past] : []);
    });
    vi.stubGlobal("fetch", fetcher);
    return fetcher;
  }

  it("shares the current-term cached reader for unknown terms and preserves each selection", async () => {
    const fetcher = configurePublishedTerms();
    const first = await livePublicBoardRepository.getPublicBoard("zzz-junk");
    const requests = fetcher.mock.calls.length;
    const second = await livePublicBoardRepository.getPublicBoard("yyy-junk");
    expect(cache.calls.mock.calls.filter(([key]) => key === "board")).toEqual([
      ["board", "http://127.0.0.1:54321", undefined],
      ["board", "http://127.0.0.1:54321", undefined],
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
    expect(cache.calls.mock.calls.filter(([key]) => key === "board")).toEqual([
      ["board", "http://127.0.0.1:54321", "B"],
      ["board", "http://127.0.0.1:54321", "B"],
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
    const store: Record<string, Record<string, unknown>[]> = {
      academic_terms: [term],
      projects: [project, { ...project, id: "P-draft", slug: "private-project", published: false }],
      events: [event, { ...event, id: "E-draft", slug: "private-event", published: false }],
    };
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      expect(url.origin).toBe("http://127.0.0.1:54321");
      expect(new Headers(init?.headers).get("apikey")).toBe("local-test-anon");
      let rows = store[url.pathname.split("/").at(-1)!] ?? [];
      for (const [field, filter] of url.searchParams) {
        if (filter.startsWith("eq."))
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
    if (first.state === "ready") expect(first.term.academicYear).toBe("2027–2028");
    const requests = fetcher.mock.calls.length;
    expect(await livePublicBoardRepository.getPublicBoard("public-term")).toEqual(first);
    expect(fetcher).toHaveBeenCalledTimes(requests);
    expect(JSON.stringify([...cache.entries.values()])).not.toContain("private-project");
    expect(JSON.stringify([...cache.entries.values()])).not.toContain("private-event");
    expect(
      await livePublicBoardRepository.getProjectStory("private-project", "public-term"),
    ).toBeUndefined();
    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls.some((url) => url.includes("public-project"))).toBe(true);
    expect(urls.some((url) => url.includes("public-event"))).toBe(true);
    expect(
      urls.some((url) => url.includes("private-project") || url.includes("private-event")),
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
    const project = {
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
    };
    let projectReads = 0;
    fetcher.mockImplementation(async (input) => {
      const url = new URL(String(input));
      expect(url.origin).toBe("http://127.0.0.1:54321");
      if (url.pathname.endsWith("/projects")) {
        expect(url.searchParams.get("term_id")).toBe("eq.T-A");
        projectReads++;
        return Response.json([project]);
      }
      if (url.pathname.endsWith("/expenses")) {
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
      return fallback(input);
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
    project.details_public = false;
    project.card_meta_public = false;
    expect(await both()).toEqual(before);
    expect(projectReads).toBe(2);
    revalidateAfterAdminChange("projects", "route");
    for (const tag of ["public-board", "public-projects"]) {
      expect(revalidateTag).toHaveBeenCalledWith(tag, { expire: 0 });
    }
    const after = await both();
    expect(projectReads).toBe(4);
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
    expect(projectReads).toBe(4);
  });
});
