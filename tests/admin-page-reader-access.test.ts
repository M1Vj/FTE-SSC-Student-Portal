import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminAccess } from "@/server/admin/permissions";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({
  access: {
    isSuperAdmin: false,
    sections: ["dashboard", "records"],
    email: "records@example.test",
    displayName: "Records officer",
  } as AdminAccess,
  store: {
    listRecords: vi.fn(async () => [
      {
        id: "REC-ALLOWED",
        title: "Record awaiting review",
        type: "Minutes",
        docDate: "2026-09-29",
        status: "Needs review",
      },
    ]),
    listMessages: vi.fn(async () => []),
    listProjects: vi.fn(async () => []),
    listExpenses: vi.fn(async () => []),
    listMeetings: vi.fn(async () => []),
    listAttendanceOptions: vi.fn(async () => []),
    getFundsSummary: vi.fn(async () => ({ availableCents: 999999 })),
    getCurrentTerm: vi.fn(async () => ({
      id: "term-1",
      academicYear: "2026-2027",
      semester: "First Semester",
      startsOn: "2026-08-01",
      endsOn: "2026-12-31",
    })),
    listAudit: vi.fn(async () => [
      {
        id: "allowed-audit",
        action: "record.create",
        entityType: "official_record",
        actor: "record-editor@example.test",
        entityId: "REC-ALLOWED",
        occurredAt: "2026-09-29T00:00:00Z",
        before: null,
        after: { title: "Minutes at creation" },
        reason: null,
        requestId: "allowed",
      },
      {
        id: "denied-audit",
        action: "account.invite",
        entityType: "account",
        actor: "private-account@example.test",
        entityId: "PRIVATE-ACCOUNT",
        occurredAt: "2026-09-29T00:00:01Z",
        before: null,
        after: null,
        reason: "Private account reason",
        requestId: "private",
      },
      {
        id: "meeting-audit",
        action: "meeting.create",
        entityType: "meeting",
        actor: "private-meeting@example.test",
        entityId: "PRIVATE-MEETING",
        occurredAt: "2026-09-29T00:00:02Z",
        before: null,
        after: null,
        reason: null,
        requestId: "meeting",
      },
    ]),
  },
}));
vi.mock("@/server/admin/permissions", () => ({ requireAdminSection: async () => state.access }));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: () => state.store }));

beforeEach(() => {
  vi.clearAllMocks();
  state.access.sections = ["dashboard", "records"];
});

describe("admin server page data boundaries", () => {
  it("characterizes the accepted 200-row activity-window limitation (#102)", async () => {
    const { default: page } = await import("../app/(admin)/admin/page");
    const template = (await state.store.listAudit())[0];
    state.store.listAudit.mockClear();
    const history = [
      ...Array.from({ length: 200 }, (_, i) => ({
        ...template,
        id: `project-${i}`,
        action: "project.create",
        entityType: "project",
      })),
      ...Array.from({ length: 50 }, (_, i) => ({ ...template, id: `record-${i}` })),
    ];
    state.store.listAudit.mockImplementationOnce(async () => history.slice(0, 200));
    const serialized = JSON.stringify(await page());
    expect(state.store.listAudit).toHaveBeenCalledExactlyOnceWith(200);
    expect(serialized).toContain('"rows":[],"all":[]');
    expect(serialized).not.toContain("record-0");
    expect(serialized).not.toContain("project-199");
  });

  it("passes only permitted section data and audit activity to Dashboard+Records browser props", async () => {
    const { default: page } = await import("../app/(admin)/admin/page");
    const serialized = JSON.stringify(await page());
    expect(serialized).toContain("Record awaiting review");
    // The task uses today's title. The cross-term feed may only name this
    // record from its own audit snapshot, even if a current ID matches.
    expect(serialized).toContain("Someone added Minutes at creation");
    expect(serialized).not.toContain("Someone added Record awaiting review");
    expect(serialized).not.toContain("record-editor");
    expect(serialized).not.toContain("record-editor@example.test");
    expect(serialized).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
    for (const marker of [
      "PRIVATE-ACCOUNT",
      "Private account reason",
      "private-account@example.test",
      "PRIVATE-MEETING",
      "private-meeting@example.test",
    ]) {
      expect(serialized).not.toContain(marker);
    }
    expect(state.store.listRecords).toHaveBeenCalledExactlyOnceWith("term-1");
    for (const read of [
      state.store.listMessages,
      state.store.listProjects,
      state.store.listExpenses,
      state.store.listMeetings,
      state.store.getFundsSummary,
    ]) {
      expect(read).not.toHaveBeenCalled();
    }
  });

  it.each([
    ["finances", () => import("../app/(admin)/admin/finances/page")],
    ["meetings", () => import("../app/(admin)/admin/meetings/page")],
    ["messages", () => import("../app/(admin)/admin/messages/page")],
    ["projects", () => import("../app/(admin)/admin/projects/page")],
    ["records", () => import("../app/(admin)/admin/records/page")],
  ] as const)(
    "the %s page cannot bypass its reader when the resolved access lacks that section",
    async (_section, load) => {
      state.access.sections = ["dashboard"];
      const { default: page } = await load();
      // Exercise the reader's independent guard even if a page guard regresses.
      // Either the page throws `forbidden`, or it renders without ever
      // touching the store: both are refusals, and the load-bearing assertion
      // is that no read happened.
      const outcome: unknown = await Promise.resolve(page()).then(
        () => null,
        (error: unknown) => error,
      );
      if (outcome) expect(outcome).toMatchObject({ code: "forbidden" });
      for (const read of Object.values(state.store)) expect(read).not.toHaveBeenCalled();
    },
  );
});
