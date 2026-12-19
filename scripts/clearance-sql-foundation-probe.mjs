import assert from "node:assert/strict";

// Caller must supply an isolated disposable database with this migration and
// anon/authenticated/service_role roles. Never opens a connection or migrates.
export async function probeClearanceFoundation(db) {
  let passed = 0;
  for (const role of ["anon", "authenticated", "service_role"]) {
    await db.exec(`set role ${role}`);
    if (role === "service_role") {
      await db.query("select * from public.clearance_cases");
      passed++;
    } else {
      await assert.rejects(() => db.query("select * from public.clearance_cases"));
      passed++;
    }
    await assert.rejects(() =>
      db.query(
        "insert into public.clearance_access_grants(subject,term_id,action) values('officer:demo','term-demo','read')",
      ),
    );
    passed++;
    await db.exec("reset role");
  }
  await assert.rejects(() =>
    db.query(
      "insert into public.clearance_access_grants(subject,term_id,action) values('officer:demo','term-demo','sign')",
    ),
  );
  passed++;
  await db.query(
    "insert into public.clearance_access_grants(subject,term_id,action) values('officer:demo','term-demo','read')",
  );
  passed++;
  await assert.rejects(() =>
    db.query(
      "insert into public.clearance_access_grants(subject,term_id,action) values('officer:demo','term-demo','read')",
    ),
  );
  passed++;
  await db.query(
    "insert into public.clearance_template_versions(template_id,revision,term_id,definition) values('demo',1,'term-demo','{}')",
  );
  passed++;
  await assert.rejects(() =>
    db.query(
      "insert into public.clearance_cases(template_id,template_revision,term_id,student_id,state) values('demo',1,'other-term','DEMO-1','{}')",
    ),
  );
  passed++;
  const c = await db.query(
    "insert into public.clearance_cases(template_id,template_revision,term_id,student_id,state) values('demo',1,'term-demo','DEMO-1','{}') returning id",
  );
  passed++;
  await db.query(
    "insert into public.clearance_case_audit(case_id,version,request_id,actor,action,target_id) values($1,1,'request-1','officer:demo','sign','finance')",
    [c.rows[0].id],
  );
  passed++;
  await assert.rejects(() =>
    db.query(
      "insert into public.clearance_case_audit(case_id,version,request_id,actor,action,target_id) values($1,2,'request-1','officer:demo','sign','finance')",
      [c.rows[0].id],
    ),
  );
  passed++;
  return passed;
}
