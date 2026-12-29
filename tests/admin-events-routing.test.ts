import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { NextRequest } from "next/server";
const resolve = vi.hoisted(() => vi.fn());
const publishedTerms = vi.hoisted(() => vi.fn());
vi.mock("@/components/public/event-context", () => ({ resolveEventBoard: resolve }));
vi.mock("@/domain/supabase-board-repository", () => ({
  publicBoardRepository: { getPublishedTerms: publishedTerms },
}));
import { proxy } from "../proxy";
import { eventRouteAvailability } from "@/server/public/event-route-availability";
import { SandboxAdminStore, sandboxHasEvent } from "@/server/admin/sandbox-store";
import { GET } from "../app/api/events/[slug]/availability/route";
describe("event route publication guard", () => {
  beforeEach(() => {
    resolve.mockReset();
    publishedTerms.mockReset().mockResolvedValue([{ slug: "first" }, { slug: "second" }]);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  it("admits a newly published event outside the original fixture slugs", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetcher);
    const response = await proxy(
      new NextRequest("http://localhost:3002/events/new-council-event?term=current"),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("x-middleware-rewrite")).toBe(
      "http://localhost:3002/publication/current/events/new-council-event",
    );
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("returns a real 404 for a draft event", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
    const response = await proxy(new NextRequest("http://localhost:3002/events/new-council-event"));
    expect(response.status).toBe(404);
    expect(response.headers.get("x-middleware-rewrite")).toContain("/_not-found");
  });
  it("returns unavailable rather than inventing an absence during an outage", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network failure")));
    expect(
      (await proxy(new NextRequest("http://localhost:3002/events/new-council-event"))).status,
    ).toBe(503);
  });
  it("pins production availability reads to the configured public origin without forwarding credentials", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://board.example.test");
    const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetcher);
    expect(
      await eventRouteAvailability(
        new NextRequest("https://untrusted.example.test/events/new-council-event", {
          headers: { cookie: "private=session" },
        }),
        "new-council-event",
      ),
    ).toBe(204);
    expect(String(fetcher.mock.calls[0]![0])).toBe(
      "https://board.example.test/api/events/new-council-event/availability",
    );
    expect(fetcher.mock.calls[0]![1]).toMatchObject({ cache: "no-store", redirect: "error" });
    expect(fetcher.mock.calls[0]![1]).not.toHaveProperty("headers");
  });
  it.each(["", "http://127.0.0.1:3107", "https://user:password@example.test"])(
    "refuses unsafe production availability origins",
    async (origin) => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("NEXT_PUBLIC_SITE_URL", origin);
      const fetcher = vi.fn();
      vi.stubGlobal("fetch", fetcher);
      expect(
        await eventRouteAvailability(
          new NextRequest("https://board.example.test/events/new-council-event"),
          "new-council-event",
        ),
      ).toBe(503);
      expect(fetcher).not.toHaveBeenCalled();
    },
  );
  it("keeps the project guard unchanged", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect(
      (await proxy(new NextRequest("http://localhost:3002/projects/unknown-project"))).status,
    ).toBe(404);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it.each([{ events: [] }, { events: [{ slug: "new-council-event", published: false }] }])(
    "the public availability endpoint reveals no missing or draft event",
    async ({ events }) => {
      resolve.mockResolvedValue({ board: { state: "ready", publication: { events } } });
      const response = await GET(
        new NextRequest("http://localhost:3002/api/events/new-council-event/availability"),
        { params: Promise.resolve({ slug: "new-council-event" }) },
      );
      expect(response.status).toBe(404);
      expect(await response.text()).toBe("");
    },
  );
  it("the endpoint uses the selected publication and exposes no event content", async () => {
    resolve.mockResolvedValue({
      board: {
        state: "ready",
        publication: { events: [{ slug: "new-council-event", published: true }] },
      },
    });
    const response = await GET(
      new NextRequest(
        "http://localhost:3002/api/events/new-council-event/availability?term=first&term=second",
      ),
      { params: Promise.resolve({ slug: "new-council-event" }) },
    );
    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(resolve).toHaveBeenCalledWith({});
    expect(await response.text()).toBe("");
  });
  it.each([
    ["?term=zzz-junk", {}],
    ["?term=yyy-junk", {}],
    ["?term=second", { term: "second" }],
    ["?term=second&term=second", {}],
  ])(
    "normalizes availability selection %s before resolving the board",
    async (query, selection) => {
      resolve.mockResolvedValue({
        board: {
          state: "ready",
          publication: { events: [{ slug: "new-council-event", published: true }] },
        },
      });
      const response = await GET(
        new NextRequest(`http://localhost:3002/api/events/new-council-event/availability${query}`),
        { params: Promise.resolve({ slug: "new-council-event" }) },
      );
      expect(response.status).toBe(204);
      expect(resolve).toHaveBeenCalledExactlyOnceWith(selection);
    },
  );
  it("keeps a published legacy article address available when another semester is selected", async () => {
    resolve.mockResolvedValueOnce({ board: { state: "ready", publication: { events: [] } } });
    resolve.mockResolvedValueOnce({
      board: {
        state: "ready",
        publication: { events: [{ slug: "future-teachers-learning-day", published: true }] },
      },
    });
    expect(
      (
        await GET(
          new NextRequest(
            "http://localhost:3002/api/events/future-teachers-learning-day/availability?term=other",
          ),
          { params: Promise.resolve({ slug: "future-teachers-learning-day" }) },
        )
      ).status,
    ).toBe(204);
  });

  it("returns 503 with no-store and empty body when availability checks cannot reach published data", async () => {
    resolve.mockResolvedValueOnce({ board: { state: "unavailable" } });
    const unavailableBoard = await GET(
      new NextRequest("http://localhost:3002/api/events/future-teachers-learning-day/availability"),
      { params: Promise.resolve({ slug: "future-teachers-learning-day" }) },
    );
    expect(unavailableBoard.status).toBe(503);
    expect(unavailableBoard.headers.get("cache-control")).toBe("no-store");
    expect(await unavailableBoard.text()).toBe("");

    publishedTerms.mockRejectedValueOnce(new Error("supabase outage"));
    const outage = await GET(
      new NextRequest("http://localhost:3002/api/events/future-teachers-learning-day/availability"),
      { params: Promise.resolve({ slug: "future-teachers-learning-day" }) },
    );
    expect(outage.status).toBe(503);
    expect(outage.headers.get("cache-control")).toBe("no-store");
    expect(await outage.text()).toBe("");
  });

  it("treats an unpublished sandbox fixture event as absent in sandboxHasEvent", async () => {
    const store = new SandboxAdminStore();
    const eventId = "EVT-2026-003";
    const beforeEvent = await store.getAdminEvent(eventId);
    expect(beforeEvent?.published).toBe(true);
    expect(sandboxHasEvent(eventId)).toBe(true);

    let currentUpdatedAt = beforeEvent!.updatedAt;
    try {
      const unpublished = await store.setEventPublished(eventId, false, {
        actor: "routing-test",
        requestId: "unpublish-fixture-event",
        reason: "Verify unpublished fixture event is not admitted by sandboxHasEvent.",
        expectedUpdatedAt: currentUpdatedAt,
      });
      expect(unpublished.ok).toBe(true);
      if (unpublished.ok) currentUpdatedAt = unpublished.data.updatedAt;
      expect(sandboxHasEvent(eventId)).toBe(false);
    } finally {
      await store.setEventPublished(eventId, true, {
        actor: "routing-test",
        requestId: "republish-fixture-event",
        reason: "Restore fixture event publication state.",
        expectedUpdatedAt: currentUpdatedAt,
      });
    }
    expect(sandboxHasEvent(eventId)).toBe(true);
  });
});
