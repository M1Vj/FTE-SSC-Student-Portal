import type { HelpEntry } from "../help-entry";
import type { SettingsTab } from "../../settings/settings-tab-state";

export function settingsHelpId(tab: SettingsTab) {
  return tab === "history" ? "settings.recent-changes" : `settings.${tab}`;
}

export const content: Record<string, HelpEntry> = {
  "settings.homepage": {
    title: "Homepage",
    what: "Save changes applies edits across public site tabs together. Check the tabs marked with a dot before saving. Discard clears all those edits.",
    publicSees: "Saved homepage text, section order and amount privacy settings.",
  },
  "settings.accounts": {
    title: "Officer accounts",
    what: "Use Create invitation for a new officer. Grant only the sections they need and review them again before restoring access. If the link disappears when you leave the tab, check with the officer before using Regenerate setup link. It cancels the previous link and signs the officer out.",
    publicSees: "Login access is separate from the public officer directory.",
  },
  "settings.email": {
    title: "Email delivery",
    what: "Check the sender and recipients before saving. A test sends a real message when delivery is enabled. Keep sending credentials private.",
    publicSees: "Recipients can see the sender on delivered email.",
  },
  "settings.lists": {
    title: "Lists",
    what: "Review the choices and student form hints before saving. A placeholder is an example, not a saved student answer.",
    publicSees: "Saved hints appear in the corresponding student forms.",
  },
  "settings.attendance-privacy": {
    title: "Attendance privacy",
    what: "Set the default attendance privacy notice used for new events. Explain what you collect, why you need it and whom students can contact. Review all edits before saving.",
    publicSees: "The saved attendance privacy notice.",
  },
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
      "Drafts and archived terms stay hidden. Use Archive to hide a non-current term and keep its records.",
      "Delete moves a non-current term, its records and unshared files to Trash. Type the exact name shown, give a one-line reason of 10–500 characters and choose Move to Trash.",
      "To recover the term, open Trash and check the Manila time shown under “Restore before”. Choose Restore and confirm before the deadline. You have up to 7 days.",
    ],
    publicSees:
      "Only published terms and their published information. If no published term is marked Current, the site looks for one covering today in Manila.",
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
    publicSees:
      "The term and its published information. Check which term opens by default after publishing.",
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
    what: "Restore publishes even an archived draft. Check its content first.",
    publicSees:
      "The term and its published information. Check which term opens by default after restoring.",
  },
  "settings.recent-changes": {
    title: "Recent changes",
    what: "Up to 10 settings changes you can view from the latest 200 audit entries. An empty list does not rule out earlier saves or changes outside your access.",
    changes: ["Nothing. This list is a record of saves that already happened."],
    publicSees: "Nothing. Reading the history stays inside this admin.",
  },
  "settings.reset-everything": {
    title: "Reset public homepage & lists",
    what: "Restores homepage, footer, amount privacy and student hint defaults. Saved list options, terms and the attendance privacy notice stay unchanged.",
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
