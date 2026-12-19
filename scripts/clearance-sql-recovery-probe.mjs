import assert from "node:assert/strict";

/** Only synthetic fixtures supplied by the caller. No networking or live credentials. */
export async function probeClearanceRequestRecovery(db) {
  const caseId = "00000000-0000-4000-8000-000000000001";
  const actor = "officer:00000000-0000-4000-8000-000000000010";
  const other = "officer:00000000-0000-4000-8000-000000000020";
  const digest = "a".repeat(64);
  const subject = {
    role: "authenticated",
    sub: "synthetic-user",
    clearance_subject: actor,
    clearance_session_epoch: "7",
  };
  const claims = (value) =>
    db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify(value)]);
  const call = (overrides = {}) =>
    db
      .query("select public.clearance_recover_request($1,$2,$3,$4,$5) result", [
        overrides.caseId ?? caseId,
        overrides.actor ?? actor,
        overrides.request ?? "request-1",
        overrides.digest ?? digest,
        overrides.version ?? 0,
      ])
      .then((r) => r.rows[0].result);
  let count = 0;
  const eq = (a, b, label) => {
    assert.deepEqual(a, b, label);
    count++;
  };
  const rejects = async (f, label) => {
    await assert.rejects(f, undefined, label);
    count++;
  };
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
    [caseId, JSON.stringify(state)],
  );
  await db.query(
    "insert into clearance_access_grants(subject,term_id,action) values($1,'term','read'),($2,'term','read')",
    [actor, other],
  );
  await db.query(
    "insert into clearance_access_grants(subject,term_id,action,signoff_role) values($1,'term','sign','finance')",
    [actor],
  );
  await rejects(() => call(), "missing claims");
  for (const diff of [
    { role: "service_role" },
    { role: "anon" },
    { sub: "" },
    { sub: 42 },
    { sub: "x\u200by" },
    { clearance_subject: other },
    { clearance_session_epoch: "6" },
    { clearance_session_epoch: 7 },
  ]) {
    await claims({ ...subject, ...diff });
    await rejects(() => call(), `invalid identity ${JSON.stringify(diff)}`);
  }
  await claims(subject);
  eq((await call()).status, "not_found", "initial authoritative absence");
  await rejects(() => call({ caseId: "00000000-0000-4000-8000-000000000099" }), "missing case");
  for (const invalid of [
    { digest: "a" },
    { digest: "A".repeat(64) },
    { request: "" },
    { request: "x".repeat(129) },
    { version: -1 },
    { version: "9007199254740991" },
  ])
    await rejects(() => call(invalid), "invalid request");
  for (const sql of [
    "update admin_accounts set active=false",
    "update admin_accounts set council_id='other'",
    "update admin_accounts set session_epoch=8",
    "update clearance_access_grants set active=false where action='read'",
  ]) {
    await db.exec(sql);
    await rejects(() => call(), sql);
    await db.exec(
      "update admin_accounts set active=true,council_id='fte-ssc',session_epoch=7; update clearance_access_grants set active=true",
    );
  }
  for (const role of ["anon", "authenticated", "service_role"]) {
    await db.exec(`set role ${role}`);
    await rejects(() => call(), `no execute for ${role}`);
    await db.exec("reset role");
  }
  eq((await call({ version: 1 })).status, "unknown", "client ahead of case");
  const entry = {
    requestId: "request-1",
    version: 1,
    actor,
    at: "2026-11-09T00:00:00Z",
    action: "sign",
    targetId: "finance",
    reason: "PRIVATE-REASON",
    commandDigest: digest,
  };
  const signed = {
    ...state,
    version: 1,
    signoffs: [{ ...scope, role: "finance", actor, evaluationToken: "PRIVATE-EVIDENCE" }],
    audit: [entry],
  };
  const fingerprint = async () =>
    (await db.query("select clearance_source_fingerprint($1,$2) token", [caseId, actor])).rows[0]
      .token;
  const commit = async (value = signed, expectedVersion = 0) =>
    db.query("select clearance_commit_case($1,$2,$3,$4,$5) result", [
      caseId,
      actor,
      expectedVersion,
      await fingerprint(),
      JSON.stringify(value),
    ]);
  await commit(); // Simulate dropping the acknowledgement after this durable transaction.
  const recovered = await call();
  eq(recovered.status, "committed", "recovery after lost acknowledgement");
  eq(recovered.version, 1, "historical commit version");
  eq(recovered.observedVersion, 1, "current observed version");
  eq(
    Object.keys(recovered).sort(),
    [
      "caseId",
      "actor",
      "requestId",
      "commandDigest",
      "observedVersion",
      "status",
      "version",
    ].sort(),
    "minimal envelope",
  );
  eq(JSON.stringify(recovered).includes("PRIVATE"), false, "no audit or evidence disclosure");
  await rejects(() => commit(), "same request cannot produce duplicate commit");
  eq(
    (await db.query("select count(*)::int n from clearance_case_audit")).rows[0].n,
    1,
    "one durable receipt",
  );
  eq(
    (await db.query("select jsonb_array_length(state->'signoffs') n from clearance_cases")).rows[0]
      .n,
    1,
    "one signoff",
  );
  eq((await call({ digest: "b".repeat(64) })).status, "unknown", "changed command binding");
  eq((await call({ version: 1 })).status, "unknown", "changed expected version");
  eq(
    (await call({ request: "never-submitted" })).status,
    "not_found",
    "distinct ID not found is observation only",
  );
  await claims({ ...subject, clearance_subject: other });
  eq((await call({ actor: other })).status, "unknown", "another actor cannot identify receipt");
  await claims(subject);
  const updateReceipt = async (detail) => {
    const changed = { ...signed, audit: [detail] };
    await db.query("update clearance_case_audit set detail=$1 where case_id=$2", [
      JSON.stringify(detail),
      caseId,
    ]);
    await db.query("update clearance_cases set state=$1 where id=$2", [
      JSON.stringify(changed),
      caseId,
    ]);
  };
  const legacy = { ...entry };
  delete legacy.commandDigest;
  await updateReceipt(legacy);
  eq((await call()).status, "unknown", "legacy receipt is not full-command proof");
  for (const diff of [
    { actor: other },
    { requestId: "other" },
    { version: 2 },
    { commandDigest: null },
  ]) {
    await updateReceipt({ ...entry, ...diff });
    eq((await call()).status, "unknown", `inconsistent audit binding ${JSON.stringify(diff)}`);
  }
  await updateReceipt(entry);
  await db.query("update clearance_cases set state=$1 where id=$2", [
    JSON.stringify({ ...signed, audit: [] }),
    caseId,
  ]);
  eq((await call()).status, "unknown", "pruned state history cannot confirm");
  eq(
    (await call({ request: "absent" })).status,
    "unknown",
    "pruned state history cannot prove absence",
  );
  await db.query("update clearance_cases set state=$1 where id=$2", [
    JSON.stringify(signed),
    caseId,
  ]);
  await db.exec("delete from clearance_case_audit");
  eq((await call()).status, "unknown", "state entry without durable audit is inconsistent");
  await db.query(
    "insert into clearance_case_audit(case_id,version,request_id,actor,action,target_id,reason,detail) values($1,1,'request-1',$2,'sign','finance','PRIVATE-REASON',$3)",
    [caseId, actor, JSON.stringify(entry)],
  );
  const laterEntry = { ...entry, version: 2, requestId: "later", commandDigest: "b".repeat(64) };
  await commit({ ...signed, version: 2, audit: [entry, laterEntry] }, 1);
  eq((await call()).version, 1, "later changes do not change original receipt version");
  eq((await call()).observedVersion, 2, "later changes still require fresh projection");
  const latest = { ...signed, version: 2, audit: [entry, laterEntry] };
  for (const audit of [
    [null, null],
    [{}, {}],
    [laterEntry, entry],
    [entry, entry],
  ]) {
    await db.query("update clearance_cases set state=$1 where id=$2", [
      JSON.stringify({ ...latest, audit }),
      caseId,
    ]);
    eq((await call()).status, "unknown", "malformed or reordered complete history cannot confirm");
    eq(
      (await call({ request: "absent" })).status,
      "unknown",
      "malformed or reordered complete history cannot prove absence",
    );
  }
  await db.query("update clearance_cases set state=$1 where id=$2", [
    JSON.stringify(latest),
    caseId,
  ]);
  for (const diff of [
    { action: "revoke" },
    { targetId: "dean" },
    { reason: "other" },
    { actor: other },
  ]) {
    const changed = { ...entry, ...diff };
    await db.query("update clearance_case_audit set detail=$1 where case_id=$2 and version=1", [
      JSON.stringify(changed),
      caseId,
    ]);
    await db.query("update clearance_cases set state=$1 where id=$2", [
      JSON.stringify({ ...latest, audit: [changed, laterEntry] }),
      caseId,
    ]);
    eq((await call()).status, "unknown", "scalar receipt metadata mismatch cannot confirm");
    eq(
      (await call({ request: "absent" })).status,
      "unknown",
      "scalar receipt metadata mismatch cannot prove absence",
    );
  }
  await db.query("update clearance_case_audit set detail=$1 where case_id=$2 and version=1", [
    JSON.stringify(entry),
    caseId,
  ]);
  await db.query("update clearance_cases set state=$1 where id=$2", [
    JSON.stringify(latest),
    caseId,
  ]);
  eq((await call()).status, "committed", "full consistent history remains recoverable");
  const digitDigest = "1" + "0".repeat(63);
  const digitEntry = { ...entry, commandDigest: digitDigest };
  await db.query("update clearance_case_audit set detail=$1 where case_id=$2 and version=1", [
    JSON.stringify(digitEntry),
    caseId,
  ]);
  await db.query("update clearance_cases set state=$1 where id=$2", [
    JSON.stringify({ ...latest, audit: [digitEntry, laterEntry] }),
    caseId,
  ]);
  eq(
    (await call({ digest: digitDigest })).status,
    "committed",
    "digit-only string digest remains valid",
  );
  await db.exec(
    "update clearance_case_audit set detail=jsonb_set(detail,'{commandDigest}',to_jsonb(1e63::numeric)) where version=1; update clearance_cases set state=jsonb_set(state,'{audit,0,commandDigest}',to_jsonb(1e63::numeric))",
  );
  eq(
    (await call({ digest: digitDigest })).status,
    "unknown",
    "numeric JSON digest cannot substitute for a string digest",
  );
  await db.query("update clearance_case_audit set detail=$1 where case_id=$2 and version=1", [
    JSON.stringify(entry),
    caseId,
  ]);
  await db.query("update clearance_cases set state=$1 where id=$2", [
    JSON.stringify(latest),
    caseId,
  ]);
  await db.exec("update clearance_access_grants set active=false where action='read'");
  await rejects(() => call(), "revocation also blocks existing receipt lookup");
  return count;
}
