import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Database = {
  close(): Promise<void>;
  exec(sql: string): Promise<unknown>;
  query<T = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<{ rows: T[] }>;
};

const migrationDir = new URL("../supabase/migrations/", import.meta.url);
const contractMigration = "20261217123502_restrict_public_financial_amounts.sql";
const snapshotMigration = "20261218000001_public_funds_snapshot_service_role.sql";
const pgliteModule = process.env.CLEARANCE_PGLITE_MODULE;

const deniedRoles = [
  "anon",
  "authenticated",
  "fte_clearance_runtime",
  "fte_clearance_operator",
] as const;
const allRoles = ["public", ...deniedRoles, "service_role"] as const;

async function asRole<T>(
  db: Database,
  role: (typeof deniedRoles)[number] | "service_role",
  run: () => Promise<T>,
): Promise<T> {
  await db.exec(`set role ${role}`);
  try {
    return await run();
  } finally {
    await db.exec("reset role");
  }
}

describe("service-role-only public_funds_snapshot RPC (20261218000001)", () => {
  it("defines a schema-qualified SECURITY DEFINER RPC granted solely to service_role", () => {
    const sql = readFileSync(new URL(snapshotMigration, migrationDir), "utf8");
    expect(sql).toContain("language sql stable security definer set search_path = ''");
    expect(sql).toContain("pg_catalog.sum(e.amount_cents)");
    expect(sql).toContain("from public.academic_terms t");
    expect(sql).toContain("left join public.term_funds f on f.term_id = t.id");
    expect(sql).toContain("from public.expenses e");
    expect(sql).toContain("t.council_id = 'fte-ssc'");
    expect(sql).toContain("t.publication_status = 'published'");
    expect(sql).toMatch(
      /revoke all on function public\.public_funds_snapshot\(text\)\s+from public, anon, authenticated, service_role, fte_clearance_runtime, fte_clearance_operator;/i,
    );
    expect(sql).toContain(
      "grant execute on function public.public_funds_snapshot(text) to service_role;",
    );
    expect(sql).toContain("notify pgrst, 'reload schema';");
    expect(sql).not.toMatch(/security invoker|grant select|alter policy/i);
  });

  it.skipIf(!pgliteModule)(
    "runs cleanly for service_role after Finance Stage 3 while denying all non-service roles with 42501",
    async () => {
      const { PGlite } = await import(/* @vite-ignore */ pgliteModule!);
      const db: Database = new PGlite();
      const account = "select * from public.public_funds_snapshot($1)";
      const balance = (row: Record<string, unknown>) =>
        Number(row.opening_cents) +
        Number(row.inflow_cents) -
        Number(row.committed_cents) -
        Number(row.spent_override_cents ?? row.published_spent_cents);

      try {
        await db.exec(`
          create role anon; create role authenticated; create role service_role bypassrls;
          grant usage on schema public to anon, authenticated, service_role;
          create schema storage;
          create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
          create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());
        `);

        const files = readdirSync(migrationDir)
          .filter((file) => file.endsWith(".sql") && file <= snapshotMigration)
          .sort();
        expect(files).toContain(contractMigration);
        expect(files).toContain(snapshotMigration);

        for (const file of files) {
          if (file === contractMigration) {
            const { rows: fnCheck } = await db.query<{ present: boolean }>(
              "select to_regprocedure('public.public_project_details(text)') is not null as present",
            );
            if (!fnCheck[0]?.present) {
              await db.exec(`
                create function public.public_project_details(p_term_key text)
                returns table (id text)
                language sql stable security definer set search_path = ''
                as $$ select p_term_key; $$;
              `);
            }
          }
          await db.exec(readFileSync(new URL(file, migrationDir), "utf8"));
        }

        // Verify function security attributes and exact role allowlist.
        const { rows: procRows } = await db.query<{
          prosecdef: boolean;
          proconfig: string[] | null;
        }>(
          "select prosecdef, proconfig from pg_proc where oid = to_regprocedure('public.public_funds_snapshot(text)')",
        );
        expect(procRows).toEqual([{ prosecdef: true, proconfig: ['search_path=""'] }]);

        for (const role of allRoles) {
          const { rows } = await db.query<{ allowed: boolean }>(
            "select has_function_privilege($1, 'public.public_funds_snapshot(text)', 'EXECUTE') as allowed",
            [role],
          );
          expect(rows[0]?.allowed, `${role} EXECUTE on public_funds_snapshot`).toBe(
            role === "service_role",
          );
        }

        // Verify admin reader and Stage 3 column restrictions remain intact.
        expect(
          (
            await db.query<{ allowed: boolean }>(
              "select has_function_privilege('anon', 'public.admin_get_public_funds(text)', 'execute') as allowed",
            )
          ).rows,
        ).toEqual([{ allowed: false }]);
        for (const [table, column] of [
          ["public.expenses", "amount_cents"],
          ["public.academic_terms", "opening_cents"],
          ["public.term_funds", "inflow_cents"],
        ]) {
          expect(
            (
              await db.query<{ allowed: boolean }>(
                "select has_column_privilege('anon', $1, $2, 'SELECT') as allowed",
                [table, column],
              )
            ).rows,
            `Stage 3 restriction preserved on ${table}.${column}`,
          ).toEqual([{ allowed: false }]);
        }

        // Seed published, empty, draft, archived, and foreign-council terms + expenses.
        await db.exec(`
          insert into public.councils(id, name) values ('fte-ssc', 'FTE'), ('other', 'Other');
          insert into public.academic_terms(
            id, council_id, slug, academic_year, name, starts_on, ends_on, publication_status, opening_cents
          )
          values
            ('selected', 'fte-ssc', 'selected', '2026-2027', 'First Semester', '2026-08-01', '2026-12-31', 'published', 300),
            ('empty', 'fte-ssc', 'empty', '2026-2027', 'Second Semester', '2027-01-01', '2027-06-30', 'published', 800),
            ('draft', 'fte-ssc', 'draft', '2025-2026', 'First Semester', '2025-08-01', '2025-12-31', 'draft', 800),
            ('archived', 'fte-ssc', 'archived', '2025-2026', 'Second Semester', '2026-01-01', '2026-06-30', 'archived', 800),
            ('other', 'other', 'other', '2026-2027', 'First Semester', '2026-08-01', '2026-12-31', 'published', 800);
          insert into public.term_funds(term_id, inflow_cents, committed_cents)
          values ('selected', 100, 100), ('draft', 10, 11), ('archived', 10, 11), ('other', 10, 11);
          insert into public.expenses(receipt, council_id, term_id, amount_cents, status) values
            ('FINANCE-TEST-SNAPSHOT', 'fte-ssc', 'selected', 100, 'Published'),
            ('approved', 'fte-ssc', 'selected', 10000, 'Approved'),
            ('voided', 'fte-ssc', 'selected', 5000, 'Voided'),
            ('private', 'fte-ssc', 'draft', 9000, 'Published'),
            ('old', 'fte-ssc', 'archived', 9000, 'Published'),
            ('other', 'other', 'other', 9000, 'Published');
        `);

        // Runtime denial: anon, authenticated, fte_clearance_runtime, fte_clearance_operator all get 42501.
        for (const role of deniedRoles) {
          await asRole(db, role, async () => {
            await expect(
              db.query(account, ["selected"]),
              `${role} direct call to public_funds_snapshot`,
            ).rejects.toMatchObject({ code: "42501" });
          });
        }

        // Runtime execution: service_role reads consistent published ledger snapshots and zero hidden rows.
        const initial = await asRole(db, "service_role", async () => {
          const rows = (await db.query(account, ["selected"])).rows;
          expect(rows).toHaveLength(1);
          const row = rows[0]!;
          expect(Number(row.published_spent_cents), "excludes Approved and Voided").toBe(100);
          expect(balance(row), "initial coherent balance").toBe(200);

          const emptyRows = (await db.query(account, ["empty"])).rows;
          expect(
            emptyRows.map((x) => [
              x.opening_cents,
              x.inflow_cents,
              x.committed_cents,
              Number(x.published_spent_cents),
            ]),
            "missing ledger distinct from known zero spend",
          ).toEqual([[null, null, null, 0]]);

          for (const hiddenKey of ["unknown", "draft", "archived", "other"]) {
            expect(
              (await db.query(account, [hiddenKey])).rows,
              `${hiddenKey} hidden outside published FTE scope`,
            ).toEqual([]);
          }
          return row;
        });

        // Atomic ledger + expense update yields fresh consistent balance without crossed skew.
        await db.exec(`
          begin;
          update public.expenses set amount_cents = 130 where receipt = 'FINANCE-TEST-SNAPSHOT';
          update public.term_funds set committed_cents = 70 where term_id = 'selected';
          commit;
        `);
        const updated = await asRole(
          db,
          "service_role",
          async () => (await db.query(account, ["selected"])).rows[0]!,
        );
        expect(balance(updated), "updated complete balance").toBe(200);
        expect(
          [
            balance({ ...initial, published_spent_cents: updated.published_spent_cents }),
            balance({ ...updated, published_spent_cents: initial.published_spent_cents }),
          ],
          "crossed two-request states would have produced impossible values",
        ).toEqual([170, 230]);

        // Manual zero override and note remain exact.
        await db.exec(
          "update public.term_funds set spent_override_cents = 0, spent_note = 'Audited zero' where term_id = 'selected';",
        );
        const overridden = await asRole(
          db,
          "service_role",
          async () => (await db.query(account, ["selected"])).rows[0]!,
        );
        expect([
          Number(overridden.spent_override_cents),
          overridden.spent_note,
          Number(overridden.published_spent_cents),
          balance(overridden),
        ]).toEqual([0, "Audited zero", 130, 330]);

        // Sums beyond PostgREST's 1000-row default page size in one snapshot.
        await db.exec(`
          insert into public.expenses(receipt, council_id, term_id, amount_cents, status)
          select 'extra-' || i, 'fte-ssc', 'selected', 1, 'Published'
          from generate_series(1, 1001) i;
        `);
        const paged = await asRole(
          db,
          "service_role",
          async () => (await db.query(account, ["selected"])).rows[0]!,
        );
        expect(Number(paged.published_spent_cents)).toBe(1131);
      } finally {
        await db.close();
      }
    },
    30_000,
  );
});
