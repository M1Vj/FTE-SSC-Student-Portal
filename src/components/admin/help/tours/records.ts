import type { TourDef } from "../help-entry";

export const tour: TourDef = {
  page: "records",
  version: 1,
  steps: [
    {
      target: "[data-tour='records-toolbar']",
      title: "Your council file",
      body: "Every council document lives here, with its status always visible.",
    },
    {
      target: "[data-tour='records-search']",
      title: "Find anything",
      body: "Search by title or number, then narrow by status or kind.",
    },
    {
      target: "[data-tour='records-add']",
      title: "Add a record",
      body: "Add one document at a time with its date and kind.",
    },
    {
      target: "[data-tour='records-table']",
      title: "Open a record to change who can see it",
      body: "Open any row to publish, archive or fix it with a reason.",
    },
    {
      target: "[data-tour='topbar-help']",
      title: "Account menu",
      body: "Replay this tour any time from here.",
    },
  ],
};
