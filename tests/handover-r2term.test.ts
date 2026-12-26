import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SupabaseAdminStore } from "@/server/admin/supabase-store";

vi.mock("server-only", () => ({}));
afterEach(() => {
  vi.unstubAllGlobals();
});

const ctx = { actor: "officer", requestId: "review", expectedTermId: "reviewed" };
const changed = { code: "PT409", message: "creation_term_changed" };
const cases = [
  {
    table: "expenses",
    create: (store: SupabaseAdminStore) =>
      store.createExpense(
        {
          receipt: "OR-2026-111",
          category: "Student support",
          description: "Paper supplies",
          amountCents: 1000,
          transactedOn: "2026-09-01",
        },
        ctx,
      ),
    insert: `insert into public.expenses(receipt,council_id,term_id,amount_cents,status)
             values ($1,'fte-ssc',$2,1000,'Approved')`,
    duplicate: /receipt number is already in use/i,
  },
  {
    table: "official_records",
    create: (store: SupabaseAdminStore) =>
      store.createRecord({ title: "Minutes", type: "Minutes", docDate: "2026-09-01" }, ctx),
    insert: `insert into public.official_records(id,council_id,term_id,title,status)
             values ($1,'fte-ssc',$2,'Minutes','Draft')`,
    duplicate: /ID is already in use/i,
  },
];

describe.each(cases)("$table create POST", ({ create, table, duplicate }) => {
  it("distinguishes a late rollover from a duplicate without retrying", async () => {
    const store = new SupabaseAdminStore("https://terms.invalid", "synthetic");
    const posts: [string, string | null][] = [];
    const readTerms: (string | null)[] = [];
    vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
      const url = new URL(input);
      const header = new Headers(init.headers).get("x-admin-current-term");
      if (init.method === "POST") {
        posts.push([url.pathname, header]);
        if (posts.length === 1) return Response.json(changed, { status: 409 });
        if (posts.length === 2) return Response.json({ code: "23505" }, { status: 409 });
        if (posts.length === 3)
          return Response.json({ code: "PT409", message: "other_conflict" }, { status: 409 });
        return Response.json([{ ...JSON.parse(String(init.body)), term_id: "other" }]);
      }
      readTerms.push(header);
      return Response.json(
        url.pathname.endsWith("/academic_terms")
          ? [
              {
                id: ctx.expectedTermId,
                is_current: true,
                publication_status: "published",
                starts_on: "2026-08-01",
                ends_on: "2026-12-31",
              },
            ]
          : [],
      );
    });
    await expect(create(store)).resolves.toMatchObject({
      ok: false,
      error: { code: "conflict", message: expect.stringMatching(/term.*reload/i) },
    });
    await expect(create(store)).resolves.toMatchObject({
      ok: false,
      error: { code: "conflict", message: expect.stringMatching(duplicate) },
    });
    for (const failure of ["unrelated conflict", "wrong returned term"]) {
      expect(await create(store), failure).toMatchObject({
        ok: false,
        error: { code: "upstream_error" },
      });
    }
    expect(posts).toEqual(Array(4).fill([`/rest/v1/${table}`, ctx.expectedTermId]));
    expect(readTerms.every((term) => term === null)).toBe(true);
  });
});

const directory = new URL("../supabase/migrations/", import.meta.url);
const migration = "20261224020000_guard_current_term_creates.sql";
const pgliteModule = process.env.CLEARANCE_PGLITE_MODULE;

it("takes the term lifecycle lock before resolving the Manila date", () => {
  const sql = readFileSync(new URL(migration, directory), "utf8");
  const lock = sql.indexOf("pg_advisory_xact_lock(hashtextextended('fte-ssc:terms', 0))");
  expect(lock).toBeGreaterThan(-1);
  expect(sql.indexOf("clock_timestamp() at time zone 'Asia/Manila'")).toBeGreaterThan(lock);
});

it.skipIf(!pgliteModule)(
  "refuses stale inserts after a term change and preserves historical data",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ pgliteModule!);
    const db = new PGlite();
    try {
      await db.exec(`
        create role anon; create role authenticated; create role service_role bypassrls;
        grant usage on schema public to anon, authenticated, service_role;
        create schema storage;
        create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
        create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());
      `);
      for (const name of readdirSync(directory)
        .filter((n) => n.endsWith(".sql") && n <= migration)
        .sort()) {
        await db.exec(readFileSync(new URL(name, directory), "utf8"));
      }
      const grants = await db.query(`
        select rolname from pg_roles where rolname in
          ('anon','authenticated','service_role','fte_clearance_runtime','fte_clearance_operator')
        and has_function_privilege(rolname,'public.guard_current_term_create()','EXECUTE')
      `);
      expect(grants.rows).toEqual([]);
      await db.exec(`
        insert into public.councils(id, name) values ('fte-ssc', 'FTE');
        insert into public.academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on,publication_status)
        select id,'fte-ssc',id,'2026-2027',semester,today + offset_days,today + offset_days + 1,'published'
        from (values ('reviewed','First Semester',0), ('next','Second Semester',2)) as terms(id,semester,offset_days)
        cross join (select (clock_timestamp() at time zone 'Asia/Manila')::date today) as calendar;
      `);
      const review = (term?: string) =>
        db.query("select set_config('request.headers', $1, false)", [
          JSON.stringify({
            "x-admin-actor": "officer",
            "x-request-id": "review",
            "x-admin-current-term": term,
          }),
        ]);
      await review("reviewed");
      for (const { insert } of cases) {
        await db.query(insert, ["before", "reviewed"]);
      }
      const rollover = await db.query(`select public.admin_manage_term('current','next',
        (select updated_at from public.academic_terms where id = 'next')) as result`);
      expect(rollover.rows[0].result.ok).toBe(true);
      const audit = async () =>
        (await db.query("select count(*) from public.admin_audit_log")).rows;
      const before = await audit();
      for (const { table, insert } of cases) {
        await expect(db.query(insert, ["late", "reviewed"])).rejects.toMatchObject(changed);
        await expect(db.query(insert, ["redirected", "next"])).rejects.toMatchObject(changed);
        expect((await db.query(`select term_id from public.${table}`)).rows).toEqual([
          { term_id: "reviewed" },
        ]);
      }
      expect(await audit()).toEqual(before);
      for (const { table, insert } of cases) {
        await review("next");
        await db.query(insert, ["after", "next"]);
        await expect(db.query(insert, ["after", "next"])).rejects.toMatchObject({ code: "23505" });
        await db.exec(`update public.${table} set file_path = null where term_id = 'reviewed'`);
        await review();
        await db.query(insert, ["restored", "reviewed"]);
        await db.exec("reset request.headers");
        await db.query(insert, ["imported", "reviewed"]);
      }
      await db.exec(
        "update public.academic_terms set is_current = false, publication_status = 'archived'",
      );
      await review("reviewed");
      for (const { insert } of cases) {
        await expect(db.query(insert, ["missing", "reviewed"])).rejects.toMatchObject(changed);
      }
    } finally {
      await db.close();
    }
  },
  30_000,
);
