import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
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
const restrictedRpcs = [
  { object: "public.council_payment_submit(jsonb,text)", allowed: "service_role" },
  { object: "public.mutate_event_excuse(text,text,jsonb,text)", allowed: "service_role" },
  {
    object: "public.clearance_initialize(text,text,text,text,jsonb,boolean)",
    allowed: "fte_clearance_operator",
  },
  {
    object: "public.clearance_apply_roster_plan(text,text,text,uuid,text)",
    allowed: "fte_clearance_operator",
  },
] as const;
const privilegeMatrix = [
  ...privateTables.flatMap((object) =>
    apiRoles.flatMap((role) =>
      tablePrivileges.map((privilege) => ({ object, role, privilege, expected: false })),
    ),
  ),
  ...apiRoles.map((role) => ({ object: publicTable, role, privilege: "SELECT", expected: true })),
  ...restrictedRpcs.flatMap(({ object, allowed }) =>
    rpcRoles.map((role) => ({ object, role, privilege: "EXECUTE", expected: role === allowed })),
  ),
] as const;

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
      const migrations = execFileSync(
        "git",
        ["ls-files", "-z", "--", "supabase/migrations/*.sql"],
        {
          cwd: root,
          encoding: "utf8",
        },
      )
        .split("\0")
        .filter(Boolean)
        .sort();
      expect(migrations.length, "tracked SQL migrations").toBeGreaterThan(0);
      for (const file of migrations) await db.exec(readFileSync(new URL(file, root), "utf8"));

      for (const object of [...privateTables, publicTable]) {
        const {
          rows: [table],
        } = await db.query<{ relrowsecurity: boolean }>(
          "select relrowsecurity from pg_class where oid = to_regclass($1) and relkind in ('r', 'p')",
          [object],
        );
        expect(table, `missing table ${object}`).toBeDefined();
        expect(table?.relrowsecurity, `RLS enabled on ${object}`).toBe(true);
      }
      for (const { object } of restrictedRpcs) {
        const { rows } = await db.query<{ present: boolean }>(
          "select to_regprocedure($1) is not null as present",
          [object],
        );
        expect(rows[0]?.present, `missing routine ${object}`).toBe(true);
      }

      for (const { object, role, privilege, expected } of privilegeMatrix) {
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
        if (!expected) {
          expect(rows[0]?.column_allowed ?? false, `${role} column ${privilege} on ${object}`).toBe(
            false,
          );
        }
      }

      await db.exec(`
      insert into public.councils(id, name) values ('rls-test', 'Synthetic RLS council');
      insert into public.academic_terms(id, council_id, slug, academic_year, name, starts_on, ends_on, publication_status)
      values ('rls-published', 'rls-test', 'published', '2026-2027', 'First Semester', '2026-08-01', '2026-12-31', 'published'),
             ('rls-draft', 'rls-test', 'draft', '2026-2027', 'Second Semester', '2027-01-01', '2027-06-01', 'draft');
      insert into public.projects(id, council_id, term_id, slug, name, status, published)
      values ('rls-visible', 'rls-test', 'rls-published', 'visible', 'Visible project', 'Completed', true),
             ('rls-unpublished', 'rls-test', 'rls-published', 'unpublished', 'Unpublished project', 'Proposed', false),
             ('rls-draft-project', 'rls-test', 'rls-draft', 'draft', 'Draft term project', 'Proposed', true);
    `);
      const readProjects = () =>
        db.query("select id from public.projects where council_id = 'rls-test' order by id");
      expect((await readProjects()).rows).toEqual([
        { id: "rls-draft-project" },
        { id: "rls-unpublished" },
        { id: "rls-visible" },
      ]);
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
          expect((await readProjects()).rows, `${role} project visibility`).toEqual([
            { id: "rls-visible" },
          ]);
        });
      }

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
