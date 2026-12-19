import type { TourDef } from "../help-entry";

export const tour: TourDef = {
  page: "messages",
  version: 4,
  steps: [
    {
      target: "[data-tour='messages-list']",
      title: "What lives here",
      body: "Every note sent through the public feedback form lands here, newest first.",
    },
    {
      target: "[data-tour='messages-filter']",
      title: "Filter by status",
      body: "Start with New, move handled threads to In review, and close them as Resolved.",
    },
    {
      target: "[data-tour='messages-table'], .msg-page .adm-scroll-list",
      title: "Open a message",
      body: "Open any row to read it in full, change its status, and add a private note.",
    },
    {
      target: "[data-tour='messages-table'], .msg-page .adm-scroll-list",
      title: "Notes stay private",
      body: "Internal notes live in the open message. Only signed-in officers can read them, and the sender never sees them.",
    },
    {
      target: "[data-tour='topbar-help']",
      title: "Help stays here",
      body: "Open the help menu to replay this tour any time from here.",
    },
  ],
};
