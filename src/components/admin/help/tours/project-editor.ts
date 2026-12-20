import type { TourDef } from "../help-entry";

export const tour: TourDef = {
  page: "project-editor",
  version: 1,
  steps: [
    {
      target: "[data-tour='project-editor-sections']",
      title: "Jump between sections",
      body: "Jump to any part of the project.",
    },
    {
      target: "[data-tour='project-editor-help']",
      title: "Every field explains itself",
      body: "Edit the name, web address, status and summary.",
    },
    {
      target: "[data-tour='project-editor-visibility']",
      title: "Choose what the public sees",
      body: "The card-details switch only applies when Public page is off. Hiding needs a reason.",
    },
    {
      target: "[data-tour='project-editor-savebar']",
      title: "Save your changes",
      body: "Unsaved edits wait here. Discard them or save them when you are ready.",
    },
    {
      target: "[data-tour='topbar-help']",
      title: "Account menu",
      body: "Replay this tour any time from here.",
    },
  ],
};
