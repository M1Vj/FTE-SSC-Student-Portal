// Disposable synthetic PostgreSQL-in-WASM only; never accepts a live database URL.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
const { PGlite } = await import(process.env.CLEARANCE_PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
const root = new URL("../", import.meta.url);
let checks = 0;
const digest = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
try {
  await db.exec(
    "create role anon;create role authenticated;create role service_role;create table admin_accounts(id uuid primary key,council_id text,active boolean,session_epoch bigint);",
  );
  for (const file of [
    "20261109000001_clearance_foundation.sql",
    "20261110000001_roster_plan_storage.sql",
    "20261110000003_clearance_configuration_versions.sql",
  ])
    await db.exec(readFileSync(new URL(`supabase/migrations/${file}`, root), "utf8"));
  const actor = "officer:00000000-0000-4000-8000-000000000001";
  await db.exec(
    "insert into admin_accounts values('00000000-0000-4000-8000-000000000001','fte-ssc',true,1)",
  );
  for (const action of ["read", "configure"])
    await db.query(
      "insert into clearance_access_grants(subject,term_id,action)values($1,'term',$2)",
      [actor, action],
    );
  await db.query("select set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({
      role: "authenticated",
      sub: actor,
      clearance_subject: actor,
      clearance_session_epoch: "1",
    }),
  ]);
  const lock = async () =>
    (await db.query("select clearance_configuration_lock($1,'term','template') result", [actor]))
      .rows[0].result;
  const save = (g, s, p) =>
    db.query("select clearance_configuration_save($1,'term','template',$2,$3::jsonb,$4)", [
      actor,
      g,
      JSON.stringify(s),
      p === null ? null : JSON.stringify(p),
    ]);
  const reject = async (fn, pattern) => {
    await assert.rejects(fn, pattern);
    checks++;
  };
  const template = {
    id: "template",
    revision: 1,
    termId: "term",
    requirements: [{ id: "r", label: "Synthetic", kind: "manual", sourceId: "manual" }],
    signoffRoles: ["Synthetic role"],
    sourcePlan: {
      templateId: "template",
      templateRevision: 1,
      termId: "term",
      status: "draft",
      authorityReference: "",
      approvedBy: "",
      reviewedStudentIds: [],
      bindings: [],
    },
  };
  const draft = {
    template,
    planning: {
      termLabel: "Synthetic",
      applicableGroupLabels: ["Synthetic"],
      manualVerificationProposals: [],
    },
    publishable: false,
  };
  let state = (await lock()).state;
  assert.equal((await lock()).generation, 0);
  checks++;
  const emptyApproval = {
    revision: 0,
    draftDigest: null,
    digest: digest(template),
    actor,
    template,
  };
  await reject(
    () =>
      save(
        0,
        {
          ...state,
          approvals: [emptyApproval],
          audit: [{ action: "approve", actor, revision: 0, digest: emptyApproval.digest }],
        },
        template,
      ),
    /staged version/,
  );
  state.versions.push({ revision: 1, digest: digest(draft), actor, draft });
  state.audit.push({ action: "stage", actor, revision: 1, digest: digest(draft) });
  await reject(
    () =>
      save(0, { ...state, versions: [{ ...state.versions[0], digest: "a".repeat(64) }] }, draft),
    /digest mismatch/,
  );
  await save(0, state, draft);
  assert.equal((await lock()).generation, 1);
  checks++;
  await reject(() => save(0, state, draft), /generation conflict/);
  const approved = structuredClone(template);
  Object.assign(approved.sourcePlan, {
    status: "approved",
    approvedBy: actor,
    authorityReference: "synthetic-policy",
    reviewedStudentIds: ["SYNTHETIC-1"],
  });
  const approval = {
    revision: 1,
    draftDigest: digest(draft),
    digest: digest(approved),
    actor,
    template: approved,
  };
  const approvedState = structuredClone(state);
  approvedState.approvals.push(approval);
  approvedState.audit.push({ action: "approve", actor, revision: 1, digest: approval.digest });
  const substitution = structuredClone(approvedState);
  substitution.approvals[0].template.signoffRoles = ["Substituted"];
  substitution.approvals[0].digest = digest(substitution.approvals[0].template);
  substitution.audit[1].digest = substitution.approvals[0].digest;
  await reject(
    () => save(1, substitution, substitution.approvals[0].template),
    /Invalid approved version/,
  );
  await save(1, approvedState, approved);
  assert.equal((await lock()).generation, 2);
  checks++;
  const published = structuredClone(approvedState);
  published.active = { revision: 1, digest: approval.digest };
  published.audit.push({ action: "publish", actor, revision: 1, digest: approval.digest });
  await db.exec("begin");
  await save(2, published, null);
  await db.exec("rollback");
  assert.equal((await lock()).generation, 2);
  checks++;
  await save(2, published, null);
  assert.deepEqual((await lock()).state.active, published.active);
  checks++;
  await reject(
    () => db.exec("update clearance_configuration_history set actor='tamper'"),
    /immutable/,
  );
  await reject(() => db.exec("truncate clearance_configuration_history"), /immutable/);
  const mutated = structuredClone(published);
  mutated.versions[0].draft.template.signoffRoles = ["tamper"];
  mutated.audit.push({ action: "publish", actor, revision: 1, digest: approval.digest });
  await reject(() => save(3, mutated, null), /immutable/);
  await db.exec("update clearance_access_grants set active=false where action='configure'");
  await reject(lock, /access required/);
  await db.exec("update clearance_access_grants set active=true");
  await db.exec("update admin_accounts set session_epoch=2");
  await reject(lock, /access required/);
  await db.exec("update admin_accounts set session_epoch=1");
  await db.exec("set role authenticated");
  await reject(lock, /permission denied/);
  await db.exec("reset role");
  assert.equal(
    (await db.query("select count(*)::integer n from clearance_configuration_history")).rows[0].n,
    3,
  );
  checks++;
  console.log(
    `${checks} synthetic SQL assertions passed. No real multiconnection contention, restart, or live grants tested.`,
  );
} finally {
  await db.close();
}
