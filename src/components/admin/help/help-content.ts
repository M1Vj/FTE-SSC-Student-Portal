import type { HelpEntry } from "./help-entry";
import { content as events } from "./content/events";
import { content as dashboard } from "./content/dashboard";
import { content as finances } from "./content/finances";
import { content as meetings } from "./content/meetings";
import { content as messages } from "./content/messages";
import { content as officers } from "./content/officers";
import { content as projectEditor } from "./content/project-editor";
import { content as projects } from "./content/projects";
import { content as records } from "./content/records";
import { content as settings } from "./content/settings";
import { content as shell } from "./content/shell";
import { content as uiKit } from "./content/ui-kit";

export const helpContent = {
  ...events,
  ...shell,
  ...dashboard,
  ...messages,
  ...projects,
  ...projectEditor,
  ...finances,
  ...records,
  ...meetings,
  ...officers,
  ...settings,
  ...uiKit,
} satisfies Record<string, HelpEntry>;

export type HelpId = keyof typeof helpContent;

export type { HelpEntry };
