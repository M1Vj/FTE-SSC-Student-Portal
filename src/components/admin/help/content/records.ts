import type { HelpEntry } from "../help-entry";

export const content: Record<string, HelpEntry> = {
  "records.detail": {
    title: "Record details",
    what: "You see one record here: title, number, type, date, status and file.",
    changes: ["Status buttons change who can see it"],
    publicSees: "Only rows you mark public, in Documents on the public site.",
  },
  "records.search": {
    title: "Search",
    what: "You narrow the list by title or record number as you type.",
    changes: ["Only matching records stay in your list"],
    publicSees: "Nothing. Searching stays inside this admin.",
  },
  "records.status-filter": {
    title: "Status filter",
    what: "You show one status: draft, waiting, public or archived.",
    changes: ["Your list shows records with that status"],
    publicSees: "Nothing. Filtering stays inside this admin.",
  },
  "records.type-filter": {
    title: "Type filter",
    what: "You choose one or more document kinds, such as Minutes and Memorandum.",
    changes: ["The list includes any of your chosen kinds"],
    publicSees: "Nothing. Filtering stays inside this admin.",
  },
  "records.sort": {
    title: "Sort",
    what: "You order the list by newest, oldest or title.",
    changes: ["The order changes, while the records keep their status"],
    publicSees: "Nothing. Sorting stays inside this admin.",
  },
  "records.title": {
    title: "Title",
    what: "You name the document so officers can find it later.",
    changes: ["The saved name appears in the list and search results"],
    publicSees: "This exact title in Documents, once you make it public.",
    example: "Minutes of Regular Session 11",
  },
  "records.type": {
    title: "Type",
    what: "You pick the document kind, like Minutes or Memorandum.",
    changes: ["The saved kind places the record in its type filter"],
    publicSees: "This kind beside the title in Documents, once public.",
  },
  "records.doc-date": {
    title: "Document date",
    what: "You set the date written on the document itself.",
    changes: ["The saved date determines its newest or oldest order"],
    publicSees: "This date beside the title in Documents, once public.",
  },
  "records.file": {
    title: "Attach file",
    what: "You can choose a PDF or image to check its type and size. Uploads are coming soon.",
    changes: ["Your chosen file stays on this device and is not saved with the record"],
    publicSees: "Nothing from your chosen file. Any existing public attachment stays available.",
  },
  "records.action-review": {
    title: "Send for review",
    what: "You ask another officer to check this draft.",
    changes: ["It leaves Draft and waits for review"],
    publicSees: "Nothing. Drafts and waiting rows stay hidden.",
  },
  "records.action-publish": {
    title: "Make public",
    what: "You publish the record to the public site.",
    changes: ["Students can read it in Documents"],
    publicSees: "The full row in Documents on the public site.",
  },
  "records.action-archive": {
    title: "Archive",
    what: "You retire the record with a written reason.",
    changes: ["It leaves the public list with its reason kept"],
    publicSees: "Nothing. Archived rows leave Documents.",
  },
  "records.action-unpublish": {
    title: "Unpublish",
    what: "You return the record to drafts with a written reason.",
    changes: ["It leaves Documents with its reason kept"],
    publicSees: "Nothing. Unpublished rows leave Documents.",
  },
  "records.action-correct": {
    title: "Correct",
    what: "You fix a locked record with a written reason.",
    changes: ["The fix and its reason stay in history"],
    publicSees:
      "The corrected details if the record is Public. Draft and archived records stay hidden.",
  },
  "records.action-delete": {
    title: "Delete",
    what: "You remove a draft record with a written reason.",
    changes: ["The row is removed with its reason kept"],
    publicSees: "Nothing. Deleted rows never reach Documents.",
  },
  "records.action-draft": {
    title: "Back to draft",
    what: "You move this record back to your own working list.",
    changes: ["It leaves the review queue and waits as a draft"],
    publicSees: "Nothing. Drafts never reach the public site.",
  },
  "records.status-draft": {
    title: "Draft",
    what: "You are still working on this record.",
    changes: ["Send it for review or make it public when ready"],
    publicSees: "Nothing. Drafts never reach the public site.",
  },
  "records.status-review": {
    title: "Waiting for review",
    what: "Another officer still needs to check this record.",
    changes: ["Make it public after checking, or send it back to drafts"],
    publicSees: "Nothing. Waiting rows never reach the public site.",
  },
  "records.status-public": {
    title: "Public",
    what: "This record is published for everyone to read.",
    changes: ["Unpublish or archive it with a reason to remove it from Documents"],
    publicSees: "The full row in Documents on the public site.",
  },
  "records.status-archived": {
    title: "Archived",
    what: "This record is retired and kept for the file.",
    changes: ["Restore it as a draft to work on it again"],
    publicSees: "Nothing. Archived rows leave Documents.",
  },
};
