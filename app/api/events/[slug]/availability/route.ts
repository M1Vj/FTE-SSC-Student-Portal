import type { NextRequest } from "next/server";
import { resolveEventBoard } from "@/components/public/event-context";
import { CURRENT_EVENTS, HISTORICAL_EVENTS } from "@/domain/events-fixture";
import { PUBLIC_BOARD_FIXTURE } from "@/domain/public-board-fixture";
import { publicBoardRepository } from "@/domain/supabase-board-repository";
import { canUsePublicFixtures } from "@/lib/supabase/env";
export const revalidate = 0;
export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 120)
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const terms = request.nextUrl.searchParams.getAll("term");
  try {
    const requested = terms.length === 1 ? terms[0] : undefined;
    const term = (await publicBoardRepository.getPublishedTerms()).find(
      (term) => term.slug === requested,
    );
    const { board } = await resolveEventBoard({
      ...(term ? { term: term.slug } : {}),
    });
    if (board.state === "unavailable")
      return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
    let exists =
      board.state === "ready" &&
      board.publication.events?.some((event) => event.slug === slug && event.published !== false);
    // Preserve durable legacy URLs across the semester selector, but verify
    // they remain published before allowing the page's semester notice.
    if (!exists && canUsePublicFixtures()) {
      const legacy = [...CURRENT_EVENTS, ...HISTORICAL_EVENTS].find((event) => event.slug === slug);
      const term = PUBLIC_BOARD_FIXTURE.terms.find((term) => term.id === legacy?.termId);
      if (term) {
        const { board: original } = await resolveEventBoard({ term: term.slug });
        exists =
          original.state === "ready" &&
          original.publication.events?.some(
            (event) => event.slug === slug && event.published !== false,
          );
      }
    }
    return new Response(null, {
      status: exists ? 204 : 404,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
