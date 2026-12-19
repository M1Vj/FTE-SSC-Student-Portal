import type { HelpEntry } from "../help-entry";

export const content: Record<string, HelpEntry> = {
  "project-editor.basics": {
    title: "Basics",
    what: "You set the project name, web address, status and committee.",
    changes: ["Save changes updates these details. Public projects require a reviewed correction."],
    publicSees: "The name, status and summary on the public project card and page.",
  },
  "project-editor.name": {
    title: "Project name",
    what: "You name the project. Keep it short so it fits on the public card.",
    changes: ["Saving replaces the name wherever this project appears."],
    publicSees: "This exact name on the public project card and page.",
  },
  "project-editor.slug": {
    title: "Web address",
    what: "You choose the page address after /projects/. Changing it breaks old links.",
    changes: ["Saving moves the project to this address. Share the new link afterward."],
    publicSees: "This address in the browser bar on the public project page.",
    example: "/projects/project-basa",
  },
  "project-editor.status": {
    title: "Status",
    what: "You say whether the work is proposed, ongoing or completed.",
    changes: ["Saving updates the status shown in the project list and on its card."],
    publicSees: "This status chip on the public project card.",
  },
  "project-editor.committee": {
    title: "Responsible committee",
    what: "You pick the committee that owns this project.",
    changes: ["Saving replaces the responsible committee in the project's details."],
    publicSees: "This committee on the public project page.",
  },
  "project-editor.summary": {
    title: "Card summary",
    what: "You write one or two sentences about the project.",
    changes: ["Saving replaces the short summary; it leaves the full description alone."],
    publicSees: "The summary appears under the project name on the public project card.",
  },
  "project-editor.description": {
    title: "Full description",
    what: "You write the full story: what you did, who joined, and what changed.",
    changes: ["Saving replaces the full description; it leaves the card summary alone."],
    publicSees: "Turn on Rationale and objectives to show this text under Rationale.",
  },
  "project-editor.visibility": {
    title: "Who can see it",
    what: "You choose what the public can open and what shows on the card.",
    changes: ["Saving applies the switches. Hiding either needs a reason in the history."],
    publicSees: "While the public page is on, visitors can still open the card details.",
  },
  "project-editor.public-page": {
    title: "Public page",
    what: "You open or close the project's public page. Switching it off needs a reason.",
    changes: ["Saving changes whether visitors can open the page of a published project."],
    publicSees: "When off, visitors cannot open this project page.",
  },
  "project-editor.card-details": {
    title: "Card details",
    what: "When the public page is off, you choose whether the card shows the amount, timeline and committee.",
    changes: ["Saving keeps your card choice even while the public page is on."],
    publicSees:
      "While the public page is on, visitors can still open the card details. When it is off, the card follows this setting. Amount masking still applies.",
  },
  "project-editor.visibility-reason": {
    title: "Reason for hiding",
    what: "You write why the public can no longer see this. The reason is saved with the change.",
    changes: ["Saving records your 10–500 character reason with the visibility change."],
    publicSees: "Nothing. The reason stays inside this admin history.",
    example: "Moved to next term",
  },
  "project-editor.sdgs": {
    title: "UN Sustainable Development Goals",
    what: "You tick up to 5 goals this project supports.",
    changes: ["Saving replaces the project's selected goals with these choices."],
    publicSees: "These goal badges on the public project page.",
  },
  "project-editor.objectives": {
    title: "Objectives",
    what: "You list what this project sets out to do, one per line.",
    changes: ["Saving replaces the objectives with this list, in the order shown."],
    publicSees: "This list on the public project page.",
  },
  "project-editor.timeline": {
    title: "Timeline",
    what: "You set the start and end dates, add dated milestones, and track percent progress.",
    changes: [
      "Dates and milestones can be saved. Progress edits remain in your draft and cannot be saved yet.",
    ],
    publicSees: "The dates, milestones and progress on the public project page.",
  },
  "project-editor.start": {
    title: "Start date",
    what: "You set the day the work begins.",
    changes: ["Saving updates the timeline's start date."],
    publicSees: "This date in the timeline on the public project page.",
  },
  "project-editor.end": {
    title: "End date",
    what: "You set the day the work wraps up.",
    changes: ["Saving updates the end date. It must be on or after the start date."],
    publicSees: "This date in the timeline on the public project page.",
  },
  "project-editor.progress": {
    title: "Progress",
    what: "You enter a number from 0 to 100 for how far along the work is.",
    changes: ["This changes only your draft. Saving progress is not supported yet."],
    publicSees: "This percent beside the timeline on the public project page.",
  },
  "project-editor.milestones": {
    title: "Milestones",
    what: "You add dated checkpoints so officers can follow the work.",
    changes: ["Saving replaces the milestones. Each needs a label and a valid date."],
    publicSees: "These milestones in the timeline on the public project page.",
  },
  "project-editor.budget": {
    title: "Budget",
    what: "You set the planned budget and link expense receipts to show how much was spent.",
    changes: ["Saving updates the project budget figures; it creates no finance expense."],
    publicSees: "The planned budget and total of linked receipts on the public project page.",
  },
  "project-editor.budget-planned": {
    title: "Planned budget",
    what: "You set the total budget for this project, in pesos.",
    changes: ["Saving updates the planned amount. Use ₱0.00 to clear an existing amount."],
    publicSees: "This planned amount on the public project page.",
  },
  "project-editor.budget-spent": {
    title: "Spent so far",
    what: "Shows the total of the linked receipts. You can enter a spent amount when no receipts are linked.",
    changes: ["Removing the last linked receipt resets the spent amount to ₱0.00."],
    publicSees: "The public amount comes from the linked receipts.",
  },
  "project-editor.receipt": {
    title: "Linked receipts",
    what: "Search this term’s expense ledger and select up to 50 receipts for the project.",
    changes: ["Saving updates the links and the spent total."],
    publicSees: "The receipt numbers and spent total on the public project page.",
  },
  "project-editor.photos": {
    title: "Photos",
    what: "You add a cover photo and evidence photos. Uploads arrive soon.",
    changes: ["Photo edits and selected files stay in your draft and cannot be saved yet."],
    publicSees: "These photos on the public project page.",
  },
  "project-editor.tags": {
    title: "Custom tags",
    what: "You add short labels that help officers group projects.",
    changes: ["Tags change only your draft. Saving tags is not supported yet."],
    publicSees: "Nothing. Tags stay inside this admin.",
    example: "literacy, volunteers",
  },
  "project-editor.documents": {
    title: "Documents",
    what: "Upload PDF, JPG, PNG or WebP files up to 10 MB each.",
    changes: ["Uploads start private. The switch saves each file's visibility immediately."],
    publicSees:
      "Files you mark Public when the project page and its Documents section are visible.",
  },
  "project-editor.link-record": {
    title: "Link a record",
    what: "You pick a council record to attach to this project.",
    changes: ["Link adds it to your draft. Saving new links is not supported yet."],
    publicSees: "This record in Documents on the public project page.",
  },
  "project-editor.public-sections": {
    title: "Public page sections",
    what: "You switch each part of the public page on or off.",
    changes: [
      "Saving updates the section preferences. Public display depends on the site's supported sections.",
      "Turning off Results hides status notes, progress and reported results. The project status still shows.",
    ],
    publicSees:
      "Visitors always see Status, Timeline and Budget. You choose which other sections they can see.",
  },
};
