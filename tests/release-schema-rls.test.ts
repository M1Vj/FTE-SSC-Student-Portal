import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

type Database = {
  close(): Promise<void>;
  exec(sql: string): Promise<unknown>;
  query<T>(sql: string, values?: unknown[]): Promise<{ rows: T[] }>;
};

const root = new URL("../", import.meta.url);
const apiRoles = ["anon", "authenticated"] as const;
const rpcRoles = [
  ...apiRoles,
  "service_role",
  "fte_clearance_runtime",
  "fte_clearance_operator",
] as const;
const privateTables = [
  "public.council_payment_submissions",
  "public.event_attendance_excuses",
  "public.clearance_initialization_receipts",
  "public.clearance_roster_import_receipts",
] as const;
const tablePrivileges = [
  "SELECT",
  "INSERT",
  "UPDATE",
  "DELETE",
  "TRUNCATE",
  "REFERENCES",
  "TRIGGER",
] as const;
const publicTable = "public.projects";
const publicProjectMetadataColumns = [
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
] as const;
const privateProjectColumns = ["details"] as const;
const restrictedColumns = {
  expenses: ["amount_cents"],
  projects: ["details"],
  academic_terms: ["opening_cents"],
  term_funds: ["inflow_cents", "committed_cents", "spent_override_cents"],
} as const;
const restrictedFinancialTables = [
  "public.expenses",
  "public.projects",
  "public.academic_terms",
  "public.term_funds",
] as const;
const restrictedRpcs = [
  { object: "public.council_payment_submit(jsonb,text)", allowed: ["service_role"] },
  { object: "public.mutate_event_excuse(text,text,jsonb,text)", allowed: ["service_role"] },
  {
    object: "public.clearance_initialize(text,text,text,text,jsonb,boolean)",
    allowed: ["fte_clearance_operator"],
  },
  {
    object: "public.clearance_apply_roster_plan(text,text,text,uuid,text)",
    allowed: ["fte_clearance_operator"],
  },
] as const;
const publicProjectDetailsRpc = {
  object: "public.public_project_details(text)",
  allowed: ["service_role"],
} as const;
const publicFundsSnapshotRpc = {
  object: "public.public_funds_snapshot(text)",
  allowed: ["service_role"],
} as const;
const checkedRpcs: readonly {
  object: string;
  allowed: readonly (typeof rpcRoles)[number][];
}[] = [...restrictedRpcs, publicProjectDetailsRpc, publicFundsSnapshotRpc];
const privilegeMatrix: readonly {
  object: string;
  role: (typeof rpcRoles)[number];
  privilege: (typeof tablePrivileges)[number] | "EXECUTE";
  expected: boolean;
  columnExpected?: boolean;
}[] = [
  ...privateTables.flatMap((object) =>
    apiRoles.flatMap((role) =>
      tablePrivileges.map((privilege) => ({
        object,
        role,
        privilege,
        expected: false,
        columnExpected: false,
      })),
    ),
  ),
  ...restrictedFinancialTables.flatMap((object) =>
    apiRoles.flatMap((role) =>
      tablePrivileges.map((privilege) => ({
        object,
        role,
        privilege,
        expected: false,
        columnExpected: privilege === "SELECT",
      })),
    ),
  ),
  ...checkedRpcs.flatMap(({ object, allowed }) =>
    rpcRoles.map((role) => ({
      object,
      role,
      privilege: "EXECUTE" as const,
      expected: allowed.includes(role),
    })),
  ),
];

async function asRole<T>(db: Database, role: (typeof rpcRoles)[number], check: () => Promise<T>) {
  await db.exec(`set role ${role}`);
  try {
    return await check();
  } finally {
    await db.exec("reset role");
  }
}

it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "enforces release-schema table privileges, RLS visibility and restricted RPC allowlists",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ process.env.CLEARANCE_PGLITE_MODULE!);
    const db: Database = new PGlite();
    try {
      // Minimal Supabase prerequisites for migration replay. Storage behavior is outside this fixture.
      await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      grant usage on schema public to anon, authenticated, service_role;
      create schema storage;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());
    `);
      const migrationDir = new URL("supabase/migrations/", root);
      const migrations = readdirSync(migrationDir)
        .filter((name) => name.endsWith(".sql"))
        .sort();
      expect(migrations.length, "SQL migrations").toBeGreaterThan(0);
      for (const file of migrations)
        await db.exec(readFileSync(new URL(file, migrationDir), "utf8"));

      for (const [table, columns] of Object.entries(restrictedColumns)) {
        for (const role of apiRoles) {
          const { rows } = await db.query<{ allowed: boolean }>(
            "select has_table_privilege($1, $2, 'SELECT') as allowed",
            [role, `public.${table}`],
          );
          expect(rows[0]?.allowed, `${role} table-level SELECT on ${table}`).toBe(false);
        }
        for (const column of columns) {
          for (const role of rpcRoles) {
            const { rows } = await db.query<{ allowed: boolean }>(
              "select has_column_privilege($1, $2, $3, 'SELECT') as allowed",
              [role, `public.${table}`, column],
            );
            expect(rows[0]?.allowed, `${role} SELECT on ${table}.${column}`).toBe(
              role === "service_role",
            );
          }
        }
      }

      for (const object of [...privateTables, ...restrictedFinancialTables]) {
        const {
          rows: [table],
        } = await db.query<{ relrowsecurity: boolean }>(
          "select relrowsecurity from pg_class where oid = to_regclass($1) and relkind in ('r', 'p')",
          [object],
        );
        expect(table, `missing table ${object}`).toBeDefined();
        expect(table?.relrowsecurity, `RLS enabled on ${object}`).toBe(true);
      }
      for (const { object } of checkedRpcs) {
        const { rows } = await db.query<{ present: boolean }>(
          "select to_regprocedure($1) is not null as present",
          [object],
        );
        expect(rows[0]?.present, `missing routine ${object}`).toBe(true);
      }

      for (const { object, role, privilege, expected, columnExpected } of privilegeMatrix) {
        const { rows } = await db.query<{ allowed: boolean; column_allowed?: boolean }>(
          privilege === "EXECUTE"
            ? "select has_function_privilege($1, to_regprocedure($2), $3) as allowed"
            : `select has_table_privilege($1, to_regclass($2), $3) as allowed, case
               when $3 in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES')
               then has_any_column_privilege($1, to_regclass($2), $3)
               else false end as column_allowed`,
          [role, object, privilege],
        );
        expect(rows[0]?.allowed, `${role} ${privilege} on ${object}`).toBe(expected);
        if (columnExpected !== undefined) {
          expect(rows[0]?.column_allowed ?? false, `${role} column ${privilege} on ${object}`).toBe(
            columnExpected,
          );
        }
      }

      for (const rpc of [publicProjectDetailsRpc, publicFundsSnapshotRpc]) {
        const { rows: publicExecRows } = await db.query<{ allowed: boolean }>(
          "select has_function_privilege('public', to_regprocedure($1), 'EXECUTE') as allowed",
          [rpc.object],
        );
        expect(publicExecRows[0]?.allowed, `public EXECUTE on ${rpc.object}`).toBe(false);
      }

      for (const role of apiRoles) {
        const { rows } = await db.query<{ column_name: string; allowed: boolean }>(
          `select attname::text as column_name,
                  has_column_privilege($1, attrelid, attname::text, 'SELECT') as allowed
           from pg_attribute
           where attrelid = to_regclass($2) and attnum > 0 and not attisdropped
           order by attname::text collate "C"`,
          [role, publicTable],
        );
        expect(
          rows.filter((column) => column.allowed).map((column) => column.column_name),
          `${role} selectable columns on ${publicTable}`,
        ).toEqual([...publicProjectMetadataColumns]);
        expect(
          rows.filter((column) => !column.allowed).map((column) => column.column_name),
          `${role} restricted columns on ${publicTable}`,
        ).toEqual([...privateProjectColumns]);
      }

      await db.exec(`
      insert into public.councils(id, name)
      values ('rls-test', 'Synthetic RLS council'),
             ('rls-other', 'Other synthetic council');
      insert into public.academic_terms(id, council_id, slug, academic_year, name, starts_on, ends_on, publication_status, opening_cents)
      values ('rls-published', 'rls-test', 'published', '2026-2027', 'First Semester', '2026-08-01', '2026-12-31', 'published', 10000),
             ('rls-draft', 'rls-test', 'draft', '2026-2027', 'Second Semester', '2027-01-01', '2027-06-01', 'draft', 20000),
             ('rls-other-published', 'rls-other', 'other-published', '2026-2027', 'First Semester', '2026-08-01', '2026-12-31', 'published', 30000);
      insert into public.term_funds(term_id, inflow_cents, committed_cents, spent_override_cents)
      values ('rls-published', 5000, 1000, null),
             ('rls-draft', 6000, 2000, null);
      insert into public.expenses(receipt, council_id, term_id, amount_cents, status)
      values ('RLS-PUBLISHED', 'rls-test', 'rls-published', 150, 'Published'),
             ('RLS-APPROVED', 'rls-test', 'rls-published', 400, 'Approved'),
             ('visible-expense', 'rls-test', 'rls-published', 91234, 'Published'),
             ('unpublished-expense', 'rls-test', 'rls-published', 200, 'Approved'),
             ('draft-term-expense', 'rls-test', 'rls-draft', 300, 'Published'),
             ('OTHER-EXPENSE', 'rls-other', 'rls-other-published', 777, 'Published');
      insert into public.projects(id, council_id, term_id, slug, name, status, published, details, details_public, card_meta_public)
      values ('rls-visible', 'rls-test', 'rls-published', 'visible', 'Visible project', 'Completed', true, '{"description":"Public overview","linkedReceipts":["RLS-APPROVED","RLS-PUBLISHED"],"budgetSpentCents":550}', null, null),
             ('rls-card-only', 'rls-test', 'rls-published', 'card-only', 'Card-only project', 'Ongoing', true, '{"sdgs":[4],"owner":"Finance","timeline":"2026","description":"Hidden card story","linkedReceipts":["RLS-APPROVED","RLS-PUBLISHED"],"budgetSpentCents":550}', false, true),
             ('rls-unpublished', 'rls-test', 'rls-published', 'unpublished', 'Unpublished project', 'Proposed', false, '{"description":"Private draft"}', null, null),
             ('rls-draft-project', 'rls-test', 'rls-draft', 'draft', 'Draft term project', 'Proposed', true, '{"description":"Draft term"}', null, null),
             ('rls-other-project', 'rls-other', 'rls-other-published', 'other', 'Other council project', 'Completed', true, '{"description":"Other council"}', true, true);
    `);
      const readProjects = () =>
        db.query("select id from public.projects where council_id = 'rls-test' order by id");
      expect((await readProjects()).rows).toEqual([
        { id: "rls-card-only" },
        { id: "rls-draft-project" },
        { id: "rls-unpublished" },
        { id: "rls-visible" },
      ]);
      for (const role of rpcRoles.filter((entry) => entry !== "service_role")) {
        await asRole(db, role, async () => {
          await expect(
            db.query("select * from public.public_project_details('rls-published')"),
            `${role} execute of public.public_project_details`,
          ).rejects.toMatchObject({ code: "42501" });
          await expect(
            db.query("select * from public.public_funds_snapshot('rls-published')"),
            `${role} execute of public.public_funds_snapshot`,
          ).rejects.toMatchObject({ code: "42501" });
        });
      }
      for (const role of apiRoles) {
        await asRole(db, role, async () => {
          for (const object of privateTables) {
            await expect(
              db.query(`select * from ${object}`),
              `${role} direct read of ${object}`,
            ).rejects.toMatchObject({
              code: "42501",
              message: `permission denied for table ${object.split(".")[1]}`,
            });
          }
          await expect(
            db.query("select details from public.projects"),
            `${role} raw details column read of ${publicTable}`,
          ).rejects.toMatchObject({
            code: "42501",
            message: "permission denied for table projects",
          });
          await expect(
            db.query("select * from public.projects"),
            `${role} table-wide read of ${publicTable}`,
          ).rejects.toMatchObject({
            code: "42501",
            message: "permission denied for table projects",
          });
          await expect(
            db.query("select amount_cents from public.expenses where receipt = 'visible-expense'"),
            `${role} raw expense amount read`,
          ).rejects.toMatchObject({ code: "42501" });
          await expect(
            db.query("select opening_cents from public.academic_terms where id = 'rls-published'"),
            `${role} raw opening_cents read`,
          ).rejects.toMatchObject({ code: "42501" });
          await expect(
            db.query(
              "select inflow_cents, committed_cents, spent_override_cents from public.term_funds where term_id = 'rls-published'",
            ),
            `${role} raw term_funds amounts read`,
          ).rejects.toMatchObject({ code: "42501" });
          expect(
            (
              await db.query(
                "select receipt from public.expenses where council_id = 'rls-test' order by receipt",
              )
            ).rows,
            `${role} published expense metadata visibility`,
          ).toEqual([{ receipt: "RLS-PUBLISHED" }, { receipt: "visible-expense" }]);
          expect(
            (
              await db.query(
                "select term_id from public.term_funds where term_id in ('rls-published', 'rls-draft') order by term_id",
              )
            ).rows,
            `${role} published term_funds metadata visibility`,
          ).toEqual([{ term_id: "rls-published" }]);
          expect((await readProjects()).rows, `${role} project visibility`).toEqual([
            { id: "rls-card-only" },
            { id: "rls-visible" },
          ]);
        });
      }

      await asRole(db, "service_role", async () => {
        expect(
          (
            await db.query(
              "select id, details, card_budget_spent_cents from public.public_project_details('rls-published') where council_id = 'rls-test' order by id",
            )
          ).rows,
          "service_role sanitized public_project_details visibility",
        ).toEqual([
          {
            id: "rls-card-only",
            details: { sdgs: [4], owner: "Finance", timeline: "2026" },
            card_budget_spent_cents: 150,
          },
          {
            id: "rls-visible",
            details: {
              description: "Public overview",
              linkedReceipts: ["RLS-PUBLISHED"],
              budgetSpentCents: 150,
            },
            card_budget_spent_cents: null,
          },
        ]);
        expect(
          (
            await db.query(
              "select id from public.public_project_details('rls-draft') where council_id = 'rls-test'",
            )
          ).rows,
          "service_role draft term hidden in public_project_details",
        ).toEqual([]);
        expect(
          (
            await db.query(
              "select id from public.public_project_details('rls-other-published') where council_id = 'rls-test'",
            )
          ).rows,
          "service_role council scoping in public_project_details",
        ).toEqual([]);
      });

      const serviceResult = await asRole(db, "service_role", () =>
        db.query(
          "select public.mutate_event_excuse('rls-test-missing-event', 'submit', '{}'::jsonb, null) as result",
        ),
      );
      expect(serviceResult.rows, "service_role call to public.mutate_event_excuse").toEqual([
        { result: { error: "Event was not found." } },
      ]);
    } finally {
      await db.close();
    }
  },
  30_000,
);
