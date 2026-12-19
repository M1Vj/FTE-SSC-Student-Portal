import { createRoot } from "react-dom/client";
import { OfficerDirectory } from "../../../src/components/public/officer-directory";
import type { PublicBoardReady } from "../../../src/domain/public-board";

export function mount(board: PublicBoardReady) {
  const root = createRoot(document.getElementById("officer-disposal-root")!);
  const render = () =>
    root.render(<OfficerDirectory publication={{ ...board.publication }} term={board.term} />);
  render();
  return render;
}
