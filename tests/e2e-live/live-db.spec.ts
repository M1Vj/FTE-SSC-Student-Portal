import { test, expect } from "@playwright/test";
import { psql, psqlFails, literal } from "./live-sql";

/**
 * Live database round-trips against the LOCAL postgres container.
 *
 * Each scenario mirrors the SupabaseAdminStore's SQL-facing semantics
 * (version compare-and-swap on updated_at, audit reason headers, the
 * admin_* RPCs) through the same postgres roles PostgREST would use, with
 * request.headers set exactly as PostgREST sets it from HTTP headers.
 * The Kong/PostgREST hop itself is unreachable in this environment, so
 * these tests prove the SQL/trigger/RPC/RLS layer, not the HTTP mapping.
 *
 * Fixtures are zz-LIVE rows removed in finally; the append-only audit log
 * grows by design and is never cleaned.
 */

const COUNCIL = "fte-ssc";
const TERM = "TERM-2026-2027-FIRST"; // seeded, publication_status published

function stamp(): string {
  return `zz-LIVE-${Date.now().toString(36)}`;
}

function tag(kind: string): string {
  return `${stamp()}-${kind}`;
}

/** What PostgREST puts in request.headers from the x-admin-* HTTP headers. */
function requestHeaders(actor: string, reason: string): string {
  const reasonB64 = Buffer.from(reason, "utf8").toString("base64");
  return `set local request.headers = '{"x-admin-actor":"${actor}","x-admin-reason-b64":"${reasonB64}"}';`;
}

test.beforeAll(() => {
  // Probe once so a missing stack skips the suite with one clear message
  // instead of six docker errors.
  let reachable = false;
  try {
    psql("select 1;");
    reachable = true;
  } catch {
    reachable = false;
  }
  test.skip(!reachable, "local postgres unavailable - start the lane's local stack first");
});

test.describe.serial("live database round-trips", () => {
  test("RLS: the anon role cannot read private tables", () => {
    // Six tables carry no anon grant in any migration (20260926000002_rls,
    // 20260928000001 grants, 20260928000003 meeting_management_fields which
    // revokes meeting_attendance from anon). councils/site_settings counts
    // below pin the seeded rows only.
    for (const table of [
      "admin_audit_log",
      "admin_accounts",
      "admin_secrets",
      "admin_settings",
      "messages",
      "meeting_attendance",
    ]) {
      const failure = psqlFails(`set role anon; select count(*) from ${table};`);
      expect(failure).toMatch(/permission denied/);
    }
    expect(psql("set role anon; select count(*) from councils;")).toBe("1");
    expect(psql("set role anon; select count(*) from site_settings;")).toBe("1");
  });

  test("RLS publication policies: anon sees published rows, not drafts", () => {
    // Mirrors public_read_published_projects (published AND term published)
    // and public_read_published_expenses (status Published AND term
    // published) from 20260926000002_rls.sql.
    const pub = tag("pub");
    const draft = tag("draft");
    const expPub = tag("exppub");
    const expDraft = tag("expdraft");
    try {
      psql(
        `insert into projects (id,council_id,term_id,slug,name,status,published,summary,details) values ` +
          `(${literal(pub)},${literal(COUNCIL)},${literal(TERM)},${literal(pub)},'zz live pub','Ongoing',true,'zz','{}'),` +
          `(${literal(draft)},${literal(COUNCIL)},${literal(TERM)},${literal(draft)},'zz live draft','Proposed',false,'zz','{}');`,
      );
      psql(
        `insert into expenses (receipt,council_id,term_id,description,category,amount_cents,status) values ` +
          `(${literal(expPub)},${literal(COUNCIL)},${literal(TERM)},'zz','Supplies',100,'Published'),` +
          `(${literal(expDraft)},${literal(COUNCIL)},${literal(TERM)},'zz','Supplies',100,'Approved');`,
      );
      expect(psql(`set role anon; select count(*) from projects where id=${literal(pub)};`)).toBe(
        "1",
      );
      expect(psql(`set role anon; select count(*) from projects where id=${literal(draft)};`)).toBe(
        "0",
      );
      expect(
        psql(`set role anon; select count(*) from expenses where receipt=${literal(expPub)};`),
      ).toBe("1");
      expect(
        psql(`set role anon; select count(*) from expenses where receipt=${literal(expDraft)};`),
      ).toBe("0");
    } finally {
      psql(`delete from projects where id in (${literal(pub)},${literal(draft)});`);
      psql(`delete from expenses where receipt in (${literal(expPub)},${literal(expDraft)});`);
    }
  });

  test("expense lifecycle: log, publish and void with reasons in the audit log", () => {
    const receipt = tag("receipt");
    const reason = `zz live expense reason ${receipt}`;
    try {
      psql(
        `insert into expenses (receipt,council_id,term_id,description,category,amount_cents,status) ` +
          `values (${literal(receipt)},${literal(COUNCIL)},${literal(TERM)},'zz live expense','Supplies',2500,'Approved');`,
      );
      const version = psql(`select updated_at from expenses where receipt=${literal(receipt)};`);
      expect(version.length).toBeGreaterThan(0);
      const published = psql(
        `begin; ${requestHeaders("zz-LIVE", reason)} ` +
          `update expenses set status='Published' where receipt=${literal(receipt)} and updated_at=${literal(version)}; ` +
          `select count(*) from expenses where receipt=${literal(receipt)} and status='Published'; commit;`,
      );
      expect(published).toBe("1");
      // Scoped by this fixture's own unique reason stamp, so a concurrent
      // writer of another expenses.update row cannot satisfy this read.
      const loggedReason = psql(
        `select reason from admin_audit_log where entity_type='expenses' and action='expenses.update' and reason=${literal(reason)};`,
      );
      expect(loggedReason).toBe(reason);
      // Known defect LIVE-1 (report-v3-LIVE.md): capture_admin_audit()
      // extracts NEW->>'id', but expenses has no id column, so this audit
      // row carries a NULL entity_id and the store's history read
      // (entity_id=eq.*) misses it. Pinned so the trigger fix updates this
      // spec deliberately instead of silently changing behavior.
      expect(
        psql(
          `select count(*) from admin_audit_log where entity_type='expenses' and action='expenses.update' and reason=${literal(reason)} and entity_id is null;`,
        ),
      ).toBe("1");
      // A stale second write with the pre-publish version touches zero rows:
      // the store reports this as a conflict.
      const stale = psql(
        `update expenses set status='Voided' where receipt=${literal(receipt)} and updated_at=${literal(version)}; ` +
          `select count(*) from expenses where receipt=${literal(receipt)} and status='Voided';`,
      );
      expect(stale).toBe("0");
      const fresh = psql(`select updated_at from expenses where receipt=${literal(receipt)};`);
      const voidReason = `zz live void reason ${receipt}`;
      const voided = psql(
        `begin; ${requestHeaders("zz-LIVE", voidReason)} ` +
          `update expenses set status='Voided', void_reason=${literal(voidReason)} where receipt=${literal(receipt)} and updated_at=${literal(fresh)}; ` +
          `select count(*) from expenses where receipt=${literal(receipt)} and status='Voided'; commit;`,
      );
      expect(voided).toBe("1");
      expect(
        psql(
          `select count(*) from admin_audit_log where entity_type='expenses' and action='expenses.update' and reason=${literal(voidReason)};`,
        ),
      ).toBe("1");
    } finally {
      psql(`delete from expenses where receipt=${literal(receipt)};`);
    }
  });

  test("record lifecycle: create then archive with a reason, history row present", () => {
    const id = tag("record");
    const reason = `zz live archive reason ${id}`;
    try {
      psql(
        `insert into official_records (id,council_id,term_id,title,type,doc_date,status) ` +
          `values (${literal(id)},${literal(COUNCIL)},${literal(TERM)},'zz live record','Minutes','2026-09-20','Published');`,
      );
      const version = psql(`select updated_at from official_records where id=${literal(id)};`);
      const archived = psql(
        `begin; ${requestHeaders("zz-LIVE", reason)} ` +
          `update official_records set status='Archived' where id=${literal(id)} and updated_at=${literal(version)}; ` +
          `select status from official_records where id=${literal(id)}; commit;`,
      );
      expect(archived).toBe("Archived");
      expect(
        psql(
          `select count(*) from admin_audit_log where entity_type='official_records' and entity_id=${literal(id)} and reason=${literal(reason)};`,
        ),
      ).toBe("1");
      const stale = psql(
        `update official_records set status='Published' where id=${literal(id)} and updated_at=${literal(version)}; ` +
          `select status from official_records where id=${literal(id)};`,
      );
      expect(stale).toBe("Archived");
    } finally {
      psql(`delete from official_records where id=${literal(id)};`);
    }
  });

  test("project edit: visibility change with reason, stale second edit conflicts", () => {
    const id = tag("project");
    const reason = `zz live visibility reason ${id}`;
    try {
      psql(
        `insert into projects (id,council_id,term_id,slug,name,status,published,summary,details) ` +
          `values (${literal(id)},${literal(COUNCIL)},${literal(TERM)},${literal(id)},'zz live','Ongoing',false,'zz','{}');`,
      );
      const version = psql(`select updated_at from projects where id=${literal(id)};`);
      const visible = psql(
        `begin; ${requestHeaders("zz-LIVE", reason)} ` +
          `update projects set published=true where id=${literal(id)} and updated_at=${literal(version)}; ` +
          `select published from projects where id=${literal(id)}; commit;`,
      );
      expect(visible).toBe("t");
      expect(
        psql(
          `select count(*) from admin_audit_log where entity_type='projects' and entity_id=${literal(id)} and reason=${literal(reason)};`,
        ),
      ).toBe("1");
      const stale = psql(
        `update projects set name='zz stale' where id=${literal(id)} and updated_at=${literal(version)}; ` +
          `select name from projects where id=${literal(id)};`,
      );
      expect(stale).toBe("zz live");
    } finally {
      psql(`delete from projects where id=${literal(id)};`);
    }
  });

  test("ordinary meeting attendance: only the supplied row changes", () => {
    const meeting = tag("meeting");
    const officerA = tag("officer-a");
    const officerB = tag("officer-b");
    const reason = `zz live correction ${meeting}`;
    try {
      psql(
        `insert into meetings (id,council_id,term_id,meeting_date,label,title,time_label,location,meeting_type,agenda) ` +
          `values (${literal(meeting)},${literal(COUNCIL)},${literal(TERM)},(clock_timestamp() at time zone 'Asia/Manila')::date + 1,'Live probe','Live probe','10:00','Room 1','Regular','[]');`,
      );
      for (const officer of [officerA, officerB]) {
        psql(
          `insert into officers (id,council_id,term_id,name,position,committee,email,office_hours,sort_order,active) ` +
            `values (${literal(officer)},${literal(COUNCIL)},${literal(TERM)},${literal(officer)},'Member','Logistics',${literal(`${officer}@example.invalid`)},'MWF',1,true);`,
        );
        psql(
          `insert into meeting_attendance (meeting_id,officer_id,term_id,status) ` +
            `values (${literal(meeting)},${literal(officer)},${literal(TERM)},'Present');`,
        );
      }
      psql(
        `begin; ${requestHeaders("zz-LIVE", reason)} ` +
          `select admin_set_meeting_attendance(${literal(meeting)},${literal(officerA)},${literal(TERM)},'Late'); commit;`,
      );
      expect(
        psql(
          `select status from meeting_attendance where meeting_id=${literal(meeting)} and officer_id=${literal(officerA)};`,
        ),
      ).toBe("Late");
      expect(
        psql(
          `select status from meeting_attendance where meeting_id=${literal(meeting)} and officer_id=${literal(officerB)};`,
        ),
      ).toBe("Present");
      // The attendance change is audited with its reason and actor, scoped by stamp.
      expect(
        psql(
          `select count(*) from admin_audit_log where entity_type='meeting_attendance' and action='meeting_attendance.update' and reason=${literal(reason)} and actor='zz-LIVE';`,
        ),
      ).toBe("1");
    } finally {
      psql(`delete from meeting_attendance where meeting_id=${literal(meeting)};`);
      psql(`delete from meetings where id=${literal(meeting)};`);
      psql(`delete from officers where id in (${literal(officerA)},${literal(officerB)});`);
    }
  });

  test("audit log is append-only: direct mutation is rejected", () => {
    const probe = psql(
      `insert into admin_audit_log (actor,action,entity_type,entity_id,reason) ` +
        `values ('zz-LIVE','zz.probe','zz','zz','zz') returning id;`,
    );
    expect(probe.length).toBeGreaterThan(0);
    // The reject trigger raises 'admin_audit_log is append-only'.
    expect(
      psqlFails(`update admin_audit_log set reason='tamper' where id=${literal(probe)};`),
    ).toMatch(/append-only/);
    expect(psqlFails(`delete from admin_audit_log where id=${literal(probe)};`)).toMatch(
      /append-only/,
    );
  });
});
