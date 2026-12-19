import type { HelpEntry } from "../help-entry";

// Finances help. Verified against landed code 2026-10-01:
// - AdminExpenseStatus is Approved | Published | Voided; there is no Draft
//   (src/domain/admin-data.ts). Entries mentioning Draft were removed.
// - Spent sums non-voided expenses, Approved AND Published
//   (src/server/admin/finance.ts, spentIncludes).
// - Only Published expenses reach the public board (src/domain/public-board.ts).
// - Projects link to expenses through project details linkedReceipts.
// - correctEntityAction needs kind/id/reason plus a patch in one operation;
//   expense deletes are refused server-side (sandbox-store.ts deleteEntity).
// - Every entry carries what + changes + publicSees (v3-lane-common quality
//   bar; visual F5). Where nothing changes the entry says so literally.
export const content: Record<string, HelpEntry> = {
  "finances.search": {
    title: "Search expenses",
    what: "You find expenses by description or receipt number. The list filters as you type.",
    changes: ["Nothing on this page changes."],
    publicSees: "Nothing. This stays private.",
  },
  "finances.filter-status": {
    title: "Status filter",
    what: "You show only Approved, Published or Voided expenses. All shows everything again.",
    changes: ["Nothing on this page changes."],
    publicSees: "Nothing. This stays private.",
  },
  "finances.filter-category": {
    title: "Category filter",
    what: "You show only the spending kinds you tick, like Training. Counts say how many each holds.",
    changes: ["Nothing on this page changes."],
    publicSees: "Nothing. This stays private.",
  },
  "finances.filter-project": {
    title: "Project filter",
    what: "You show only expenses linked to the projects you tick. Only projects with expenses appear.",
    changes: ["Nothing on this page changes."],
    publicSees: "Nothing. This stays private.",
  },
  "finances.sort": {
    title: "Sort order",
    what: "You order by newest, oldest, or amount high to low and back. Newest first is the default.",
    changes: ["Nothing on this page changes."],
    publicSees: "Nothing. This stays private.",
  },
  "finances.download": {
    title: "Download CSV",
    what: "You save the filtered expenses as a spreadsheet file. Every filtered expense is in it, not only the page you are looking at.",
    changes: ["Nothing on this page changes."],
    publicSees: "Nothing. This stays private.",
  },
  "finances.log": {
    title: "Log expense",
    what: "You add a new expense with description, amount and date. It starts private until published.",
    changes: [
      "You can publish immediately when you choose Log and publish; otherwise it stays private.",
    ],
    publicSees: "Students see it only after you publish it, nothing before.",
  },
  "finances.edit": {
    title: "Edit expense",
    what: "You can change the receipt number, description, category, amount and date before first publishing an expense.",
    changes: [
      "The project link and expense history follow the new receipt number.",
      "If another officer saved first, your draft stays open. Review their values before retrying.",
    ],
    publicSees:
      "Nothing yet. Students see the corrected values only after you publish the expense.",
  },
  "finances.description": {
    title: "Description",
    what: "You write a short line saying what the money bought. Keep it plain so anyone understands.",
    changes: ["The saved expense shows the new text."],
    publicSees: "Students read it in the Finances table on the public site after you publish it.",
  },
  "finances.amount": {
    title: "Amount",
    what: "You type how much was spent, in pesos, numbers only without commas. It formats itself.",
    changes: ["The saved expense shows the new amount, and the totals move."],
    publicSees:
      "Students see this amount in the Finances table on the public site after you publish it.",
    example: "1500 means one thousand five hundred pesos.",
  },
  "finances.date": {
    title: "Date",
    what: "You pick the day the money was spent. It decides where the expense sits in time order.",
    changes: ["The saved expense moves to its new place in time order."],
    publicSees: "Students see the date beside the expense in the public Finances table.",
  },
  "finances.category": {
    title: "Category",
    what: "You choose the spending kind, like Training or Operations. It groups expenses in filters.",
    changes: ["The saved expense joins its new group in filters."],
    publicSees: "Students see it as the group in the public Finances table.",
  },
  "finances.project": {
    title: "Project",
    what: "You see the project linked to this expense through its receipt, if any. Council-wide spending has none.",
    changes: ["Nothing on this page changes."],
    publicSees: "Students see the project name beside the expense when linked.",
  },
  "finances.receipt-number": {
    title: "Receipt number",
    what: "You see the code on the paper receipt, like OR-2026-041. It helps you match records later.",
    changes: ["The saved expense keeps the new code for matching."],
    publicSees: "Students see it under the description in the public Finances table.",
  },
  "finances.receipt-file": {
    title: "Receipt file",
    what: "You can open an existing receipt file from the expense details. Adding files is not available yet.",
    changes: ["Opening a file changes no expense data."],
    publicSees: "A published expense can show its existing receipt file on the public site.",
  },
  "finances.status-approved": {
    title: "Approved",
    what: "You start every new expense here. You and other officers see it, but students do not. Publish it to show it, or void it with a reason if it should not count.",
    changes: ["Voiding it removes it from the totals; publishing moves it to the public table."],
    publicSees: "Nothing. This stays private.",
  },
  "finances.status-published": {
    title: "Published",
    what: "You made this expense live for students in the Finances table. It counts in the balance.",
    changes: ["It counts in the balance and stays public until voided."],
    publicSees: "Students see it in the Finances table on the public site.",
  },
  "finances.status-voided": {
    title: "Voided",
    what: "You cancelled this expense with a written reason, for example a duplicate. It stops counting everywhere.",
    changes: [
      "Voided expenses leave the balance and the public table. Log a corrected expense if needed.",
    ],
    publicSees: "Students no longer see it in the public Finances table.",
  },
  "finances.publish": {
    title: "Publish",
    what: "You show an approved expense to students. Confirming says exactly what they will see.",
    changes: ["It joins the public table. It already counts in the admin totals while approved."],
    publicSees: "Students see it in the Finances table on the public site.",
  },
  "finances.void": {
    title: "Void expense",
    what: "You cancel an approved or published expense that should not count, like a duplicate. You must write a reason of at least 10 characters.",
    changes: ["It leaves the balance and the public table."],
    publicSees: "Students no longer see it in the public Finances table.",
  },
  "finances.balance": {
    title: "Balance",
    what: "You see the money left: opening funds plus inflows, minus spent and the Semestral Budget. Negative shows in red.",
    changes: ["Approved and published expenses move this figure; voided ones never count."],
    publicSees: "Students see public funds information. Test mode changes stay on this computer.",
    example: "Opening funds ₱120,000 plus inflows minus spent minus the Semestral Budget.",
  },
  "finances.spent": {
    title: "Spent",
    what: "You see the total of approved and published expenses this term. Voided ones never count.",
    changes: ["Logging or voiding an expense moves this figure; publishing changes visibility."],
    publicSees: "Students see it beside the balance in the public funds section.",
  },
  "finances.committed": {
    title: "Semestral Budget",
    what: "You see money set aside for approved plans but not yet spent. It lowers what is left to use.",
    changes: ["Nothing on this page changes it; plans elsewhere move it."],
    publicSees: "Students see it beside the balance in the public funds section.",
  },
  "finances.correct": {
    title: "Correct expense",
    what: "You fix a published or voided expense after a mistake: edit it, review the change, and write a reason, all in one save.",
    changes: [
      "The fix and your reason stay in history.",
      "If another officer saved first, review their values before retrying. Your draft stays open.",
    ],
    publicSees: "Students see corrections to published expenses. Voided expenses stay hidden.",
  },
  "finances.history": {
    title: "History",
    what: "You see the latest big events for this expense, with who and why. Small edits are not listed.",
    changes: ["Nothing on this page changes."],
    publicSees: "Nothing. This stays private.",
  },
};
