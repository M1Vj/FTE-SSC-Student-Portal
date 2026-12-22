import { InvalidPublicEventArticleError } from "@/domain/live-public-board";
import { publicBoardRepository } from "@/domain/supabase-board-repository";
import type { PublicEventBoardResult, PublicEventResult } from "@/domain/public-board";
import { SandboxAdminStore } from "@/server/admin/sandbox-store";
import { canUsePublicFixtures } from "@/lib/supabase/env";

export type PublicEventDetailBoard =
  | PublicEventResult
  | Readonly<{
      state: "article-unavailable";
      councilId: "fte-ssc";
      requestedTermSlug?: string;
    }>;

function parseTermQuery(params: Record<string, string | string[] | undefined>) {
  const raw = params.term;
  const values = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  return {
    values,
    requested: values.length === 1 ? values[0] : undefined,
  };
}

function termSelectionNotice(
  values: readonly (string | undefined)[],
  requested: string | undefined,
  board: PublicEventBoardResult | PublicEventResult,
): string | undefined {
  return values.length > 1
    ? "That link names more than one semester. You’re seeing the one shown at the top of the page."
    : board.state === "ready" && requested !== undefined && !board.requestedTermFound
      ? "We couldn’t find that semester. You’re seeing the one shown at the top of the page."
      : undefined;
}

export async function resolveEventBoard(
  params: Record<string, string | string[] | undefined>,
): Promise<{ board: PublicEventBoardResult; notice: string | undefined }> {
  const { values, requested } = parseTermQuery(params);
  const source = await publicBoardRepository.getPublicEvents(requested);
  const board: PublicEventBoardResult =
    source.state === "ready" && canUsePublicFixtures()
      ? {
          ...source,
          publication: {
            events: (await new SandboxAdminStore().listEvents(source.term.id)).filter(
              (event) => event.published,
            ),
          },
        }
      : source;
  return { board, notice: termSelectionNotice(values, requested, board) };
}

export async function resolveEventDetail(
  slug: string,
  params: Record<string, string | string[] | undefined>,
): Promise<{ board: PublicEventDetailBoard; notice: string | undefined }> {
  const { values, requested } = parseTermQuery(params);
  let source: PublicEventResult;
  try {
    source = await publicBoardRepository.getPublicEvent(slug, requested);
  } catch (error) {
    if (error instanceof InvalidPublicEventArticleError) {
      return {
        board: {
          state: "article-unavailable",
          councilId: "fte-ssc",
          ...(requested === undefined ? {} : { requestedTermSlug: requested }),
        },
        notice: undefined,
      };
    }
    throw error;
  }
  if (source.state === "ready" && canUsePublicFixtures()) {
    const events = (await new SandboxAdminStore().listEvents(source.term.id)).filter(
      (event) => event.published,
    );
    const event = events.find((candidate) => candidate.slug === slug);
    const board: PublicEventResult = {
      state: "ready",
      councilId: source.councilId,
      ...(source.requestedTermSlug === undefined
        ? {}
        : { requestedTermSlug: source.requestedTermSlug }),
      requestedTermFound: source.requestedTermFound,
      term: source.term,
      terms: source.terms,
      publication: { events },
      ...(event ? { event } : {}),
    };
    return { board, notice: termSelectionNotice(values, requested, board) };
  }
  return { board: source, notice: termSelectionNotice(values, requested, source) };
}
