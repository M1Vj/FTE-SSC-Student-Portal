import type { TourDef } from "../help-entry";

export const tour: TourDef = {
  page: "projects",
  version: 1,
  steps: [
    {
      target: "[data-tour='projects-toolbar']",
      title: "Every council project lives here",
      body: "Search, filter and sort the list, then open a row to edit it.",
    },
    {
      target: "[data-tour='projects-search']",
      title: "Find a project",
      body: "Type a project name to narrow the list as you type.",
    },
    {
      target: "[data-tour='projects-new']",
      title: "Start a project",
      body: "Add a new project with a name, web address, status and summary.",
    },
    {
      target: "[data-tour='topbar-help']",
      title: "Account menu",
      body: "Replay this tour any time from here.",
    },
  ],
};
