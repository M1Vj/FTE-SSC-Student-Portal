import { readFileSync, readdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const directory = new URL("../supabase/migrations/", import.meta.url);
const pgliteModule = process.env.CLEARANCE_PGLITE_MODULE;

describe.skipIf(!pgliteModule)("seven-day admin trash in PGlite", () => {
  const importPGlite = () => import(/* @vite-ignore */ pgliteModule!);
  let db: InstanceType<Awaited<ReturnType<typeof importPGlite>>["PGlite"]>;

  beforeAll(async () => {
    const { PGlite } = await importPGlite();
    db = new PGlite();
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      grant usage on schema public to anon, authenticated, service_role;
      create schema storage;
      create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects(id uuid primary key, bucket_id text, name text, created_at timestamptz default now());
      insert into storage.buckets values ('trash','trash',true,256,array['application/pdf']);
    `);
    for (const name of readdirSync(directory)
      .filter((name) => name.endsWith(".sql"))
      .sort()) {
      await db.exec(readFileSync(new URL(name, directory), "utf8"));
    }
    await db.exec(`
      insert into public.councils(id,name) values ('fte-ssc','FTE');
      insert into public.academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on)
        values ('trash-test','fte-ssc','trash-test','2025-2026','First Semester','2025-08-01','2025-12-31');
    `);
  }, 30_000);

  afterAll(async () => {
    await db?.close();
  });

  async function call<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
    const { rows } = await db.query(sql, params);
    return rows[0].result as T;
  }

  async function removeProject(id: string) {
    return call<{ trashId: string }>(
      `select public.admin_hard_delete('project',$1,'trash-test',
        (select updated_at from public.projects where id=$1),'fixture','Fixture deletion reason') result`,
      [id],
    );
  }

  it("moves a deleted project to private trash and restores its original row and audit history", async () => {
    await db.exec(`
      insert into public.projects(id,term_id,council_id,slug,name,status)
        values ('project-restore','trash-test','fte-ssc','project-restore','Restore project','Ongoing');
    `);
    const project = () =>
      call("select to_jsonb(p) result from public.projects p where id='project-restore'");
    const history = () =>
      call(`select jsonb_agg(to_jsonb(a) order by id) result from public.admin_audit_log a
        where entity_id='project-restore' and action <> 'restore'`);
    const before = await project();
    const auditBefore = await history();
    const { trashId } = await removeProject("project-restore");
    const item = await call<{ snapshot: { rows: unknown[] } }>(
      "select to_jsonb(t) result from public.admin_trash t where id=$1",
      [trashId],
    );
    expect(item.snapshot.rows).toEqual([{ table: "projects", row: before }]);
    expect(
      await call("select count(*)::int result from public.projects where id='project-restore'"),
    ).toBe(0);
    expect(await call("select public.admin_trash_restore($1,'fixture') result", [trashId])).toEqual(
      { trashId, kind: "project", objects: [], skippedLinks: [] },
    );
    expect(await project()).toEqual(before);
    expect(await history()).toEqual(auditBefore);
  });

  type Deletion = { trashId: string; storagePaths: string[] };
  type StorageObject = { bucket: string; path: string; trash_path: string; state: string };
  type Snapshot = {
    snapshot: { rows: { table: string; row: unknown }[] };
    objects: StorageObject[];
    survivors: { table: string; key: Record<string, unknown> }[];
  };

  const mediaOrigin = "https://fixture.supabase.co";
  const mediaKey = "events/10000000-0000-4000-8000-000000000001.jpg";
  const media = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${mediaKey}`;
  const meetingUpload = "10000000-0000-4000-8000-000000000002";
  const counselTerm = "trash-test";
  const headers = () =>
    call("select set_config('request.headers',$1,false) result", [
      JSON.stringify({
        "x-admin-actor": "fixture",
        "x-admin-reason-b64": Buffer.from("Fixture deletion reason").toString("base64"),
        "x-admin-storage-origin": mediaOrigin,
      }),
    ]);
  const tableDump = (table: string) =>
    call<Record<string, unknown>[]>(
      `select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)), '[]') result
        from public.${table} t ${table === "admin_audit_log" ? "where action <> 'restore'" : ""}`,
    );
  const item = (id: string) =>
    call<Snapshot>("select to_jsonb(t) result from public.admin_trash t where id=$1", [id]);
  const restore = (id: string) =>
    call<{ trashId: string; objects: StorageObject[]; skippedLinks: unknown[] }>(
      "select public.admin_trash_restore($1,'fixture') result",
      [id],
    );

  for (const scenario of ["closed parent", "closed tree", "open parent"] as const) {
    it(`restores payment rows according to snapshot ownership: ${scenario}`, async () => {
      const payable = randomUUID();
      const submission = randomUUID();
      const reference = `PAY-${submission}`;
      await call("select public.council_payment_save_payable($1,0,'fixture') result", [
        { id: payable, title: "Fixture payable", slug: payable, version: 1 },
      ]);
      await db.query(
        `insert into public.council_payment_submissions
          (id,payable_id,reference,student_id,method_key,transaction_reference,quantity,total_cents,payment_status,version,data)
          values ($1,$2,$3,$3,'gcash',$3,1,500,'pending',1,'{"audit":[]}')`,
        [submission, payable, reference],
      );
      await db.query(
        "insert into public.council_payment_collection_records(payable_id,data) values ($1,'{}')",
        [payable],
      );
      const close = () =>
        db.query(
          `update public.council_payables set config=config || '{"closedOutAt":"2026-12-01T12:00:00Z"}' where id=$1`,
          [payable],
        );
      if (scenario === "closed tree") await close();
      const whole = scenario === "closed tree";
      const { trashId } = await call<Deletion>(
        "select public.admin_hard_delete_stage2($1,$2,1,$3,'fixture','Fixture deletion reason') result",
        [
          whole ? "payable" : "payment_submission",
          whole ? payable : submission,
          whole ? "Fixture payable" : reference,
        ],
      );
      const count = () =>
        call("select count(*)::int result from public.council_payment_submissions where id=$1", [
          submission,
        ]);
      expect(await count()).toBe(0);
      if (scenario === "closed parent") {
        await close();
        const before = await item(trashId);
        await expect(restore(trashId)).rejects.toMatchObject({
          code: "PT409",
          message:
            "Fixture payable was closed out after this was deleted. Reopen it, then restore.",
        });
        expect(await count()).toBe(0);
        expect(await item(trashId)).toEqual(before);
      } else {
        await restore(trashId);
        expect(await count()).toBe(1);
        expect(
          await call(
            "select count(*)::int result from public.council_payment_collection_records where payable_id=$1",
            [payable],
          ),
        ).toBe(1);
      }
    });
  }

  it("refuses a collection record snapshot when its surviving payable is closed", async () => {
    const payable = randomUUID();
    await call("select public.council_payment_save_payable($1,0,'fixture') result", [
      { id: payable, title: "Closed collection", slug: payable, version: 1 },
    ]);
    await db.query(
      "insert into public.council_payment_collection_records(payable_id,data) values ($1,'{}')",
      [payable],
    );
    const trashId = await call<string>(
      `with removed as (
        delete from public.council_payment_collection_records where payable_id=$1 returning *
      )
      insert into public.admin_trash(kind,root_id,label,actor,reason,expires_at,snapshot,survivors,audit_rows)
      select 'payable',$1::text,'Collection record','fixture','Fixture deletion reason',now()+interval '7 days',
        jsonb_build_object('schema',1,'rows',jsonb_build_array(jsonb_build_object(
          'table','council_payment_collection_records','row',to_jsonb(removed)
        ))),'[]','[]'
      from removed returning id result`,
      [payable],
    );
    await db.query(
      `update public.council_payables set config=config || '{"closedOutAt":"2026-12-01T12:00:00Z"}' where id=$1`,
      [payable],
    );
    const before = await item(trashId);
    await expect(restore(trashId)).rejects.toMatchObject({
      code: "PT409",
      message: "Closed collection was closed out after this was deleted. Reopen it, then restore.",
    });
    expect(await tableDump("council_payment_collection_records")).not.toContainEqual(
      expect.objectContaining({ payable_id: payable }),
    );
    expect(await item(trashId)).toEqual(before);
  });

  async function checkRoundTrip(
    tables: string[],
    deletedTables: string[],
    remove: () => Promise<Deletion>,
    objects: [bucket: string, path: string][] = [],
  ) {
    const affected = [...tables, "admin_audit_log"];
    const before = await Promise.all(affected.map(tableDump));
    const total = () => call("select count(*)::int result from public.admin_trash");
    const beforeTotal = (await total()) as number;
    const { trashId } = await remove();
    const stored = await item(trashId);
    expect(await total()).toBe(beforeTotal + 1);
    expect(stored.snapshot.rows.map(({ table }) => table).sort()).toEqual(
      [...deletedTables].sort(),
    );
    const afterDelete = await Promise.all(tables.map(tableDump));
    for (const captured of stored.snapshot.rows) {
      const tableIndex = tables.indexOf(captured.table);
      expect(tableIndex).toBeGreaterThanOrEqual(0);
      expect(before[tableIndex]).toContainEqual(captured.row);
      expect(afterDelete[tableIndex]).not.toContainEqual(captured.row);
    }
    const expectedObjects = objects.map(([bucket, path]) => ({
      bucket,
      path,
      trash_path: `${trashId}/${bucket}/${path}`,
      state: "pending",
    }));
    expect(stored.objects).toEqual(expectedObjects);
    expect(await restore(trashId)).toMatchObject({
      trashId,
      objects: expectedObjects.map((object) => ({ ...object, state: "return_pending" })),
      skippedLinks: [],
    });
    const expected = before.map((rows, index) =>
      rows.map((row) => {
        const survivor = stored.survivors.find(
          ({ table, key }) =>
            table === affected[index] &&
            Object.entries(key).every(([column, value]) => row[column] === value),
        );
        if (!survivor) return row;
        const postDelete = afterDelete[index]?.find((candidate) =>
          Object.entries(survivor.key).every(([column, value]) => candidate[column] === value),
        );
        return {
          ...row,
          ...(typeof postDelete?.version === "number" ? { version: postDelete.version + 1 } : {}),
          ...(row.updated_at ? { updated_at: expect.any(String) } : {}),
        };
      }),
    );
    expect(await Promise.all(affected.map(tableDump))).toEqual(expected);
  }

  it.each([
    {
      kind: "expense",
      root: "TR-1",
      key: "receipt",
      tables: ["expenses", "projects"],
      deleted: ["expenses"],
      seed: `
        insert into public.expenses(receipt,council_id,term_id,amount_cents)
          values ('TR-1','fte-ssc','trash-test',200);
        insert into public.projects(id,council_id,term_id,slug,name,status,details)
          values ('expense-link','fte-ssc','trash-test','expense-link','Expense link','Ongoing',
            '{"linkedReceipts":["TR-1"],"budgetSpentCents":200}');
      `,
    },
    {
      kind: "record",
      root: "trash-record",
      key: "id",
      tables: ["official_records", "projects"],
      deleted: ["official_records"],
      seed: `
        insert into public.official_records(id,council_id,term_id,title,file_path)
          values ('trash-record','fte-ssc','trash-test','Record','/documents/trash-record.pdf');
        insert into public.projects(id,council_id,term_id,slug,name,status,details)
          values ('record-link','fte-ssc','trash-test','record-link','Record link','Ongoing',
            '{"documents":[{"id":"trash-record","url":"/documents/trash-record.pdf"}]}');
      `,
    },
    {
      kind: "event",
      root: "trash-event",
      key: "id",
      tables: ["events", "event_images", "event_attendance_events"],
      deleted: ["events", "event_images"],
      objects: [["admin-public-media", mediaKey]] as [string, string][],
      seed: `
        insert into public.events(id,council_id,term_id,slug,title,event_date)
          values ('trash-event','fte-ssc','trash-test','trash-event','Event','2025-12-01');
        insert into public.event_images(event_id,position,src,alt,is_cover)
          values ('trash-event',0,'${media}','Cover',true);
        insert into public.event_attendance_events(id,code,data,public_event_id)
          values (gen_random_uuid(),repeat('L',32),'{"status":"draft"}','trash-event');
      `,
    },
    {
      kind: "meeting",
      root: "trash-meeting",
      key: "id",
      tables: ["meetings", "officers", "meeting_attendance", "council_document_attachments"],
      deleted: ["meetings", "meeting_attendance", "council_document_attachments"],
      objects: [["council-documents", `${meetingUpload}.pdf`]] as [string, string][],
      seed: `
        insert into public.meetings(id,council_id,term_id,title,meeting_date)
          values ('trash-meeting','fte-ssc','trash-test','Meeting','2025-12-01');
        insert into public.officers(id,council_id,term_id,name)
          values ('meeting-officer','fte-ssc','trash-test','Attendance officer');
        insert into public.meeting_attendance(meeting_id,term_id,officer_id,status)
          values ('trash-meeting','trash-test','meeting-officer','Present');
        insert into public.council_document_attachments(id,term_id,meeting_id,name,mime,bytes)
          values ('${meetingUpload}','trash-test','trash-meeting','Minutes','application/pdf',42);
      `,
    },
    {
      kind: "officer",
      root: "trash-officer",
      key: "id",
      tables: ["officers", "admin_accounts"],
      deleted: ["officers"],
      seed: `
        insert into public.officers(id,council_id,term_id,name)
          values ('trash-officer','fte-ssc','trash-test','Officer');
        insert into public.admin_accounts(council_id,email,officer_id)
          values ('fte-ssc','trash-officer@example.invalid','trash-officer');
      `,
    },
    {
      kind: "message",
      root: "trash-message",
      key: "id",
      tables: ["messages"],
      deleted: ["messages"],
      seed: `
        insert into public.messages(id,council_id,term_id,topic,sender_email)
          values ('trash-message','fte-ssc','trash-test','Feedback','synthetic@example.invalid');
      `,
    },
  ])(
    "captures and restores $kind rows and links",
    async ({ kind, root, key, tables, deleted, seed, objects }) => {
      await headers();
      await db.exec(seed);
      await checkRoundTrip(
        tables,
        deleted,
        () =>
          call(
            `select public.admin_hard_delete($1,$2,$3,
          (select updated_at from public.${tables[0]} where ${key}=$2),
          'fixture','Fixture deletion reason') result`,
            [kind, root, counselTerm],
          ),
        objects,
      );
    },
  );

  it("moves a published upload to Trash and restores its first publication timestamp", async () => {
    await headers();
    const id = "10000000-0000-4000-8000-000000000003";
    await db.exec(`
      insert into public.council_document_attachments(id,term_id,project_id,name,mime,bytes,is_public)
        values ('${id}','trash-test','project-restore','Published upload','application/pdf',42,true);
    `);
    await checkRoundTrip(
      ["council_document_attachments"],
      ["council_document_attachments"],
      () =>
        call(
          `select public.admin_trash_uploaded_document(
        'projects','project-restore','trash-test',$1,'Published upload','application/pdf',42,true,true
      ) result`,
          [id],
        ),
      [["council-documents", `${id}.pdf`]],
    );
  });

  it("given two trashed projects share a file, restoring the first transfers the second manifest entry", async () => {
    await headers();
    const path = "events/10000000-0000-4000-8000-000000000021.jpg";
    const url = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${path}`;
    await db.query(
      `insert into public.projects(id, term_id, council_id, slug, name, status, details)
       select id,'trash-test','fte-ssc',id,id,'Ongoing',jsonb_build_object('photos',jsonb_build_array($1::text))
       from unnest(array['shared-a','shared-b']) id`,
      [url],
    );
    const a = await removeProject("shared-a");
    const b = await removeProject("shared-b");
    const trashPath = `${b.trashId}/admin-public-media/${path}`;
    expect((await item(a.trashId)).objects).toEqual([]);
    expect((await item(b.trashId)).objects).toEqual([
      { bucket: "admin-public-media", path, trash_path: trashPath, state: "pending" },
    ]);
    expect(await restore(a.trashId)).toMatchObject({
      objects: [
        {
          bucket: "admin-public-media",
          path,
          trash_path: trashPath,
          source_trash_id: b.trashId,
          state: "return_pending",
        },
      ],
    });
    expect((await item(b.trashId)).objects).toEqual([]);
    expect(await call("select public.admin_trash_purge($1) result", [b.trashId])).toEqual({
      purged: [{ trashId: b.trashId, trashPaths: [], keptPaths: [] }],
    });
    await call("select public.admin_trash_mark_purged(array[$1]::uuid[]) result", [b.trashId]);
  });

  it("given a live reference to bytes still in Trash, purge and its Storage claim keep those bytes", async () => {
    await headers();
    const path = "events/10000000-0000-4000-8000-000000000022.jpg";
    const url = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${path}`;
    const project = (id: string) =>
      db.query(
        `insert into public.projects(id, term_id, council_id, slug, name, status, details)
       values ($1,'trash-test','fte-ssc',$1,$1,'Ongoing',jsonb_build_object('photos',jsonb_build_array($2::text)))`,
        [id, url],
      );
    await project("shared-purge-original");
    const { trashId } = await removeProject("shared-purge-original");
    const trashPath = `${trashId}/admin-public-media/${path}`;
    await project("shared-purge-live");
    await call("select set_config('request.headers','{}',false) result");
    expect(await call("select public.admin_trash_purge($1) result", [trashId])).toEqual({
      purged: [{ trashId, trashPaths: [], keptPaths: [trashPath] }],
    });
    const claim = await call<{ lease: string }>(
      "select public.admin_trash_claim_storage($1,'purging') result",
      [trashId],
    );
    expect(claim).toMatchObject({
      objects: [],
      keptPaths: [trashPath],
    });
    await call("select public.admin_trash_object_state($1,'[]',$2) result", [trashId, claim.lease]);
    await call("select public.admin_trash_mark_purged(array[$1]::uuid[]) result", [trashId]);
    await headers();
  });

  it("given a successful restore, releases private snapshots and ages out reconciled metadata after 30 days", async () => {
    await db.exec(`insert into public.projects(id,term_id,council_id,slug,name,status)
      values ('restore-retention','trash-test','fte-ssc','restore-retention','Restore retention','Ongoing')`);
    const { trashId } = await removeProject("restore-retention");
    await restore(trashId);
    expect(await item(trashId)).toMatchObject({
      status: "restored",
      snapshot: null,
      survivors: null,
      audit_rows: null,
    });
    const age = (days: number) =>
      db.query("update public.admin_trash set restored_at=now()-$2*interval '1 day' where id=$1", [
        trashId,
        days,
      ]);
    const exists = () =>
      call("select exists(select 1 from public.admin_trash where id=$1) result", [trashId]);
    await age(29);
    await call("select public.admin_trash_purge() result");
    expect(await exists()).toBe(true);
    await age(31);
    await call("select public.admin_trash_purge() result");
    expect(await exists()).toBe(false);
  });

  it.each(["projects", "finances"] as const)(
    "given a previously marked %s upload, restores it without its removal flag and keeps dashboard tombstones unchanged",
    async (section) => {
      await headers();
      const id = randomUUID();
      const finance = section === "finances";
      const table = finance ? "finance_documents" : "council_document_attachments";
      const flag = finance ? "upload_removing" : "removing";
      if (finance) {
        await db.query(
          `insert into public.finance_documents
          (id,term_id,council_id,title,format,upload_bytes,status,upload_removing)
          values ($1,'trash-test','fte-ssc','Marked upload','application/pdf',42,'Published',true)`,
          [id],
        );
      } else {
        await db.query(
          `insert into public.council_document_attachments
          (id,term_id,project_id,name,mime,bytes,is_public,removing)
          values ($1,'trash-test','project-restore','Marked upload','application/pdf',42,true,true)`,
          [id],
        );
      }
      const state = () =>
        call(
          `select jsonb_build_object('removing',${flag},'published',first_published_at) result from public.${table} where id=$1`,
          [id],
        );
      const before = (await state()) as { published: string; removing: boolean };
      expect(before).toEqual({ removing: true, published: expect.any(String) });
      const tombstones = await tableDump("admin_tombstones");
      const { trashId } = await call<Deletion>(
        "select public.admin_trash_uploaded_document($1,$2,'trash-test',$3,'Marked upload','application/pdf',42,true,true) result",
        [section, finance ? "trash-test" : "project-restore", id],
      );
      expect(await tableDump("admin_tombstones")).toEqual(tombstones);
      await restore(trashId);
      expect(await state()).toEqual({ removing: false, published: before.published });
      expect(await tableDump("admin_tombstones")).toEqual(tombstones);
    },
  );

  it("given an officer account changed independently, restores its link at the next account version", async () => {
    await db.exec(`insert into public.officers(id,council_id,term_id,name)
      values ('versioned-officer','fte-ssc','trash-test','Versioned officer');
      insert into public.admin_accounts(council_id,email,officer_id)
      values ('fte-ssc','versioned-officer@example.invalid','versioned-officer')`);
    const { trashId } = await call<Deletion>(`select public.admin_hard_delete(
      'officer','versioned-officer','trash-test',(select updated_at from public.officers
      where id='versioned-officer'),'fixture','Fixture deletion reason') result`);
    expect(await item(trashId)).toMatchObject({
      survivors: [
        {
          table: "admin_accounts",
          before: { officer_id: "versioned-officer" },
          after: { officer_id: null },
        },
      ],
    });
    const saved = await call(`update public.admin_accounts set version=10, updated_at='2001-01-01',
      sections=array['dashboard'] where email='versioned-officer@example.invalid' returning to_jsonb(admin_accounts) result`);
    expect(saved).toMatchObject({ version: 10, officer_id: null });
    expect(await restore(trashId)).toMatchObject({ skippedLinks: [] });
    expect(
      await call(
        `select to_jsonb(a) result from public.admin_accounts a where email='versioned-officer@example.invalid'`,
      ),
    ).toEqual({
      ...(saved as object),
      version: 11,
      officer_id: "versioned-officer",
      updated_at: expect.not.stringContaining("2001-01-01"),
    });
  });

  it.each([{}, { "x-admin-storage-origin": "" }])(
    "given absent or empty storage origin %j, rejects a public-media delete atomically",
    async (requestHeaders) => {
      const id = randomUUID();
      const url = `${mediaOrigin}/storage/v1/object/public/admin-public-media/events/${id}.jpg`;
      await db.query(
        `insert into public.projects(id,term_id,council_id,slug,name,status,details)
        values ($1,'trash-test','fte-ssc',$1,$1,'Ongoing',jsonb_build_object('photos',jsonb_build_array($2::text)))`,
        [id, url],
      );
      await call("select set_config('request.headers',$1,false) result", [
        JSON.stringify(requestHeaders),
      ]);
      const tables = ["projects", "admin_trash", "admin_tombstones", "admin_audit_log"];
      const before = await Promise.all(tables.map(tableDump));
      try {
        await expect(removeProject(id)).rejects.toMatchObject({
          code: "PT422",
          message: "Storage origin is missing or invalid. The item was not deleted.",
        });
        expect(await Promise.all(tables.map(tableDump))).toEqual(before);
      } finally {
        await headers();
      }
    },
  );

  it("given shadow catalog names, deletes and restores using pg_catalog only", async () => {
    await db.exec(`begin;
      create temp table pg_class (shadow text);
      create temp table pg_proc (shadow text);
      create temp table pg_attribute (shadow text);
      create temp table pg_constraint (shadow text);
      create temp table pg_index (shadow text);`);
    try {
      await db.exec(`insert into public.projects(id,term_id,council_id,slug,name,status)
        values ('catalog-proof','trash-test','fte-ssc','catalog-proof','Catalog proof','Ongoing')`);
      const { trashId } = await removeProject("catalog-proof");
      expect(await restore(trashId)).toMatchObject({ trashId, skippedLinks: [] });
      expect(await tableDump("projects")).toContainEqual(
        expect.objectContaining({ id: "catalog-proof" }),
      );
    } finally {
      await db.exec("rollback");
    }
  });

  it("given an existing restricted Trash bucket, adoption makes it private and clears stale limits", async () => {
    expect(
      await call("select to_jsonb(bucket) result from storage.buckets bucket where id='trash'"),
    ).toEqual({
      id: "trash",
      name: "trash",
      public: false,
      file_size_limit: null,
      allowed_mime_types: null,
    });
  });

  it("given a reused global roster identity, keeps its live profile and restores the term membership", async () => {
    const term = "roster-reuse-term";
    const student = "ROSTER-REUSE";
    await db.query(
      `insert into public.academic_terms
      (id,council_id,slug,academic_year,name,starts_on,ends_on)
      values ($1,'fte-ssc',$1,'2022-2023','First Semester','2022-08-01','2022-12-31')`,
      [term],
    );
    await db.query(
      "insert into public.clearance_roster_identities values ($1,'Original student')",
      [student],
    );
    await db.query(
      "insert into public.clearance_roster_memberships(term_id,student_id) values ($1,$2)",
      [term, student],
    );
    const { trashId } = await call<Deletion>(
      `select public.admin_hard_delete(
      'term',$1,null,(select updated_at from public.academic_terms where id=$1),
      'fixture','Fixture deletion reason') result`,
      [term],
    );
    const rosterIdentity = () =>
      call(
        "select (select display_name from public.clearance_roster_identities where student_id=$1) result",
        [student],
      );
    expect(await rosterIdentity()).toBeNull();
    await db.query(
      "insert into public.clearance_roster_identities values ($1,'New student profile')",
      [student],
    );
    await db.query(
      "insert into public.clearance_roster_memberships(term_id,student_id) values ($1,$2)",
      [term, student],
    );
    await expect(restore(trashId)).rejects.toMatchObject({
      code: "PT409",
      message:
        "Student identity ROSTER-REUSE conflicts with the live roster. Review the roster, then restore.",
    });
    await db.query(
      "delete from public.clearance_roster_memberships where term_id=$1 and student_id=$2",
      [term, student],
    );
    expect(await restore(trashId)).toMatchObject({ skippedLinks: [] });
    expect(await rosterIdentity()).toBe("New student profile");
    expect(await tableDump("clearance_roster_memberships")).toContainEqual(
      expect.objectContaining({ term_id: term, student_id: student }),
    );
  });

  it("given a term snapshot with roster data, takes the roster writer lock before restoring rows", async () => {
    const definition = (name: string) =>
      call<string>("select pg_get_functiondef($1::regprocedure) result", [name]);
    const migration = readFileSync(
      new URL("20261130000501_clearance_remove_offices.sql", directory),
      "utf8",
    );
    const writerLock = "from public.clearance_roster_revision where singleton for update";
    expect(migration).toContain(writerLock);
    const sql = await definition("public.admin_trash_restore(uuid,text)");
    expect(sql).toMatch(
      /if item.kind = 'term' then\s+perform 1 from public\.clearance_roster_revision where singleton for update;/,
    );
    expect(sql.indexOf(writerLock)).toBeLessThan(
      sql.indexOf("perform admin_trash_private.insert_row"),
    );
  });

  it("given a committed restore awaiting files, returns pending objects again without replaying the row restore", async () => {
    await headers();
    const id = randomUUID();
    await db.query(
      `insert into public.council_document_attachments(id,term_id,project_id,name,mime,bytes)
      values ($1,'trash-test','project-restore','Pending return','application/pdf',42)`,
      [id],
    );
    const { trashId } = await call<Deletion>(
      `select public.admin_trash_uploaded_document(
      'projects','project-restore','trash-test',$1,'Pending return','application/pdf',42,false,false) result`,
      [id],
    );
    const countRestores = () =>
      call(
        `select count(*)::int result from public.admin_audit_log
      where action='restore' and "after"->>'trashId'=$1`,
        [trashId],
      );
    const first = await restore(trashId);
    expect(first.objects).toMatchObject([{ state: "return_pending" }]);
    expect(await countRestores()).toBe(1);
    expect(await restore(trashId)).toEqual(first);
    expect(await countRestores()).toBe(1);
    expect(await call("select public.admin_trash_pending_objects() result")).toContainEqual({
      trashId,
      kind: "uploaded_document",
      status: "restored",
      objects: first.objects,
    });
    const { lease } = await call<{ lease: string }>(
      "select public.admin_trash_claim_storage($1,'restored') result",
      [trashId],
    );
    await call("select public.admin_trash_object_state($1,$2,$3) result", [
      trashId,
      JSON.stringify([{ trash_path: first.objects[0]!.trash_path, state: "returned" }]),
      lease,
    ]);
    expect(await call("select public.admin_trash_pending_objects() result")).not.toContainEqual(
      expect.objectContaining({ trashId }),
    );
    expect(await countRestores()).toBe(1);
  });

  it("captures a legacy catalog entry and restores its project link", async () => {
    await headers();
    await db.exec(`
      insert into public.academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on,publication_status,is_current)
        values ('legacy-current','fte-ssc','legacy-current','2025-2026','First Semester','2025-08-01','2025-12-31','published',true);
      insert into public.finance_documents(id,council_id,term_id,title,file_path)
        values ('legacy-42','fte-ssc','legacy-current','Legacy ledger','/documents/legacy-42.pdf');
      insert into public.projects(id,council_id,term_id,slug,name,status,details)
        values ('legacy-link','fte-ssc','legacy-current','legacy-link','Legacy link','Ongoing',
          '{"documents":[{"id":"legacy-42","url":"/documents/legacy-42.pdf"}]}');
    `);
    await checkRoundTrip(["finance_documents", "projects"], ["finance_documents"], () =>
      call(
        "select public.admin_delete_legacy_document('finances','legacy-current','legacy-42','Legacy ledger') result",
      ),
    );
  });

  it("reports a slug collision without changing the live rows or Trash", async () => {
    await db.exec(`
      insert into public.projects(id,term_id,council_id,slug,name,status)
        values ('slug-original','trash-test','fte-ssc','same-slug','Original project','Ongoing');
    `);
    const { trashId } = await removeProject("slug-original");
    await db.exec(`
      insert into public.projects(id,term_id,council_id,slug,name,status)
        values ('slug-replacement','trash-test','fte-ssc','same-slug','Replacement project','Ongoing');
    `);
    const before = await tableDump("projects");
    const priorItem = await item(trashId);
    await expect(restore(trashId)).rejects.toMatchObject({
      code: "PT409",
      message: "A project named same-slug now exists. Rename or delete it, then restore.",
    });
    expect(await tableDump("projects")).toEqual(before);
    expect(await item(trashId)).toEqual(priorItem);
  });

  it("asks the operator to restore a missing parent term first", async () => {
    await db.exec(`
      insert into public.academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on,label)
        values ('parent-term','fte-ssc','parent-term','2025-2026','First Semester','2025-08-01','2025-12-31','Parent term');
      insert into public.projects(id,term_id,council_id,slug,name,status)
        values ('child-project','parent-term','fte-ssc','child-project','Child project','Ongoing');
    `);
    const { trashId } = await call<Deletion>(
      `select public.admin_hard_delete('project','child-project','parent-term',
        (select updated_at from public.projects where id='child-project'),'fixture','Fixture deletion reason') result`,
    );
    const term = await call<Deletion>(
      `select public.admin_hard_delete('term','parent-term',null,
        (select updated_at from public.academic_terms where id='parent-term'),'fixture','Fixture deletion reason') result`,
    );
    await expect(restore(trashId)).rejects.toMatchObject({
      code: "PT409",
      message: "Restore Parent term first.",
    });
    await restore(term.trashId);
    expect((await restore(trashId)).skippedLinks).toEqual([]);
  });

  it("keeps a survivor's intervening edit and lists the skipped link", async () => {
    await db.exec(`
      insert into public.expenses(receipt,council_id,term_id,amount_cents)
        values ('SKIP-1','fte-ssc','trash-test',100);
      insert into public.projects(id,council_id,term_id,slug,name,status,details)
        values ('skip-link','fte-ssc','trash-test','skip-link','Survivor','Ongoing',
          '{"linkedReceipts":["SKIP-1"],"budgetSpentCents":100}');
    `);
    const { trashId } = await call<Deletion>(
      `select public.admin_hard_delete('expense','SKIP-1','trash-test',
        (select updated_at from public.expenses where receipt='SKIP-1'),'fixture','Fixture deletion reason') result`,
    );
    await db.exec(
      `update public.projects set details = details || '{"budgetSpentCents":999}' where id='skip-link'`,
    );
    expect((await restore(trashId)).skippedLinks).toEqual([
      { table: "projects", key: { id: "skip-link" } },
    ]);
    expect(
      await call(
        "select details->>'budgetSpentCents' result from public.projects where id='skip-link'",
      ),
    ).toBe("999");
    expect(
      await call("select amount_cents::int result from public.expenses where receipt='SKIP-1'"),
    ).toBe(100);
  });

  it("expires only due items, retries object purge, purges a single fresh item and removes old metadata", async () => {
    await headers();
    const objectId = "10000000-0000-4000-8000-000000000004";
    await db.exec(`
      insert into public.projects(id,term_id,council_id,slug,name,status)
        values ('purge-fresh','trash-test','fte-ssc','purge-fresh','Fresh project','Ongoing');
      insert into public.council_document_attachments(id,term_id,project_id,name,mime,bytes)
        values ('${objectId}','trash-test','purge-fresh','Purge upload','application/pdf',42);
    `);
    const { trashId: upload } = await call<Deletion>(
      `select public.admin_trash_uploaded_document('projects','purge-fresh','trash-test',$1,
        'Purge upload','application/pdf',42,false,false) result`,
      [objectId],
    );
    const { trashId: fresh } = await removeProject("purge-fresh");
    const trashPath = `${upload}/council-documents/${objectId}.pdf`;
    expect(await call("select public.admin_trash_pending_objects() result")).toContainEqual({
      trashId: upload,
      kind: "uploaded_document",
      status: "trashed",
      objects: [
        {
          bucket: "council-documents",
          path: `${objectId}.pdf`,
          trash_path: trashPath,
          state: "pending",
        },
      ],
    });
    const { lease } = await call<{ lease: string }>(
      "select public.admin_trash_claim_storage($1,'trashed') result",
      [upload],
    );
    expect(lease).toEqual(expect.any(String));
    expect(
      await call("select public.admin_trash_claim_storage($1,'trashed') result", [upload]),
    ).toBeNull();
    await expect(restore(upload)).rejects.toMatchObject({ code: "PT409", message: /still moving/ });
    await expect(
      call("select public.admin_trash_purge($1) result", [upload]),
    ).rejects.toMatchObject({ code: "PT409" });
    expect(
      await call("select public.admin_trash_object_state($1,$2,$3) result", [
        upload,
        JSON.stringify([{ trash_path: trashPath, state: "moved" }]),
        lease,
      ]),
    ).toMatchObject({ trashId: upload, objects: [{ trash_path: trashPath, state: "moved" }] });
    expect(
      await call(
        "select expires_at-deleted_at = interval '168 hours' result from public.admin_trash where id=$1",
        [upload],
      ),
    ).toBe(true);
    await db.query("update public.admin_trash set expires_at=now()-interval '1 day' where id=$1", [
      upload,
    ]);
    expect(
      await call("select public.admin_trash_list(null,null,'Purge upload',1,0,false) result"),
    ).toEqual([]);
    await expect(restore(upload)).rejects.toMatchObject({ code: "PT409" });
    const expired = { purged: [{ trashId: upload, trashPaths: [trashPath], keptPaths: [] }] };
    expect(await call("select public.admin_trash_purge() result")).toEqual(expired);
    expect(await call("select public.admin_trash_purge() result")).toEqual(expired);
    expect(
      await call("select public.admin_trash_mark_purged(array[$1]::uuid[]) result", [upload]),
    ).toEqual({ purgedIds: [upload] });
    expect(await item(upload)).toMatchObject({
      status: "purged",
      snapshot: null,
      survivors: null,
      audit_rows: null,
    });
    await expect(restore(upload)).rejects.toMatchObject({ code: "PT409" });
    expect(await call("select public.admin_trash_purge() result")).toEqual({ purged: [] });
    expect(await call("select public.admin_trash_purge($1) result", [fresh])).toEqual({
      purged: [{ trashId: fresh, trashPaths: [], keptPaths: [] }],
    });
    expect(
      await call("select public.admin_trash_mark_purged(array[$1]::uuid[]) result", [fresh]),
    ).toEqual({ purgedIds: [fresh] });
    await db.query("update public.admin_trash set purged_at=now()-interval '31 days' where id=$1", [
      upload,
    ]);
    await call("select public.admin_trash_purge() result");
    expect(
      await call("select count(*)::int result from public.admin_trash where id=$1", [upload]),
    ).toBe(0);
    expect(
      await call("select count(*)::int result from public.admin_trash where id=$1", [fresh]),
    ).toBe(1);
  });

  it("restricts Trash storage and RPC access and lists only metadata", async () => {
    const { rows } = await db.query(`
      select p.oid::regprocedure::text as signature from pg_proc p
        where pronamespace='public'::regnamespace and proname like 'admin_trash_%' order by proname
    `);
    const rpcs: { signature: string }[] = rows;
    expect(rpcs).toHaveLength(8);
    for (const role of ["anon", "authenticated", "service_role"]) {
      expect(
        await call("select has_table_privilege($1,'public.admin_trash','select') result", [role]),
      ).toBe(false);
      for (const { signature } of rpcs) {
        expect(
          await call("select has_function_privilege($1,$2,'execute') result", [role, signature]),
        ).toBe(role === "service_role");
      }
    }
    expect(await call("select public result from storage.buckets where id='trash'")).toBe(false);
    expect(
      await call(
        "select relrowsecurity result from pg_class where oid='public.admin_trash'::regclass",
      ),
    ).toBe(true);
    await db.exec("set role service_role");
    try {
      const list = await call<Record<string, unknown>[]>(
        "select public.admin_trash_list('project','trash-test','same-slug',10,0) result",
      );
      expect(list).toEqual([]);
      const rows = await call<Record<string, unknown>[]>(
        "select public.admin_trash_list('project','trash-test','Original project',10,0) result",
      );
      expect(rows).toEqual([
        expect.objectContaining({
          label: "Original project",
          objectCount: 0,
          summary: { projects: 1 },
          status: "trashed",
        }),
      ]);
      expect(rows[0]).not.toHaveProperty("snapshot");
      expect(rows[0]).not.toHaveProperty("audit_rows");
      expect(rows[0]).not.toHaveProperty("survivors");
      expect(rows[0]).not.toHaveProperty("objects");
    } finally {
      await db.exec("reset role");
    }
  });
});
