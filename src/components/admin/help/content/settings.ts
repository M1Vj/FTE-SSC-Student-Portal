import type { HelpEntry } from "../help-entry";

export const content: Record<string, HelpEntry> = {
  "settings.amount-privacy": {
    title: "Amount privacy",
    what: "Choose how peso amounts appear on the public site. Percentages stay exact and officers see full amounts in the admin.",
    changes: [
      "Save Keep first digit, Hide last three digits, Hide all digits or Show full amounts with the other Homepage settings.",
    ],
    publicSees:
      "The chosen amount style in finance summaries, categories, receipts, projects and CSV downloads.",
    example: "Keep first digit shows ₱135,000.00 as ₱1**,***.**.",
  },
  "settings.homepage-hero": {
    title: "Homepage hero",
    what: "The large opening message at the top of the public homepage: a headline, a short introduction and two buttons.",
    changes: [
      "Saves the headline, the introduction, both button labels, which sections the hero shows and how many announcements appear.",
    ],
    publicSees: "The words, the buttons and the highlight card at the very top of the homepage.",
    example: 'Set the headline to "Open governance. Informed students."',
  },
  "settings.announcements": {
    title: "Announcements",
    what: "One council announcement, with a title and a message you can show or hide.",
    changes: [
      "Saves the announcement title and message.",
      "Turning the switch off keeps both words saved; the public homepage simply stops showing them.",
    ],
    publicSees: "A single announcement banner on the homepage, or nothing at all.",
    example: "Write a title, then leave the message empty until you have something to say.",
  },
  "settings.section-titles": {
    title: "Section titles",
    what: "Headings and introductions for Projects, Finance, Documents and Officers on the homepage, and for the separate Events page.",
    changes: ["Saves the heading and introduction for every homepage section."],
    publicSees: "The saved headings and introductions on the homepage and Events page.",
  },
  "settings.homepage-sections": {
    title: "Homepage sections",
    what: "The order of the blocks on the public homepage. Hero always stays first, and the other blocks can be moved up or down.",
    changes: ["Saves the order in which the homepage blocks appear."],
    publicSees: "The order of the blocks on the homepage.",
  },
  "settings.footer": {
    title: "Footer",
    what: "The footer at the bottom of every public page: the four-line statement, the council name, the address and the tagline.",
    changes: [
      "Saves each of the four statement lines, the organization name, the address line and the tagline.",
      "Lines two and four are shown in the accent colour on the public site.",
    ],
    publicSees:
      "The statement, the organization name, the address and the tagline at the bottom of every public page.",
    example: "Change line four to service. and the last line reads “service.”",
  },
  "settings.terms": {
    title: "Terms",
    what: "Manage council terms and choose the public site's default term. Only council admins can change terms.",
    changes: [
      "Drafts and archived terms stay hidden. Published terms can be selected publicly. There is no delete action.",
    ],
    publicSees:
      "Only published terms and their published information. The Current badge chooses the default.",
  },
  "settings.term-create": {
    title: "Add term",
    what: "Create a labelled academic term with a semester, school year and dates.",
    changes: ["Dates must not overlap another term."],
    publicSees: "Nothing until you publish the draft.",
  },
  "settings.term-edit": {
    title: "Edit term",
    what: "Change draft metadata using its loaded version. Published or archived metadata requires enabled corrections, review and a reason.",
    publicSees: "Saved corrections to a published term.",
  },
  "settings.term-publish": {
    title: "Publish term",
    what: "Make a draft term publicly selectable.",
    publicSees: "The term and its published information. The default term stays the same.",
  },
  "settings.term-current": {
    title: "Set as current",
    what: "Choose one published term as the default.",
    changes: ["The previous current term loses its Current badge."],
    publicSees: "The site opens on this term unless a visitor selects another.",
  },
  "settings.term-archive": {
    title: "Archive term",
    what: "Hide a term while keeping all data and history. Give a reason. Choose another current term first.",
    publicSees: "The term and its information disappear from public lists and reads.",
  },
  "settings.term-restore": {
    title: "Restore term",
    what: "Publish an archived term again.",
    publicSees: "The term and its published information return. The current term stays the same.",
  },
  "settings.recent-changes": {
    title: "Recent changes",
    what: "A list of the latest saves to these settings, newest first, with the time each one happened.",
    changes: ["Nothing. This list is a record of saves that already happened."],
    publicSees: "Nothing. Reading the history stays inside this admin.",
  },
  "settings.reset-everything": {
    title: "Reset everything",
    what: "Fills the public text and homepage visibility fields with defaults, without saving yet. Academic terms stay as they are.",
    changes: [
      "Fills the form with the starting values. Nothing is published until you choose Save changes.",
    ],
    publicSees: "Nothing until you choose Save changes.",
    example: "Choose Reset, then Discard to leave everything as it was.",
  },
  "settings.save-bar": {
    title: "Unsaved changes",
    what: "The bar that appears once you have changed something, with Save changes and Discard.",
    changes: [
      "Save changes applies the public text and homepage visibility fields together. Terms use their own actions.",
      "Discard throws away your edits and puts the last saved wording back.",
    ],
    publicSees: "Your new wording appears on the public site after Save changes succeeds.",
  },
};
