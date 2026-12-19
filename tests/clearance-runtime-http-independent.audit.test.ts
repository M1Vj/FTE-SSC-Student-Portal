import { it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

import { createOperationalClearanceReaders } from "../src/server/clearance/operational-readers";
import { openAtomicOfficerApplication } from "../src/server/clearance/atomic-officer-application";
import { officerHttpResponse } from "../src/server/clearance/officer-http-host";
import { createOfficerHttpClient } from "../src/components/admin/clearance/officer-http-client";
import { canonicalClearanceJson } from "../src/server/clearance/canonical-json";
it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "independent actual SQL HTTP pagination, fresh-request saves and recovery",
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
        "20261110000008_clearance_runtime_role.sql",
      ])
        await db.exec(readFileSync(new URL(`supabase/migrations/${name}`, root), "utf8"));
      await db.exec(
        "revoke select on pg_catalog.pg_largeobject from public; create role clearance_test_login login noinherit; grant fte_clearance_runtime to clearance_test_login",
      );
      const actor = "officer:00000000-0000-4000-8000-000000000010",
        id = "00000000-0000-4000-8000-000000000001";
      const template = {
        id: "template",
        termId: "term",
        revision: 1,
        requirements: [
          {
            id: "manual",
            kind: "manual",
            sourceId: "paper",
            label: "Paper verification",
          },
        ],
        signoffRoles: ["finance"],
        sourcePlan: {
          templateId: "template",
          templateRevision: 1,
          termId: "term",
          status: "approved",
          approvedBy: actor,
          authorityReference: "Synthetic reviewed authority",
          reviewedStudentIds: Array.from({ length: 27 }, (_, i) => `DEMO-${i + 1}`),
          bindings: [],
        },
      };
      const state = {
        scope: {
          templateId: "template",
          templateRevision: 1,
          termId: "term",
          studentId: "DEMO-1",
        },
        version: 0,
        overrides: [],
        signoffs: [],
        audit: [],
      };
      const doc = {
        active: {
          revision: 1,
          digest: createHash("sha256").update(canonicalClearanceJson(template)).digest("hex"),
        },
        approvals: [
          {
            revision: 1,
            digest: createHash("sha256").update(canonicalClearanceJson(template)).digest("hex"),
            template,
          },
        ],
      };
      await db.exec(`insert into admin_accounts values('${actor.slice(8)}','fte-ssc',true,7);
insert into clearance_access_grants(subject,term_id,action)values('${actor}','term','read');
insert into clearance_access_grants(subject,term_id,action,signoff_role)values('${actor}','term','sign','finance');
insert into clearance_roster_identities(student_id,display_name)values('DEMO-1','Synthetic');
insert into clearance_roster_memberships(term_id,student_id)values('term','DEMO-1');
insert into clearance_configuration_heads values('template','term',1);`);
      await db.query(
        "insert into clearance_configuration_history(template_id,term_id,generation,state,actor)values('template','term',1,$1,$2)",
        [JSON.stringify(doc), actor],
      );
      await db.query(
        "insert into clearance_template_versions(template_id,revision,term_id,definition)values('template',1,'term',$1)",
        [JSON.stringify(template)],
      );
      await db.query(
        "insert into clearance_cases(id,template_id,template_revision,term_id,student_id,state)values($1,'template',1,'term','DEMO-1',$2)",
        [id, JSON.stringify(state)],
      );

      await db.query(
        "insert into clearance_access_grants(subject,term_id,action)values($1,'term','verify_manual')",
        [actor],
      );
      await db.exec(
        `grant execute on function clearance_read_officer_context(text,text,text,bigint,text,uuid,uuid), clearance_read_atomic_case(uuid,text),clearance_commit_case(uuid,text,bigint,text,jsonb),clearance_prepare_request(uuid,text,text,text,bigint),clearance_inspect_fence(uuid,text),clearance_recover_request(uuid,text,text,text,bigint) to authenticated`,
      );
      for (let n = 2; n <= 27; n++) {
        const studentId = `DEMO-${n}`,
          caseId = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
        await db.query(
          "insert into clearance_roster_identities(student_id,display_name) values($1,$2)",
          [studentId, `Synthetic ${n}`],
        );
        await db.query(
          "insert into clearance_roster_memberships(term_id,student_id) values('term',$1)",
          [studentId],
        );
        await db.query(
          "insert into clearance_cases(id,template_id,template_revision,term_id,student_id,state) values($1,'template',1,'term',$2,$3)",
          [caseId, studentId, JSON.stringify({ ...state, scope: { ...state.scope, studentId } })],
        );
      }
      let epoch = 7,
        busy = false;
      const session = async () => ({ subject: actor, officerEpoch: epoch });
      const pool = {
        connect: async () => {
          if (busy) throw Error("nested checkout");
          busy = true;
          return {
            query: async (sql: string, values?: readonly unknown[]) => {
              if (sql === "BEGIN") await db.exec("SET SESSION AUTHORIZATION clearance_test_login");
              const result = await db.query(sql, values as never);
              if (sql === "COMMIT" || sql === "ROLLBACK")
                await db.exec("SET SESSION AUTHORIZATION postgres; RESET ROLE");
              return result;
            },
            release: () => {
              busy = false;
            },
          };
        },
      };
      const scope = {
        termId: "term",
        templateId: "template",
        templateRevision: 1,
        termLabel: "Synthetic term",
        templateLabel: "Synthetic template",
        role: "finance",
      };
      const deps = {
        pool,
        readSession: session,
        now: () => "2026-11-10T00:00:00Z",
      };
      const http = (request: Request) =>
        officerHttpResponse(request, {
          guard: async () => {
            if (epoch !== 7) throw Error("revoked");
          },
          open: async (_request, options) => {
            const perRequest = createOperationalClearanceReaders(scope, {
              ...deps,
              afterCaseId: options.afterCaseId,
            });
            const opened = await openAtomicOfficerApplication(
              scope,
              { ...deps, ...perRequest, assertMutationRequest: async () => {} },
              options,
            );
            return { ...opened, pageInfo: perRequest.readPageInfo() };
          },
        });
      const send: typeof fetch = async (_url, init) =>
        http(new Request("https://example.test/clearance", init));
      const bootResponse = await http(
        new Request("https://example.test/clearance", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "bootstrap" }),
        }),
      );
      expect(bootResponse.status).toBe(200);
      const firstPage = (await bootResponse.json()).result;
      expect(firstPage.initialCases).toHaveLength(25);
      const firstClient = createOfficerHttpClient("/clearance", firstPage, send);
      const lastPage = await firstClient.loadPage(firstPage.pageInfo.nextCursor);
      expect(lastPage.initialCases).toHaveLength(2);
      expect(lastPage.pageInfo.hasMore).toBe(false);
      const lastClient = createOfficerHttpClient("/clearance", lastPage, send);
      const target = lastPage.initialCases[0];
      expect((await lastClient.onInspectFence(target.id)).status).toBe("clear");
      const targetRequest = {
        caseId: target.id,
        action: "verify_manual" as const,
        requirementId: "manual",
        reason: "Reviewed synthetic paper",
        evidenceDescription: "Synthetic paper only",
        expectedVersion: target.revision,
        expectedEvaluationToken: target.evaluation.evaluationToken,
        requestId: "http-page-two-manual",
      };
      const saved = await lastClient.onVerifyManual!(targetRequest);
      expect(saved.item.revision).toBe(1);
      await expect(lastClient.onVerifyManual!(targetRequest)).rejects.toThrow();
      const signed = await lastClient.onSign({
        caseId: target.id,
        expectedRevision: 1,
        evaluationToken: saved.item.evaluation.evaluationToken,
        role: "finance",
        requestId: "http-page-two-sign",
      });
      expect(signed.item.revision).toBe(2);
      const uncertainTarget = lastPage.initialCases[1];
      let loseReply = true;
      const lossy: typeof fetch = async (url, init) => {
        const response = await send(url, init);
        if (loseReply) {
          loseReply = false;
          throw Error("synthetic lost HTTP reply");
        }
        return response;
      };
      const lossyClient = createOfficerHttpClient("/clearance", lastPage, lossy);
      const uncertain = {
        ...targetRequest,
        caseId: uncertainTarget.id,
        expectedVersion: uncertainTarget.revision,
        expectedEvaluationToken: uncertainTarget.evaluation.evaluationToken,
        requestId: "http-uncertain-save",
      };
      await expect(lossyClient.onVerifyManual!(uncertain)).rejects.toThrow();
      await expect(lossyClient.onVerifyManual!(uncertain)).rejects.toThrow();
      expect((await lastClient.onRefresh(uncertainTarget.id)).revision).toBe(1);
      const back = await lastClient.loadPage(null);
      expect(back.initialCases).toHaveLength(25);
      expect(back.afterCaseId).toBeNull();
      await expect(firstClient.onRefresh(target.id)).rejects.toThrow();
      const readers = createOperationalClearanceReaders(scope, deps);
      const app = await openAtomicOfficerApplication(scope, {
        ...deps,
        ...readers,
        assertMutationRequest: async () => {},
      });
      expect(app.initialCases).toHaveLength(25);
      expect(app.initialCases[0].name).toBe("Synthetic");
      expect(readers.readPageInfo()).toEqual({
        pageSize: 25,
        hasMore: true,
        nextCursor: "00000000-0000-4000-8000-000000000025",
      });
      const tail = createOperationalClearanceReaders(scope, {
        ...deps,
        afterCaseId: readers.readPageInfo().nextCursor!,
      });
      expect(await tail.listCaseIds(actor, scope)).toHaveLength(2);
      expect(tail.readPageInfo().hasMore).toBe(false);
      expect((await readers.readApprovedInputs(id)).roster.identities).toHaveLength(1);
      const wrongTerm = { ...scope, termId: "other-term" };
      await expect(
        createOperationalClearanceReaders(wrongTerm, deps).listCaseIds(actor, wrongTerm),
      ).rejects.toThrow();
      const first = app.initialCases[0];
      const req = {
        caseId: id,
        action: "verify_manual" as const,
        requirementId: "manual",
        reason: "Inspected synthetic paper",
        evidenceDescription: "Synthetic paper only",
        expectedVersion: first.revision,
        expectedEvaluationToken: first.evaluation.evaluationToken,
        requestId: "actual-host-manual",
      };
      expect(await app.onAdmit(req)).toBe(true);
      const verified = await app.onVerifyManual(req);
      expect(verified.item.revision).toBe(1);
      const sign = {
        caseId: id,
        expectedRevision: verified.item.revision,
        evaluationToken: verified.item.evaluation.evaluationToken,
        role: "finance",
        requestId: "actual-host-sign",
      };
      expect(await app.onAdmit(sign)).toBe(true);
      expect((await app.onSign(sign)).item.revision).toBe(2);
      epoch = 8;
      await expect(app.onRefresh(id)).rejects.toMatchObject({ status: 401 });
      expect(
        (await db.query("select version from clearance_cases order by id")).rows[0].version,
      ).toBe(2);
    } finally {
      await db.close();
    }
  },
  20000,
);
