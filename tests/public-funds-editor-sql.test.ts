import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

const directory = new URL("../supabase/migrations/", import.meta.url);
const target = "20261130000601_public_funds_editor.sql";
const signature =
  "public.admin_set_public_funds(text, timestamptz, bigint, bigint, bigint, bigint, text)";
const read = (name: string) => readFileSync(new URL(name, directory), "utf8");
const pgliteModule = process.env.CLEARANCE_PGLITE_MODULE;

it("declares a service-role-only atomic public funds write with a scoped version check", () => {
  const sql = read(target);
  expect(sql).toMatch(/security definer set search_path = ''/i);
  expect(sql).toMatch(/where id = p_term_id and council_id = 'fte-ssc' for update/i);
  expect(sql).toMatch(/p_expected_updated_at then\s+raise exception using errcode = 'PT409'/i);
  expect(sql).toContain(`revoke all on function ${signature}`);
  expect(sql).toContain(`grant execute on function ${signature}\n  to service_role;`);
});

it.skipIf(!pgliteModule)(
  "writes and audits only for the effective current term, rejects invalid and stale forms, and keeps draft funds private",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ pgliteModule!);
    const db = new PGlite();
    const select = "select public.admin_get_public_funds($1) as funds";
    const write = "select public.admin_set_public_funds($1, $2, $3, $4, $5, $6, $7) as funds";
    try {
      await db.exec(`
        create role anon;
        create role authenticated;
        create role service_role bypassrls;
        grant usage on schema public to anon, authenticated, service_role;
        create schema storage;
        create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
        create table storage.objects(id uuid primary key, bucket_id text, name text, created_at timestamptz default now());
      `);
      for (const name of readdirSync(directory)
        .filter((file) => file.endsWith(".sql"))
        .sort()) {
        await db.exec(read(name));
      }
      await db.exec(`
        insert into public.councils(id, name) values ('fte-ssc', 'FTE');
        insert into public.academic_terms(id, council_id, slug, academic_year, name, starts_on, ends_on, publication_status, opening_cents)
        select id, 'fte-ssc', id, '2026-2027', semester, today + start_offset, today + end_offset, status, opening
        from (values ('public-term', 'First Semester', 0, 1, 'published', 1000),
                     ('draft-term', 'Second Semester', 2, 3, 'draft', 800),
                     ('past-term', 'Midyear', -2, -1, 'published', 1200))
          as fixture(id, semester, start_offset, end_offset, status, opening)
        cross join (select (clock_timestamp() at time zone 'Asia/Manila')::date as today) as calendar;
        insert into public.term_funds(term_id, inflow_cents, committed_cents) values ('draft-term', 20, 30);
        insert into public.expenses(receipt, council_id, term_id, amount_cents, status) values
          ('published', 'fte-ssc', 'public-term', 500, 'Published'),
          ('unpublished', 'fte-ssc', 'public-term', 9000, 'Approved');
        set request.headers = '{"x-admin-actor":"finance-officer","x-request-id":"public-funds-write"}';
      `);
      for (const role of [
        "anon",
        "authenticated",
        "service_role",
        "fte_clearance_runtime",
        "fte_clearance_operator",
      ]) {
        const privileges = await db.query(
          "select has_function_privilege($1, $2, 'EXECUTE') as write, has_function_privilege($1, 'public.admin_get_public_funds(text)', 'EXECUTE') as read",
          [role, signature],
        );
        expect(privileges.rows).toEqual([
          { write: role === "service_role", read: role === "service_role" },
        ]);
      }
      await db.exec("set role service_role");
      const initial = (await db.query(select, ["public-term"])).rows[0].funds;
      const past = (await db.query(select, ["past-term"])).rows[0].funds;
      await expect(
        db.query(write, ["past-term", past.updatedAt, 2000, 0, 0, null, null]),
      ).rejects.toMatchObject({ code: "PT409", message: "public_funds_term_changed" });
      expect((await db.query(select, ["past-term"])).rows[0].funds).toEqual(past);
      expect(initial).toMatchObject({
        openingCents: 1000,
        inflowCents: 0,
        publishedSpentCents: 500,
      });
      for (const [opening, inflow, budget, spent, note, code] of [
        [-1, 100, 150, 600, "Valid", "22023"],
        [1500, 10_000_000_001, 150, 600, "Valid", "22023"],
        [1500, 100, 1.5, 600, "Valid", "22P02"],
        [1500, 100, 150, 600, null, "22023"],
        [1500, 100, 150, 600, "x".repeat(201), "22023"],
        [1500, 100, 150, null, "Stray note", "22023"],
        [100, 0, 150, null, null, "22023"],
      ]) {
        await expect(
          db.query(write, ["public-term", initial.updatedAt, opening, inflow, budget, spent, note]),
        ).rejects.toMatchObject({ code });
      }
      expect((await db.query(select, ["public-term"])).rows[0].funds).toEqual(initial);
      const manual = (
        await db.query(write, [
          "public-term",
          initial.updatedAt,
          1500,
          100,
          150,
          600,
          "Audited adjustment",
        ])
      ).rows[0].funds;
      expect(manual).toMatchObject({
        openingCents: 1500,
        inflowCents: 100,
        committedCents: 150,
        publishedSpentCents: 500,
        spentOverrideCents: 600,
        spentNote: "Audited adjustment",
      });
      expect(manual.updatedAt).not.toBe(initial.updatedAt);
      await expect(
        db.query(write, ["public-term", initial.updatedAt, 2000, 0, 0, null, null]),
      ).rejects.toMatchObject({ code: "PT409" });
      expect((await db.query(select, ["public-term"])).rows[0].funds).toEqual(manual);
      const automatic = (
        await db.query(write, ["public-term", manual.updatedAt, 1500, 100, 150, null, null])
      ).rows[0].funds;
      expect(automatic).toMatchObject({
        spentOverrideCents: null,
        spentNote: null,
        publishedSpentCents: 500,
      });
      expect(
        (
          await db.query("select public.admin_manage_term('current', 'past-term', $1) as result", [
            past.updatedAt,
          ])
        ).rows[0].result,
      ).toMatchObject({ ok: true });
      // Promoting the other term supersedes the date fallback without touching this term.
      expect((await db.query(select, ["public-term"])).rows[0].funds).toEqual(automatic);
      await expect(
        db.query(write, ["public-term", automatic.updatedAt, 2000, 0, 0, null, null]),
      ).rejects.toMatchObject({ code: "PT409", message: "public_funds_term_changed" });
      expect((await db.query(select, ["public-term"])).rows[0].funds).toEqual(automatic);
      await db.exec("reset role; set role anon");
      expect(
        (await db.query("select term_id from public.term_funds order by term_id")).rows,
      ).toEqual([{ term_id: "public-term" }]);
      await db.exec("reset role");
      const audit = await db.query(`
        select actor, entity_id, "before", "after" from public.admin_audit_log
        where action = 'term_funds.update' and request_id = 'public-funds-write' order by occurred_at, id
      `);
      expect(audit.rows).toEqual([
        { actor: "finance-officer", entity_id: "public-term", before: initial, after: manual },
        { actor: "finance-officer", entity_id: "public-term", before: manual, after: automatic },
      ]);
    } finally {
      await db.close();
    }
  },
  30_000,
);
