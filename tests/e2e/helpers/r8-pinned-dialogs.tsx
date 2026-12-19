import { createRoot } from "react-dom/client";
import type { ComponentProps } from "react";
import { FundsOverview } from "../../../src/components/public/funds-overview";
import { OfficerDirectory } from "../../../src/components/public/officer-directory";

export type PinnedDialogProps = {
  funds: ComponentProps<typeof FundsOverview>;
  officers: ComponentProps<typeof OfficerDirectory>;
};

export function mount({ funds, officers }: PinnedDialogProps) {
  createRoot(document.getElementById("r8-pinned-dialogs")!).render(
    <>
      <FundsOverview {...funds} />
      <OfficerDirectory {...officers} />
    </>,
  );
}
