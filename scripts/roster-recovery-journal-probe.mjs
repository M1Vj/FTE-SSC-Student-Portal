import assert from "node:assert/strict";
/** Only pass a new disposable synthetic database. No live connection or credentials. */
export async function probeRosterRecoveryJournal(db, migrations) {
  await db.exec(
    "create role anon; create role authenticated; create role service_role; create table admin_accounts(id uuid primary key,council_id text,active boolean,session_epoch bigint);",
  );
  for (const migration of migrations) await db.exec(migration);
  const actor = "officer:00000000-0000-4000-8000-000000000001",
    scope = "synthetic-session";
  await db.exec(
    `insert into admin_accounts values('00000000-0000-4000-8000-000000000001','fte-ssc',true,1);`,
  );
  for (const action of ["read", "configure"])
    await db.query(
      "insert into clearance_access_grants(subject,term_id,action,active) values($1,$2,$3,true)",
      [actor, "term", action],
    );
  await db.query("insert into clearance_roster_import_grants values($1,$2,true)", [actor, "term"]);
  const claims = {
    role: "authenticated",
    sub: actor,
    clearance_subject: actor,
    clearance_recovery_scope: scope,
    clearance_session_epoch: "1",
  };
  await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify(claims)]);
  const id = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const records = Array.from({ length: 23 }, (_, i) => ({
    handle: id(i + 10),
    actor,
    sessionScope: scope,
    epoch: 1,
    termId: "term",
    stageId: id(i + 100),
    applicationId: id(i + 200),
    application: null,
  }));
  const call = async (op, data, s = scope, e = 1) =>
    (
      await db.query("select clearance_roster_journal($1,$2,$3,$4,$5::jsonb) as result", [
        actor,
        s,
        e,
        op,
        JSON.stringify(data),
      ])
    ).rows[0].result;
  for (const r of records) assert.equal(await call("insert", r), true);
  const page = await call("list", { limit: 20 });
  assert.equal(page.length, 20);
  const tail = await call("list", { limit: 20, after: page.at(-1).handle });
  assert.equal(tail.length, 3);
  assert.equal(new Set([...page, ...tail].map((r) => r.handle)).size, 23);
  await assert.rejects(() => call("read", { handle: records[0].handle }, "foreign-session"));
  await assert.rejects(() => call("read", { handle: records[0].handle }, scope, 2));
  const r = records[0],
    plan = id(500),
    digest = "a".repeat(64),
    request = { termId: "term", requestId: r.applicationId, planId: plan, digest };
  await db.query(
    "insert into clearance_roster_plans(id,actor,term_id,request_id,payload_text,payload_digest) values($1,$2,$3,$4,$5,$6)",
    [plan, actor, "term", r.stageId, "{}", digest],
  );
  assert.equal(await call("claim", { handle: r.handle, record: r, request }), true);
  assert.equal(await call("claim", { handle: r.handle, record: r, request }), false);
  assert.deepEqual((await call("read", { handle: r.handle })).application, request);
  await db.query(
    "insert into clearance_roster_import_receipts values($1,$2,$3,$4,$5,1,1,1,now())",
    [actor, "term", r.applicationId, plan, digest],
  );
  assert.equal(
    (await call("list", { limit: 20 })).some((x) => x.handle === r.handle),
    false,
  );
  assert.equal((await call("read", { handle: r.handle })).application.digest, digest);
  await db.exec("update clearance_access_grants set active=false");
  assert.equal((await call("list", { limit: 20 })).length, 0);
  await assert.rejects(() => call("read", { handle: r.handle }));
  await db.exec("update admin_accounts set active=false");
  await assert.rejects(() => call("list", { limit: 20 }));
  assert.equal(
    (
      await db.query(
        "select has_function_privilege('authenticated','clearance_roster_journal(text,text,bigint,text,jsonb)','EXECUTE') as allowed",
      )
    ).rows[0].allowed,
    false,
  );
  assert.equal(
    (
      await db.query(
        "select has_table_privilege('authenticated','clearance_roster_recovery_journal','SELECT') as allowed",
      )
    ).rows[0].allowed,
    false,
  );
  console.log(
    "PASS: 23 inserts, 20+3 keyset pages, session/epoch isolation, one-shot claim, applied lifecycle, retained readback, grant/account revocation, execution/table denial. Synthetic single-connection only.",
  );
}
