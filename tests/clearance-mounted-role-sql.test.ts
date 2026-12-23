import { it, expect, vi, afterEach } from "vitest";
import { scryptSync } from "node:crypto";
import type { ClearanceReadPool } from "../src/server/clearance/transaction-read-transport";
const mounted = vi.hoisted(() => ({
  token: "",
  cookieName: "",
  pool: null as ClearanceReadPool | null,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === mounted.cookieName && mounted.token ? { value: mounted.token } : undefined,
  }),
  headers: async () => new Headers({ host: "localhost:3002" }),
}));
vi.mock("../src/server/clearance/postgres-pool", () => ({
  createClearancePostgresPool: () => mounted.pool,
}));
import { signOfficerSession, officerSessionCookieName } from "../src/lib/auth/officer-session";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  mounted.token = "";
  mounted.pool = null;
});
vi.mock("server-only", () => ({}));
import { readFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAccountSession } from "../src/lib/auth/local-auth";
import { resolvePrimaryAccounts } from "../src/server/admin/primary-accounts";
import { CLEARANCE_SIGNOFF } from "../src/domain/clearance-configuration";
import { evaluateClearance } from "../src/domain/clearance";
import { createHash } from "node:crypto";
import { applyClearanceCommand, newClearanceRecord } from "../src/domain/clearance-commands";
import { canonicalClearanceJson } from "../src/server/clearance/canonical-json";
import {
  bindClearanceAuditCommand,
  clearanceCommandDigest,
  clearanceCommandToWire,
} from "../src/server/clearance/command-binding";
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
import { createOfficerHttpClient } from "../src/components/admin/clearance/officer-http-client";
it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "a clearance account can configure, import and sign with no office or access approval",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ process.env.CLEARANCE_PGLITE_MODULE!);
    const dataDir = mkdtempSync(join(tmpdir(), "fte-clearance-account-"));
    let db = new PGlite(dataDir);
    const checkpoints: string[] = [];
    const expectedAccounts = 1;
    const restart = async (label: string) => {
      await db.close();
      db = new PGlite(dataDir);
      await db.waitReady;
      expect((await db.query("select count(*)::int as n from admin_accounts")).rows[0].n).toBe(
        expectedAccounts,
      );
      checkpoints.push(label);
    };
    try {
      await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
grant usage on schema public to anon,authenticated,service_role;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());`);
      const migrationDirectory = new URL("../supabase/migrations/", import.meta.url);
      const forward = "20261130000501_clearance_remove_offices.sql";
      for (const file of readdirSync(migrationDirectory)
        .filter((name) => name.endsWith(".sql"))
        .sort())
        if (file !== forward)
          await db.exec(readFileSync(new URL(file, migrationDirectory), "utf8"));
      await db.exec(
        "revoke select on pg_catalog.pg_largeobject from public;create role journey_operator login noinherit;grant fte_clearance_operator to journey_operator;create role journey_runtime login noinherit;grant fte_clearance_runtime to journey_runtime;",
      );
      const actor = "officer:00000000-0000-4000-8000-000000000010";
      const primary = "primary:00000000-0000-4000-8000-000000000013";
      const salt = "cd".repeat(16);
      const passwordHash = `scrypt$${salt}$${scryptSync("synthetic-only", Buffer.from(salt, "hex"), 64).toString("hex")}`;
      await db.exec("insert into councils(id,name) values('fte-ssc','Synthetic FTE SSC')");
      await db.query(
        "insert into admin_accounts(id,council_id,email,active,session_epoch,sections,officer_id) values($1,'fte-ssc','synthetic-one@example.invalid',true,1,'{dashboard,clearance}', 'officer-one')",
        [actor.slice(8)],
      );
      await db.exec(
        "insert into academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on) values('term','fte-ssc','term','2026-2027','First Semester','2026-08-01','2026-12-20')",
      );
      await db.exec(
        "insert into officers(id,council_id,term_id,name) values('officer-one','fte-ssc','term','Officer One')",
      );
      await db.query(
        "insert into admin_primary_accounts(id,council_id,username,password_hash) values($1,'fte-ssc','primary-test',$2)",
        [primary.slice(8), passwordHash],
      );
      await db.query(
        "insert into clearance_access_grants(subject,term_id,action,version) select $1,'term',action,3 from unnest(array['revoke','override','verify_manual','resolve_request']) action",
        [actor],
      );
      const databaseAccess = (who: string, requestedTerm = "term") =>
        db.query("select clearance_assert_roster_plan_access($1,$2)", [who, requestedTerm]);
      const claims = async <T>(who: string, term: string, work: () => Promise<T>) => {
        await db.exec("begin");
        try {
          await db.query("select set_config('request.jwt.claims',$1,true)", [
            JSON.stringify({
              role: "authenticated",
              sub: who,
              clearance_subject: who,
              clearance_term: term,
              clearance_session_epoch: "1",
            }),
          ]);
          return await work();
        } finally {
          await db.exec("rollback");
        }
      };
      await expect(claims(actor, "term", () => databaseAccess(actor))).rejects.toThrow(
        /Roster plan access required/,
      );
      expect(
        (
          await db.query(
            "select has_function_privilege('fte_clearance_operator', 'public.clearance_office_administration(text,text,text,text,jsonb)', 'EXECUTE') allowed",
          )
        ).rows,
      ).toEqual([{ allowed: true }]);
      await db.query(
        "insert into clearance_access_grants(subject,term_id,action,signoff_role,version) values($1,'term','read',null,3),($1,'term','configure',null,3),($1,'term','sign',$2,3)",
        [actor, CLEARANCE_SIGNOFF],
      );
      const migration = readFileSync(new URL(forward, migrationDirectory), "utf8");
      await db.exec(migration);
      await db.exec(migration);
      expect(
        (await db.query("select distinct active, version::int from clearance_access_grants")).rows,
      ).toEqual([{ active: false, version: 4 }]);
      await claims(actor, "term", () => databaseAccess(actor));
      await claims(primary, "term", () => databaseAccess(primary));
      await expect(
        claims("env:local-admin", "term", () => databaseAccess("env:local-admin")),
      ).rejects.toThrow(/Operator session required/);
      await expect(claims(actor, "other-term", () => databaseAccess(actor))).rejects.toThrow(
        /Roster plan access required/,
      );
      await expect(databaseAccess(actor)).rejects.toThrow(/Operator session required/);
      await db.exec(
        "insert into councils(id,name) values('other','Other'); insert into academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on) values('foreign-term','other','other','2026-2027','First Semester','2026-08-01','2026-12-20')",
      );
      await expect(
        claims(actor, "foreign-term", () => databaseAccess(actor, "foreign-term")),
      ).rejects.toThrow(/Roster plan access required/);
      expect(
        (
          await db.query(
            "select to_regprocedure('public.clearance_office_administration(text,text,text,text,jsonb)') is null as removed",
          )
        ).rows,
      ).toEqual([{ removed: true }]);
      await db.query(
        "update clearance_access_grants set active=true where subject=$1 and action in ('override','revoke','verify_manual','resolve_request')",
        [actor],
      );
      const effectiveActions = (who: string) =>
        claims(who, "term", async () =>
          (
            (
              await db.query(
                "select action from clearance_effective_grants($1,'term') order by action",
                [who],
              )
            ).rows as { action: string }[]
          ).map(({ action }) => action),
        );
      expect(await effectiveActions(actor)).toEqual(["configure", "read", "sign_all"]);
      expect(await effectiveActions(primary)).toEqual([
        "configure",
        "override",
        "read",
        "resolve_request",
        "revoke",
        "sign_all",
        "verify_manual",
      ]);
      const currentActor = actor;
      const session = async () => ({
        subject: currentActor,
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
        signoffRoles: ["finance"],
      };
      const staged = await send("stage_configuration", { draft, expectedRevision: 0 });
      expect(staged.draft.template.signoffRoles).toEqual([CLEARANCE_SIGNOFF]);
      const handle = "00000000-0000-4000-8000-000000000020";
      await db.exec(
        "insert into clearance_roster_identities(student_id,display_name) values('S-1','Synthetic One');insert into clearance_roster_memberships(term_id,student_id) values('other-term','S-1')",
      );
      const rosterInput = {
        termId: "term",
        rows: [{ studentId: "S-1", name: "Synthetic One" }],
        resolutions: [],
      };
      const previewBefore = await send("preview_roster", { input: rosterInput });
      await db.exec(
        "update clearance_roster_identities set display_name='Other Name' where student_id='S-1'",
      );
      expect(previewBefore).toMatchObject({ candidateCount: 1, unresolvedCount: 0 });
      // The officer learns which row to check, never the name verified elsewhere.
      const conflicted = await send("preview_roster", { input: rosterInput });
      expect(conflicted).toEqual({
        ...previewBefore,
        candidateCount: 0,
        unresolvedCount: 1,
        reviewed: [
          {
            ...previewBefore.reviewed[0],
            status: "needs_review",
            problems: ["verified_name_conflict"],
          },
        ],
      });
      expect(JSON.stringify(conflicted)).not.toContain("Other Name");
      await db.exec(
        "update clearance_roster_identities set display_name='Synthetic One' where student_id='S-1'",
      );
      const roster = await send("stage_roster", {
        handle,
        input: rosterInput,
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
      const records = await db.query("select id,state from clearance_cases");
      expect(records.rows).toHaveLength(1);
      expect(records.rows[0].state.signoffs).toEqual([]);
      expect(records.rows[0].state.overrides).toEqual([]);
      const { id: initializedCaseId, state } = records.rows[0];
      const sqlOverride = (who: string) =>
        claims(who, "term", async () => {
          const grant = {
            actor: who,
            canView: true,
            canOverride: true,
            canRevoke: false,
            canVerifyManual: false,
            signoffRoles: [],
          };
          const draft = {
            action: "hold" as const,
            requirementId: "manual",
            reason: "Synthetic override authorization check",
            expectedVersion: 0,
            expectedEvaluationToken: evaluateClearance(approved.template, "S-1", [], [], [])
              .evaluationToken,
            requestId: "sql-override-check",
          };
          const { record } = applyClearanceCommand(
            state,
            approved.template,
            [],
            grant,
            draft,
            new Date().toISOString(),
          );
          const wire = clearanceCommandToWire(draft);
          const digest = clearanceCommandDigest(initializedCaseId, who, wire);
          const [{ source }] = (
            await db.query("select clearance_source_fingerprint($1,$2) source", [
              initializedCaseId,
              who,
            ])
          ).rows;
          const [{ admitted }] = (
            await db.query("select clearance_prepare_request($1,$2,$3,$4,0) admitted", [
              initializedCaseId,
              who,
              draft.requestId,
              digest,
            ])
          ).rows;
          expect(admitted.status).toBe("admitted");
          return db.query("select clearance_commit_case($1,$2,0,$3,$4::jsonb) receipt", [
            initializedCaseId,
            who,
            source,
            JSON.stringify(bindClearanceAuditCommand(record, initializedCaseId, who, wire)),
          ]);
        });
      await expect(sqlOverride(actor)).rejects.toThrow(/Override permission is required/);
      expect((await sqlOverride(primary)).rows).toEqual([
        { receipt: { caseId: initializedCaseId, version: 1 } },
      ]);
      // The installed route and runtime, HTTP host, signed cookie verifier,
      // durable account lookup, SQL role assertions and decision path stay real.
      // Only Next request context and database/network transports are synthetic.
      const secret = "ab".repeat(32);
      vi.stubEnv("NODE_ENV", "development");
      vi.stubEnv("LOCAL_ADMIN_USERNAME", "synthetic-env-admin");
      vi.stubEnv("LOCAL_ADMIN_PASSWORD_HASH", passwordHash);
      vi.stubEnv("LOCAL_ADMIN_SESSION_SECRET", secret);
      vi.stubEnv("LOCAL_ADMIN_ORIGIN", "http://localhost:3002");
      vi.stubEnv("SUPABASE_URL", "https://synthetic.invalid");
      vi.stubEnv("SUPABASE_ANON_KEY", "TEST-ANON");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "TEST-SERVICE");
      vi.stubEnv("CLEARANCE_RELEASE_ENABLED", "true");
      vi.stubEnv(
        "CLEARANCE_OFFICER_DATABASE_URL",
        "postgres://synthetic:unused@localhost/synthetic",
      );
      mounted.cookieName = officerSessionCookieName();
      const validCookie = signOfficerSession(actor.slice(8), 1, secret);
      mounted.token = validCookie;
      mounted.pool = poolFor("journey_runtime");
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, options?: RequestInit) => {
          const u = new URL(url);
          expect(u.origin).toBe("https://synthetic.invalid");
          const primaryLookup = u.pathname === "/rest/v1/admin_primary_accounts";
          if (primaryLookup) {
            expect(u.searchParams.get("council_id")).toBe("eq.fte-ssc");
          } else {
            expect(u.pathname).toBe("/rest/v1/admin_accounts");
            expect(u.searchParams.get("id")).toBe(`eq.${actor.slice(8)}`);
          }
          expect(new Headers(options?.headers).get("authorization")).toBe("Bearer TEST-SERVICE");
          // Model the independent REST service-role connection without granting
          // the runtime identity direct account-table access. PGlite has one
          // connection, so save/restore its identity around this transport read.
          const before = (await db.query("select session_user login, current_setting('role') role"))
            .rows[0];
          for (const role of [before.login, before.role])
            expect([
              "postgres",
              "journey_runtime",
              "fte_clearance_runtime",
              "journey_operator",
              "fte_clearance_operator",
              "none",
            ]).toContain(role);
          await db.exec("SET SESSION AUTHORIZATION postgres;SET ROLE service_role");
          try {
            const rows = primaryLookup
              ? (
                  await db.query("select * from admin_primary_accounts where id=$1", [
                    primary.slice(8),
                  ])
                ).rows
              : (await db.query("select * from admin_accounts where id=$1", [actor.slice(8)])).rows;
            return Response.json(rows);
          } finally {
            await db.exec(
              `SET SESSION AUTHORIZATION "${before.login}";SET ROLE ${before.role === "none" ? "NONE" : '"' + before.role + '"'}`,
            );
          }
        }),
      );
      const setRole = async (role: string | null, templateId = scope.templateId) => {
        vi.stubEnv(
          "CLEARANCE_RELEASE_SCOPE",
          JSON.stringify({
            ...scope,
            templateId,
            templateRevision: 1,
            templateLabel: "Synthetic",
            role,
          }),
        );
        // Runtimes are deliberately process-cached; this simulates restart.
        vi.resetModules();
        const { POST } = await import("../app/api/admin/clearance/desk/route");
        return (body: unknown) =>
          POST(
            new Request("http://localhost:3002/api/admin/clearance/desk", {
              method: "POST",
              headers: {
                "content-type": "application/json",
                host: "localhost:3002",
                origin: "http://localhost:3002",
                "sec-fetch-site": "same-origin",
              },
              body: JSON.stringify(body),
            }),
          );
      };
      const route = await setRole("finance");
      const bootstrap = await route({ action: "bootstrap" });
      expect(bootstrap.status).toBe(200);
      const boot = (await bootstrap.json()).result;
      expect(boot.initialCases[0].authorizedRoles).toEqual([CLEARANCE_SIGNOFF]);
      const target = boot.initialCases[0];
      const signBody = (role: string, item = target) => ({
        action: "sign",
        sessionKey: boot.sessionKey,
        request: {
          caseId: item.id,
          expectedRevision: item.revision,
          evaluationToken: item.evaluation.evaluationToken,
          role,
          requestId: "mounted-sign-" + role,
        },
      });
      expect(target.evaluation.eligibleForSignoff).toBe(false);
      expect((await route(signBody(CLEARANCE_SIGNOFF))).ok).toBe(false);
      expect(
        (await db.query("select count(*)::int as n from clearance_case_audit")).rows[0].n,
      ).toBe(0);
      const manual = {
        caseId: target.id,
        action: "verify_manual" as const,
        requirementId: "manual",
        reason: "Reviewed synthetic paper",
        evidenceDescription: "Synthetic paper only",
        expectedVersion: 0,
        expectedEvaluationToken: target.evaluation.evaluationToken,
        requestId: "mounted-manual",
      };
      expect(
        (await route({ action: "verify_manual", sessionKey: boot.sessionKey, request: manual }))
          .status,
      ).toBe(403);
      expect(
        (
          await route({
            action: "inspect_resolution",
            sessionKey: boot.sessionKey,
            caseId: target.id,
          })
        ).status,
      ).toBe(403);
      const [primaryAccount] = await resolvePrimaryAccounts("http://localhost:3002");
      mounted.token = createAccountSession(primaryAccount);
      const primaryBoot = (await (await route({ action: "bootstrap" })).json()).result;
      const primaryClient = createOfficerHttpClient(
        "/api/admin/clearance/desk",
        primaryBoot,
        async (_url, init) => route(JSON.parse(String(init?.body))),
      );
      const verified = await primaryClient.onVerifyManual!(manual);
      expect(verified.item.revision).toBe(1);
      mounted.token = validCookie;
      const setupRoute = (await import("../app/api/admin/clearance/setup/route")).POST;
      vi.stubEnv("CLEARANCE_SETUP_ENABLED", "true");
      vi.stubEnv("CLEARANCE_SETUP_SCOPE", JSON.stringify(scope));
      vi.stubEnv("CLEARANCE_OPERATOR_DATABASE_URL", "postgres://synthetic:unused@localhost/setup");
      const setupBootstrap = () =>
        setupRoute(
          new Request("http://localhost:3002/api/admin/clearance/setup", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              host: "localhost:3002",
              origin: "http://localhost:3002",
            },
            body: JSON.stringify({ action: "bootstrap" }),
          }),
        );
      mounted.pool = pool;
      expect((await setupBootstrap()).status).toBe(200);
      mounted.pool = poolFor("journey_runtime");
      const baselineAudit = (await db.query("select count(*)::int n from clearance_case_audit"))
        .rows[0].n;
      await db.query(
        "update clearance_access_grants set active=true where subject=$1 and action in ('read','sign')",
        [actor],
      );
      await db.query("update admin_accounts set sections='{dashboard}' where id=$1", [
        actor.slice(8),
      ]);
      expect((await route(signBody(CLEARANCE_SIGNOFF, verified.item))).status).toBe(403);
      expect((await route({ action: "bootstrap" })).status).toBe(403);
      expect((await setupBootstrap()).status).toBe(403);
      await expect(claims(actor, "term", () => databaseAccess(actor))).rejects.toThrow(
        /Roster plan access required/,
      );
      await expect(
        claims(actor, "term", () =>
          db.query("select clearance_commit_case($1,$2,$3,$4,$5::jsonb)", [
            target.id,
            actor,
            verified.item.revision,
            "a".repeat(64),
            "{}",
          ]),
        ),
      ).rejects.toThrow(/Clearance access is required/);
      await db.query("update admin_accounts set sections='{dashboard,clearance}' where id=$1", [
        actor.slice(8),
      ]);
      expect((await route(signBody("registrar", verified.item))).ok).toBe(false);
      expect((await db.query("select count(*)::int n from clearance_case_audit")).rows[0].n).toBe(
        baselineAudit,
      );
      mounted.token = validCookie + "tampered";
      expect((await route({ action: "bootstrap" })).status).toBe(401);
      mounted.token = validCookie;
      await db.query("update admin_accounts set session_epoch=2 where id=$1", [actor.slice(8)]);
      expect((await route({ action: "bootstrap" })).status).toBe(401);
      await db.query("update admin_accounts set session_epoch=1 where id=$1", [actor.slice(8)]);
      mounted.token = createAccountSession(primaryAccount);
      const superBootstrap = await route({ action: "bootstrap" });
      expect(superBootstrap.status).toBe(200);
      expect((await superBootstrap.json()).result.initialCases[0].authorizedRoles).toEqual([
        CLEARANCE_SIGNOFF,
      ]);
      expect((await setupBootstrap()).status).toBe(200);
      mounted.token = validCookie;
      const signed = await route(signBody(CLEARANCE_SIGNOFF, verified.item));
      expect(signed.status).toBe(200);
      expect((await signed.json()).result.item).toMatchObject({
        revision: 2,
        authorizedRoles: [CLEARANCE_SIGNOFF],
        evaluation: { cleared: true },
        recordedSignoffs: [{ name: "Officer One", at: expect.any(String) }],
      });
      expect((await db.query("select count(*)::int n from clearance_case_audit")).rows[0].n).toBe(
        baselineAudit + 1,
      );
      expect(
        (
          await db.query(
            "select actor,reason,detail->>'signerName' as name from clearance_case_audit where action='sign'",
          )
        ).rows,
      ).toEqual([
        { actor, reason: "Student identity and requirements reviewed.", name: "Officer One" },
      ]);
      await db.exec("update officers set name='Officer Renamed' where id='officer-one'");
      const print = (await import("../app/api/admin/clearance/print/route")).POST;
      const printed = await print(
        new Request("http://localhost:3002/api/admin/clearance/print", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            host: "localhost:3002",
            origin: "http://localhost:3002",
          },
          body: JSON.stringify({ caseId: target.id, afterCaseId: null }),
        }),
      );
      expect(printed.status).toBe(200);
      expect((await printed.json()).result.review.signoffs).toMatchObject([
        { role: CLEARANCE_SIGNOFF, status: "current", name: "Officer One", at: expect.any(String) },
      ]);
      const signedItem = (await (await route({ action: "bootstrap" })).json()).result
        .initialCases[0];
      const revoke = {
        action: "revoke",
        sessionKey: boot.sessionKey,
        request: {
          caseId: target.id,
          action: "revoke",
          role: CLEARANCE_SIGNOFF,
          reason: "Correction requested",
          confirmed: true,
          expectedVersion: signedItem.revision,
          expectedEvaluationToken: signedItem.evaluation.evaluationToken,
          requestId: "own-signoff-revocation",
        },
      };
      expect((await route(revoke)).status).toBe(200);
      expect(
        (
          await db.query("select action,actor,reason from clearance_case_audit order by version")
        ).rows.slice(1),
      ).toEqual([
        { action: "sign", actor, reason: "Student identity and requirements reviewed." },
        { action: "revoke", actor, reason: "Correction requested" },
      ]);
      const legacyId = "legacy-template";
      const legacyTemplate = {
        ...approved.template,
        id: legacyId,
        sourcePlan: { ...approved.template.sourcePlan, templateId: legacyId },
        signoffRoles: ["Finance", "Dean"],
      };
      const legacyDigest = createHash("sha256")
        .update(canonicalClearanceJson(legacyTemplate))
        .digest("hex");
      const legacyState = {
        versions: [],
        approvals: [{ ...approved, template: legacyTemplate, digest: legacyDigest }],
        active: { revision: 1, digest: legacyDigest },
        audit: [],
      };
      await db.query("insert into clearance_configuration_heads values($1,'term',1)", [legacyId]);
      await db.query(
        "insert into clearance_configuration_history(template_id,term_id,generation,state,actor) values($1,'term',1,$2::jsonb,$3)",
        [legacyId, JSON.stringify(legacyState), actor],
      );
      await db.query(
        "insert into clearance_template_versions(template_id,revision,term_id,definition) values($1,1,'term',$2::jsonb)",
        [legacyId, JSON.stringify(legacyTemplate)],
      );
      await db.query(
        "insert into clearance_cases(template_id,template_revision,term_id,student_id,state) values($1,1,'term','S-1',$2::jsonb)",
        [legacyId, JSON.stringify(newClearanceRecord(legacyTemplate, "S-1"))],
      );
      const legacyRoute = await setRole(null, legacyId);
      const legacyBootstrap = await legacyRoute({ action: "bootstrap" });
      expect(legacyBootstrap.status).toBe(200);
      const legacyBoot = (await legacyBootstrap.json()).result;
      const legacyClient = createOfficerHttpClient(
        "/api/admin/clearance/desk",
        legacyBoot,
        async (_url, init) => legacyRoute(JSON.parse(String(init?.body))),
      );
      const legacy = legacyBoot.initialCases[0];
      expect(legacy.authorizedRoles).toEqual(["Finance", "Dean"]);
      mounted.token = createAccountSession(primaryAccount);
      const legacyPrimaryBoot = (await (await legacyRoute({ action: "bootstrap" })).json()).result;
      const legacyPrimaryClient = createOfficerHttpClient(
        "/api/admin/clearance/desk",
        legacyPrimaryBoot,
        async (_url, init) => legacyRoute(JSON.parse(String(init?.body))),
      );
      const legacyVerified = await legacyPrimaryClient.onVerifyManual!({
        caseId: legacy.id,
        action: "verify_manual",
        requirementId: "manual",
        reason: "Reviewed synthetic paper",
        evidenceDescription: "Synthetic paper only",
        expectedVersion: 0,
        expectedEvaluationToken: legacy.evaluation.evaluationToken,
        requestId: "legacy-manual",
      });
      mounted.token = validCookie;
      const legacySign = (role: string, item = legacyVerified.item) =>
        legacyClient.onSign({
          caseId: item.id,
          expectedRevision: item.revision,
          evaluationToken: item.evaluation.evaluationToken,
          role,
          requestId: `legacy-sign-${role}`,
        });
      const finance = await legacySign("Finance");
      expect(finance.item.evaluation.cleared).toBe(false);
      expect((await legacySign("Dean", finance.item)).item.evaluation.cleared).toBe(true);
      expect(
        (
          await db.query("select state from clearance_configuration_history where template_id=$1", [
            legacyId,
          ])
        ).rows,
      ).toEqual([{ state: legacyState }]);
      mounted.token = createAccountSession(primaryAccount);
      const superLegacy = (await (await legacyRoute({ action: "bootstrap" })).json()).result;
      const superRevoked = await legacyRoute({
        ...revoke,
        sessionKey: superLegacy.sessionKey,
        request: {
          ...revoke.request,
          caseId: legacy.id,
          role: "Finance",
          expectedVersion: superLegacy.initialCases[0].revision,
          expectedEvaluationToken: superLegacy.initialCases[0].evaluation.evaluationToken,
        },
      });
      expect(superRevoked.status).toBe(200);
      mounted.token = validCookie;
      const beforeRevocation = (await (await legacyRoute({ action: "bootstrap" })).json()).result;
      const legacyRevoked = await legacyRoute({
        ...revoke,
        sessionKey: beforeRevocation.sessionKey,
        request: {
          ...revoke.request,
          caseId: legacy.id,
          role: "Dean",
          expectedVersion: beforeRevocation.initialCases[0].revision,
          expectedEvaluationToken: beforeRevocation.initialCases[0].evaluation.evaluationToken,
          requestId: "legacy-dean-revoke",
        },
      });
      expect(legacyRevoked.status).toBe(200);
      mounted.token = createAccountSession(primaryAccount);
      const superReady = (await (await legacyRoute({ action: "bootstrap" })).json()).result;
      const superSign = signBody("Finance", superReady.initialCases[0]);
      const superSigned = await legacyRoute({ ...superSign, sessionKey: superReady.sessionKey });
      expect(superSigned.status).toBe(200);
      const primarySignedItem = (await superSigned.json()).result.item;
      expect(primarySignedItem.evaluation.cleared).toBe(false);
      mounted.token = validCookie;
      const forbidden = await legacyRoute({
        ...revoke,
        sessionKey: legacyBoot.sessionKey,
        request: {
          ...revoke.request,
          caseId: legacy.id,
          role: "Finance",
          expectedVersion: primarySignedItem.revision,
          expectedEvaluationToken: primarySignedItem.evaluation.evaluationToken,
          requestId: "forbidden-third-party-revoke",
        },
      });
      expect(forbidden.status).toBe(403);
      expect(
        (
          await legacyClient.onSign({
            caseId: legacy.id,
            expectedRevision: primarySignedItem.revision,
            evaluationToken: primarySignedItem.evaluation.evaluationToken,
            role: "Dean",
            requestId: "legacy-dean-restored",
          })
        ).item.evaluation.cleared,
      ).toBe(true);
      expect(
        (
          await db.query(
            "select actor from clearance_case_audit where case_id=$1 and action='sign' and target_id='Finance' order by version desc limit 1",
            [legacy.id],
          )
        ).rows,
      ).toEqual([{ actor: primary }]);
    } finally {
      await db.close();
      rmSync(dataDir, { recursive: true, force: true });
    }
  },
  120000,
);
