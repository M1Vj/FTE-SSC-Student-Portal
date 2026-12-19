import type { MetadataRoute } from "next";
import { publicBoardRepository } from "@/domain/supabase-board-repository";
import { siteUrl } from "@/lib/site-url";
import { publicCanonical } from "@/domain/public-metadata";

export const revalidate = 300;
const STATIC_ROUTES = ["/", "/projects", "/events", "/contact", "/privacy", "/terms"];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const terms = await publicBoardRepository.getPublishedTerms();
  const boards = await Promise.all(
    terms.map((term) => publicBoardRepository.getPublicBoard(term.slug)),
  );
  const entries: MetadataRoute.Sitemap = STATIC_ROUTES.map((route) => ({
    url: `${base}${route}`,
    changeFrequency: "weekly",
  }));
  for (const board of boards) {
    if (board.state !== "ready" || !board.requestedTermFound) continue;
    if (!board.term.isCurrent)
      entries.push({
        url: `${base}${publicCanonical("/", board.term)}`,
        changeFrequency: "monthly",
      });
    for (const project of board.publication.projects) {
      if (project.published && project.detailsPublic)
        entries.push({
          url: `${base}${publicCanonical(`/projects/${encodeURIComponent(project.slug)}`, board.term)}`,
          changeFrequency: "monthly",
        });
    }
    for (const event of board.publication.events ?? []) {
      if (event.published !== false)
        entries.push({
          url: `${base}${publicCanonical(`/events/${encodeURIComponent(event.slug)}`, board.term)}`,
          changeFrequency: "monthly",
        });
    }
  }
  return entries;
}
