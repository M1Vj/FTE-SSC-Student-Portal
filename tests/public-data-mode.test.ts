import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/navigation")>();
  return { ...actual, useRouter: () => ({ prefetch: vi.fn() }) };
});
vi.mock("@/server/public/cache", () => ({
  cachePublicRead: (_key: string, _tags: string[], read: (...args: unknown[]) => unknown) => read,
}));

import { InvalidPublicEventArticleError } from "@/domain/live-public-board";
import {
  getPublicBoardWithSettings,
  publicBoardRepository,
} from "@/domain/supabase-board-repository";
import { resolveEventBoard, resolveEventDetail } from "@/components/public/event-context";
import { publishedStoryParams } from "@/server/public/route-params";
import HomePage, { generateMetadata as homeMetadata } from "../app/(public)/page";
import EventsPage from "../app/(public)/events/page";
import ProjectsPage from "../app/(public)/projects/page";
import EventPage, {
  generateMetadata as eventMetadata,
  generateStaticParams as eventParams,
} from "../app/(public-details)/events/[slug]/page";
import TermEventPage, {
  generateMetadata as termEventMetadata,
  generateStaticParams as termEventParams,
} from "../app/(public-details)/publication/[term]/events/[slug]/page";
import ProjectPage, {
  generateStaticParams as projectParams,
} from "../app/(public-details)/projects/[slug]/page";
import { GET as health } from "../app/api/health/route";
import { GET as eventAvailability } from "../app/api/events/[slug]/availability/route";
import { NextRequest } from "next/server";

const term = {
  id: "test-live-term",
  council_id: "fte-ssc",
  slug: "live-term",
  academic_year: "2026-2027",
  name: "First Semester",
  starts_on: "2026-08-01",
  ends_on: "2026-12-19",
  publication_status: "published",
  is_current: true,
  opening_cents: 0,
};
const liveEvent = {
  id: "live-only-event",
  slug: "live-only-event",
  title: "Live database event",
  event_date: "2026-11-01",
  location: "Test venue",
  summary: "Synthetic live-adapter response",
  cover: "",
  image_description: "",
};
const network = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  network.mockReset().mockRejectedValue(new Error("Unexpected fetch"));
  vi.stubGlobal("fetch", network);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function configureLive() {
  vi.stubEnv("SUPABASE_URL", "https://public-data.example.invalid");
  vi.stubEnv("SUPABASE_ANON_KEY", "synthetic-anon");
  network.mockImplementation(async (input) => {
    const table = new URL(String(input)).pathname.split("/").at(-1);
    return Response.json(
      table === "academic_terms" ? [term] : table === "events" ? [liveEvent] : [],
    );
  });
}

describe("public data selection never invents production records", () => {
  it.each([
    ["production", undefined],
    ["production", "SUPABASE_URL"],
    ["production", "SUPABASE_ANON_KEY"],
    ["production", "SUPABASE_SERVICE_ROLE_KEY"],
    ["development", "SUPABASE_URL"],
    ["development", "NEXT_PUBLIC_SUPABASE_ANON_KEY"],
    ["development", "SUPABASE_SERVICE_ROLE_KEY"],
    ["test", "SUPABASE_UNKNOWN_SETTING"],
  ] as const)("fails closed in %s with %s", async (nodeEnv, name) => {
    vi.stubEnv("NODE_ENV", nodeEnv);
    if (name) vi.stubEnv(name, "partial-configuration");
    expect(await publicBoardRepository.getPublishedTerms()).toEqual([]);
    expect(await publicBoardRepository.getCurrentPublishedTerm()).toBeUndefined();
    expect(await publicBoardRepository.getPublicBoard("requested-term")).toEqual({
      state: "unavailable",
      councilId: "fte-ssc",
      requestedTermSlug: "requested-term",
      terms: [],
    });
    expect(await publicBoardRepository.getProjectStory("project-basa")).toBeUndefined();
    expect(await publicBoardRepository.getPublicSiteActivity()).toEqual({
      lastEditAt: null,
      lastAccessAt: null,
    });
    expect(await eventParams()).toEqual([]);
    expect(await projectParams()).toEqual([]);
    expect(network).not.toHaveBeenCalled();
  });

  it("keeps wholly unconfigured development fixtures, including sandbox event edits", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SUPABASE_URL", "   ");
    expect((await publicBoardRepository.getPublicBoard()).state).toBe("ready");
    expect((await resolveEventBoard({})).board.state).toBe("ready");
    expect((await eventParams()).length).toBeGreaterThan(0);
    expect((await projectParams()).length).toBeGreaterThan(0);
    expect(network).not.toHaveBeenCalled();
  });

  it.each(["development", "production"])(
    "retains live anon-only events in %s without admin credentials",
    async (nodeEnv) => {
      vi.stubEnv("NODE_ENV", nodeEnv);
      configureLive();
      const { board } = await resolveEventBoard({});
      expect(board.state).toBe("ready");
      if (board.state !== "ready") throw new Error("Expected live board");
      expect(board.publication.events?.map(({ id }) => id)).toEqual([liveEvent.id]);
      expect(await eventParams()).toEqual([{ slug: liveEvent.slug }]);
    },
  );

  it("preserves live failures instead of falling back to fixture evidence", async () => {
    configureLive();
    network.mockRejectedValue(new Error("Database unavailable"));
    await expect(publicBoardRepository.getPublicBoard()).rejects.toThrow();
    await expect(resolveEventBoard({})).rejects.toThrow();
  });

  it("does not confuse an empty live publication with missing configuration", async () => {
    configureLive();
    network.mockImplementation(async () => Response.json([]));
    expect((await publicBoardRepository.getPublicBoard()).state).toBe("no-current-publication");
  });

  it("renders an honest unavailable state on the board and public indexes/details", async () => {
    const props = { params: Promise.resolve({ slug: "project-basa" }) };
    const pages = [
      await HomePage({}),
      await EventsPage({}),
      await ProjectsPage({}),
      await EventPage(props),
      await ProjectPage(props),
    ];
    for (const page of pages) {
      const html = renderToStaticMarkup(page);
      expect(html).toContain("We can’t load the council’s records right now.");
      expect(html).not.toContain("Nothing has been posted yet");
      expect(html).not.toContain("/documents/");
      expect(html).not.toContain("Project BASA");
    }
    expect(network).not.toHaveBeenCalled();
  });

  it("keeps saved semester URLs unavailable rather than falsely returning not-found", async () => {
    const props = { params: Promise.resolve({ term: "ay-2026-2027-first-semester" }) };
    for (const page of [await HomePage(props), await EventsPage(props), await ProjectsPage(props)])
      expect(renderToStaticMarkup(page)).toContain(
        "We can’t load the council’s records right now.",
      );
    expect(await homeMetadata(props)).toEqual({
      title: "Public records unavailable",
      robots: { index: false },
    });
    expect(network).not.toHaveBeenCalled();
  });

  it("reports unavailable health and event lookup without cacheable success", async () => {
    const response = await health();
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = await response.json();
    expect(body.ok).toBe(false);
    expect(body.publicDataMode).toBe("unavailable");
    const event = await eventAvailability(
      new NextRequest("https://example.invalid/api/events/test-event/availability"),
      { params: Promise.resolve({ slug: "test-event" }) },
    );
    expect(event.status).toBe(503);
    expect(event.headers.get("Cache-Control")).toBe("no-store");
    expect(network).not.toHaveBeenCalled();
  });
});

describe("scoped public events negative controls", () => {
  it.each([
    ["development", undefined],
    ["production", undefined],
    ["production", "synthetic-service-role-key"],
  ] as const)(
    "uses anon-only published terms and events reads in %s (serviceKey=%s) with no finance/privileged reads or fake board fields",
    async (nodeEnv, serviceKey) => {
      vi.stubEnv("NODE_ENV", nodeEnv);
      configureLive();
      if (serviceKey) vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", serviceKey);

      const seen: { pathname: string; apikey: string | null; auth: string | null }[] = [];
      network.mockImplementation(async (input, init) => {
        const url = new URL(String(input));
        const headers = new Headers(init?.headers);
        seen.push({
          pathname: url.pathname,
          apikey: headers.get("apikey"),
          auth: headers.get("authorization"),
        });
        const table = url.pathname.split("/").at(-1);
        return Response.json(
          table === "academic_terms" ? [term] : table === "events" ? [liveEvent] : [],
        );
      });

      const current = await resolveEventBoard({});
      expect(current.notice).toBeUndefined();
      expect(current.board.state).toBe("ready");
      if (current.board.state !== "ready") throw new Error("Expected ready event board");
      expect(Object.keys(current.board.publication)).toEqual(["events"]);
      expect(current.board.publication).not.toHaveProperty("funds");
      expect(current.board.publication).not.toHaveProperty("expenses");
      expect(current.board.publication).not.toHaveProperty("projects");
      expect(current.board.publication.events.map(({ id }) => id)).toEqual([liveEvent.id]);

      const unknown = await resolveEventBoard({ term: "unknown-term" });
      expect(unknown.board).toMatchObject({
        state: "ready",
        requestedTermSlug: "unknown-term",
        requestedTermFound: false,
      });
      expect(unknown.notice).toBe(
        "We couldn’t find that semester. You’re seeing the one shown at the top of the page.",
      );

      const duplicate = await resolveEventBoard({ term: ["live-term", "other-term"] });
      expect(duplicate.board.state).toBe("ready");
      expect(duplicate.notice).toBe(
        "That link names more than one semester. You’re seeing the one shown at the top of the page.",
      );

      expect(await eventParams()).toEqual([{ slug: liveEvent.slug }]);
      expect(await publishedStoryParams("events", true)).toEqual([
        { term: term.slug, slug: liveEvent.slug },
      ]);

      const found = await eventAvailability(
        new NextRequest(`https://example.invalid/api/events/${liveEvent.slug}/availability`),
        { params: Promise.resolve({ slug: liveEvent.slug }) },
      );
      expect(found.status).toBe(204);
      expect(found.headers.get("Cache-Control")).toBe("no-store");

      const missing = await eventAvailability(
        new NextRequest(
          "https://example.invalid/api/events/future-teachers-learning-day/availability",
        ),
        { params: Promise.resolve({ slug: "future-teachers-learning-day" }) },
      );
      expect(missing.status).toBe(404);
      expect(missing.headers.get("Cache-Control")).toBe("no-store");

      expect(seen.length).toBeGreaterThan(0);
      for (const call of seen) {
        expect(["/rest/v1/academic_terms", "/rest/v1/events"]).toContain(call.pathname);
        expect(call.pathname).not.toMatch(
          /\/(expenses|term_funds|projects|public_project_details|public_funds_snapshot|finance_documents|official_records|reports|officers|public_officer_attendance|public_officer_meeting_attendance)$/,
        );
        expect(call.apikey).toBe("synthetic-anon");
        expect(call.auth).toBe("Bearer synthetic-anon");
        if (serviceKey) {
          expect(call.apikey).not.toBe(serviceKey);
          expect(call.auth).not.toContain(serviceKey);
        }
      }
    },
  );

  it.each(["development", "production"] as const)(
    "keeps the full public board and project static params failing closed without a server key in %s",
    async (nodeEnv) => {
      vi.stubEnv("NODE_ENV", nodeEnv);
      configureLive();

      const { board } = await resolveEventBoard({});
      expect(board.state).toBe("ready");

      network.mockClear();
      await expect(publicBoardRepository.getPublicBoard()).rejects.toThrow(
        "Public database configuration is unavailable",
      );
      await expect(getPublicBoardWithSettings()).rejects.toThrow(
        "Public database configuration is unavailable",
      );
      await expect(projectParams()).rejects.toThrow("Public database configuration is unavailable");

      for (const [input] of network.mock.calls) {
        expect(new URL(String(input)).pathname).not.toMatch(
          /\/(expenses|term_funds|projects|public_project_details|public_funds_snapshot)$/,
        );
      }
    },
  );

  it("propagates live event failures and malformed responses in development without falling back to fixtures", async () => {
    vi.stubEnv("NODE_ENV", "development");
    configureLive();

    network.mockImplementation(async (input) => {
      const table = new URL(String(input)).pathname.split("/").at(-1);
      if (table === "events") return Response.json({ message: "unavailable" }, { status: 503 });
      return Response.json([term]);
    });
    await expect(resolveEventBoard({})).rejects.toThrow("Supabase REST request failed (503)");
    await expect(eventParams()).rejects.toThrow("Supabase REST request failed (503)");
    const unavailable = await eventAvailability(
      new NextRequest(
        "https://example.invalid/api/events/future-teachers-learning-day/availability",
      ),
      { params: Promise.resolve({ slug: "future-teachers-learning-day" }) },
    );
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get("Cache-Control")).toBe("no-store");

    network.mockImplementation(async (input) => {
      const table = new URL(String(input)).pathname.split("/").at(-1);
      if (table === "events") return Response.json({ unexpected: true });
      return Response.json([term]);
    });
    await expect(publicBoardRepository.getPublicEvents()).rejects.toThrow(
      "Invalid public events response",
    );

    network.mockClear();
    network.mockImplementation(async () => Response.json([]));
    const empty = await resolveEventBoard({});
    expect(empty).toEqual({
      board: { state: "no-current-publication", councilId: "fte-ssc", terms: [] },
      notice: undefined,
    });
    expect(await eventParams()).toEqual([]);
    for (const [input] of network.mock.calls) {
      expect(new URL(String(input)).pathname).toBe("/rest/v1/academic_terms");
    }
  });

  it("keeps publicBoardRepository.getPublicEvents unavailable without fetches when unconfigured or partial", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SUPABASE_URL", "https://partial.example.invalid");
    expect(await publicBoardRepository.getPublicEvents("requested-term")).toEqual({
      state: "unavailable",
      councilId: "fte-ssc",
      requestedTermSlug: "requested-term",
      terms: [],
    });
    expect(await publicBoardRepository.getPublicEvent("live-only-event", "requested-term")).toEqual(
      {
        state: "unavailable",
        councilId: "fte-ssc",
        requestedTermSlug: "requested-term",
        terms: [],
      },
    );
    expect(await resolveEventBoard({})).toEqual({
      board: { state: "unavailable", councilId: "fte-ssc", terms: [] },
      notice: undefined,
    });
    expect(await resolveEventDetail("live-only-event", {})).toEqual({
      board: { state: "unavailable", councilId: "fte-ssc", terms: [] },
      notice: undefined,
    });
    expect(network).not.toHaveBeenCalled();
  });

  it("keeps static prerendering and sibling routes usable while rendering unavailable UX for a selected malformed article and strict raw reader rejection", async () => {
    vi.stubEnv("NODE_ENV", "production");
    configureLive();
    const validA = [{ heading: "Overview A", paragraphs: ["Healthy sibling A paragraph."] }];
    const validB = [{ heading: "Overview B", paragraphs: ["Healthy sibling B paragraph."] }];
    const restoredB = [{ heading: "Restored B", paragraphs: ["Restored sibling B paragraph."] }];
    let articleB: unknown = validB;

    network.mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      const table = url.pathname.split("/").at(-1);
      expect(new Headers(init?.headers).get("apikey")).toBe("synthetic-anon");
      if (table === "academic_terms") return Response.json([term]);
      if (table === "site_settings") {
        return Response.json([
          {
            council_id: "fte-ssc",
            board_title: "Live Board",
            amount_masking: "leading",
            show_attendance: false,
          },
        ]);
      }
      if (table === "events") {
        return Response.json([
          {
            ...liveEvent,
            id: "EVT-A",
            slug: "event-a",
            title: "Healthy Event A",
            summary: "Summary A",
            published: true,
            article: validA,
          },
          {
            ...liveEvent,
            id: "EVT-B",
            slug: "event-b",
            title: "Sibling Event B",
            summary: "Summary B",
            published: true,
            ...(articleB === undefined ? {} : { article: articleB }),
          },
        ]);
      }
      return Response.json([]);
    });

    const cases: readonly (
      | { candidate: unknown; valid: true; expectedText: string }
      | { candidate: unknown; valid: false }
    )[] = [
      { candidate: validB, valid: true, expectedText: "Healthy sibling B paragraph." },
      { candidate: [], valid: true, expectedText: "Summary B" },
      { candidate: undefined, valid: true, expectedText: "Summary B" },
      { candidate: null, valid: false },
      { candidate: [{ heading: "   ", paragraphs: ["Blank heading."] }], valid: false },
      { candidate: [{ heading: "Overview B", paragraphs: [] }], valid: false },
      { candidate: [{ heading: "Overview B", paragraphs: ["Valid.", " \t\n "] }], valid: false },
      { candidate: {}, valid: false },
      { candidate: "not-an-array", valid: false },
      { candidate: [...validB, { heading: "Bad", paragraphs: [1] }], valid: false },
      { candidate: restoredB, valid: true, expectedText: "Restored sibling B paragraph." },
    ];

    for (const testCase of cases) {
      articleB = testCase.candidate;

      const indexHtml = renderToStaticMarkup(await EventsPage({}));
      expect(indexHtml).toContain("Healthy Event A");
      expect(indexHtml).toContain("Sibling Event B");

      const pageAHtml = renderToStaticMarkup(
        await EventPage({ params: Promise.resolve({ slug: "event-a" }) }),
      );
      expect(pageAHtml).toContain("Healthy sibling A paragraph.");
      expect(pageAHtml).toContain("Sibling Event B");

      const termPageAHtml = renderToStaticMarkup(
        await TermEventPage({ params: Promise.resolve({ term: term.slug, slug: "event-a" }) }),
      );
      expect(termPageAHtml).toContain("Healthy sibling A paragraph.");

      expect((await eventMetadata({ params: Promise.resolve({ slug: "event-a" }) })).title).toBe(
        "Healthy Event A",
      );
      expect(
        (await termEventMetadata({ params: Promise.resolve({ term: term.slug, slug: "event-a" }) }))
          .title,
      ).toBe("Healthy Event A");

      expect(await eventParams()).toEqual([{ slug: "event-a" }, { slug: "event-b" }]);
      expect(await termEventParams()).toEqual([
        { term: term.slug, slug: "event-a" },
        { term: term.slug, slug: "event-b" },
      ]);

      for (const slug of ["event-a", "event-b"]) {
        const res = await eventAvailability(
          new NextRequest(`https://example.invalid/api/events/${slug}/availability`),
          { params: Promise.resolve({ slug }) },
        );
        expect(res.status).toBe(204);
      }

      const missingLookup = await resolveEventDetail("missing-event", {});
      expect(missingLookup.board.state).toBe("ready");
      if (missingLookup.board.state !== "ready") throw new Error("Expected ready missing lookup");
      expect(missingLookup.board.event).toBeUndefined();
      expect(await eventMetadata({ params: Promise.resolve({ slug: "missing-event" }) })).toEqual({
        title: "Event not found",
      });
      expect(
        await termEventMetadata({
          params: Promise.resolve({ term: term.slug, slug: "missing-event" }),
        }),
      ).toEqual({ title: "Event not found" });
      const missingErr = await EventPage({
        params: Promise.resolve({ slug: "missing-event" }),
      }).catch((err: unknown) => err);
      expect(missingErr).toBeInstanceOf(Error);
      expect((missingErr as Error).message).not.toContain("Invalid public event article");

      if (testCase.valid) {
        const expectedArticle = testCase.candidate ?? [];
        await expect(publicBoardRepository.getPublicEvent("event-b")).resolves.toMatchObject({
          state: "ready",
          event: { id: "EVT-B", article: expectedArticle },
        });
        await expect(
          publicBoardRepository.getPublicEvent("event-b", term.slug),
        ).resolves.toMatchObject({
          state: "ready",
          event: { id: "EVT-B", article: expectedArticle },
        });
        const pageBHtml = renderToStaticMarkup(
          await EventPage({ params: Promise.resolve({ slug: "event-b" }) }),
        );
        expect(pageBHtml).toContain(testCase.expectedText);
        expect(pageBHtml).not.toContain("We can’t load the council’s records right now.");
        const termPageBHtml = renderToStaticMarkup(
          await TermEventPage({
            params: Promise.resolve({ term: term.slug, slug: "event-b" }),
          }),
        );
        expect(termPageBHtml).toContain(testCase.expectedText);
        expect(termPageBHtml).not.toContain("We can’t load the council’s records right now.");
        const metaB = await eventMetadata({ params: Promise.resolve({ slug: "event-b" }) });
        expect(metaB.title).toBe("Sibling Event B");
        expect(metaB.robots).toBeUndefined();
        const termMetaB = await termEventMetadata({
          params: Promise.resolve({ term: term.slug, slug: "event-b" }),
        });
        expect(termMetaB.title).toBe("Sibling Event B");
        expect(termMetaB.robots).toBeUndefined();
      } else {
        await expect(publicBoardRepository.getPublicEvent("event-b")).rejects.toThrow(
          InvalidPublicEventArticleError,
        );
        await expect(publicBoardRepository.getPublicEvent("event-b", term.slug)).rejects.toThrow(
          InvalidPublicEventArticleError,
        );
        expect(await resolveEventDetail("event-b", {})).toEqual({
          board: { state: "article-unavailable", councilId: "fte-ssc" },
          notice: undefined,
        });
        expect(await resolveEventDetail("event-b", { term: term.slug })).toEqual({
          board: {
            state: "article-unavailable",
            councilId: "fte-ssc",
            requestedTermSlug: term.slug,
          },
          notice: undefined,
        });
        const pageBHtml = renderToStaticMarkup(
          await EventPage({ params: Promise.resolve({ slug: "event-b" }) }),
        );
        expect(pageBHtml).toContain("We can’t load the council’s records right now.");
        expect(pageBHtml).not.toContain("Healthy sibling B paragraph.");
        expect(pageBHtml).not.toContain("Blank heading.");
        expect(pageBHtml).not.toContain("Nothing has been posted yet");
        const termPageBHtml = renderToStaticMarkup(
          await TermEventPage({
            params: Promise.resolve({ term: term.slug, slug: "event-b" }),
          }),
        );
        expect(termPageBHtml).toContain("We can’t load the council’s records right now.");
        expect(termPageBHtml).not.toContain("Healthy sibling B paragraph.");
        expect(termPageBHtml).not.toContain("Blank heading.");
        expect(termPageBHtml).not.toContain("Nothing has been posted yet");
        expect(await eventMetadata({ params: Promise.resolve({ slug: "event-b" }) })).toEqual({
          title: "Public records unavailable",
          robots: { index: false },
        });
        expect(
          await termEventMetadata({
            params: Promise.resolve({ term: term.slug, slug: "event-b" }),
          }),
        ).toEqual({
          title: "Public records unavailable",
          robots: { index: false },
        });
      }
    }

    network.mockImplementation(async (input) => {
      const table = new URL(String(input)).pathname.split("/").at(-1);
      if (table === "events") {
        return Response.json([
          {
            ...liveEvent,
            id: "EVT-B",
            slug: "event-b",
            title: "Sibling Event B",
            summary: "Summary B",
            published: true,
            article: validB,
            event_images: "not-an-array",
          },
        ]);
      }
      return Response.json([term]);
    });
    await expect(EventPage({ params: Promise.resolve({ slug: "event-b" }) })).rejects.toThrow(
      "Invalid public event images",
    );
    await expect(
      TermEventPage({ params: Promise.resolve({ term: term.slug, slug: "event-b" }) }),
    ).rejects.toThrow("Invalid public event images");
    await expect(eventMetadata({ params: Promise.resolve({ slug: "event-b" }) })).rejects.toThrow(
      "Invalid public event images",
    );
    await expect(
      termEventMetadata({ params: Promise.resolve({ term: term.slug, slug: "event-b" }) }),
    ).rejects.toThrow("Invalid public event images");

    network.mockImplementation(async (input) => {
      const table = new URL(String(input)).pathname.split("/").at(-1);
      if (table === "events") return Response.json({ message: "unavailable" }, { status: 503 });
      return Response.json([term]);
    });
    await expect(EventPage({ params: Promise.resolve({ slug: "event-a" }) })).rejects.toThrow(
      "Supabase REST request failed (503)",
    );
    await expect(
      TermEventPage({ params: Promise.resolve({ term: term.slug, slug: "event-a" }) }),
    ).rejects.toThrow("Supabase REST request failed (503)");
    await expect(eventMetadata({ params: Promise.resolve({ slug: "event-a" }) })).rejects.toThrow(
      "Supabase REST request failed (503)",
    );
    await expect(
      termEventMetadata({ params: Promise.resolve({ term: term.slug, slug: "event-a" }) }),
    ).rejects.toThrow("Supabase REST request failed (503)");
  });
});
