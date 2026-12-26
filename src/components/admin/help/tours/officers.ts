import type { TourDef } from "../help-entry";

export const tour: TourDef = {
  page: "officers",
  version: 1,
  steps: [
    {
      target: "[data-tour='officers-toolbar']",
      title: "Find an officer",
      body: "Search the directory or use filters to find current and former officers.",
    },
    {
      target: "[data-tour='officers-table']",
      title: "Officer directory",
      body: "Open a profile for details and attendance. Updating a profile does not change login access.",
    },
    {
      target: "[data-tour='topbar-help']",
      title: "Account menu",
      body: "Replay this tour any time from here.",
    },
  ],
};
