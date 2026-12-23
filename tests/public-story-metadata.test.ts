import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/domain/supabase-board-repository", async () => ({
  publicBoardRepository: (await import("@/domain/public-board-fixture"))
    .fixturePublicBoardRepository,
  getPublicBoardWithSettings: async (term?: string) => ({
    board: await (
      await import("@/domain/public-board-fixture")
    ).fixturePublicBoardRepository.getPublicBoard(term),
  }),
}));
vi.mock("@/components/public/public-site-settings", async () => ({
  getRenderedSiteSettings: async () =>
    (await import("@/domain/site-settings")).DEFAULT_SITE_SETTINGS,
}));
vi.mock("@/components/public/event-context", async () => ({
  resolveEventBoard: async (query: { term?: string }) => ({
    board: await (
      await import("@/domain/public-board-fixture")
    ).fixturePublicBoardRepository.getPublicBoard(query.term),
  }),
  resolveEventDetail: async (slug: string, query: { term?: string }) => ({
    board: await (
      await import("@/domain/public-board-fixture")
    ).fixturePublicBoardRepository.getPublicEvent(slug, query.term),
  }),
}));
import { generateMetadata as projectMetadata } from "../app/(site)/(public-details)/projects/[slug]/page";
import { generateMetadata as eventMetadata } from "../app/(site)/(public-details)/events/[slug]/page";
import { generateMetadata as homeMetadata } from "../app/(site)/(public)/page";
import { generateMetadata as aliasMetadata } from "../app/(site)/(public-details)/publication/[term]/projects/[slug]/page";
import { generateMetadata as eventAliasMetadata } from "../app/(site)/(public-details)/publication/[term]/events/[slug]/page";
import { generateMetadata as homeAliasMetadata } from "../app/(site)/(public-details)/publication/[term]/page";
import { PUBLIC_BOARD_FIXTURE } from "@/domain/public-board-fixture";
import sitemap from "../app/sitemap";

describe("term-aware story metadata", () => {
  const past = "ay-2025-2026-second-semester";
  it("keeps the resolved past term in project and publication-alias canonicals", async () => {
    const props = { params: Promise.resolve({ slug: "peer-tutoring-circles", term: past }) };
    for (const metadata of [await projectMetadata(props), await aliasMetadata(props)])
      expect(metadata.alternates?.canonical).toBe(`/projects/peer-tutoring-circles?term=${past}`);
  });
  it("keeps current-term project canonicals unchanged", async () => {
    for (const term of [undefined, "ay-2026-2027-first-semester"]) {
      expect(
        (await projectMetadata({ params: Promise.resolve({ slug: "project-basa", term }) }))
          .alternates?.canonical,
      ).toBe("/projects/project-basa");
    }
  });
  it("keeps the resolved past term in event canonicals", async () => {
    const event = PUBLIC_BOARD_FIXTURE.publications[1].events![0];
    for (const generate of [eventMetadata, eventAliasMetadata]) {
      expect(
        (await generate({ params: Promise.resolve({ slug: event.slug, term: past }) })).alternates
          ?.canonical,
      ).toBe(`/events/${event.slug}?term=${past}`);
    }
  });
  it("keeps home canonicals scoped to the resolved term", async () => {
    for (const generate of [homeMetadata, homeAliasMetadata]) {
      expect(
        (await generate({ params: Promise.resolve({ term: past }) })).alternates?.canonical,
      ).toBe(`/?term=${past}`);
    }
    expect((await homeMetadata({})).alternates?.canonical).toBe("/");
  });
  it("publishes matching story social titles/descriptions and the shared image", async () => {
    const event = PUBLIC_BOARD_FIXTURE.publications[0].events![0];
    for (const metadata of [
      await projectMetadata({ params: Promise.resolve({ slug: "project-basa" }) }),
      await eventMetadata({ params: Promise.resolve({ slug: event.slug }) }),
    ]) {
      expect(metadata.openGraph?.images).toEqual([
        { url: "/brand/ssc-logo-blue.svg", alt: "FTE SSC Student Portal" },
      ]);
      expect(metadata.twitter?.title).toBe(metadata.title);
      expect(metadata.twitter?.description).toBe(metadata.description);
    }
  });
  it("uses the canonical term policy in sitemap URLs", async () => {
    const urls = (await sitemap()).map(({ url }) => new URL(url));
    expect(urls.some((url) => url.pathname === "/projects/project-basa" && !url.search)).toBe(true);
    expect(
      urls.some(
        (url) =>
          url.pathname === "/projects/peer-tutoring-circles" &&
          url.searchParams.get("term") === past,
      ),
    ).toBe(true);
    expect(urls.some((url) => url.pathname === "/" && url.searchParams.get("term") === past)).toBe(
      true,
    );
  });
});
