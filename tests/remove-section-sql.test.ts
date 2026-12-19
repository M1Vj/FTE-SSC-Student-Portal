import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const directory = new URL("../supabase/migrations/", import.meta.url);
const migration = "20261204000001_remove_section.sql";
const pgliteModule = process.env.CLEARANCE_PGLITE_MODULE;
const source = (name: string) => readFileSync(new URL(name, directory), "utf8");
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("20261204000001_remove_section.sql static verification", () => {
  const sql = source(migration);

  it("wraps atomically in begin/commit and drops all pg_temp helpers", () => {
    expect(sql.trimStart().startsWith("begin;")).toBe(true);
    expect(sql.trimEnd().endsWith("commit;")).toBe(true);
    for (const helper of [
      "pg_temp.without_section_roster",
      "pg_temp.without_section_payable",
      "pg_temp.without_section_attendance",
    ]) {
      expect(sql).toContain(`create function ${helper}(`);
      expect(sql).toContain(`drop function ${helper}(jsonb);`);
    }
  });

  it("redefines council_payment_report_rows without student section", () => {
    const fn = sql
      .split("create or replace function public.council_payment_report_rows")[1]
      .split("$$;")[0];
    expect(fn).toContain("'studentId'");
    expect(fn).toContain("'name'");
    expect(fn).toContain("'program'");
    expect(fn).toContain("'year'");
    expect(fn).not.toContain("'section'");
  });

  it("redefines clearance_read_scoped_source preserving post-office-removal auth and omitting student section", () => {
    const fn = sql
      .split("create or replace function public.clearance_read_scoped_source")[1]
      .split("end $$;")[0];
    expect(fn).toContain("public.clearance_account_session_can_access(p_actor,p_term)");
    expect(fn).toContain("'studentId',s->'studentId','program',s->'program'");
    expect(fn).toContain("'year',s->'year') order by n");
    expect(fn).toContain("array['program','year','fields','sessionIds']");
    expect(fn).not.toContain("'section'");
  });

  it("suspends and restores only the five named payment guard triggers around payment redaction", () => {
    expect(sql).not.toMatch(/disable\s+trigger\s+all/i);
    const triggers = [
      ["council_payables", "council_payment_payable_closed"],
      ["council_payment_submissions", "council_payment_submission_closed"],
      ["council_payment_submissions", "council_payment_update_invariants"],
      ["council_payment_collection_records", "council_payment_records_closed"],
      ["council_payment_audit", "council_payment_audit_append_only"],
    ] as const;
    for (const [table, trigger] of triggers) {
      const disableIdx = sql.indexOf(`alter table public.${table} disable trigger ${trigger};`);
      const enableIdx = sql.indexOf(`alter table public.${table} enable trigger ${trigger};`);
      expect(disableIdx).toBeGreaterThan(-1);
      expect(enableIdx).toBeGreaterThan(disableIdx);
    }
  });

  it("redacts section from all ten payment and attendance tables and resets section-only attendance filters to all", () => {
    for (const table of [
      "public.council_payables",
      "public.council_payment_submissions",
      "public.council_payment_collection_records",
      "public.council_payment_audit",
      "public.event_attendance_events",
      "public.event_attendance_records",
      "public.event_attendance_registrations",
      "public.event_attendance_attempts",
      "public.event_attendance_excuses",
      "public.event_attendance_audit",
    ]) {
      expect(sql).toContain(`update ${table}`);
    }
    expect(sql).toContain("where key in ('program','year')");
    expect(sql).toContain(`jsonb_set(required,'{mode}','"all"',false)`);
  });
});

it.skipIf(!pgliteModule)(
  "redacts stored section identities and both RPC projections, preserves grants and guards, and reapplies cleanly",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ pgliteModule!);
    const db = new PGlite();
    const payable = uuid(1),
      submission = uuid(2),
      event = uuid(3),
      secondEvent = uuid(4),
      session = uuid(5),
      record = uuid(6),
      registration = uuid(7),
      caseId = uuid(8),
      attempt = uuid(9),
      officerAccount = uuid(91),
      actor = `officer:${officerAccount}`;
    const migrated = source(migration);
    try {
      await db.exec(`
        create role anon; create role authenticated; create role service_role bypassrls;
        grant usage on schema public to anon,authenticated,service_role;
        create schema storage;
        create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
        create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());
      `);
      for (const file of readdirSync(directory)
        .filter((f) => f.endsWith(".sql") && f < migration)
        .sort())
        await db.exec(source(file));

      const identity = {
        studentId: "S-1",
        name: "Synthetic Student",
        program: "BSIT",
        year: "2",
        section: "SEC-A",
      };
      const config = {
        id: payable,
        title: "Council Fee",
        status: "closed",
        version: 1,
        identityFields: ["studentId", "name", "program", "year", "section"].map((key) => ({
          key,
          required: true,
        })),
      };
      const data = {
        id: submission,
        identity,
        paymentStatus: "verified",
        totalCents: 12345,
        audit: [{ action: "verified" }],
      };
      const roster = [identity, { studentId: "S-2", program: "BSEd" }];
      const collection = { roster, version: 3, remittances: [{ amountCents: 12345 }], audit: [] };
      const attendance = {
        status: "closed",
        fields: ["name", "program", "year", "section"],
        roster,
        requiredAttendees: { mode: "filter", program: ["BSIT"], section: ["SEC-A"] },
        sessions: [
          {
            id: session,
            title: "Session",
            opensAt: "2026-11-01T00:00:00Z",
            closesAt: "2026-11-01T01:00:00Z",
          },
        ],
      };
      const sectionOnly = {
        ...attendance,
        requiredAttendees: { mode: "filter", section: ["SEC-A"] },
      };
      const closed = { ...config, closedOutAt: "2026-11-02T00:00:00Z" };
      await db.exec(`
        insert into councils(id,name) values ('fte-ssc','Synthetic FTE SSC');
        insert into academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on)
          values ('probe-term','fte-ssc','probe-term','2026-2027','First Semester','2026-08-01','2026-12-20');
        insert into events(id,council_id,term_id,slug,title,event_date)
          values ('probe-event','fte-ssc','probe-term','probe-event','Synthetic event','2026-11-01');
      `);
      await db.query(
        "insert into admin_accounts(id,council_id,email,active,session_epoch,sections) values($1,'fte-ssc','redaction-test@example.invalid',true,1,'{dashboard,clearance}')",
        [officerAccount],
      );
      await db.query(
        "insert into council_payables(id,slug,version,config) values ($1,'probe-payment',1,$2)",
        [payable, config],
      );
      await db.query(
        `
        insert into council_payment_submissions(id,payable_id,reference,student_id,method_key,transaction_reference,quantity,total_cents,payment_status,version,data)
        values ($1,$2,'PAY-TEST','S-1','cash','OR-1',1,12345,'verified',1,$3)
      `,
        [submission, payable, data],
      );
      await db.query(
        "insert into council_payment_collection_records(payable_id,data) values ($1,$2)",
        [payable, collection],
      );
      await db.query("update council_payables set config=$2 where id=$1", [payable, closed]);
      await db.query(
        "insert into council_payment_audit(payable_id,actor,action,detail) values ($1,$2,'payable_saved',$3)",
        [payable, actor, { before: config, after: closed, version: 1 }],
      );
      await db.query(
        "insert into event_attendance_events(id,code,data,public_event_id) values ($1,$2,$3,'probe-event'),($4,$5,$6,'probe-event')",
        [event, "A".repeat(32), attendance, secondEvent, "B".repeat(32), sectionOnly],
      );
      await db.query(
        "insert into event_attendance_registrations(id,event_id,student,recovery_hash,pass_hash) values ($1,$2,$3,$4,$5)",
        [registration, event, identity, "a".repeat(64), "b".repeat(64)],
      );
      await db.query(
        "insert into event_attendance_records(id,event_id,session_id,student,source,registration_id) values ($1,$2,$3,$4,'scan',$5)",
        [record, event, session, identity, registration],
      );
      await db.query(
        "insert into event_attendance_attempts(attempt_id,event_id,session_id,registration_id,actor,record_id,result) values ($1,$2,$3,$4,$5,$6,$7)",
        [
          attempt,
          event,
          session,
          registration,
          actor,
          record,
          { record: { id: record, student: identity }, duplicate: false },
        ],
      );
      await db.query(
        "insert into event_attendance_excuses(id,event_id,reference,student_id,data) values ($1,$2,$3,'S-1',$4)",
        [
          uuid(10),
          event,
          `FTEEX1:${"a".repeat(43)}`,
          { student: identity, sessionIds: [session], status: "Approved" },
        ],
      );
      await db.query(
        "insert into event_attendance_audit(event_id,actor,action,snapshot) values ($1,$2,'edit',$3),($1,$2,'add',$4)",
        [event, actor, { before: attendance, after: sectionOnly }, { student: identity }],
      );

      const requirement = { id: "attendance", sourceId: event, kind: "attendance" };
      await db.query(
        "insert into clearance_template_versions(template_id,revision,term_id,definition) values ('probe-template',1,'probe-term',$1)",
        [
          {
            id: "probe-template",
            revision: 1,
            termId: "probe-term",
            requirements: [requirement],
            sourcePlan: {
              templateId: "probe-template",
              templateRevision: 1,
              termId: "probe-term",
              status: "approved",
              approvedBy: actor,
              authorityReference: "Synthetic policy",
              reviewedStudentIds: ["S-1"],
              bindings: [
                { requirementId: requirement.id, sourceId: event, kind: requirement.kind },
              ],
            },
          },
        ],
      );
      await db.query(
        "insert into clearance_cases(id,template_id,template_revision,term_id,student_id,state) values ($1,'probe-template',1,'probe-term','S-1','{}')",
        [caseId],
      );

      const report = async () =>
        (await db.query("select council_payment_report_rows($1) result", [payable])).rows[0].result;
      const scoped = async () =>
        (
          await db.query(
            "select clearance_read_scoped_source($1,$2,'probe-term','attendance',$3) result",
            [caseId, actor, event],
          )
        ).rows[0].result;
      const security = async () =>
        (
          await db.query(`
        select 'function' kind,oid::regprocedure::text name,concat_ws('|',proowner::text,proacl::text,prosecdef::text,proconfig::text) state
          from pg_proc where pronamespace='public'::regnamespace
        union all
        select 'trigger',tgrelid::regclass::text||'.'||tgname,tgenabled::text
          from pg_trigger where not tgisinternal
        order by 1,2
      `)
        ).rows;
      const snapshots = async () =>
        (
          await db.query(
            `
        select jsonb_build_object(
          'payable',(select config from council_payables),
          'payment',(select data from council_payment_submissions),
          'collection',(select data from council_payment_collection_records),
          'payableAudit',(select detail from council_payment_audit),
          'event',(select data from event_attendance_events where id=$1),
          'secondEvent',(select data from event_attendance_events where id=$2),
          'record',(select student from event_attendance_records),
          'registration',(select student from event_attendance_registrations),
          'attempt',(select result from event_attendance_attempts),
          'excuse',(select data from event_attendance_excuses),
          'attendanceAudit',(select jsonb_agg(snapshot order by action) from event_attendance_audit)
        ) state
      `,
            [event, secondEvent],
          )
        ).rows[0].state;
      await expect(scoped()).rejects.toThrow("Clearance access is required.");
      await db.query("select set_config('request.jwt.claims',$1,false)", [
        JSON.stringify({
          role: "authenticated",
          sub: actor,
          clearance_subject: actor,
          clearance_term: "probe-term",
          clearance_session_epoch: "1",
        }),
      ]);
      expect(JSON.stringify(await report())).toContain('"section":"SEC-A"');
      expect(JSON.stringify(await scoped())).toContain('"section":"SEC-A"');
      const before = await security();
      await db.exec(migrated);
      const clean = await snapshots();
      expect(JSON.stringify(clean)).not.toMatch(/"section"|SEC-A/);
      const cleanIdentity = {
        studentId: "S-1",
        name: "Synthetic Student",
        program: "BSIT",
        year: "2",
      };
      const cleanRoster = [cleanIdentity, roster[1]];
      const cleanConfig = {
        ...config,
        identityFields: config.identityFields.filter(({ key }) => key !== "section"),
      };
      const cleanAttendance = {
        ...attendance,
        fields: ["name", "program", "year"],
        roster: cleanRoster,
        requiredAttendees: { mode: "filter", program: ["BSIT"] },
      };
      const cleanSecond = { ...cleanAttendance, requiredAttendees: { mode: "all" } };
      expect(clean).toEqual({
        payable: { ...cleanConfig, closedOutAt: closed.closedOutAt },
        payment: { ...data, identity: cleanIdentity },
        collection: { ...collection, roster: cleanRoster },
        payableAudit: {
          before: cleanConfig,
          after: { ...cleanConfig, closedOutAt: closed.closedOutAt },
          version: 1,
        },
        event: cleanAttendance,
        secondEvent: cleanSecond,
        record: cleanIdentity,
        registration: cleanIdentity,
        attempt: { record: { id: record, student: cleanIdentity }, duplicate: false },
        excuse: { student: cleanIdentity, sessionIds: [session], status: "Approved" },
        attendanceAudit: [
          { student: cleanIdentity },
          { before: cleanAttendance, after: cleanSecond },
        ],
      });
      expect(await report()).toEqual([
        {
          id: submission,
          reference: "PAY-TEST",
          identity: cleanIdentity,
          paymentStatus: "verified",
          totalCents: 12345,
        },
      ]);
      const clearance = await scoped();
      expect(JSON.stringify(clearance)).not.toMatch(/"section"|SEC-A/);
      expect(clearance).toMatchObject({
        source: {
          event: {
            data: {
              fields: ["name", "program", "year"],
              roster: [
                { studentId: "S-1", program: "BSIT", year: "2" },
                { studentId: "S-2", program: "BSEd" },
              ],
              requiredAttendees: { mode: "filter", program: ["BSIT"] },
            },
          },
        },
      });
      expect(await security()).toEqual(before);
      await expect(
        db.query("update council_payables set config=config where id=$1", [payable]),
      ).rejects.toThrow("collection closed");
      await db.exec(migrated);
      expect(await snapshots()).toEqual(clean);
      expect(await security()).toEqual(before);
    } finally {
      await db.close();
    }
  },
  15000,
);
