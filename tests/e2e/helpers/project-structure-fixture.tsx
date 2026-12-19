import { createRoot } from "react-dom/client";
import { ProjectDetails } from "../../../src/components/public/project-details";
import type { ComponentProps } from "react";

export function mount(project: ComponentProps<typeof ProjectDetails>["project"]) {
  createRoot(document.getElementById("project-fixture-root")!, {
    onUncaughtError(error) {
      document.body.dataset.fixtureError = String(error);
    },
  }).render(<ProjectDetails project={project} />);
}
