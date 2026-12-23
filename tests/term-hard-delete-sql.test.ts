import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const directory = new URL("../supabase/migrations/", import.meta.url);
const migrationName = "20261203000102_term_delete_cascade.sql";
const signature = "public.admin_hard_delete(text,text,text,timestamptz,text,text)";
const pgliteModule = process.env.CLEARANCE_PGLITE_MODULE;

type TermColumn = { table_name: string; column_name: string; cascades: boolean };
const termColumnsSql = `
  with recursive term_key as (
    select attrelid as relation, attnum
    from pg_attribute where attrelid = 'public.academic_terms'::regclass and attname = 'id'
  ), cascades(relation, attnum) as (
    (select relation, attnum from term_key
    union select attrelid,attnum from pg_attribute where attrelid='public.clearance_roster_memberships'::regclass and attname='term_id')
    union
    select fk.conrelid, fk.conkey[array_position(fk.confkey, parent.attnum)]
    from cascades parent join pg_constraint fk on fk.confrelid = parent.relation
      and fk.contype = 'f' and fk.confdeltype = 'c' and parent.attnum = any(fk.confkey)
  ), term_references(relation, attnum) as (
    select fk.conrelid, fk.conkey[array_position(fk.confkey, term_key.attnum)]
    from term_key join pg_constraint fk on fk.confrelid = term_key.relation
      and fk.contype = 'f' and term_key.attnum = any(fk.confkey)
    union
    select attrelid, attnum from pg_attribute where attname ~ '(^|_)term(_id)?$'
  )
  select tbl.relname::text as table_name, col.attname::text as column_name,
    cascades.relation is not null as cascades
  from term_references ref join pg_class tbl on tbl.oid = ref.relation
    join pg_attribute col on col.attrelid = ref.relation and col.attnum = ref.attnum
    left join cascades on cascades.relation = ref.relation and cascades.attnum = ref.attnum
  where tbl.relnamespace = 'public'::regnamespace and tbl.relkind in ('r', 'p')
    and (tbl.relname, col.attname) <> ('site_settings', 'current_term')
    and (tbl.relname, col.attname) <> ('admin_trash', 'term_id')
  order by table_name, column_name
`;

describe.skipIf(!pgliteModule)("term hard-delete cascade in PGlite", () => {
  const importPGlite = () => import(/* @vite-ignore */ pgliteModule!);
  let db: InstanceType<Awaited<ReturnType<typeof importPGlite>>["PGlite"]>;
  const rows = async (sql: string, params?: unknown[]) => (await db.query(sql, params)).rows;
  const remove = (id: string) =>
    rows(
      `select public.admin_hard_delete('term',$1,null,
        (select updated_at from public.academic_terms where id = $1),'fixture','Fixture deletion reason') result`,
      [id],
    );
  const storageSetup = `
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key, bucket_id text, name text, created_at timestamptz default now());
  `;

  beforeAll(async () => {
    const { PGlite } = await importPGlite();
    db = new PGlite();
    await db.exec(storageSetup);
    for (const name of readdirSync(directory)
      .filter((name) => name.endsWith(".sql"))
      .sort()) {
      const migration = readFileSync(new URL(name, directory), "utf8");
      await db.exec(migration);
      if (name === migrationName) await db.exec(migration);
    }
    await db.exec("insert into public.councils(id, name) values ('fte-ssc', 'FTE')");
  }, 30_000);

  afterAll(async () => {
    await db?.close();
  });

  const scopedColumns = async () => (await rows(termColumnsSql)) as TermColumn[];

  const liveDump = async () => {
    const tables: { tablename: string }[] =
      await rows(`select tablename from pg_tables where schemaname = 'public'
      and tablename not in ('admin_trash', 'admin_tombstones', 'clearance_roster_revision')
      order by tablename`);
    return Object.fromEntries(
      await Promise.all(
        tables.map(async ({ tablename }) => [
          tablename,
          await rows(`select to_jsonb(t) as row from public."${tablename}" t
            ${tablename === "admin_audit_log" ? "where action <> 'restore'" : ""}
            order by to_jsonb(t)`),
        ]),
      ),
    );
  };

  it("requires every term column to cascade or have a term-scoped delete in the RPC", async () => {
    const [{ definition }] = await rows("select pg_get_functiondef($1::regprocedure) definition", [
      signature,
    ]);
    const termDeletes = definition.match(
      /^ {4}if p_kind = 'term' then\n([\s\S]*?)^ {4}end if;\n {4}execute pg_catalog\.format\(/m,
    )?.[1];
    expect(termDeletes).toBeDefined();
    const explicit = new Set(
      [
        ...termDeletes!.matchAll(
          /delete from public\.(\w+) where (\w+) = p_id(?:;| returning (?:id|student_id)\))/g,
        ),
      ].map(([, table, column]) => `${table}.${column}`),
    );
    // The RPC explicitly removes memberships. Their composite key owns profiles.
    expect(explicit.has("clearance_roster_memberships.term_id")).toBe(true);
    expect(
      (await scopedColumns()).find((row) => row.table_name === "clearance_roster_term_profiles")
        ?.cascades,
    ).toBe(true);
    const uncovered = async () =>
      (await scopedColumns())
        .filter((row) => !row.cascades)
        .map(({ table_name, column_name }) => `${table_name}.${column_name}`)
        .filter((column) => !explicit.has(column));
    expect(await uncovered()).toEqual([]);
    await db.exec("begin; create table public.future_term_content (term_id text)");
    try {
      expect(await uncovered()).toEqual(["future_term_content.term_id"]);
    } finally {
      await db.exec("rollback");
    }
  });

  it("blocks the current term and removes only the historical term's rows and audit history", async () => {
    await db.exec(`
      insert into public.academic_terms
        (id,council_id,slug,academic_year,name,starts_on,ends_on,publication_status,is_current)
        values ('current','fte-ssc','current','2026-2027','First Semester','2026-08-01','2026-12-31','published',true),
          ('old','fte-ssc','old','2025-2026','First Semester','2025-08-01','2025-12-31','archived',false);
      insert into public.site_settings(council_id) values ('fte-ssc');
      insert into public.clearance_roster_identities(student_id,display_name) values ('STUDENT-1','Shared Student');
      insert into public.admin_accounts(id,council_id,email)
        values ('00000000-0000-4000-8000-000000000001','fte-ssc','shared@example.invalid');
      insert into public.messages(id,council_id,topic) values ('global-feedback','fte-ssc','Global feedback');
      do $seed$
      declare
        term text;
        subject constant text := 'officer:00000000-0000-4000-8000-000000000001';
        digest constant text := repeat('a',64);
        case_key uuid;
        plan_key uuid;
        request_key uuid;
      begin
        foreach term in array array['old','current'] loop
          insert into public.clearance_access_grants(subject,term_id,action)
            values (subject,term,'read');
          insert into public.clearance_roster_import_grants values (subject,term,true);
          insert into public.clearance_roster_memberships(term_id,student_id) values (term,'STUDENT-1');
          insert into public.clearance_roster_term_profiles(term_id,student_id,profile)
            values (term,'STUDENT-1',jsonb_build_object('name','Sample student','year','2','program','BEEd','archived',true));
          insert into public.clearance_template_versions(template_id,revision,term_id,definition)
            values (term,1,term,'{}');
          insert into public.clearance_configuration_heads values (term,term,1);
          insert into public.clearance_configuration_history(template_id,term_id,generation,state,actor)
            values (term,term,1,'{}',subject);
          insert into public.clearance_initialization_receipts(actor,term_id,template_id,request_id,plan,result)
            values (subject,term,term,'init','{}','{}');
          insert into public.clearance_cases(template_id,template_revision,term_id,student_id,state)
            values (term,1,term,'STUDENT-1','{}') returning id into case_key;
          insert into public.clearance_case_audit(case_id,version,request_id,actor,action,target_id)
            values (case_key,1,'case-audit',subject,'sign','target');
          insert into public.clearance_request_fences
            (case_id,request_id,actor,command_digest,scope_digest,expected_version,status)
            values (case_key,'fence',subject,digest,digest,0,'cancelled');
          insert into public.clearance_request_resolutions(case_id,request_id,original_actor,resolved_by,expected_version,reason)
            values (case_key,'fence',subject,subject,0,'Cancel fixture');
          insert into public.clearance_office_management_grants(subject,council_id,term_id,template_id)
            values ('primary:00000000-0000-4000-8000-000000000001','fte-ssc',term,term);
          insert into public.clearance_office_requests
            (request_id,actor,actor_epoch,council_id,term_id,template_id,account_id,office,command,digest)
            values (gen_random_uuid(),subject,1,'fte-ssc',term,term,
              '00000000-0000-4000-8000-000000000001','office','{}',digest) returning request_id into request_key;
          insert into public.clearance_office_audit(request_id,event,actor,actor_epoch,reason,detail)
            values (request_key,'cancelled',subject,1,'Cancel fixture','{}');
          insert into public.clearance_office_precancellations(request_id,actor,actor_epoch,council_id,term_id,template_id,reason)
            values (gen_random_uuid(),subject,1,'fte-ssc',term,term,'Cancel fixture');
          insert into public.clearance_term_policies(council_id,term_id,mode,revision,authority_reference)
            values ('fte-ssc',term,'all_payables',1,'Fixture approval');
          insert into public.clearance_payment_policy_approvals
            (term_id,template_id,template_revision,policy_revision,catalog_digest,template_digest)
            values (term,term,1,1,digest,digest);
          insert into public.clearance_roster_plans(actor,term_id,request_id,payload_text,payload_digest)
            values (subject,term,'roster','{}',digest) returning id into plan_key;
          insert into public.clearance_roster_plan_audit(plan_id,actor,term_id,payload_digest,action)
            values (plan_key,subject,term,digest,'stage_draft');
          insert into public.clearance_roster_import_receipts
            (actor,term_id,request_id,plan_id,payload_digest,revision,inserted_identities,inserted_memberships)
            values (subject,term,'roster',plan_key,digest,1,0,1);
          insert into public.clearance_roster_import_audit
            (plan_id,actor,term_id,request_id,payload_digest,revision,source_audit,attestations,inserted_identities,inserted_memberships)
            values (plan_key,subject,term,'roster',digest,1,
              '{"retainedRows":[{"row":1,"input":{"studentId":"STUDENT-1"},"profile":{"name":"Historical name","year":"1","program":"BEEd","archived":false}}],"excludedRows":[]}',
              '[{"row":1,"studentId":"STUDENT-1"}]','[]','[]');
          -- Restoring the historical audit must not replay it over the latest details.
          update public.clearance_roster_term_profiles
            set profile='{"name":"Sample student","year":"2","program":"BEEd","archived":true}',
                updated_at='2026-12-01T00:00:00Z'
            where term_id=term and student_id='STUDENT-1';
          insert into public.clearance_roster_recovery_journal(handle,actor,session_scope,term_id,stage_id,application_id)
            values (gen_random_uuid(),subject,'test-scope',term,gen_random_uuid(),gen_random_uuid());
          insert into public.admin_deletion_approvals(target,term_id,reason,owner_id,requested_by)
            values ('{"kind":"project","id":"fixture","label":"Fixture","version":"1"}',term,'Fixture reason',subject,subject);
          insert into public.messages(id,council_id,term_id,topic) values (term,'fte-ssc',term,'Term feedback');
          insert into public.official_records(id,council_id,term_id,title,file_path)
            values ('shared','fte-ssc',term,'Shared record','/documents/shared.pdf');
        end loop;
      end $seed$;
      insert into public.official_records(id,council_id,term_id,title,file_path)
        values ('exclusive','fte-ssc','old','Exclusive record','/documents/exclusive.pdf');
    `);
    const nonCascading = (await scopedColumns()).filter(({ cascades }) => !cascades);
    const quoteIdentifier = (name: string) => '"' + name.replaceAll('"', '""') + '"';
    const byTerm = (termId: string) =>
      Promise.all(
        nonCascading.map(({ table_name, column_name }) =>
          rows(
            `select to_jsonb(t) as row from public.${quoteIdentifier(table_name)} as t
              where ${quoteIdentifier(column_name)} = $1`,
            [termId],
          ),
        ),
      );
    const currentRows = await byTerm("current");
    const oldRows = await byTerm("old");
    expect(currentRows.every((items) => items.length === 1)).toBe(true);
    expect(oldRows.every((items) => items.length === 1)).toBe(true);
    const sharedAccounts = await rows("select to_jsonb(a) as row from public.admin_accounts a");
    const sharedStudents = await rows("select * from public.clearance_roster_identities");
    const sharedSettings = await rows("select * from public.site_settings");

    await db.exec("set role service_role");
    await expect(remove("current")).rejects.toMatchObject({
      code: "PT409",
      message: "Set another published term as current before deleting this term.",
    });
    await db.exec("reset role");
    expect(await byTerm("current")).toEqual(currentRows);
    expect(await byTerm("old")).toEqual(oldRows);
    expect(await rows("select * from public.admin_tombstones")).toEqual([]);

    await db.exec(`
      create table public.protected_term_fixture (term_id text references public.academic_terms(id));
      insert into public.protected_term_fixture values ('old');
      set role service_role;
    `);
    await expect(remove("old")).rejects.toMatchObject({
      code: "PT409",
      message: "This term is still referenced by protected administration records.",
    });
    await db.exec("reset role; drop table public.protected_term_fixture");
    expect(await byTerm("old")).toEqual(oldRows);
    expect(await rows("select * from public.admin_tombstones")).toEqual([]);

    const beforeDelete = await liveDump();
    await db.exec("set role service_role");
    const deleted = await remove("old");
    expect(deleted).toEqual([
      {
        result: expect.objectContaining({
          id: "old",
          storagePaths: ["/documents/exclusive.pdf"],
          trashId: expect.any(String),
        }),
      },
    ]);
    await db.exec("reset role");
    expect(await byTerm("old")).toEqual(nonCascading.map(() => []));
    expect(await byTerm("current")).toEqual(currentRows);
    expect(await rows("select id from public.academic_terms")).toEqual([{ id: "current" }]);
    expect(await rows("select id from public.messages order by id")).toEqual([
      { id: "current" },
      { id: "global-feedback" },
    ]);
    expect(await rows("select to_jsonb(a) as row from public.admin_accounts a")).toEqual(
      sharedAccounts,
    );
    expect(await rows("select * from public.clearance_roster_identities")).toEqual(sharedStudents);
    expect(await rows("select * from public.site_settings")).toEqual(sharedSettings);
    for (const table of [
      "clearance_case_audit",
      "clearance_request_fences",
      "clearance_request_resolutions",
      "clearance_office_audit",
    ]) {
      expect(await rows(`select count(*)::int as count from public.${table}`)).toEqual([
        { count: 1 },
      ]);
    }
    expect(
      await rows(`select entity_id from public.admin_audit_log where entity_type = 'messages'
        and coalesce("after", "before")->>'term_id' is not null`),
    ).toEqual([{ entity_id: "current" }]);
    expect(await rows("select entity_kind, entity_id from public.admin_tombstones")).toEqual([
      { entity_kind: "term", entity_id: "old" },
    ]);
    await expect(db.exec("delete from public.clearance_configuration_history")).rejects.toThrow(
      "immutable",
    );
    await expect(db.exec("delete from public.clearance_office_audit")).rejects.toThrow("immutable");
    await expect(db.exec("delete from public.clearance_request_resolutions")).rejects.toThrow(
      "immutable",
    );
    const trashId = (deleted[0].result as { trashId: string }).trashId;
    expect(await rows("select count(*)::int as count from public.admin_trash")).toEqual([
      { count: 1 },
    ]);
    await db.exec("set role service_role");
    expect(
      await rows("select public.admin_trash_restore($1,'fixture') as result", [trashId]),
    ).toEqual([{ result: { trashId, kind: "term", objects: [], skippedLinks: [] } }]);
    await db.exec("reset role");
    expect(await liveDump()).toEqual(beforeDelete);
  }, 30_000);

  it("deletes exclusive attendance and payment trees while preserving citations from surviving terms", async () => {
    const deletedTerm = "source-old";
    const survivingTerm = "source-survivor";
    await rows(
      `insert into public.academic_terms
        (id,council_id,slug,academic_year,name,starts_on,ends_on,publication_status)
        select t,'fte-ssc',t,'2024-2025','First Semester','2024-08-01','2024-12-31','archived'
          from unnest(array[$1,$2]::text[]) as t`,
      [deletedTerm, survivingTerm],
    );
    const sharedMedia = `/api/sandbox/admin-media/payments/${randomUUID()}.webp`;
    const exclusiveMedia = `/api/sandbox/admin-media/payments/${randomUUID()}.jpg`;
    const historicalMedia = `/api/sandbox/admin-media/payments/${randomUUID()}.jpg`;

    const attendanceFixture = async (publicEvent: string | null) => {
      const id = randomUUID(),
        registration = randomUUID(),
        session = randomUUID();
      const excuse = randomUUID(),
        key = `${id}/${excuse}`;
      if (publicEvent)
        await rows(
          `insert into public.events(id,council_id,term_id,slug,title,event_date)
            values ($1,'fte-ssc',$2,$1,'Public event','2024-09-01')`,
          [publicEvent, deletedTerm],
        );
      await rows(
        "insert into public.event_attendance_events(id,code,public_event_id,data) values($1,$2,$3,$4)",
        [id, id.replaceAll("-", ""), publicEvent, { title: "Attendance" }],
      );
      await rows(
        `insert into public.event_attendance_registrations(id,event_id,student,recovery_hash,pass_hash)
          values($1::uuid,$2,'{"studentId":"SYN-1"}',repeat('a',64),encode(sha256(convert_to($1::uuid::text,'UTF8')),'hex'))`,
        [registration, id],
      );
      const [record] = await rows(
        `insert into public.event_attendance_records(id,event_id,session_id,student,source,registration_id)
          values(gen_random_uuid(),$1,$2,'{"studentId":"SYN-1"}','scan',$3) returning id`,
        [id, session, registration],
      );
      await rows(
        `insert into public.event_attendance_attempts(attempt_id,event_id,session_id,registration_id,actor,record_id,result)
          values(gen_random_uuid(),$1,$2,$3,'operator',$4,'{}')`,
        [id, session, registration, record.id],
      );
      await rows(
        "insert into public.event_attendance_prepared_devices(event_id,actor,device_id) values($1,'operator','device')",
        [id],
      );
      await rows(
        `insert into public.event_attendance_registration_limits(event_id,student_id,window_at,attempts)
          values($1,'SYN-1',now(),1)`,
        [id],
      );
      const snapshot = { id: excuse, attachment: { key } };
      await rows(
        "insert into public.event_attendance_excuses(id,event_id,reference,student_id,data) values($1,$2,$3,'SYN-1',$4)",
        [excuse, id, `FTEEX1:${excuse.replaceAll("-", "")}${"a".repeat(11)}`, snapshot],
      );
      await rows(
        "insert into public.event_attendance_audit(event_id,actor,action,snapshot) values($1,'operator','excuse-decision',$2)",
        [id, snapshot],
      );
      return { id, key };
    };
    const exclusiveEvent = await attendanceFixture("source-exclusive");
    const citedEvent = await attendanceFixture("source-cited");
    const standaloneEvent = await attendanceFixture(null);
    const sharedExcuse = randomUUID();
    await rows(
      "insert into public.event_attendance_excuses(id,event_id,reference,student_id,data) values($1,$2,$3,'SYN-2',$4)",
      [
        sharedExcuse,
        exclusiveEvent.id,
        `FTEEX1:${sharedExcuse.replaceAll("-", "")}${"a".repeat(11)}`,
        { id: sharedExcuse, attachment: { key: citedEvent.key } },
      ],
    );

    const payableFixture = async (termId?: string, coverUrl?: string) => {
      const id = randomUUID();
      const config = {
        id,
        slug: id,
        title: "Payable",
        version: 1,
        termId,
        coverUrl,
        councilId: termId ? "fte-ssc" : undefined,
      };
      await rows("insert into public.council_payables(id,slug,version,config) values($1,$2,1,$3)", [
        id,
        id,
        config,
      ]);
      return { id, config: JSON.parse(JSON.stringify(config)) };
    };
    const exclusivePayable = await payableFixture(deletedTerm, exclusiveMedia);
    const citedPayable = await payableFixture(deletedTerm, sharedMedia);
    const standalonePayable = await payableFixture();
    const exclusiveProof = `${randomUUID()}/${randomUUID()}.webp`;
    const sharedProof = `${randomUUID()}/${randomUUID()}.webp`;
    await rows(
      `insert into public.official_records(id,council_id,term_id,title,file_path)
        values ('foreign-proof','fte-ssc',$1,'Unrelated storage ref',$2)`,
      [deletedTerm, `council-payment-proofs/${randomUUID()}/${randomUUID()}.png`],
    );
    for (const key of [exclusiveProof, sharedProof])
      await rows(
        "insert into public.council_payment_proof_observations(path,object_id) values($1,gen_random_uuid())",
        [key],
      );
    for (const [payable, proof] of [
      [exclusivePayable.id, exclusiveProof],
      [exclusivePayable.id, sharedProof],
      [citedPayable.id, sharedProof],
    ] as const) {
      const submission = randomUUID();
      await rows(
        `insert into public.council_payment_submissions
          (id,payable_id,reference,student_id,method_key,transaction_reference,quantity,total_cents,payment_status,version,data)
          values($1,$2,$3,'SYN-1','gcash',$3,1,100,'verified',1,$4)`,
        [submission, payable, submission, { proofPath: proof, method: { qrUrl: sharedMedia } }],
      );
      await rows(
        "insert into public.council_payment_email_deliveries(submission_id,data) values($1, '{}')",
        [submission],
      );
      await rows(
        `insert into public.council_payment_audit(payable_id,submission_id,actor,action,detail)
          values($1,$2,'operator','submitted',$3)`,
        [
          payable,
          submission,
          payable === exclusivePayable.id ? { before: { coverUrl: historicalMedia } } : {},
        ],
      );
    }
    await rows(
      `insert into public.council_payment_collection_records(payable_id,data)
        values($1,'{}'),($2,'{}')`,
      [exclusivePayable.id, citedPayable.id],
    );
    await rows(
      `insert into public.clearance_template_versions(template_id,revision,term_id,definition)
        values ('term-source-live',1,$1,$2),('term-source-delete',1,$3,$4)`,
      [
        survivingTerm,
        { requirements: [{ kind: "attendance", sourceId: citedEvent.id }] },
        deletedTerm,
        {
          requirements: [
            { kind: "attendance", sourceId: exclusiveEvent.id },
            { kind: "payment", sourceId: exclusivePayable.id },
          ],
        },
      ],
    );
    await rows(
      "insert into public.clearance_configuration_heads values ('term-source-live',$1,2)",
      [survivingTerm],
    );
    await rows(
      `insert into public.clearance_configuration_history(template_id,term_id,generation,state,actor)
        values ('term-source-live',$1,1,$2,'fixture'),('term-source-live',$1,2,'{}','fixture')`,
      [
        survivingTerm,
        {
          versions: [
            {
              draft: {
                template: {
                  sourcePlan: { bindings: [{ kind: "payment", sourceId: citedPayable.id }] },
                },
              },
            },
          ],
        },
      ],
    );
    await rows(
      `insert into public.clearance_roster_identities(student_id,display_name)
        select id,id from unnest(array['MONO','SHARED','CASE','GRANT','PRE-EXISTING']) as id;
      `,
    );
    await rows(
      `insert into public.clearance_roster_memberships(term_id,student_id)
        select $1,id from unnest(array['MONO','SHARED','CASE','GRANT']) as id
        union all select $2,'SHARED'`,
      [deletedTerm, survivingTerm],
    );
    await rows(
      `insert into public.clearance_cases(template_id,template_revision,term_id,student_id,state)
        values ('term-source-live',1,$1,'CASE','{}')`,
      [survivingTerm],
    );
    await rows(
      `insert into public.clearance_access_grants(subject,term_id,action) values ('env:GRANT',$1,'read')`,
      [survivingTerm],
    );

    const helperSignature = "public.admin_hard_delete_stage2_rows(text,uuid,uuid,jsonb)";
    for (const role of ["anon", "authenticated", "service_role"])
      expect(
        await rows("select has_function_privilege($1,$2,'EXECUTE') ok", [role, helperSignature]),
      ).toEqual([{ ok: false }]);
    const beforeRevision = Number(
      (await rows("select revision from public.clearance_roster_revision"))[0].revision,
    );
    const beforeDelete = await liveDump();
    await db.exec("set role service_role");
    const deleted = await remove(deletedTerm);
    expect(deleted).toEqual([
      {
        result: expect.objectContaining({
          id: deletedTerm,
          trashId: expect.any(String),
          storagePaths: [
            exclusiveMedia,
            historicalMedia,
            `council-payment-proofs/${exclusiveProof}`,
            `event-attendance-excuses/${exclusiveEvent.key}`,
          ].sort(),
        }),
      },
    ]);
    await db.exec("reset role");
    expect(
      await rows("select id from public.event_attendance_events where id = $1", [
        exclusiveEvent.id,
      ]),
    ).toEqual([]);
    expect(
      await rows(
        "select id,public_event_id from public.event_attendance_events where id in ($1,$2)",
        [citedEvent.id, standaloneEvent.id],
      ),
    ).toEqual(
      expect.arrayContaining(
        [citedEvent, standaloneEvent].map(({ id }) => ({ id, public_event_id: null })),
      ),
    );
    for (const table of [
      "audit",
      "excuses",
      "attempts",
      "records",
      "prepared_devices",
      "registration_limits",
      "registrations",
    ]) {
      expect(
        await rows(
          `select event_id from public.event_attendance_${table} where event_id in ($1,$2,$3) order by event_id`,
          [exclusiveEvent.id, citedEvent.id, standaloneEvent.id],
        ),
      ).toEqual([citedEvent.id, standaloneEvent.id].sort().map((event_id) => ({ event_id })));
    }
    const unmappedConfig = { ...citedPayable.config };
    delete unmappedConfig.termId;
    delete unmappedConfig.councilId;
    expect(
      await rows(
        "select id,config from public.council_payables where id in ($1,$2,$3) order by id",
        [exclusivePayable.id, citedPayable.id, standalonePayable.id],
      ),
    ).toEqual(
      [
        { id: citedPayable.id, config: unmappedConfig },
        { id: standalonePayable.id, config: standalonePayable.config },
      ].sort((a, b) => a.id.localeCompare(b.id)),
    );
    expect(
      await rows(
        "select config ?| array['termId','councilId'] as mapped from public.council_payables where id = $1",
        [citedPayable.id],
      ),
    ).toEqual([{ mapped: false }]);
    for (const table of [
      "council_payment_audit",
      "council_payment_submissions",
      "council_payment_collection_records",
    ])
      expect(
        await rows(`select payable_id from public.${table} where payable_id in ($1,$2)`, [
          exclusivePayable.id,
          citedPayable.id,
        ]),
      ).toEqual([{ payable_id: citedPayable.id }]);
    expect(
      await rows("select count(*)::int as n from public.council_payment_email_deliveries"),
    ).toEqual([{ n: 1 }]);
    expect(await rows("select path from public.council_payment_proof_observations")).toEqual([
      { path: sharedProof },
    ]);
    expect(
      await rows(
        "select student_id from public.clearance_roster_identities where student_id <> 'STUDENT-1' order by student_id",
      ),
    ).toEqual(["CASE", "GRANT", "PRE-EXISTING", "SHARED"].map((student_id) => ({ student_id })));
    expect(
      await rows(
        "select term_id from public.clearance_roster_memberships where student_id = 'SHARED'",
      ),
    ).toEqual([{ term_id: survivingTerm }]);
    expect(
      Number((await rows("select revision from public.clearance_roster_revision"))[0].revision),
    ).toBe(beforeRevision + 1);
    const editedPayable = { ...unmappedConfig, version: 2 };
    await db.exec("begin; set local role service_role");
    try {
      expect(
        await rows("select public.council_payment_save_payable($1,1,'operator') result", [
          editedPayable,
        ]),
      ).toEqual([{ result: editedPayable }]);
    } finally {
      await db.exec("rollback");
    }
    const trashId = (deleted[0].result as { trashId: string }).trashId;
    await db.exec("set role service_role");
    expect(
      await rows("select public.admin_trash_restore($1,'fixture') as result", [trashId]),
    ).toEqual([{ result: expect.objectContaining({ trashId, skippedLinks: [] }) }]);
    await db.exec("reset role");
    const expected = structuredClone(beforeDelete);
    const payable = expected.council_payables.find(
      ({ row }: { row: { id: string } }) => row.id === citedPayable.id,
    )!;
    payable.row.version = 2;
    payable.row.config.version = 2;
    expect(await liveDump()).toEqual(expected);
    expect(
      Number((await rows("select revision from public.clearance_roster_revision"))[0].revision),
    ).toBe(beforeRevision + 2);
  }, 30_000);
});
