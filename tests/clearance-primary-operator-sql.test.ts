import { it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { readFileSync, readdirSync } from "node:fs";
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
it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "full-history primary operator preserves rows, configures/imports/initializes without officer privileges, and fails closed on revocation",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ process.env.CLEARANCE_PGLITE_MODULE!);
    const db = new PGlite();
    try {
      await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
grant usage on schema public to anon,authenticated,service_role;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());`);
      const directory = new URL("../supabase/migrations/", import.meta.url);
      const repair = "20261116000001_primary_clearance_operator.sql";
      for (const file of readdirSync(directory)
        .filter((n) => n.endsWith(".sql") && n < repair)
        .sort())
        await db.exec(readFileSync(new URL(file, directory), "utf8"));
      await db.exec("insert into councils(id,name) values('fte-ssc','Synthetic FTE SSC')");
      const actor = "primary:00000000-0000-4000-8000-000000000010";
      await db.query(
        "insert into admin_primary_accounts(id,council_id,username,password_hash) values($1,'fte-ssc','synthetic-primary',$2)",
        [actor.slice(8), `scrypt$${"a".repeat(32)}$${"b".repeat(128)}`],
      );
      await db.exec(
        "insert into academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on) values('term','fte-ssc','term','2026-2027','First Semester','2026-08-01','2026-12-20')",
      );
      const preserved = (await db.query("select to_jsonb(a) row from admin_primary_accounts a"))
        .rows;
      await db.exec(readFileSync(new URL(repair, directory), "utf8"));
      expect((await db.query("select to_jsonb(a) row from admin_primary_accounts a")).rows).toEqual(
        preserved,
      );
      await db.exec(
        "revoke select on pg_catalog.pg_largeobject from public;create role journey_operator login noinherit;grant fte_clearance_operator to journey_operator;create role journey_runtime login noinherit;grant fte_clearance_runtime to journey_runtime;",
      );
      for (const action of ["read", "configure"])
        await db.query(
          "insert into clearance_access_grants(subject,term_id,action) values($1,'term',$2)",
          [actor, action],
        );
      await db.query("insert into clearance_roster_import_grants values($1,'term',true)", [actor]);
      const session = async () => ({
        subject: actor,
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
        signoffRoles: ["finance"],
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
      const callContext = async (subject = actor, epoch: number | null = 1, term = "term") => {
        await db.exec(
          "set session authorization journey_operator;begin;set local role fte_clearance_operator",
        );
        try {
          await db.query("select set_config('request.jwt.claims',$1,true)", [
            JSON.stringify({
              role: "authenticated",
              sub: subject,
              clearance_subject: subject,
              ...(epoch === null ? {} : { clearance_session_epoch: String(epoch) }),
            }),
          ]);
          return await db.query("select clearance_operator_context($1,$2,'template') result", [
            subject,
            term,
          ]);
        } finally {
          await db.exec("rollback;set session authorization postgres;reset role");
        }
      };
      await expect(callContext(actor, 2)).rejects.toThrow();
      await expect(callContext(actor, null)).rejects.toThrow();
      await expect(callContext("primary:00000000-0000-4000-8000-000000000099")).rejects.toThrow();
      await expect(callContext(actor, 1, "other-term")).rejects.toThrow();
      await db.exec("update admin_primary_accounts set active=false");
      await expect(callContext()).rejects.toThrow();
      await db.exec("update admin_primary_accounts set active=true,session_epoch=2");
      await expect(callContext()).rejects.toThrow();
      await expect(callContext(actor, 2)).resolves.toBeDefined();
      await db.exec("update clearance_access_grants set active=false where action='configure'");
      await expect(callContext(actor, 2)).rejects.toThrow();
      await db.exec("update clearance_access_grants set active=true");
      await db.exec(
        "set session authorization journey_operator;begin;set local role fte_clearance_operator",
      );
      expect((await db.query("select clearance_assert_operator_acl() allowed")).rows).toEqual([
        { allowed: true },
      ]);
      expect(
        (
          await db.query(
            "select has_function_privilege(current_user,'public.clearance_assert_operator_session(text)','EXECUTE') allowed",
          )
        ).rows,
      ).toEqual([{ allowed: false }]);
      await expect(db.query("select * from admin_primary_accounts")).rejects.toThrow();
      await db.exec("rollback;set session authorization postgres;reset role");
      await db.exec(
        "set session authorization journey_runtime;begin;set local role fte_clearance_runtime",
      );
      expect((await db.query("select clearance_assert_runtime_acl() allowed")).rows).toEqual([
        { allowed: true },
      ]);
      await expect(
        db.query("select clearance_operator_context($1,'term','template')", [actor]),
      ).rejects.toThrow();
      await db.exec("rollback;set session authorization postgres;reset role");
      expect((await db.query("select count(*)::int n from admin_accounts")).rows).toEqual([
        { n: 0 },
      ]);
    } finally {
      await db.close();
    }
  },
  60_000,
);
