import type { TourDef } from "./help-entry";
import { tour as events } from "./tours/events";
import { tour as dashboard } from "./tours/dashboard";
import { tour as finances } from "./tours/finances";
import { tour as meetings } from "./tours/meetings";
import { tour as messages } from "./tours/messages";
import { tour as officers } from "./tours/officers";
import { tour as projectEditor } from "./tours/project-editor";
import { tour as projects } from "./tours/projects";
import { tour as records } from "./tours/records";
import { tour as settings } from "./tours/settings";
import { tour as uiKit } from "./tours/ui-kit";

export const tours: Record<string, TourDef> = Object.fromEntries(
  Object.entries({
    events,
    dashboard,
    messages,
    projects,
    "project-editor": projectEditor,
    finances,
    records,
    meetings,
    officers,
    settings,
    "ui-kit": uiKit,
  }).filter((entry): entry is [string, TourDef] => entry[1] !== null),
);

export function tourStorageKey(page: string, version: number) {
  return `fte-admin-tour:${page}:v${version}`;
}
