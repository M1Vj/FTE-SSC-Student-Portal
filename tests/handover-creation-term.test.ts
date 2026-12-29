import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CURRENT_TERM_ID, HISTORICAL_TERM_ID } from "@/domain/public-board-fixture";
import { createExpenseAction } from "@/server/admin/actions/expenses";
import { createRecordAction } from "@/server/admin/actions/records";
import { SandboxAdminStore } from "@/server/admin/sandbox-store";
import { SupabaseAdminStore } from "@/server/admin/supabase-store";
import type { AdminStore } from "@/server/admin/store";

const ctx = { actor: "officer@example.test", requestId: "term-review" };
let store: AdminStore;
const refresh = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: () => store }));
vi.mock("@/server/admin/guard", () => ({
  guardMutation: async () => ({ ok: true, data: ctx }),
}));
vi.mock("@/server/admin/revalidate", () => ({ revalidateAfterAdminChange: refresh }));

const scenarios = [
  {
    table: "expenses",
    create: createExpenseAction,
    fields: {
      receipt: "OR-2026-978",
      description: "Paper supplies",
      category: "Student support",
      amount: "10.00",
      transactedOn: "2026-09-01",
    },
  },
  {
    table: "official_records",
    create: createRecordAction,
    fields: {
      creationKey: "83956b67-b7bd-4ec3-b7dc-22164ae60f2e",
      title: "Committee minutes",
      type: "Minutes",
      docDate: "2026-09-01",
    },
  },
] as const;

beforeEach(() => {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  Reflect.deleteProperty(globalThis, "__fteAdminSandboxVersions");
  store = new SandboxAdminStore();
  refresh.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  Reflect.deleteProperty(globalThis, "__fteAdminSandboxVersions");
});

function fakeTransport(current: string | null = CURRENT_TERM_ID) {
  store = new SupabaseAdminStore("https://terms.invalid", "synthetic");
  const posts: { table: string; term_id: string }[] = [];
  const reads: URL[] = [];
  vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    expect(url.origin).toBe("https://terms.invalid");
    const table = url.pathname.split("/").at(-1)!;
    if (init.method === "POST") {
      // Simulate a second rollover between the final read and processing the insert.
      current = HISTORICAL_TERM_ID;
      const row = JSON.parse(String(init.body));
      posts.push({ table, term_id: row.term_id });
      return Response.json([row]);
    }
    reads.push(url);
    return Response.json(
      table === "academic_terms" && current
        ? [
            {
              id: current,
              academic_year: "2026-2027",
              name: "First Semester",
              starts_on: "2026-08-01",
              ends_on: "2026-12-31",
              publication_status: "published",
              is_current: true,
              opening_cents: 0,
            },
          ]
        : [],
    );
  });
  return { posts, reads };
}

describe.each(scenarios)("$table creation", ({ create, fields, table }) => {
  function form(term?: string) {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    if (term !== undefined) data.set("expectedTermId", term);
    return data;
  }

  it("rejects missing, invalid and repeated review terms", async () => {
    const repeated = form(CURRENT_TERM_ID);
    repeated.append("expectedTermId", HISTORICAL_TERM_ID);
    for (const data of [form(), form(""), form("bad,term"), repeated]) {
      expect(await create(null, data)).toMatchObject({
        ok: false,
        error: { code: "invalid_input" },
      });
    }
    expect(refresh).not.toHaveBeenCalled();
  });

  it("preserves both sandbox ledgers and audit history after a rollover", async () => {
    const draft = form((await store.getCurrentTerm()).id);
    const next = (await store.listTerms()).find((term) => term.id === HISTORICAL_TERM_ID)!;
    expect(
      (await store.setCurrentTerm(next.id, { ...ctx, expectedUpdatedAt: next.updatedAt })).ok,
    ).toBe(true);
    const snapshot = () =>
      Promise.all([store.listExpenses(), store.listRecords(), store.listAudit(10)]);
    const before = await snapshot();
    expect(await create(null, draft)).toMatchObject({
      ok: false,
      error: { code: "conflict", message: expect.stringMatching(/term.*reload/i) },
    });
    expect(await snapshot()).toEqual(before);
    expect(refresh).not.toHaveBeenCalled();
    expect((await create(null, form(next.id))).ok).toBe(true);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("never writes when the current term is unavailable", async () => {
    const { posts } = fakeTransport(null);
    expect(await create(null, form(CURRENT_TERM_ID))).toMatchObject({
      ok: false,
      error: { code: "upstream_error" },
    });
    expect(posts).toEqual([]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("rejects a stale form before POST and pins a reviewed insert through a late rollover", async () => {
    const { posts } = fakeTransport();
    expect(await create(null, form(HISTORICAL_TERM_ID))).toMatchObject({
      ok: false,
      error: { code: "conflict", message: expect.stringMatching(/term.*reload/i) },
    });
    expect(posts).toEqual([]);
    expect(refresh).not.toHaveBeenCalled();
    expect((await create(null, form(CURRENT_TERM_ID))).ok).toBe(true);
    expect(posts).toEqual([{ table, term_id: CURRENT_TERM_ID }]);
    expect(refresh).toHaveBeenCalledOnce();
  });
});

it("loads the records for the requested term without resolving a new current term", async () => {
  const { reads } = fakeTransport();
  await store.listRecords(HISTORICAL_TERM_ID);
  expect(
    reads.map((url) => [url.pathname.split("/").at(-1), url.searchParams.get("term_id")]),
  ).toEqual([["official_records", "eq." + HISTORICAL_TERM_ID]]);
});

it("refuses a stale sandbox records read before stamping records under another term", async () => {
  const reviewed = await store.getCurrentTerm();
  const next = (await store.listTerms()).find((term) => term.id === HISTORICAL_TERM_ID)!;
  expect(
    (await store.setCurrentTerm(next.id, { ...ctx, expectedUpdatedAt: next.updatedAt })).ok,
  ).toBe(true);
  await expect(store.listRecords(reviewed.id)).rejects.toThrow(/term changed/i);
  expect(await store.listRecords(next.id)).toEqual([]);
});
