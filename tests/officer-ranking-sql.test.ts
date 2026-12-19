import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

const directory = new URL("../supabase/migrations/", import.meta.url);
const rankingMigration = "20261130000001_officer_ranking.sql";
const migration = (name: string) => readFileSync(new URL(name, directory), "utf8");
const signature = "public.admin_reorder_officers(text, text[], text[])";
const pgliteModule = process.env.CLEARANCE_PGLITE_MODULE;

it("declares a term-scoped, conditional rank update executable by service_role only", () => {
  const sql = migration(rankingMigration);
  expect(sql).toMatch(/security definer\s+set search_path = ''/i);
  expect(sql).toMatch(/where o.term_id = p_term_id\s+order by o.id\s+for update/i);
  expect(sql).toMatch(/array_agg\(locked.id order by locked.sort_order, locked.name, locked.id\)/i);
  expect(sql).toMatch(/current_ids is distinct from p_expected_ids[\s\S]*?'PT409'/);
  expect(sql).toMatch(/count\(distinct id\)[\s\S]*?p_ordered_ids <@ current_ids[\s\S]*?'PT400'/);
  expect(sql).toMatch(
    /with ordinality[\s\S]*?o.sort_order is distinct from ranked.ordinality::integer/i,
  );
  expect(sql).toContain(
    `revoke all on function ${signature}\n  from public, anon, authenticated, service_role;`,
  );
  expect(sql).toContain(`grant execute on function ${signature}\n  to service_role;`);
});

it.skipIf(!pgliteModule)(
  "saves and audits only changed ranks, refuses stale and malformed writes, and limits execution",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ pgliteModule!);
    const db = new PGlite();
    const write =
      "select id, sort_order from public.admin_reorder_officers('term', $1::text[], $2::text[])";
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
        .filter((file) => file.endsWith(".sql") && file <= rankingMigration)
        .sort()) {
        await db.exec(migration(name));
      }
      await db.exec(migration(rankingMigration));
      await db.exec(`
        insert into public.councils(id, name) values ('fte-ssc', 'FTE');
        insert into public.academic_terms(id, council_id, slug, academic_year, name, starts_on, ends_on)
        values ('term', 'fte-ssc', 'term', '2026-2027', 'First Semester', '2026-08-01', '2026-12-31'),
               ('other', 'fte-ssc', 'other', '2026-2027', 'Second Semester', '2027-01-01', '2027-06-30');
        insert into public.officers(id, council_id, term_id, name, sort_order, updated_at)
        values ('A', 'fte-ssc', 'term', 'A', 1, '2026-01-01'),
               ('B', 'fte-ssc', 'term', 'B', 2, '2026-01-01'),
               ('C', 'fte-ssc', 'term', 'C', 3, '2026-01-01'),
               ('D', 'fte-ssc', 'term', 'D', 4, '2026-01-01'),
               ('C', 'fte-ssc', 'other', 'C', 12, '2026-01-01');
        set request.headers = '{"x-admin-actor":"rank-test","x-request-id":"ranking-write"}';
      `);
      for (const role of ["anon", "authenticated", "service_role"]) {
        const { rows } = await db.query(
          "select has_function_privilege($1, $2, 'EXECUTE') as allowed",
          [role, signature],
        );
        expect(rows).toEqual([{ allowed: role === "service_role" }]);
      }
      await db.exec("set role service_role");
      const expected = ["A", "B", "C", "D"];
      const ordered = ["C", "A", "B", "D"];
      const result = await db.query(write, [expected, ordered]);
      expect(result.rows).toEqual(ordered.map((id, index) => ({ id, sort_order: index + 1 })));
      await expect(db.query(write, [expected, [...expected].reverse()])).rejects.toMatchObject({
        code: "PT409",
      });
      for (const invalid of [
        [],
        ["C", "A", "B"],
        ["C", "A", "B", "B"],
        ["C", "A", "B", "E"],
        ["C", null, "B", "D"],
      ]) {
        await expect(db.query(write, [ordered, invalid])).rejects.toMatchObject({ code: "PT400" });
      }
      expect((await db.query(write, [ordered, ordered])).rows).toEqual(result.rows);
      await db.exec("reset role");
      expect(
        (
          await db.query(`
        select entity_id, actor from public.admin_audit_log
        where request_id = 'ranking-write' and action = 'officers.update'
        order by entity_id
      `)
        ).rows,
      ).toEqual(["A", "B", "C"].map((entity_id) => ({ entity_id, actor: "rank-test" })));
      expect(
        (
          await db.query(`
        select id, sort_order, updated_at > '2026-01-01' as touched from public.officers
        order by term_id desc, sort_order
      `)
        ).rows,
      ).toEqual([
        ...ordered.map((id, index) => ({ id, sort_order: index + 1, touched: id !== "D" })),
        { id: "C", sort_order: 12, touched: false },
      ]);
    } finally {
      await db.close();
    }
  },
  30_000,
);
