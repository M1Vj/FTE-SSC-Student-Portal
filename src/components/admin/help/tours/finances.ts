import type { TourDef } from "../help-entry";

// Tour targets on the page: data-tour="finances-list" on the list Surface,
// data-tour="finances-filter" on the FilterMenu, data-tour="finances-balance"
// on the KeyFigures line, data-tour="finances-log" on the Log expense action.
// ScrollTable renders rows without per-row tour hooks (kit gap), so the
// "Expense list" step targets the table region (data-tour="finances-row") and
// its copy names the list, never a single row. KIT NEED: per-row tour hooks
// so a future step can spotlight the first row's open control directly.
export const tour: TourDef = {
  page: "finances",
  version: 1,
  steps: [
    {
      target: "[data-tour='finances-list']",
      title: "Money in and out",
      body: "Every peso the council spends is tracked here.",
    },
    {
      target: "[data-tour='finances-filter']",
      title: "Filter and sort",
      body: "Show one status or kind, or order by amount.",
    },
    {
      target: "[data-tour='finances-balance']",
      title: "Balance figures",
      body: "Balance, spent and the Semestral Budget move with approved and published expenses.",
    },
    {
      target: "[data-tour='finances-log']",
      title: "Log expense",
      body: "Add new spending here. It stays private until you publish it.",
    },
    {
      target: "[data-tour='finances-row']",
      title: "Expense list",
      body: "Open a row in this list to publish, void or see its history.",
    },
    {
      target: "[data-tour='topbar-help']",
      title: "Account menu",
      body: "Replay this tour any time from here.",
    },
  ],
};
