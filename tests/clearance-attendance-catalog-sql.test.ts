import { expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
vi.mock("server-only", () => ({}));
import { createOperatorContextAccess } from "../src/server/clearance/operator-context";

const migrationDirectory = new URL("../supabase/migrations/", import.meta.url);
const repair = "20261110000014_clearance_attendance_catalog.sql";
const source = (name: string) => readFileSync(new URL(name, migrationDirectory), "utf8");

it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "the full-schema operator catalog uses actual attendance identity, revision and public-event linkage",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ process.env.CLEARANCE_PGLITE_MODULE!);
    const db = new PGlite();
    const actor = "officer:00000000-0000-4000-8000-000000000010";
    const eventId = "00000000-0000-4000-8000-000000000020";
    const secondId = "00000000-0000-4000-8000-000000000021";
    const term = "probe-term";
    const claims = JSON.stringify({
      role: "authenticated",
      sub: actor,
      clearance_subject: actor,
      clearance_session_epoch: "1",
    });
    try {
      // Only provider scaffolding is synthetic. Application tables, triggers and
      // stored functions all come from the full ordered migration history.
      await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
grant usage on schema public to anon,authenticated,service_role;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());`);
      for (const file of readdirSync(migrationDirectory)
        .filter((name) => name.endsWith(".sql") && name < repair)
        .sort())
        await db.exec(source(file));
      // PGlite-only catalog adjustment, not a production revoke instruction.
      await db.exec(`revoke select on pg_catalog.pg_largeobject from public;
create role catalog_operator login noinherit;grant fte_clearance_operator to catalog_operator;
create role catalog_runtime login noinherit;grant fte_clearance_runtime to catalog_runtime;
insert into councils(id,name) values('fte-ssc','Synthetic FTE SSC'),('other-council','Other council');
insert into academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on) values
('probe-term','fte-ssc','probe-term','2026-2027','First Semester','2026-08-01','2026-12-20'),
('other-term','fte-ssc','other-term','2026-2027','Second Semester','2027-01-01','2027-05-20'),
('other-council-term','other-council','other-council-term','2026-2027','First Semester','2026-08-01','2026-12-20');
insert into admin_accounts(id,council_id,email,sections) values('00000000-0000-4000-8000-000000000010','fte-ssc','synthetic@example.invalid','{dashboard}');
insert into events(id,council_id,term_id,slug,title,event_date) values
('probe-event','fte-ssc','probe-term','probe-event','Synthetic event','2026-11-10'),
('other-event','fte-ssc','other-term','other-event','Other-term event','2027-01-15'),
('other-council-event','other-council','other-council-term','other-council-event','Other-council event','2026-11-10');`);
      for (const action of ["read", "configure"])
        await db.query(
          "insert into clearance_access_grants(subject,term_id,action) values($1,$2,$3)",
          [actor, term, action],
        );
      const create = async (id: string, code: string, publicEventId: string | null) => {
        await db.exec("set role service_role");
        try {
          await db.query("select create_event_attendance($1,$2,$3,$4)", [
            id,
            code,
            JSON.stringify({ title: "Synthetic attendance", status: "draft", publicEventId }),
            actor,
          ]);
        } finally {
          await db.exec("reset role");
        }
      };
      await create(eventId, "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", "probe-event");
      await create(secondId, "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB", "other-event");
      await create(
        "00000000-0000-4000-8000-000000000022",
        "CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC",
        "other-council-event",
      );
      await create(
        "00000000-0000-4000-8000-000000000023",
        "DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD",
        null,
      );
      const originalRows = (await db.query("select * from event_attendance_events order by id"))
        .rows;
      expect(originalRows[0].public_event_id).toBe("probe-event");
      expect(originalRows[0].data).toEqual({ title: "Synthetic attendance", status: "draft" });
      const catalog = async () => {
        await db.exec(
          "set session authorization catalog_operator;begin;set local role fte_clearance_operator",
        );
        try {
          expect((await db.query("select clearance_assert_operator_acl() allowed")).rows).toEqual([
            { allowed: true },
          ]);
          await db.query("select set_config('request.jwt.claims',$1,true)", [claims]);
          return (
            await db.query("select clearance_operator_context($1,$2,$3) context", [
              actor,
              term,
              "probe-template",
            ])
          ).rows[0].context;
        } finally {
          await db.exec("rollback;set session authorization postgres;reset role");
        }
      };
      expect((await catalog()).sources.attendance).toEqual([]);
      const beforeDefinition = (
        await db.query(
          "select proacl::text acl from pg_proc where oid='public.clearance_operator_context(text,text,text)'::regprocedure",
        )
      ).rows;
      await db.exec(source(repair));
      expect((await db.query("select * from event_attendance_events order by id")).rows).toEqual(
        originalRows,
      );
      expect(
        (
          await db.query(
            "select proacl::text acl from pg_proc where oid='public.clearance_operator_context(text,text,text)'::regprocedure",
          )
        ).rows,
      ).toEqual(beforeDefinition);
      const current = await catalog();
      expect(current.sources.attendance).toEqual([
        { id: eventId, label: "Synthetic attendance", revision: 1 },
      ]);
      expect(current.sources.payments).toEqual([]);
      expect(current.roster.identities).toEqual([]);
      expect(current.proof).toMatch(/^[a-f0-9]{64}$/);
      let checkedOut = false;
      const access = createOperatorContextAccess(
        actor,
        async () => ({ subject: actor, officerEpoch: 1 }),
        {
          async connect() {
            expect(checkedOut).toBe(false);
            checkedOut = true;
            return {
              async query(sql: string, values?: readonly unknown[]) {
                if (sql === "BEGIN") await db.exec("set session authorization catalog_operator");
                const result = await db.query(sql, values ? [...values] : undefined);
                if (sql === "COMMIT" || sql === "ROLLBACK")
                  await db.exec("set session authorization postgres;reset role");
                return result;
              },
              release() {
                checkedOut = false;
              },
            };
          },
        },
        { termId: term, templateId: "probe-template" },
      );
      expect(await access.read()).toEqual(current);
      expect(checkedOut).toBe(false);

      // The canonical columns win over stale or contradictory JSON metadata.
      await db.query(
        "update event_attendance_events set revision=2,data=data||$2::jsonb where id=$1",
        [eventId, JSON.stringify({ id: secondId, revision: 999 })],
      );
      expect((await catalog()).sources.attendance).toEqual([
        { id: eventId, label: "Synthetic attendance", revision: 2 },
      ]);
      await db.query(
        "update event_attendance_events set public_event_id='other-event' where id=$1",
        [eventId],
      );
      expect((await catalog()).sources.attendance).toEqual([]);
      await db.query(
        "update event_attendance_events set public_event_id='probe-event' where id=$1",
        [eventId],
      );
      await db.exec("delete from events where id='probe-event'");
      expect(
        (
          await db.query("select public_event_id from event_attendance_events where id=$1", [
            eventId,
          ])
        ).rows[0].public_event_id,
      ).toBe(null);
      expect((await catalog()).sources.attendance).toEqual([]);
      await db.exec(source(repair));
      expect((await catalog()).sources.attendance).toEqual([]);

      for (const role of [
        "anon",
        "authenticated",
        "service_role",
        "catalog_runtime",
        "fte_clearance_runtime",
      ])
        expect(
          (
            await db.query(
              "select has_function_privilege($1,'public.clearance_operator_context(text,text,text)','EXECUTE') allowed",
              [role],
            )
          ).rows,
        ).toEqual([{ allowed: false }]);
      await db.exec("update admin_accounts set session_epoch=2");
      await expect(catalog()).rejects.toThrow("Roster plan access required");
      await db.exec(
        "update admin_accounts set session_epoch=1;update clearance_access_grants set active=false where action='configure'",
      );
      await expect(catalog()).rejects.toThrow("Roster plan access required");
      expect(
        (await db.query("select count(*)::int count from clearance_template_versions")).rows,
      ).toEqual([{ count: 0 }]);
      expect((await db.query("select count(*)::int count from clearance_cases")).rows).toEqual([
        { count: 0 },
      ]);
    } finally {
      await db.close();
    }
  },
  30000,
);
