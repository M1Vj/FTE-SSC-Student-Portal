import assert from "node:assert/strict";

// Requires a disposable synthetic database with both clearance migrations and
// source-table fixtures. Caller owns setup; this never connects or migrates.
export async function probeClearanceAtomicCommit(db) {
  const id = "00000000-0000-4000-8000-000000000001",
    payable = "00000000-0000-4000-8000-000000000002",
    event = "00000000-0000-4000-8000-000000000003";
  await db.exec(
    "insert into admin_accounts values('00000000-0000-4000-8000-000000000010','fte-ssc',true,1)",
  );
  const scope = {
    templateId: "template",
    templateRevision: 1,
    termId: "term",
    studentId: "DEMO-1",
  };
  const base = { scope, version: 0, overrides: [], signoffs: [], audit: [] };
  await db.query("insert into clearance_template_versions values($1,1,$2,$3,now())", [
    "template",
    "term",
    JSON.stringify({
      requirements: [
        { kind: "payment", sourceId: payable },
        { kind: "attendance", sourceId: event },
      ],
    }),
  ]);
  await db.query(
    "insert into clearance_cases(id,template_id,template_revision,term_id,student_id,state) values($1,$2,1,$3,$4,$5)",
    [id, "template", "term", "DEMO-1", JSON.stringify(base)],
  );
  await db.exec(
    "insert into clearance_access_grants(subject,term_id,action) values('officer:00000000-0000-4000-8000-000000000010','term','read'); insert into clearance_access_grants(subject,term_id,action,signoff_role) values('officer:00000000-0000-4000-8000-000000000010','term','sign','finance');",
  );
  await db.query("insert into council_payables values($1,1,$2)", [payable, "{}"]);
  await db.query("insert into event_attendance_events values($1,1,$2)", [event, "{}"]);
  const fingerprint = async () =>
    (
      await db.query("select clearance_source_fingerprint($1,$2) token", [
        id,
        "officer:00000000-0000-4000-8000-000000000010",
      ])
    ).rows[0].token;
  const commit = async (
    state,
    token,
    version = 0,
    actor = "officer:00000000-0000-4000-8000-000000000010",
  ) =>
    db.query("select clearance_commit_case($1,$2,$3,$4,$5) ack", [
      id,
      actor,
      version,
      token,
      JSON.stringify(state),
    ]);
  const entry = (version, requestId = "request-" + version) => ({
    actor: "officer:00000000-0000-4000-8000-000000000010",
    version,
    requestId,
    action: "sign",
    targetId: "finance",
    reason: "",
    at: "2026-11-09T14:00:00Z",
  });
  let count = 0;
  let token = await fingerprint();
  assert.match(token, /^[a-f0-9]{64}$/);
  count++;
  await assert.rejects(() =>
    db.query("select clearance_source_fingerprint($1,$2)", [id, "officer:other"]),
  );
  count++;
  for (const role of ["anon", "authenticated", "service_role"]) {
    await db.exec("set role " + role);
    await assert.rejects(() =>
      db.query("select clearance_source_fingerprint($1,$2)", [
        id,
        "officer:00000000-0000-4000-8000-000000000010",
      ]),
    );
    count++;
    await assert.rejects(() => commit({ ...base, version: 1, audit: [entry(1)] }, token));
    count++;
    await db.exec("reset role");
  }
  await assert.rejects(() =>
    commit(
      { ...base, scope: { ...scope, studentId: "DEMO-2" }, version: 1, audit: [entry(1)] },
      token,
    ),
  );
  count++;
  await assert.rejects(() =>
    commit({ ...base, version: 1, audit: [{ ...entry(1), targetId: "dean" }] }, token),
  );
  count++;
  await assert.rejects(() => commit({ ...base, version: 1, audit: [entry(1)] }, token, 1));
  count++;
  await db.query(
    "insert into council_payment_submissions(id,payable_id,version,data) values($1,$2,1,$3)",
    ["00000000-0000-4000-8000-000000000004", payable, "{}"],
  );
  await assert.rejects(() => commit({ ...base, version: 1, audit: [entry(1)] }, token));
  count++;
  token = await fingerprint();
  const first = { ...base, version: 1, audit: [entry(1)] };
  assert.equal((await commit(first, token)).rows[0].ack.version, 1);
  count++;
  await assert.rejects(() => commit(first, token));
  count++;
  await assert.rejects(() =>
    commit(
      { ...first, version: 2, audit: [{ ...entry(1), actor: "tampered" }, entry(2)] },
      token,
      1,
    ),
  );
  count++;
  await assert.rejects(() =>
    commit({ ...first, version: 2, audit: [entry(1), entry(2, "request-1")] }, token, 1),
  );
  count++;
  assert.equal(
    (await db.query("select version from clearance_cases where id=$1", [id])).rows[0].version,
    1,
  );
  count++;
  assert.equal((await db.query("select count(*)::int n from clearance_case_audit")).rows[0].n, 1);
  count++;
  for (const [table, sql, params] of [
    [
      "template",
      "update clearance_template_versions set definition=definition||'{\"extra\":true}'::jsonb",
      [],
    ],
    ["grant", "update clearance_access_grants set version=version+1 where action='sign'", []],
    ["event", "update event_attendance_events set revision=revision+1", []],
    [
      "record",
      "insert into event_attendance_records values($1,$2,$3)",
      ["00000000-0000-4000-8000-000000000005", event, "{}"],
    ],
    [
      "registration",
      "insert into event_attendance_registrations values($1,$2,$3)",
      ["00000000-0000-4000-8000-000000000006", event, "{}"],
    ],
    [
      "device",
      "insert into event_attendance_prepared_devices values($1,'officer:00000000-0000-4000-8000-000000000010','device',now())",
      [event],
    ],
    [
      "excuse",
      "insert into event_attendance_excuses(id,event_id,data) values($1,$2,$3)",
      ["00000000-0000-4000-8000-000000000007", event, "{}"],
    ],
  ]) {
    const old = await fingerprint();
    await db.query(sql, params);
    assert.notEqual(await fingerprint(), old, table);
    count++;
    await assert.rejects(() =>
      commit({ ...first, version: 2, audit: [entry(1), entry(2)] }, old, 1),
    );
    count++;
  }
  await db.exec("update clearance_access_grants set active=false where action='sign'");
  token = await fingerprint();
  await assert.rejects(() =>
    commit({ ...first, version: 2, audit: [entry(1), entry(2)] }, token, 1),
  );
  count++;
  const manual = {
    ...first,
    version: 2,
    audit: [
      entry(1),
      {
        ...entry(2),
        action: "verify_manual",
        targetId: "dues",
        reason: "Confirmed printed receipt",
        nextOverride: { decision: "verify_manual", evidenceDescription: "Receipt DEMO" },
      },
    ],
  };
  await assert.rejects(() => commit(manual, token, 1));
  count++;
  await db.exec(
    "insert into clearance_access_grants(subject,term_id,action) values('officer:00000000-0000-4000-8000-000000000010','term','verify_manual')",
  );
  token = await fingerprint();
  assert.equal((await commit(manual, token, 1)).rows[0].ack.version, 2);
  count++;
  const tokens = async (actor) =>
    (await db.query("select clearance_source_tokens($1,$2) t", [id, actor])).rows[0].t;
  const originalTokens = await tokens("officer:00000000-0000-4000-8000-000000000010");
  await db.exec(
    "insert into admin_accounts values('00000000-0000-4000-8000-000000000011','fte-ssc',true,1)",
  );
  await db.exec(
    "insert into clearance_access_grants(subject,term_id,action) values('officer:00000000-0000-4000-8000-000000000011','term','read')",
  );
  const otherTokens = await tokens("officer:00000000-0000-4000-8000-000000000011");
  assert.equal(originalTokens.evidenceToken, otherTokens.evidenceToken);
  count++;
  assert.notEqual(originalTokens.transactionToken, otherTokens.transactionToken);
  count++;
  const beforeOtherStudent = await tokens("officer:00000000-0000-4000-8000-000000000010");
  await db.query("insert into council_payment_submissions values($1,$2,1,'{}','OTHER-STUDENT')", [
    "00000000-0000-4000-8000-000000000099",
    payable,
  ]);
  const afterOtherStudent = await tokens("officer:00000000-0000-4000-8000-000000000010");
  assert.equal(beforeOtherStudent.evidenceToken, afterOtherStudent.evidenceToken);
  count++;
  const beforeAccountChange = await fingerprint();
  await db.exec("update admin_accounts set session_epoch=session_epoch+1");
  assert.notEqual(await fingerprint(), beforeAccountChange);
  count++;
  await db.exec("update admin_accounts set active=false");
  await assert.rejects(fingerprint);
  count++;
  return count;
}
