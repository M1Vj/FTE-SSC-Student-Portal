import assert from "node:assert/strict";

/** Synthetic fixtures only. No networking, deployment or live credentials. */
export async function probeClearanceDurableFence(db) {
  const id = "00000000-0000-4000-8000-000000000001";
  const actor = "officer:00000000-0000-4000-8000-000000000010";
  const other = "officer:00000000-0000-4000-8000-000000000020";
  const digest = "a".repeat(64);
  let count = 0;
  const eq = (actual, expected) => {
    assert.deepEqual(actual, expected);
    count++;
  };
  const reject = async (f) => {
    await assert.rejects(f);
    count++;
  };
  const claims = (who = actor, epoch = "7") =>
    db.query("select set_config('request.jwt.claims',$1,false)", [
      JSON.stringify({
        role: "authenticated",
        sub: "synthetic",
        clearance_subject: who,
        clearance_session_epoch: epoch,
      }),
    ]);
  const prepare = (request = "fence-access-check", who = actor, hash = digest, version = 0) =>
    db
      .query("select clearance_prepare_request($1,$2,$3,$4,$5) result", [
        id,
        who,
        request,
        hash,
        version,
      ])
      .then((r) => r.rows[0].result);
  const inspect = (who = actor) =>
    db
      .query("select clearance_inspect_fence($1,$2) result", [id, who])
      .then((r) => r.rows[0].result);
  const scope = {
    templateId: "template",
    templateRevision: 1,
    termId: "term",
    studentId: "DEMO-1",
  };
  const state = { scope, version: 0, overrides: [], signoffs: [], audit: [] };
  await db.query(
    "insert into admin_accounts(id,council_id,active,session_epoch) values($1,'fte-ssc',true,7),($2,'fte-ssc',true,7)",
    [actor.slice(8), other.slice(8)],
  );
  await db.query(
    "insert into clearance_template_versions(template_id,revision,term_id,definition) values('template',1,'term',$1)",
    [JSON.stringify({ requirements: [] })],
  );
  await db.query(
    "insert into clearance_cases(id,template_id,template_revision,term_id,student_id,state) values($1,'template',1,'term','DEMO-1',$2)",
    [id, JSON.stringify(state)],
  );
  await db.query(
    "insert into clearance_access_grants(subject,term_id,action) values($1,'term','read'),($2,'term','read')",
    [actor, other],
  );
  await reject(() => inspect());
  await claims();
  eq((await inspect()).status, "clear");
  await reject(() => prepare()); // read-only cannot reserve
  await db.query(
    "insert into clearance_access_grants(subject,term_id,action,signoff_role) values($1,'term','sign','finance'),($2,'term','sign','finance')",
    [actor, other],
  );
  const entry = {
    version: 1,
    requestId: "fence-access-check",
    actor,
    action: "sign",
    targetId: "finance",
    reason: "",
    commandDigest: digest,
  };
  const next = { ...state, version: 1, audit: [entry] };
  const commit = async (value = next, who = actor) => {
    const token = (await db.query("select clearance_source_fingerprint($1,$2) token", [id, who]))
      .rows[0].token;
    return db
      .query("select clearance_commit_case($1,$2,0,$3,$4) result", [
        id,
        who,
        token,
        JSON.stringify(value),
      ])
      .then((r) => r.rows[0].result);
  };
  await reject(() => commit()); // old API cannot bypass prepare
  eq((await prepare()).status, "admitted");
  // Simulated lost prepare response/remount: no payload/browser persistence needed.
  eq(await inspect(), {
    caseId: id,
    observedVersion: 0,
    automaticRetryAllowed: false,
    status: "pending",
    requestId: "fence-access-check",
    recoveryStatus: "not_found",
  });
  eq((await prepare()).status, "blocked");
  eq((await prepare("request-2")).status, "blocked");
  await claims(other);
  eq(await inspect(other), {
    caseId: id,
    observedVersion: 0,
    automaticRetryAllowed: false,
    status: "blocked",
  });
  eq((await prepare("other", other)).status, "blocked");
  await reject(() => commit(next, other));
  await claims(actor, "6");
  await reject(() => inspect());
  await reject(() => commit());
  await claims();
  await reject(() => commit({ ...next, audit: [{ ...entry, commandDigest: "b".repeat(64) }] }));
  eq((await inspect()).status, "pending");
  // Admission is separately committed; rolling back execution leaves its fence.
  await db.exec("begin");
  eq(await commit(), { caseId: id, version: 1 });
  await db.exec("rollback");
  eq((await inspect()).status, "pending");
  eq((await db.query("select version from clearance_cases where id=$1", [id])).rows[0].version, 0);
  await db.query("update clearance_cases set student_id='DEMO-CHANGED' where id=$1", [id]);
  eq((await inspect()).status, "blocked");
  await reject(() => commit());
  await db.query("update clearance_cases set student_id='DEMO-1' where id=$1", [id]);
  eq(await commit(), { caseId: id, version: 1 });
  eq((await inspect()).status, "clear");
  eq((await prepare()).status, "blocked");
  await reject(() => commit());
  eq((await db.query("select status,committed_version from clearance_request_fences")).rows, [
    { status: "committed", committed_version: 1 },
  ]);
  eq((await prepare("next", actor, digest, 1)).status, "admitted");
  await db.exec("update clearance_request_fences set created_at='2000-01-01'");
  eq((await inspect()).status, "pending"); // time is never cancellation
  await db.exec("update clearance_access_grants set active=false where action='read'");
  await reject(() => inspect());
  await reject(() => prepare());
  for (const role of ["anon", "authenticated", "service_role"]) {
    eq(
      (
        await db.query(
          "select has_table_privilege($1,'clearance_request_fences','select') allowed",
          [role],
        )
      ).rows[0].allowed,
      false,
    );
    for (const fn of [
      "clearance_fence_case(uuid,text)",
      "clearance_prepare_request(uuid,text,text,text,bigint)",
      "clearance_inspect_fence(uuid,text)",
      "clearance_commit_case(uuid,text,bigint,text,jsonb)",
      "clearance_commit_case_unfenced(uuid,text,bigint,text,jsonb)",
    ]) {
      eq(
        (await db.query("select has_function_privilege($1,$2,'execute') allowed", [role, fn]))
          .rows[0].allowed,
        false,
      );
    }
  }
  return count;
}
