import type { HelpEntry } from "../help-entry";

export const content: Record<string, HelpEntry> = {
  "officers.page": {
    title: "Officers",
    what: "Keep the council’s officer list and contact details up to date.",
    changes: [
      "Add or edit council details, review attendance and history, and mark former officers without deleting their history.",
    ],
    publicSees: "Filtering and officer history stay inside the admin.",
  },
  "officers.editor": {
    title: "Officer details",
    what: "Add or update a council officer’s name, position, committee and contact details.",
    changes: [
      "The saved details are used in officer and meeting attendance lists. Council membership and login access are separate.",
    ],
    publicSees: "This form does not publish a page or send an email.",
  },
  "officers.former": {
    title: "Former officers",
    what: "Mark someone as former when they leave the council. Give a reason of 10–500 characters.",
    changes: [
      "They disappear from new attendance lists. Their attendance and recorded history remain. Restore as active reverses this status.",
    ],
    publicSees: "The reason and history stay private.",
  },
  "officers.position": {
    title: "Position",
    what: "Use the officer’s council role, such as President or Secretary.",
    changes: ["The saved role appears alongside their name in the officer directory."],
    publicSees: "This form does not publish a page.",
  },
  "officers.name": {
    title: "Full name",
    what: "Enter the name used in the council’s officer and attendance lists.",
    changes: ["Use 2–80 characters. Changing the name keeps this officer’s existing history."],
    publicSees: "This form does not publish a page.",
  },
  "officers.committee": {
    title: "Committee",
    what: "Leave the committee blank, choose an existing committee or enter a new one.",
    changes: [
      "The saved committee becomes available in the directory filter. It does not grant login permissions.",
    ],
    publicSees: "Filtering stays inside the admin.",
  },
  "officers.email": {
    title: "Email",
    what: "An optional contact address. Enter a valid email or leave it blank.",
    changes: [
      "The directory can open this address in your email app. Changing it does not change an existing login account’s email.",
    ],
    publicSees: "Saving here does not send an email.",
  },
  "officers.hours": {
    title: "Office hours",
    what: "An optional note about when the officer is available.",
    changes: ["The saved note appears in their officer details."],
    publicSees: "This form does not publish a page.",
  },
  "officers.attendance": {
    title: "Attendance",
    what: "Attendance is calculated from recorded meetings. Present and Late count as attended.",
    changes: ["Update attendance in Meetings. A dash means no recorded attendance is available."],
    publicSees: "This attendance history stays inside the admin.",
  },
  "officers.filters": {
    title: "Filter officers",
    what: "You narrow the list by committee, and choose whether former officers are included.",
    changes: ["Only matching officers appear. Nobody's committee or status changes."],
    publicSees: "Nothing. Filtering stays inside this admin.",
  },
  "officers.sort": {
    title: "Sort officers",
    what: "You view the list in public order or sort it by name, position or attendance.",
    changes: [
      "Rows change order. Attendance uses recorded meetings; officers with no recorded meetings sort last.",
    ],
    publicSees: "Nothing. Sorting stays inside this admin.",
  },
};
