import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Database = {
  close(): Promise<void>;
  exec(sql: string): Promise<unknown>;
  query<T = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<{ rows: T[] }>;
};

const migrationDir = new URL("../supabase/migrations/", import.meta.url);
const contractMigration = "20261217123502_restrict_public_financial_amounts.sql";
const expectedContractSha256 = "6f2118bed220b99236bfc5e7967dd641406b9b56dae8c5e37d47a6c8dda1528f";
const pgliteModule = process.env.CLEARANCE_PGLITE_MODULE;

const apiRoles = ["anon", "authenticated"] as const;
const clearanceRoles = ["fte_clearance_runtime", "fte_clearance_operator"] as const;
const restrictedRoles = [...apiRoles, ...clearanceRoles] as const;
const allRoles = ["public", ...restrictedRoles, "service_role"] as const;

const tableColumnContract = {
  expenses: {
    metadata: [
      "category",
      "council_id",
      "created_at",
      "description",
      "file_path",
      "posted_on",
      "receipt",
      "status",
      "term_id",
      "transacted_on",
      "updated_at",
      "void_reason",
      "voided_at",
    ],
    restricted: ["amount_cents"],
  },
  projects: {
    metadata: [
      "card_meta_public",
      "council_id",
      "created_at",
      "details_public",
      "id",
      "name",
      "published",
      "slug",
      "status",
      "summary",
      "term_id",
      "updated_at",
    ],
    restricted: ["details"],
  },
  academic_terms: {
    metadata: [
      "academic_year",
      "council_id",
      "created_at",
      "ends_on",
      "id",
      "is_current",
      "label",
      "name",
      "publication_status",
      "slug",
      "starts_on",
      "updated_at",
    ],
    restricted: ["opening_cents"],
  },
  term_funds: {
    metadata: ["spent_note", "term_id", "updated_at"],
    restricted: ["committed_cents", "inflow_cents", "spent_override_cents"],
  },
} as const;

async function initSupabaseHarness(): Promise<Database> {
  const { PGlite } = await import(/* @vite-ignore */ pgliteModule!);
  const db: Database = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());
  `);
  return db;
}

function migrationsBefore(cutoff: string): string[] {
  return readdirSync(migrationDir)
    .filter((file) => file.endsWith(".sql") && file < cutoff)
    .sort();
}

async function asRole<T>(
  db: Database,
  role: (typeof restrictedRoles)[number] | "service_role",
  run: () => Promise<T>,
): Promise<T> {
  await db.exec(`set role ${role}`);
  try {
    return await run();
  } finally {
    await db.exec("reset role");
  }
}

describe("Finance Stage 3 contraction migration (20261217123502)", () => {
  it("matches the audited Stage 3 SQL contract byte-for-byte", () => {
    const raw = readFileSync(new URL(contractMigration, migrationDir));
    const digest = createHash("sha256").update(raw).digest("hex");
    expect(digest).toBe(expectedContractSha256);

    const sql = raw.toString("utf8").toLowerCase();
    expect(sql).toContain("begin;");
    expect(sql).toContain("commit;");
    expect(sql).toContain("notify pgrst, 'reload schema';");
    expect(sql).toContain(
      "revoke select on table public.expenses, public.projects, public.academic_terms, public.term_funds",
    );
    expect(sql).toContain("revoke all on function public.public_project_details(text)");
    expect(sql).toContain(
      "grant execute on function public.public_project_details(text) to service_role;",
    );
  });

  it.skipIf(!pgliteModule)(
    "fails closed atomically if Stage 1 public_project_details(text) has not been applied",
    async () => {
      const db = await initSupabaseHarness();
      try {
        for (const file of migrationsBefore("20261217123501")) {
          await db.exec(readFileSync(new URL(file, migrationDir), "utf8"));
        }
        const contractSql = readFileSync(new URL(contractMigration, migrationDir), "utf8");
        await expect(db.exec(contractSql)).rejects.toMatchObject({ code: "42883" });
        await db.exec("rollback;");

        // Failed transaction must roll back table grants cleanly.
        const { rows } = await db.query<{ allowed: boolean }>(
          "select has_table_privilege('anon', 'public.expenses', 'SELECT') as allowed",
        );
        expect(rows[0]?.allowed).toBe(true);
      } finally {
        await db.close();
      }
    },
    30_000,
  );

  it.skipIf(!pgliteModule)(
    "restricts all 6 financial columns and wildcards while keeping metadata and service_role access",
    async () => {
      const db = await initSupabaseHarness();
      try {
        for (const file of migrationsBefore(contractMigration)) {
          await db.exec(readFileSync(new URL(file, migrationDir), "utf8"));
        }

        // When running standalone before Wave 4 (20261217123501) is merged, provide the
        // Stage 1 function signature with overly broad grants so Stage 3 proves it tightens ACLs.
        const { rows: fnCheck } = await db.query<{ present: boolean }>(
          "select to_regprocedure('public.public_project_details(text)') is not null as present",
        );
        if (!fnCheck[0]?.present) {
          await db.exec(`
            create function public.public_project_details(p_term_key text)
            returns table (id text)
            language sql stable security definer set search_path = ''
            as $$ select p_term_key; $$;
            grant execute on function public.public_project_details(text)
              to anon, authenticated, fte_clearance_runtime, fte_clearance_operator, service_role;
          `);
        }

        await db.exec(readFileSync(new URL(contractMigration, migrationDir), "utf8"));

        // Verify catalog table/column/function privileges across every role.
        for (const [table, spec] of Object.entries(tableColumnContract)) {
          for (const role of allRoles) {
            const { rows } = await db.query<{ allowed: boolean }>(
              "select has_table_privilege($1, $2, 'SELECT') as allowed",
              [role, `public.${table}`],
            );
            expect(rows[0]?.allowed, `${role} table-level SELECT on ${table}`).toBe(
              role === "service_role",
            );
          }

          for (const column of spec.restricted) {
            for (const role of allRoles) {
              const { rows } = await db.query<{ allowed: boolean }>(
                "select has_column_privilege($1, $2, $3, 'SELECT') as allowed",
                [role, `public.${table}`, column],
              );
              expect(rows[0]?.allowed, `${role} SELECT on ${table}.${column}`).toBe(
                role === "service_role",
              );
            }
          }

          for (const role of apiRoles) {
            const { rows } = await db.query<{ column_name: string; allowed: boolean }>(
              `select attname::text as column_name,
                      has_column_privilege($1, attrelid, attname::text, 'SELECT') as allowed
               from pg_attribute
               where attrelid = to_regclass($2) and attnum > 0 and not attisdropped
               order by attname::text collate "C"`,
              [role, `public.${table}`],
            );
            expect(
              rows.filter((column) => column.allowed).map((column) => column.column_name),
              `${role} allowed metadata columns on ${table}`,
            ).toEqual([...spec.metadata]);
            expect(
              rows.filter((column) => !column.allowed).map((column) => column.column_name),
              `${role} restricted columns on ${table}`,
            ).toEqual([...spec.restricted]);
          }

          for (const role of clearanceRoles) {
            const { rows } = await db.query<{ any_allowed: boolean }>(
              "select has_any_column_privilege($1, $2, 'SELECT') as any_allowed",
              [role, `public.${table}`],
            );
            expect(rows[0]?.any_allowed, `${role} has no column SELECT on ${table}`).toBe(false);
          }
        }

        for (const role of allRoles) {
          const { rows } = await db.query<{ allowed: boolean }>(
            "select has_function_privilege($1, 'public.public_project_details(text)', 'EXECUTE') as allowed",
            [role],
          );
          expect(rows[0]?.allowed, `${role} EXECUTE on public_project_details`).toBe(
            role === "service_role",
          );
        }

        // Seed published, unpublished, draft, and foreign-council rows for runtime SQL probes.
        await db.exec(`
          insert into public.councils(id, name)
          values ('fte-ssc', 'FTE SSC'), ('other', 'Other Council');
          insert into public.academic_terms(
            id, council_id, slug, academic_year, name, starts_on, ends_on, publication_status, opening_cents
          )
          values
            ('term-pub', 'fte-ssc', 'pub', '2026-2027', 'First Semester', '2026-08-01', '2026-12-31', 'published', 10000),
            ('term-draft', 'fte-ssc', 'draft', '2026-2027', 'Second Semester', '2027-01-01', '2027-06-30', 'draft', 20000);
          insert into public.term_funds(term_id, inflow_cents, committed_cents, spent_override_cents, spent_note)
          values
            ('term-pub', 5000, 1000, 750, 'Audited'),
            ('term-draft', 9000, 2000, null, null);
          insert into public.projects(id, council_id, term_id, slug, name, status, published, details)
          values
            ('proj-pub', 'fte-ssc', 'term-pub', 'pub', 'Public Project', 'Completed', true, '{"budgetSpentCents":550}'::jsonb),
            ('proj-hidden', 'fte-ssc', 'term-pub', 'hidden', 'Hidden Project', 'Proposed', false, '{"budgetSpentCents":999}'::jsonb);
          insert into public.expenses(receipt, council_id, term_id, amount_cents, status, description)
          values
            ('EXP-PUB', 'fte-ssc', 'term-pub', 1500, 'Published', 'Published receipt'),
            ('EXP-APP', 'fte-ssc', 'term-pub', 2500, 'Approved', 'Approved receipt');
        `);

        // Runtime probes: anon and authenticated keep metadata reads under RLS, blocked on protected cols & wildcards.
        for (const role of apiRoles) {
          await asRole(db, role, async () => {
            for (const [table, spec] of Object.entries(tableColumnContract)) {
              const metadataSelect = `select ${spec.metadata.join(", ")} from public.${table}`;
              const { rows } = await db.query(metadataSelect);
              expect(rows.length, `${role} metadata read on ${table}`).toBe(1);

              await expect(
                db.query(`select * from public.${table}`),
                `${role} wildcard SELECT on ${table}`,
              ).rejects.toMatchObject({ code: "42501" });

              for (const column of spec.restricted) {
                await expect(
                  db.query(`select ${column} from public.${table}`),
                  `${role} restricted SELECT ${table}.${column}`,
                ).rejects.toMatchObject({ code: "42501" });
              }
            }
            await expect(
              db.query("select * from public.public_project_details('term-pub')"),
              `${role} EXECUTE public_project_details`,
            ).rejects.toMatchObject({ code: "42501" });
          });
        }

        // Runtime probes: clearance roles receive 42501 on all 6 protected columns, wildcards, and RPC.
        for (const role of clearanceRoles) {
          await asRole(db, role, async () => {
            for (const [table, spec] of Object.entries(tableColumnContract)) {
              await expect(
                db.query(`select * from public.${table}`),
                `${role} wildcard SELECT on ${table}`,
              ).rejects.toMatchObject({ code: "42501" });

              for (const column of spec.restricted) {
                await expect(
                  db.query(`select ${column} from public.${table}`),
                  `${role} restricted SELECT ${table}.${column}`,
                ).rejects.toMatchObject({ code: "42501" });
              }

              await expect(
                db.query(`select ${spec.metadata[0]} from public.${table}`),
                `${role} direct metadata SELECT on ${table}`,
              ).rejects.toMatchObject({ code: "42501" });
            }
            await expect(
              db.query("select * from public.public_project_details('term-pub')"),
              `${role} EXECUTE public_project_details`,
            ).rejects.toMatchObject({ code: "42501" });
          });
        }

        // Runtime probes: service_role retains full access to all columns, wildcards, and RPC.
        await asRole(db, "service_role", async () => {
          expect(
            (
              await db.query<{ receipt: string; amount_cents: number }>(
                "select receipt, amount_cents from public.expenses order by receipt",
              )
            ).rows,
          ).toEqual([
            { receipt: "EXP-APP", amount_cents: 2500 },
            { receipt: "EXP-PUB", amount_cents: 1500 },
          ]);
          expect(
            (await db.query("select * from public.expenses order by receipt")).rows,
          ).toHaveLength(2);
          expect(
            (
              await db.query<{ id: string; details: unknown }>(
                "select id, details from public.projects order by id",
              )
            ).rows,
          ).toEqual([
            { id: "proj-hidden", details: { budgetSpentCents: 999 } },
            { id: "proj-pub", details: { budgetSpentCents: 550 } },
          ]);
          expect(
            (
              await db.query<{ id: string; opening_cents: number }>(
                "select id, opening_cents from public.academic_terms order by id",
              )
            ).rows,
          ).toEqual([
            { id: "term-draft", opening_cents: 20000 },
            { id: "term-pub", opening_cents: 10000 },
          ]);
          expect(
            (
              await db.query<{
                term_id: string;
                inflow_cents: number;
                committed_cents: number;
                spent_override_cents: number | null;
              }>(
                "select term_id, inflow_cents, committed_cents, spent_override_cents from public.term_funds order by term_id",
              )
            ).rows,
          ).toEqual([
            {
              term_id: "term-draft",
              inflow_cents: 9000,
              committed_cents: 2000,
              spent_override_cents: null,
            },
            {
              term_id: "term-pub",
              inflow_cents: 5000,
              committed_cents: 1000,
              spent_override_cents: 750,
            },
          ]);
          expect(
            (await db.query("select * from public.public_project_details('term-pub')")).rows.length,
          ).toBeGreaterThanOrEqual(1);
        });
      } finally {
        await db.close();
      }
    },
    30_000,
  );
});
