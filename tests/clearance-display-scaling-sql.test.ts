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
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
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
import { withTemporaryDirectory } from "./fixtures/temporary-directory";
import { parseAttendanceEvent } from "../src/domain/event-attendance";
import { paymentFixtures } from "../src/domain/payments-fixture";
it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE).each([false, true])(
  "mounted 25-case bootstrap bounds SQL/account roundtrips; mixed sources=%s",
  async (mixed) =>
    withTemporaryDirectory(async (dataDir) => {
      const { PGlite } = await import(/* @vite-ignore */ process.env.CLEARANCE_PGLITE_MODULE!);
      let db = new PGlite(dataDir);
      const checkpoints: string[] = [];
      const expectedAccounts = 1;
      let auditQueries = 0,
        auditRest = 0,
        delayMs = 0,
        runtimeCommits = 0;
      let afterCommit: (() => Promise<void>) | undefined;
      let rejectSource = false;
      const delay = async () => {
        if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
      };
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
        for (const file of readdirSync(migrationDirectory)
          .filter((name) => name.endsWith(".sql"))
          .sort())
          await db.exec(readFileSync(new URL(file, migrationDirectory), "utf8"));
        await db.exec(
          "revoke select on pg_catalog.pg_largeobject from public;create role journey_operator login noinherit;grant fte_clearance_operator to journey_operator;create role journey_runtime login noinherit;grant fte_clearance_runtime to journey_runtime;",
        );
        const actor = "officer:00000000-0000-4000-8000-000000000010";
        await db.exec("insert into councils(id,name) values('fte-ssc','Synthetic FTE SSC')");
        await db.query(
          "insert into admin_accounts(id,council_id,email,active,session_epoch,sections) values($1,'fte-ssc','synthetic-one@example.invalid',true,1,'{dashboard,clearance}')",
          [actor.slice(8)],
        );
        await db.exec(
          "insert into academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on) values('term','fte-ssc','term','2026-2027','First Semester','2026-08-01','2026-12-20')",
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
        await db.query("insert into clearance_roster_import_grants values($1,'term',true)", [
          actor,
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
                auditQueries++;
                await delay();
                if (rejectSource && sql.includes("clearance_read_scoped_source"))
                  await db.query("select 1/0");
                if (sql === "BEGIN") await db.exec("SET SESSION AUTHORIZATION " + login);
                const result = await db.query(sql, values as never);
                if (sql === "COMMIT" || sql === "ROLLBACK")
                  await db.exec("SET SESSION AUTHORIZATION postgres;RESET ROLE");
                if (sql === "COMMIT" && login === "journey_runtime") {
                  runtimeCommits++;
                  await afterCommit?.();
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
        const eventId = "00000000-0000-4000-8000-000000000060";
        const sessionId = "00000000-0000-4000-8000-000000000061";
        const payableId = "00000000-0000-4000-8000-000000000062";
        if (mixed) {
          await db.exec(
            "insert into events(id,council_id,term_id,slug,title,event_date) values('public-event','fte-ssc','term','public-event','Synthetic assembly','2026-01-01')",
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
            roster: Array.from({ length: 25 }, (_, i) => ({
              studentId: `S-${i + 1}`,
              name: `Synthetic ${i + 1}`,
            })),
            requiredAttendees: { mode: "all" },
            finePerAbsenceCentavos: 0,
          });
          await db.exec("set role service_role");
          try {
            await db.query("select create_event_attendance($1,$2,$3,$4)", [
              eventId,
              "A".repeat(32),
              JSON.stringify(eventData),
              actor,
            ]);
            await db.query("select council_payment_save_payable($1,0,$2)", [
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
            ]);
          } finally {
            await db.exec("reset role");
          }
        }
        await send("bootstrap");
        const draft = {
          templateId: "template",
          termId: "term",
          revision: 1,
          term: scope.termLabel,
          applicableGroups: [WHOLE_TERM_ROSTER_GROUP],
          requirements: mixed
            ? [
                {
                  id: "dues",
                  sourceId: payableId,
                  label: "Dues",
                  kind: "payment",
                  manualVerification: true,
                  verificationGuidance: "Inspect receipt",
                  chargeCents: 10000,
                },
                {
                  id: "assembly",
                  sourceId: eventId,
                  label: "Assembly",
                  kind: "attendance",
                  manualVerification: true,
                  verificationGuidance: "Inspect attendance",
                },
              ]
            : [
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
            rows: Array.from({ length: 25 }, (_, i) => ({
              studentId: `S-${i + 1}`,
              name: i === 0 ? "Synthetic One" : `Synthetic ${i + 1}`,
            })),
            resolutions: [],
          },
          attestations: Array.from({ length: 25 }, (_, i) => ({
            row: i + 1,
            studentId: `S-${i + 1}`,
            evidenceReference: "Synthetic exact ID inspected",
          })),
        });
        expect(roster).not.toHaveProperty("newIdentities");
        expect(roster.newMemberships).toBe(25);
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
        expect(initialized.insertedCases).toBe(25);
        expect((await send("recover_initialization", { requestId })).status).toBe("committed");
        const records = await db.query("select state from clearance_cases");
        expect(records.rows).toHaveLength(25);
        expect(records.rows[0].state.signoffs).toEqual([]);
        expect(records.rows[0].state.overrides).toEqual([]);
        // The installed route and runtime, HTTP host, signed cookie verifier,
        // durable account lookup, SQL role assertions and decision path stay real.
        // Only Next request context and database/network transports are synthetic.
        const secret = "ab".repeat(32),
          salt = "cd".repeat(16);
        vi.stubEnv("NODE_ENV", "development");
        vi.stubEnv("LOCAL_ADMIN_USERNAME", "synthetic-env-admin");
        vi.stubEnv(
          "LOCAL_ADMIN_PASSWORD_HASH",
          `scrypt$${salt}$${scryptSync("synthetic-only", Buffer.from(salt, "hex"), 64).toString("hex")}`,
        );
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
            auditRest++;
            await delay();
            const u = new URL(url);
            expect(u.origin).toBe("https://synthetic.invalid");
            expect(u.pathname).toBe("/rest/v1/admin_accounts");
            expect(u.searchParams.get("id")).toBe(`eq.${actor.slice(8)}`);
            expect(new Headers(options?.headers).get("authorization")).toBe("Bearer TEST-SERVICE");
            // Model the independent REST service-role connection without granting
            // the runtime identity direct account-table access. PGlite has one
            // connection, so save/restore its identity around this transport read.
            const before = (
              await db.query("select session_user login, current_setting('role') role")
            ).rows[0];
            for (const role of [before.login, before.role])
              expect(["postgres", "journey_runtime", "fte_clearance_runtime", "none"]).toContain(
                role,
              );
            await db.exec("SET SESSION AUTHORIZATION postgres;SET ROLE service_role");
            try {
              return Response.json(
                (await db.query("select * from admin_accounts where id=$1", [actor.slice(8)])).rows,
              );
            } finally {
              await db.exec(
                `SET SESSION AUTHORIZATION "${before.login}";SET ROLE ${before.role === "none" ? "NONE" : '"' + before.role + '"'}`,
              );
            }
          }),
        );
        const setRole = async (role: string | null) => {
          vi.stubEnv(
            "CLEARANCE_RELEASE_SCOPE",
            JSON.stringify({ ...scope, templateRevision: 1, templateLabel: "Synthetic", role }),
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
        const route = await setRole("FTE SSC");
        auditQueries = auditRest = 0;
        // Synthetic 20ms per SQL/REST roundtrip is a repeatable latency model,
        // not deployed timing or evidence of native PostgreSQL lock contention.
        delayMs = mixed ? 20 : 0;
        const started = Date.now();
        const bootstrap = await route({ action: "bootstrap" });
        const elapsed = Date.now() - started;
        expect(bootstrap.status).toBe(200);
        const boot = (await bootstrap.json()).result;
        expect(boot.initialCases).toHaveLength(25);
        expect(boot.unavailableCaseCount).toBe(0);
        expect(
          boot.initialCases.every(
            (c: { authorizedRole: string }) => c.authorizedRole === "FTE SSC",
          ),
        ).toBe(true);
        expect(boot.initialCases[0].evaluation.requirements).toHaveLength(mixed ? 2 : 1);
        expect(auditQueries).toBeLessThanOrEqual(mixed ? 320 : 170);
        expect(auditRest).toBeLessThanOrEqual(60);
        expect(elapsed).toBeLessThan(15000);
        console.log(
          "CLEARANCE_DISPLAY_ROUNDTRIPS",
          JSON.stringify({
            mixed,
            sql: auditQueries,
            rest: auditRest,
            cases: boot.initialCases.length,
            elapsed,
            artificialDelayMs: delayMs,
          }),
        );
        if (process.env.CLEARANCE_DISPLAY_REPORT_DIR)
          writeFileSync(
            `${process.env.CLEARANCE_DISPLAY_REPORT_DIR}/${mixed ? "mixed" : "manual"}.json`,
            JSON.stringify({
              sql: auditQueries,
              rest: auditRest,
              cases: boot.initialCases.length,
              elapsed,
              artificialDelayMs: delayMs,
            }),
          );
        delayMs = 0;
        // A real SQL source error must be recovered with a savepoint, allowing
        // the evidence loader to retain the case with unknown evidence.
        if (mixed) {
          rejectSource = true;
          const unavailable = await route({ action: "bootstrap" });
          expect(unavailable.status).toBe(200);
          expect((await unavailable.json()).result.initialCases).toHaveLength(25);
          rejectSource = false;
        }
        // Epoch rotation after the first successful display chunk discards all
        // previously collected data; no session is cached across chunks/requests.
        runtimeCommits = 0;
        afterCommit = async () => {
          if (runtimeCommits === 2)
            await db.query("update admin_accounts set session_epoch=2 where id=$1", [
              actor.slice(8),
            ]);
        };
        const rotated = await route({ action: "bootstrap" });
        expect(rotated.status).toBe(401);
        expect(await rotated.json()).not.toHaveProperty("result");
        afterCommit = undefined;
        await db.query("update admin_accounts set session_epoch=1 where id=$1", [actor.slice(8)]);
        // Section loss between chunks also suppresses the complete response.
        runtimeCommits = 0;
        afterCommit = async () => {
          if (runtimeCommits === 2)
            await db.query(
              "update admin_accounts set sections='{dashboard}' where 'officer:'||id::text=$1",
              [actor],
            );
        };
        const revoked = await route({ action: "bootstrap" });
        expect(revoked.status).toBe(403);
        expect(await revoked.json()).not.toHaveProperty("result");
        afterCommit = undefined;
        await db.query(
          "update admin_accounts set sections='{dashboard,clearance}' where 'officer:'||id::text=$1",
          [actor],
        );
        // Remove a member already included in the first chunk. Later cases are
        // otherwise healthy, so only the fresh final page comparison detects it.
        runtimeCommits = 0;
        const removedStudent = boot.initialCases[0].studentId;
        afterCommit = async () => {
          if (runtimeCommits === 2)
            await db.query(
              "delete from clearance_roster_memberships where term_id='term' and student_id=$1",
              [removedStudent],
            );
        };
        const rosterChanged = await route({ action: "bootstrap" });
        expect(rosterChanged.status).toBe(503);
        expect(await rosterChanged.json()).not.toHaveProperty("result");
        afterCommit = undefined;
        await db.query(
          "insert into clearance_roster_memberships(term_id,student_id) values('term',$1)",
          [removedStudent],
        );
        runtimeCommits = 0;
        afterCommit = async () => {
          if (runtimeCommits === 2)
            await db.query(
              "update clearance_configuration_history set state=jsonb_set(state,'{active}','null'::jsonb) where template_id='template' and term_id='term'",
            );
        };
        const deactivated = await route({ action: "bootstrap" });
        expect(deactivated.status).toBe(503);
        expect(await deactivated.json()).not.toHaveProperty("result");
        afterCommit = undefined;
      } finally {
        await db.close();
      }
    }),
  120000,
);
