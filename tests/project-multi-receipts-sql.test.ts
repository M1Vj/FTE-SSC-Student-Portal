import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

const directory = new URL("../supabase/migrations/", import.meta.url);
const migrationName = "20261130000201_project_multi_receipts.sql";
const migration = (name: string) => readFileSync(new URL(name, directory), "utf8");
const pgliteModule = process.env.CLEARANCE_PGLITE_MODULE;

it.skipIf(!pgliteModule)(
  "migrates legacy receipts and enforces same-term, exclusive, atomic receipt writes and deletes",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ pgliteModule!);
    const db = new PGlite();
    const write = (id: string, receipts: readonly string[], version = "2026-01-01T00:00:00Z") =>
      db.query(
        `select details, updated_at::text from public.admin_update_project(
          $1, 'term', $2::jsonb, $3::timestamptz
        )`,
        [id, { details: { linkedReceipts: receipts, budgetSpentCents: 999 } }, version],
      );
    const remove = (id: string) =>
      db.query(
        `select id from public.admin_delete_project(
          $1, 'term', (select updated_at from public.projects where id = $1),
          'actor', 'receipt-delete', 'Delete the test project'
        )`,
        [id],
      );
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
        .filter((file) => file.endsWith(".sql") && file < migrationName)
        .sort()) {
        await db.exec(migration(name));
      }
      await db.exec(`
        insert into public.councils(id, name) values ('fte-ssc', 'FTE');
        insert into public.academic_terms(id, council_id, slug, academic_year, name, starts_on, ends_on)
        values ('term', 'fte-ssc', 'term', '2026-2027', 'First Semester', '2026-08-01', '2026-12-31'),
               ('other', 'fte-ssc', 'other', '2026-2027', 'Second Semester', '2027-01-01', '2027-06-30');
        insert into public.expenses(receipt, term_id, council_id, amount_cents)
        values ('OR-2026-901', 'term', 'fte-ssc', 100),
               ('OR-2026-902', 'term', 'fte-ssc', 250),
               ('OR-2026-903', 'term', 'fte-ssc', 425),
               ('OR-2026-905', 'term', 'fte-ssc', 200),
               ('OR-2026-904', 'other', 'fte-ssc', 180);
        insert into public.projects(id, term_id, council_id, slug, name, status, published, details, updated_at)
        values ('target', 'term', 'fte-ssc', 'target', 'Target', 'Proposed', false, '{}', '2026-01-01'),
               ('claimed', 'term', 'fte-ssc', 'claimed', 'Other project', 'Proposed', false,
                '{"linkedReceipt":"OR-2026-905","budgetSpentCents":5,"description":"Keep this"}', '2026-01-01');
      `);
      await db.exec(migration(migrationName));
      expect((await db.query("select details from projects where id = 'claimed'")).rows).toEqual([
        {
          details: {
            linkedReceipts: ["OR-2026-905"],
            budgetSpentCents: 200,
            description: "Keep this",
          },
        },
      ]);
      await db.exec(`
        insert into public.projects(id, term_id, council_id, slug, name, status, published, details, updated_at)
        values ('legacy', 'term', 'fte-ssc', 'legacy', 'Legacy', 'Proposed', false,
                '{"linkedReceipt":"OR-NOT-FOUND"}', '2026-01-01');
      `);
      expect((await remove("legacy")).rows).toEqual([]);

      const invalid = [
        [["OR-2026-901", "OR-2026-901"], /once/],
        [["OR-2026-999"], /this term/],
        [["OR-2026-904"], /this term/],
        [Array.from({ length: 51 }, (_, index) => `R-${index}`), /up to 50/],
        [["OR-2026-905"], /Other project/],
      ] as const;
      await db.exec("set role service_role");
      for (const [ids, message] of invalid) {
        await expect(write("target", ids)).rejects.toMatchObject({
          code: "PT422",
          hint: "linkedReceipts",
          message,
        });
      }
      await db.exec("reset role");
      expect((await db.query("select details from projects where id = 'target'")).rows).toEqual([
        { details: {} },
      ]);

      const receipts = ["OR-2026-903", "OR-2026-901", "OR-2026-902"];
      const saved = await write("target", receipts);
      expect(saved.rows).toEqual([
        {
          details: { linkedReceipts: receipts, budgetSpentCents: 775 },
          updated_at: expect.any(String),
        },
      ]);
      expect((await remove("target")).rows).toEqual([]);
      expect((await write("target", [])).rows).toEqual([]);
      await db.exec(`update public.expenses set amount_cents = 900
        where term_id = 'term' and receipt = 'OR-2026-903'`);
      const repriced = (
        await db.query("select details, updated_at::text from projects where id = 'target'")
      ).rows;
      expect(repriced).toEqual([
        {
          details: { linkedReceipts: receipts, budgetSpentCents: 1250 },
          updated_at: expect.any(String),
        },
      ]);
      expect(repriced[0]).not.toHaveProperty(
        "updated_at",
        (saved.rows[0] as { updated_at: string }).updated_at,
      );
      const { updated_at } = repriced[0] as { updated_at: string };
      expect((await write("target", [], updated_at)).rows).toEqual([
        {
          details: { linkedReceipts: [], budgetSpentCents: 0 },
          updated_at: expect.any(String),
        },
      ]);
      expect((await remove("target")).rows).toEqual([{ id: "target" }]);
    } finally {
      await db.close();
    }
  },
  30_000,
);
