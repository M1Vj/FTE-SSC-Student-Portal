import assert from "node:assert/strict";
export async function probeClearanceInitialization(db, migrations) {
  await db.exec(
    "create role anon; create role authenticated; create role service_role; create table admin_accounts(id uuid primary key,council_id text,active boolean,session_epoch bigint);",
  );
  for (const sql of migrations) await db.exec(sql);
  const actor = "officer:00000000-0000-4000-8000-000000000001";
  await db.exec(
    "insert into admin_accounts values('00000000-0000-4000-8000-000000000001','fte-ssc',true,1)",
  );
  for (const action of ["read", "configure"])
    await db.query("insert into clearance_access_grants(subject,term_id,action) values($1,$2,$3)", [
      actor,
      "term",
      action,
    ]);
  await db.query("select set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({
      role: "authenticated",
      sub: actor,
      clearance_subject: actor,
      clearance_session_epoch: "1",
    }),
  ]);
  const template = {
    id: "t",
    termId: "term",
    revision: 1,
    requirements: [],
    signoffRoles: ["finance"],
    sourcePlan: { status: "approved", reviewedStudentIds: ["S-1", "S-2"] },
  };
  const approval = { revision: 1, digest: "a".repeat(64), template };
  await db.query("insert into clearance_configuration_heads values($1,$2,1)", ["t", "term"]);
  await db.query(
    "insert into clearance_configuration_history(template_id,term_id,generation,state,actor) values($1,$2,1,$3::jsonb,$4)",
    [
      "t",
      "term",
      JSON.stringify({
        approvals: [approval],
        active: { revision: 1, digest: approval.digest },
      }),
      actor,
    ],
  );
  await db.exec(
    "insert into clearance_roster_identities(student_id,display_name) values('S-1','Synthetic One'),('S-2','Synthetic Two'); insert into clearance_roster_memberships values('term','S-1'),('term','S-2');",
  );
  const plan = async () =>
    (
      await db.query("select clearance_initialization_plan($1,$2,$3) as result", [
        actor,
        "term",
        "t",
      ])
    ).rows[0].result;
  const apply = async (id, p, confirmed = true) =>
    (
      await db.query("select clearance_initialize($1,$2,$3,$4,$5::jsonb,$6) as result", [
        actor,
        "term",
        "t",
        id,
        JSON.stringify(p),
        confirmed,
      ])
    ).rows[0].result;
  const p = await plan();
  await assert.rejects(() => apply("bad", p, false));
  await assert.rejects(() => apply("bad", { ...p, studentIds: ["S-1", "S-3"] }));
  const recover = async (id) =>
    (
      await db.query("select clearance_recover_initialization($1,$2,$3,$4) as result", [
        actor,
        "term",
        "t",
        id,
      ])
    ).rows[0].result;
  assert.deepEqual(await recover("missing"), {
    status: "unknown",
    receipt: null,
    automaticRetryAllowed: false,
  });
  await db.query(
    "insert into clearance_template_versions(template_id,revision,term_id,definition) values('t',1,'term',$1::jsonb)",
    [JSON.stringify({ ...template, id: "conflict" })],
  );
  await assert.rejects(() => apply("conflict", p));
  assert.equal((await db.query("select count(*)::int as n from clearance_cases")).rows[0].n, 0);
  await db.exec("delete from clearance_template_versions");
  const first = await apply("r1", p);
  assert.equal(first.insertedCases, 2);
  assert.deepEqual(await apply("r1", p), first);
  assert.deepEqual(await recover("r1"), {
    status: "committed",
    receipt: first,
    automaticRetryAllowed: false,
  });
  await assert.rejects(() => apply("r1", { ...p, digest: "b".repeat(64) }));
  const cases = (await db.query("select state from clearance_cases order by student_id")).rows;
  assert.equal(cases.length, 2);
  assert.deepEqual(cases[0].state, {
    scope: {
      templateId: "t",
      templateRevision: 1,
      termId: "term",
      studentId: "S-1",
    },
    version: 0,
    overrides: [],
    signoffs: [],
    audit: [],
  });
  await db.exec(
    "update clearance_cases set version=1,state=jsonb_set(state,'{version}','1') where student_id='S-1'",
  );
  assert.equal((await apply("r2", p)).insertedCases, 0);
  assert.equal(
    (await db.query("select version from clearance_cases where student_id='S-1'")).rows[0].version,
    1,
  );
  await db.exec("update clearance_roster_revision set revision=1");
  await assert.rejects(() => apply("r3", p));
  await db.exec("delete from clearance_roster_memberships where student_id='S-2'");
  await assert.rejects(plan);
  await db.exec(
    "insert into clearance_roster_memberships values('term','S-2'); update clearance_access_grants set active=false where action='configure'",
  );
  await assert.rejects(plan);
  assert.equal(
    (
      await db.query(
        "select has_function_privilege('authenticated','clearance_initialize(text,text,text,text,jsonb,boolean)','EXECUTE') as yes",
      )
    ).rows[0].yes,
    false,
  );
  console.log(
    "PASS initialization: explicit confirmation, exact plans, empty state, idempotent receipts, existing state preservation, stale roster and permission rejection, no caller grants. Synthetic single connection only.",
  );
}
