import { expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
vi.mock("server-only", () => ({}));
import {
  createOperatorContextAccess,
  reviewOperatorConfiguration,
  WHOLE_TERM_ROSTER_GROUP,
} from "../src/server/clearance/operator-context";
import { createConfigurationWorkflow } from "../src/server/clearance/configuration-store";
import { createClearanceInitialization } from "../src/server/clearance/initialization";

type Db = {
  exec(sql: string): Promise<unknown>;
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  close(): Promise<void>;
};
it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "direct configuration lock acquires policy/source protection before creating or locking heads",
  async () => {
    const f = await fixture();
    try {
      await f.optIn();
      const definition = String(
        (
          await f.db.query(
            "select pg_get_functiondef('public.clearance_configuration_lock(text,text,text)'::regprocedure) definition",
          )
        ).rows[0].definition,
      );
      expect(definition.indexOf("clearance_assert_roster_plan_access")).toBeLessThan(
        definition.indexOf("clearance_payment_policy_context"),
      );
      expect(definition.indexOf("clearance_payment_policy_context")).toBeGreaterThan(0);
      expect(definition.indexOf("clearance_payment_policy_context")).toBeLessThan(
        definition.indexOf("insert into public.clearance_configuration_heads"),
      );
      await f.db.exec(
        "set session authorization policy_operator;begin;set local role fte_clearance_operator",
      );
      await f.db.query("select set_config('request.jwt.claims',$1,true)", [
        JSON.stringify({
          role: "authenticated",
          sub: primary,
          clearance_subject: primary,
          clearance_session_epoch: "1",
        }),
      ]);
      expect(
        (
          await f.db.query("select clearance_configuration_lock($1,'term','direct-lock') result", [
            primary,
          ])
        ).rows[0].result,
      ).toMatchObject({ generation: 0 });
      await f.db.exec("rollback;set session authorization postgres;reset role");
    } finally {
      await f.db.close();
    }
  },
  60_000,
);
const primary = "primary:00000000-0000-4000-8000-000000000091";
const officer = "officer:00000000-0000-4000-8000-000000000092";
const payable = "00000000-0000-4000-8000-000000000093";
async function fixture() {
  const { PGlite } = await import(/* @vite-ignore */ process.env.CLEARANCE_PGLITE_MODULE!);
  const db: Db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
grant usage on schema public to anon,authenticated,service_role;
create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());`);
  const directory = new URL("../supabase/migrations/", import.meta.url);
  for (const file of readdirSync(directory)
    .filter((n) => n.endsWith(".sql") && n <= "20261116000003_clearance_all_payables_policy.sql")
    .sort())
    await db.exec(readFileSync(new URL(file, directory), "utf8"));
  await db.exec(`insert into councils(id,name) values('fte-ssc','Synthetic FTE'),('other','Synthetic other');
insert into academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on) values
('term','fte-ssc','term','2026-2027','First Semester','2026-08-01','2026-12-20'),
('other-term','fte-ssc','other-term','2026-2027','Second Semester','2027-01-01','2027-05-01'),
('foreign-term','other','foreign-term','2026-2027','First Semester','2026-08-01','2026-12-20');
revoke select on pg_catalog.pg_largeobject from public;
create role policy_operator login noinherit;grant fte_clearance_operator to policy_operator;
create role policy_runtime login noinherit;grant fte_clearance_runtime to policy_runtime;`);
  await db.query(
    "insert into admin_primary_accounts(id,council_id,username,password_hash) values($1,'fte-ssc','synthetic-policy',$2)",
    [primary.slice(8), `scrypt$${"a".repeat(32)}$${"b".repeat(128)}`],
  );
  await db.query(
    "insert into admin_accounts(id,council_id,email,sections) values($1,'fte-ssc','synthetic@example.invalid','{dashboard}')",
    [officer.slice(8)],
  );
  for (const actor of [primary, officer])
    for (const action of ["read", "configure", "verify_manual", "override", "revoke"])
      await db.query(
        "insert into clearance_access_grants(subject,term_id,action) values($1,'term',$2)",
        [actor, action],
      );
  await db.exec(
    "insert into clearance_roster_identities(student_id,display_name) values('S-1','Synthetic One');insert into clearance_roster_memberships values('term','S-1',now())",
  );
  const scope = {
    termId: "term",
    templateId: "policy-template",
    termLabel: "First Semester AY 2026-2027",
  };
  const session = async () => ({ subject: primary, primaryEpoch: 1 });
  const pool = {
    connect: async () => ({
      query: async (sql: string, values?: readonly unknown[]) => {
        if (sql === "BEGIN") await db.exec("set session authorization policy_operator");
        const result = await db.query(sql, values as unknown[]);
        if (sql === "COMMIT" || sql === "ROLLBACK")
          await db.exec("set session authorization postgres;reset role");
        return result;
      },
      release() {},
    }),
  };
  const workflow = (bypassReview = false) => {
    const context = createOperatorContextAccess(primary, session, pool, scope);
    return createConfigurationWorkflow({
      repository: context.repository,
      session,
      grants: async () => context.current().grants,
      review: async (d, a) =>
        bypassReview
          ? { authorityReference: "Synthetic old writer", reviewedStudentIds: ["S-1"] }
          : reviewOperatorConfiguration(d, context.current(), a),
    });
  };
  const source = (extra: Record<string, unknown> = {}) => ({
    id: payable,
    slug: "synthetic-dues",
    title: "Synthetic dues",
    version: 1,
    councilId: "fte-ssc",
    termId: "term",
    pricing: "fixed",
    priceCents: 5000,
    ...extra,
  });
  const put = async (value = source()) =>
    db.query("insert into council_payables(id,slug,version,config) values($1,$2,$3,$4::jsonb)", [
      value.id,
      value.slug,
      value.version,
      JSON.stringify(value),
    ]);
  const optIn = async () =>
    db.exec(
      "insert into clearance_term_policies(council_id,term_id,mode,revision,authority_reference) values('fte-ssc','term','all_payables',1,'Synthetic owner authorization')",
    );
  const coverage = async () =>
    (await db.query("select clearance_payment_policy_context('term') result")).rows[0]
      .result as Record<string, unknown>;
  const draft = (sourceId = payable, chargeCents = "5000") => ({
    ...scope,
    revision: 1,
    term: scope.termLabel,
    applicableGroups: [WHOLE_TERM_ROSTER_GROUP],
    signoffRoles: ["FTE SSC"],
    requirements: [
      {
        id: "dues",
        sourceId,
        label: "Synthetic dues",
        kind: "payment" as const,
        chargeCents,
        manualVerification: false,
        verificationGuidance: "",
      },
    ],
  });
  const publish = async () => {
    const w = workflow();
    const staged = await w.stage(draft(), 0);
    const approved = await w.approve({
      ...scope,
      revision: 1,
      draftDigest: staged.digest,
      confirm: true,
    });
    await w.publish({
      ...scope,
      revision: 1,
      approvedDigest: approved.digest,
      expectedActiveDigest: null,
      confirm: true,
    });
    const initialize = createClearanceInitialization(primary, session, pool);
    const plan = await initialize.plan("term", "policy-template");
    await initialize.confirm("synthetic-initialize", plan, {
      reviewedExactStudents: true,
      initializeEmptyCases: true,
    });
    return { w, approved };
  };
  const runtime = async (sql: string, values: unknown[] = []) => {
    await db.exec(
      "set session authorization policy_runtime;begin;set local role fte_clearance_runtime",
    );
    try {
      await db.query("select set_config('request.jwt.claims',$1,true)", [
        JSON.stringify({
          role: "authenticated",
          sub: officer,
          clearance_subject: officer,
          clearance_session_epoch: "1",
        }),
      ]);
      const result = await db.query(sql, values);
      await db.exec("commit");
      return result;
    } finally {
      await db.exec("rollback;set session authorization postgres;reset role");
    }
  };
  return {
    db,
    scope,
    workflow,
    source,
    put,
    optIn,
    coverage,
    draft,
    publish,
    runtime,
    operatorContext: () => createOperatorContextAccess(primary, session, pool, scope).read(),
  };
}
it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "distinguishes truly empty coverage from unmapped, malformed and unsupported payable blockers",
  async () => {
    const f = await fixture();
    try {
      await f.optIn();
      expect(await f.coverage()).toMatchObject({
        mode: "all_payables",
        coverageComplete: true,
        approvalSupported: false,
        sourceCount: 0,
      });
      await f.put(f.source({ termId: null, councilId: null }));
      expect(await f.coverage()).toMatchObject({ coverageComplete: false, blockerCount: 1 });
      await f.db.query("update council_payables set config=$1::jsonb", [
        JSON.stringify(f.source({ councilId: "other", termId: "foreign-term" })),
      ]);
      expect(await f.coverage()).toMatchObject({ coverageComplete: true, sourceCount: 0 });
      await f.db.query("update council_payables set config=$1::jsonb", [
        JSON.stringify(f.source({ councilId: "other", termId: "term" })),
      ]);
      expect(await f.coverage()).toMatchObject({ coverageComplete: false });
      await f.db.query("update council_payables set config=$1::jsonb", [
        JSON.stringify(f.source({ pricing: "variable" })),
      ]);
      expect(await f.coverage()).toMatchObject({ coverageComplete: false });
      await f.db.query("update council_payables set config=$1::jsonb", [
        JSON.stringify(f.source()),
      ]);
      expect(await f.coverage()).toMatchObject({
        coverageComplete: true,
        approvalSupported: true,
        sourceCount: 1,
      });
    } finally {
      await f.db.close();
    }
  },
  60_000,
);
it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "captures immutable approval proof and invalidates initialization, runtime reads and old commit paths after catalog changes",
  async () => {
    const f = await fixture();
    try {
      await f.optIn();
      await f.put();
      await f.publish();
      expect(
        (await f.db.query("select count(*)::int n from clearance_payment_policy_approvals")).rows,
      ).toEqual([{ n: 1 }]);
      const caseId = String((await f.db.query("select id from clearance_cases")).rows[0].id);
      const contextSql =
        "select clearance_read_officer_context($1,'term','policy-template',1,'grants',null,null) result";
      const grants = (await f.runtime(contextSql, [officer])).rows[0].result as {
        action: string;
      }[];
      expect(grants.map((g) => g.action)).not.toContain("verify_manual");
      expect(grants.map((g) => g.action)).not.toContain("override");
      const before = (
        await f.runtime("select clearance_read_atomic_case($1,$2) result", [caseId, officer])
      ).rows[0].result as Record<string, unknown>;
      const state = before.record as Record<string, unknown>;
      expect((await f.operatorContext()).paymentPolicy?.activeApprovalCurrent).toBe(true);
      await expect(
        f.db.query("update clearance_payment_policy_approvals set policy_revision=2"),
      ).rejects.toThrow();
      await f.db.exec(
        "update council_payables set version=2,config=jsonb_set(config,'{version}','2')",
      );
      expect((await f.operatorContext()).paymentPolicy?.activeApprovalCurrent).toBe(false);
      await expect(f.runtime(contextSql, [officer])).rejects.toThrow("new template revision");
      await expect(
        f.runtime("select clearance_read_atomic_case($1,$2)", [caseId, officer]),
      ).rejects.toThrow();
      await expect(
        f.runtime("select clearance_commit_case($1,$2,0,$3,$4::jsonb)", [
          caseId,
          officer,
          before.transactionToken,
          JSON.stringify(state),
        ]),
      ).rejects.toThrow();
      await expect(
        createClearanceInitialization(
          primary,
          async () => ({ subject: primary, primaryEpoch: 1 }),
          {
            connect: async () => ({
              query: async (sql: string, values?: readonly unknown[]) => {
                if (sql === "BEGIN") await f.db.exec("set session authorization policy_operator");
                const result = await f.db.query(sql, values as unknown[]);
                if (sql === "COMMIT" || sql === "ROLLBACK")
                  await f.db.exec("set session authorization postgres;reset role");
                return result;
              },
              release() {},
            }),
          },
        ).plan("term", "policy-template"),
      ).rejects.toThrow();
      expect(
        (await f.db.query("select state->'signoffs' signatures from clearance_cases")).rows,
      ).toEqual([{ signatures: [] }]);
    } finally {
      await f.db.close();
    }
  },
  60_000,
);
it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "SQL approval rejects omitted, foreign, stale and off-system substitutions even from a legacy application writer",
  async () => {
    const f = await fixture();
    try {
      await f.optIn();
      await f.put();
      const scenarios = [
        {
          ...f.draft(),
          requirements: [
            {
              ...f.draft().requirements[0],
              kind: "manual" as const,
              sourceId: "paper",
              manualVerification: true,
              verificationGuidance: "Synthetic external receipt",
            },
          ],
        },
        f.draft("00000000-0000-4000-8000-000000000099"),
        f.draft(payable, "4000"),
        {
          ...f.draft(),
          requirements: [
            {
              ...f.draft().requirements[0],
              manualVerification: true,
              verificationGuidance: "Synthetic external receipt",
            },
          ],
        },
      ];
      for (let i = 0; i < scenarios.length; i++) {
        const value = { ...scenarios[i], templateId: `policy-template`, revision: i + 1 };
        const w = f.workflow(true);
        const staged = await w.stage(value, i);
        await expect(
          w.approve({ ...f.scope, revision: i + 1, draftDigest: staged.digest, confirm: true }),
        ).rejects.toThrow();
      }
      expect(
        (await f.db.query("select count(*)::int n from clearance_payment_policy_approvals")).rows,
      ).toEqual([{ n: 0 }]);
      const other = f.source({
        id: "00000000-0000-4000-8000-000000000094",
        slug: "second",
        title: "Second payable",
      });
      await f.put(other);
      const w = f.workflow(true);
      const staged = await w.stage({ ...f.draft(), revision: 5 }, 4);
      await expect(
        w.approve({ ...f.scope, revision: 5, draftDigest: staged.digest, confirm: true }),
      ).rejects.toThrow();
    } finally {
      await f.db.close();
    }
  },
  60_000,
);
it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "approval cannot publish after same-price version changes and old approvals cannot bypass an owner policy opt-in",
  async () => {
    const f = await fixture();
    try {
      await f.put();
      const w = f.workflow();
      const staged = await w.stage(f.draft(), 0);
      const approved = await w.approve({
        ...f.scope,
        revision: 1,
        draftDigest: staged.digest,
        confirm: true,
      });
      await f.optIn();
      await expect(
        w.publish({
          ...f.scope,
          revision: 1,
          approvedDigest: approved.digest,
          expectedActiveDigest: null,
          confirm: true,
        }),
      ).rejects.toThrow();
      expect(
        (await f.db.query("select count(*)::int n from clearance_payment_policy_approvals")).rows,
      ).toEqual([{ n: 0 }]);
      const staged2 = await w.stage({ ...f.draft(), revision: 2 }, 1);
      const approved2 = await w.approve({
        ...f.scope,
        revision: 2,
        draftDigest: staged2.digest,
        confirm: true,
      });
      await f.db.exec(
        "update council_payables set version=2,config=jsonb_set(config,'{version}','2')",
      );
      await expect(
        w.publish({
          ...f.scope,
          revision: 2,
          approvedDigest: approved2.digest,
          expectedActiveDigest: null,
          confirm: true,
        }),
      ).rejects.toThrow();
    } finally {
      await f.db.close();
    }
  },
  60_000,
);
it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "private policy tables/helpers preserve exact application ACLs and cannot be changed by configure authority",
  async () => {
    const f = await fixture();
    try {
      await f.optIn();
      await f.put();
      await f.publish();
      for (const [login, role, assertion] of [
        ["policy_operator", "fte_clearance_operator", "clearance_assert_operator_acl"],
        ["policy_runtime", "fte_clearance_runtime", "clearance_assert_runtime_acl"],
      ]) {
        await f.db.exec(`set session authorization ${login};begin;set local role ${role}`);
        expect((await f.db.query(`select ${assertion}() allowed`)).rows).toEqual([
          { allowed: true },
        ]);
        await expect(
          f.db.query("select clearance_payment_policy_context('term')"),
        ).rejects.toThrow();
        await f.db.exec("rollback;set session authorization postgres;reset role");
        await f.db.exec(`set session authorization ${login};begin;set local role ${role}`);
        await expect(f.db.exec("delete from clearance_term_policies")).rejects.toThrow();
        await f.db.exec("rollback;set session authorization postgres;reset role");
      }
    } finally {
      await f.db.close();
    }
  },
  60_000,
);
it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "new, removed, reclassified, repriced and owner-revised payable policies invalidate fresh case reads",
  async () => {
    const f = await fixture();
    try {
      await f.optIn();
      await f.put();
      await f.publish();
      const caseId = String((await f.db.query("select id from clearance_cases")).rows[0].id);
      const read = () =>
        f.runtime("select clearance_read_atomic_case($1,$2) result", [caseId, officer]);
      const before = (await read()).rows[0].result as Record<string, unknown>;
      await f.db.exec("begin");
      await f.put(
        f.source({
          id: "00000000-0000-4000-8000-000000000094",
          slug: "added",
          title: "New payable",
        }),
      );
      await expect(
        f.db.query("select clearance_assert_payment_policy('term',$1::jsonb,true)", [
          JSON.stringify(before.template),
        ]),
      ).rejects.toThrow();
      await f.db.exec("rollback");
      for (const sql of [
        "delete from council_payables",
        "update council_payables set config=jsonb_set(config,'{termId}','\"other-term\"')",
        "update council_payables set config=jsonb_set(config,'{priceCents}','5500')",
        "update clearance_term_policies set revision=2",
      ]) {
        await f.db.exec("begin");
        await f.db.exec(sql);
        await expect(
          f.db.query("select clearance_assert_payment_policy('term',$1::jsonb,true)", [
            JSON.stringify(before.template),
          ]),
        ).rejects.toThrow();
        await f.db.exec("rollback");
      }
      expect((await read()).rows[0].result).toEqual(before);
      await expect(
        f.db.query("select clearance_assert_payment_policy_state('term',$1::jsonb)", [
          JSON.stringify({ overrides: [{ decision: "verify_manual" }] }),
        ]),
      ).rejects.toThrow();
    } finally {
      await f.db.close();
    }
  },
  60_000,
);
it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "sign-only SQL eligibility mirrors authoritative verified totals and refuses unresolved or inconsistent receipts",
  async () => {
    const f = await fixture();
    try {
      await f.optIn();
      await f.put();
      await f.publish();
      const caseId = String((await f.db.query("select id from clearance_cases")).rows[0].id);
      const check = () =>
        f.db.query("select clearance_assert_all_payables_paid($1,$2)", [caseId, officer]);
      await expect(check()).rejects.toThrow("must be paid");
      const rid = "00000000-0000-4000-8000-000000000095";
      const data = {
        id: rid,
        payableId: payable,
        identity: { studentId: "S-1" },
        paymentStatus: "verified",
        totalCents: 5000,
        paidCents: 7000,
      };
      await f.db.query(
        "insert into council_payment_submissions(id,payable_id,reference,student_id,method_key,transaction_reference,quantity,total_cents,payment_status,version,data) values($1,$2,'SYNTHETIC-1','S-1','cash','SYNTHETIC-1',1,5000,'verified',1,$3::jsonb)",
        [rid, payable, JSON.stringify(data)],
      );
      // Owner-only synthetic corruption witnesses. Normal payment transitions keep
      // their production trigger; this isolated fixture exercises the defensive reader.
      await f.db.exec("alter table council_payment_submissions disable trigger user");
      await expect(check()).resolves.toBeDefined();
      for (const [label, change] of [
        ["pending", { paymentStatus: "pending" }],
        ["refunded", { paymentStatus: "refunded" }],
        ["rejected", { paymentStatus: "rejected" }],
        ["cancelled", { paymentStatus: "cancelled" }],
        ["underpaid", { paidCents: 4999 }],
        ["fractional", { paidCents: 5000.5 }],
        ["unsafe", { paidCents: 9007199254740992 }],
        ["identity", { identity: { studentId: "S-2" } }],
        ["id", { id: "00000000-0000-4000-8000-000000000099" }],
        ["payable", { payableId: "00000000-0000-4000-8000-000000000099" }],
      ] as const) {
        const next = { ...data, ...change };
        await f.db.query(
          "update council_payment_submissions set data=$1::jsonb,payment_status=$2",
          [JSON.stringify(next), "paymentStatus" in change ? change.paymentStatus : "verified"],
        );
        await expect(check(), label).rejects.toThrow();
      }
      await f.db.query(
        "update council_payment_submissions set data=$1::jsonb,payment_status='verified',student_id=''",
        [JSON.stringify({ ...data, identity: { studentId: "" } })],
      );
      await expect(check()).rejects.toThrow("Unidentified");
      await f.db.query(
        "update council_payment_submissions set data=$1::jsonb,payment_status='verified',student_id='S-1',total_cents=4000",
        [JSON.stringify({ ...data, totalCents: 4000, paidCents: 10000 })],
      );
      await expect(check()).rejects.toThrow("must be paid");
      // Extra cash/change does not cover a second required order: sum totals only.
      await f.db.query("update council_payment_submissions set data=$1::jsonb,total_cents=5000", [
        JSON.stringify(data),
      ]);
      await expect(check()).resolves.toBeDefined();
      await f.db.exec("alter table council_payment_submissions enable trigger user");
      expect(
        (await f.runtime("select clearance_read_atomic_case($1,$2) result", [caseId, officer]))
          .rows,
      ).toHaveLength(1);
    } finally {
      await f.db.close();
    }
  },
  60_000,
);
it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE)(
  "actual legacy commit dispatch cannot sign unpaid cases and revoke remains possible after payment ceases to satisfy",
  async () => {
    const f = await fixture();
    try {
      await f.optIn();
      await f.put();
      await f.publish();
      await f.db.query(
        "insert into clearance_access_grants(subject,term_id,action,signoff_role) values($1,'term','sign','FTE SSC')",
        [officer],
      );
      const caseId = String((await f.db.query("select id from clearance_cases")).rows[0].id);
      const digest = "a".repeat(64);
      const requestId = "synthetic-oldwriter-sign";
      const before = (
        await f.runtime("select clearance_read_atomic_case($1,$2) result", [caseId, officer])
      ).rows[0].result as { record: Record<string, unknown>; transactionToken: string };
      await f.runtime("select clearance_prepare_request($1,$2,$3,$4,0)", [
        caseId,
        officer,
        requestId,
        digest,
      ]);
      const state = {
        ...before.record,
        version: 1,
        signoffs: [{ role: "FTE SSC", actor: officer, evaluationToken: "synthetic" }],
        audit: [
          {
            version: 1,
            requestId,
            actor: officer,
            action: "sign",
            targetId: "FTE SSC",
            reason: "",
            commandDigest: digest,
          },
        ],
      };
      await expect(
        f.runtime("select clearance_commit_case($1,$2,0,$3,$4::jsonb)", [
          caseId,
          officer,
          before.transactionToken,
          JSON.stringify(state),
        ]),
      ).rejects.toThrow("must be paid");
      const rid = "00000000-0000-4000-8000-000000000095";
      await f.db.query(
        "insert into council_payment_submissions(id,payable_id,reference,student_id,method_key,transaction_reference,quantity,total_cents,payment_status,version,data) values($1,$2,'SYNTHETIC-COMMIT','S-1','cash','SYNTHETIC-COMMIT',1,5000,'verified',1,$3::jsonb)",
        [
          rid,
          payable,
          JSON.stringify({
            id: rid,
            payableId: payable,
            identity: { studentId: "S-1" },
            paymentStatus: "verified",
            totalCents: 5000,
            paidCents: 5000,
          }),
        ],
      );
      const fresh = (
        await f.runtime("select clearance_read_atomic_case($1,$2) result", [caseId, officer])
      ).rows[0].result as typeof before;
      await expect(
        f.runtime("select clearance_commit_case($1,$2,0,$3,$4::jsonb)", [
          caseId,
          officer,
          fresh.transactionToken,
          JSON.stringify(state),
        ]),
      ).resolves.toBeDefined();
      await f.db.exec(
        "update council_payment_submissions set payment_status='refunded',data=jsonb_set(data,'{paymentStatus}','\"refunded\"')",
      );
      const signed = (
        await f.runtime("select clearance_read_atomic_case($1,$2) result", [caseId, officer])
      ).rows[0].result as typeof before;
      const revokeId = "synthetic-oldwriter-revoke";
      await f.runtime("select clearance_prepare_request($1,$2,$3,$4,1)", [
        caseId,
        officer,
        revokeId,
        digest,
      ]);
      const revoked = {
        ...signed.record,
        version: 2,
        signoffs: [],
        audit: [
          ...(signed.record.audit as unknown[]),
          {
            version: 2,
            requestId: revokeId,
            actor: officer,
            action: "revoke",
            targetId: "FTE SSC",
            reason: "Synthetic correction",
            commandDigest: digest,
          },
        ],
      };
      await expect(
        f.runtime("select clearance_commit_case($1,$2,1,$3,$4::jsonb)", [
          caseId,
          officer,
          signed.transactionToken,
          JSON.stringify(revoked),
        ]),
      ).resolves.toBeDefined();
    } finally {
      await f.db.close();
    }
  },
  60_000,
);
