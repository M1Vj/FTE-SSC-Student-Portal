import type { HelpEntry } from "../help-entry";

export const content: Record<string, HelpEntry> = {
  "messages.filter-status": {
    title: "Status filter",
    what: "You show only New, In review, or Resolved messages. Pick All to see everything again.",
    changes: ["The list updates as soon as you pick. This page is where you save."],
    publicSees: "Nothing. Filtering stays inside this admin.",
  },
  "messages.filter-topic": {
    title: "Topic filter",
    what: "You show only messages about the topics you tick. Unticking all shows everything again.",
    changes: [
      "Ticking more topics shows more, not fewer, of them. Unticking all shows everything again.",
    ],
    publicSees: "Nothing. Filtering stays inside this admin.",
  },
  "messages.sort": {
    title: "Sort order",
    what: "You order messages newest or oldest first. Newest first helps you spot fresh feedback.",
    changes: ["Nothing is saved; it only reorders what you see."],
    publicSees: "Nothing. Sorting stays inside this admin.",
  },
  "messages.status": {
    title: "New, In review, Resolved",
    what: "New means nobody has started on it yet. In review means someone is handling it. Resolved means it needs nothing more.",
    changes: [
      "Choosing a status saves at once and shows a confirmation.",
      "Choosing Resolved locks the message, so moving it back later needs corrections turned on in Settings.",
    ],
    publicSees: "Nothing. Messages and their status stay private.",
  },
  "messages.status-new": {
    title: "New",
    what: "You see a message nobody has started on yet. New ones show a dot in the list.",
    changes: ["Changing to In review or Resolved updates the list at once."],
    publicSees: "Nothing. This stays private.",
  },
  "messages.status-review": {
    title: "In review",
    what: "You have seen this message and someone is handling it. It stays off the public site.",
    changes: ["Moving it to Resolved locks it against ordinary edits."],
    publicSees: "Nothing. This stays private.",
  },
  "messages.status-resolved": {
    title: "Resolved",
    what: "You mark a message handled when it needs nothing more. It locks, so moving it back needs corrections turned on in Settings.",
    changes: ["Choosing Resolved locks the message against ordinary status changes."],
    publicSees: "Nothing. This stays private.",
  },
  "messages.notes": {
    title: "Internal notes",
    what: "You keep private reminders about this message. Only officers with access to Messages can read them.",
    changes: [
      "Adding a note is saved at once. Only you can read it back.",
      "Adding a note updates the message, so save any status change first or reload after the note.",
    ],
    publicSees: "Nothing. This stays private.",
    example: "Called the sender, waiting for their photos.",
  },
  "messages.reply": {
    title: "Reply by email",
    what: "You send an email answer to the sender. The button appears only when they shared an email address and replies are on in Settings.",
    changes: ["The sender gets your subject and message."],
    publicSees: "Only the sender sees your reply, in their inbox.",
  },
  "messages.correct": {
    title: "Correct",
    what: "You fix a locked resolved message after a mistake. You write a reason of ten characters or more.",
    changes: ["The fix and your reason stay in history."],
    publicSees: "Nothing. This stays private.",
  },
  "messages.history": {
    title: "History",
    what: "You see every change to this message, with who made it and when, ten at a time. Older events goes further back; nothing is cut off.",
    changes: ["Reading history changes nothing. It only records what already happened."],
    publicSees: "Nothing. This stays private.",
  },
  "messages.reply-to": {
    title: "Reply address",
    what: "You see the sender's address, filled in for you. It cannot be changed.",
    changes: ["Your reply sends to this address and nowhere else."],
    publicSees: "Nothing. This stays private.",
  },
  "messages.reply-subject": {
    title: "Reply subject",
    what: "You write the subject line, starting with the topic. Edit it before sending when needed.",
    changes: ["Choosing Send reply delivers it. Nothing changes until then."],
    publicSees: "The sender sees it as the subject of your reply.",
  },
  "messages.reply-body": {
    title: "Reply message",
    what: "You tell the sender what they need to know, in plain words. It sends when you choose Send reply.",
    changes: ["Only the words you send go out; nothing changes before that."],
    publicSees: "Only the sender sees your reply, in their inbox.",
  },
};
