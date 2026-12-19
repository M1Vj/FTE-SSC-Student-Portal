import { expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

it("adds one exact office RPC to the existing operator validator without changing its predicates", () => {
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const previous = readFileSync(
    new URL("20261116000002_clearance_effective_schema_acl.sql", directory),
    "utf8",
  );
  const candidate = readFileSync(
    new URL("20261116000004_clearance_office_administration.sql", directory),
    "utf8",
  );
  const extract = (sql: string) =>
    sql.match(
      /create or replace function public\.clearance_assert_operator_acl\(\)[\s\S]*?end \$\$;/,
    )![0];
  expect(
    extract(candidate).replace(
      ",\n 'public.clearance_office_administration(text,text,text,text,jsonb)'::regprocedure::oid",
      "",
    ),
  ).toBe(extract(previous));
});

it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "office grants require exact manager authority, CAS and durable recovery without primary signing",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ process.env.CLEARANCE_PGLITE_MODULE!);
    const db = new PGlite();
    const actor = "primary:00000000-0000-4000-8000-000000000010";
    const account = "00000000-0000-4000-8000-000000000020";
    const directory = new URL("../supabase/migrations/", import.meta.url);
    let epoch = 1;
    let seq = 100;
    const id = () => `00000000-0000-4000-8000-${String(seq++).padStart(12, "0")}`;
    const execute = async (
      operation: string,
      input: unknown,
      who = actor,
      term = "term",
      template = "template",
    ) => {
      await db.exec("begin;set local role fte_clearance_operator");
      try {
        await db.query("select set_config('request.jwt.claims',$1,true)", [
          JSON.stringify({
            role: "authenticated",
            sub: who,
            clearance_subject: who,
            clearance_session_epoch: String(epoch),
          }),
        ]);
        const result = (
          await db.query("select clearance_office_administration($1,$2,$3,$4,$5::jsonb) result", [
            who,
            term,
            template,
            operation,
            JSON.stringify(input),
          ])
        ).rows[0].result;
        await db.exec("commit");
        return result;
      } catch (error) {
        await db.exec("rollback");
        throw error;
      } finally {
        await db.exec("reset role");
      }
    };
    try {
      await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
grant usage on schema public to anon,authenticated,service_role;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());`);
      for (const f of readdirSync(directory)
        .filter(
          (n) => n.endsWith(".sql") && n <= "20261116000004_clearance_office_administration.sql",
        )
        .sort())
        await db.exec(readFileSync(new URL(f, directory), "utf8"));
      await db.exec(`insert into councils(id,name) values('fte-ssc','Synthetic Council'),('foreign','Foreign');
insert into academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on) values('term','fte-ssc','term','2026-2027','First Semester','2026-08-01','2026-12-20'),('foreign','foreign','foreign','2026-2027','First Semester','2026-08-01','2026-12-20');`);
      await db.query(
        "insert into admin_primary_accounts(id,council_id,username,password_hash) values($1,'fte-ssc','synthetic',$2)",
        [actor.slice(8), `scrypt$${"a".repeat(32)}$${"b".repeat(128)}`],
      );
      const syntheticHash = `scrypt$${"a".repeat(32)}$${"b".repeat(128)}`;
      await db.query(
        "insert into admin_accounts(id,council_id,email,password_hash) values($1,'fte-ssc','officer@example.invalid',$2)",
        [account, syntheticHash],
      );
      await db.query(
        "insert into admin_accounts(id,council_id,email,password_hash) values('00000000-0000-4000-8000-000000000021','foreign','foreign@example.invalid',$1)",
        [syntheticHash],
      );
      for (const action of ["read", "configure"])
        await db.query(
          "insert into clearance_access_grants(subject,term_id,action) values($1,'term',$2)",
          [actor, action],
        );
      const listing = { accountAfter: null, pendingAfter: null };
      await expect(execute("list", listing)).rejects.toThrow(/access required/);
      await db.query(
        "insert into clearance_office_management_grants(subject,council_id,term_id,template_id) values($1,'fte-ssc','term','template')",
        [actor],
      );
      expect((await execute("list", listing)).configuration).toBeNull();
      const state = {
        versions: [],
        approvals: [
          {
            revision: 1,
            digest: "a".repeat(64),
            template: {
              id: "template",
              termId: "term",
              revision: 1,
              signoffRoles: ["Treasurer", "Secretary"],
            },
          },
        ],
        active: { revision: 1, digest: "a".repeat(64) },
        audit: [],
      };
      await db.exec("insert into clearance_configuration_heads values('template','term',3)");
      await db.query(
        "insert into clearance_configuration_history(template_id,term_id,generation,state,actor) values('template','term',3,$1::jsonb,$2)",
        [JSON.stringify(state), actor],
      );
      const page = await execute("list", listing);
      expect(page.accounts[0]).toEqual({
        id: account,
        label: "officer@example.invalid",
        version: 1,
        epoch: 1,
        active: true,
        setupComplete: true,
        readGrant: null,
        signGrants: [],
      });
      const command = (patch: Record<string, unknown> = {}) => ({
        requestId: id(),
        operation: "assign",
        accountId: account,
        office: "Treasurer",
        reason: "Council appointment confirmed",
        grantReadAccess: true,
        expected: {
          accountVersion: 1,
          accountEpoch: 1,
          signVersion: null,
          signActive: null,
          readVersion: null,
          readActive: null,
          configurationGeneration: 3,
          configurationDigest: "a".repeat(64),
        },
        ...patch,
      });
      await db.exec("update admin_accounts set password_hash='invalid'");
      expect((await execute("list", listing)).accounts[0].setupComplete).toBe(false);
      await expect(execute("prepare", command())).rejects.toThrow(/ready active/);
      await db.query("update admin_accounts set password_hash=$1", [syntheticHash]);
      await expect(execute("prepare", command({ grantReadAccess: false }))).rejects.toThrow(
        /read permission/,
      );
      await expect(execute("prepare", command({ office: "Invented" }))).rejects.toThrow(
        /Configured office/,
      );
      await expect(
        execute("prepare", command({ accountId: "00000000-0000-4000-8000-000000000021" })),
      ).rejects.toThrow(/account changed/);
      await expect(execute("prepare", command(), `officer:${account}`)).rejects.toThrow(
        /access required/,
      );
      await expect(execute("list", listing, actor, "foreign")).rejects.toThrow();
      await expect(execute("list", listing, actor, "term", "other-template")).rejects.toThrow();
      const original = command();
      const prepared = await execute("prepare", original);
      expect(prepared.status).toBe("pending");
      expect((await execute("list", listing)).pending).toHaveLength(1);
      await expect(execute("prepare", { ...original, reason: "changed" })).rejects.toThrow(
        /conflict/,
      );
      await expect(execute("prepare", command())).rejects.toThrow(/clearance_office_one_pending/);
      const identity = { requestId: prepared.requestId, digest: prepared.digest };
      const saved = await execute("apply", { ...identity, confirmed: true });
      expect(saved).toMatchObject({
        status: "committed",
        receipt: { accountId: account, office: "Treasurer", signVersion: 1, readVersion: 1 },
      });
      expect(await execute("inspect", identity)).toEqual(saved); // response-loss recovery
      expect(await execute("apply", { ...identity, confirmed: true })).toEqual(saved);
      expect((await db.query("select * from clearance_office_audit")).rows).toHaveLength(1);
      expect(
        (
          await db.query(
            "select * from clearance_access_grants where subject=$1 and action not in('sign','read')",
            [`officer:${account}`],
          )
        ).rows,
      ).toEqual([]);
      expect(
        (
          await db.query(
            "select * from clearance_access_grants where subject=$1 and action='sign'",
            [actor],
          )
        ).rows,
      ).toEqual([]);
      // Revocation remains possible after account disable and configured office removal.
      await db.exec(
        `update admin_accounts set active=false,session_epoch=2,version=2 where id='${account}';update clearance_configuration_heads set generation=4;`,
      );
      await db.query(
        "insert into clearance_configuration_history values('template','term',4,$1::jsonb,$2,now())",
        [
          JSON.stringify({
            ...state,
            approvals: [
              {
                ...state.approvals[0],
                template: { ...state.approvals[0].template, signoffRoles: ["Secretary"] },
              },
            ],
          }),
          actor,
        ],
      );
      await expect(
        execute(
          "prepare",
          command({
            office: "Secretary",
            expected: {
              accountVersion: 2,
              accountEpoch: 2,
              signVersion: null,
              signActive: null,
              readVersion: 1,
              readActive: true,
              configurationGeneration: 4,
              configurationDigest: "a".repeat(64),
            },
          }),
        ),
      ).rejects.toThrow(/ready active/);
      const revoke = command({
        operation: "revoke",
        grantReadAccess: false,
        expected: {
          accountVersion: 2,
          accountEpoch: 2,
          signVersion: 1,
          signActive: true,
          readVersion: 1,
          readActive: true,
          configurationGeneration: 4,
          configurationDigest: "a".repeat(64),
        },
      });
      const r = await execute("prepare", revoke);
      const revoked = await execute("apply", {
        requestId: r.requestId,
        digest: r.digest,
        confirmed: true,
      });
      expect(revoked.receipt.signVersion).toBe(2);
      expect(
        (
          await db.query(
            "select action,active from clearance_access_grants where subject=$1 order by action",
            [`officer:${account}`],
          )
        ).rows,
      ).toEqual([
        { action: "read", active: true },
        { action: "sign", active: false },
      ]);
      await db.exec(
        `update admin_accounts set active=true,session_epoch=3,version=3 where id='${account}'`,
      );
      const next = command({
        office: "Secretary",
        expected: {
          accountVersion: 3,
          accountEpoch: 3,
          signVersion: null,
          signActive: null,
          readVersion: 1,
          readActive: true,
          configurationGeneration: 4,
          configurationDigest: "a".repeat(64),
        },
      });
      const pending = await execute("prepare", next);
      await db.exec(`update admin_accounts set version=4 where id='${account}'`);
      await expect(
        execute("apply", { requestId: pending.requestId, digest: pending.digest, confirmed: true }),
      ).rejects.toThrow(/account changed/);
      expect(
        (await execute("inspect", { requestId: pending.requestId, digest: pending.digest })).status,
      ).toBe("pending");
      const cancelled = await execute("cancel", {
        requestId: pending.requestId,
        digest: pending.digest,
        confirmed: true,
        reason: "Account changed; reviewed cancellation",
      });
      expect(cancelled.status).toBe("cancelled");
      expect(
        (
          await execute("apply", {
            requestId: pending.requestId,
            digest: pending.digest,
            confirmed: true,
          })
        ).status,
      ).toBe("cancelled");
      const oldEpoch = await execute(
        "prepare",
        command({ office: "Secretary", expected: { ...next.expected, accountVersion: 4 } }),
      );
      await db.exec(
        `update admin_primary_accounts set session_epoch=2 where id='${actor.slice(8)}'`,
      );
      await expect(
        execute("inspect", { requestId: oldEpoch.requestId, digest: oldEpoch.digest }),
      ).rejects.toThrow(/session required/);
      epoch = 2;
      await expect(
        execute("apply", {
          requestId: oldEpoch.requestId,
          digest: oldEpoch.digest,
          confirmed: true,
        }),
      ).rejects.toThrow(/session changed/);
      expect(
        (
          await execute("cancel", {
            requestId: oldEpoch.requestId,
            digest: oldEpoch.digest,
            confirmed: true,
            reason: "New session cancels stale request",
          })
        ).status,
      ).toBe("cancelled");
      const staleConfig = await execute(
        "prepare",
        command({ office: "Secretary", expected: { ...next.expected, accountVersion: 4 } }),
      );
      await db.exec("update clearance_configuration_heads set generation=5");
      await db.query(
        "insert into clearance_configuration_history values('template','term',5,$1::jsonb,$2,now())",
        [
          JSON.stringify({
            ...state,
            approvals: [
              {
                ...state.approvals[0],
                template: { ...state.approvals[0].template, signoffRoles: ["Secretary"] },
              },
            ],
          }),
          actor,
        ],
      );
      await expect(
        execute("apply", {
          requestId: staleConfig.requestId,
          digest: staleConfig.digest,
          confirmed: true,
        }),
      ).rejects.toThrow(/Configured office changed/);
      await execute("cancel", {
        requestId: staleConfig.requestId,
        digest: staleConfig.digest,
        confirmed: true,
        reason: "Configuration moved",
      });
      const staleGrant = await execute(
        "prepare",
        command({
          office: "Secretary",
          expected: { ...next.expected, accountVersion: 4, configurationGeneration: 5 },
        }),
      );
      await db.exec(
        "update clearance_access_grants set version=2 where action='read' and subject like 'officer:%'",
      );
      await expect(
        execute("apply", {
          requestId: staleGrant.requestId,
          digest: staleGrant.digest,
          confirmed: true,
        }),
      ).rejects.toThrow(/permissions changed/);
      await execute("cancel", {
        requestId: staleGrant.requestId,
        digest: staleGrant.digest,
        confirmed: true,
        reason: "Read grant moved",
      });
      const latest = () =>
        command({
          office: "Secretary",
          expected: {
            ...next.expected,
            accountVersion: 4,
            readVersion: 2,
            configurationGeneration: 5,
          },
        });
      // Cancellation wins before delayed preparation, including changed-payload reuse.
      const delayed = latest();
      expect(await execute("inspect", { requestId: delayed.requestId, digest: null })).toBeNull();
      expect(
        await execute("cancel", {
          requestId: delayed.requestId,
          digest: null,
          confirmed: true,
          reason: "Preparation response never arrived",
        }),
      ).toEqual({ requestId: delayed.requestId, status: "cancelled_before_prepare" });
      await expect(execute("prepare", delayed)).rejects.toThrow(/terminally cancelled/);
      await expect(execute("prepare", { ...delayed, reason: "changed intent" })).rejects.toThrow(
        /terminally cancelled/,
      );
      expect(await execute("inspect", { requestId: delayed.requestId, digest: null })).toEqual({
        requestId: delayed.requestId,
        status: "cancelled_before_prepare",
      });
      // Preparation wins first; a missing-digest cancellation cancels that exact
      // primary/scope-owned record, and a later known-digest apply cannot execute.
      const early = await execute("prepare", latest());
      expect((await execute("inspect", { requestId: early.requestId, digest: null })).digest).toBe(
        early.digest,
      );
      expect(
        (
          await execute("cancel", {
            requestId: early.requestId,
            digest: null,
            confirmed: true,
            reason: "Unknown preparation reviewed",
          })
        ).status,
      ).toBe("cancelled");
      expect(
        (
          await execute("apply", {
            requestId: early.requestId,
            digest: early.digest,
            confirmed: true,
          })
        ).status,
      ).toBe("cancelled");
      // Simulated pre-commit crash/rollback leaves no admission. Its request ID can
      // still be explicitly terminally fenced before any late preparation.
      const rolledBack = latest();
      await db.exec("begin;set local role fte_clearance_operator");
      await db.query("select set_config('request.jwt.claims',$1,true)", [
        JSON.stringify({
          role: "authenticated",
          sub: actor,
          clearance_subject: actor,
          clearance_session_epoch: "2",
        }),
      ]);
      await db.query(
        "select clearance_office_administration($1,'term','template','prepare',$2::jsonb)",
        [actor, JSON.stringify(rolledBack)],
      );
      await db.exec("rollback;reset role");
      expect(
        await execute("inspect", { requestId: rolledBack.requestId, digest: null }),
      ).toBeNull();
      expect(
        (
          await execute("cancel", {
            requestId: rolledBack.requestId,
            digest: null,
            confirmed: true,
            reason: "Rolled back preparation fenced",
          })
        ).status,
      ).toBe("cancelled_before_prepare");
      await expect(execute("prepare", rolledBack)).rejects.toThrow(/terminally cancelled/);
      expect(
        (
          await db.query(
            "select * from clearance_access_grants where action='sign' and signoff_role='Secretary'",
          )
        ).rows,
      ).toEqual([]);
      await expect(
        db.exec("update clearance_office_precancellations set reason='tamper'"),
      ).rejects.toThrow(/immutable/);
      await db.query(
        "update clearance_access_grants set active=false where subject=$1 and action='configure'",
        [actor],
      );
      await expect(execute("list", listing)).rejects.toThrow(/Roster plan access/);
      await db.query(
        "update clearance_access_grants set active=true where subject=$1 and action='configure'",
        [actor],
      );
      await db.exec("update clearance_office_management_grants set active=false");
      await expect(execute("list", listing)).rejects.toThrow(/access required/);
      await expect(db.exec("update clearance_office_audit set reason='tamper'")).rejects.toThrow(
        /immutable/,
      );
    } finally {
      await db.close();
    }
  },
  120_000,
);
