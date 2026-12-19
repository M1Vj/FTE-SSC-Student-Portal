import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { PGlite } = await import(process.env.CLEARANCE_PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
const root = new URL("../", import.meta.url);
let checks = 0;
const equal = (a, b) => {
  assert.deepEqual(a, b);
  checks++;
};
const reject = async (fn) => {
  await assert.rejects(fn);
  checks++;
};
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
    "20261109000005_clearance_request_recovery.sql",
    "20261109000006_clearance_durable_fence.sql",
    "20261110000001_roster_plan_storage.sql",
    "20261110000002_roster_atomic_apply.sql",
    "20261110000003_clearance_configuration_versions.sql",
    "20261110000005_clearance_approved_commit_fence.sql",
  ])
    await db.exec(readFileSync(new URL(`supabase/migrations/${name}`, root), "utf8"));
  const actor = "officer:00000000-0000-4000-8000-000000000010",
    id = "00000000-0000-4000-8000-000000000001";
  const template = {
    id: "template",
    termId: "term",
    revision: 1,
    requirements: [],
    sourcePlan: { status: "approved", reviewedStudentIds: ["DEMO-1"] },
  };
  const state = {
    scope: { templateId: "template", templateRevision: 1, termId: "term", studentId: "DEMO-1" },
    version: 0,
    overrides: [],
    signoffs: [],
    audit: [],
  };
  const doc = {
    active: { revision: 1, digest: "a".repeat(64) },
    approvals: [{ revision: 1, digest: "a".repeat(64), template }],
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
  const claims = (epoch = "7") =>
    db.query("select set_config('request.jwt.claims',$1,false)", [
      JSON.stringify({
        role: "authenticated",
        sub: "synthetic",
        clearance_subject: actor,
        clearance_session_epoch: epoch,
      }),
    ]);
  const read = async () =>
    (await db.query("select clearance_read_atomic_case($1,$2) result", [id, actor])).rows[0].result;
  await reject(read);
  await claims();
  const initial = await read();
  equal(initial.record, state);
  equal(initial.template, template);
  equal(initial.grants.length, 2);
  await db.query("select clearance_prepare_request($1,$2,$3,$4,0)", [
    id,
    actor,
    "request",
    "b".repeat(64),
  ]);
  const next = {
    ...state,
    version: 1,
    audit: [
      {
        version: 1,
        requestId: "request",
        commandDigest: "b".repeat(64),
        actor,
        action: "sign",
        targetId: "finance",
        reason: "",
      },
    ],
  };
  const commit = (token = initial.transactionToken) =>
    db.query("select clearance_commit_case($1,$2,0,$3,$4)", [
      id,
      actor,
      token,
      JSON.stringify(next),
    ]);
  const unchanged = async () => {
    equal((await db.query("select version from clearance_cases")).rows[0].version, 0);
    equal((await db.query("select count(*)::integer n from clearance_case_audit")).rows[0].n, 0);
    equal(
      (await db.query("select status from clearance_request_fences")).rows[0].status,
      "pending",
    );
  };
  // Changed configuration generation alone invalidates the expected source.
  await db.exec("begin");
  await db.query(
    "insert into clearance_configuration_history(template_id,term_id,generation,state,actor)values('template','term',2,$1,$2)",
    [JSON.stringify(doc), actor],
  );
  await db.exec("update clearance_configuration_heads set generation=2");
  equal((await read()).transactionToken === initial.transactionToken, false);
  equal((await read()).evidenceToken, initial.evidenceToken);
  await reject(commit);
  await db.exec("rollback");
  await unchanged();
  // An unrelated roster import changes the conservative transaction fence,
  // but must preserve the case's durable signoff evidence.
  await db.exec("begin");
  await db.exec(
    "insert into clearance_roster_identities(student_id,display_name) values('OTHER-1','Other'); insert into clearance_roster_memberships(term_id,student_id) values('other-term','OTHER-1'); update clearance_roster_revision set revision=1",
  );
  equal((await read()).transactionToken === initial.transactionToken, false);
  equal((await read()).evidenceToken, initial.evidenceToken);
  await reject(commit);
  await db.exec("rollback");
  await unchanged();
  // Target identity still changes shared evidence, not merely the CAS fence.
  await db.exec("begin");
  await db.exec("update clearance_roster_identities set display_name='Changed'");
  equal((await read()).evidenceToken === initial.evidenceToken, false);
  await db.exec("rollback");
  // A different active approved policy still changes shared evidence.
  await db.exec("begin");
  const changedTemplate = { ...template, signoffRoles: ["Changed policy"] };
  const changedDoc = {
    ...doc,
    active: { revision: 1, digest: "c".repeat(64) },
    approvals: [{ revision: 1, digest: "c".repeat(64), template: changedTemplate }],
  };
  await db.query(
    "insert into clearance_configuration_history(template_id,term_id,generation,state,actor) values('template','term',2,$1,$2)",
    [JSON.stringify(changedDoc), actor],
  );
  await db.exec("update clearance_configuration_heads set generation=2");
  await db.query("update clearance_template_versions set definition=$1", [
    JSON.stringify(changedTemplate),
  ]);
  equal((await read()).evidenceToken === initial.evidenceToken, false);
  await reject(commit);
  await db.exec("rollback");
  await unchanged();
  for (const change of [
    "update clearance_roster_revision set revision=1",
    "update clearance_roster_identities set display_name='Changed'",
    "delete from clearance_roster_memberships",
    "update clearance_configuration_heads set generation=0",
    "update clearance_template_versions set definition='{}'",
  ]) {
    await db.exec("begin");
    await db.exec(change);
    await reject(commit);
    await db.exec("rollback");
    await unchanged();
  }
  await claims("8");
  await reject(read);
  await reject(commit);
  await claims();
  await unchanged();
  await db.exec("update clearance_access_grants set active=false where action='read'");
  await reject(read);
  await db.exec("update clearance_access_grants set active=true where action='read'");
  for (const role of ["anon", "authenticated", "service_role"]) {
    await db.exec(`set role ${role}`);
    await reject(read);
    await reject(commit);
    await db.exec("reset role");
  }
  // Explicit rollback after successful mutation preserves all three ledgers.
  await db.exec("begin");
  await commit();
  await db.exec("rollback");
  await unchanged();
  await commit();
  equal((await db.query("select version from clearance_cases")).rows[0].version, 1);
  equal(
    (await db.query("select status from clearance_request_fences")).rows[0].status,
    "committed",
  );
  console.log(
    `${checks} synthetic approved-config/roster commit assertions passed. Single-connection PGlite, not a PostgreSQL concurrency proof.`,
  );
} finally {
  await db.close();
}
