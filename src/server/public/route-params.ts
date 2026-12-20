import "server-only";

import { notFound } from "next/navigation";
import { getPublicDataMode } from "@/lib/supabase/env";
import { publicBoardRepository } from "@/domain/supabase-board-repository";

export type PublicRouteProps = {
  params?: Promise<{ term?: string }>;
};

export async function publicRouteQuery({ params }: PublicRouteProps = {}) {
  const term = (await params)?.term;
  if (term === "__multiple") return { term: ["", ""] };
  // Missing configuration cannot establish that a saved publication URL is invalid.
  if (term !== undefined && getPublicDataMode() !== "unavailable") {
    const terms = await publicBoardRepository.getPublishedTerms();
    if (!terms.some((published) => published.slug === term)) notFound();
  }
  return term === undefined ? {} : { term };
}

export async function publishedTermParams() {
  return (await publicBoardRepository.getPublishedTerms()).map(({ slug }) => ({ term: slug }));
}

export async function publishedStoryParams(kind: "projects" | "events", withTerm = false) {
  const terms = await publicBoardRepository.getPublishedTerms();
  if (kind === "events") {
    const boards = await Promise.all(
      terms.map(({ slug }) => publicBoardRepository.getPublicEvents(slug)),
    );
    const paths = boards.flatMap((board) => {
      if (board.state !== "ready" || !board.requestedTermFound) return [];
      return board.publication.events
        .filter((event) => event.published !== false)
        .map(({ slug }) => (withTerm ? { term: board.term.slug, slug } : { slug }));
    });
    return [...new Map(paths.map((path) => [JSON.stringify(path), path])).values()];
  }
  const boards = await Promise.all(
    terms.map(({ slug }) => publicBoardRepository.getPublicBoard(slug)),
  );
  const paths = boards.flatMap((board) => {
    if (board.state !== "ready" || !board.requestedTermFound) return [];
    return board.publication.projects
      .filter((project) => project.published && project.detailsPublic)
      .map(({ slug }) => (withTerm ? { term: board.term.slug, slug } : { slug }));
  });
  return [...new Map(paths.map((path) => [JSON.stringify(path), path])).values()];
}
