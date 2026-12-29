import { readFileSync, readdirSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CURRENT_TERM_ID, HISTORICAL_TERM_ID } from "@/domain/public-board-fixture";
import { createExpenseAction, checkExpenseCreationAction } from "@/server/admin/actions/expenses";
import { createRecordAction, checkRecordCreationAction } from "@/server/admin/actions/records";
import { SandboxAdminStore } from "@/server/admin/sandbox-store";
import { SupabaseAdminStore } from "@/server/admin/supabase-store";
import type { AdminStore } from "@/server/admin/store";

const guard = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
let store: AdminStore;
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: () => store }));
vi.mock("@/server/admin/guard", () => ({ guardMutation: guard }));
vi.mock("@/server/admin/revalidate", () => ({ revalidateAfterAdminChange: refresh }));

const actor = "officer@example.test";
const key = "b746a087-7c69-4e9b-986b-4fa4d89b4ccf";
const receipt = "OR-2026-980";
const expense = {
  receipt,
  description: "Private purchase",
  category: "Operations",
  transactedOn: "2026-09-01",
  amount: "10",
};
function form(fields: Record<string, string>, term: string, creationKey = key) {
  const data = new FormData();
  for (const [name, value] of Object.entries({ ...fields, expectedTermId: term, creationKey }))
    data.set(name, value);
  return data;
}

beforeEach(() => {
  store = new SandboxAdminStore();
  guard.mockResolvedValue({ ok: true, data: { actor, requestId: "request" } });
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  Reflect.deleteProperty(globalThis, "__fteAdminSandboxVersions");
});

it("checks only the original actor's keyed expense without leaking details or switching terms", async () => {
  const check = () => checkExpenseCreationAction(key, CURRENT_TERM_ID);
  for (const bad of ["", receipt, "*"]) {
    expect(await checkExpenseCreationAction(bad, CURRENT_TERM_ID)).toMatchObject({
      error: { code: "invalid_input" },
    });
    expect(await createExpenseAction(null, form(expense, CURRENT_TERM_ID, bad))).toMatchObject({
      error: { code: "invalid_input" },
    });
  }
  expect(await checkExpenseCreationAction(key, "bad,term")).toMatchObject({
    error: { code: "invalid_input" },
  });
  expect(guard).not.toHaveBeenCalled();
  expect(await check()).toMatchObject({ ok: true, data: null });
  refresh.mockImplementationOnce(() => {
    throw new Error("reply lost");
  });
  await expect(createExpenseAction(null, form(expense, CURRENT_TERM_ID))).rejects.toThrow(
    "reply lost",
  );
  const next = (await store.listTerms()).find((row) => row.id === HISTORICAL_TERM_ID)!;
  expect(
    (
      await store.setCurrentTerm(next.id, {
        actor,
        requestId: "change",
        expectedUpdatedAt: next.updatedAt,
      })
    ).ok,
  ).toBe(true);
  guard.mockResolvedValueOnce({ ok: false, error: { code: "forbidden", message: "Denied" } });
  expect(await check()).toMatchObject({ error: { code: "forbidden" } });
  expect(guard).toHaveBeenLastCalledWith("admin-expenses");
  guard.mockResolvedValueOnce({ ok: true, data: { actor: "other@example.test" } });
  for (const result of [
    await check(),
    await checkExpenseCreationAction(key, next.id),
    await createExpenseAction(null, form(expense, next.id)),
  ]) {
    expect(result).toMatchObject({ error: { code: "conflict" } });
    expect(JSON.stringify(result)).not.toMatch(/OR-|purchase|@/);
  }
  expect(await check()).toEqual({ ok: true, mode: "sandbox", data: { receipt } });
  expect(await store.listExpenses()).toEqual([]);
  const audit = (await store.listAudit(10)).filter((entry) => entry.action === "expense.create");
  expect(audit).toHaveLength(1);
  expect(JSON.stringify(audit)).not.toContain(key);
  expect(refresh).toHaveBeenCalledOnce();
});

const pglite = process.env.CLEARANCE_PGLITE_MODULE;
it.skipIf(!pglite)(
  "checks both lost inserts against real audit snapshots after rollover without another write",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ pglite!);
    const db = new PGlite();
    try {
      const directory = new URL("../supabase/migrations/", import.meta.url);
      await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      grant usage on schema public to anon, authenticated, service_role;
      create schema storage;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());
    `);
      for (const name of readdirSync(directory)
        .filter((n) => n.endsWith(".sql"))
        .sort())
        await db.exec(readFileSync(new URL(name, directory), "utf8"));
      await db.exec(`
      insert into public.councils(id,name) values ('fte-ssc','FTE');
      insert into public.academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on,publication_status)
        select id,'fte-ssc',id,'2026-2027',semester,today+offset_days,today+offset_days+1,'published'
        from (values ('reviewed','First Semester',0),('next','Second Semester',2)) as terms(id,semester,offset_days)
        cross join (select (clock_timestamp() at time zone 'Asia/Manila')::date today) as calendar;
      set role service_role;
    `);
      const writes: string[] = [];
      const rows = async (sql: string, params: string[] = []) =>
        Response.json((await db.query(sql, params)).rows);
      // Only translate the DAL's exact reads and two INSERTs. Throw away both replies.
      vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
        const url = new URL(input);
        const table = url.pathname.split("/").at(-1);
        const eq = (name: string) => url.searchParams.get(name)?.replace(/^eq\./, "") ?? "";
        if (init.method === "GET") {
          if (table === "academic_terms")
            return rows(
              "select id,is_current,publication_status,starts_on::text,ends_on::text from academic_terms",
            );
          if (table === "admin_audit_log") {
            const filter = eq("entity_type") === "expenses" ? "request_id" : "entity_id";
            return rows(
              `select actor,request_id,entity_id,"after" from admin_audit_log where entity_type=$1 and action=$2 and ${filter}=$3`,
              [eq("entity_type"), eq("action"), eq(filter)],
            );
          }
          if (table === "official_records" || table === "expenses") {
            const column = table === "expenses" ? "receipt" : "id";
            const result = await db.query(
              `select to_jsonb(r) as item from ${table} r where term_id=$1 and ${column}=$2`,
              [eq("term_id"), eq(column)],
            );
            return Response.json(result.rows.map((row: { item: unknown }) => row.item));
          }
          return Response.json([]);
        }
        writes.push(String(table));
        const headers = new Headers(init.headers);
        await db.query("select set_config('request.headers',$1,false)", [
          JSON.stringify(Object.fromEntries(headers)),
        ]);
        const row = JSON.parse(String(init.body));
        if (table === "expenses")
          await db.query(
            "insert into expenses(receipt,council_id,term_id,amount_cents,description,category,transacted_on,status) values ($1,$2,$3,$4,$5,$6,$7,$8)",
            [
              row.receipt,
              row.council_id,
              row.term_id,
              row.amount_cents,
              row.description,
              row.category,
              row.transacted_on,
              row.status,
            ],
          );
        if (table === "official_records")
          await db.query(
            "insert into official_records(id,council_id,term_id,title,type,doc_date,status) values ($1,$2,$3,$4,$5,$6,$7)",
            [row.id, row.council_id, row.term_id, row.title, row.type, row.doc_date, row.status],
          );
        throw new Error("reply lost");
      });
      store = new SupabaseAdminStore("https://synthetic.invalid", "synthetic");
      const record = { title: "Council minutes", type: "Minutes", docDate: "2026-10-01" };
      const recordKey = crypto.randomUUID();
      const recordForm = (title = record.title) =>
        form({ ...record, title }, "reviewed", recordKey);
      expect(await createExpenseAction(null, form(expense, "reviewed"))).toMatchObject({
        error: { code: "upstream_error" },
      });
      expect(await createRecordAction(null, recordForm())).toMatchObject({
        error: { code: "upstream_error" },
      });
      const rollover = await db.query(
        "select public.admin_manage_term('current','next',(select updated_at from academic_terms where id='next')) as result",
      );
      expect(rollover.rows[0].result.ok).toBe(true);
      const counts = async () =>
        (
          await db.query(`select (select count(*)::int from expenses) expenses,
      (select count(*)::int from official_records) records,
      count(*) filter(where action='expenses.insert')::int expense_audits,
      count(*) filter(where action='official_records.insert')::int record_audits from admin_audit_log`)
        ).rows;
      const before = await counts();
      expect(before).toEqual([{ expenses: 1, records: 1, expense_audits: 1, record_audits: 1 }]);
      expect(await checkRecordCreationAction(recordForm("Council minute"))).toMatchObject({
        error: { code: "conflict" },
      });
      expect(await checkRecordCreationAction(recordForm())).toMatchObject({
        ok: true,
        data: record,
      });
      expect(await checkExpenseCreationAction(key, "reviewed")).toEqual({
        ok: true,
        mode: "live",
        data: { receipt },
      });
      expect(await checkExpenseCreationAction(key, "next")).toMatchObject({
        error: { code: "conflict" },
      });
      expect(await createExpenseAction(null, form(expense, "next"))).toMatchObject({
        error: { code: "conflict" },
      });
      guard.mockResolvedValueOnce({ ok: true, data: { actor: "different@example.test" } });
      expect(await checkExpenseCreationAction(key, "reviewed")).toMatchObject({
        error: { code: "conflict" },
      });
      expect(await counts()).toEqual(before);
      expect(writes).toEqual(["expenses", "official_records"]);
      expect(refresh).not.toHaveBeenCalled();
    } finally {
      await db.close();
    }
  },
  30000,
);
