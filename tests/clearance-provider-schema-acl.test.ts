import { expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

type Database = {
  exec(sql: string): Promise<unknown>;
  query(sql: string): Promise<{ rows: Record<string, unknown>[] }>;
  close(): Promise<void>;
};
const directory = new URL("../supabase/migrations/", import.meta.url);
const repair = "20261116000002_clearance_effective_schema_acl.sql";
const source = (file: string) => readFileSync(new URL(file, directory), "utf8");
const actors = [
  ["fte_clearance_runtime", "schema_probe_runtime", "clearance_assert_runtime_acl"],
  ["fte_clearance_operator", "schema_probe_operator", "clearance_assert_operator_acl"],
] as const;
const reset = "rollback;set session authorization postgres;reset role";
const objects = [
  [
    "function",
    "create function SCHEMA.probe_function() returns integer language sql as $$select 1$$",
    "select SCHEMA.probe_function()",
    "drop function SCHEMA.probe_function()",
  ],
  [
    "table",
    "create table SCHEMA.probe_table(value integer);grant select on SCHEMA.probe_table to public",
    "select * from SCHEMA.probe_table",
    "drop table SCHEMA.probe_table",
  ],
  [
    "column",
    "create table SCHEMA.probe_column(value integer);grant select(value) on SCHEMA.probe_column to public",
    "select value from SCHEMA.probe_column",
    "drop table SCHEMA.probe_column",
  ],
  [
    "sequence",
    "create sequence SCHEMA.probe_sequence;grant usage,select,update on sequence SCHEMA.probe_sequence to public",
    "select nextval('SCHEMA.probe_sequence')",
    "drop sequence SCHEMA.probe_sequence",
  ],
] as const;
const inSchema = (sql: string, schema: string) => sql.replaceAll("SCHEMA", schema);

async function assertions(db: Database, allowed: boolean) {
  for (const [role, login, assertion] of actors) {
    await db.exec(`set session authorization ${login};begin;set local role ${role}`);
    try {
      const query = db.query(`select public.${assertion}() allowed`);
      if (allowed) expect((await query).rows).toEqual([{ allowed: true }]);
      else await expect(query).rejects.toMatchObject({ code: "P0001" });
    } finally {
      await db.exec(reset);
    }
  }
}

async function denied(db: Database, sql: string) {
  for (const [role, login] of actors) {
    for (const effective of [login, role]) {
      await db.exec(`set session authorization ${login};begin;set local role ${effective}`);
      try {
        await expect(db.query(sql)).rejects.toMatchObject({ code: "42501" });
      } finally {
        await db.exec(reset);
      }
    }
  }
}

async function install(populated = false): Promise<Database> {
  const { PGlite } = await import(/* @vite-ignore */ process.env.CLEARANCE_PGLITE_MODULE!);
  const db = new PGlite();
  try {
    // Provider scaffolding only; public objects come from the full real history.
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
grant usage on schema public to anon,authenticated,service_role;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());`);
    for (const file of readdirSync(directory)
      .filter((name) => name.endsWith(".sql") && name < repair)
      .sort()) {
      await db.exec(source(file));
    }
    if (populated)
      await db.exec(
        "insert into public.councils(id,name) values('schema-probe','Synthetic provider ACL probe')",
      );
    // PGlite-specific baseline grant is unrelated to provider schema access.
    await db.exec(`revoke select on pg_catalog.pg_largeobject from public;
create role schema_probe_runtime login noinherit;grant fte_clearance_runtime to schema_probe_runtime;
create role schema_probe_operator login noinherit;grant fte_clearance_operator to schema_probe_operator;
create schema provider_locked;revoke all on schema provider_locked from public;`);
    return db;
  } catch (error) {
    await db.close();
    throw error;
  }
}

async function catalog(db: Database) {
  return (
    await db.query(`
select 'function' kind,p.oid::text id,(to_jsonb(p)-'prosrc')::text definition
from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname !~ '^pg_' and n.nspname<>'information_schema'
union all select 'table',c.oid::text,to_jsonb(c)::text from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname !~ '^pg_' and n.nspname<>'information_schema'
union all select 'column',a.attrelid||'.'||a.attnum,to_jsonb(a)::text from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname !~ '^pg_' and n.nspname<>'information_schema'
union all select 'schema',oid::text,to_jsonb(n)::text from pg_namespace n where nspname !~ '^pg_' and nspname<>'information_schema'
union all select 'role',oid::text,to_jsonb(r)::text from pg_roles r
union all select 'membership',roleid||'.'||member,to_jsonb(m)::text from pg_auth_members m
union all select 'dependency',classid||'.'||objid||'.'||objsubid||'.'||refobjid,to_jsonb(d)::text from pg_shdepend d
order by 1,2,3`)
  ).rows;
}

async function bodies(db: Database) {
  return (
    await db.query(
      `select p.oid::regprocedure::text signature,prosrc from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname !~ '^pg_' and n.nspname<>'information_schema' order by 1`,
    )
  ).rows;
}

async function rows(db: Database) {
  const tables = (
    await db.query("select tablename from pg_tables where schemaname='public' order by tablename")
  ).rows;
  const result: Record<string, unknown> = {};
  for (const { tablename } of tables) {
    result[String(tablename)] = (
      await db.query(
        `select coalesce(jsonb_agg(j order by j::text),'[]'::jsonb) data from (select to_jsonb(t) j from public."${tablename}" t) s`,
      )
    ).rows;
  }
  return result;
}

it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "Given PUBLIC object ACLs, old assertions reject named accesses denied by the provider schema",
  async () => {
    const db = await install();
    try {
      await assertions(db, true);
      for (const [, create, query, drop] of objects) {
        await db.exec(inSchema(create, "provider_locked"));
        await denied(db, inSchema(query, "provider_locked"));
        await assertions(db, false);
        await db.exec(inSchema(drop, "provider_locked"));
        await assertions(db, true);
      }
    } finally {
      await db.close();
    }
  },
  30000,
);

it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "Given a sequence OID, absent schema USAGE does not prevent sequence access and assertions must reject",
  async () => {
    const db = await install();
    try {
      await db.exec(
        "create sequence provider_locked.oid_probe;grant usage,select,update on sequence provider_locked.oid_probe to public",
      );
      const oid = (await db.query("select 'provider_locked.oid_probe'::regclass::oid oid")).rows[0]
        .oid;
      await denied(db, "select nextval('provider_locked.oid_probe')");
      await db.exec(source(repair));
      for (const [role, login] of actors) {
        await db.exec(`set session authorization ${login};begin;set local role ${role}`);
        try {
          expect(
            (await db.query(`select nextval(${oid}::regclass) value`)).rows[0].value,
          ).toBeGreaterThan(0);
          expect(
            (await db.query(`select currval(${oid}::regclass) value`)).rows[0].value,
          ).toBeGreaterThan(0);
          expect((await db.query(`select setval(${oid}::regclass,50) value`)).rows).toEqual([
            { value: 50 },
          ]);
        } finally {
          await db.exec(reset);
        }
      }
      await assertions(db, false);
    } finally {
      await db.close();
    }
  },
  30000,
);

it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "Given fresh or populated history, effective schema ACL repair preserves isolation, metadata, data and replay",
  async () => {
    for (const populated of [false, true]) {
      const db = await install(populated);
      try {
        for (const [kind, create] of objects)
          if (kind !== "sequence") await db.exec(inSchema(create, "provider_locked"));
        const beforeCatalog = await catalog(db),
          beforeBodies = await bodies(db),
          beforeRows = await rows(db);
        // When the additive repair is applied, only the two assertion bodies change.
        await db.exec(source(repair));
        expect(await catalog(db)).toEqual(beforeCatalog);
        expect(await rows(db)).toEqual(beforeRows);
        const afterBodies = await bodies(db);
        expect(
          afterBodies
            .filter((row, i) => row.prosrc !== beforeBodies[i].prosrc)
            .map((row) => row.signature),
        ).toEqual(["clearance_assert_operator_acl()", "clearance_assert_runtime_acl()"]);
        await assertions(db, true);
        for (const [kind, , query] of objects)
          if (kind !== "sequence") await denied(db, inSchema(query, "provider_locked"));
        // OID-based XML row exports still resolve the qualified table name.
        for (const table of ["probe_table", "probe_column"]) {
          const oid = (await db.query(`select 'provider_locked.${table}'::regclass::oid oid`))
            .rows[0].oid;
          await denied(db, `select table_to_xml(${oid}::regclass,true,false,'')`);
          await denied(db, `select table_to_xml_and_xmlschema(${oid}::regclass,true,false,'')`);
        }
        await db.exec(source(repair));
        expect(await catalog(db)).toEqual(beforeCatalog);
        expect(await bodies(db)).toEqual(afterBodies);
        expect(await rows(db)).toEqual(beforeRows);

        // Then schema USAGE immediately exposes the same excessive PUBLIC ACLs.
        for (const [kind, , , drop] of objects)
          if (kind !== "sequence") await db.exec(inSchema(drop, "provider_locked"));
        for (const [kind, create, query, drop] of objects) {
          await db.exec(inSchema(create, "provider_locked"));
          await assertions(db, kind !== "sequence");
          await db.exec("grant usage on schema provider_locked to public");
          await assertions(db, false);
          await db.exec("revoke usage on schema provider_locked from public");
          await assertions(db, kind !== "sequence");
          await denied(db, inSchema(query, "provider_locked"));
          await db.exec(inSchema(drop, "provider_locked"));

          // Existing PUBLIC public-schema USAGE keeps every object kind strict.
          await db.exec(inSchema(create, "public"));
          await assertions(db, false);
          await db.exec(inSchema(drop, "public"));
          await assertions(db, true);
        }

        // Ownership, membership, grant options and protected catalog access do
        // not depend on the provider-schema USAGE filter and must still fail.
        for (const [role, login, assertion] of actors) {
          const reject = async (setup: string, cleanup: string) => {
            await db.exec(setup);
            await db.exec(`set session authorization ${login};begin;set local role ${role}`);
            try {
              await expect(db.query(`select public.${assertion}()`)).rejects.toMatchObject({
                code: "P0001",
              });
            } finally {
              await db.exec(reset);
            }
            await db.exec(cleanup);
            await assertions(db, true);
          };
          await reject(
            `create table provider_locked.owned(value integer);alter table provider_locked.owned owner to ${role};revoke all on provider_locked.owned from ${role}`,
            "drop table provider_locked.owned",
          );
          await reject(
            `create role schema_extra;grant schema_extra to ${login}`,
            `revoke schema_extra from ${login};drop role schema_extra`,
          );
          await reject(
            `grant ${role} to ${login} with admin option`,
            `revoke admin option for ${role} from ${login}`,
          );
          await reject(
            `grant select on pg_catalog.pg_authid to ${role}`,
            `revoke select on pg_catalog.pg_authid from ${role}`,
          );
          await reject(
            `grant create on schema provider_locked to ${role}`,
            `revoke create on schema provider_locked from ${role}`,
          );
          await reject(
            `grant execute on function public.${assertion}() to ${role} with grant option`,
            `revoke grant option for execute on function public.${assertion}() from ${role}`,
          );
        }
      } finally {
        await db.close();
      }
    }
  },
  60000,
);
