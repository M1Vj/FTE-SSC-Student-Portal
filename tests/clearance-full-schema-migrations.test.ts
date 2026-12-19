import { expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

type Row = Record<string, unknown>;
type Database = {
  exec(sql: string): Promise<unknown>;
  query(sql: string, values?: unknown[]): Promise<{ rows: Row[] }>;
};
const migrationDirectory = new URL("../supabase/migrations/", import.meta.url);
const repair = "20261110000013_clearance_validator_acl.sql";
const source = (name: string) => readFileSync(new URL(name, migrationDirectory), "utf8");
const earlier = readdirSync(migrationDirectory)
  .filter((name) => name.endsWith(".sql") && name < repair)
  .sort();
const existing = earlier.filter((name) => name < "202611");
const clearance = earlier.filter((name) => name >= "202611");
const reset = "rollback;set session authorization postgres;reset role;";
const actors = [
  ["fte_clearance_runtime", "probe_runtime", "clearance_assert_runtime_acl"],
  ["fte_clearance_operator", "probe_operator", "clearance_assert_operator_acl"],
] as const;

async function fingerprint(db: Database) {
  return (
    await db.query(`
select 'table' kind,c.relname name,jsonb_build_object('kind',c.relkind,'rls',c.relrowsecurity,'forced',c.relforcerowsecurity,'acl',coalesce(c.relacl::text,''))::text definition
from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in('r','p','v','m','S')
union all
select 'column',c.relname||'.'||a.attname,jsonb_build_object('position',a.attnum,'type',format_type(a.atttypid,a.atttypmod),'nullable',not a.attnotnull,'default',pg_get_expr(d.adbin,d.adrelid),'generated',a.attgenerated)::text
from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
where n.nspname='public' and c.relkind in('r','p') and a.attnum>0 and not a.attisdropped
union all
select 'function',p.oid::regprocedure::text,pg_get_functiondef(p.oid)||coalesce(p.proacl::text,'')
from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
union all
select 'constraint',c.relname||'.'||co.conname,pg_get_constraintdef(co.oid)
from pg_constraint co join pg_class c on c.oid=co.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public'
union all
select 'index',indexname,indexdef from pg_indexes where schemaname='public'
union all
select 'policy',tablename||'.'||policyname,concat_ws('|',permissive,roles::text,cmd,qual,with_check) from pg_policies where schemaname='public'
union all
select 'trigger',c.relname||'.'||t.tgname,pg_get_triggerdef(t.oid)
from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal
order by 1,2,3;`)
  ).rows;
}

async function applicationRows(db: Database) {
  const tables = (
    await db.query(
      "select tablename from pg_tables where schemaname='public' and tablename not like 'clearance_%' order by tablename",
    )
  ).rows;
  const snapshots: Record<string, unknown> = {};
  for (const row of tables) {
    const table = String(row.tablename);
    snapshots[table] = (
      await db.query(
        `select coalesce(jsonb_agg(j order by j::text),'[]'::jsonb) as rows from (select to_jsonb(t) j from public."${table}" t) s`,
      )
    ).rows[0].rows;
  }
  return snapshots;
}

async function checkAssertions(db: Database, allowed: boolean) {
  for (const [role, login, assertion] of actors) {
    await db.exec(`set session authorization ${login};begin;set local role ${role}`);
    try {
      if (allowed) {
        expect((await db.query(`select public.${assertion}() allowed`)).rows).toEqual([
          { allowed: true },
        ]);
      } else {
        await expect(db.query(`select public.${assertion}()`)).rejects.toMatchObject({
          code: "P0001",
        });
      }
    } finally {
      await db.exec(reset);
    }
  }
}

it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "full migration history upgrades existing data like a fresh install and preserves strict clearance isolation",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ process.env.CLEARANCE_PGLITE_MODULE!);
    let freshSchema: Row[] | undefined;
    for (const populated of [false, true]) {
      const db = new PGlite();
      try {
        // Synthetic provider scaffolding only. All public application objects
        // come from the full repository migration history, not reduced stubs.
        await db.exec(`
create role anon;create role authenticated;create role service_role bypassrls;
grant usage on schema public to anon,authenticated,service_role;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());`);
        for (const file of existing) await db.exec(source(file));
        if (populated) {
          await db.exec(`
insert into public.councils(id,name) values('fte-ssc','Synthetic FTE SSC');
insert into public.academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on) values('probe-term','fte-ssc','probe-term','2026-2027','First Semester','2026-08-01','2026-12-20');
insert into public.admin_accounts(id,council_id,email,sections) values('00000000-0000-4000-8000-000000000010','fte-ssc','synthetic@example.invalid','{dashboard}');
insert into public.events(id,council_id,term_id,slug,title,event_date) values('probe-event','fte-ssc','probe-term','probe-event','Synthetic event','2026-11-10');
insert into public.event_attendance_events(id,code,data) values('00000000-0000-4000-8000-000000000020','AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','{"status":"draft"}');`);
        }
        const before = await applicationRows(db);
        for (const file of clearance) await db.exec(source(file));
        expect(await applicationRows(db)).toEqual(before);
        // PGlite's synthetic PUBLIC large-object grant is not provider evidence.
        // Remove it only in this disposable test so the real legacy grant is isolated.
        await db.exec(`revoke select on pg_catalog.pg_largeobject from public;
create role probe_runtime login noinherit;grant fte_clearance_runtime to probe_runtime;
create role probe_operator login noinherit;grant fte_clearance_operator to probe_operator;`);
        await checkAssertions(db, false);
        expect(
          (
            await db.query(
              "select p.oid::regprocedure::text signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname not like 'pg_%' and n.nspname<>'information_schema' and has_function_privilege('probe_runtime',p.oid,'EXECUTE') order by 1",
            )
          ).rows,
        ).toEqual([{ signature: "valid_option_lists(jsonb)" }]);
        await db.exec(source(repair));
        expect(await applicationRows(db)).toEqual(before);
        await checkAssertions(db, true);
        const schema = await fingerprint(db);
        if (freshSchema) expect(schema).toEqual(freshSchema);
        else freshSchema = schema;
        await db.exec(source(repair));
        expect(await fingerprint(db)).toEqual(schema);

        const valid = JSON.stringify(
          Object.fromEntries(
            ["financeCategories", "documentTypes", "meetingTypes"].map((key) => [
              key,
              [{ value: "Sample", label: "Sample", archived: false }],
            ]),
          ),
        );
        for (const role of ["anon", "authenticated", "service_role"]) {
          await db.exec(`set role ${role}`);
          expect(
            (await db.query("select public.valid_option_lists($1::jsonb) valid", [valid])).rows,
          ).toEqual([{ valid: true }]);
          await db.exec("reset role");
        }
        await db.exec(
          "insert into public.councils(id,name) values('fte-ssc','Synthetic FTE SSC') on conflict do nothing;set role service_role;insert into public.site_settings(council_id) values('fte-ssc') on conflict do nothing;",
        );
        expect(
          (
            await db.query(
              `update public.site_settings set option_lists=jsonb_set(option_lists,'{financeCategories,0,label}','"Learning facilities updated"') where council_id='fte-ssc' returning option_lists #>> '{financeCategories,0,label}' label`,
            )
          ).rows,
        ).toEqual([{ label: "Learning facilities updated" }]);
        await expect(
          db.exec(
            "update public.site_settings set option_lists='{}'::jsonb where council_id='fte-ssc'",
          ),
        ).rejects.toThrow("Invalid option lists");
        await db.exec("reset role");
        expect(
          (
            await db.query(
              "select option_lists #>> '{financeCategories,0,label}' label from public.site_settings where council_id='fte-ssc'",
            )
          ).rows,
        ).toEqual([{ label: "Learning facilities updated" }]);
        await db.exec(
          "create role prior_explicit_validator_client;grant execute on function public.valid_option_lists(jsonb) to prior_explicit_validator_client",
        );
        await db.exec(source(repair));
        expect(
          (
            await db.query(
              "select has_function_privilege('prior_explicit_validator_client','public.valid_option_lists(jsonb)','EXECUTE') allowed",
            )
          ).rows,
        ).toEqual([{ allowed: true }]);
        await db.exec(
          "revoke execute on function public.valid_option_lists(jsonb) from prior_explicit_validator_client;drop role prior_explicit_validator_client",
        );
        await db.exec(
          "create function public.probe_unapproved() returns boolean language sql as $$select true$$",
        );
        await checkAssertions(db, false);
        await db.exec("drop function public.probe_unapproved()");
        await checkAssertions(db, true);

        const installed = await fingerprint(db);
        for (const file of [
          clearance[0],
          "20261110000008_clearance_runtime_role.sql",
          "20261110000012_clearance_operator_role.sql",
        ]) {
          await expect(db.exec(source(file))).rejects.toThrow();
          await db.exec("rollback");
          expect(await fingerprint(db)).toEqual(installed);
        }
      } finally {
        await db.close();
      }
    }
  },
  30000,
);
