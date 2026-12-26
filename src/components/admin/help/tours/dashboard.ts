import type { TourDef } from "../help-entry";

export const tour: TourDef = {
  page: "dashboard",
  version: 3,
  steps: [
    {
      target: "[data-tour='dashboard-welcome']",
      title: "Welcome",
      body: "Start here for tasks, meetings, spending and recent changes.",
    },
    {
      target: "[data-tour='dashboard-todo']",
      title: "To do",
      body: "Review up to six tasks from your sections, including payments and attendance excuses.",
    },
    {
      target: "[data-tour='dashboard-spending']",
      title: "Spending",
      body: "See your available balance and spending by category.",
    },
    {
      target: "[data-tour='dashboard-activity']",
      title: "Recent activity",
      body: "View up to 50 permitted changes across terms from the latest 200.",
    },
    {
      target: "[data-tour='nav-current']",
      title: "Menu",
      body: "This is the page you're on. Choose another to move around.",
    },
    {
      target: "[data-tour='topbar-help']",
      title: "Account menu",
      body: "Replay this tour any time from here.",
    },
  ],
};
