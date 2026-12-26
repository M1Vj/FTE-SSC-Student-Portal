import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ALL_ADMIN_SECTIONS } from "@/components/admin/ui/sections";
import { AttentionList } from "@/components/admin/dashboard/attention-list";
import { RecentChanges } from "@/components/admin/dashboard/recent-changes";
import { SpendingBars } from "@/components/admin/dashboard/spending-bars";
import { UpcomingMeetings } from "@/components/admin/dashboard/upcoming-meetings";
import { content as dashboardHelp } from "@/components/admin/help/content/dashboard";
import { tour as dashboardTour } from "@/components/admin/help/tours/dashboard";
import type { AdminMeeting } from "@/domain/admin-data";
import type { TermSemester } from "@/domain/terms";
import {
  buildAttention,
  dashboardPeriodLabel,
  dashboardSectionVisibility,
  dashboardTermLine,
  daysUntil,
  describeEntity,
  formatActorLabel,
  formatCategoryMoney,
  formatDashboardDateLine,
  formatDateBlock,
  formatInDays,
  formatRelativeTime,
  formatShortDate,
  formatTileDate,
  greetingFor,
  greetingLine,
  greetingName,
  hasLoggedExpenses,
  isValidIsoDate,
  isWithinDays,
  manilaToday,
  meetingMetaLine,
  recentIsStandalone,
  recentVerb,
  resolveRecentRows,
  spendingByCategory,
  selectUpcomingMeetings,
  type AttentionExpense,
  type AttentionMessage,
  type AttentionRecord,
  type AuditEntry,
  type RecentRow,
} from "@/components/admin/dashboard/dashboard-data";

const NOON_MANILA = new Date("2026-09-28T12:00:00+08:00");

type TestElement = { type?: unknown; props?: Record<string, unknown> };

/**
 * Finds the first element matching `matches` anywhere under `node`. Prop
 * walking by fixed depth breaks the moment a component gains a wrapper, which
 * is how the row-key test once read the wrong level and reported a real
 * invariant as broken.
 */
/**
 * Counts the attention rows the rendered page actually produced. Asserting a
 * row count instead of a key literal keeps a "nothing to do" test meaningful:
 * a key literal that exists nowhere in src would pass for the wrong reason.
 */
function countAttentionRows(markup: string): number {
  return (markup.match(/class="dash-todo-row"/g) ?? []).length;
}

function findElement(
  node: unknown,
  matches: (element: TestElement) => boolean,
): TestElement | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, matches);
      if (found) return found;
    }
    return null;
  }
  if (!node || typeof node !== "object") return null;
  const element = node as TestElement;
  if (matches(element)) return element;
  return findElement(element.props?.children, matches);
}

/**
 * Every audit action the server can emit, read out of the server sources at
 * test time. Round 1 kept a hand-written list of 18 and the store grew past it,
 * so deletions and access changes silently rendered as "updated". Anything the
 * store can emit must therefore appear here or the suite is red.
 */
const AUDIT_SOURCE_FILES = [
  "src/server/admin/sandbox-store.ts",
  "src/server/admin/supabase-store.ts",
  "src/server/admin/admin-accounts.ts",
  "src/server/admin/email.ts",
  "src/server/admin/actions/email.ts",
];
const STORE_AUDIT_ACTIONS: readonly string[] = Array.from(
  new Set(
    AUDIT_SOURCE_FILES.flatMap((file) => {
      const source = readFileSync(join(__dirname, "..", file), "utf8");
      return [
        ...source.matchAll(
          /"((?:record|message|project|expense|meeting|officer|official_record|attendance|meeting_attendance|academic_term|account|email|admin_setting|admin-settings|site_setting|site-settings|term)\.[a-z][a-z_.-]*)"/g,
        ),
      ].map((match) => match[1] as string);
    }),
  ),
).sort();

function message(id: string, status = "New"): AttentionMessage {
  return { id, sender: "Anonymous", topic: "Funds", date: "18 Sep 2026, 9:10 AM", status };
}

function expense(receipt: string, status = "Approved"): AttentionExpense {
  return {
    receipt,
    description: `Item ${receipt}`,
    amountCents: 125_000,
    transactedOn: "2026-09-12",
    status,
  };
}

function record(id: string, status = "Needs review", docDate = "2026-09-29"): AttentionRecord {
  return { id, title: `Record ${id}`, docDate, status };
}

function meeting(overrides: Partial<AdminMeeting> = {}): AdminMeeting & {
  id: string;
  date: string;
  title: string;
  timeLabel: string;
  location: string;
} {
  return {
    id: "M-1",
    title: "Council meeting",
    date: "2026-09-28",
    timeLabel: "4:00 PM",
    location: "SSC Conference Hall",
    meetingType: "Regular",
    agenda: [],
    status: "Upcoming",
    attendance: [],
    ...overrides,
  } as AdminMeeting & {
    id: string;
    date: string;
    title: string;
    timeLabel: string;
    location: string;
  };
}

function audit(overrides: Partial<AuditEntry> = {}): AuditEntry {
  return {
    id: "A-1",
    occurredAt: "2026-09-28T11:58:00+08:00",
    actor: "admin",
    action: "project.update",
    entityType: "project",
    entityId: "PROJ-2026-001",
    ...overrides,
  };
}

function attentionExpense(overrides: Partial<AttentionExpense> = {}): AttentionExpense {
  return { ...expense("OR-1"), ...overrides };
}

function attentionMarkup(items: Parameters<typeof AttentionList>[0]["items"]): string {
  return renderToStaticMarkup(createElement(AttentionList, { items }));
}

function recentRows(entries: readonly AuditEntry[]): string[] {
  return resolveRecentRows(
    entries,
    new Map<string, string>(),
    new Date("2026-09-28T12:00:00+08:00").getTime(),
  ).map((row) => row.text);
}

function recentMarkup(entries: readonly AuditEntry[]): string {
  const rows = resolveRecentRows(
    entries,
    new Map<string, string>(),
    new Date("2026-09-28T12:00:00+08:00").getTime(),
  );
  return renderToStaticMarkup(createElement(RecentChanges, { rows, all: rows }));
}

const T = new Date("2026-09-28T12:00:00+08:00").getTime();

/** `count` distinct activity rows, for the scroll and focus assertions. */
function recentRowList(count: number): RecentRow[] {
  return Array.from({ length: count }, (_, index) => ({
    key: `row-${index}`,
    text: `Officer ${index} updated a project`,
    meta: "2 min ago",
  }));
}

describe("buildAttention", () => {
  it("reports empty when nothing needs attention", () => {
    const result = buildAttention({ messages: [], records: [], expenses: [] });
    expect(result.empty).toBe(true);
    expect(result.items).toEqual([]);
  });

  it("links a new message to its exact item", () => {
    const result = buildAttention({
      messages: [message("FB-001")],
      records: [],
      expenses: [],
    });
    expect(result.empty).toBe(false);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      href: "/admin/messages?id=FB-001",
      title: "Funds from Anonymous",
      meta: "18 Sep 2026, 9:10 AM",
    });
  });

  it("encodes unusual message ids in item links", () => {
    const result = buildAttention({
      messages: [message("FB & 002")],
      records: [],
      expenses: [],
    });
    expect(result.items[0]?.href).toBe("/admin/messages?id=FB%20%26%20002");
  });

  it("names a blank sender Anonymous", () => {
    const result = buildAttention({
      messages: [{ ...message("FB-009"), sender: "   " }],
      records: [],
      expenses: [],
    });
    expect(result.items[0]?.title).toBe("Funds from Anonymous");
  });

  it("summarizes more than two new messages with the newest message date", () => {
    const messages = [
      { ...message("FB-001"), date: "17 Sep 2026, 9:10 AM" },
      { ...message("FB-002"), date: "18 Sep 2026, 12:20 PM" },
      { ...message("FB-003"), date: "17 Sep 2026, 10:00 AM" },
    ];
    const result = buildAttention({ messages, records: [], expenses: [] });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      href: "/admin/messages?status=New",
      title: "3 new messages",
      meta: "18 Sep 2026, 12:20 PM",
    });
  });

  it("never reports meeting or officer kinds: To do is only actionable work", () => {
    // The reader supplies schedules and contact details, not due meeting
    // tasks or intended access grants, so buildAttention takes no meeting or
    // officer input at all. Meetings live in their own block. This pins the
    // kind vocabulary: a future branch must add a test here, not slip in.
    const result = buildAttention({
      messages: [message("FB-001")],
      records: [{ id: "R-1", title: "Memo", docDate: "2026-09-25", status: "Needs review" }],
      expenses: [expense("OR-1")],
    });
    expect(result.empty).toBe(false);
    for (const item of result.items) {
      expect(["message", "record", "expense"]).toContain(item.kind);
    }
  });

  it("keeps at most six rows even when more items need attention", () => {
    const result = buildAttention({
      messages: [message("FB-001"), message("FB-002")],
      records: [
        { id: "R-1", title: "Memo one", docDate: "2026-09-25", status: "Needs review" },
        { id: "R-2", title: "Memo two", docDate: "2026-09-26", status: "Needs review" },
      ],
      expenses: [expense("OR-1"), expense("OR-2")],
    });
    expect(result.items).toHaveLength(6);
    expect(result.empty).toBe(false);
  });

  it("summarizes record groups and keeps actionable messages, records and expenses in order", () => {
    const result = buildAttention({
      messages: [
        { ...message("FB-001"), date: "17 Sep 2026, 9:10 AM" },
        { ...message("FB-002"), date: "18 Sep 2026, 12:20 PM" },
        { ...message("FB-003"), date: "17 Sep 2026, 10:00 AM" },
      ],
      records: [
        { id: "R-1", title: "Draft minutes", docDate: "2026-09-01", status: "Draft" },
        { id: "R-2", title: "Flagged memo", docDate: "2026-09-25", status: "Needs review" },
        { id: "R-3", title: "Another draft", docDate: "2026-09-20", status: "Draft" },
        {
          id: "R-4",
          title: "Second flagged memo",
          docDate: "2026-09-26",
          status: "Needs review",
        },
        {
          id: "R-5",
          title: "Third flagged memo",
          docDate: "2026-09-27",
          status: "Needs review",
        },
      ],
      expenses: [
        { ...expense("OR-1"), transactedOn: "2026-09-10" },
        { ...expense("OR-2"), transactedOn: "2026-09-11" },
        { ...expense("OR-3"), transactedOn: "2026-09-26" },
      ],
    });
    expect(result.items.map(({ kind }) => kind)).toEqual(["message", "record", "expense"]);
  });
});

describe("dashboard greeting", () => {
  it("greets by the Manila time of day", () => {
    expect(greetingFor(new Date("2026-10-01T02:00:00Z"))).toBe("Good morning");
    expect(greetingFor(new Date("2026-10-01T06:00:00Z"))).toBe("Good afternoon");
    expect(greetingFor(new Date("2026-10-01T12:00:00Z"))).toBe("Good evening");
  });

  it("addresses the signed-in officer by first name only", () => {
    const morning = new Date("2026-09-28T01:00:00Z");
    expect(greetingLine("Mara Santos", morning)).toBe("Good morning, Mara");
    expect(greetingLine("  ", morning)).toBe("Good morning");
    expect(greetingLine("Mara Santos", NOON_MANILA)).toBe("Good afternoon, Mara");
  });

  it("dates the greeting line in Manila with the term period", () => {
    const morning = new Date("2026-10-01T00:30:00Z");
    expect(formatDashboardDateLine(morning, "1st Semester 2026–27")).toBe(
      "1 Oct 2026 · 1st Semester 2026–27",
    );
  });
});

describe("recent activity names", () => {
  const names = new Map([
    ["project:PROJ-2026-001", "Project Basa"],
    ["record:R-1", "Minutes"],
    ["official_record:R-1", "Minutes"],
    ["expense:OR-2026-041", "Printer paper"],
    ["meeting:M-9", "Regular session"],
    ["officer:O-3", "Mara"],
    ["message:FB-001", "a message"],
  ]);

  it("uses entity names and never shows a raw id", () => {
    expect(describeEntity("project", "PROJ-2026-001", names)).toBe("Project Basa");
    expect(describeEntity("expense", "OR-2026-041", names)).toBe("Printer paper");
    expect(describeEntity("official_record", "R-1", names)).toBe("Minutes");
    const rows = resolveRecentRows([audit()], names, NOON_MANILA.getTime());
    expect(rows[0]?.text).toBe("admin updated Project Basa");
    expect(rows[0]?.text).not.toMatch(/PROJ-\d{4}-\d{3}|OR-\d{4}-\d{3}|REC-\d{4}-\d{3}/);
  });

  it("does not relabel an old record audit when the sandbox reuses its locator", () => {
    const rows = resolveRecentRows(
      [
        audit({
          action: "record.status",
          entityType: "official_record",
          entityId: "R-1",
          after: { title: "Previous minutes" },
        }),
      ],
      names,
      NOON_MANILA.getTime(),
    );
    expect(rows[0]?.text).toBe("admin changed the status of Previous minutes");
    expect(rows[0]?.text).not.toContain("Minutes");
  });

  it("keeps the deleted record's audited title after its live row is gone", () => {
    const rows = resolveRecentRows(
      [
        audit({
          action: "record.delete",
          entityType: "official_record",
          entityId: "deleted-id",
          before: { title: "Deleted minutes" },
          after: null,
        }),
      ],
      names,
      NOON_MANILA.getTime(),
    );
    expect(rows[0]?.text).toBe("admin deleted Deleted minutes");
  });

  it("names an audited event when its title is available and uses an event noun otherwise", () => {
    const rows = resolveRecentRows(
      [
        audit({
          action: "event.delete",
          entityType: "event",
          entityId: "deleted-event",
          before: { title: "Student assembly" },
          after: null,
        }),
        audit({ action: "event.publish", entityType: "event", entityId: "untitled-event" }),
      ],
      names,
      NOON_MANILA.getTime(),
    );
    expect(rows.map((row) => row.text)).toEqual([
      "admin deleted Student assembly",
      "admin published an event",
    ]);
  });

  it("does not collapse different audited titles into one misleading sentence", () => {
    const rows = resolveRecentRows(
      [
        audit({
          action: "record.update",
          entityType: "official_record",
          entityId: "R-1",
          after: { title: "Renamed minutes" },
        }),
        audit({
          action: "record.update",
          entityType: "official_record",
          entityId: "R-1",
          after: { title: "Previous minutes" },
        }),
      ],
      names,
      NOON_MANILA.getTime(),
    );
    expect(rows.map((row) => row.text)).toEqual([
      "admin updated Renamed minutes",
      "admin updated Previous minutes",
    ]);
  });

  it("projects only a permitted record title, never raw snapshot fields", () => {
    const rows = resolveRecentRows(
      [
        audit({
          action: "record.delete",
          entityType: "official_record",
          entityId: "R-1",
          before: {
            title: "Previous minutes",
            token: "private-token",
            email: "private@example.test",
          },
        }),
        audit({
          action: "account.update",
          entityType: "account",
          entityId: "account-id",
          after: { title: "private-account-title", token: "private-token" },
        }),
      ],
      names,
      NOON_MANILA.getTime(),
    );
    const rendered = JSON.stringify(rows);
    expect(rendered).toContain("Previous minutes");
    expect(rendered).not.toMatch(/private-token|private@example|private-account-title|account-id/);
    for (const row of rows) expect(Object.keys(row)).toEqual(["key", "text", "meta"]);
  });

  it("rejects malformed snapshot titles and keeps the safe live-name fallback", () => {
    const rows = resolveRecentRows(
      [
        audit({
          action: "record.status",
          entityType: "official_record",
          entityId: "R-1",
          after: { title: 123 },
          before: [{ title: "Not a snapshot" }],
        }),
      ],
      names,
      NOON_MANILA.getTime(),
    );
    expect(rows[0]?.text).toBe("admin changed the status of Minutes");
  });

  it("falls back to a plain noun when the name is unknown", () => {
    expect(describeEntity("project", "PROJ-2026-999", names)).toBe("a project");
    expect(describeEntity("message", "FB-999", names)).toBe("a message");
    expect(describeEntity("site-settings", "fte-ssc", names)).toBe("");
  });

  it("collapses consecutive identical rows with a repeat count", () => {
    const entries = [
      audit({ id: "A-1" }),
      audit({ id: "A-2", occurredAt: "2026-09-28T11:57:00+08:00" }),
      audit({
        id: "A-3",
        action: "expense.create",
        entityType: "expense",
        entityId: "OR-2026-041",
      }),
    ];
    const rows = resolveRecentRows(entries, names, NOON_MANILA.getTime());
    expect(rows).toHaveLength(2);
    expect(rows[0]?.meta).toMatch(/×2$/);
    expect(rows[1]?.text).toBe("admin logged Printer paper");
  });

  it("keeps repeated rows apart when another row sits between them", () => {
    const entries = [
      audit({ id: "A-1" }),
      audit({
        id: "A-2",
        action: "expense.create",
        entityType: "expense",
        entityId: "OR-2026-041",
      }),
      audit({ id: "A-3", occurredAt: "2026-09-28T11:56:00+08:00" }),
    ];
    const rows = resolveRecentRows(entries, names, NOON_MANILA.getTime());
    expect(rows).toHaveLength(3);
    expect(rows[0]?.meta).not.toContain("×");
  });
});

describe("dashboard dates", () => {
  it("formats the tile and short dates", () => {
    expect(formatTileDate("2026-09-28", NOON_MANILA)).toBe("Today");
    expect(formatTileDate("2026-09-29", new Date("2026-09-27T16:30:00Z"))).toBe("Tomorrow");
    expect(formatTileDate("2026-10-05", NOON_MANILA)).toBe("Mon 5 Oct 2026");
    expect(formatShortDate("2026-10-05")).toBe("5 Oct 2026");
    expect(formatDateBlock("2026-10-05")).toEqual({
      weekday: "Mon",
      day: "5",
      month: "Oct",
    });
    expect(formatTileDate("not-a-date", NOON_MANILA)).toBe("not-a-date");
    expect(formatTileDate("2026-02-31", NOON_MANILA)).toBe("2026-02-31");
    expect(isValidIsoDate("2026-02-28")).toBe(true);
    expect(isValidIsoDate("2026-02-31")).toBe(false);
    expect(isValidIsoDate("2026-2-03")).toBe(false);
    expect(Number.isNaN(daysUntil("2026-02-31", NOON_MANILA))).toBe(true);
    expect(isWithinDays("2026-02-31", 7, NOON_MANILA)).toBe(false);
  });

  it("counts whole days from the Manila calendar date", () => {
    expect(daysUntil("2026-09-28", NOON_MANILA)).toBe(0);
    expect(daysUntil("2026-10-05", NOON_MANILA)).toBe(7);
    expect(daysUntil("2026-09-20", NOON_MANILA)).toBe(-8);
  });

  it("selects valid future meetings in date order across UTC midnight", () => {
    const afterManilaMidnight = new Date("2026-09-27T16:30:00Z");
    expect(manilaToday(afterManilaMidnight)).toBe("2026-09-28");
    const meetings = [
      { id: "later", date: "2026-10-05" },
      { id: "past", date: "2026-09-27" },
      { id: "today", date: "2026-09-28" },
      { id: "invalid", date: "2026-02-31" },
    ];
    expect(
      selectUpcomingMeetings(meetings, afterManilaMidnight).map((meeting) => meeting.id),
    ).toEqual(["today", "later"]);
  });

  it("phrases the meeting countdown in plain words", () => {
    expect(formatInDays(0)).toBe("today");
    expect(formatInDays(1)).toBe("in 1 day");
    expect(formatInDays(7)).toBe("in 7 days");
  });

  it("renders recent audit times in relative words", () => {
    const nowMs = NOON_MANILA.getTime();
    expect(formatRelativeTime(new Date(nowMs - 30_000).toISOString(), nowMs)).toBe("just now");
    expect(formatRelativeTime(new Date(nowMs - 5 * 60_000).toISOString(), nowMs)).toBe("5 min ago");
    expect(formatRelativeTime(new Date(nowMs - 60 * 60_000).toISOString(), nowMs)).toBe(
      "1 hour ago",
    );
    expect(formatRelativeTime("not-a-date", nowMs)).toBe("recently");
  });
});

describe("audit verbs", () => {
  it("maps the message status change to plain words", () => {
    expect(recentVerb("message.status", true)).toBe("changed the status of");
    expect(recentIsStandalone("message.status")).toBe(false);
  });

  it("never leaves a phrase needing an object it does not get", () => {
    expect(recentIsStandalone("site-settings.save")).toBe(true);
    expect(recentIsStandalone("email.save")).toBe(true);
    expect(recentIsStandalone("email.test")).toBe(true);
    expect(recentIsStandalone("email.key_remove")).toBe(true);
    expect(recentIsStandalone("admin-settings.save")).toBe(true);
  });

  it("covers every action the store records", () => {
    for (const action of STORE_AUDIT_ACTIONS) {
      expect(recentVerb(action, true), action).not.toBe("made a change to");
    }
  });

  it("falls back to neutral words for unknown actions", () => {
    expect(recentVerb("something.new", true)).toBe("made a change to");
    expect(recentVerb("something.new", false)).toBe("made a change");
  });

  it("ignores inherited object names when resolving audit actions", () => {
    for (const action of ["constructor", "toString", "__proto__"]) {
      expect(recentVerb(action, true), action).toBe("made a change to");
      expect(recentVerb(action, false), action).toBe("made a change");
      expect(recentIsStandalone(action), action).toBe(false);
    }
  });

  it("has no object phrase that leaks a raw id", () => {
    const names = new Map([["message:FB-001", "a message"]]);
    expect(describeEntity("message", "FB-001", new Map())).toBe("a message");
    expect(describeEntity("message", "FB-001", names)).toBe("a message");
    expect(describeEntity("site-settings", "fte-ssc", names)).toBe("");
  });
});

describe("spendingByCategory", () => {
  const window = { startsOn: "2026-06-01", endsOn: "2026-10-31" };
  const datedExpenses = [
    {
      category: "Before",
      amountCents: 100,
      status: "Approved",
      transactedOn: "2026-05-31",
    },
    {
      category: "Opening",
      amountCents: 200,
      status: "Approved",
      transactedOn: "2026-06-01",
    },
    {
      category: "Closing",
      amountCents: 300,
      status: "Published",
      transactedOn: "2026-10-31",
    },
    { category: "After", amountCents: 400, status: "Approved", transactedOn: "2026-11-01" },
    {
      category: "Invalid",
      amountCents: 500,
      status: "Approved",
      transactedOn: "2026-09-31",
    },
    { category: "Missing", amountCents: 600, status: "Approved" },
  ];

  it("attributes only valid dated expenses inside the term, including both boundaries", () => {
    const rows = spendingByCategory(datedExpenses, window);
    expect(rows.map((row) => row.name)).toEqual(["Closing", "Opening"]);
    expect(rows.reduce((sum, row) => sum + row.totalCents, 0n)).toBe(500n);
  });

  it.each([
    null,
    { startsOn: "2026-10-31", endsOn: "2026-06-01" },
    { startsOn: "2026-02-31", endsOn: "2026-10-31" },
  ])(
    "does not relabel all-time spending when the selected term is unavailable or invalid: %j",
    (term) => {
      expect(spendingByCategory(datedExpenses, term)).toEqual([]);
    },
  );

  it("groups the rest as Other after five categories", () => {
    const expenses = Array.from({ length: 8 }, (_, index) => ({
      category: `Category ${String(index).padStart(2, "0")}`,
      amountCents: (8 - index) * 100_000,
      status: "Approved",
    }));
    const rows = spendingByCategory(expenses);
    expect(rows).toHaveLength(6);
    expect(rows[5]?.name).toBe("Other");
    // The bar width and the printed number are the SAME number, so a full
    // track can never sit beside a small percentage.
    expect(rows[0]?.share).toBe(rows[0]?.percent);
    for (const row of rows) expect(row.share).toBe(row.percent);
    expect(rows[0]?.percent).toBeGreaterThan(rows[5]?.percent ?? 0);
    const total = rows.reduce((sum, row) => sum + row.percent, 0);
    expect(total).toBeGreaterThanOrEqual(99);
    expect(total).toBeLessThanOrEqual(101);
  });

  it("leaves voided expenses out of the bars", () => {
    const rows = spendingByCategory([
      { category: "Training", amountCents: 100_000, status: "Approved" },
      { category: "Training", amountCents: 500_000, status: "Voided" },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.totalCents).toBe(100_000n);
    expect(rows[0]?.percent).toBe(100);
  });

  it("returns no rows when there is nothing to show", () => {
    expect(spendingByCategory([])).toEqual([]);
  });

  it("ignores invalid, zero, and negative spending values", () => {
    expect(
      spendingByCategory([
        { category: "Training", amountCents: 0, status: "Approved" },
        { category: "Travel", amountCents: -50, status: "Approved" },
      ]),
    ).toEqual([]);
  });

  it("formats category money with peso decimals", () => {
    expect(formatCategoryMoney(1_150_000n)).toBe("₱11,500.00");
  });
});

describe("dashboard blocks", () => {
  it("renders the to-do block with linked rows and the empty state", () => {
    const attention = buildAttention({
      messages: [message("FB-001")],
      records: [],
      expenses: [],
    });
    const markup = renderToStaticMarkup(createElement(AttentionList, { items: attention.items }));
    expect(markup).toContain("To do");
    expect(markup).toContain("Funds from Anonymous");
    expect(markup).toContain('href="/admin/messages?id=FB-001"');
  });

  it("limits the empty state to the dashboard", () => {
    const markup = renderToStaticMarkup(createElement(AttentionList, { items: [] }));
    expect(markup).toContain("No tasks to show on your dashboard.");
  });

  it("renders next meetings with month-over-day badges and venue lines", () => {
    const meetings = [
      meeting({
        id: "M-1",
        date: "2026-09-28",
        title: "Title field",
        timeLabel: "4:00 PM",
        location: "SSC Conference Hall",
      }),
      meeting({
        id: "M-2",
        date: "2026-09-29",
        title: "Second",
        timeLabel: "  ",
        location: "",
      }),
    ];
    const markup = renderToStaticMarkup(createElement(UpcomingMeetings, { meetings }));
    expect(markup).toContain("Next meetings");
    expect(markup).toContain("All meetings");
    expect(markup).toContain("Sep");
    expect(markup).toContain("Title field");
    expect(markup).toContain("4:00 PM · SSC Conference Hall");
    expect(markup).toContain("No time listed");
    expect(markup.match(/dash-meeting-meta/g)).toHaveLength(2);
  });

  it("renders equal category fills at their full width on the first paint", () => {
    const rows = spendingByCategory([
      { category: "Training", amountCents: 500_000, status: "Approved" },
      { category: "Travel", amountCents: 500_000, status: "Approved" },
    ]);
    const markup = renderToStaticMarkup(
      createElement(SpendingBars, { rows, balanceCents: 823_520, hasLoggedExpenses: true }),
    );
    expect(markup).toContain("Spending this term");
    expect(markup).toContain("₱8,235.20");
    expect(markup).toContain("Open finances");
    expect(markup.match(/class="dash-spend-fill" style="width:50%"/g)).toHaveLength(2);
    expect(markup).not.toContain("animation-delay");
  });

  it("renders recent activity with the view-all control", () => {
    const names = new Map([["project:PROJ-2026-001", "Project Basa"]]);
    const rows = resolveRecentRows([audit()], names, NOON_MANILA.getTime());
    const markup = renderToStaticMarkup(createElement(RecentChanges, { rows, all: rows }));
    expect(markup).toContain("Recent activity");
    expect(markup).toContain("admin updated Project Basa");
    expect(markup).toContain("View all");
    expect(markup).not.toMatch(/PROJ-\d{4}-\d{3}/);
  });
});

describe("fix round 1: restricted sections stay hidden (#1)", () => {
  it("hides spending without finances access and meetings without meetings access", () => {
    expect(dashboardSectionVisibility(["dashboard"])).toEqual({
      showMeetings: false,
      showSpending: false,
    });
    expect(dashboardSectionVisibility(["dashboard", "finances", "meetings", "records"])).toEqual({
      showMeetings: true,
      showSpending: true,
    });
  });

  it("shows each permitted source section on its own", () => {
    expect(dashboardSectionVisibility(["dashboard", "finances"])).toEqual({
      showMeetings: false,
      showSpending: true,
    });
    expect(dashboardSectionVisibility(["dashboard", "meetings"])).toEqual({
      showMeetings: true,
      showSpending: false,
    });
  });
});

describe("fix round 1: repeats collapse by identity, not text (#3)", () => {
  const names = new Map([
    ["project:PROJ-2026-001", "Project Basa"],
    ["expense:OR-2026-041", "Printer paper"],
  ]);

  it("keeps different unknown projects apart", () => {
    const rows = resolveRecentRows(
      [
        audit({ id: "A-1", entityType: "project", entityId: "missing-a" }),
        audit({ id: "A-2", entityType: "project", entityId: "missing-b" }),
      ],
      names,
      NOON_MANILA.getTime(),
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]?.meta).not.toContain("×");
  });

  it("keeps duplicate entity names with different ids apart", () => {
    const dupes = new Map([
      ["project:PROJ-1", "Same name"],
      ["project:PROJ-2", "Same name"],
    ]);
    const rows = resolveRecentRows(
      [
        audit({ id: "A-1", entityType: "project", entityId: "PROJ-1" }),
        audit({ id: "A-2", entityType: "project", entityId: "PROJ-2" }),
      ],
      dupes,
      NOON_MANILA.getTime(),
    );
    expect(rows).toHaveLength(2);
  });

  it("keeps different actions with the same fallback verb apart", () => {
    const rows = resolveRecentRows(
      [
        audit({
          id: "A-1",
          action: "mystery.one",
          entityType: "project",
          entityId: "PROJ-1",
        }),
        audit({
          id: "A-2",
          action: "mystery.two",
          entityType: "project",
          entityId: "PROJ-1",
        }),
      ],
      new Map([["project:PROJ-1", "Project Basa"]]),
      NOON_MANILA.getTime(),
    );
    expect(rows).toHaveLength(2);
  });

  it("still collapses true consecutive repeats of the same entity", () => {
    const rows = resolveRecentRows(
      [
        audit({ id: "A-1", entityType: "project", entityId: "PROJ-2026-001" }),
        audit({ id: "A-2", entityType: "project", entityId: "PROJ-2026-001" }),
      ],
      names,
      NOON_MANILA.getTime(),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.meta).toMatch(/×2$/);
  });
});

describe("fix round 1: balance help tells the approved/unpublished truth (#4)", () => {
  it("explains the admin/public difference with the required accounting example", () => {
    const entry = dashboardHelp["dashboard.balance"];
    const text = [entry.what, entry.publicSees, entry.example ?? ""].join(" ");
    expect(text).toMatch(/approved/i);
    expect(text).toMatch(/unpublished/i);
    expect(text).toMatch(/differ/i);
    expect(text).toMatch(/voided/i);
    expect(text).toContain("₱50,000");
    expect(text).toContain("₱10,000");
    expect(text).toContain("₱40,000");
    expect(entry.publicSees).not.toMatch(/always matches/i);
  });
});

describe("fix round 1: the greeting reads the current term (#5)", () => {
  it("prefers the scoped current term over the fixture period", () => {
    expect(
      dashboardPeriodLabel(
        { academicYear: "2027-2028", semester: "Second Semester" },
        "AY 2026–2027 · First Semester",
      ),
    ).toBe("2nd Semester 2027–28");
    expect(formatDashboardDateLine(NOON_MANILA, "2nd Semester 2027–28")).toContain(
      "2nd Semester 2027–28",
    );
  });

  it("falls back to the fixture period when no term is set", () => {
    expect(dashboardPeriodLabel(null, "AY 2026–2027 · First Semester")).toBe(
      "AY 2026–2027 · First Semester",
    );
  });
});

describe("fix round 1: the menu tour step uses a permitted anchor (#7)", () => {
  it("targets the nav-current anchor with breakpoint-neutral wording", () => {
    const step = dashboardTour.steps.find((candidate) => candidate.title === "Menu");
    expect(step?.target).toBe("[data-tour='nav-current']");
    expect(step?.target.startsWith("[data-tour=")).toBe(true);
    expect(step?.body).toContain("This is the page you're on.");
    expect(step?.body).not.toMatch(/collapse/i);
  });
});

describe("fix round 1: page CSS token policy (#11, #12)", () => {
  const css = readFileSync(join(__dirname, "..", "styles", "admin-page-dashboard.css"), "utf8");

  it("resets the greeting paragraph margin", () => {
    expect(css).toMatch(/\.dash-greeting\s*\{[^}]*margin:\s*0/s);
  });

  it("keeps the sunken track and outlines it with the border token", () => {
    expect(css).toContain("var(--adm-surface-sunken)");
    expect(css).toContain("var(--adm-border)");
  });

  // This block is a policy check, not a layout test: it proves the page CSS
  // holds no colour, radius or shadow literal. The spending container query's
  // real behaviour is asserted in tests/e2e/admin-dashboard.spec.ts, by
  // measuring rendered geometry at 768/834/1024 rather than by reading CSS.
  it("carries no colour, radius or shadow literal", () => {
    // Every radius and shadow must be built from a token; the one inset ring
    // on the bar track is `inset 0 0 0 1px var(--adm-border)`, which passes.
    const raw = [
      ...css.matchAll(/border-radius:\s*([^;]+);/g),
      ...css.matchAll(/box-shadow:\s*([^;]+);/g),
    ]
      .filter((match) => !match[1]?.includes("var("))
      .map((match) => match[0]);
    expect(raw).toEqual([]);
    expect(css.match(/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/gi)).toBeNull();
  });
});

describe("fix round 1: meeting help drops the invented publication step (#13)", () => {
  it("describes the real term-publication visibility rule", () => {
    const entry = dashboardHelp["dashboard.meetings"];
    expect(entry.publicSees).not.toMatch(/after the meeting is published/i);
    expect(entry.publicSees).toMatch(/term.*publish|publish.*term|attendance/i);
  });
});

describe("fix round 1: activity names its actor (O1)", () => {
  it("calls the signed-in officer You", () => {
    expect(
      formatActorLabel("orc-admin@fte.ss", {
        viewerEmail: "orc-admin@fte.ss",
        viewerName: "Orc Admin",
      }),
    ).toBe("You");
  });

  it("prefers a known display name over the raw email", () => {
    expect(
      formatActorLabel("mate@fte.ss", {
        actorNames: new Map([["mate@fte.ss", "Mari Santos"]]),
      }),
    ).toBe("Mari Santos");
  });

  it("never leaks an email local part for an unknown actor", () => {
    // Privacy: the local part can identify the officer, so an address without
    // a resolved name falls back neutral instead of being decomposed.
    const rows = resolveRecentRows(
      [audit({ id: "A-1", actor: "stranger@fte.ss" })],
      new Map(),
      NOON_MANILA.getTime(),
    );
    expect(rows[0]?.text).toContain("Someone updated");
    expect(rows[0]?.text).not.toContain("stranger");
    expect(rows[0]?.text).not.toContain("@");
    expect(rows[0]?.text).not.toContain("fte.ss");
  });
});

describe("fix round 1: meeting meta lines only what is set (O2)", () => {
  it("joins only the parts that are set", () => {
    expect(meetingMetaLine("4:00 PM", "SSC Hall")).toBe("4:00 PM · SSC Hall");
    expect(meetingMetaLine("4:00 PM", "")).toBe("4:00 PM");
    expect(meetingMetaLine("", "SSC Hall")).toBe("SSC Hall");
    expect(meetingMetaLine("", "")).toBe("");
  });
});

/* ---------------------------------------------------------------------------
 * Fix round 2 (crit-DASH-adversary, verdict REWORK)
 * ------------------------------------------------------------------------- */

const SERVER_DIR = join(__dirname, "..", "src", "server", "admin");

/**
 * Every `"<entity>.<verb>"` string literal in the server sources. This is the
 * contract the stores can emit, taken from the stores themselves so a new
 * action cannot be added without a matching sentence.
 */
function storeAuditActions(): string[] {
  const pattern =
    /"(account|admin-settings|attendance|email|event|expense|meeting|message|officer|project|record|site-settings|term)\.[a-z][a-z_.-]*"/g;
  const found = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith(".ts")) {
        for (const match of readFileSync(path, "utf8").matchAll(pattern)) {
          found.add(match[0].slice(1, -1));
        }
      }
    }
  };
  walk(SERVER_DIR);
  return [...found].sort();
}

/** The entity type each action's store entry carries. */
const ACTION_ENTITY: Record<string, string> = {
  message: "message",
  event: "event",
  project: "project",
  expense: "expense",
  record: "official_record",
  meeting: "meeting",
  attendance: "meeting_attendance",
  officer: "officer",
  account: "account",
  term: "academic_term",
};

function actionEntityType(action: string): string {
  if (action.startsWith("email.")) return "email";
  if (action.startsWith("site-settings.")) return "site_settings";
  if (action.startsWith("admin-settings.")) return "admin_settings";
  return ACTION_ENTITY[action.split(".")[0] ?? ""] ?? "unknown";
}

/** Hand-written sentences, one per store action. Not derived from the source. */
const EXPECTED_SENTENCE: Record<string, string> = {
  "message.create": "Mara sent a message",
  "message.reply": "Mara replied to a message",
  "message.status": "Mara changed the status of a message",
  "message.note": "Mara added a note to a message",
  "message.correct": "Mara corrected a message",
  "event.create": "Mara created an event",
  "event.update": "Mara updated an event",
  "event.correct": "Mara corrected an event",
  "event.publish": "Mara published an event",
  "event.unpublish": "Mara unpublished an event",
  "event.delete": "Mara deleted an event",
  "project.create": "Mara created a project",
  "project.update": "Mara updated a project",
  "project.visibility": "Mara changed the visibility of a project",
  "project.correct": "Mara corrected a project",
  "project.delete": "Mara deleted a project",
  "expense.create": "Mara logged an expense",
  "expense.update": "Mara updated an expense",
  "expense.publish": "Mara published an expense",
  "expense.void": "Mara voided an expense",
  "expense.correct": "Mara corrected an expense",
  "record.create": "Mara added a record",
  "record.update": "Mara updated a record",
  "record.status": "Mara changed the status of a record",
  "record.correct": "Mara corrected a record",
  "record.delete": "Mara deleted a record",
  "meeting.create": "Mara scheduled a meeting",
  "meeting.update": "Mara updated a meeting",
  "meeting.correct": "Mara corrected a meeting",
  "meeting.delete": "Mara deleted a meeting",
  "attendance.set": "Mara recorded attendance for a meeting",
  "attendance.correct": "Mara corrected attendance for a meeting",
  "officer.create": "Mara added an officer",
  "officer.update": "Mara updated an officer",
  "officer.active": "Mara changed the access of an officer",
  "officer.delete": "Mara removed an officer",
  "account.invite": "Mara invited an admin account",
  "account.access": "Mara changed access for an admin account",
  "account.resend": "Mara resent the invite for an admin account",
  "account.revoke": "Mara revoked access for an admin account",
  "account.setup": "Mara finished setting up an admin account",
  "term.create": "Mara added the term",
  "term.update": "Mara updated the term",
  "term.current": "Mara set the current term",
  "term.publish": "Mara published the term",
  "term.archive": "Mara archived the term",
  "term.restore": "Mara restored the term",
  "site-settings.save": "Mara updated the site settings",
  "admin-settings.save": "Mara updated the admin settings",
  "email.save": "Mara updated the email settings",
  "email.key_remove": "Mara removed the sending key",
  "email.test": "Mara sent a test email",
};

function sentenceFor(action: string, actor = "Mara"): string {
  return (
    resolveRecentRows(
      [
        audit({
          id: `r2-${action}`,
          action,
          actor,
          entityType: actionEntityType(action),
          entityId: null,
        }),
      ],
      new Map(),
      T,
    )[0]?.text ?? ""
  );
}

describe("fix round 2: recent activity tells the truth about every store action (#1)", () => {
  it("has a hand-written sentence for every action the stores can emit", () => {
    const actions = storeAuditActions();
    expect(actions.length).toBeGreaterThanOrEqual(43);
    expect([...actions].sort()).toEqual(Object.keys(EXPECTED_SENTENCE).sort());
  });

  it("never reports a deletion, correction or access change as an update", () => {
    for (const action of storeAuditActions()) {
      expect(sentenceFor(action), action).toBe(EXPECTED_SENTENCE[action]);
    }
  });

  it("never labels a non-project entity as a project", () => {
    for (const action of storeAuditActions()) {
      const sentence = sentenceFor(action);
      if (sentence.includes("a project")) {
        expect(action.startsWith("project."), action).toBe(true);
      }
      expect(sentence, action).not.toMatch(/\ban? (item|record|meeting)\b.*\ba project\b/);
    }
  });

  it("never leaves a sentence ending on a dangling preposition (#7)", () => {
    for (const action of storeAuditActions()) {
      expect(sentenceFor(action), action).not.toMatch(/\b(to|of|for|with)$/);
      expect(sentenceFor(action), action).not.toContain("made an update to");
    }
  });

  it("says something honest about an action it does not recognise", () => {
    expect(sentenceFor("mystery.one")).toBe("Mara made a change to an item");
    expect(recentVerb("mystery.one", true)).toBe("made a change to");
  });

  it("renders the same truth in the activity block itself", () => {
    const markup = recentMarkup([
      audit({
        id: "D-1",
        action: "record.delete",
        entityType: "official_record",
        entityId: null,
      }),
      audit({ id: "D-2", action: "account.revoke", entityType: "account", entityId: null }),
      audit({ id: "D-3", action: "email.save", entityType: "email", entityId: null }),
    ]);
    expect(markup).toContain("deleted a record");
    expect(markup).toContain("revoked access for an admin account");
    expect(markup).toContain("updated the email settings");
    expect(markup).not.toContain("updated a project");
    expect(
      recentRows([audit({ id: "D-1", action: "officer.delete", entityType: "officer" })]),
    ).toEqual(["admin removed an officer"]);
  });

  it("reports the repeat count on the action it grouped (#3)", () => {
    const rows = resolveRecentRows(
      [
        audit({
          id: "A-1",
          entityType: "project",
          entityId: "P-1",
          action: "project.delete",
        }),
        audit({
          id: "A-2",
          entityType: "project",
          entityId: "P-1",
          action: "project.delete",
        }),
        audit({
          id: "A-3",
          entityType: "project",
          entityId: "P-1",
          action: "project.delete",
        }),
      ],
      new Map(),
      T,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.text).toContain("deleted");
    expect(rows[0]?.meta).toMatch(/\u00a0×3$/);
  });
});

describe("fix round 2: the greeting never names a role or a handle (#4)", () => {
  const morning = new Date("2026-09-28T01:00:00Z");

  it("greets a person by their first name", () => {
    expect(greetingLine("Mara Santos", morning)).toBe("Good morning, Mara");
    expect(greetingName("Mara Santos")).toBe("Mara");
  });

  it("keeps a hyphenated or apostrophised given name whole", () => {
    // A single-token display name is the case the guard exists for: without a
    // hyphen allowance the name was rejected outright and the greeting dropped
    // the officer's name entirely.
    expect(greetingName("Mary-Jane")).toBe("Mary-Jane");
    expect(greetingName("Anne-Marie")).toBe("Anne-Marie");
    expect(greetingName("O'Neill")).toBe("O'Neill");
    expect(greetingLine("Mary-Jane", morning)).toBe("Good morning, Mary-Jane");
    // Invariant guard: a compound surname is already handled by splitting on
    // whitespace, and this must not regress.
    expect(greetingName("Mary-Jane Santos")).toBe("Mary-Jane");
    expect(greetingLine("Mary-Jane Santos", morning)).toBe("Good morning, Mary-Jane");
  });

  it("stays bare for the role words the store falls back to", () => {
    expect(greetingLine("Records officer", morning)).toBe("Good morning");
    expect(greetingLine("Council admin", morning)).toBe("Good morning");
    expect(greetingLine("Records", morning)).toBe("Good morning");
    expect(greetingLine("records", morning)).toBe("Good morning");
    expect(greetingLine("council admin", morning)).toBe("Good morning");
  });

  it("stays bare for an account handle with no display name", () => {
    expect(greetingLine("records@example.test", morning)).toBe("Good morning");
    expect(greetingLine("@example.test", morning)).toBe("Good morning");
  });

  it("stays bare for nothing at all", () => {
    expect(greetingLine("", morning)).toBe("Good morning");
    expect(greetingLine("   ", morning)).toBe("Good morning");
    expect(greetingLine(null, morning)).toBe("Good morning");
    expect(greetingLine(undefined, morning)).toBe("Good morning");
  });
});

describe("fix round 2: money formatting survives a negative total (#5)", () => {
  it("keeps the minus sign in front of the currency", () => {
    expect(formatCategoryMoney(-1n)).toBe("-₱0.01");
    expect(formatCategoryMoney(-99n)).toBe("-₱0.99");
    expect(formatCategoryMoney(-100n)).toBe("-₱1.00");
    expect(formatCategoryMoney(-1234n)).toBe("-₱12.34");
    expect(formatCategoryMoney(-1_234_567n)).toBe("-₱12,345.67");
  });

  it("leaves zero and positive totals unchanged", () => {
    expect(formatCategoryMoney(0n)).toBe("₱0.00");
    expect(formatCategoryMoney(1n)).toBe("₱0.01");
    expect(formatCategoryMoney(1234n)).toBe("₱12.34");
  });

  it("shows the reason nothing is on the bars when an expense exists", () => {
    // The ledger view of the same ledger: voided is out, zero and negative stay.
    const spending = [
      { category: "Training", amountCents: 0, status: "Approved" },
      { category: "Training", amountCents: -1, status: "Approved" },
      { category: "Supplies", amountCents: 40_000, status: "Voided" },
    ];
    const expenses = [
      { ...expense("OR-ZERO"), amountCents: 0 },
      { ...expense("OR-CREDIT"), amountCents: -1 },
      { ...expense("OR-VOID"), status: "Voided" },
    ];
    expect(spendingByCategory(spending)).toEqual([]);
    expect(hasLoggedExpenses(spending)).toBe(true);
    const todo = buildAttention({ messages: [], records: [], expenses }).items;
    const markup = attentionMarkup(todo);
    expect(markup).toContain("/admin/finances?receipt=OR-ZERO");
    expect(markup).toContain("/admin/finances?receipt=OR-CREDIT");
    expect(markup).toContain("-₱0.01");
    expect(markup).not.toContain("OR-VOID");
  });
});

describe("fix round 2: zero and negative expenses are not swallowed (#6)", () => {
  it("reports nothing logged when there are no expenses", () => {
    expect(spendingByCategory([])).toEqual([]);
    expect(hasLoggedExpenses([])).toBe(false);
  });

  it("separates nothing logged from nothing spending", () => {
    const expenses = [
      { category: "Zero", amountCents: 0, status: "Approved" },
      { category: "Credit", amountCents: -50, status: "Approved" },
    ];
    expect(spendingByCategory(expenses)).toEqual([]);
    expect(hasLoggedExpenses(expenses)).toBe(true);
  });

  it("still ignores voided and non-integer amounts", () => {
    const expenses = [
      { category: "Voided kind", amountCents: 90_000, status: "Voided" },
      { category: "Broken", amountCents: 1.5, status: "Approved" },
    ];
    expect(spendingByCategory(expenses)).toEqual([]);
    expect(hasLoggedExpenses(expenses)).toBe(true);
  });

  it("says so in the block instead of claiming nothing was spent", () => {
    const expenses = [
      { category: "Zero", amountCents: 0, status: "Approved" },
      { category: "Credit", amountCents: -50, status: "Approved" },
    ];
    const logged = renderToStaticMarkup(
      createElement(SpendingBars, {
        rows: spendingByCategory(expenses),
        balanceCents: 0,
        hasLoggedExpenses: hasLoggedExpenses(expenses),
      }),
    );
    expect(logged).toContain(
      "No positive spending to chart. Open finances to review logged expenses.",
    );

    const empty = renderToStaticMarkup(
      createElement(SpendingBars, {
        rows: spendingByCategory([]),
        balanceCents: 0,
        hasLoggedExpenses: hasLoggedExpenses([]),
      }),
    );
    expect(empty).toContain("No spending recorded yet.");
    expect(empty).not.toContain("Nothing is logged as spending");
  });
});

describe("fix round 2: a malformed audit row cannot take the page down (#8)", () => {
  it("labels a null actor instead of throwing", () => {
    expect(formatActorLabel(null)).toBe("Someone");
    expect(formatActorLabel(undefined)).toBe("Someone");
    expect(formatActorLabel("   ")).toBe("Someone");
  });

  it("still renders the row when the actor column is null", () => {
    const rows = resolveRecentRows(
      [audit({ id: "NULL-ACTOR", actor: null, entityType: "record", entityId: "R-1" })],
      new Map(),
      T,
    );
    expect(rows[0]?.text).toBe("Someone updated a record");
  });

  it("still renders the row when the actor column is undefined", () => {
    const rows = resolveRecentRows(
      [audit({ id: "NO-ACTOR", actor: undefined, entityType: "project", entityId: "P-1" })],
      new Map(),
      T,
    );
    expect(rows[0]?.text).toBe("Someone updated a project");
  });
});

describe("empty states retain status semantics for refreshes", () => {
  it("does not promise six To do rows when fewer tasks exist", () => {
    expect(dashboardTour.steps.find((step) => step.title === "To do")?.body).toMatch(/up to six/i);
  });

  it("wraps To do in a region that can measure keyboard overflow", () => {
    const markup = attentionMarkup(
      buildAttention({
        messages: [message("FB-keyboard")],
        records: [],
        expenses: [],
      }).items,
    );
    expect(markup).toContain('<div class="dash-scroll">');
  });

  it("wraps Next meetings in a region that can measure keyboard overflow", () => {
    const markup = renderToStaticMarkup(createElement(UpcomingMeetings, { meetings: [meeting()] }));
    expect(markup).toContain('<div class="dash-scroll">');
  });

  it("discloses meetings beyond the three-row preview", () => {
    const markup = renderToStaticMarkup(
      createElement(UpcomingMeetings, {
        meetings: [meeting({ id: "M-1" }), meeting({ id: "M-2" }), meeting({ id: "M-3" })],
        totalCount: 11,
      }),
    );
    expect(markup).toContain("8 more meetings scheduled");
    expect(markup).toContain('href="/admin/meetings"');
  });

  it("discloses one additional meeting without a plural", () => {
    const markup = renderToStaticMarkup(
      createElement(UpcomingMeetings, {
        meetings: [meeting()],
        totalCount: 2,
      }),
    );
    expect(markup).toContain("1 more meeting scheduled");
    expect(markup).not.toContain("1 more meetings");
  });

  it("does not claim hidden meetings when all are shown", () => {
    const markup = renderToStaticMarkup(
      createElement(UpcomingMeetings, {
        meetings: [meeting()],
        totalCount: 1,
      }),
    );
    expect(markup).not.toContain("more meeting");
  });

  it("keeps role=status on each empty state", () => {
    const activity = renderToStaticMarkup(createElement(RecentChanges, { rows: [], all: [] }));
    const meetings = renderToStaticMarkup(createElement(UpcomingMeetings, { meetings: [] }));
    const spending = renderToStaticMarkup(
      createElement(SpendingBars, { rows: [], balanceCents: 0, hasLoggedExpenses: false }),
    );
    for (const markup of [activity, meetings, spending]) {
      expect(markup).toContain('role="status"');
    }
    expect(attentionMarkup([])).toContain('role="status"');
  });

  it("leaves the scroll container focusable to measurement, not a row count", () => {
    // Server-rendered markup carries no tab stop: whether the list really
    // scrolls is only knowable in the browser, and the e2e proves the outcome
    // through axe (scrollable-region-focusable) at 1440 and 834.
    const rows = recentRowList(9);
    const markup = renderToStaticMarkup(createElement(RecentChanges, { rows, all: rows }));
    // Server render cannot measure, so the scroll container starts with no
    // role, no tab stop and no orphaned label; the effect adds them only when
    // it finds real overflow. One assertion covers both: any tab stop
    // attribute would drag the class attribute along with it.
    expect(markup).toContain('<div class="dash-scroll">');
    expect(markup).not.toContain('class="dash-scroll" tabindex');
  });
});

describe("fix round 2: the spending column adds up to a hundred (#10)", () => {
  const expenses = [
    { category: "Alpha", amountCents: 12_500, status: "Approved" },
    { category: "Beta", amountCents: 10_000, status: "Approved" },
    { category: "Gamma", amountCents: 8_600, status: "Approved" },
    { category: "Delta", amountCents: 7_400, status: "Approved" },
    { category: "Epsilon", amountCents: 6_100, status: "Approved" },
    { category: "Zeta", amountCents: 4_200, status: "Approved" },
    { category: "Tail", amountCents: 300, status: "Approved" },
  ];

  it("sums the displayed percentages to exactly 100", () => {
    const rows = spendingByCategory(expenses);
    expect(rows.map((row) => row.name)).toEqual([
      "Alpha",
      "Beta",
      "Gamma",
      "Delta",
      "Epsilon",
      "Other",
    ]);
    expect(rows.reduce((sum, row) => sum + row.percent, 0)).toBe(100);
    const total = rows.reduce((sum, row) => sum + row.totalCents, 0n);
    for (const row of rows) {
      const exact = Number((row.totalCents * 100n) / total);
      expect(Math.abs(row.percent - exact)).toBeLessThanOrEqual(1);
    }
  });

  it("keeps every percentage positive and the amounts exact", () => {
    const rows = spendingByCategory(expenses);
    for (const row of rows) {
      expect(row.percent).toBeGreaterThan(0);
      expect(row.share).toBeGreaterThan(0);
    }
    expect(rows.reduce((sum, row) => sum + row.totalCents, 0n)).toBe(49_100n);
  });

  it("explains in the help copy that Other collects the smaller categories", () => {
    const entry = dashboardHelp["dashboard.spending"];
    expect(entry?.what ?? "").toMatch(/Other/i);
    expect(entry?.what ?? "").toMatch(/combining|combined|combines|collects|smaller/i);
    expect(entry?.what ?? "").not.toMatch(/rank order|ordered by/i);
  });
});

describe("fix round 2: the greeting names the term the way the design says (#12)", () => {
  it("renders the term through the same helper the page uses", () => {
    expect(dashboardTermLine({ academicYear: "2026-2027", semester: "First Semester" })).toBe(
      "1st Semester 2026–27",
    );
    expect(dashboardTermLine({ academicYear: "2026-2027", semester: "Midyear" })).toBe(
      "Midyear 2026–27",
    );
    expect(dashboardTermLine({ academicYear: "not-a-year", semester: "Midyear" })).toBe(
      "Midyear not-a-year",
    );
    expect(
      formatDashboardDateLine(
        NOON_MANILA,
        dashboardTermLine({ academicYear: "2026-2027", semester: "First Semester" }),
      ),
    ).toContain("· 1st Semester 2026–27");
  });

  it("reads 1st Semester 2026–27, not the history-table format", () => {
    expect(
      dashboardPeriodLabel({ academicYear: "2026-2027", semester: "First Semester" }, "x"),
    ).toBe("1st Semester 2026–27");
    expect(
      dashboardPeriodLabel({ academicYear: "2027-2028", semester: "Second Semester" }, "x"),
    ).toBe("2nd Semester 2027–28");
    expect(dashboardPeriodLabel({ academicYear: "2026-2027", semester: "Midyear" }, "x")).toBe(
      "Midyear 2026–27",
    );
  });

  it("never shows the AY prefix the top bar does not use", () => {
    for (const semester of ["First Semester", "Second Semester", "Midyear"] as const) {
      const label = dashboardPeriodLabel({ academicYear: "2026-2027", semester }, "AY 2026–2027");
      expect(label).not.toContain("AY ");
      expect(label).not.toContain("·");
      expect(label).toContain("2026–27");
    }
  });
});

describe("fix round 2: describeEntity never leaks an internal word (#14)", () => {
  it("names a known type even with no id", () => {
    expect(describeEntity("official_record", null, new Map())).toBe("a record");
    expect(describeEntity("meeting_attendance", null, new Map())).toBe("a meeting");
    expect(describeEntity("account", null, new Map())).toBe("an admin account");
    expect(describeEntity("academic_term", null, new Map())).toBe("the term");
  });

  it("falls back to a neutral phrase for a type it has never seen", () => {
    expect(describeEntity("quantum_ledger", null, new Map())).toBe("an item");
    expect(describeEntity("quantum_ledger", "Q-1", new Map())).toBe("an item");
    expect(describeEntity("quantum_ledger", "Q-1", new Map())).not.toMatch(/_/);
  });

  it("ignores inherited object names when resolving entity nouns", () => {
    for (const type of ["constructor", "toString", "__proto__"]) {
      expect(describeEntity(type, null, new Map()), type).toBe("an item");
      expect(describeEntity(type, "legacy-id", new Map()), type).toBe("an item");
    }
  });
});

describe("fix round 2: a cut-off To do block says so (#15)", () => {
  it("keeps every actionable source represented when each has one hundred items", () => {
    const result = buildAttention({
      messages: Array.from({ length: 100 }, (_, i) => message(`FB-${i}`)),
      records: Array.from({ length: 100 }, (_, i) => record(`REC-${i}`)),
      expenses: Array.from({ length: 100 }, (_, i) => attentionExpense({ receipt: `OR-${i}` })),
    });
    expect(result.items).toHaveLength(3);
    expect(result.items.map((item) => item.title)).toEqual([
      "100 new messages",
      "100 records are waiting for review",
      "100 expenses aren't public yet",
    ]);
    const markup = attentionMarkup(result.items);
    expect(markup).toContain("/admin/messages?status=New");
    expect(markup).toContain("/admin/records?status=Waiting+for+review");
    expect(markup).toContain("/admin/finances?status=Approved");
  });

  it("leaves a block of six or fewer untouched", () => {
    const result = buildAttention({
      messages: [message("FB-1")],
      records: [record("REC-1")],
      expenses: [],
    });
    expect(result.items.map((item) => item.key)).toEqual(["message-FB-1", "record-REC-1"]);
  });
});

/* ---------------------------------------------------------------------------
 * Fix round 2, finding 3 and 4: the greeting reads the scoped current term and
 * never names a role. Both live in the PAGE wiring, so they are tested through
 * the page itself with the store mocked, not through the helper alone.
 * ------------------------------------------------------------------------- */

type TermStub = { academicYear: string; semester: TermSemester; [key: string]: unknown };

async function buildAdminPage(setup: {
  isSuperAdmin?: boolean;
  displayName?: string;
  fixturePeriod?: string;
  currentTerm?: TermStub | null;
  termError?: boolean;
  confirmedTerm?: TermStub | null;
  pendingPayment?: () => Promise<{ payableId: string; unassigned: boolean } | null>;
  pendingExcuse?: () => Promise<string | null>;
  sections?: string[];
  clearanceEnabled?: boolean;
  officers?: { id: string; name: string; email?: string }[];
  meetings?: AdminMeeting[];
}) {
  const access = {
    isSuperAdmin: setup.isSuperAdmin ?? false,
    sections: setup.sections ?? [
      "dashboard",
      "records",
      "meetings",
      "finances",
      "messages",
      "projects",
    ],
    email: "officer@example.test",
    displayName: setup.displayName ?? "Mari Santos",
  };
  const term = setup.currentTerm === undefined ? null : setup.currentTerm;
  let termRead = false;
  const store = {
    listRecords: async () => [],
    listMessages: async () => [],
    listProjects: async () => [],
    listExpenses: async () => [],
    listMeetings: async () => setup.meetings ?? [],
    listOfficers: async () => setup.officers ?? [],
    getFundsSummary: async () => ({ availableCents: 0 }),
    listAudit: async () => [],
    getCurrentTerm: async () => {
      if (setup.termError) throw new Error("term unavailable");
      if (termRead && setup.confirmedTerm !== undefined) return setup.confirmedTerm;
      termRead = true;
      return term;
    },
  };
  vi.resetModules();
  vi.doMock("server-only", () => ({}));
  vi.doMock("@/server/admin/permissions", () => ({
    requireAdminSection: async () => access,
  }));
  vi.doMock("@/server/clearance/installed-runtime", () => ({
    clearanceReleaseAvailable: () => setup.clearanceEnabled ?? false,
  }));
  vi.doMock("@/server/payments/store", () => ({
    pendingPaymentForTerm: setup.pendingPayment ?? (async () => null),
  }));
  vi.doMock("@/server/event-attendance/excuses", () => ({
    pendingExcuseEventCode: setup.pendingExcuse ?? (async () => null),
  }));
  vi.doMock("@/server/admin/get-store", () => ({ getAdminStore: () => store }));
  vi.doMock("@/domain/repository", () => ({
    fixtureRepository: {
      getOrg: () => ({ period: setup.fixturePeriod ?? "AY 2026–2027 · First Semester" }),
    },
  }));
  const { default: page } = await import("../app/(admin)/admin/page");
  return page();
}

async function renderAdminPage(setup: Parameters<typeof buildAdminPage>[0]): Promise<string> {
  return JSON.stringify(await buildAdminPage(setup));
}

const reviewTerm = {
  id: "now",
  academicYear: "2031-2032",
  semester: "Midyear",
  startsOn: "2032-06-01",
  endsOn: "2032-07-31",
  isCurrent: true,
  isPublished: true,
} as const;

describe("Dashboard review queues", () => {
  it("guides a clearance officer without implying a signing grant or exposing other desks", async () => {
    const sections = ["dashboard", "clearance"];
    const disabled = renderToStaticMarkup(await buildAdminPage({ sections }));
    expect(disabled).toContain("The signing desk is not enabled");
    expect(disabled).not.toContain('href="/admin/clearance?view=desk"');
    const enabled = renderToStaticMarkup(
      await buildAdminPage({ sections, clearanceEnabled: true }),
    );
    expect(enabled).toContain('href="/admin/clearance?view=desk"');
    expect(enabled).toContain("Check desk access");
    const other = renderToStaticMarkup(
      await buildAdminPage({ sections: ["dashboard", "payments"], clearanceEnabled: true }),
    );
    expect(other).not.toContain('href="/admin/clearance?view=desk"');
    expect(other).not.toContain("signing desk");
  });

  const payableId = "00000000-0000-4000-8000-000000000001";
  const code = "a".repeat(32);
  const paymentLink = `/admin/payments/${payableId}?status=pending`;
  const excuseLink = `/admin/event-attendance/${code}/upgrade`;

  it.each([
    { section: "payments", payment: true, excuse: false },
    { section: "event-attendance", payment: false, excuse: true },
    { section: "events", payment: false, excuse: false },
    { section: "finances", payment: false, excuse: false },
    { section: "scanner", payment: false, excuse: false },
  ])("checks only the queues granted to $section", async ({ section, payment, excuse }) => {
    const pendingPayment = vi.fn(async () => ({ payableId, unassigned: false }));
    const pendingExcuse = vi.fn(async () => code);
    const html = renderToStaticMarkup(
      await buildAdminPage({
        currentTerm: reviewTerm,
        sections: ["dashboard", section],
        pendingPayment,
        pendingExcuse,
      }),
    );
    expect(pendingPayment).toHaveBeenCalledTimes(Number(payment));
    expect(pendingExcuse).toHaveBeenCalledTimes(Number(excuse));
    expect(html.includes(`href="${paymentLink}"`)).toBe(payment);
    expect(html.includes(`href="${excuseLink}"`)).toBe(excuse);
    expect(html.includes("Review pending payments")).toBe(payment);
    expect(html.includes("Review pending excuses")).toBe(excuse);
    expect(html).not.toContain("Nothing needs your attention");
    if (!payment && !excuse) expect(html).not.toMatch(/\/admin\/(payments|event-attendance)/);
  });

  it.each(["payments", "event-attendance"])(
    "offers only the permitted %s register for other dates",
    async (section) => {
      const html = renderToStaticMarkup(
        await buildAdminPage({
          sections: ["dashboard", section],
          currentTerm: reviewTerm,
        }),
      );
      expect(html).toContain("Check other dates in");
      expect(html).toContain(`href="/admin/${section}"`);
      expect(html).not.toContain(
        section === "payments" ? "/admin/event-attendance" : "/admin/payments",
      );
      expect(countAttentionRows(html)).toBe(0);
    },
  );

  it.each([
    null,
    { ...reviewTerm, isPublished: false },
    { ...reviewTerm, id: "" },
    { ...reviewTerm, isCurrent: false, startsOn: "2000-01-01", endsOn: "2000-01-30" },
    { ...reviewTerm, startsOn: "invalid" },
    { ...reviewTerm, publicationStatus: "archived" },
  ])("skips both reads without a usable current term %j", async (currentTerm) => {
    const pendingPayment = vi.fn(async () => null);
    const pendingExcuse = vi.fn(async () => null);
    const html = renderToStaticMarkup(
      await buildAdminPage({
        sections: ["dashboard", "payments", "event-attendance"],
        currentTerm,
        pendingPayment,
        pendingExcuse,
      }),
    );
    expect(pendingPayment).not.toHaveBeenCalled();
    expect(pendingExcuse).not.toHaveBeenCalled();
    expect(html).toContain("Could not check Payments, Event attendance");
    expect(html).toContain("Reload dashboard");
    expect(html).not.toContain("No tasks");
  });

  it.each([{ ...reviewTerm, id: "another" }, { ...reviewTerm, isPublished: false }, null])(
    "suppresses stale destinations if the term changes during review reads %j",
    async (confirmedTerm) => {
      const html = renderToStaticMarkup(
        await buildAdminPage({
          sections: ["dashboard", "payments", "event-attendance"],
          currentTerm: reviewTerm,
          confirmedTerm,
          pendingPayment: async () => ({ payableId, unassigned: false }),
          pendingExcuse: async () => code,
        }),
      );
      expect(html).toContain("The current term changed");
      expect(html).not.toContain(payableId);
      expect(html).not.toContain(code);
      expect(html).toContain("Reload dashboard");
    },
  );

  it("preserves card order and only serializes review destinations, even for administrators", async () => {
    const tree = await buildAdminPage({
      sections: [...ALL_ADMIN_SECTIONS],
      isSuperAdmin: true,
      currentTerm: reviewTerm,
      pendingPayment: async () => ({
        payableId,
        unassigned: false,
        identity: "PRIVATE",
        proofPath: "PRIVATE",
      }),
      pendingExcuse: async () => code,
    });
    const html = renderToStaticMarkup(tree);
    expect(JSON.stringify(tree)).not.toContain("PRIVATE");
    expect(html).not.toContain("PRIVATE");
    expect(html.match(/data-tour="dashboard-(?:todo|meetings|spending|activity)"/g)).toEqual([
      'data-tour="dashboard-todo"',
      'data-tour="dashboard-meetings"',
      'data-tour="dashboard-spending"',
      'data-tour="dashboard-activity"',
    ]);
    expect(html).toContain(paymentLink);
    expect(html).toContain(excuseLink);
  });

  it("keeps a pending appeal visible if Payments fails", async () => {
    const html = renderToStaticMarkup(
      await buildAdminPage({
        sections: ["dashboard", "payments", "event-attendance"],
        currentTerm: reviewTerm,
        pendingPayment: async () => {
          throw new Error("PRIVATE-DETAIL");
        },
        pendingExcuse: async () => code,
      }),
    );
    expect(html).toContain(excuseLink);
    expect(html).toContain("Could not check Payments");
    expect(html).not.toMatch(/PRIVATE-DETAIL|No tasks|Nothing needs your attention/);
  });

  it("keeps a working review link beside a failed queue without exposing error details", async () => {
    const html = renderToStaticMarkup(
      await buildAdminPage({
        sections: ["dashboard", "payments", "event-attendance"],
        currentTerm: reviewTerm,
        pendingPayment: async () => ({ payableId, unassigned: true }),
        pendingExcuse: async () => {
          throw new Error("PRIVATE-DETAIL");
        },
      }),
    );
    expect(html).toContain(paymentLink);
    expect(html).toContain("Submitted this term");
    expect(html).toContain("Could not check Event attendance");
    expect(html).toContain("Reload dashboard");
    expect(html).not.toMatch(/PRIVATE-DETAIL|No tasks|Nothing needs your attention/);
  });

  it("keeps every queue in reading order within six links when all three older groups have pairs", () => {
    const { items } = buildAttention({
      messages: [message("1"), message("2")],
      records: [record("1"), record("2")],
      expenses: [expense("1"), expense("2")],
      pendingPayment: { payableId, unassigned: false },
      pendingExcuseCode: code,
    });
    expect(items.length).toBeLessThanOrEqual(6);
    expect([...new Set(items.map((item) => item.kind))]).toEqual([
      "message",
      "record",
      "expense",
      "payment",
      "excuse",
    ]);
    const html = attentionMarkup(items);
    expect(html).toContain(paymentLink);
    expect(html).toContain(excuseLink);
  });
});

describe("Dashboard access in the empty To do card", () => {
  it.each([
    {
      label: "Dashboard-only officer",
      sections: ["dashboard"],
      isSuperAdmin: false,
      showGuidance: true,
    },
    {
      label: "officer with another section",
      sections: ["dashboard", "projects"],
      isSuperAdmin: false,
      showGuidance: false,
    },
    {
      label: "council administrator",
      sections: [...ALL_ADMIN_SECTIONS],
      isSuperAdmin: true,
      showGuidance: false,
    },
    {
      label: "administrator whose section list only contains Dashboard",
      sections: ["dashboard"],
      isSuperAdmin: true,
      showGuidance: false,
    },
  ])("gives the $label the right next step", async ({ sections, isSuperAdmin, showGuidance }) => {
    const markup = renderToStaticMarkup(
      await buildAdminPage({
        sections,
        isSuperAdmin,
        currentTerm: reviewTerm,
      }),
    );
    const guidance =
      "Your account only has access to the Dashboard. Ask a council administrator if you need another section.";
    const quiet = "No tasks to show on your dashboard.";
    expect(markup).toContain(`role="status">${showGuidance ? guidance : quiet}`);
    expect(markup).not.toContain(showGuidance ? quiet : guidance);
  });

  it("keeps an existing task ahead of the Dashboard-only hint", () => {
    const { items } = buildAttention({
      messages: [message("FB-001")],
      records: [],
      expenses: [],
    });
    const markup = renderToStaticMarkup(
      createElement(AttentionList, { items, dashboardOnly: true }),
    );
    expect(countAttentionRows(markup)).toBe(1);
    expect(markup).toContain('href="/admin/messages?id=FB-001"');
    expect(markup).not.toContain("Ask a council administrator");
    expect(markup).not.toContain("No tasks to show on your dashboard.");
  });
});

describe("fix round 2: the page greeting reads the scoped term (#3)", () => {
  const term: TermStub = { academicYear: "2031-2032", semester: "Midyear" };

  it("labels the greeting with the term, not the fixture period", async () => {
    const serialized = await renderAdminPage({
      currentTerm: term,
      fixturePeriod: "AY 2026–2027 · First Semester",
    });
    expect(serialized).toContain("2031–32");
    expect(serialized).toContain("Midyear");
    expect(serialized).not.toContain("AY 2026–2027");
  });

  it("never invents a fixture period when the store has no current term", async () => {
    const serialized = await renderAdminPage({ currentTerm: null });
    expect(serialized).toContain("No current term is set");
    expect(serialized).not.toContain("AY 2026–2027 · First Semester");
  });
});

describe("fix round 2: the page greeting never greets a role (#4)", () => {
  it.each([
    ["Records officer"],
    ["council admin"],
    ["Council admin"],
    ["records"],
    ["records@example.test"],
    [""],
    ["   "],
  ])("greets %j with no name at all", async (displayName) => {
    const serialized = await renderAdminPage({ displayName });
    expect(serialized).toMatch(/Good (morning|afternoon|evening)(?!,)/);
  });

  it("still greets a real first name", async () => {
    const serialized = await renderAdminPage({ displayName: "Mari Santos" });
    expect(serialized).toMatch(/Good (morning|afternoon|evening), Mari/);
  });
});

describe("fix round 2: the page never serializes a full email into the activity feed", () => {
  it("anonymizes an unresolved email actor instead of leaking its local part", async () => {
    vi.resetModules();
    const access = {
      isSuperAdmin: false,
      sections: ["dashboard", "records"],
      email: "officer@example.test",
      displayName: "Mari Santos",
    };
    const store = {
      listRecords: async () => [],
      listMessages: async () => [],
      listProjects: async () => [],
      listExpenses: async () => [],
      listMeetings: async () => [],
      getFundsSummary: async () => ({ availableCents: 0 }),
      listAudit: async () => [
        {
          id: "audit-1",
          action: "record.create",
          entityType: "official_record",
          actor: "record-editor@example.test",
          entityId: "REC-1",
          occurredAt: "2026-09-29T00:00:00Z",
          before: null,
          after: null,
          reason: null,
          requestId: "r1",
        },
      ],
      getCurrentTerm: async () => {
        return null;
      },
    };
    vi.doMock("@/server/admin/permissions", () => ({
      requireAdminSection: async () => access,
    }));
    vi.doMock("@/server/admin/get-store", () => ({ getAdminStore: () => store }));
    const { default: page } = await import("../app/(admin)/admin/page");
    const serialized = JSON.stringify(await page());
    expect(serialized).toContain("Someone added a record");
    expect(serialized).not.toContain("record-editor");
    expect(serialized).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/);
  });
});

describe("Round 3 residual findings", () => {
  it("renders an update-ready status for each empty block", () => {
    const markups = [
      attentionMarkup([]),
      renderToStaticMarkup(createElement(UpcomingMeetings, { meetings: [] })),
      renderToStaticMarkup(createElement(RecentChanges, { rows: [], all: [] })),
      renderToStaticMarkup(
        createElement(SpendingBars, {
          rows: [],
          balanceCents: 0,
          hasLoggedExpenses: false,
        }),
      ),
    ];
    for (const markup of markups) expect(markup).toContain('role="status"');
  });

  it("explains a logged ledger without positive spending once", () => {
    const markup = renderToStaticMarkup(
      createElement(SpendingBars, {
        rows: [],
        balanceCents: 0,
        hasLoggedExpenses: true,
      }),
    );
    expect(markup).toContain(
      "No positive spending to chart. Open finances to review logged expenses.",
    );
    expect(markup).not.toContain("No spending recorded yet.");
  });

  it("gives the activity dialog a read-only changes explanation", () => {
    expect(dashboardHelp["dashboard.activity-all"].changes?.join(" ")).toMatch(/does not change/i);
  });

  it("explains overspending and the greeting fallback", () => {
    expect(JSON.stringify(dashboardHelp["dashboard.balance"])).toMatch(/negative/i);
    expect(dashboardTour.steps[0].body).toBe(
      "Start here for tasks, meetings, spending and recent changes.",
    );
  });

  it("makes a grouped activity count understandable without help", () => {
    const rows = resolveRecentRows([audit({ id: "a" }), audit({ id: "b" })], new Map(), Date.now());
    const markup = renderToStaticMarkup(createElement(RecentChanges, { rows, all: rows }));
    // The count must reach assistive technology as text, not only as a title
    // attribute, which keyboard users cannot reach and which is not reliably
    // announced. It rides an sr-only span inside the meta line.
    expect(markup).toContain(
      '<span class="admin-kit-sr-only">, 2 similar actions shown together</span>',
    );
    expect(markup).not.toContain('title=", 2 similar actions');
  });

  it("uses distinct row keys when Other is a real category", () => {
    const rows = spendingByCategory([
      ...["Other", "A", "B", "C", "D", "E", "F"].map((category, index) => ({
        category,
        amountCents: 1000 - index,
        status: "Approved",
      })),
    ]);
    const tree = SpendingBars({ rows, balanceCents: 0, hasLoggedExpenses: true });
    // Walk to the <ul> by element type instead of counting prop hops: the
    // Surface/ScrollRegion wrappers change depth whenever a scroll region is
    // introduced, and this assertion is about the keys, not the nesting.
    const list = findElement(tree, (node) => node.type === "ul");
    expect(list, "SpendingBars must render a list element").not.toBeNull();
    const children = (list?.props?.children as { key: string }[] | undefined) ?? [];
    expect(new Set(children.map((child) => child.key)).size).toBe(rows.length);
    // A ledger category literally named "Other" must not produce two rows with
    // the same label, which is what made the keys collide before.
    const names = rows.map((row) => row.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain("Other categories");
  });

  it("never labels a failed term read with stale fixture data", async () => {
    const html = renderToStaticMarkup(await buildAdminPage({ termError: true }));
    expect(html).toContain("Current term unavailable");
    expect(html).toContain("Reload dashboard");
    expect(html).not.toContain("AY 2026–2027");
  });

  it("invents no task from a schedule or from an officer row alone", async () => {
    // A same-day meeting and an officer with no intended access grant are both
    // real inputs that once produced a To-do row. The reader carries no
    // evidence for either, so neither may become work. Asserting on the
    // resulting items (rather than on a key literal no longer in the source)
    // keeps this load-bearing: re-adding either branch fails it.
    const markup = renderToStaticMarkup(
      await renderAdminPage({
        sections: ["dashboard", "officers", "meetings"],
        officers: [{ id: "O-1", name: "Mara Santos" }],
        meetings: [meeting({ date: manilaToday(), attendance: [] })],
      }),
    );
    // "Mara Santos" and the meeting title are deliberately NOT asserted
    // absent: both legitimately appear in Next meetings and the officers
    // region, which are not To do. Only the To-do row count is this test's
    // subject, and it fails the moment either branch is restored.
    // Neither the missing-email warning nor a task invented from the meeting
    // schedule may appear in To do. "Council meeting" is deliberately not
    // asserted absent: the meeting legitimately shows in Next meetings.
    expect(countAttentionRows(markup)).toBe(0);
    expect(markup).not.toContain("admin access");
  });

  it("keeps a schedule-only meeting out of To do", async () => {
    const markup = renderToStaticMarkup(
      await renderAdminPage({
        meetings: [meeting({ date: manilaToday(), attendance: [] })],
      }),
    );
    // The meeting never becomes a task, so the To-do region renders its empty
    // state rather than a row. Asserting the rendered row count (not a key
    // literal) keeps this honest if the branch is ever restored. The meeting
    // itself still appears in Next meetings, which is why only To-do is counted.
    expect(countAttentionRows(markup)).toBe(0);
  });

  it("uses a border token instead of a fourth shadow and a unitless line height", () => {
    const css = readFileSync("styles/admin-page-dashboard.css", "utf8");
    expect(css).not.toMatch(/box-shadow:\s*inset/);
    expect(css).not.toMatch(/line-height:\s*1\.43rem/);
  });
});
