import type { HelpEntry } from "../help-entry";

export const content: Record<string, HelpEntry> = {
  "shell.term": {
    title: "Term",
    what: "The school term the figures on this site cover.",
    changes: ["Dashboard blocks and finance figures use this term."],
    publicSees: "Visitors see the same term dates on public pages.",
    example: "1st Sem · 2026–27",
  },
  "shell.testMode": {
    title: "Test mode",
    what: "You are using the safe copy on this computer. Nothing you change here reaches the live site.",
    changes: [
      "Test-mode edits never leave this computer; switching back to live does not carry them over.",
    ],
    publicSees: "Nothing. Visitors never see the Test mode row in your account menu.",
  },
  "shell.status": {
    title: "Status",
    what: "One 24px chip with a dot names each row's state.",
    changes: ["Changing a status updates the chip everywhere it appears."],
    publicSees: "Visitors see the same status words on public records.",
  },
  "shell.help": {
    title: "Help",
    what: "Opens the tour of this page and a short note about what the page is for.",
    publicSees: "Nothing. This stays private.",
  },
  "shell.collapse": {
    title: "Menu",
    what: "Open the page again to fold the menu away or bring it back. Your choice is remembered on this computer.",
    publicSees: "Nothing. This stays private.",
  },
};
