import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminMessage } from "../src/domain/admin-data";
import type { MessageStatus } from "../src/domain/fixture";
import {
  MESSAGE_QUERY_MAX,
  MESSAGE_TRANSITIONS,
  canCorrectMessage,
  canReplyToMessage,
  clampMessagePage,
  clampQuery,
  countByTopic,
  excerpt,
  filterMessagesView,
  formatReceived,
  isMessageLocked,
  isSafeMailto,
  listTopics,
  messageDateTime,
  needsCorrectionReason,
  messagePageSizeForWidth,
  messagesPageHref,
  paginateMessages,
  parseMessageId,
  parseMessagePage,
  parseMessageSort,
  parseMessageTopics,
  plainMessageNoteError,
  parseStatusFilter,
  sortMessages,
} from "../src/components/admin/messages/helpers";

const actionMocks = vi.hoisted(() => ({
  guardMutation: vi.fn(async () => ({
    ok: true as const,
    mode: "sandbox" as const,
    data: { actor: "admin@example.test", requestId: "request-action" },
  })),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: actionMocks.guardMutation }));
vi.mock("@/server/admin/permissions", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/server/admin/permissions")>();
  return {
    ...mod,
    getAdminAccess: vi.fn(async () => ({
      isSuperAdmin: true,
      sections: [
        "dashboard",
        "messages",
        "projects",
        "finances",
        "records",
        "meetings",
        "officers",
        "settings",
      ],
      email: "admin@example.test",
      displayName: "admin",
    })),
  };
});

const FIXTURES: readonly AdminMessage[] = [
  {
    id: "FB-001",
    sender: "Anonymous",
    topic: "Funds",
    message: "Could each report have a download button?",
    status: "New",
    date: "18 Sep 2026, 9:10 AM",
    internalNotes: [],
  },
  {
    id: "FB-002",
    sender: "Student correspondent",
    topic: "Projects",
    message: "When will the next project update be published?",
    status: "In review",
    date: "17 Sep 2026, 3:40 PM",
    internalNotes: ["Asked the projects committee for a date."],
  },
  {
    id: "FB-003",
    sender: "Anonymous",
    topic: "Records",
    message: "Please add a resolution filter.",
    status: "Resolved",
    date: "16 Sep 2026, 11:25 AM",
    internalNotes: [],
  },
];

describe("messages status filter", () => {
  it("accepts the three known statuses and falls back to All", () => {
    expect(parseStatusFilter("New")).toBe("New");
    expect(parseStatusFilter("In review")).toBe("In review");
    expect(parseStatusFilter("Resolved")).toBe("Resolved");
    expect(parseStatusFilter(null)).toBe("All");
    expect(parseStatusFilter("")).toBe("All");
    expect(parseStatusFilter("archived")).toBe("All");
  });
});

describe("messages topics", () => {
  it("lists each topic once, sorted, and trims padded labels", () => {
    expect(listTopics(FIXTURES)).toEqual(["Funds", "Projects", "Records"]);
    expect(listTopics([])).toEqual([]);
    const padded: readonly AdminMessage[] = [
      {
        id: "FB-004",
        sender: "Student correspondent",
        topic: " Projects ",
        message: "A message with a padded topic.",
        status: "New",
        date: "15 Sep 2026, 8:00 AM",
        internalNotes: [],
      },
    ];
    expect(listTopics(padded)).toEqual(["Projects"]);
  });
});

describe("messages excerpt", () => {
  it("keeps short text whole and shows the first 90 Unicode characters before an ellipsis", () => {
    expect(excerpt("Short note")).toBe("Short note");
    const long = `x${"y".repeat(200)}`;
    const cut = excerpt(long);
    expect(cut).toHaveLength(91);
    expect(cut.endsWith("…")).toBe(true);
    expect(excerpt("a".repeat(90))).toHaveLength(90);
    expect(Array.from(excerpt("🙂".repeat(91))).length).toBe(91);
    expect(excerpt("word", 1)).toBe("w…");
    expect(excerpt("word", 0)).toBe("");
  });
});

describe("message date time", () => {
  it("converts the inbox date label to a valid machine-readable date", () => {
    expect(messageDateTime("18 Sep 2026, 9:10 AM")).toBe("2026-09-18T09:10");
    expect(messageDateTime("17 Sep 2026, 3:40 PM")).toBe("2026-09-17T15:40");
    expect(messageDateTime("invalid date")).toBeUndefined();
    expect(messageDateTime("31 Feb 2026, 9:10 AM")).toBeUndefined();
  });
});

describe("message notes", () => {
  it("uses plain guidance for an empty note and preserves other validation messages", () => {
    expect(plainMessageNoteError("Use at least 1 characters.")).toBe("Write a note before saving.");
    expect(plainMessageNoteError("Keep the note under 1000 characters.")).toBe(
      "Keep the note under 1000 characters.",
    );
    expect(plainMessageNoteError(undefined)).toBeUndefined();
  });
});

describe("messages view model", () => {
  it("preserves unrelated URL values when changing the message view", () => {
    const href = messagesPageHref(
      new URLSearchParams("campaign=one&campaign=two&q=old&id=FB-001"),
      {
        q: "new",
        id: null,
      },
    );
    const params = new URL(href, "http://localhost").searchParams;
    expect(params.getAll("campaign")).toEqual(["one", "two"]);
    expect(params.get("q")).toBe("new");
    expect(params.has("id")).toBe(false);
  });

  it("round-trips free-text topics containing commas without splitting them", () => {
    const known = ["Funds, spending", "Projects"];
    const href = messagesPageHref(new URLSearchParams(), { topics: known });
    expect(
      parseMessageTopics(new URL(href, "http://localhost").searchParams.get("topic"), known),
    ).toEqual(known);
    expect(parseMessageTopics("Funds,Projects", ["Funds", "Projects"])).toEqual([
      "Funds",
      "Projects",
    ]);
  });

  it("does not offer a reply for a missing or unsafe contact", () => {
    for (const senderEmail of [null, "", "a@b.test?bcc=c@d.test"]) {
      expect(canReplyToMessage({ allowEmailReplies: true, senderEmail, isSuperAdmin: true })).toBe(
        false,
      );
    }
  });

  it("parses the sort order, defaulting to newest", () => {
    expect(parseMessageSort("oldest")).toBe("oldest");
    expect(parseMessageSort("newest")).toBe("newest");
    expect(parseMessageSort(null)).toBe("newest");
    expect(parseMessageSort("title")).toBe("newest");
  });

  it("parses and clamps the page", () => {
    expect(parseMessagePage(null)).toBe(1);
    expect(parseMessagePage("0")).toBe(1);
    expect(parseMessagePage("abc")).toBe(1);
    expect(parseMessagePage("3")).toBe(3);
    expect(clampMessagePage(9, 3, 25)).toBe(1);
    expect(clampMessagePage(2, 30, 25)).toBe(2);
  });

  it("uses ten rows on phones and twenty-five elsewhere", () => {
    expect(messagePageSizeForWidth(390)).toBe(10);
    expect(messagePageSizeForWidth(767)).toBe(10);
    expect(messagePageSizeForWidth(768)).toBe(25);
    expect(messagePageSizeForWidth(1440)).toBe(25);
  });

  it("parses multi-select topics and drops unknown values", () => {
    const known = ["Funds", "Projects", "Records"];
    expect(parseMessageTopics(null, known)).toEqual([]);
    expect(parseMessageTopics("", known)).toEqual([]);
    expect(parseMessageTopics("Projects", known)).toEqual(["Projects"]);
    expect(parseMessageTopics("Funds,Records", known)).toEqual(["Funds", "Records"]);
    expect(parseMessageTopics("Funds,Bogus", known)).toEqual(["Funds"]);
  });

  it("sorts newest first and oldest first", () => {
    expect(sortMessages(FIXTURES, "newest").map((m) => m.id)).toEqual([
      "FB-001",
      "FB-002",
      "FB-003",
    ]);
    expect(sortMessages(FIXTURES, "oldest").map((m) => m.id)).toEqual([
      "FB-003",
      "FB-002",
      "FB-001",
    ]);
  });

  it("unions checkbox topics and intersects them with search and status", () => {
    const topics = ["Funds", "Projects"];
    expect(filterMessagesView(FIXTURES, { q: "", status: "All", topics }).map((m) => m.id)).toEqual(
      ["FB-001", "FB-002"],
    );
    expect(
      filterMessagesView(FIXTURES, { q: "download", status: "All", topics }).map((m) => m.id),
    ).toEqual(["FB-001"]);
    expect(filterMessagesView(FIXTURES, { q: "", status: "New", topics }).map((m) => m.id)).toEqual(
      ["FB-001"],
    );
  });

  it("paginates the filtered list", () => {
    expect(paginateMessages(FIXTURES, 1, 2).map((m) => m.id)).toEqual(["FB-001", "FB-002"]);
    expect(paginateMessages(FIXTURES, 2, 2).map((m) => m.id)).toEqual(["FB-003"]);
  });

  it("counts topics contextually", () => {
    expect(countByTopic(FIXTURES)).toEqual({ Funds: 1, Projects: 1, Records: 1 });
    expect(countByTopic([])).toEqual({});
  });

  it("builds hrefs that only carry their own keys", () => {
    const current = new URLSearchParams("q=dues&status=New&topic=Funds&page=2&id=FB-001");
    expect(messagesPageHref(current, { status: "All", page: 1 })).toBe(
      "/admin/messages?q=dues&topic=Funds&id=FB-001",
    );
    expect(messagesPageHref(current, { q: "", topics: [], status: "All", page: 1, id: null })).toBe(
      "/admin/messages",
    );
  });

  it("formats the received column with the shared admin date", () => {
    expect(formatReceived("18 Sep 2026, 9:10 AM")).toBe("18 Sep 2026, 9:10 AM");
    expect(formatReceived("not a date")).toBe("not a date");
  });

  it("formats the ISO timestamp the production store stores, in Manila time", () => {
    expect(formatReceived("2026-09-18T01:10:00.000Z")).toBe("18 Sep 2026, 9:10 AM");
    expect(formatReceived("2026-09-18T01:10:00.000Z")).toMatch("2026");
    expect(formatReceived("2026-12-31T20:00:00.000Z")).toBe("1 Jan 2027, 4:00 AM");
  });

  it("gates the email reply on the super-admin rule, the setting and the address", () => {
    expect(
      canReplyToMessage({ allowEmailReplies: true, senderEmail: "a@b.test", isSuperAdmin: true }),
    ).toBe(true);
    expect(
      canReplyToMessage({ allowEmailReplies: true, senderEmail: "a@b.test", isSuperAdmin: false }),
    ).toBe(false);
    expect(
      canReplyToMessage({ allowEmailReplies: false, senderEmail: "a@b.test", isSuperAdmin: true }),
    ).toBe(false);
    expect(
      canReplyToMessage({ allowEmailReplies: true, senderEmail: null, isSuperAdmin: true }),
    ).toBe(false);
    expect(
      canReplyToMessage({ allowEmailReplies: false, senderEmail: null, isSuperAdmin: true }),
    ).toBe(false);
  });

  it("matches the server transition table move for move", () => {
    // DAL4 enforces MESSAGE_TRANSITIONS server-side; this UI copy must agree
    // with it exactly, or the control offers moves the store refuses.
    expect(MESSAGE_TRANSITIONS).toEqual({
      New: ["In review", "Resolved"],
      "In review": ["New", "Resolved"],
      Resolved: [],
    });
    const moves: MessageStatus[] = ["New", "In review", "Resolved"];
    for (const current of moves) {
      for (const next of moves) {
        const ordinary = current !== "Resolved" && next !== current;
        expect(needsCorrectionReason(current, next, true, true), `${current} -> ${next}`).toBe(
          !ordinary && next !== current,
        );
      }
    }
  });

  it("refuses a correction write without a version stamp", () => {
    const open = { allowCorrections: true, isMessageLocked: false, version: "" };
    expect(canCorrectMessage(open)).toBe(false);
    expect(canCorrectMessage({ ...open, version: "2026-10-01T10:00:00.000Z" })).toBe(false);
    const locked = { allowCorrections: true, isMessageLocked: true, version: "" };
    expect(canCorrectMessage(locked)).toBe(false);
    expect(canCorrectMessage({ ...locked, version: "2026-10-01T10:00:00.000Z" })).toBe(true);
    expect(canCorrectMessage({ ...locked, version: "   " })).toBe(false);
    expect(
      canCorrectMessage({
        ...locked,
        allowCorrections: false,
        version: "2026-10-01T10:00:00.000Z",
      }),
    ).toBe(false);
  });

  it("rejects an unsafe mailto target", () => {
    expect(isSafeMailto("student@example.test")).toBe(true);
    expect(isSafeMailto("a@b.test?subject=hi")).toBe(false);
    expect(isSafeMailto("a@b.test\nBcc:someone@else.test")).toBe(false);
    // Percent escapes decode to header injection after a naive class check.
    expect(isSafeMailto("a%0D%0ABcc%3Avictim@example.test")).toBe(false);
    expect(isSafeMailto("a%250D@example.test")).toBe(false);
    expect(isSafeMailto("not-an-address")).toBe(false);
    expect(isSafeMailto(`${"a".repeat(250)}@b.test`)).toBe(false);
  });

  it("drops a ?id= the store could never own and caps typed search text", () => {
    expect(parseMessageId("FB-002")).toBe("FB-002");
    expect(parseMessageId(" FB-002 ")).toBe("FB-002");
    expect(parseMessageId("")).toBe(null);
    expect(parseMessageId(null)).toBe(null);
    expect(parseMessageId("x".repeat(129))).toBe(null);
    expect(clampQuery("a".repeat(500))).toHaveLength(MESSAGE_QUERY_MAX);
    expect(clampQuery("short")).toBe("short");
  });

  it("locks resolved messages without corrections and asks a reason with them", () => {
    expect(isMessageLocked("Resolved", false)).toBe(true);
    expect(isMessageLocked("Resolved", true)).toBe(false);
    expect(isMessageLocked("New", false)).toBe(false);
    expect(needsCorrectionReason("Resolved", "New", true, true)).toBe(true);
    expect(needsCorrectionReason("Resolved", "New", false, true)).toBe(false);
    expect(needsCorrectionReason("New", "Resolved", true, true)).toBe(false);
    expect(needsCorrectionReason("Resolved", "Resolved", true, true)).toBe(false);
    // Lesson 3/17: with no version stamp the correction write cannot be sent,
    // so the reason step is never what stops it.
    expect(needsCorrectionReason("Resolved", "New", true, false)).toBe(false);
  });
});

describe("messages correction and reply actions", () => {
  const ctx = { actor: "admin@example.test", requestId: "request-test" };

  function resetSandboxState(): void {
    Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  }

  beforeEach(async () => {
    vi.resetModules();
    resetSandboxState();
    const { __resetFeedbackContactsForTests } = await import(
      "../src/server/admin/feedback-contacts"
    );
    __resetFeedbackContactsForTests();
    const { __resetEmailForTests } = await import("../src/server/admin/email");
    __resetEmailForTests();
    actionMocks.guardMutation.mockResolvedValue({
      ok: true as const,
      mode: "sandbox" as const,
      data: { actor: "admin@example.test", requestId: "request-action" },
    });
  });

  it("corrects a resolved message back to new with a reason and the reader stamp", async () => {
    const { getAdminStore } = await import("../src/server/admin/get-store");
    const { readEntityVersion } = await import("../src/server/admin/sandbox-store");
    const store = getAdminStore();
    const saved = await store.saveAdminSettings({ allowCorrections: true }, ctx);
    expect(saved.ok).toBe(true);
    const stamp = readEntityVersion("message", "FB-003");
    expect(stamp).toBeTruthy();

    const { correctEntityAction } = await import("../src/server/admin/actions/corrections");
    const form = new FormData();
    form.set("kind", "message");
    form.set("id", "FB-003");
    form.set("reason", "The sender sent a follow-up with the missing photo.");
    form.set("patch", JSON.stringify({ status: "New" }));
    form.set("expectedUpdatedAt", stamp as string);
    const result = await correctEntityAction(null, form);
    expect(result.ok).toBe(true);

    const messages = await store.listMessages();
    expect(messages.find((m) => m.id === "FB-003")?.status).toBe("New");
  });

  it("refuses a message correction without the reader stamp", async () => {
    const { getAdminStore } = await import("../src/server/admin/get-store");
    const store = getAdminStore();
    await store.saveAdminSettings({ allowCorrections: true }, ctx);

    const { correctEntityAction } = await import("../src/server/admin/actions/corrections");
    const form = new FormData();
    form.set("kind", "message");
    form.set("id", "FB-003");
    form.set("reason", "The sender sent a follow-up with the missing photo.");
    form.set("patch", JSON.stringify({ status: "New" }));
    const result = await correctEntityAction(null, form);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("invalid_input");
      expect(result.error.message).toMatch(/changed/i);
    }
  });

  it("replies by email in test mode and records the would-be email", async () => {
    const { saveEmailSettings, listOutbox } = await import("../src/server/admin/email");
    const { recordFeedbackContact } = await import("../src/server/admin/feedback-contacts");
    const kept = await saveEmailSettings({ allowEmailReplies: true }, undefined, ctx);
    expect(kept.ok).toBe(true);
    recordFeedbackContact("FB-001", "sender@example.test");

    const { replyToMessageAction } = await import("../src/server/admin/actions/email");
    const form = new FormData();
    form.set("id", "FB-001");
    form.set("subject", "Re: Funds");
    form.set("body", "Thanks, the download button is on the list.");
    const result = await replyToMessageAction(null, form);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.testMode).toBe(true);
    expect(listOutbox().map((m) => m.to)).toContain("sender@example.test");
  });

  it("refuses a reply when email replies are off or the sender left no email", async () => {
    const { replyToMessageAction } = await import("../src/server/admin/actions/email");
    const form = new FormData();
    form.set("id", "FB-001");
    form.set("subject", "Re: Funds");
    form.set("body", "Thanks for writing.");
    const off = await replyToMessageAction(null, form);
    expect(off.ok).toBe(false);
    if (!off.ok) expect(off.error.code).toBe("forbidden");
  });
});
