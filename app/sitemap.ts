import type { MetadataRoute } from "next";
import { withPublicBoardAbortSignal } from "@/domain/live-public-board";
import type { PublicBoardResult, PublicEventBoardResult } from "@/domain/public-board";
import { publicBoardRepository } from "@/domain/supabase-board-repository";
import { logger } from "@/lib/logger";
import { siteUrl } from "@/lib/site-url";
import { publicCanonical } from "@/domain/public-metadata";

export const revalidate = 300;
const STATIC_ROUTES = ["/", "/projects", "/events", "/contact", "/privacy", "/terms"];
const SITEMAP_BOARD_TIMEOUT_MS = 5000;

async function readTermBoardWithBudget(termSlug: string): Promise<PublicBoardResult> {
  const controller = new AbortController();
  const timeoutError = new Error("Sitemap board read timed out");
  let onAbort: (() => void) | undefined;
  let boardPromise: Promise<PublicBoardResult> | undefined;
  let completed = false;
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () =>
      reject(controller.signal.reason instanceof Error ? controller.signal.reason : timeoutError);
    controller.signal.addEventListener("abort", onAbort, { once: true });
  });
  const timeout = setTimeout(() => controller.abort(timeoutError), SITEMAP_BOARD_TIMEOUT_MS);
  try {
    boardPromise = withPublicBoardAbortSignal(controller.signal, () =>
      publicBoardRepository.getPublicBoard(termSlug),
    );
    const board = await Promise.race([boardPromise, aborted]);
    completed = true;
    return board;
  } finally {
    clearTimeout(timeout);
    if (onAbort) controller.signal.removeEventListener("abort", onAbort);
    boardPromise?.catch(() => {});
    if (!completed && !controller.signal.aborted) {
      controller.abort(new Error("Sitemap board read aborted"));
    }
  }
}

async function loadTermBoard(
  termSlug: string,
): Promise<PublicBoardResult | PublicEventBoardResult> {
  try {
    return await readTermBoardWithBudget(termSlug);
  } catch (error) {
    logger.warn("sitemap_board_fallback", { termSlug });
    const events = await publicBoardRepository.getPublicEvents(termSlug);
    if (events.state === "unavailable") throw error;
    return events;
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const terms = await publicBoardRepository.getPublishedTerms();
  const boards = await Promise.all(terms.map((term) => loadTermBoard(term.slug)));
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
    const projects = "projects" in board.publication ? board.publication.projects : [];
    for (const project of projects) {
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
