import { it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import type { ConfiguredClearanceTemplate } from "../src/server/clearance/source-plan";
import { readFileSync, readdirSync } from "node:fs";

import { newClearanceRecord } from "../src/domain/clearance-commands";
import { createScopedClearanceReaders } from "../src/server/clearance/scoped-source-reader";
import { loadMappedClearanceEvidence } from "../src/server/clearance/evidence-loader";
import { evaluateClearance } from "../src/domain/clearance";
const root = new URL("..", import.meta.url).pathname,
  uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const actor = "officer:" + uuid(10),
  eventId = uuid(20),
  caseId = uuid(30),
  session = uuid(40);
it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE).each(["upgrade", "fresh"])(
  "repaired %s migration scopes attendance, fingerprints drift, preserves private metadata and narrow token stability",
  async (mode) => {
    const { PGlite } = await import(/* @vite-ignore */ process.env.CLEARANCE_PGLITE_MODULE!);
    const db = new PGlite();
    const repair = readFileSync(
      root + "/supabase/migrations/20261110000017_clearance_attendance_evidence_scope.sql",
      "utf8",
    );
    const metadata = async () =>
      (
        await db.query(
          "select p.oid,p.oid::regprocedure::text signature,p.proowner,p.proacl::text,p.prosecdef,p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' order by p.oid",
        )
      ).rows;
    try {
      await db.exec(
        `create role anon;create role authenticated;create role service_role bypassrls;grant usage on schema public to anon,authenticated,service_role;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());`,
      );
      for (const f of readdirSync(root + "/supabase/migrations")
        .filter(
          (f) => f.endsWith(".sql") && f <= "20261110000016_clearance_payment_term_mapping.sql",
        )
        .sort())
        await db.exec(readFileSync(root + "/supabase/migrations/" + f, "utf8"));
      const beforeMetadata = await metadata();
      if (mode === "fresh") {
        await db.exec(repair);
        expect(await metadata()).toEqual(beforeMetadata);
      }
      await db.exec(`revoke select on pg_catalog.pg_largeobject from public;create role audit_runtime login noinherit;grant fte_clearance_runtime to audit_runtime;
 insert into councils(id,name)values('fte-ssc','FTE'),('other','Other');
 insert into academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on)values('term','fte-ssc','term','2026-2027','First Semester','2026-08-01','2026-12-20'),('other-term','other','other-term','2026-2027','First Semester','2026-08-01','2026-12-20');
 insert into admin_accounts(id,council_id,email,sections)values('${uuid(10)}','fte-ssc','audit@example.invalid','{dashboard}');
 insert into clearance_access_grants(subject,term_id,action)values('${actor}','term','read');
 insert into events(id,council_id,term_id,slug,title,event_date)values('public-event','fte-ssc','term','public-event','Public event','2026-11-01');`);
      const input = {
        title: "Store-shaped attendance",
        date: "2026-11-01",
        venue: "Venue",
        description: "",
        status: "closed",
        fields: ["name"],
        publicEventId: "public-event",
        roster: [{ studentId: "S-1", name: "PRIVATE NAME" }],
        sessions: [
          {
            id: session,
            title: "Session",
            opensAt: "2026-11-01T00:00:00Z",
            closesAt: "2026-11-01T01:00:00Z",
          },
        ],
        pinSecret: "PRIVATE PIN",
      };
      await db.query("select create_event_attendance($1,$2,$3,$4)", [
        eventId,
        "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        JSON.stringify(input),
        actor,
      ]);
      await db.query(
        "insert into event_attendance_records(id,event_id,session_id,student,checked_at,source)values($1,$2,$3,$4,$5,$6)",
        [
          uuid(50),
          eventId,
          session,
          JSON.stringify({ studentId: "S-1", name: "PRIVATE NAME" }),
          "2026-11-01T00:30:00Z",
          "manual",
        ],
      );
      const template: ConfiguredClearanceTemplate = {
        id: "template",
        revision: 1,
        termId: "term",
        requirements: [
          { id: "attendance", label: "Attendance", kind: "attendance", sourceId: eventId },
        ],
        signoffRoles: ["finance"],
        sourcePlan: {
          templateId: "template",
          templateRevision: 1,
          termId: "term",
          status: "approved",
          approvedBy: actor,
          authorityReference: "Approved synthetic policy",
          reviewedStudentIds: ["S-1"],
          bindings: [{ requirementId: "attendance", sourceId: eventId, kind: "attendance" }],
        },
      };
      const record = newClearanceRecord(template, "S-1");
      await db.query(
        "insert into clearance_template_versions(template_id,revision,term_id,definition)values('template',1,'term',$1)",
        [JSON.stringify(template)],
      );
      await db.query(
        "insert into clearance_cases(id,template_id,template_revision,term_id,student_id,state)values($1,'template',1,'term','S-1',$2)",
        [caseId, JSON.stringify(record)],
      );
      async function token() {
        try {
          await db.exec("begin");
          return (
            await db.query("select clearance_source_tokens_legacy($1,$2) result", [caseId, actor])
          ).rows[0].result.evidenceToken;
        } finally {
          await db.exec("rollback");
        }
      }
      async function read() {
        try {
          await db.exec(
            "set session authorization audit_runtime;begin;set local role fte_clearance_runtime",
          );
          await db.query("select set_config('request.jwt.claims',$1,true)", [
            JSON.stringify({
              role: "authenticated",
              sub: actor,
              clearance_subject: actor,
              clearance_session_epoch: "1",
            }),
          ]);
          expect(
            (await db.query("select clearance_assert_runtime_acl() allowed")).rows[0].allowed,
          ).toBe(true);
          return (
            await db.query("select clearance_read_scoped_source($1,$2,$3,$4,$5)result", [
              caseId,
              actor,
              "term",
              "attendance",
              eventId,
            ])
          ).rows[0].result;
        } finally {
          await db.exec("rollback;set session authorization postgres;reset role");
        }
      }
      const oldSource = await read(),
        oldToken = await token();
      const manualTemplate: ConfiguredClearanceTemplate = {
        ...template,
        id: "manual-template",
        requirements: [{ id: "manual", label: "Paper", kind: "manual", sourceId: "paper" }],
        sourcePlan: { ...template.sourcePlan!, templateId: "manual-template", bindings: [] },
      };
      const manualRecord = newClearanceRecord(manualTemplate, "S-1");
      await db.query(
        "insert into clearance_template_versions(template_id,revision,term_id,definition)values('manual-template',1,'term',$1)",
        [JSON.stringify(manualTemplate)],
      );
      await db.query(
        "insert into clearance_cases(id,template_id,template_revision,term_id,student_id,state)values($1,'manual-template',1,'term','S-1',$2)",
        [uuid(90), JSON.stringify(manualRecord)],
      );
      async function manualToken() {
        try {
          await db.exec("begin");
          return (
            await db.query("select clearance_source_tokens_legacy($1,$2) result", [uuid(90), actor])
          ).rows[0].result;
        } finally {
          await db.exec("rollback");
        }
      }
      const oldManual = await manualToken();
      await db.exec(repair);
      expect(await metadata()).toEqual(beforeMetadata);
      expect(await manualToken()).toEqual(oldManual);
      const before = await read(),
        beforeToken = await token();
      expect(JSON.stringify(before)).not.toContain("PRIVATE");
      expect(before).toEqual(oldSource);
      if (mode === "upgrade") expect(beforeToken).not.toBe(oldToken);
      else expect(beforeToken).toBe(oldToken);
      async function evaluate(response: unknown, sourceToken: string) {
        const readers = createScopedClearanceReaders(
          { caseId, subject: actor, record, template },
          async () => response,
          async () => {},
        );
        const mapped = await loadMappedClearanceEvidence(
          record,
          template,
          sourceToken,
          readers,
          Date.parse("2026-11-10T00:00:00Z"),
        );
        expect(mapped.notices).toEqual([]);
        return evaluateClearance(template, "S-1", mapped.evidence);
      }
      const beforeEvaluation = await evaluate(before, beforeToken);
      expect(beforeEvaluation.requirements[0].status).toBe("satisfied");
      await db.query("update events set title='Harmless public title' where id='public-event'");
      expect(await token()).toBe(beforeToken);
      expect(await read()).toEqual(before);
      await db.query(
        "insert into events(id,council_id,term_id,slug,title,event_date)values('unrelated','fte-ssc','term','unrelated','Other','2026-11-01')",
      );
      expect(await token()).toBe(beforeToken);
      await db.query("update events set term_id='other-term' where id='public-event'");
      await expect(read()).rejects.toThrow("configuration needs review");
      expect(await token()).not.toBe(beforeToken);
      await db.query("update events set term_id='term',council_id='other' where id='public-event'");
      await expect(read()).rejects.toThrow("configuration needs review");
      expect(await token()).not.toBe(beforeToken);
      await db.query("update events set council_id='fte-ssc' where id='public-event'");
      expect(await token()).toBe(beforeToken);
      expect(await read()).toEqual(before);
      await db.query("update event_attendance_events set public_event_id=null where id=$1", [
        eventId,
      ]);
      await expect(read()).rejects.toThrow("configuration needs review");
      expect(await token()).not.toBe(beforeToken);
      await db.query(
        "update event_attendance_events set public_event_id='public-event' where id=$1",
        [eventId],
      );
      expect(await token()).toBe(beforeToken);
      await db.exec(repair);
      expect(await metadata()).toEqual(beforeMetadata);
      expect(await token()).toBe(beforeToken);
      expect(await manualToken()).toEqual(oldManual);
      for (const role of ["anon", "authenticated", "service_role"])
        expect(
          (
            await db.query(
              "select has_function_privilege($1,'public.clearance_read_scoped_source(uuid,text,text,text,uuid)','execute') allowed",
              [role],
            )
          ).rows[0].allowed,
        ).toBe(false);
      expect(
        (
          await db.query(
            "select has_function_privilege('fte_clearance_runtime','public.clearance_read_scoped_source(uuid,text,text,text,uuid)','execute') allowed",
          )
        ).rows[0].allowed,
      ).toBe(true);
      expect(
        (
          await db.query(
            "select has_function_privilege('fte_clearance_runtime','public.clearance_source_tokens_legacy(uuid,text)','execute') allowed",
          )
        ).rows[0].allowed,
      ).toBe(false);
    } finally {
      await db.close();
    }
  },
  30000,
);
