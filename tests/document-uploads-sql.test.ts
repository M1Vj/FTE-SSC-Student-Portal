import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

const directory = new URL("../supabase/migrations/", import.meta.url);
const migrationName = "20261201000101_document_uploads.sql";
const scopedMarkMigration = "20261201000701_uploaded_document_removal_scoped.sql";
const migration = (name: string) => readFileSync(new URL(name, directory), "utf8");
const pglite = process.env.CLEARANCE_PGLITE_MODULE;
const publicRead = "select id, name, bytes from public.public_uploaded_documents($1, 'term')";
const publicLookup =
  "select id, name, bytes from public.public_uploaded_documents($1, p_document_id => $2)";
const attachment = "d0000000-0000-4000-8000-000000000001";
const meeting = "d0000000-0000-4000-8000-000000000002";
const finance = "d0000000-0000-4000-8000-000000000003";
const storageSetup = `
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  create schema storage;
  create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects(id uuid primary key, bucket_id text, name text, created_at timestamptz default now());
`;

it("keeps the uploaded-documents projection separate from public legacy finance rows", () => {
  const sql = migration(migrationName);
  expect(sql).toContain("upload_bytes is null and status = 'Published'");
  expect(sql).toContain("council_document_attachments enable row level security");
  expect(sql).toContain("council_document_upload_staging enable row level security");
  expect(sql).toContain("language sql stable security definer set search_path = ''");
});

it.skipIf(!pglite)(
  "guards the exact uploaded row and preserves copied links when the term changed before marking",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ pglite!);
    const db = new PGlite();
    try {
      await db.exec(storageSetup);
      for (const file of readdirSync(directory)
        .filter((name) => name.endsWith(".sql") && name <= scopedMarkMigration)
        .sort())
        await db.exec(migration(file));
      await db.exec(`
        create role unrelated;
        insert into public.councils(id, name) values ('fte-ssc', 'FTE');
        insert into public.academic_terms
          (id,council_id,slug,academic_year,name,starts_on,ends_on,publication_status,is_current)
        values ('term','fte-ssc','term','2025-2026','First Semester','2025-08-01','2025-12-31','published',true),
               ('other-term','fte-ssc','other-term','2026-2027','First Semester',
                (clock_timestamp() at time zone 'Asia/Manila')::date - 1,
                (clock_timestamp() at time zone 'Asia/Manila')::date + 1,'published',false);
        insert into public.projects(id,council_id,term_id,slug,name,status,published)
          values ('project','fte-ssc','term','project','Example','Completed',true);
        insert into public.council_document_attachments(id,term_id,project_id,name,mime,bytes,is_public)
          values ('${attachment}','term','project','Project.pdf','application/pdf',100,true);
        insert into public.finance_documents(id,council_id,term_id,title,format,status,upload_bytes)
          values ('${finance}','fte-ssc','term','Budget.pdf','application/pdf','Published',120),
                 ('${finance}','fte-ssc','other-term','Budget.pdf','application/pdf','Published',null);
      `);
      const rpc = "public.admin_mark_uploaded_document_removing";
      const signature = `${rpc}(text,text,text,uuid,text,text,integer,boolean,boolean)`;
      for (const role of ["anon", "authenticated", "unrelated", "service_role"]) {
        const access = await db.query("select has_function_privilege($1,$2,'EXECUTE') as allowed", [
          role,
          signature,
        ]);
        expect(access.rows).toEqual([{ allowed: role === "service_role" }]);
      }

      await db.exec("set role service_role");
      const projectArgs = [
        "projects",
        "project",
        "term",
        attachment,
        "Project.pdf",
        "application/pdf",
        100,
        true,
        true,
      ];
      const financeArgs = [
        "finances",
        "term",
        "term",
        finance,
        "Budget.pdf",
        "application/pdf",
        120,
        true,
        true,
      ];
      const mark = async (args: unknown[]) =>
        (await db.query(`select ${rpc}($1,$2,$3,$4,$5,$6,$7,$8,$9) as status`, args)).rows;
      const copies = async () =>
        Promise.all([
          db.query(publicLookup, ["projects", attachment]),
          db.query(publicLookup, ["finances", finance]),
        ]).then((results) => results.map(({ rows }) => rows));
      const flags = () =>
        db.query(`
        select term_id, removing from public.council_document_attachments where id = '${attachment}'
        union all
        select term_id, upload_removing from public.finance_documents where id = '${finance}'
        order by term_id, removing
      `);
      const switchTerm = (term: string) =>
        db.query(
          `select public.admin_manage_term('current', $1,
          (select updated_at from public.academic_terms where id = $1))->>'ok' as ok`,
          [term],
        );

      const [projectCopy, financeCopy] = await copies();
      expect(projectCopy).toEqual([{ id: attachment, name: "Project.pdf", bytes: 100 }]);
      expect(financeCopy).toEqual([{ id: finance, name: "Budget.pdf", bytes: 120 }]);
      const initialFlags = (await flags()).rows;
      expect(initialFlags).toEqual([
        { term_id: "other-term", removing: false },
        { term_id: "term", removing: false },
        { term_id: "term", removing: false },
      ]);
      // Approval read the original effective term and exact rows before the switch committed.
      expect((await switchTerm("other-term")).rows).toEqual([{ ok: "true" }]);
      expect(await mark(projectArgs)).toEqual([{ status: "term_changed" }]);
      expect(await mark(financeArgs)).toEqual([{ status: "term_changed" }]);
      expect((await flags()).rows).toEqual(initialFlags);
      expect(await copies()).toEqual([projectCopy, financeCopy]);
      expect(await mark(["finances", "other-term", "other-term", ...financeArgs.slice(3)])).toEqual(
        [{ status: "document_changed" }],
      );
      expect((await switchTerm("term")).rows).toEqual([{ ok: "true" }]);

      for (const [args, index, value] of [
        [projectArgs, 0, "meetings"],
        [projectArgs, 1, "other-project"],
        [projectArgs, 4, "Renamed.pdf"],
        [projectArgs, 5, "image/png"],
        [financeArgs, 1, "wrong-term"],
        [financeArgs, 6, 1],
        [financeArgs, 7, false],
        [financeArgs, 8, false],
      ] as const) {
        const stale = [...args];
        stale[index] = value;
        expect(await mark(stale)).toEqual([{ status: "document_changed" }]);
      }
      expect((await flags()).rows).toEqual(initialFlags);

      const lifecycleLock = `
        select granted from pg_locks
        where locktype = 'advisory' and mode = 'ExclusiveLock' and objsubid = 1
          and classid::bigint = ((hashtextextended('fte-ssc:terms', 0) >> 32) & 4294967295)
          and objid::bigint = (hashtextextended('fte-ssc:terms', 0) & 4294967295)
      `;
      await db.exec("begin");
      expect(await mark(projectArgs)).toEqual([{ status: "marked" }]);
      expect((await db.query(lifecycleLock)).rows).toEqual([{ granted: true }]);
      await db.exec("commit");
      expect((await db.query(lifecycleLock)).rows).toEqual([]);
      expect(await mark(projectArgs)).toEqual([{ status: "marked" }]);
      expect(await mark(financeArgs)).toEqual([{ status: "marked" }]);
      expect(await copies()).toEqual([[], []]);
      expect((await switchTerm("other-term")).rows).toEqual([{ ok: "true" }]);
      expect(await mark(projectArgs)).toEqual([{ status: "term_changed" }]);
      expect(await mark(financeArgs)).toEqual([{ status: "term_changed" }]);
      expect((await flags()).rows).toEqual([
        { term_id: "other-term", removing: false },
        { term_id: "term", removing: true },
        { term_id: "term", removing: true },
      ]);
    } finally {
      await db.close();
    }
  },
  20_000,
);

it.skipIf(!pglite)(
  "publishes only eligible files, audits changes and assembles a 10 MiB upload",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ pglite!);
    const db = new PGlite();
    try {
      await db.exec(storageSetup);
      for (const file of readdirSync(directory)
        .filter((name) => name.endsWith(".sql") && name <= migrationName)
        .sort())
        await db.exec(migration(file));
      await db.exec(migration(migrationName));
      await db.exec(`
      insert into public.councils(id, name) values ('fte-ssc', 'FTE');
      insert into public.academic_terms(id, council_id, slug, academic_year, name, starts_on, ends_on, publication_status)
        values ('term','fte-ssc','term','2026-2027','First Semester','2026-08-01','2026-12-31','published');
      insert into public.projects(id,council_id,term_id,slug,name,status,published)
        values ('project','fte-ssc','term','project','Example','Completed',false);
      insert into public.meetings(id,council_id,term_id,meeting_date,title)
        values ('held','fte-ssc','term',current_date - 3,'Held meeting');
      set request.headers = '{"x-admin-actor":"test-officer","x-request-id":"document-test"}';
      insert into public.council_document_attachments(id,term_id,project_id,name,mime,bytes)
        values ('${attachment}','term','project','Project.pdf','application/pdf',100);
      insert into public.council_document_attachments(id,term_id,meeting_id,name,mime,bytes)
        values ('${meeting}','term','held','Minutes.pdf','application/pdf',110);
      insert into public.finance_documents(id,council_id,term_id,title,format,status,upload_bytes)
        values ('${finance}','fte-ssc','term','Budget.pdf','application/pdf','Draft',120);
      insert into public.finance_documents(id,council_id,term_id,title,status)
        values ('old','fte-ssc','term','Legacy report','Published');
    `);
      const bucket = await db.query(
        "select public, file_size_limit from storage.buckets where id = 'council-documents'",
      );
      expect(bucket.rows).toEqual([{ public: false, file_size_limit: 10485760 }]);
      for (const section of ["projects", "finances", "meetings"])
        expect((await db.query(publicRead, [section])).rows).toEqual([]);
      await db.exec("update public.council_document_attachments set is_public = true");
      expect((await db.query(publicRead, ["projects"])).rows).toEqual([]);
      await db.exec("update public.projects set published = true");
      expect((await db.query(publicRead, ["projects"])).rows).toEqual([
        { id: attachment, name: "Project.pdf", bytes: 100 },
      ]);
      expect((await db.query(publicRead, ["meetings"])).rows).toEqual([
        { id: meeting, name: "Minutes.pdf", bytes: 110 },
      ]);
      await db.exec(
        `update public.finance_documents set status = 'Published' where id = '${finance}'`,
      );
      expect((await db.query(publicRead, ["finances"])).rows).toEqual([
        { id: finance, name: "Budget.pdf", bytes: 120 },
      ]);
      async function expectEligibility(section: string, id: string, visible: boolean) {
        const listed = (await db.query(publicRead, [section])).rows;
        expect(listed).toHaveLength(visible ? 1 : 0);
        expect((await db.query(publicLookup, [section, id])).rows).toEqual(listed);
      }
      await db.exec(`
        insert into public.site_settings(council_id, sections) values ('fte-ssc', '["hero"]');
        update public.projects set details = '{"publicSections":{"overview":true,"results":true,"evidence":true,"documents":false}}';
      `);
      await expectEligibility("projects", attachment, false);
      await expectEligibility("meetings", meeting, false);
      await expectEligibility("finances", finance, false);
      await db.exec(`
        update public.site_settings set sections = '["hero","funds"]';
        update public.projects set details = jsonb_set(details, '{publicSections,documents}', 'true');
      `);
      await expectEligibility("projects", attachment, true);
      await expectEligibility("finances", finance, true);
      await expectEligibility("meetings", meeting, false);
      await db.exec(`update public.site_settings set sections = '["hero","documents"]'`);
      await expectEligibility("finances", finance, false);
      await expectEligibility("meetings", meeting, true);
      await db.exec(`
        update public.site_settings set sections = '["hero","funds","documents"]';
        update public.meetings set meeting_date = (now() at time zone 'Asia/Manila')::date;
      `);
      await expectEligibility("meetings", meeting, false);
      await db.exec(`
        update public.meetings set meeting_date = (now() at time zone 'Asia/Manila')::date - 3;
        update public.academic_terms set publication_status = 'archived' where id = 'term';
      `);
      await expectEligibility("projects", attachment, false);
      await expectEligibility("meetings", meeting, false);
      await expectEligibility("finances", finance, false);
      await db.exec(
        "update public.academic_terms set publication_status = 'published' where id = 'term'",
      );

      const publicationHistory = `
        select id::text, first_published_at from public.council_document_attachments where id = '${meeting}'
        union all select id, first_published_at from public.finance_documents where id in ('${finance}', 'old')
        order by 1`;
      const firstPublication = (await db.query(publicationHistory)).rows;
      expect(firstPublication).toEqual([
        { id: meeting, first_published_at: expect.any(Date) },
        { id: finance, first_published_at: expect.any(Date) },
        { id: "old", first_published_at: null },
      ]);
      const reason = "Correct this published document.";
      const reasonHeaders = JSON.stringify({
        "x-admin-actor": "test-officer",
        "x-request-id": "correction-test",
        "x-admin-reason-b64": Buffer.from(reason).toString("base64"),
      });
      await db.exec(`
        set request.headers = '${reasonHeaders}';
        update public.council_document_attachments set is_public = false, first_published_at = null where id = '${meeting}';
        update public.finance_documents set status = 'Draft', first_published_at = null where id = '${finance}';
      `);
      expect((await db.query(publicationHistory)).rows).toEqual(firstPublication);
      await expectEligibility("meetings", meeting, false);
      await expectEligibility("finances", finance, false);

      // Recreate existing private rows with publication history from before the column existed.
      await db.exec(`
        drop trigger council_document_first_published on public.council_document_attachments;
        drop trigger finance_document_first_published on public.finance_documents;
        update public.council_document_attachments set first_published_at = null where id = '${meeting}';
        update public.finance_documents set first_published_at = null where id = '${finance}';
      `);
      await db.exec(migration(migrationName));
      const backfilled = (await db.query(publicationHistory)).rows;
      expect(backfilled).toEqual(firstPublication);
      await db.exec(migration(migrationName));
      expect((await db.query(publicationHistory)).rows).toEqual(backfilled);
      await db.exec(`
        update public.finance_documents set status = 'Published' where id = '${finance}';
        delete from public.council_document_attachments where id = '${meeting}';
      `);
      expect(
        (
          await db.query(
            "select action, reason from public.admin_audit_log where request_id = 'correction-test' and entity_id = 'held' order by action desc",
          )
        ).rows,
      ).toEqual([
        { action: "document.update", reason },
        { action: "document.delete", reason },
      ]);
      await db.exec(
        `set request.headers = '{"x-admin-actor":"test-officer","x-request-id":"document-test"}'`,
      );
      await db.exec("set role anon");
      expect((await db.query("select id from public.finance_documents")).rows).toEqual([
        { id: "old" },
      ]);
      await expect(db.query(publicRead, ["finances"])).rejects.toMatchObject({ code: "42501" });
      await expect(
        db.query("select * from public.council_document_attachments"),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("reset role");
      await db.exec(
        `update public.council_document_attachments set removing = true where id = '${attachment}'`,
      );
      expect((await db.query(publicRead, ["projects"])).rows).toEqual([]);
      await db.exec(`delete from public.council_document_attachments where id = '${attachment}'`);
      expect(
        (
          await db.query(
            "select action, actor from public.admin_audit_log where entity_id = 'project' and action like 'document.%' order by occurred_at, id",
          )
        ).rows,
      ).toEqual([
        { action: "document.insert", actor: "test-officer" },
        { action: "document.update", actor: "test-officer" },
        { action: "document.delete", actor: "test-officer" },
      ]);

      const chunk = "select public.stage_document_chunk($1, $2, 10485760, $3, $4) as result";
      const scope = "a".repeat(64);
      const first = Buffer.alloc(4194304, 1).toString("base64");
      await db.exec("set role service_role");
      expect((await db.query(chunk, [attachment, scope, 0, first])).rows).toEqual([
        { result: null },
      ]);
      await expect(db.query(chunk, [attachment, "b".repeat(64), 1, first])).rejects.toMatchObject({
        code: "PT409",
      });
      expect((await db.query(chunk, [attachment, scope, 1, first])).rows).toEqual([
        { result: null },
      ]);
      const final = await db.query(chunk, [
        attachment,
        scope,
        2,
        Buffer.alloc(2097152, 2).toString("base64"),
      ]);
      const bytes = Buffer.from(final.rows[0]!.result, "base64");
      expect(bytes.length).toBe(10485760);
      expect(bytes[0]).toBe(1);
      expect(bytes.at(-1)).toBe(2);
      await db.exec("reset role");
      expect(
        (await db.query("select id from public.council_document_upload_staging")).rows,
      ).toEqual([]);
    } finally {
      await db.close();
    }
  },
  20_000,
);

it.skipIf(!pglite)(
  "returns storage paths and purges child rows and audit on permanent parent deletion",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ pglite!);
    const db = new PGlite();
    const sibling = "d0000000-0000-4000-8000-000000000004";
    const oldProject = "d0000000-0000-4000-8000-000000000005";
    const oldMeeting = "d0000000-0000-4000-8000-000000000006";
    const currentFinance = "d0000000-0000-4000-8000-000000000007";
    try {
      await db.exec(storageSetup);
      for (const file of readdirSync(directory)
        .filter((name) => name.endsWith(".sql") && name <= "20261201000201_hard_delete_stage2.sql")
        .sort()) {
        await db.exec(migration(file));
      }
      await db.exec(`
      insert into public.councils(id,name) values ('fte-ssc','FTE');
      insert into public.academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on,publication_status,is_current)
        values ('current','fte-ssc','current','2026-2027','First Semester','2026-08-01','2026-12-31','published',true),
               ('old','fte-ssc','old','2025-2026','First Semester','2025-08-01','2025-12-31','archived',false);
      insert into public.projects(id,council_id,term_id,slug,name,status)
        values ('project','fte-ssc','current','project','Project','Completed'),
               ('sibling','fte-ssc','current','sibling','Sibling','Completed'),
               ('old-project','fte-ssc','old','old-project','Old project','Completed');
      insert into public.meetings(id,council_id,term_id,meeting_date,title)
        values ('meeting','fte-ssc','current','2026-09-01','Meeting'),
               ('old-meeting','fte-ssc','old','2025-09-01','Old meeting');
      insert into public.council_document_attachments(id,term_id,project_id,meeting_id,name,mime,bytes)
        values ('${attachment}','current','project',null,'Project.pdf','application/pdf',100),
               ('${sibling}','current','sibling',null,'Sibling.pdf','application/pdf',100),
               ('${meeting}','current',null,'meeting','Meeting.jpg','image/jpeg',100),
               ('${oldProject}','old','old-project',null,'Old.png','image/png',100),
               ('${oldMeeting}','old',null,'old-meeting','Old.webp','image/webp',100);
      insert into public.finance_documents(id,council_id,term_id,title,format,status,upload_bytes)
        values ('${finance}','fte-ssc','old','Old finance.pdf','application/pdf','Draft',100),
               ('${currentFinance}','fte-ssc','current','Current finance.pdf','application/pdf','Draft',100);
      update public.council_document_attachments set is_public = true;
      update public.finance_documents set status = 'Published';
    `);
      await db.exec("set role service_role");
      const remove = async (
        kind: string,
        id: string,
        term: string,
        table: string,
        paths: string[],
      ) => {
        const result = await db.query(
          `select public.admin_hard_delete($1,$2,$3,(select updated_at from public.${table} where id = $2),'admin','Delete disposable parent') as result`,
          [kind, id, term],
        );
        expect(result.rows).toEqual([
          { result: expect.objectContaining({ id, storagePaths: paths }) },
        ]);
      };
      await remove("project", "project", "current", "projects", [
        `council-documents/${attachment}.pdf`,
      ]);
      await remove("meeting", "meeting", "current", "meetings", [
        `council-documents/${meeting}.jpg`,
      ]);
      await remove("term", "old", "old", "academic_terms", [
        `council-documents/${finance}.pdf`,
        `council-documents/${oldProject}.png`,
        `council-documents/${oldMeeting}.webp`,
      ]);
      await db.exec("reset role");
      expect((await db.query("select id from public.council_document_attachments")).rows).toEqual([
        { id: sibling },
      ]);
      expect((await db.query("select id from public.finance_documents")).rows).toEqual([
        { id: currentFinance },
      ]);
      expect(
        (
          await db.query(
            "select distinct entity_id from public.admin_audit_log where action like 'document.%' order by entity_id",
          )
        ).rows,
      ).toEqual([{ entity_id: "current" }, { entity_id: "sibling" }]);
      expect(
        (
          await db.query(
            "select entity_kind, entity_id from public.admin_tombstones order by entity_kind",
          )
        ).rows,
      ).toEqual([
        { entity_kind: "meeting", entity_id: "meeting" },
        { entity_kind: "project", entity_id: "project" },
        { entity_kind: "term", entity_id: "old" },
      ]);
    } finally {
      await db.close();
    }
  },
);
