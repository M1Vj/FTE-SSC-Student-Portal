import type { HelpEntry } from "../help-entry";

export const content: Record<string, HelpEntry> = {
  "projects.search": {
    title: "Search projects",
    what: "You narrow the list by project name as you type.",
    changes: ["The list and result count follow your search; no project is edited."],
    publicSees: "Nothing. Searching stays inside this admin.",
  },
  "projects.status-filter": {
    title: "Status filter",
    what: "You show projects with one status: proposed, ongoing or completed.",
    changes: ["Only matching rows appear. The projects keep their saved status."],
    publicSees: "Nothing. Filtering stays inside this admin.",
  },
  "projects.visibility-filter": {
    title: "Public page filter",
    what: "You show projects whose public page is shown or hidden.",
    changes: ["The list shows matching projects; their visibility stays the same."],
    publicSees: "Nothing. Filtering stays inside this admin.",
  },
  "projects.sort": {
    title: "Sort",
    what: "You order the list by name, newest or status.",
    changes: [
      "Rows change order. Status puts ongoing projects first, then proposed and completed.",
    ],
    publicSees: "Nothing. Sorting stays inside this admin.",
  },
  "projects.new-name": {
    title: "Project name",
    what: "You name the project. Keep it short so it fits on the public card.",
    changes: [
      "Create project saves this name and opens its editor. The new project starts hidden.",
    ],
    publicSees: "This exact name on the public project card and page.",
    example: "Project Basa — Reading Corners",
  },
  "projects.new-slug": {
    title: "Web address",
    what: "You choose the page address after /projects/. It fills in from the name and you can change it.",
    changes: ["This becomes the project's address when its public page is shown."],
    publicSees: "This address in the browser bar on the public project page.",
    example: "/projects/project-basa",
  },
  "projects.new-status": {
    title: "Status",
    what: "You say whether the work is proposed, ongoing or completed.",
    changes: ["The saved project starts with this status. Creating it does not publish it."],
    publicSees: "This status chip on the public project card.",
  },
  "projects.new-summary": {
    title: "Short summary",
    what: "You write one or two sentences about the project.",
    changes: ["The saved summary accompanies the project when you show it publicly."],
    publicSees: "This summary under the project name on the public project card.",
  },
};
