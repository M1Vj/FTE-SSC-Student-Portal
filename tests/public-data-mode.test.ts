import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("server-only", () => ({}));
vi.mock("@/server/public/cache", () => ({
  cachePublicRead: (_key: string, _tags: string[], read: (...args: unknown[]) => unknown) => read,
}));

import { publicBoardRepository } from "@/domain/supabase-board-repository";
import { resolveEventBoard } from "@/components/public/event-context";
import HomePage, { generateMetadata as homeMetadata } from "../app/(public)/page";
import EventsPage from "../app/(public)/events/page";
import ProjectsPage from "../app/(public)/projects/page";
import EventPage, {
  generateStaticParams as eventParams,
} from "../app/(public-details)/events/[slug]/page";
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
      expect(html).toContain("Public records are temporarily unavailable.");
      expect(html).not.toContain("Publication has not begun");
      expect(html).not.toContain("/documents/");
      expect(html).not.toContain("Project BASA");
    }
    expect(network).not.toHaveBeenCalled();
  });

  it("keeps saved semester URLs unavailable rather than falsely returning not-found", async () => {
    const props = { params: Promise.resolve({ term: "ay-2026-2027-first-semester" }) };
    for (const page of [await HomePage(props), await EventsPage(props), await ProjectsPage(props)])
      expect(renderToStaticMarkup(page)).toContain("Public records are temporarily unavailable.");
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
