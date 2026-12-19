import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "isolated operator SQL scope and effective ACL",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ process.env.CLEARANCE_PGLITE_MODULE!);
    const db = new PGlite();
    const root = new URL("../", import.meta.url);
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
        "20261109000005_clearance_request_recovery.sql",
        "20261109000006_clearance_durable_fence.sql",
        "20261110000001_roster_plan_storage.sql",
        "20261110000002_roster_atomic_apply.sql",
        "20261110000003_clearance_configuration_versions.sql",
        "20261110000005_clearance_approved_commit_fence.sql",
        "20261110000006_clearance_officer_reads.sql",
        "20261110000004_roster_recovery_journal.sql",
        "20261110000007_clearance_initialization.sql",
        "20261110000008_clearance_runtime_role.sql",
      ])
        await db.exec(readFileSync(new URL(`supabase/migrations/${name}`, root), "utf8"));

      await db.exec(
        "create table academic_terms(id text primary key,council_id text,name text,academic_year text);create table events(id text primary key,council_id text,term_id text);",
      );
      for (const name of [
        "20261110000009_clearance_operator_context.sql",
        "20261110000011_roster_setup_requests.sql",
        "20261110000012_clearance_operator_role.sql",
      ])
        await db.exec(readFileSync(new URL(`supabase/migrations/${name}`, root), "utf8"));
      await db.exec(
        "revoke select on pg_catalog.pg_largeobject from public;create role operator_test_login login noinherit;grant fte_clearance_operator to operator_test_login;",
      );
      const id = "00000000-0000-4000-8000-000000000001",
        actor = "officer:" + id;
      await db.query("insert into admin_accounts values($1,'fte-ssc',true,1)", [id]);
      await db.exec(
        "insert into academic_terms values('term','fte-ssc','Semester','2026-27');insert into clearance_roster_identities values('OTHER','Existing elsewhere');",
      );
      for (const action of ["read", "configure"])
        await db.query(
          "insert into clearance_access_grants(subject,term_id,action) values($1,'term',$2)",
          [actor, action],
        );
      await db.exec(
        "SET SESSION AUTHORIZATION operator_test_login;BEGIN;SET LOCAL ROLE fte_clearance_operator",
      );
      expect((await db.query("select clearance_assert_operator_acl() as allowed")).rows).toEqual([
        { allowed: true },
      ]);
      await db.query("select set_config('request.jwt.claims',$1,true)", [
        JSON.stringify({
          role: "authenticated",
          sub: actor,
          clearance_subject: actor,
          clearance_session_epoch: "1",
        }),
      ]);
      const context = (
        await db.query("select clearance_operator_context($1,'term','template') as result", [actor])
      ).rows[0].result;
      expect(context.roster.identities).toEqual([]);
      const snap = (
        await db.query("select clearance_roster_snapshot($1,'term','[\"OTHER\"]') as result", [
          actor,
        ])
      ).rows[0].result;
      expect(snap.identities).toEqual([{ studentId: "OTHER", name: "Existing elsewhere" }]);
      expect(
        (
          await db.query(
            "select has_function_privilege(current_user,'public.clearance_commit_case(uuid,text,bigint,text,jsonb)','EXECUTE') as allowed",
          )
        ).rows,
      ).toEqual([{ allowed: false }]);
      await db.exec("ROLLBACK;SET SESSION AUTHORIZATION postgres;RESET ROLE");
      await db.exec(
        "grant select on clearance_roster_identities to public;SET SESSION AUTHORIZATION operator_test_login;BEGIN;SET LOCAL ROLE fte_clearance_operator",
      );
      await expect(db.query("select clearance_assert_operator_acl()")).rejects.toThrow();
      await db.exec("ROLLBACK;SET SESSION AUTHORIZATION postgres;RESET ROLE");
    } finally {
      await db.close();
    }
  },
);
