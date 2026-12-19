import { createRoot } from "react-dom/client";
import { FundsOverview } from "../../../src/components/public/funds-overview";
import { publicPublication } from "../../../src/domain/amount-masking";
import type { PublicBoardReady } from "../../../src/domain/public-board";

export function mount(board: PublicBoardReady) {
  const first = board.publication.expenses[0]!;
  const expenses = Array.from({ length: 14 }, (_, index) => ({
    ...(board.publication.expenses[index] ?? first),
    receipt: `R8-RECEIPT-${index + 1}`,
    description: `R8 spending record ${index + 1}`,
  }));
  createRoot(document.getElementById("r8-spending-root")!).render(
    <FundsOverview
      publication={publicPublication({ ...board.publication, expenses }, "off")}
      term={board.term}
    />,
  );
}
