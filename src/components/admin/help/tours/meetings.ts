import type { TourDef } from "../help-entry";

export const tour: TourDef = {
  page: "meetings",
  version: 1,
  steps: [
    {
      target: "[data-tour='meetings-list']",
      title: "Meetings in one list",
      body: "Every council meeting lives here. Search it, filter it, and open any row for details.",
    },
    {
      target: "[data-tour='meetings-filter']",
      title: "Show upcoming or past",
      body: "Use When to switch between Upcoming, Past, and All. Upcoming is the default.",
    },
    {
      target: "[data-tour='meetings-filter']",
      title: "Pick a day",
      body: "Open the same filter and choose a day in the calendar to see only that day's meetings.",
    },
    {
      target: "[data-tour='meetings-schedule']",
      title: "Schedule a meeting",
      body: "Add a meeting with a title, kind, date, times, and place.",
    },
    {
      target: "[data-tour='meetings-list']",
      title: "Open a meeting for agenda and attendance",
      body: "Choose any row to set the agenda and take attendance. Past meetings correct through a staged session with a reason.",
    },
    {
      target: "[data-tour='topbar-help']",
      title: "Get help any time",
      body: "Open this help to learn what each field means and what students see. Replay this tour any time from here.",
    },
  ],
};
