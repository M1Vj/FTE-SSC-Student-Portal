import { it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { readFileSync, readdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { testTempPath } from "./fixtures/temporary-directory";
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
  "full-schema terminal request resolution fences delayed executions and preserves decisions",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ process.env.CLEARANCE_PGLITE_MODULE!);
    const dataDir = mkdtempSync(testTempPath("fte-candidate-durable-"));
    let db = new PGlite(dataDir);
    const checkpoints: string[] = [];
    let expectedAccounts = 1;
    const restart = async (label: string) => {
      await db.close();
      db = new PGlite(dataDir);
      await db.waitReady;
      expect(
        (await db.query("select count(*)::int as n from admin_primary_accounts")).rows[0].n,
      ).toBe(expectedAccounts);
      checkpoints.push(label);
    };
    try {
      await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
grant usage on schema public to anon,authenticated,service_role;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());`);
      const migrationDirectory = new URL("../supabase/migrations/", import.meta.url);
      for (const file of readdirSync(migrationDirectory)
        .filter((name) => name.endsWith(".sql"))
        .sort())
        await db.exec(readFileSync(new URL(file, migrationDirectory), "utf8"));
      await db.exec(
        "revoke select on pg_catalog.pg_largeobject from public;create role journey_operator login noinherit;grant fte_clearance_operator to journey_operator;create role journey_runtime login noinherit;grant fte_clearance_runtime to journey_runtime;",
      );
      const actor = "primary:00000000-0000-4000-8000-000000000010";
      const sectionOfficer = "officer:00000000-0000-4000-8000-000000000015";
      const addPrimary = (principal: string, username: string) =>
        db.query(
          "insert into admin_primary_accounts(id,council_id,username,password_hash) values($1,'fte-ssc',$2,$3)",
          [principal.slice(8), username, `scrypt$${"ab".repeat(16)}$${"cd".repeat(64)}`],
        );
      await db.exec("insert into councils(id,name) values('fte-ssc','Synthetic FTE SSC')");
      await addPrimary(actor, "request-author");
      await db.query(
        "insert into admin_accounts(id,council_id,email,active,session_epoch,sections) values($1,'fte-ssc','synthetic-one@example.invalid',true,1,'{dashboard,clearance}')",
        [sectionOfficer.slice(8)],
      );
      await db.exec(
        "insert into academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on) values('term','fte-ssc','term','2026-2027','First Semester','2026-08-01','2026-12-20')",
      );
      await db.query(
        "insert into clearance_access_grants(subject,term_id,action) values($1,'term','resolve_request')",
        [sectionOfficer],
      );
      let currentActor = actor;
      const session = async () => ({
        subject: currentActor,
        ...(currentActor.startsWith("primary:") ? { primaryEpoch: 1 } : { officerEpoch: 1 }),
        sessionScope: "a".repeat(64),
      });
      let busy = false;
      let interruptAfterAdmission = false;
      let admissionInterrupted = false;
      let decisionCommitCalls = 0;
      const poolFor = (login: string) => ({
        connect: async () => {
          if (busy) throw Error("nested checkout");
          busy = true;
          let preparedAdmission = false;
          return {
            query: async (sql: string, values?: readonly unknown[]) => {
              if (sql === "BEGIN") await db.exec("SET SESSION AUTHORIZATION " + login);
              if (sql.startsWith("SELECT public.clearance_commit_case(")) decisionCommitCalls++;
              const result = await db.query(sql, values as never);
              if (sql.startsWith("SELECT public.clearance_prepare_request("))
                preparedAdmission = true;
              if (sql === "COMMIT" || sql === "ROLLBACK")
                await db.exec("SET SESSION AUTHORIZATION postgres;RESET ROLE");
              if (sql === "COMMIT" && preparedAdmission && interruptAfterAdmission) {
                // The admission transaction has committed, but the caller has
                // not received its result and no decision transaction began.
                interruptAfterAdmission = false;
                admissionInterrupted = true;
                await restart("interrupted:durable-admission-before-decision");
                throw Error("Injected lost admission connection after durable COMMIT");
              }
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
        await restart("operator:" + action);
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
      const transport: typeof fetch = async (_url, init) => {
        const response = await officerHttp(new Request("https://synthetic.test/desk", init));
        await restart("officer:" + JSON.parse(String(init?.body)).action);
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
      await restart("officer:bootstrap");
      const page = (await boot.json()).result;
      const client = createOfficerHttpClient("/desk", page, transport);
      const target = page.initialCases[0];
      const manualRequest = {
        caseId: target.id,
        action: "verify_manual" as const,
        requirementId: "manual",
        reason: "Reviewed synthetic paper",
        evidenceDescription: "Synthetic evidence only",
        expectedVersion: 0,
        expectedEvaluationToken: target.evaluation.evaluationToken,
        requestId: "abandoned-admission",
      };
      const raw = async (
        action: string,
        fields: Record<string, unknown>,
        key = page.sessionKey,
      ) => {
        const response = await officerHttp(
          new Request("https://synthetic.test/desk", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              action,
              ...(action === "bootstrap" ? {} : { sessionKey: key }),
              ...fields,
            }),
          }),
        );
        await restart("resolution:" + action);
        return response;
      };
      const casesAndAudit = async () => ({
        cases: (await db.query("select id,version,state from clearance_cases order by id")).rows,
        audit: (await db.query("select * from clearance_case_audit order by case_id,version")).rows,
      });
      const rpc = async (
        sql: string,
        values: unknown[],
        identity = currentActor,
        sub = identity,
        epoch = "1",
      ) => {
        await db.exec(
          "SET SESSION AUTHORIZATION journey_runtime;BEGIN;SET LOCAL ROLE fte_clearance_runtime",
        );
        try {
          await db.query("select set_config('request.jwt.claims',$1,true)", [
            JSON.stringify({
              role: "authenticated",
              sub,
              clearance_subject: identity,
              clearance_session_epoch: epoch,
              clearance_term: "term",
            }),
          ]);
          const result = await db.query(sql, values);
          await db.exec("COMMIT");
          return result;
        } catch (error) {
          await db.exec("ROLLBACK");
          throw error;
        } finally {
          await db.exec("SET SESSION AUTHORIZATION postgres;RESET ROLE");
        }
      };
      interruptAfterAdmission = true;
      expect((await raw("verify_manual", { request: manualRequest })).status).toBe(409);
      expect(admissionInterrupted).toBe(true);
      expect(decisionCommitCalls).toBe(0);
      const pristine = await casesAndAudit();
      expect((await client.onInspectFence(target.id)).status).toBe("pending");
      const cancel = {
        caseId: target.id,
        requestId: manualRequest.requestId,
        expectedVersion: 0,
        reason: "Original synthetic save was interrupted before decision execution.",
        confirmed: true as const,
      };
      currentActor = sectionOfficer;
      const ordinaryResponse = await raw("bootstrap", {});
      expect(ordinaryResponse.status).toBe(200);
      const ordinary = (await ordinaryResponse.json()).result;
      expect(ordinary.initialCases[0].canResolveRequests).not.toBe(true);
      expect(
        (await raw("inspect_resolution", { caseId: target.id }, ordinary.sessionKey)).status,
      ).toBe(403);
      expect((await raw("cancel_pending", { request: cancel }, ordinary.sessionKey)).status).toBe(
        403,
      );
      await expect(
        rpc("select clearance_cancel_pending_request($1,$2,$3,$4,$5,$6)", [
          target.id,
          sectionOfficer,
          cancel.requestId,
          0,
          cancel.reason,
          true,
        ]),
      ).rejects.toMatchObject({ code: "P0001" });
      expect(await casesAndAudit()).toEqual(pristine);
      currentActor = actor;
      const review = (await (await raw("inspect_resolution", { caseId: target.id })).json()).result;
      expect(review).toMatchObject({
        status: "pending",
        requestId: cancel.requestId,
        expectedVersion: 0,
        observedVersion: 0,
      });
      expect(Object.keys(review).sort()).toEqual([
        "caseId",
        "createdAt",
        "expectedVersion",
        "observedVersion",
        "requestId",
        "status",
      ]);
      await expect(
        rpc(
          "select clearance_inspect_request_resolution($1,$2)",
          [target.id, actor],
          actor,
          "officer:00000000-0000-4000-8000-000000000099",
        ),
      ).rejects.toMatchObject({ code: "P0001" });
      await expect(
        rpc(
          "select clearance_inspect_request_resolution($1,$2)",
          [target.id, actor],
          actor,
          actor,
          "2",
        ),
      ).rejects.toMatchObject({ code: "P0001" });
      await db.query("update admin_primary_accounts set session_epoch=2 where id=$1", [
        actor.slice(8),
      ]);
      expect((await raw("cancel_pending", { request: cancel })).ok).toBe(false);
      expect(await casesAndAudit()).toEqual(pristine);
      await db.query("update admin_primary_accounts set session_epoch=1 where id=$1", [
        actor.slice(8),
      ]);
      for (const request of [
        { ...cancel, confirmed: false },
        { ...cancel, reason: "" },
        { ...cancel, reason: " x " },
        { ...cancel, requestId: "absent" },
        { ...cancel, expectedVersion: 1 },
      ])
        expect((await raw("cancel_pending", { request })).ok).toBe(false);
      expect(
        (await db.query("select count(*)::int n from clearance_request_resolutions")).rows[0].n,
      ).toBe(0);
      expect(await casesAndAudit()).toEqual(pristine);
      await db.query(
        "update clearance_cases set state=jsonb_set(state,'{version}','1') where id=$1",
        [target.id],
      );
      expect((await raw("cancel_pending", { request: cancel })).ok).toBe(false);
      await db.query("update clearance_cases set state=$2 where id=$1", [
        target.id,
        JSON.stringify(pristine.cases[0].state),
      ]);
      await db.query(
        "insert into clearance_request_fences(case_id,request_id,actor,command_digest,scope_digest,expected_version,status,committed_version) select case_id,'orphan-commit',actor,command_digest,scope_digest,0,'committed',1 from clearance_request_fences where case_id=$1",
        [target.id],
      );
      expect((await raw("inspect_resolution", { caseId: target.id })).ok).toBe(false);
      expect((await raw("cancel_pending", { request: cancel })).ok).toBe(false);
      await db.query(
        "delete from clearance_request_fences where case_id=$1 and request_id='orphan-commit'",
        [target.id],
      );
      expect((await (await raw("cancel_pending", { request: cancel })).json()).result).toEqual({
        caseId: target.id,
        requestId: cancel.requestId,
        status: "cancelled",
        observedVersion: 0,
        reloadRequired: true,
        automaticRetryAllowed: false,
      });
      const firstResolution = (await db.query("select * from clearance_request_resolutions")).rows;
      expect(firstResolution).toHaveLength(1);
      expect(firstResolution[0]).toMatchObject({
        original_actor: actor,
        resolved_by: actor,
        reason: cancel.reason,
      });
      expect(await casesAndAudit()).toEqual(pristine);
      expect(
        (
          await (
            await raw("cancel_pending", {
              request: {
                ...cancel,
                reason: "A different repeated reason must not replace the audit.",
              },
            })
          ).json()
        ).result.status,
      ).toBe("cancelled");
      expect((await db.query("select * from clearance_request_resolutions")).rows).toEqual(
        firstResolution,
      );
      await expect(
        db.query("update clearance_request_resolutions set reason='replace' where case_id=$1", [
          target.id,
        ]),
      ).rejects.toMatchObject({ code: "55000" });
      await expect(
        db.query("delete from clearance_request_resolutions where case_id=$1", [target.id]),
      ).rejects.toMatchObject({ code: "55000" });
      expect((await client.onInspectFence(target.id)).status).toBe("clear");
      expect((await raw("verify_manual", { request: manualRequest })).status).toBe(409);
      expect(decisionCommitCalls).toBe(0);

      // A genuine previously admitted application is kept alive to model a delayed
      // original request, independently of the lost-admission-response scenario.
      const delayed = { ...manualRequest, requestId: "delayed-admitted-original" };
      const delayedDeps = {
        pool: runtimePool,
        readSession: session,
        now: () => new Date().toISOString(),
      };
      const delayedApp = await openAtomicOfficerApplication(
        runtimeScope,
        {
          ...delayedDeps,
          ...createOperationalClearanceReaders(runtimeScope, delayedDeps),
          assertMutationRequest: async () => {},
        },
        { loadInitialCases: false },
      );
      expect(await delayedApp.onAdmit(delayed)).toBe(true);
      await restart("delayed-original-admitted");
      const resolver = "primary:00000000-0000-4000-8000-000000000011";
      await addPrimary(resolver, "request-resolver");
      expectedAccounts = 2;
      currentActor = resolver;
      await db.query("update admin_primary_accounts set active=false where id=$1", [
        actor.slice(8),
      ]);
      const resolverBoot = await officerHttp(
        new Request("https://synthetic.test/desk", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "bootstrap" }),
        }),
      );
      expect(resolverBoot.status).toBe(200);
      const resolverPage = (await resolverBoot.json()).result;
      const resolverClient = createOfficerHttpClient("/desk", resolverPage, transport);
      expect((await resolverClient.onInspectFence(target.id)).status).toBe("blocked");
      expect(resolverPage.initialCases[0].canResolveRequests).toBe(true);
      expect((await resolverClient.onInspectResolution!(target.id)).status).toBe("pending");
      const secondCancel = {
        ...cancel,
        requestId: delayed.requestId,
        reason: "Resolve another officer's abandoned synthetic request.",
      };
      let dropCancelResponse = true,
        cancelCalls = 0;
      const lossyResolverClient = createOfficerHttpClient(
        "/desk",
        resolverPage,
        async (url, init) => {
          if (JSON.parse(String(init?.body)).action === "cancel_pending") cancelCalls++;
          const response = await transport(url, init);
          if (dropCancelResponse) {
            dropCancelResponse = false;
            throw Error("lost cancellation HTTP response");
          }
          return response;
        },
      );
      await expect(lossyResolverClient.onCancelPending!(secondCancel)).rejects.toThrow();
      expect(cancelCalls).toBe(1);
      expect((await resolverClient.onInspectResolution!(target.id)).status).toBe("clear");
      const secondResolution = (
        await db.query("select * from clearance_request_resolutions where request_id=$1", [
          delayed.requestId,
        ])
      ).rows;
      expect(secondResolution[0]).toMatchObject({ original_actor: actor, resolved_by: resolver });
      expect((await resolverClient.onCancelPending!(secondCancel)).status).toBe("cancelled");
      expect(
        (
          await db.query("select * from clearance_request_resolutions where request_id=$1", [
            delayed.requestId,
          ])
        ).rows,
      ).toEqual(secondResolution);
      await db.query("update admin_primary_accounts set active=true where id=$1", [actor.slice(8)]);
      currentActor = actor;
      await expect(delayedApp.onVerifyManual!(delayed)).rejects.toThrow();
      expect(decisionCommitCalls).toBe(1); // Reached the protected SQL entry; tombstone rejected it.
      expect(await casesAndAudit()).toEqual(pristine);
      expect((await raw("verify_manual", { request: delayed })).status).toBe(409);
      const fresh = await client.onRefresh(target.id);
      expect(fresh.revision).toBe(0);
      const verified = await client.onVerifyManual!({
        ...manualRequest,
        requestId: "fresh-reviewed-manual",
        expectedEvaluationToken: fresh.evaluation.evaluationToken,
      });
      expect(verified.item.revision).toBe(1);
      const signed = await client.onSign({
        caseId: target.id,
        expectedRevision: 1,
        evaluationToken: verified.item.evaluation.evaluationToken,
        role: "FTE SSC",
        requestId: "fresh-reviewed-sign",
      });
      expect(signed.item.revision).toBe(2);
      const completed = await casesAndAudit();
      expect(completed.audit).toHaveLength(2);
      const committedCancel = { ...cancel, requestId: "fresh-reviewed-manual" };
      expect((await client.onCancelPending!(committedCancel)).status).toBe("committed");
      expect(await casesAndAudit()).toEqual(completed);
      expect(
        (await db.query("select count(*)::int n from clearance_request_resolutions")).rows[0].n,
      ).toBe(2);
      expect(
        (await db.query("select status from clearance_request_fences order by request_id")).rows
          .map((r: { status: string }) => r.status)
          .sort(),
      ).toEqual(["cancelled", "cancelled", "committed", "committed"]);
      expect(completed.cases[0].state.signoffs).toHaveLength(1);
      expect(completed.cases[0].state.overrides).toHaveLength(1);
      if (process.env.CLEARANCE_RESOLUTION_EVIDENCE)
        writeFileSync(
          process.env.CLEARANCE_RESOLUTION_EVIDENCE,
          JSON.stringify(
            {
              base: "47b2c00680a989d55fb7bb3096acf3d166dbdec9",
              dataDir,
              checkpoints,
              fullMigrationHistory: true,
              cancelledRequests: 2,
              decisionAuditRows: 2,
              resolutionAuditRows: 2,
              finalCaseVersion: 2,
              delayedOriginalReachedCommitAndWasRejected: true,
              caveats: [
                "Single-connection PGlite, not native PostgreSQL concurrency",
                "Clean close/reopen, not process-kill/WAL",
                "Synthetic sessions and HTTP guards",
                "No live database or browser",
              ],
            },
            null,
            2,
          ),
        );
    } finally {
      await db.close();
    }
  },
  120000,
);
