import type { HelpEntry } from "../help-entry";

export const content: Record<string, HelpEntry> = {
  "ui-kit.search": {
    title: "Search",
    what: "Type a few letters to narrow the list below.",
    publicSees: "Nothing. This stays private.",
  },
  "ui-kit.status-filter": {
    title: "Status filter",
    what: "Show only the items with the status you pick.",
    changes: ["The list below updates right away."],
    publicSees: "Nothing. This stays private.",
  },
  "ui-kit.showcase-field": {
    title: "Project name",
    what: "The name visitors see at the top of the project page.",
    changes: ["Updates the name everywhere this project appears."],
    publicSees: "Visitors see the new name on the project page.",
    example: "Project Basa mobile library",
  },
  "ui-kit.danger": {
    title: "Delete",
    what: "Removes the item for good. You cannot undo this.",
    changes: ["The item leaves every list in the admin."],
    publicSees: "Visitors stop seeing the item.",
  },
  "ui-kit.budget": {
    title: "Budget",
    what: "The planned cost of this project in pesos.",
    changes: ["The amount feeds the finance totals for this term."],
    publicSees: "Visitors see the amount on the public project page.",
  },
  "ui-kit.correction": {
    title: "Correcting a locked item",
    what: "A locked item can only change through a correction with a reason.",
    changes: ["Your edits and reason save together as one change."],
    publicSees: "Visitors see the corrected value once it is public.",
  },
  "ui-kit.dialog": {
    title: "Dialog",
    what: "A dialog holds one task in front of the page until you finish it.",
    changes: ["Only one dialog is open at a time, so the page behind it waits."],
    publicSees: "Nothing. This stays private.",
  },
};
