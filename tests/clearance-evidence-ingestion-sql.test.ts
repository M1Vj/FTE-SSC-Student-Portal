import { it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { parseAttendanceEvent } from "../src/domain/event-attendance";
import { prepareSubmission, transitionSubmission, type Payable } from "../src/domain/payments";
import { paymentFixtures } from "../src/domain/payments-fixture";
import { operatorHttpResponse } from "../src/server/clearance/operator-http";
import { rosterSettingsHttpResponse } from "../src/server/clearance/roster-settings-http";
import { createConfigurationWorkflow } from "../src/server/clearance/configuration-store";
import {
  createOperatorContextAccess,
  reviewOperatorConfiguration,
  readOperatorRosterSnapshot,
  WHOLE_TERM_ROSTER_GROUP,
} from "../src/server/clearance/operator-context";
import { createRosterSetup } from "../src/server/clearance/roster-setup";
import { createClearanceInitialization } from "../src/server/clearance/initialization";
import { openAtomicOfficerApplication } from "../src/server/clearance/atomic-officer-application";
import { clearancePrintHttpResponse } from "../src/server/clearance/print-http";
import {
  officerHttpResponse,
  type OfficerHttpDependencies,
} from "../src/server/clearance/officer-http-host";
import { createOfficerHttpClient } from "../src/components/admin/clearance/officer-http-client";
import { createOperationalClearanceReaders } from "../src/server/clearance/operational-readers";
const migrationDirectory = new URL("../supabase/migrations/", import.meta.url);
const collegeRemoval = new URL("20261130000401_remove_college.sql", migrationDirectory);
const clearanceAccess = new URL("20261130000501_clearance_remove_offices.sql", migrationDirectory);
it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "full-schema store-shaped attendance and payment evidence support safe off-system verification",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ process.env.CLEARANCE_PGLITE_MODULE!);
    const db = new PGlite();
    const failures: { sql: string; code: string; message: string }[] = [];
    try {
      await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
grant usage on schema public to anon,authenticated,service_role;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());`);
      const migrations = readdirSync(migrationDirectory)
        .filter((file) => file.endsWith(".sql"))
        .sort();
      const base = migrations.filter((file) => file < "20261130000401");
      for (const file of base)
        await db.exec(readFileSync(new URL(file, migrationDirectory), "utf8"));
      await db.exec(readFileSync(collegeRemoval, "utf8"));
      await db.exec(readFileSync(clearanceAccess, "utf8"));
      for (const file of migrations.filter(
        (name) => name > "20261130000501_clearance_remove_offices.sql",
      ))
        await db.exec(readFileSync(new URL(file, migrationDirectory), "utf8"));
      const [source] = (
        await db.query(`
          select pg_get_functiondef('public.clearance_read_scoped_source(uuid,text,text,text,uuid)'::regprocedure) as reader,
                 pg_get_functiondef('public.clearance_account_session_can_access(text,text)'::regprocedure) as authority
        `)
      ).rows as { reader: string; authority: string }[];
      expect(source.reader).toContain(
        "public.clearance_account_session_can_access(p_actor,p_term)",
      );
      expect(source.reader).toContain("c.term_id is distinct from p_term");
      expect(source.reader).not.toMatch(/['"]college['"]/i);
      expect(source.authority).toContain("'clearance'=any(a.sections)");
      expect(source.authority).toContain("claims->>'clearance_term'=p_term");
      await db.exec(
        "revoke select on pg_catalog.pg_largeobject from public;create role journey_operator login noinherit;grant fte_clearance_operator to journey_operator;create role journey_runtime login noinherit;grant fte_clearance_runtime to journey_runtime;",
      );
      const actor = "primary:00000000-0000-4000-8000-000000000010";
      await db.exec("insert into councils(id,name) values('fte-ssc','Synthetic FTE SSC')");
      await db.query(
        "insert into admin_primary_accounts(id,council_id,username,password_hash) values($1,'fte-ssc','evidence-admin',$2)",
        [actor.slice(8), `scrypt$${"ab".repeat(16)}$${"cd".repeat(64)}`],
      );
      await db.exec(
        "insert into academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on) values('term','fte-ssc','term','2026-2027','First Semester','2026-08-01','2026-12-20')",
      );
      const currentActor = actor;
      const session = async () => ({
        subject: currentActor,
        primaryEpoch: 1,
        sessionScope: "a".repeat(64),
      });
      let busy = false;
      const poolFor = (login: string) => ({
        connect: async () => {
          if (busy) throw Error("nested checkout");
          busy = true;
          return {
            query: async (sql: string, values?: readonly unknown[]) => {
              if (sql === "BEGIN") await db.exec("SET SESSION AUTHORIZATION " + login);
              const result = await db
                .query(sql, values as never)
                .catch((error: { code: string; message: string }) => {
                  failures.push({ sql, code: error.code, message: error.message });
                  throw error;
                });
              if (sql === "COMMIT" || sql === "ROLLBACK")
                await db.exec("SET SESSION AUTHORIZATION postgres;RESET ROLE");
              return result;
            },
            release: () => {
              busy = false;
            },
          };
        },
      });
      const pool = poolFor("journey_operator");
      const scope = {
        termId: "term",
        templateId: "template",
        termLabel: "First Semester AY 2026-2027",
      };
      let sessionKey = "";
      const rosterActions = new Set([
        "preview_roster",
        "stage_roster",
        "inspect_roster",
        "confirm_roster",
      ]);
      const send = async (action: string, fields: Record<string, unknown> = {}) => {
        const request = new Request(
          rosterActions.has(action)
            ? "https://synthetic.test/api/admin/settings/roster"
            : "https://synthetic.test/setup",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              action,
              ...(action === "bootstrap" ? {} : { sessionKey }),
              ...fields,
            }),
          },
        );
        const response = rosterActions.has(action)
          ? await rosterSettingsHttpResponse(request, scope, {
              guard: async () => {},
              readSession: session,
              open: async (s) => {
                const context = createOperatorContextAccess(actor, session, pool, scope);
                return {
                  readRosterState: async () => ({
                    roster: (await context.read()).roster,
                    pendingHandles: [],
                  }),
                  roster: createRosterSetup({
                    actor,
                    termId: "term",
                    sessionScope: s.sessionScope,
                    pool,
                    readSession: session,
                    resolveUnscopedIdentities: true,
                    preview: {
                      readGrants: async () => (await context.read()).grants,
                      readDirectory: async (a, t, ids = []) => {
                        if (!ids.length) {
                          return {
                            termId: t,
                            revision: String((await context.read()).roster.revision),
                            references: [],
                          };
                        }
                        const c = await readOperatorRosterSnapshot(a, session, pool, t, ids);
                        return {
                          termId: t,
                          revision: String(c.revision),
                          references: c.identities,
                        };
                      },
                    },
                    readSnapshot: (a, t, ids) =>
                      readOperatorRosterSnapshot(a, session, pool, t, ids),
                  }),
                };
              },
            })
          : await operatorHttpResponse(request, scope, {
              guard: async () => {},
              readSession: session,
              open: async () => {
                const context = createOperatorContextAccess(actor, session, pool, scope);
                return {
                  sourceCatalog: async () => (await context.read()).sources,
                  configuration: createConfigurationWorkflow({
                    repository: context.repository,
                    session,
                    grants: async () => context.current().grants,
                    review: async (d, a) => reviewOperatorConfiguration(d, context.current(), a),
                  }),
                  initialization: createClearanceInitialization(actor, session, pool),
                };
              },
            });
        const body = await response.json();
        expect(response.status, JSON.stringify(body)).toBe(200);
        sessionKey = body.sessionKey;
        return body.result;
      };
      const eventId = "00000000-0000-4000-8000-000000000060";
      const sessionId = "00000000-0000-4000-8000-000000000061";
      const payableId = "00000000-0000-4000-8000-000000000062";
      await db.exec(
        "insert into academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on) values('other-term','fte-ssc','other-term','2026-2027','Second Semester','2027-01-01','2027-05-20');insert into events(id,council_id,term_id,slug,title,event_date) values('public-event','fte-ssc','term','public-event','Synthetic assembly','2026-01-01')",
      );
      const eventData = parseAttendanceEvent({
        title: "Synthetic assembly",
        date: "2026-01-01",
        venue: "Hall",
        description: "Synthetic only",
        status: "closed",
        fields: ["name"],
        publicEventId: "public-event",
        sessions: [
          {
            id: sessionId,
            title: "Assembly",
            opensAt: "2026-01-01T00:00:00Z",
            closesAt: "2026-01-01T01:00:00Z",
          },
        ],
        roster: [
          { studentId: "S-1", name: "Synthetic One" },
          { studentId: "S-2", name: "Other Student" },
        ],
        requiredAttendees: { mode: "all" },
        finePerAbsenceCentavos: 0,
      });
      const service = async (sql: string, values: unknown[]) => {
        await db.exec("set role service_role");
        try {
          return (await db.query(sql, values)).rows[0]?.result;
        } finally {
          await db.exec("reset role");
        }
      };
      await service("select create_event_attendance($1,$2,$3,$4) result", [
        eventId,
        "A".repeat(32),
        JSON.stringify(eventData),
        actor,
      ]);
      await service(
        "select record_event_attendance($1,1,$2,$3,'manual',$4,'Reviewed paper attendance',null) result",
        [eventId, sessionId, JSON.stringify(eventData.roster[0]), actor],
      );
      let payable = (await service("select council_payment_save_payable($1,0,$2) result", [
        JSON.stringify({
          ...paymentFixtures()[0],
          id: payableId,
          version: 1,
          title: "Synthetic dues",
          slug: "synthetic-dues",
          pricing: "fixed",
          priceCents: 10000,
          optionGroups: [],
          variants: [],
          goods: false,
          termId: "term",
          councilId: "fte-ssc",
          clearanceTermMappingConfirmed: true,
        }),
        actor,
      ])) as Payable;
      const prepared = prepareSubmission(
        payable,
        {
          identity: {
            studentId: "S-1",
            name: "Synthetic One",
            program: "BEED",
            year: "1",
            section: "A",
          },
          lines: [{ quantity: 1 }],
          methodId: "cash",
          transactionReference: "TEST-RECEIPT-ONE",
          paidCents: 12000,
          consent: true,
        },
        [],
        true,
      );
      const receipt = {
        ...prepared,
        id: "00000000-0000-4000-8000-000000000063",
        reference: "PAY-TEST-0001",
        proofPath: "",
        audit: [],
      };
      await service("select council_payment_submit($1,$2) result", [
        JSON.stringify(receipt),
        actor,
      ]);
      await send("bootstrap");

      const draft = {
        templateId: "template",
        termId: "term",
        revision: 1,
        term: scope.termLabel,
        applicableGroups: [WHOLE_TERM_ROSTER_GROUP],
        requirements: [
          {
            id: "dues",
            sourceId: payableId,
            label: "Dues",
            kind: "payment",
            manualVerification: true,
            verificationGuidance: "Inspect paper receipt",
            chargeCents: 10000,
          },
          {
            id: "assembly",
            sourceId: eventId,
            label: "Assembly",
            kind: "attendance",
            manualVerification: true,
            verificationGuidance: "Inspect signed attendance",
          },
        ],
        signoffRoles: ["FTE SSC"],
      };
      const staged = await send("stage_configuration", { draft, expectedRevision: 0 });
      const handle = "00000000-0000-4000-8000-000000000020";
      await db.exec(
        "insert into clearance_roster_identities(student_id,display_name) values('S-1','Synthetic One');insert into clearance_roster_memberships(term_id,student_id) values('other-term','S-1')",
      );
      const roster = await send("stage_roster", {
        handle,
        input: {
          termId: "term",
          rows: [{ studentId: "S-1", name: "Synthetic One" }],
          resolutions: [],
        },
        attestations: [
          { row: 1, studentId: "S-1", evidenceReference: "Synthetic exact ID inspected" },
        ],
      });
      expect(roster).not.toHaveProperty("newIdentities");
      expect(roster.newMemberships).toBe(1);
      expect((await send("inspect_roster", { handle })).digest).toBe(roster.digest);
      expect(
        (
          await send("confirm_roster", {
            handle,
            digest: roster.digest,
            reviewedExactIds: true,
            confirmedImport: true,
          })
        ).status,
      ).toBe("applied");
      expect((await send("inspect_roster", { handle })).status).toBe("applied");
      const approved = await send("approve_configuration", {
        revision: 1,
        draftDigest: staged.digest,
        confirmed: true,
      });
      await send("publish_configuration", {
        revision: 1,
        approvedDigest: approved.digest,
        expectedActiveDigest: null,
        confirmed: true,
      });
      const plan = await send("plan_initialization");
      const requestId = "00000000-0000-4000-8000-000000000030";
      const initialized = await send("initialize", {
        requestId,
        plan,
        reviewedExactStudents: true,
        initializeEmptyCases: true,
      });
      expect(initialized.insertedCases).toBe(1);
      expect((await send("recover_initialization", { requestId })).status).toBe("committed");
      const records = await db.query("select state from clearance_cases");
      expect(records.rows).toHaveLength(1);
      expect(records.rows[0].state.signoffs).toEqual([]);
      expect(records.rows[0].state.overrides).toEqual([]);
      const runtimeScope = {
        ...scope,
        templateRevision: 1,
        templateLabel: "Synthetic",
        role: "FTE SSC",
      };
      const readers = createOperationalClearanceReaders(runtimeScope, {
        pool: poolFor("journey_runtime"),
        readSession: session,
        now: () => new Date().toISOString(),
      });
      expect(await readers.listCaseIds(actor, runtimeScope)).toHaveLength(1);
      const runtimePool = poolFor("journey_runtime");
      const httpDeps: OfficerHttpDependencies = {
        guard: async () => {},
        open: async (_request, options) => {
          const deps = {
            pool: runtimePool,
            readSession: session,
            now: () => new Date().toISOString(),
          };
          const scoped = createOperationalClearanceReaders(runtimeScope, {
            ...deps,
            afterCaseId: options.afterCaseId,
          });
          const opened = await openAtomicOfficerApplication(
            runtimeScope,
            { ...deps, ...scoped, assertMutationRequest: async () => {} },
            options,
          );
          return { ...opened, pageInfo: scoped.readPageInfo() };
        },
      };
      const officerHttp = (request: Request) => officerHttpResponse(request, httpDeps);
      const print = async (caseId: string, afterCaseId: string | null = null) =>
        clearancePrintHttpResponse(
          new Request("https://synthetic.test/print", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ caseId, afterCaseId }),
          }),
          httpDeps,
        );
      const readPrint = async (caseId: string) => {
        const before = (await db.query("select id,version,state from clearance_cases order by id"))
          .rows;
        const audits = (
          await db.query("select * from clearance_case_audit order by case_id,version")
        ).rows;
        const fences = (
          await db.query("select * from clearance_request_fences order by case_id,request_id")
        ).rows;
        const response = await print(caseId);
        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).toBe("private, no-store");
        expect(response.headers.get("referrer-policy")).toBe("no-referrer");
        expect(
          (await db.query("select id,version,state from clearance_cases order by id")).rows,
        ).toEqual(before);
        expect(
          (await db.query("select * from clearance_case_audit order by case_id,version")).rows,
        ).toEqual(audits);
        expect(
          (await db.query("select * from clearance_request_fences order by case_id,request_id"))
            .rows,
        ).toEqual(fences);
        return (await response.json()).result;
      };
      const transport: typeof fetch = async (_url, init) => {
        const response = await officerHttp(new Request("https://synthetic.test/desk", init));
        return response;
      };
      const boot = await officerHttp(
        new Request("https://synthetic.test/desk", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "bootstrap" }),
        }),
      );
      expect(boot.status).toBe(200);
      const page = (await boot.json()).result;
      const client = createOfficerHttpClient("/desk", page, transport);
      const target = page.initialCases[0];
      await db.exec("begin;set local role fte_clearance_runtime");
      try {
        await db.query("select set_config('request.jwt.claims',$1,true)", [
          JSON.stringify({
            role: "authenticated",
            sub: actor,
            clearance_subject: actor,
            clearance_term: scope.termId,
            clearance_session_epoch: "1",
          }),
        ]);
        const result = await db.query(
          "select clearance_read_scoped_source($1,$2,$3,'assembly',$4) result",
          [target.id, actor, scope.termId, eventId],
        );
        expect(result.rows[0].result).toMatchObject({ kind: "attendance" });
        expect(JSON.stringify(result.rows[0].result)).not.toMatch(/"college"\s*:/);
      } finally {
        await db.exec("rollback");
      }
      expect(await readPrint(target.id)).toMatchObject({
        caseId: target.id,
        revision: 0,
        termLabel: scope.termLabel,
        student: { id: "S-1", name: "Synthetic One", programAndYear: "Not recorded" },
        finances: { collectiblesCents: 10000, balanceCents: 0, finesCents: null },
        signoffRoles: ["FTE SSC"],
        review: { status: "awaiting_signoffs" },
      });
      expect((await print(target.id, target.id)).status).toBe(403);
      expect((await print("00000000-0000-4000-8000-000000000099")).status).toBe(403);
      await db.query("update admin_primary_accounts set session_epoch=2 where id=$1", [
        actor.slice(8),
      ]);
      expect((await print(target.id)).status).toBe(503);
      await db.query("update admin_primary_accounts set session_epoch=1 where id=$1", [
        actor.slice(8),
      ]);

      expect(
        target.evaluation.requirements.map((r: { id: string; status: string }) => [r.id, r.status]),
      ).toEqual([
        ["dues", "satisfied"],
        ["assembly", "satisfied"],
      ]);
      expect(target.evaluation.requirements[0].balanceCents).toBe(0);
      // Actual source mutations remain conservative: unsynced devices are
      // provisional, corrections create an outstanding attendance obligation,
      // and neither refunded nor unverified receipts count as payment.
      await service("select prepare_event_attendance_device($1,$2,'synthetic-device') result", [
        eventId,
        actor,
      ]);
      expect((await client.onRefresh(target.id)).evaluation.requirements[1].status).toBe("unknown");
      await service(
        "select release_event_attendance_device($1,$2,'synthetic-device',$2,'Synthetic device reconciled') result",
        [eventId, actor],
      );
      const recordId = (
        await db.query("select id from event_attendance_records where event_id=$1", [eventId])
      ).rows[0].id;
      await service(
        "select record_event_attendance($1,1,$2,$3,'manual',$4,'Synthetic correction',$5) result",
        [eventId, sessionId, JSON.stringify(eventData.roster[0]), actor, recordId],
      );
      expect((await client.onRefresh(target.id)).evaluation.requirements[1].status).toBe(
        "outstanding",
      );
      await service(
        "select record_event_attendance($1,1,$2,$3,'manual',$4,'Reviewed corrected attendance',null) result",
        [eventId, sessionId, JSON.stringify(eventData.roster[0]), actor],
      );
      const refunded = transitionSubmission(
        receipt,
        { version: receipt.version, action: "refunded", reason: "Synthetic refund" },
        actor,
      );
      await service("select council_payment_update($1,$2,$3) result", [
        JSON.stringify(refunded),
        receipt.version,
        actor,
      ]);
      const unpaid = await client.onRefresh(target.id);
      expect(unpaid.evaluation.requirements[0]).toMatchObject({
        status: "outstanding",
        balanceCents: 10000,
      });
      const digital = {
        ...prepareSubmission(
          payable,
          {
            identity: receipt.identity,
            lines: [{ quantity: 1 }],
            methodId: "gcash",
            transactionReference: "SYNTHETIC-DIGITAL-RECEIPT",
            paidCents: 10000,
            consent: true,
          },
          [refunded],
        ),
        id: "00000000-0000-4000-8000-000000000064",
        reference: "PAY-TEST-0002",
        proofPath: "synthetic/proof.png",
        audit: [],
      };
      await service("select council_payment_submit($1,'payer') result", [JSON.stringify(digital)]);
      const pending = await client.onRefresh(target.id);
      expect(pending.evaluation.requirements[0]).toMatchObject({
        status: "unknown",
        balanceCents: null,
      });
      const confirmed = transitionSubmission(
        digital,
        { version: digital.version, action: "verified" },
        actor,
      );
      await service("select council_payment_update($1,$2,$3) result", [
        JSON.stringify(confirmed),
        digital.version,
        actor,
      ]);
      expect(
        (await client.onRefresh(target.id)).evaluation.requirements.map((r) => r.status),
      ).toEqual(["satisfied", "satisfied"]);
      // A normal confirmed payable remapping makes this old-term source unreadable.
      payable = await service("select council_payment_save_payable($1,$2,$3) result", [
        JSON.stringify({
          ...payable,
          version: payable.version + 1,
          termId: "other-term",
          clearanceTermMappingConfirmed: true,
        }),
        payable.version,
        actor,
      ]);
      const unavailable = await client.onRefresh(target.id);
      expect(unavailable.evaluation.requirements[0].status).toBe("unknown");
      expect(unavailable.evaluation.requirements[1].status).toBe("satisfied");
      await db.query("update admin_primary_accounts set session_epoch=2 where id=$1", [
        actor.slice(8),
      ]);
      await expect(
        client.onVerifyManual!({
          caseId: target.id,
          action: "verify_manual",
          requirementId: "dues",
          reason: "Synthetic denied verification",
          evidenceDescription: "Synthetic paper",
          expectedVersion: 0,
          expectedEvaluationToken: unavailable.evaluation.evaluationToken,
          requestId: "not-authorized",
        }),
      ).rejects.toThrow();
      expect((await db.query("select count(*)::int n from clearance_case_audit")).rows[0].n).toBe(
        0,
      );
      expect(
        (await db.query("select count(*)::int n from clearance_request_fences")).rows[0].n,
      ).toBe(0);
      await db.query("update admin_primary_accounts set session_epoch=1 where id=$1", [
        actor.slice(8),
      ]);
      const verified = await client.onVerifyManual!({
        caseId: target.id,
        action: "verify_manual",
        requirementId: "dues",
        reason: "Checked approved paper receipt",
        evidenceDescription: "Synthetic signed receipt for this term",
        expectedVersion: unavailable.revision,
        expectedEvaluationToken: unavailable.evaluation.evaluationToken,
        requestId: "verify-remapped-source-off-system",
      });
      expect(verified.item.evaluation.requirements[0].status).toBe("manually_verified");
      expect(verified.item.evaluation.requirements[1].status).toBe("satisfied");
      expect(verified.item.revision).toBe(1);
      expect(await readPrint(target.id)).toMatchObject({
        revision: 1,
        finances: { collectiblesCents: null, balanceCents: null, finesCents: null },
        review: { status: "awaiting_signoffs" },
      });
      const signed = await client.onSign({
        caseId: target.id,
        expectedRevision: verified.item.revision,
        evaluationToken: verified.item.evaluation.evaluationToken,
        role: "FTE SSC",
        requestId: "sign-verified-paper-dues",
      });
      expect(signed.item.evaluation.cleared).toBe(true);
      await db.exec(
        "update events set title='Unrelated public title edit' where id='public-event'",
      );
      expect((await client.onRefresh(target.id)).evaluation).toEqual(signed.item.evaluation);
      // Current public-event term/council is part of the source scope and token,
      // not just the operator catalog shown at initial configuration approval.
      await db.exec("update events set term_id='other-term' where id='public-event'");
      const moved = await client.onRefresh(target.id);
      expect(moved.evaluation.requirements[1].status).toBe("unknown");
      expect(moved.evaluation.cleared).toBe(false);
      expect(moved.evaluation.staleSignoffRoles).toEqual(["FTE SSC"]);
      const attendanceVerified = await client.onVerifyManual!({
        caseId: target.id,
        action: "verify_manual",
        requirementId: "assembly",
        reason: "Checked signed attendance for the approved term",
        evidenceDescription: "Synthetic paper attendance sheet",
        expectedVersion: moved.revision,
        expectedEvaluationToken: moved.evaluation.evaluationToken,
        requestId: "verify-moved-attendance-off-system",
      });
      expect(attendanceVerified.item.evaluation.requirements.map((r) => r.status)).toEqual([
        "manually_verified",
        "manually_verified",
      ]);
      const final = await client.onSign({
        caseId: target.id,
        expectedRevision: attendanceVerified.item.revision,
        evaluationToken: attendanceVerified.item.evaluation.evaluationToken,
        role: "FTE SSC",
        requestId: "sign-two-verified-paper-sources",
      });
      expect(final.item.revision).toBe(4);
      expect(final.item.evaluation.cleared).toBe(true);
      const slip = await readPrint(target.id);
      expect(slip.review).toMatchObject({
        status: "cleared",
        signoffs: [{ role: "FTE SSC", status: "current" }],
      });
      expect(JSON.stringify(slip)).not.toContain("Synthetic paper attendance sheet");
      const audit = (
        await db.query("select action,detail from clearance_case_audit order by version")
      ).rows;
      expect(audit.map((r: { action: string }) => r.action)).toEqual([
        "verify_manual",
        "sign",
        "verify_manual",
        "sign",
      ]);
      expect(JSON.stringify(audit)).toContain("Synthetic paper attendance sheet");
      expect(
        (
          await db.query(
            "select count(*)::int n from clearance_request_fences where status='pending'",
          )
        ).rows[0].n,
      ).toBe(0);
      // Restoring source availability never silently preserves an old manual
      // verification or signature against newly observable electronic evidence.
      await db.exec("update events set term_id='term' where id='public-event'");
      const restored = await client.onRefresh(target.id);
      expect(restored.evaluation.requirements[1]).toMatchObject({
        status: "satisfied",
        staleOverride: true,
      });
      expect(restored.evaluation.cleared).toBe(false);
      if (process.env.FTE_INGESTION_EVIDENCE)
        writeFileSync(
          process.env.FTE_INGESTION_EVIDENCE,
          JSON.stringify(
            {
              healthy: target.evaluation,
              unavailable: unavailable.evaluation,
              verified: verified.item.evaluation,
              moved: moved.evaluation,
              final: final.item.evaluation,
              restored: restored.evaluation,
              audit,
            },
            null,
            2,
          ),
        );
    } finally {
      if (process.env.FTE_INGESTION_FAILURES)
        writeFileSync(process.env.FTE_INGESTION_FAILURES, JSON.stringify(failures, null, 2));
      await db.close();
    }
  },
  120_000,
);
