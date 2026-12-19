import type { TourDef } from "../help-entry";
export const tour: TourDef = {
  page: "events",
  version: 1,
  steps: [
    {
      target: "[data-tour='events-toolbar']",
      title: "Manage council events",
      body: "Write an event story, add photographs and publish it when it is ready.",
    },
    {
      target: "[data-tour='events-search']",
      title: "Find an event",
      body: "Search by title or venue. Filter by term or publication status.",
    },
    {
      target: "[data-tour='events-table']",
      title: "Open the editor",
      body: "Choose an event to review its details, publication and history.",
    },
    {
      target: "[data-tour='events-add']",
      title: "Start with a draft",
      body: "New event opens a private draft.",
    },
    {
      target: "[data-tour='topbar-help']",
      title: "Account menu",
      body: "Replay this tour any time from here.",
    },
  ],
};
