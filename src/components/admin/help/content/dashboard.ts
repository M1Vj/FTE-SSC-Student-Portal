import type { HelpEntry } from "../help-entry";

export const content: Record<string, HelpEntry> = {
  "dashboard.todo": {
    title: "To do",
    what: "Up to six links to messages, records, unpublished expenses, payments, excuses or appeals you can review.",
    changes: [
      "Unassigned payments appear by submission date. Excuses use the event date.",
      "Return here after each review. If a check fails, choose Reload dashboard.",
    ],
    publicSees:
      "Only authorized officers see these links. Payment details and excuse reasons stay private.",
    example: "“Review pending payments” opens one collection with Pending selected.",
  },
  "dashboard.meetings": {
    title: "Next meetings",
    what: "Up to three meetings from today onward by Manila date. Today’s meetings stay listed after they end. Check each meeting for its time and venue.",
    changes: [
      "“All meetings” opens the Meetings page with the full schedule.",
      "Rescheduling a meeting on the Meetings page updates this block.",
    ],
    publicSees:
      "Students never see this schedule. They see meeting attendance in the Officers section once the term is published.",
  },
  "dashboard.spending": {
    title: "Spending this term",
    what: "This term's money goes by category: the five biggest, then one Other row combining the rest. Each row shows its peso amount and its percentage of the total, and the bar is that same percentage.",
    changes: [
      "Logging, publishing or voiding an expense on the Finances page updates these bars.",
      "Voided expenses never count toward any bar.",
    ],
    publicSees:
      "Students see the same published expenses in the Finances table on the public site, but not this chart.",
  },
  "dashboard.balance": {
    title: "Available balance",
    what: "Opening funds plus inflows, minus spending and commitments. A negative balance means spending and commitments exceed your funds.",
    changes: ["Logging an expense on the Finances page updates this figure."],
    publicSees:
      "Your balance includes approved unpublished expenses. Students see a balance based on published expenses only, so the figures can differ.",
    example:
      "With ₱50,000 opening funds and a ₱10,000 Approved expense, you see ₱40,000; students see ₱50,000 until publication. Voided expenses do not count.",
  },
  "dashboard.activity": {
    title: "Recent activity",
    what: "Up to 50 actions you can view across terms, drawn from the latest 200. Repeated actions are grouped.",
    changes: [
      "To confirm a save, check the item itself. A change may not appear in this list.",
      "You only see activity for sections you have access to.",
    ],
    publicSees: "Students never see this feed, only the published result.",
  },
  "dashboard.activity-all": {
    title: "All recent activity",
    what: "This list shows up to 50 actions you can view from the last 200. Repeated actions appear together. Older changes may be missing.",
    changes: ["Opening this list does not change data."],
    publicSees: "Students never see this list. It stays inside the admin for officers only.",
  },
};
