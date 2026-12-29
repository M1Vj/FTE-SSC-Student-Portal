import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/permissions", () => ({
  requireAdminSection: async () => ({
    isSuperAdmin: false,
    sections: ["dashboard", "finances"],
    email: "termfix@example.test",
    displayName: "Term test",
  }),
}));

const datedId = "TERM-2026-2027-FIRST";
const flaggedId = "TERM-2025-2026-SECOND";
const opening = 900_000;
const ctx = { actor: "termfix@example.test", requestId: "termfix" };
const rows = [
  {
    id: datedId,
    academic_year: "2026-2027",
    name: "First Semester",
    starts_on: "2026-08-01",
    ends_on: "2026-12-31",
    publication_status: "published",
    is_current: false,
    opening_cents: 2_000_000,
  },
  {
    id: flaggedId,
    academic_year: "2025-2026",
    name: "Second Semester",
    starts_on: "2026-01-01",
    ends_on: "2026-05-31",
    publication_status: "published",
    is_current: true,
    opening_cents: opening,
  },
];

function expense(termId: string, amount: number, status = "Approved") {
  return {
    term_id: termId,
    receipt: "OR-2026-901",
    description: "Term-specific supplies",
    category: "Student support",
    transacted_on: "2026-10-01",
    posted_on: null,
    amount_cents: amount,
    status,
    void_reason: null,
    voided_at: null,
  };
}

function fakeRest(termRows = structuredClone(rows)) {
  const expenses = [expense(flaggedId, 12_300), expense(datedId, 77_700)];
  const calls: URL[] = [];
  const writes: { table: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      // Never let a test send a request to a hosted service.
      expect(url.origin).toBe("https://termfix.invalid");
      calls.push(url);
      let result: unknown[] = [];
      if (url.pathname.endsWith("/academic_terms")) {
        result = termRows.filter((row) => {
          const p = url.searchParams;
          return (
            (!p.has("id") || p.get("id") === `eq.${row.id}`) &&
            (!p.has("is_current") || row.is_current) &&
            (!p.has("publication_status") || row.publication_status === "published") &&
            (!p.has("starts_on") || row.starts_on <= "2026-10-04") &&
            (!p.has("ends_on") || row.ends_on >= "2026-10-04")
          );
        });
      } else if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        writes.push({ table: url.pathname.split("/").at(-1)!, body });
        result = [body];
      } else if (url.pathname.endsWith("/expenses")) {
        result = expenses
          .filter((row) => url.searchParams.get("term_id") === `eq.${row.term_id}`)
          .slice(Number(url.searchParams.get("offset") ?? 0));
      } else if (url.pathname.endsWith("/meetings")) {
        result = writes
          .filter(
            (write) =>
              write.table === "meetings" &&
              url.searchParams.get("term_id") === `eq.${write.body.term_id}`,
          )
          .map((write) => write.body);
      }
      return new Response(JSON.stringify(result), { status: 200 });
    }),
  );
  return { calls, termRows, writes };
}

async function liveStore() {
  const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
  return new SupabaseAdminStore("https://termfix.invalid", "synthetic-test-key");
}

describe("TERMFIX: flag-first current term", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-04T02:00:00Z"));
    Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.doUnmock("@/server/admin/get-store");
    Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  });

  it("uses the same flagged term for funds opening and expenses", async () => {
    const { calls } = fakeRest();
    const summary = await (await liveStore()).getFundsSummary();
    expect(summary).toMatchObject({ openingCents: opening, spentCents: 12_300 });
    expect(summary.availableCents).toBe(opening - 12_300);
    expect(calls.filter((url) => url.pathname.endsWith("/academic_terms"))).toHaveLength(1);
  });

  it("uses the requested term even when another is flagged and rejects missing or ambiguous IDs", async () => {
    const { termRows } = fakeRest();
    const store = await liveStore();
    expect(await store.getFundsSummary(datedId)).toMatchObject({
      openingCents: 2_000_000,
      spentCents: 77_700,
    });
    await expect(store.getFundsSummary("unknown")).rejects.toThrow("current academic term");
    termRows.push({ ...termRows[0]! });
    await expect(store.getFundsSummary(datedId)).rejects.toThrow("current academic term");
  });

  it("makes live and sandbox expense reads agree with their flagged current term", async () => {
    fakeRest();
    const live = await liveStore();
    const { SandboxAdminStore } = await import("@/server/admin/sandbox-store");
    const sandbox = new SandboxAdminStore();
    expect(
      (
        await sandbox.setCurrentTerm(flaggedId, {
          ...ctx,
          expectedUpdatedAt: (await sandbox.listTerms()).find((t) => t.id === flaggedId)?.updatedAt,
        })
      ).ok,
    ).toBe(true);
    expect(
      (
        await sandbox.createExpense(
          {
            receipt: "OR-2026-901",
            description: "Term-specific supplies",
            category: "Student support",
            transactedOn: "2026-10-01",
            amountCents: 12_300,
          },
          ctx,
        )
      ).ok,
    ).toBe(true);
    expect((await live.getCurrentTerm()).id).toBe((await sandbox.getCurrentTerm()).id);
    expect((await live.listExpenses()).map((row) => row.amountCents)).toEqual([12_300]);
    expect((await sandbox.listExpenses()).map((row) => row.amountCents)).toEqual([12_300]);
  });

  it("renders the dashboard Available balance from the flagged term", async () => {
    const { calls } = fakeRest();
    const store = await liveStore();
    vi.doMock("@/server/admin/get-store", () => ({ getAdminStore: () => store }));
    const { default: Dashboard } = await import("../app/(admin)/admin/page");
    const tree = await Dashboard();
    expect(
      calls.some(
        (url) =>
          url.pathname.endsWith("/academic_terms") &&
          url.searchParams.get("id") === `eq.${flaggedId}`,
      ),
    ).toBe(true);
    const serialized = JSON.stringify(tree);
    expect(serialized).toContain(`"balanceCents":${opening - 12_300}`);
    const markup = renderToStaticMarkup(tree);
    expect(markup).toContain("Available");
    expect(markup).toContain('<span class="dash-balance__amount">₱8,877.00</span>');
  });

  it("keeps the summary on one term if the flag changes during the expense request", async () => {
    const { termRows } = fakeRest();
    const fetchMock = vi.mocked(fetch);
    const original = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input, init) => {
      const result = await original(input, init);
      if (String(input).includes("/expenses?")) {
        termRows[0]!.is_current = true;
        termRows[1]!.is_current = false;
      }
      return result;
    });
    expect(await (await liveStore()).getFundsSummary()).toMatchObject({
      openingCents: opening,
      spentCents: 12_300,
    });
  });

  it("falls back to the published date window and ignores an unpublished flag", async () => {
    fakeRest(
      rows.map((row) => ({ ...row, publication_status: row.is_current ? "draft" : "published" })),
    );
    const store = await liveStore();
    expect((await store.getCurrentTerm()).id).toBe(datedId);
    expect(await store.getFundsSummary()).toMatchObject({
      openingCents: 2_000_000,
      spentCents: 77_700,
    });
  });

  it("fails closed when no published current term exists", async () => {
    fakeRest([]);
    await expect((await liveStore()).getFundsSummary()).rejects.toThrow("current academic term");
  });

  it("targets the flagged term for live project, record, meeting and expense writes", async () => {
    const { writes } = fakeRest();
    const store = await liveStore();
    const results = [
      await store.createProject(
        {
          name: "Flagged project",
          status: "Proposed",
          published: false,
          summary: "Term-specific project",
        },
        ctx,
      ),
      await store.createRecord(
        { title: "Flagged record", type: "Minutes", docDate: "2026-10-04" },
        ctx,
      ),
      await store.createMeeting(
        {
          title: "Flagged meeting",
          date: "2026-10-05",
          timeLabel: "",
          location: "",
          meetingType: "Regular",
        },
        ctx,
      ),
      await store.createExpense(
        {
          receipt: "OR-2026-902",
          description: "Flagged expense",
          category: "Student support",
          transactedOn: "2026-10-04",
          amountCents: 1_000,
        },
        ctx,
      ),
    ];
    expect(writes.map((write) => write.table)).toEqual([
      "projects",
      "official_records",
      "meetings",
      "expenses",
    ]);
    expect(writes.every((write) => write.body.term_id === flaggedId)).toBe(true);
    expect(results.every((result) => result.ok)).toBe(true);
  });

  it("isolates sandbox writes, balances and versions across term switches", async () => {
    const { SandboxAdminStore } = await import("@/server/admin/sandbox-store");
    const store = new SandboxAdminStore();
    const originalExpenses = await store.listExpenses();
    const originalProjects = await store.listProjects();
    const originalRecords = await store.listRecords();
    const originalMeetings = await store.listMeetings();
    const originalOfficers = await store.listOfficers();
    const messages = await store.listMessages();
    await store.saveAdminSettings({ allowCorrections: true }, ctx);
    expect(
      (
        await store.updateTerm(
          flaggedId,
          { openingCents: opening },
          {
            ...ctx,
            reason: "Term fixture opening funds",
            expectedUpdatedAt: (await store.listTerms()).find((t) => t.id === flaggedId)?.updatedAt,
          },
        )
      ).ok,
    ).toBe(true);
    expect(
      (
        await store.setCurrentTerm(flaggedId, {
          ...ctx,
          expectedUpdatedAt: (await store.listTerms()).find((t) => t.id === flaggedId)?.updatedAt,
        })
      ).ok,
    ).toBe(true);
    expect(await store.listExpenses()).toEqual([]);
    expect(await store.listProjects()).toEqual([]);
    expect(await store.listRecords()).toEqual([]);
    expect(await store.listMeetings()).toEqual([]);
    expect(await store.listOfficers()).toEqual([]);
    const receipt = originalExpenses[0]!.receipt;
    const created = await store.createExpense(
      {
        receipt,
        description: "Separate term expense",
        category: "Student support",
        transactedOn: "2026-10-04",
        amountCents: 1_000,
      },
      ctx,
    );
    expect(created.ok).toBe(true);
    expect(
      (
        await store.createProject(
          {
            name: "Separate project",
            status: "Proposed",
            published: false,
            summary: "Term-scoped",
          },
          ctx,
        )
      ).ok,
    ).toBe(true);
    expect(
      (
        await store.createRecord(
          { title: "Separate record", type: "Minutes", docDate: "2026-10-04" },
          ctx,
        )
      ).ok,
    ).toBe(true);
    expect(
      (
        await store.createMeeting(
          {
            title: "Separate meeting",
            date: "2026-10-05",
            timeLabel: "",
            location: "",
            meetingType: "Regular",
          },
          ctx,
        )
      ).ok,
    ).toBe(true);
    expect(await store.getFundsSummary()).toMatchObject({
      openingCents: opening,
      spentCents: 1_000,
    });
    const separateProjects = await store.listProjects();
    expect(originalProjects.some((project) => project.id === separateProjects[0]!.id)).toBe(false);
    expect(
      (
        await store.setCurrentTerm(datedId, {
          ...ctx,
          expectedUpdatedAt: (await store.listTerms()).find((t) => t.id === datedId)?.updatedAt,
        })
      ).ok,
    ).toBe(true);
    expect(await store.listExpenses()).toEqual(originalExpenses);
    expect(await store.listProjects()).toEqual(originalProjects);
    expect(await store.listRecords()).toEqual(originalRecords);
    expect(await store.listMeetings()).toEqual(originalMeetings);
    expect(await store.listOfficers()).toEqual(originalOfficers);
    expect(await store.listMessages()).toEqual(messages);
    expect(
      (
        await store.setCurrentTerm(flaggedId, {
          ...ctx,
          expectedUpdatedAt: (await store.listTerms()).find((t) => t.id === flaggedId)?.updatedAt,
        })
      ).ok,
    ).toBe(true);
    expect(await store.listProjects()).toEqual(separateProjects);
    expect((await store.listExpenses())[0]).toMatchObject(created.ok ? created.data : {});
  });
});
