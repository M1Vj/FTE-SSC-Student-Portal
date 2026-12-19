import type { TourDef } from "../help-entry";

export const tour: TourDef = {
  page: "dashboard",
  version: 2,
  steps: [
    {
      target: "[data-tour='dashboard-welcome']",
      title: "Welcome",
      body: "Start here for tasks, meetings, spending and recent changes.",
    },
    {
      target: "[data-tour='dashboard-todo']",
      title: "To do",
      body: "Up to six urgent tasks appear here. Open one to act on it.",
    },
    {
      target: "[data-tour='dashboard-spending']",
      title: "Spending",
      body: "See your available balance and spending by category.",
    },
    {
      target: "[data-tour='dashboard-activity']",
      title: "Recent activity",
      body: "Select View all to see up to 50 recent changes you have access to.",
    },
    {
      target: "[data-tour='nav-current']",
      title: "Menu",
      body: "This is the page you're on. Click it again to collapse the menu.",
    },
    {
      target: "[data-tour='topbar-help']",
      title: "Account menu",
      body: "Replay this tour any time from here.",
    },
  ],
};
