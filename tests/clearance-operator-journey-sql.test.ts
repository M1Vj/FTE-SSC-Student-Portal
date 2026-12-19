import { it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { readFileSync } from "node:fs";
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
import { officerHttpResponse } from "../src/server/clearance/officer-http-host";
import { createOfficerHttpClient } from "../src/components/admin/clearance/officer-http-client";
import { createOperationalClearanceReaders } from "../src/server/clearance/operational-readers";
it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "fresh HTTP operator configuration, roster, initialization and separate runtime read use actual SQL",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ process.env.CLEARANCE_PGLITE_MODULE!);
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
create table event_attendance_prepared_devices(event_id uuid,actor text,device_id text);
create table academic_terms(id text primary key,council_id text,name text,academic_year text);
create table events(id text primary key,council_id text,term_id text);`);
      for (const file of [
        "20261109000001_clearance_foundation.sql",
        "20261109000002_clearance_atomic_commit.sql",
        "20261109000003_clearance_scoped_source_read.sql",
        "20261109000005_clearance_request_recovery.sql",
        "20261109000006_clearance_durable_fence.sql",
        "20261110000001_roster_plan_storage.sql",
        "20261110000002_roster_atomic_apply.sql",
        "20261110000003_clearance_configuration_versions.sql",
        "20261110000004_roster_recovery_journal.sql",
        "20261110000005_clearance_approved_commit_fence.sql",
        "20261110000006_clearance_officer_reads.sql",
        "20261110000007_clearance_initialization.sql",
        "20261110000008_clearance_runtime_role.sql",
        "20261110000009_clearance_operator_context.sql",
        "20261110000011_roster_setup_requests.sql",
        "20261110000012_clearance_operator_role.sql",
      ])
        await db.exec(
          readFileSync(new URL("../supabase/migrations/" + file, import.meta.url), "utf8"),
        );
      await db.exec(
        "revoke select on pg_catalog.pg_largeobject from public;create role journey_operator login noinherit;grant fte_clearance_operator to journey_operator;create role journey_runtime login noinherit;grant fte_clearance_runtime to journey_runtime;",
      );
      const actor = "officer:00000000-0000-4000-8000-000000000010";
      await db.query("insert into admin_accounts values($1,'fte-ssc',true,1)", [actor.slice(8)]);
      await db.exec(
        "insert into academic_terms values('term','fte-ssc','First semester','2026-2027')",
      );
      for (const action of ["read", "configure", "verify_manual"])
        await db.query(
          "insert into clearance_access_grants(subject,term_id,action) values($1,'term',$2)",
          [actor, action],
        );
      await db.query(
        "insert into clearance_access_grants(subject,term_id,action,signoff_role) values($1,'term','sign','FTE SSC')",
        [actor],
      );
      await db.query("insert into clearance_roster_import_grants values($1,'term',true)", [actor]);
      const session = async () => ({
        subject: actor,
        officerEpoch: 1,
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
              const result = await db.query(sql, values as never);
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
        termLabel: "First semester AY 2026-2027",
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
      await send("bootstrap");
      const draft = {
        templateId: "template",
        termId: "term",
        revision: 1,
        term: scope.termLabel,
        applicableGroups: [WHOLE_TERM_ROSTER_GROUP],
        requirements: [
          {
            id: "manual",
            sourceId: "paper",
            label: "Paper verification",
            kind: "manual",
            manualVerification: true,
            verificationGuidance: "Inspect synthetic paper evidence",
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
      expect(roster.newIdentities).toBe(0);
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
      const officerHttp = (request: Request) =>
        officerHttpResponse(request, {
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
        });
      const transport: typeof fetch = async (_url, init) =>
        officerHttp(new Request("https://synthetic.test/desk", init));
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
      const verified = await client.onVerifyManual!({
        caseId: target.id,
        action: "verify_manual",
        requirementId: "manual",
        reason: "Reviewed synthetic paper",
        evidenceDescription: "Synthetic evidence only",
        expectedVersion: target.revision,
        expectedEvaluationToken: target.evaluation.evaluationToken,
        requestId: "journey-manual",
      });
      expect(verified.item.revision).toBe(1);
      let lost = true;
      const lossy: typeof fetch = async (url, init) => {
        const response = await transport(url, init);
        if (lost) {
          lost = false;
          throw Error("lost HTTP response");
        }
        return response;
      };
      const lossClient = createOfficerHttpClient("/desk", page, lossy);
      const sign = {
        caseId: target.id,
        expectedRevision: 1,
        evaluationToken: verified.item.evaluation.evaluationToken,
        role: "FTE SSC",
        requestId: "journey-sign",
      };
      await expect(lossClient.onSign(sign)).rejects.toThrow();
      const refreshed = await client.onRefresh(target.id);
      expect(refreshed.revision).toBe(2);
      await expect(lossClient.onSign(sign)).rejects.toThrow();
      expect((await client.onRefresh(target.id)).revision).toBe(2);
      await db.exec("SET SESSION AUTHORIZATION journey_runtime;SET ROLE fte_clearance_runtime");
      await expect(
        db.query("select public.clearance_operator_context($1,$2,$3)", [actor, "term", "template"]),
      ).rejects.toThrow();
      await db.exec(
        "SET SESSION AUTHORIZATION postgres;RESET ROLE;SET SESSION AUTHORIZATION journey_operator;SET ROLE fte_clearance_operator",
      );
      await expect(
        db.query("select public.clearance_read_atomic_case($1,$2)", [
          "00000000-0000-4000-8000-000000000001",
          actor,
        ]),
      ).rejects.toThrow();
    } finally {
      await db.close();
    }
  },
  30000,
);
