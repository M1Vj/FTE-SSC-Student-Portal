import type { TourDef } from "../help-entry";

export const tour: TourDef = {
  page: "settings",
  version: 1,
  steps: [
    {
      target: "[data-tour='settings-tabs'], .admin-settings-tabs [role='tablist']",
      title: "Settings sections",
      body: "Use the arrow keys to move between your tabs. A dot marks unsaved changes.",
    },
    {
      target: "[data-tour='settings-help']",
      title: "Help for this tab",
      body: "Open this note to check what changes and what others can see.",
    },
    {
      target: "[data-tour='topbar-help']",
      title: "Account menu",
      body: "Replay this tour any time from here.",
    },
  ],
};
