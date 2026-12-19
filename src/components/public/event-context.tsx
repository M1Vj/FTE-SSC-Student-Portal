import { publicBoardRepository } from "@/domain/supabase-board-repository";
import { SandboxAdminStore } from "@/server/admin/sandbox-store";
import { canUsePublicFixtures } from "@/lib/supabase/env";

export async function resolveEventBoard(params: Record<string, string | string[] | undefined>) {
  const raw = params.term;
  const values = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  const requested = values.length === 1 ? values[0] : undefined;
  const source = await publicBoardRepository.getPublicBoard(requested);
  const board =
    source.state === "ready" && canUsePublicFixtures()
      ? {
          ...source,
          publication: {
            ...source.publication,
            events: (await new SandboxAdminStore().listEvents(source.term.id)).filter(
              (event) => event.published,
            ),
          },
        }
      : source;
  const notice =
    values.length > 1
      ? "Multiple publication selections were provided. Showing the header selection."
      : board.state === "ready" && requested !== undefined && !board.requestedTermFound
        ? "The requested publication is not available. Showing the header selection."
        : undefined;
  return { board, notice };
}
