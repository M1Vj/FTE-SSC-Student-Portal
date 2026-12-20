import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  terms: vi.fn(),
  board: vi.fn(),
  events: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/domain/supabase-board-repository", () => ({
  publicBoardRepository: {
    getPublishedTerms: mocks.terms,
    getPublicBoard: mocks.board,
    getPublicEvents: mocks.events,
  },
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("404");
  },
}));

import { NextRequest } from "next/server";
import { proxy } from "../proxy";
import {
  publicRouteQuery,
  publishedStoryParams,
  publishedTermParams,
} from "@/server/public/route-params";

describe("public ISR term routing", () => {
  beforeEach(() => {
    mocks.terms.mockReset().mockResolvedValue([{ slug: "older" }, { slug: "current" }]);
    mocks.board.mockReset().mockImplementation(async (term: string) => ({
      state: "ready",
      requestedTermFound: true,
      term: { slug: term },
      publication: {
        projects: [
          { slug: "visible", published: true, detailsPublic: true },
          { slug: "draft", published: false, detailsPublic: true },
          { slug: "hidden", published: true, detailsPublic: false },
        ],
        events: [
          { slug: "event", published: true },
          { slug: "draft-event", published: false },
        ],
      },
    }));
    mocks.events.mockReset().mockImplementation(async (term: string) => ({
      state: "ready",
      requestedTermFound: true,
      term: { slug: term },
      publication: {
        events: [
          { slug: "event", published: true },
          { slug: "draft-event", published: false },
        ],
      },
    }));
  });

  it.each([
    "/",
    "/projects",
    "/events",
    "/privacy",
    "/terms",
    "/contact",
    "/projects/story",
    "/events/story",
  ])("rewrites %s while preserving the visible query and other parameters", async (path) => {
    const request = new NextRequest(`http://localhost:3021${path}?term=older&other=value`);
    const response = await proxy(request);
    const destination = new URL(response.headers.get("x-middleware-rewrite")!);
    expect(destination.pathname).toBe(`/publication/older${path === "/" ? "" : path}`);
    expect(destination.searchParams.has("term")).toBe(false);
    expect(destination.searchParams.get("other")).toBe("value");
    expect(request.nextUrl.searchParams.get("term")).toBe("older");
  });

  it("keeps duplicate selections on the existing current-term notice path", async () => {
    const response = await proxy(new NextRequest("http://localhost:3021/?term=older&term=current"));
    expect(response.headers.get("x-middleware-rewrite")).toContain("/publication/__multiple");
    expect(await publicRouteQuery({ params: Promise.resolve({ term: "__multiple" }) })).toEqual({
      term: ["", ""],
    });
  });

  it.each(["", ".", "..", "__multiple"])(
    "rejects the invalid single term %j without normalizing into another route",
    async (term) => {
      const response = await proxy(
        new NextRequest(`http://localhost:3021/?term=${encodeURIComponent(term)}`),
      );
      const destination = new URL(response.headers.get("x-middleware-rewrite")!);
      expect(destination.pathname).toBe("/publication/__unknown");
    },
  );

  it("rejects unknown, empty and unpublished selections rather than substituting a publication", async () => {
    for (const term of ["unknown", "__unknown", "draft"]) {
      await expect(publicRouteQuery({ params: Promise.resolve({ term }) })).rejects.toThrow("404");
    }
    expect(await publicRouteQuery({})).toEqual({});
    expect(await publicRouteQuery({ params: Promise.resolve({ term: "older" }) })).toEqual({
      term: "older",
    });
  });

  it("prerenders all published terms and only published visible stories", async () => {
    expect(await publishedTermParams()).toEqual([{ term: "older" }, { term: "current" }]);
    expect(await publishedStoryParams("events", true)).toEqual([
      { term: "older", slug: "event" },
      { term: "current", slug: "event" },
    ]);
    expect(await publishedStoryParams("events")).toEqual([{ slug: "event" }]);
    expect(mocks.events).toHaveBeenCalledTimes(4);
    expect(mocks.board).not.toHaveBeenCalled();
    expect(await publishedStoryParams("projects", true)).toEqual([
      { term: "older", slug: "visible" },
      { term: "current", slug: "visible" },
    ]);
    expect(await publishedStoryParams("projects")).toEqual([{ slug: "visible" }]);
    expect(mocks.board).toHaveBeenCalledTimes(4);
  });
});
