// Local synthetic database only. Optional module override reuses an already installed PGlite.
const { PGlite } = await import(process.env.CLEARANCE_PGLITE_MODULE || "@electric-sql/pglite");
import { readFileSync } from "node:fs";
import { probeClearanceScopedSource } from "./clearance-sql-scoped-source-probe.mjs";
const root = new URL("../", import.meta.url);
const db = new PGlite();
try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
create table admin_accounts(id uuid primary key,council_id text,active boolean,session_epoch bigint);
create table council_payables(id uuid primary key,version integer,config jsonb);
create table council_payment_submissions(id uuid primary key,payable_id uuid,student_id text,payment_status text,total_cents bigint,data jsonb);
create table event_attendance_events(id uuid primary key,code text,revision integer,data jsonb);
create table event_attendance_records(id uuid primary key,event_id uuid,session_id uuid,student jsonb,checked_at timestamptz default now(),source text);
create table event_attendance_registrations(id uuid primary key,event_id uuid,student jsonb,pass_hash text,recovery_hash text);
create table event_attendance_excuses(id uuid primary key,event_id uuid,student_id text,data jsonb);
create table event_attendance_prepared_devices(event_id uuid,actor text,device_id text);`);
  for (const name of [
    "20261109000001_clearance_foundation.sql",
    "20261109000002_clearance_atomic_commit.sql",
    "20261109000003_clearance_scoped_source_read.sql",
  ])
    await db.exec(readFileSync(new URL(`supabase/migrations/${name}`, root), "utf8"));
  console.log(
    `${await probeClearanceScopedSource(db)} synthetic scoped source SQL assertions passed.`,
  );
  console.log(
    (
      await db.query(
        "select version(),(select datcollate from pg_database where datname=current_database()) collation,upper('ß') sharp_s,upper('ı') dotless_i,upper('ſ') long_s",
      )
    ).rows[0],
  );
} finally {
  await db.close();
}
