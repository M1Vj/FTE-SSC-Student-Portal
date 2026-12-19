import assert from "node:assert/strict";

// Caller supplies an isolated synthetic database. No connection, migration,
// credential access or production reads occur in this exported probe.
export async function probeClearanceScopedSource(db) {
  const caseId = "00000000-0000-4000-8000-000000000001";
  const source = "00000000-0000-4000-8000-000000000002";
  const actor = "officer:00000000-0000-4000-8000-000000000010";
  const subject = {
    role: "authenticated",
    sub: "synthetic-authenticated-user",
    clearance_subject: actor,
    clearance_session_epoch: "7",
  };
  const claims = (value) =>
    db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify(value)]);
  const call = (requirement = "dues", overrides = {}) =>
    db
      .query("select public.clearance_read_scoped_source($1,$2,$3,$4,$5) result", [
        overrides.caseId ?? caseId,
        overrides.actor ?? actor,
        overrides.term ?? "term",
        requirement,
        overrides.source ?? source,
      ])
      .then((r) => r.rows[0].result);
  let assertions = 0;
  const eq = (a, b, label) => {
    assert.deepEqual(a, b, label);
    assertions++;
  };
  const rejects = async (f, label) => {
    await assert.rejects(f, undefined, label);
    assertions++;
  };
  await db.query(
    "insert into admin_accounts(id,council_id,active,session_epoch) values($1,'fte-ssc',true,7)",
    [actor.slice(8)],
  );
  const definition = {
    id: "template",
    revision: 1,
    termId: "term",
    requirements: [
      { id: "dues", kind: "payment", sourceId: source },
      { id: "event", kind: "attendance", sourceId: source },
    ],
    sourcePlan: {
      templateId: "template",
      templateRevision: 1,
      termId: "term",
      status: "approved",
      approvedBy: "synthetic officer",
      authorityReference: "synthetic policy",
      reviewedStudentIds: ["DEMO-1"],
      bindings: [
        { requirementId: "dues", sourceId: source, kind: "payment", chargeCents: 100 },
        { requirementId: "event", sourceId: source, kind: "attendance" },
      ],
    },
  };
  const setDefinition = (d) =>
    db.query("update clearance_template_versions set definition=$1 where template_id='template'", [
      JSON.stringify(d),
    ]);
  await db.query(
    "insert into clearance_template_versions(template_id,revision,term_id,definition) values('template',1,'term',$1)",
    [JSON.stringify(definition)],
  );
  await db.query(
    "insert into clearance_cases(id,template_id,template_revision,term_id,student_id,state) values($1,'template',1,'term','DEMO-1','{}')",
    [caseId],
  );
  await db.query(
    "insert into clearance_access_grants(subject,term_id,action) values($1,'term','read')",
    [actor],
  );
  await db.query("insert into council_payables(id,version,config) values($1,1,$2)", [
    source,
    JSON.stringify({ id: source, version: 1, bankAccount: "PRIVATE-PAYABLE" }),
  ]);
  await db.query(
    "insert into event_attendance_events(id,code,revision,data) values($1,'synthetic',1,$2)",
    [
      source,
      JSON.stringify({
        status: "closed",
        pinSecret: "PRIVATE-PIN",
        roster: [
          { studentId: "DEMO-1", name: "PRIVATE-NAME", email: "PRIVATE-EMAIL", college: "FTE" },
        ],
        sessions: [
          {
            id: source,
            title: "Synthetic",
            opensAt: "2026-11-01T00:00:00Z",
            closesAt: "2026-11-01T01:00:00Z",
            privateToken: "PRIVATE-SESSION",
          },
        ],
        requiredAttendees: { mode: "all", privateToken: "PRIVATE-POLICY" },
      }),
    ],
  );
  await rejects(() => call(), "missing claims");
  await claims({ role: "service_role" });
  await rejects(() => call(), "generic service role");
  await claims({ ...subject, clearance_subject: "env:other" });
  await rejects(() => call(), "subject mismatch");
  await claims({ ...subject, clearance_session_epoch: "6" });
  await rejects(() => call(), "stale epoch");
  await claims({ ...subject, sub: 123 });
  await rejects(() => call(), "numeric authenticated subject");
  await claims({ ...subject, clearance_session_epoch: 7 });
  await rejects(() => call(), "numeric session epoch");
  await claims({ ...subject, sub: "   " });
  await rejects(() => call(), "whitespace authenticated subject");
  await claims({ ...subject, sub: "bad\u200bsubject" });
  await rejects(() => call(), "format control in authenticated subject");
  await claims({ ...subject, sub: "" });
  await rejects(() => call(), "missing authenticated subject");
  await claims(subject);
  await rejects(() => call("dues", { term: "other" }), "wrong term");
  await rejects(() => call("dues", { caseId: source }), "unknown case");
  await rejects(() => call("unknown"), "unknown requirement");
  await rejects(() => call("dues", { source: caseId }), "wrong source");
  for (const sql of [
    "update admin_accounts set active=false",
    "update admin_accounts set council_id='other'",
    "update clearance_access_grants set active=false",
  ]) {
    await db.exec(sql);
    await rejects(() => call(), sql);
    await db.exec(
      "update admin_accounts set active=true,council_id='fte-ssc'; update clearance_access_grants set active=true",
    );
  }
  for (const change of [
    (d) => (d.sourcePlan.status = "draft"),
    (d) => (d.sourcePlan.reviewedStudentIds = []),
    (d) => (d.sourcePlan.termId = "other"),
    (d) => (d.sourcePlan.templateRevision = 2),
    (d) => (d.sourcePlan.bindings[0].sourceId = caseId),
    (d) => (d.sourcePlan.bindings[0].chargeCents = -1),
    (d) => (d.sourcePlan.bindings[0].chargeCents = 1.5),
    (d) => d.sourcePlan.bindings.push({ ...d.sourcePlan.bindings[0] }),
    (d) => d.requirements.push({ ...d.requirements[0] }),
    (d) => (d.sourcePlan.authorityReference = ""),
    (d) => (d.sourcePlan.authorityReference = " trailing "),
    (d) => (d.sourcePlan.approvedBy = "bad\u200bvalue"),
    (d) => (d.sourcePlan.approvedBy = "bad\u0001value"),
    (d) => d.sourcePlan.reviewedStudentIds.push("DEMO-1"),
    (d) => d.sourcePlan.reviewedStudentIds.push("demo-2"),
    (d) => d.sourcePlan.reviewedStudentIds.push(123),
  ]) {
    const d = structuredClone(definition);
    change(d);
    await setDefinition(d);
    await rejects(() => call(), "invalid immutable plan");
  }
  await setDefinition(definition);
  for (const role of ["anon", "authenticated", "service_role"]) {
    eq(
      (
        await db.query(
          "select has_function_privilege($1,'public.clearance_read_scoped_source(uuid,text,text,text,uuid)','execute') allowed",
          [role],
        )
      ).rows[0].allowed,
      false,
      `${role} has no execute`,
    );
    await db.exec(`set role ${role}`);
    await rejects(() => call(), `${role} invocation rejected`);
    await db.exec("reset role");
  }
  eq((await call()).source.submissions, [], "empty complete source");
  // Include identifiers with database/JS uppercasing differences, Unicode space,
  // ASCII tabs, missing/null/non-string JSON, contradictory embedded identities.
  const ids = [
    " demo-1 ",
    "OTHER",
    "ß",
    "ı",
    "ſ",
    "é",
    "\u00a0DEMO-1\u00a0",
    "\tDEMO-1\t",
    "",
    null,
    123,
    true,
    { private: "DO-NOT-ATTRIBUTE" },
  ];
  let index = 0;
  for (const flat of ids) {
    const id = `10000000-0000-4000-8000-${String(++index).padStart(12, "0")}`;
    const embedded = index === 2 ? "DEMO-1" : flat;
    await db.query(
      "insert into council_payment_submissions(id,payable_id,student_id,payment_status,total_cents,data) values($1,$2,$3,'verified',100,$4)",
      [
        id,
        source,
        flat === null ? null : String(flat),
        JSON.stringify({
          id,
          payableId: source,
          identity: { studentId: embedded, name: "PRIVATE-PAYER" },
          paymentStatus: "verified",
          totalCents: 100,
          paidCents: 100,
          proof: "PRIVATE-PROOF",
        }),
      ],
    );
    await db.query(
      "insert into event_attendance_records(id,event_id,session_id,student,source) values($1,$2,$2,$3,'manual')",
      [id, source, JSON.stringify({ studentId: flat, email: "PRIVATE-RECORD" })],
    );
    await db.query(
      "insert into event_attendance_registrations(id,event_id,student,pass_hash,recovery_hash) values($1,$2,$3,'PRIVATE-PASS','PRIVATE-RECOVERY')",
      [id, source, JSON.stringify({ studentId: flat, name: "PRIVATE-REGISTRATION" })],
    );
    await db.query(
      "insert into event_attendance_excuses(id,event_id,student_id,data) values($1,$2,$3,$4)",
      [
        id,
        source,
        flat === null ? null : String(flat),
        JSON.stringify({
          id,
          eventId: source,
          student: { studentId: embedded },
          sessionIds: [source],
          status: "Approved",
          reason: "PRIVATE-REASON",
          reference: "PRIVATE-REF",
          attachments: ["PRIVATE-ATTACHMENT"],
        }),
      ],
    );
  }
  await db.query(
    "insert into event_attendance_prepared_devices(event_id,actor,device_id) values($1,'PRIVATE-ACTOR','PRIVATE-DEVICE')",
    [source],
  );
  const payment = await call(),
    attendance = await call("event");
  const selected = async (sql) => (await db.query(sql, [source, "DEMO-1"])).rows.map((r) => r.id);
  eq(
    payment.source.submissions.map((r) => r.id),
    await selected(
      "select id from council_payment_submissions p where payable_id=$1 and (upper(btrim(p.student_id))=upper(btrim($2)) or nullif(btrim(p.student_id),'') is null or upper(btrim(p.data#>>'{identity,studentId}'))=upper(btrim($2))) order by id",
    ),
    "payment exact fingerprint predicate",
  );
  for (const table of ["records", "registrations"]) {
    eq(
      attendance.source[table].map((r) => r.id),
      await selected(
        `select id from event_attendance_${table} r where event_id=$1 and (upper(btrim(r.student->>'studentId'))=upper(btrim($2)) or nullif(btrim(r.student->>'studentId'),'') is null) order by id`,
      ),
      `${table} exact fingerprint predicate`,
    );
  }
  eq(
    attendance.source.excuses.map((r) => r.id),
    await selected(
      "select id from event_attendance_excuses e where event_id=$1 and (upper(btrim(e.student_id))=upper(btrim($2)) or nullif(btrim(e.student_id),'') is null) order by id",
    ),
    "excuse exact fingerprint predicate, not embedded ID",
  );
  eq(attendance.source.preparedDevices, 1, "shared prepared-device count");
  eq(
    JSON.stringify([payment, attendance]).includes("PRIVATE-"),
    false,
    "explicit safe projections",
  );
  eq(
    payment.source.submissions.some(
      (r) => r.student_id === "OTHER" && r.data.identity.studentId === "DEMO-1",
    ),
    true,
    "contradictory target payment remains visible for rejection",
  );
  eq(
    payment.source.submissions.some((r) => r.student_id === null),
    true,
    "unknown payment retained",
  );
  eq(
    attendance.source.records.some((r) => r.student.studentId === null),
    true,
    "unknown attendance retained",
  );
  // Target IDs stay ASCII, but stored Unicode selection uses the database.
  for (const target of ["SS", "I", "S", "123", "TRUE"]) {
    await db.query("update clearance_cases set student_id=$1", [target]);
    const d = structuredClone(definition);
    d.sourcePlan.reviewedStudentIds = [target];
    await setDefinition(d);
    const found = await call("event");
    const expected = (
      await db.query(
        "select id from event_attendance_records r where event_id=$1 and (upper(btrim(r.student->>'studentId'))=upper(btrim($2)) or nullif(btrim(r.student->>'studentId'),'') is null) order by id",
        [source, target],
      )
    ).rows.map((r) => r.id);
    eq(
      found.source.records.map((r) => r.id),
      expected,
      `database Unicode selection for ${target}`,
    );
  }
  await db.query("update clearance_cases set student_id='DEMO-1'");
  await setDefinition(definition);
  await db.query(
    "insert into council_payment_submissions(id,payable_id,student_id,data) values('eeeeeeee-0000-4000-8000-000000000001',$1,'',$2)",
    [source, JSON.stringify({ identity: { studentId: { private: "PRIVATE-NESTED" } } })],
  );
  await rejects(() => call(), "malformed object under selected scalar never leaks");
  await db.exec(
    "delete from council_payment_submissions where id='eeeeeeee-0000-4000-8000-000000000001'",
  );
  const token = async () =>
    (await db.query("select clearance_source_tokens($1,$2) tokens", [caseId, actor])).rows[0].tokens
      .evidenceToken;
  const before = await token();
  await db.query(
    "insert into council_payment_submissions(id,payable_id,student_id,data) values('ffffffff-0000-4000-8000-000000000001',$1,'ß','{}')",
    [source],
  );
  eq(await token(), before, "unrelated Unicode does not invalidate fingerprint");
  eq(
    (await call()).source.submissions,
    payment.source.submissions,
    "unrelated Unicode does not block scoped reader",
  );
  await db.exec(
    "update council_payment_submissions set data=data||'{\"privateProofChanged\":true}'::jsonb where student_id=' demo-1 '",
  );
  assert.notEqual(await token(), before);
  assertions++;
  eq(
    (await call()).source.submissions,
    payment.source.submissions,
    "fingerprint still covers private raw data not returned by reader",
  );
  eq(
    (
      await db.query(
        "select provolatile,prosecdef,proconfig from pg_proc where oid='public.clearance_read_scoped_source(uuid,text,text,text,uuid)'::regprocedure",
      )
    ).rows[0],
    { provolatile: "s", prosecdef: true, proconfig: ['search_path=""'] },
    "stable single snapshot and fixed search_path",
  );
  // Overflow must reject, never claim complete for a silently truncated array.
  await db.query(
    "insert into event_attendance_records(id,event_id,session_id,student,source) select gen_random_uuid(),$1,$1,'{\"studentId\":\"DEMO-1\"}','manual' from generate_series(1,10001)",
    [source],
  );
  await rejects(() => call("event"), "over-limit source fails closed");
  await db.query(
    "delete from event_attendance_records where student='{" + '"studentId":"DEMO-1"' + "}'::jsonb",
  );
  await db.query(
    "update event_attendance_events set data=jsonb_set(data,'{description}',to_jsonb(repeat('x',4194305)))",
  );
  await rejects(() => call("event"), "response byte cap fails closed");
  eq(
    (await db.query("select count(*)::int n from clearance_case_audit")).rows[0].n,
    0,
    "reader never wrote audit",
  );
  eq(
    (await db.query("select version from clearance_cases")).rows[0].version,
    0,
    "reader never wrote case",
  );
  return assertions;
}
