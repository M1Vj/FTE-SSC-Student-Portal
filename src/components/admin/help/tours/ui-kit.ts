import type { TourDef } from "../help-entry";

export const tour: TourDef = {
  page: "ui-kit",
  version: 1,
  steps: [
    {
      target: "[data-tour='records-search']",
      title: "Find anything fast",
      body: "Type here and the list below narrows as you type.",
    },
    {
      target: "[data-tour='records-filter']",
      title: "Slice the list",
      body: "Open Filter to show only one status, then clear it any time.",
    },
    {
      target: "[data-tour='records-table']",
      title: "Open any row",
      body: "Pick a row to see its details and history.",
    },
    {
      target: "[data-tour='topbar-help']",
      title: "Replay any time",
      body: "Replay this tour any time from here.",
    },
  ],
};
