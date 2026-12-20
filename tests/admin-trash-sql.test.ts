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
          values ('trash-event',0,'${media.replace("/events/", "/events/./")}#cover','Cover',true);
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

  it("restores a shared image from another trash entry when the restored URL is an alias", async () => {
    await headers();
    const path = "events/10000000-0000-4000-8000-000000000021.jpg";
    const url = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${path}`;
    await db.query(
      `insert into public.projects(id, term_id, council_id, slug, name, status, details)
       select id,'trash-test','fte-ssc',id,id,'Ongoing',jsonb_build_object('photos',jsonb_build_array(src))
       from (values ('shared-a',$1::text),('shared-b',$2::text)) photos(id,src)`,
      [url.replace(mediaOrigin, "https://FIXTURE.supabase.co:443") + "#cover", url],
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

  it.each(["payable cover", "submission QR"])(
    "keeps a shared object out of the trash manifest when a %s uses an equivalent URL",
    async (referenceKind) => {
      await headers();
      const project = randomUUID();
      const payable = randomUUID();
      const path = `events/${randomUUID()}.png`;
      const url = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${path}`;
      const alias = url.replace("/events/", "/events/./") + "?download=1#preview";
      await db.query(
        `insert into public.projects(id,term_id,council_id,slug,name,status,details)
          values ($1,'trash-test','fte-ssc',$1,$1,'Ongoing',jsonb_build_object('photos',jsonb_build_array($2::text)))`,
        [project, url],
      );
      await call("select public.council_payment_save_payable($1,0,'fixture') result", [
        {
          id: payable,
          title: "Shared image payable",
          slug: payable,
          version: 1,
          ...(referenceKind === "payable cover" ? { coverUrl: alias } : {}),
        },
      ]);
      if (referenceKind === "submission QR") {
        await db.query(
          `insert into public.council_payment_submissions
            (id,payable_id,reference,student_id,method_key,transaction_reference,quantity,total_cents,payment_status,version,data)
            values ($1,$2,$3,$3,'gcash',$3,1,500,'pending',1,$4)`,
          [randomUUID(), payable, `PAY-${payable}`, { method: { qrUrl: alias } }],
        );
      }
      const { trashId } = await removeProject(project);
      expect((await item(trashId)).objects).toEqual([]);
    },
  );

  it.each(["payable", "term"] as const)(
    "keeps a shared payment image out of %s trash capture when referenced solely by a surviving payment audit snapshot",
    async (kind) => {
      await headers();
      const deletedPayable = randomUUID();
      const beforeAuditPayable = randomUUID();
      const afterAuditPayable = randomUUID();
      const termId = kind === "term" ? `audit-snapshot-${randomUUID()}` : null;
      const beforePath = `payments/${randomUUID()}.png`;
      const afterPath = `payments/${randomUUID()}.webp`;
      const unreferencedPath = `payments/${randomUUID()}.jpg`;
      const mediaUrl = (path: string) =>
        `${mediaOrigin}/storage/v1/object/public/admin-public-media/${path}`;
      const beforeUrl = mediaUrl(beforePath);
      const afterUrl = mediaUrl(afterPath);
      const unreferencedUrl = mediaUrl(unreferencedPath);
      const beforeAlias = beforeUrl.replace("/payments/", "/payments/./") + "?download=1#before";
      const afterAlias =
        afterUrl.replace(mediaOrigin, "https://FIXTURE.supabase.co:443") + "#after";

      if (termId) {
        await db.query(
          `insert into public.academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on)
            values ($1,'fte-ssc',$1,'2025-2026','First Semester','2025-08-01','2025-12-31')`,
          [termId],
        );
      }

      // Surviving payable whose image exists solely in council_payment_audit detail->'before'.
      await db.query(
        `insert into public.council_payables(id,slug,version,config) values ($1,$2,1,$3)`,
        [
          beforeAuditPayable,
          beforeAuditPayable,
          {
            id: beforeAuditPayable,
            title: "Before audit survivor",
            slug: beforeAuditPayable,
            version: 1,
            coverUrl: beforeAlias,
          },
        ],
      );
      await call("select public.council_payment_save_payable($1,1,'fixture') result", [
        {
          id: beforeAuditPayable,
          title: "Before audit survivor",
          slug: beforeAuditPayable,
          version: 2,
          coverUrl: null,
        },
      ]);

      // Surviving payable whose image exists solely in council_payment_audit detail->'after'.
      await call("select public.council_payment_save_payable($1,0,'fixture') result", [
        {
          id: afterAuditPayable,
          title: "After audit survivor",
          slug: afterAuditPayable,
          version: 1,
          methods: [{ qrUrl: afterAlias }],
        },
      ]);
      await db.query(
        `update public.council_payables set config = config - 'methods' where id = $1`,
        [afterAuditPayable],
      );

      for (const path of [beforePath, afterPath, unreferencedPath]) {
        expect(
          await call(
            "select admin_trash_private.live_object(jsonb_build_object('bucket','admin-public-media','path',$1::text),$2) result",
            [path, mediaOrigin],
          ),
        ).toBe(false);
      }

      const deletedTitle = `Deleted ${kind} payable ${deletedPayable}`;
      await call("select public.council_payment_save_payable($1,0,'fixture') result", [
        {
          id: deletedPayable,
          title: deletedTitle,
          slug: deletedPayable,
          version: 1,
          ...(termId ? { termId, councilId: "fte-ssc", clearanceTermMappingConfirmed: true } : {}),
          coverUrl: beforeUrl,
          methods: [{ qrUrl: afterUrl }, { qrUrl: unreferencedUrl }],
        },
      ]);

      const { trashId } =
        kind === "payable"
          ? await call<Deletion>(
              "select public.admin_hard_delete_stage2('payable',$1,1,$2,'fixture','Fixture deletion reason') result",
              [deletedPayable, deletedTitle],
            )
          : await call<Deletion>(
              `select public.admin_hard_delete('term',$1,null,
                (select updated_at from public.academic_terms where id=$1),'fixture','Fixture deletion reason') result`,
              [termId],
            );

      for (const path of [beforePath, afterPath, unreferencedPath]) {
        expect(
          await call(
            "select admin_trash_private.live_object(jsonb_build_object('bucket','admin-public-media','path',$1::text),$2) result",
            [path, mediaOrigin],
          ),
        ).toBe(false);
      }
      expect(
        await call(
          `select jsonb_build_object(
            'beforeAudit', exists (
              select 1 from public.council_payment_audit
              where payable_id = $1 and detail -> 'before' ->> 'coverUrl' = $3
                and detail -> 'after' ->> 'coverUrl' is null
            ),
            'afterAudit', exists (
              select 1 from public.council_payment_audit
              where payable_id = $2 and detail -> 'before' = 'null'::jsonb
                and detail -> 'after' -> 'methods' -> 0 ->> 'qrUrl' = $4
            ),
            'deletedPayableCount', (select count(*)::int from public.council_payables where id = $5),
            'deletedAuditCount', (select count(*)::int from public.council_payment_audit where payable_id = $5)
          ) result`,
          [beforeAuditPayable, afterAuditPayable, beforeAlias, afterAlias, deletedPayable],
        ),
      ).toEqual({
        beforeAudit: true,
        afterAudit: true,
        deletedPayableCount: 0,
        deletedAuditCount: 0,
      });

      const expectedObject = {
        bucket: "admin-public-media",
        path: unreferencedPath,
        trash_path: `${trashId}/admin-public-media/${unreferencedPath}`,
        state: "pending",
      };
      expect((await item(trashId)).objects).toEqual([expectedObject]);
      expect(await call("select public.admin_trash_pending_objects() result")).toContainEqual({
        trashId,
        kind,
        status: "trashed",
        objects: [expectedObject],
      });
    },
  );

  it("recognizes only the configured origin and unambiguous managed keys", async () => {
    const resolve = (url: string) =>
      call("select admin_trash_private.managed_media_key($1,$2) result", [url, mediaOrigin]);
    expect(await resolve(media.replace("/events/1", "/events/%31"))).toBe(mediaKey);
    for (const url of [
      media.replace("fixture.supabase.co", "other.supabase.co"),
      media.replace("fixture.supabase.co", "fixture.supabase.co:444"),
      media.replace("fixture.supabase.co", "user@fixture.supabase.co"),
      media.replace("/events/", "/events%2F"),
      media.replace("/events/", "/events//"),
      media.replace("/events/", "/Events/"),
      media + "/.",
    ]) {
      expect(await resolve(url)).toBeNull();
    }
  });

  it("move and purge claims keep bytes referenced by a live event image alias", async () => {
    await headers();
    const path = "events/10000000-0000-4000-8000-000000000022.jpg";
    const url = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${path}`;
    await db.query(
      `insert into public.projects(id, term_id, council_id, slug, name, status, details)
       values ('shared-purge-original','trash-test','fte-ssc','shared-purge-original',
         'Shared purge original','Ongoing',jsonb_build_object('photos',jsonb_build_array($1::text)))`,
      [url],
    );
    const { trashId } = await removeProject("shared-purge-original");
    const trashPath = `${trashId}/admin-public-media/${path}`;
    await db.exec(`
      insert into public.events(id,council_id,term_id,slug,title,event_date)
        values ('shared-purge-event','fte-ssc','trash-test','shared-purge-event','Event','2025-12-01');
    `);
    await db.query(
      `insert into public.event_images(event_id,position,src,alt,is_cover)
        values ('shared-purge-event',0,$1,'Shared image',true)`,
      [url.replace("/events/", "/events/unused/%2e%2e/") + "#preview"],
    );
    await call("select set_config('request.headers','{}',false) result");
    const move = await call<{ lease: string }>(
      "select public.admin_trash_claim_storage($1,'trashed') result",
      [trashId],
    );
    expect(move).toMatchObject({ objects: [], keptPaths: [trashPath] });
    await call("select public.admin_trash_object_state($1,'[]',$2) result", [trashId, move.lease]);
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

  it("recognizes empty-userinfo aliases and rejects credentials or foreign targets", async () => {
    const resolve = (url: string, origin: string | null = mediaOrigin) =>
      call("select admin_trash_private.managed_media_key($1,$2) result", [url, origin]);
    const atMedia = media.replace("https://", "https://@");
    const colonAtMedia = media.replace("https://", "https://:@");
    const paymentKey = mediaKey.replace("events/", "payments/");
    const hostPortAlias = media.replace(mediaOrigin, "https://:@FIXTURE.supabase.co:443");
    const combinedAlias = `${hostPortAlias.replace("/events/", "/events/./")}?download=1#cover`;
    for (const [url, expected] of [
      [atMedia, mediaKey],
      [colonAtMedia, mediaKey],
      [colonAtMedia.replace("/events/", "/payments/"), paymentKey],
      [combinedAlias, mediaKey],
      [media.replace("https://", "https:///@"), mediaKey],
      [media.replace(mediaOrigin, "https://:@fixture.supabase.co:"), mediaKey],
      [media.replace(mediaOrigin, "https://@fixture.supabase.co:0443"), mediaKey],
    ] as const) {
      expect(await resolve(url)).toBe(expected);
      expect(await resolve(url, null)).toBe(expected);
    }
    for (const url of [
      media.replace("fixture.supabase.co", "user@fixture.supabase.co"),
      media.replace("fixture.supabase.co", "user:@fixture.supabase.co"),
      media.replace("fixture.supabase.co", ":pass@fixture.supabase.co"),
      media.replace("fixture.supabase.co", "user:pass@fixture.supabase.co"),
      media.replace("fixture.supabase.co", "@@fixture.supabase.co"),
      media.replace("fixture.supabase.co", "::@fixture.supabase.co"),
      media.replace("fixture.supabase.co", ":@:@fixture.supabase.co"),
      media.replace("fixture.supabase.co", "%20@fixture.supabase.co"),
      media.replace("fixture.supabase.co", "%3a@fixture.supabase.co"),
      media.replace("fixture.supabase.co", "@other.supabase.co"),
      media.replace("fixture.supabase.co", ":@other.supabase.co"),
      media.replace("fixture.supabase.co", "@fixture.supabase.co:444"),
      media.replace("fixture.supabase.co", ":@fixture.supabase.co:444"),
      media.replace("https://", "http://@"),
      atMedia.replace("/admin-public-media/", "/council-payment-proofs/"),
      colonAtMedia.replace("/public/admin-public-media/", "/authenticated/admin-public-media/"),
      atMedia.replace("/events/", "/other/"),
      colonAtMedia.replace(mediaKey, "events/not-a-uuid.jpg"),
      atMedia + "/.",
      media.replace("https://", "https://@\\"),
      media.replace("https://", "https://:\\@"),
      media.replace("fixture.supabase.co", "@:443"),
      media.replace("fixture.supabase.co", ":@"),
    ]) {
      expect(await resolve(url)).toBeNull();
    }
    for (const url of [
      media.replace("fixture.supabase.co", "user@fixture.supabase.co"),
      media.replace("fixture.supabase.co", ":pass@fixture.supabase.co"),
      media.replace("fixture.supabase.co", "@@fixture.supabase.co"),
      atMedia.replace("/admin-public-media/", "/council-payment-proofs/"),
    ]) {
      expect(await resolve(url, null)).toBeNull();
    }
  });

  it.each(["@", ":@"] as const)(
    "keeps shared media referenced by empty userinfo %s during capture and later claim",
    async (userinfo) => {
      await headers();
      const publicBase = `${mediaOrigin}/storage/v1/object/public/admin-public-media`;
      const capturePath = `events/${randomUUID()}.jpg`;
      const captureUrl = `${publicBase}/${capturePath}`;
      const captureAlias = captureUrl.replace("https://", `https://${userinfo}`);
      const captureProject = randomUUID();
      const captureEvent = randomUUID();
      await db.query(
        `insert into public.projects(id, term_id, council_id, slug, name, status, details)
         values ($1,'trash-test','fte-ssc',$1,$1,'Ongoing',jsonb_build_object('photos',jsonb_build_array($2::text)))`,
        [captureProject, captureUrl],
      );
      await db.query(
        `insert into public.events(id, council_id, term_id, slug, title, event_date)
         values ($1,'fte-ssc','trash-test',$1,'Surviving empty-userinfo event','2025-12-01')`,
        [captureEvent],
      );
      await db.query(
        `insert into public.event_images(event_id, position, src, alt, is_cover)
         values ($1,0,$2,'Shared image',true)`,
        [captureEvent, captureAlias],
      );
      const captured = await removeProject(captureProject);
      expect((await item(captured.trashId)).objects).toEqual([]);

      const claimPath = `events/${randomUUID()}.jpg`;
      const claimUrl = `${publicBase}/${claimPath}`;
      const claimAlias = claimUrl.replace("https://", `https://${userinfo}`);
      const claimProject = randomUUID();
      const claimEvent = randomUUID();
      await db.query(
        `insert into public.projects(id, term_id, council_id, slug, name, status, details)
         values ($1,'trash-test','fte-ssc',$1,$1,'Ongoing',jsonb_build_object('photos',jsonb_build_array($2::text)))`,
        [claimProject, claimUrl],
      );
      const { trashId } = await removeProject(claimProject);
      const trashPath = `${trashId}/admin-public-media/${claimPath}`;
      expect((await item(trashId)).objects).toEqual([
        { bucket: "admin-public-media", path: claimPath, trash_path: trashPath, state: "pending" },
      ]);
      await db.query(
        `insert into public.events(id, council_id, term_id, slug, title, event_date)
         values ($1,'fte-ssc','trash-test',$1,'Later empty-userinfo event','2025-12-01')`,
        [claimEvent],
      );
      await db.query(
        `insert into public.event_images(event_id, position, src, alt, is_cover)
         values ($1,0,$2,'Shared image',true)`,
        [claimEvent, claimAlias],
      );
      await call("select set_config('request.headers','{}',false) result");
      try {
        const move = await call<{ lease: string }>(
          "select public.admin_trash_claim_storage($1,'trashed') result",
          [trashId],
        );
        expect(move).toMatchObject({ objects: [], keptPaths: [trashPath] });
        await call("select public.admin_trash_object_state($1,'[]',$2) result", [
          trashId,
          move.lease,
        ]);
        expect(await call("select public.admin_trash_purge($1) result", [trashId])).toEqual({
          purged: [{ trashId, trashPaths: [], keptPaths: [trashPath] }],
        });
        const claim = await call<{ lease: string }>(
          "select public.admin_trash_claim_storage($1,'purging') result",
          [trashId],
        );
        expect(claim).toMatchObject({ objects: [], keptPaths: [trashPath] });
        await call("select public.admin_trash_object_state($1,'[]',$2) result", [
          trashId,
          claim.lease,
        ]);
        await call("select public.admin_trash_mark_purged(array[$1]::uuid[]) result", [trashId]);
      } finally {
        await headers();
      }
    },
  );

  it("ignores credentialed, foreign, and private URLs during capture and claim", async () => {
    await headers();
    const path = `events/${randomUUID()}.jpg`;
    const url = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${path}`;
    const project = randomUUID();
    const event = randomUUID();
    const atUrl = url.replace("https://", "https://@");
    const nonEquivalentRefs = [
      url.replace("fixture.supabase.co", "user:@fixture.supabase.co"),
      url.replace("fixture.supabase.co", ":pass@fixture.supabase.co"),
      url.replace("fixture.supabase.co", "@@fixture.supabase.co"),
      url.replace("fixture.supabase.co", "@other.supabase.co"),
      url.replace("fixture.supabase.co", ":@fixture.supabase.co:444"),
      atUrl.replace("/admin-public-media/", "/council-payment-proofs/"),
    ];
    await db.query(
      `insert into public.projects(id, term_id, council_id, slug, name, status, details)
       values ($1,'trash-test','fte-ssc',$1,$1,'Ongoing',jsonb_build_object('photos',jsonb_build_array($2::text)))`,
      [project, url],
    );
    await db.query(
      `insert into public.events(id, council_id, term_id, slug, title, event_date)
       values ($1,'fte-ssc','trash-test',$1,'Non-equivalent refs event','2025-12-01')`,
      [event],
    );
    for (const [position, src] of nonEquivalentRefs.entries()) {
      await db.query(
        `insert into public.event_images(event_id, position, src, alt, is_cover)
         values ($1,$2,$3,'Non-equivalent image',$4)`,
        [event, position, src, position === 0],
      );
    }
    const { trashId } = await removeProject(project);
    const trashPath = `${trashId}/admin-public-media/${path}`;
    const expectedObject = {
      bucket: "admin-public-media",
      path,
      trash_path: trashPath,
      state: "pending",
    };
    expect((await item(trashId)).objects).toEqual([expectedObject]);
    await call("select set_config('request.headers','{}',false) result");
    try {
      const move = await call<{ lease: string }>(
        "select public.admin_trash_claim_storage($1,'trashed') result",
        [trashId],
      );
      expect(move).toMatchObject({ objects: [expectedObject], keptPaths: [] });
      await call("select public.admin_trash_object_state($1,$2,$3) result", [
        trashId,
        JSON.stringify([{ trash_path: trashPath, state: "moved" }]),
        move.lease,
      ]);
      expect(await call("select public.admin_trash_purge($1) result", [trashId])).toEqual({
        purged: [{ trashId, trashPaths: [trashPath], keptPaths: [] }],
      });
      const claim = await call<{ lease: string }>(
        "select public.admin_trash_claim_storage($1,'purging') result",
        [trashId],
      );
      expect(claim).toMatchObject({
        objects: [{ ...expectedObject, state: "moved" }],
        keptPaths: [],
      });
      await call("select public.admin_trash_object_state($1,'[]',$2) result", [
        trashId,
        claim.lease,
      ]);
      await call("select public.admin_trash_mark_purged(array[$1]::uuid[]) result", [trashId]);
    } finally {
      await headers();
    }
  });

  it("decodes unreserved escapes once and rejects malformed or boundary variants", async () => {
    const decode = (value: string) =>
      call<string>("select admin_trash_private.decode_media_unreserved($1) result", [value]);
    const resolve = (url: string, origin: string | null = mediaOrigin) =>
      call<string | null>("select admin_trash_private.managed_media_key($1,$2) result", [
        url,
        origin,
      ]);
    for (const [input, expected] of [
      ["admin-public-media", "admin-public-media"],
      ["admin%2Dpublic%2dmedia%5F%7E%2e%31%41%7a", "admin-public-media_~.1Az"],
      ["%6%31%61", "%61a"],
      ["admin%2%44public%2Dmedia", "admin%2Dpublic-media"],
      ["%%36%31", "%61"],
      ["a%2", "a%2"],
      ["a%", "a%"],
      ["a%ZZb", "a%ZZb"],
      ["admin%252Dpublic%252Dmedia", "admin%252Dpublic%252Dmedia"],
      ["%2561", "%2561"],
      ["%25%36%31", "%2561"],
      ["events%2F%31%5C%20%3F%23%40%00", "events%2F1%5C%20%3F%23%40%00"],
    ] as const) {
      expect(await decode(input)).toBe(expected);
    }

    const paymentKey = mediaKey.replace("events/", "payments/");
    const encodedBucket = media.replace("/admin-public-media/", "/admin%2Dpublic%2Dmedia/");
    for (const [url, expected] of [
      [encodedBucket, mediaKey],
      [media.replace("/admin-public-media/", "/admin%2dpublic%2dmedia/"), mediaKey],
      [media.replace("/admin-public-media/", "/%61dmin%2Dpublic%2Dmedia/"), mediaKey],
      [encodedBucket.replace("/events/1", "/payments/%31").replace(".jpg", "%2ejpg"), paymentKey],
      [
        `${encodedBucket
          .replace(mediaOrigin, "https://:@fixt%75re.supabase.co:443")
          .replace("/events/", "/events/unused/%2e%2e/")
          .replace("/10000000", "/%310000000")}?download=1#cover`,
        mediaKey,
      ],
    ] as const) {
      expect(await resolve(url)).toBe(expected);
      expect(await resolve(url, null)).toBe(expected);
    }

    const malformedKey = media.replace("/events/10", "/events/%6%31%61");
    const malformedBucket = media.replace("/admin-public-media/", "/admin%2%44public%2Dmedia/");
    const doublyEncodedBucket = media.replace(
      "/admin-public-media/",
      "/admin%252Dpublic%252Dmedia/",
    );
    const malformedHost = media.replace("fixture.supabase.co", "fixt%6%31re.supabase.co");
    const invalidHostHex = media.replace("fixture.supabase.co", "fixt%ZZre.supabase.co");
    const encodedRoute = media.replace("/public/", "/%70ublic/");
    const encodedPrivate = media.replace("/admin-public-media/", "/council%2Dpayment%2Dproofs/");
    for (const url of [
      malformedKey,
      malformedBucket,
      media.replace("/events/1", "/events/%%33%31"),
      `${media}%`,
      `${media}%2`,
      media.replace("/events/1", "/events/%ZZ"),
      malformedHost,
      invalidHostHex,
      doublyEncodedBucket,
      media.replace("/events/1", "/events/%2531"),
      media.replace("/events/1", "/events/%25%33%31"),
      media.replace("/events/", "/events/unused/%252e%252e/"),
      media.replace("fixture.supabase.co", "fixture%252esupabase.co"),
      encodedRoute,
      media.replace("/storage/", "/%73torage/"),
      media.replace("/public/", "/public%2F"),
      media.replace("/admin-public-media/", "/Admin-public-media/"),
      media.replace("/admin-public-media/", "/%41dmin-public-media/"),
      media.replace("/events/", "/%45vents/"),
      media.replace("/events/1", "/events/%41"),
      media.replace(".jpg", ".%4Apg"),
      media.replace("/admin-public-media/", "/admin-public-media%2F"),
      media.replace("/admin-public-media/", "/admin-public-media%5C"),
      media.replace("/admin-public-media/", "//admin-public-media/"),
      media.replace("/admin-public-media/", "/admin%2Dpublic%2Dmedia//"),
      media.replace("/events/", "/events%5C"),
      media.replace("/admin-public-media/", "/admin%20public-media/"),
      media.replace("fixture.supabase.co", "%40fixture.supabase.co"),
      encodedPrivate,
      media.replace("/admin-public-media/", "/officer%2Dportraits/"),
      media.replace("/admin-public-media/", "/council%2Ddocuments/"),
      media.replace("/admin-public-media/", "/event%2Dattendance%2Dexcuses/"),
      media.replace("/admin-public-media/", "/%74rash/"),
      encodedBucket.replace("fixture.supabase.co", "other.supabase.co"),
      encodedBucket.replace("fixture.supabase.co", "user@fixture.supabase.co"),
      encodedBucket.replace("fixture.supabase.co", "fixture.supabase.co:444"),
    ]) {
      expect(await resolve(url)).toBeNull();
    }
    for (const url of [
      malformedKey,
      malformedBucket,
      doublyEncodedBucket,
      malformedHost,
      invalidHostHex,
      encodedRoute,
      encodedPrivate,
    ]) {
      expect(await resolve(url, null)).toBeNull();
    }
  });

  const seedProjectPhotos = (id: string, photos: string[]) =>
    db.query(
      `insert into public.projects(id, term_id, council_id, slug, name, status, details)
       values ($1,'trash-test','fte-ssc',$1,$1,'Ongoing',$2)`,
      [id, { photos }],
    );

  const seedEventImages = async (id: string, title: string, srcs: string[]) => {
    await db.query(
      `insert into public.events(id, council_id, term_id, slug, title, event_date)
       values ($1,'fte-ssc','trash-test',$1,$2,'2025-12-01')`,
      [id, title],
    );
    for (const [position, src] of srcs.entries()) {
      await db.query(
        `insert into public.event_images(event_id, position, src, alt, is_cover)
         values ($1,$2,$3,$4,$5)`,
        [id, position, src, title, position === 0],
      );
    }
  };

  it.each([
    {
      label: "encoded bucket admin%2Dpublic%2Dmedia",
      alias: (url: string) => url.replace("/admin-public-media/", "/admin%2Dpublic%2Dmedia/"),
    },
    {
      label: "encoded host, bucket, and key",
      alias: (url: string) =>
        url
          .replace("fixture.supabase.co", "fixt%75re.supabase.co")
          .replace("/admin-public-media/events/", "/admin%2dpublic%2dmedia/%65vents/")
          .replace(".jpg", "%2ejpg"),
    },
  ])(
    "keeps shared media referenced by $label during capture and later claim",
    async ({ alias }) => {
      await headers();
      const publicBase = `${mediaOrigin}/storage/v1/object/public/admin-public-media`;
      const capturePath = `events/${randomUUID()}.jpg`;
      const captureUrl = `${publicBase}/${capturePath}`;
      const captureProject = randomUUID();
      await seedProjectPhotos(captureProject, [captureUrl]);
      await seedEventImages(randomUUID(), "Surviving encoded image", [alias(captureUrl)]);
      const captured = await removeProject(captureProject);
      expect((await item(captured.trashId)).objects).toEqual([]);

      const claimPath = `events/${randomUUID()}.jpg`;
      const claimUrl = `${publicBase}/${claimPath}`;
      const claimProject = randomUUID();
      await seedProjectPhotos(claimProject, [claimUrl]);
      const { trashId } = await removeProject(claimProject);
      const trashPath = `${trashId}/admin-public-media/${claimPath}`;
      expect((await item(trashId)).objects).toEqual([
        { bucket: "admin-public-media", path: claimPath, trash_path: trashPath, state: "pending" },
      ]);
      await seedEventImages(randomUUID(), "Later encoded image", [alias(claimUrl)]);
      await call("select set_config('request.headers','{}',false) result");
      try {
        const move = await call<{ lease: string }>(
          "select public.admin_trash_claim_storage($1,'trashed') result",
          [trashId],
        );
        expect(move).toMatchObject({ objects: [], keptPaths: [trashPath] });
        await call("select public.admin_trash_object_state($1,'[]',$2) result", [
          trashId,
          move.lease,
        ]);
        expect(await call("select public.admin_trash_purge($1) result", [trashId])).toEqual({
          purged: [{ trashId, trashPaths: [], keptPaths: [trashPath] }],
        });
        const claim = await call<{ lease: string }>(
          "select public.admin_trash_claim_storage($1,'purging') result",
          [trashId],
        );
        expect(claim).toMatchObject({ objects: [], keptPaths: [trashPath] });
        await call("select public.admin_trash_object_state($1,'[]',$2) result", [
          trashId,
          claim.lease,
        ]);
        await call("select public.admin_trash_mark_purged(array[$1]::uuid[]) result", [trashId]);
      } finally {
        await headers();
      }
    },
  );

  it("ignores malformed, doubly-encoded, and boundary URLs during capture and claim", async () => {
    await headers();
    const path = `events/aa${randomUUID().slice(2)}.jpg`;
    const url = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${path}`;
    const rejectedRefs = [
      url.replace("/events/aa", "/events/%6%31%61"),
      url.replace("/admin-public-media/", "/admin%2%44public%2Dmedia/"),
      url.replace("/admin-public-media/", "/admin%252Dpublic%252Dmedia/"),
      url.replace("/events/aa", "/events/%2561a"),
      url.replace("/public/", "/%70ublic/"),
      url.replace("/admin-public-media/", "/%41dmin-public-media/"),
      url.replace("/admin-public-media/", "/admin-public-media%2F"),
      url.replace("/admin-public-media/", "/council%2Dpayment%2Dproofs/"),
    ];
    const novelProject = randomUUID();
    await seedProjectPhotos(novelProject, [
      ...rejectedRefs,
      url.replace("/admin-public-media/events/", "/admin%2Dpublic%2Dmedia/payments/"),
    ]);
    const novelTrash = await removeProject(novelProject);
    expect((await item(novelTrash.trashId)).objects).toEqual([]);

    const canonicalProject = randomUUID();
    await seedProjectPhotos(canonicalProject, [url]);
    await seedEventImages(randomUUID(), "Rejected encoded refs", rejectedRefs);
    const { trashId } = await removeProject(canonicalProject);
    const trashPath = `${trashId}/admin-public-media/${path}`;
    const expectedObject = {
      bucket: "admin-public-media",
      path,
      trash_path: trashPath,
      state: "pending",
    };
    expect((await item(trashId)).objects).toEqual([expectedObject]);
    await call("select set_config('request.headers','{}',false) result");
    try {
      const move = await call<{ lease: string }>(
        "select public.admin_trash_claim_storage($1,'trashed') result",
        [trashId],
      );
      expect(move).toMatchObject({ objects: [expectedObject], keptPaths: [] });
      await call("select public.admin_trash_object_state($1,$2,$3) result", [
        trashId,
        JSON.stringify([{ trash_path: trashPath, state: "moved" }]),
        move.lease,
      ]);
      expect(await call("select public.admin_trash_purge($1) result", [trashId])).toEqual({
        purged: [{ trashId, trashPaths: [trashPath], keptPaths: [] }],
      });
      const claim = await call<{ lease: string }>(
        "select public.admin_trash_claim_storage($1,'purging') result",
        [trashId],
      );
      expect(claim).toMatchObject({
        objects: [{ ...expectedObject, state: "moved" }],
        keptPaths: [],
      });
      await call("select public.admin_trash_object_state($1,'[]',$2) result", [
        trashId,
        claim.lease,
      ]);
      await call("select public.admin_trash_mark_purged(array[$1]::uuid[]) result", [trashId]);
    } finally {
      await headers();
    }
  });

  it("denies execute and usage on admin_trash_private functions to non-owner roles", async () => {
    const { rows } = await db.query(`
      select p.proname as name, p.oid::regprocedure::text as signature from pg_proc p
        where pronamespace = 'admin_trash_private'::regnamespace order by p.proname, p.oid
    `);
    const privateFns: { name: string; signature: string }[] = rows;
    expect(privateFns.map((fn) => fn.name)).toEqual(
      expect.arrayContaining([
        "decode_media_unreserved",
        "managed_media_key",
        "object_matches",
        "live_object",
        "reclaim_objects",
        "finish_capture",
        "write_capture",
      ]),
    );
    for (const role of ["public", "anon", "authenticated", "service_role"]) {
      expect(
        await call("select has_schema_privilege($1,'admin_trash_private','usage') result", [role]),
      ).toBe(false);
      for (const { signature } of privateFns) {
        expect(
          await call("select has_function_privilege($1,$2,'execute') result", [role, signature]),
        ).toBe(false);
      }
    }
    for (const role of ["anon", "authenticated", "service_role"]) {
      await db.exec(`set role ${role}`);
      try {
        await expect(
          call("select admin_trash_private.decode_media_unreserved($1) result", ["%61"]),
        ).rejects.toMatchObject({ code: "42501" });
        await expect(
          call("select admin_trash_private.managed_media_key($1,$2) result", [media, mediaOrigin]),
        ).rejects.toMatchObject({ code: "42501" });
      } finally {
        await db.exec("reset role");
      }
    }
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
      const url = `${mediaOrigin}/storage/v1/object/public/admin-public-media/events/./${id}.jpg#cover`;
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
      const { trashId: shadowPurgeId } = await removeProject("catalog-proof");
      const shadowPrep = await call<{ confirmationId: string; itemIds: string[] }>(
        "select public.admin_trash_prepare_empty('fixture') result",
      );
      expect(shadowPrep.itemIds).toContain(shadowPurgeId);
      expect(
        await call("select public.admin_trash_empty_confirmed($1,'fixture') result", [
          shadowPrep.confirmationId,
        ]),
      ).toMatchObject({ alreadyCommitted: false, confirmationId: shadowPrep.confirmationId });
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
    const id = await call<string>("select public.admin_reserve_document_id() result");
    const key = `${id}.pdf`;
    const original = randomUUID();
    const replacement = randomUUID();
    const ready = () =>
      call<boolean>("select public.admin_document_download_ready($1) result", [key]);
    await db.query(
      `insert into public.council_document_attachments(id,term_id,project_id,name,mime,bytes)
      values ($1,'trash-test','project-restore','Pending return','application/pdf',42)`,
      [id],
    );
    await db.query(
      "insert into storage.objects(id,bucket_id,name) values ($1,'council-documents',$2)",
      [original, key],
    );
    expect(await ready()).toBe(true);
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
    await db.query("update storage.objects set bucket_id='trash', name=$2 where id=$1", [
      original,
      `${trashId}/council-documents/${key}`,
    ]);
    const first = await restore(trashId);
    expect(await ready()).toBe(false);
    await db.query(
      "insert into storage.objects(id,bucket_id,name) values ($1,'council-documents',$2)",
      [replacement, key],
    );
    expect(await ready()).toBe(false);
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
    const recordReturn = async () => {
      const { lease } = await call<{ lease: string }>(
        "select public.admin_trash_claim_storage($1,'restored') result",
        [trashId],
      );
      return call<{ objects: StorageObject[] }>(
        "select public.admin_trash_object_state($1,$2,$3) result",
        [
          trashId,
          JSON.stringify([{ trash_path: first.objects[0]!.trash_path, state: "returned" }]),
          lease,
        ],
      );
    };
    expect((await recordReturn()).objects).toMatchObject([{ state: "return_pending" }]);
    expect(await ready()).toBe(false);
    await db.query("delete from storage.objects where id=$1", [replacement]);
    await db.query(
      "update storage.objects set bucket_id='council-documents', name=$2 where id=$1",
      [original, key],
    );
    expect(await ready()).toBe(false);
    expect((await recordReturn()).objects).toMatchObject([{ state: "returned" }]);
    expect(await ready()).toBe(true);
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
    expect(rpcs).toHaveLength(10);
    expect(
      await call(
        "select to_regprocedure('public.admin_trash_purge(uuid,boolean)') is not null result",
      ),
    ).toBe(true);
    // Staged compatibility window: legacy 2-arg unconfirmed bulk purge (p_all=true) fails closed,
    // while legacy single-item (id, false) and cron (null, false) calls keep working zero-downtime.
    await expect(call("select public.admin_trash_purge(null, true) result")).rejects.toMatchObject({
      code: "PT409",
      message: /Unconfirmed bulk Empty Trash/,
    });
    expect(await call("select public.admin_trash_purge(null, false) result")).toEqual({
      purged: [],
    });
    for (const role of ["anon", "authenticated", "service_role"]) {
      expect(
        await call("select has_table_privilege($1,'public.admin_trash','select') result", [role]),
      ).toBe(false);
      expect(
        await call(
          "select has_table_privilege($1,'public.admin_trash_empty_confirmations','select') result",
          [role],
        ),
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
    expect(
      await call(
        "select relrowsecurity result from pg_class where oid='public.admin_trash_empty_confirmations'::regclass",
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

  type EmptyConfirmation = {
    confirmationId: string | null;
    itemIds: string[];
    itemCount: number;
    totalEligible: number;
    hasMore: boolean;
    expiresAt: string | null;
  };
  type EmptyResult = {
    alreadyCommitted: boolean;
    confirmationId: string;
    purgedIds: string[];
    keptPaths: string[];
    purged: { trashId: string; trashPaths: string[]; keptPaths: string[] }[];
  };

  async function seedSyntheticTrash(
    count: number,
    prefix: string,
    offsetMinutes = 0,
  ): Promise<string[]> {
    const { rows } = await db.query(
      `insert into public.admin_trash
         (kind, root_id, label, actor, reason, deleted_at, expires_at, snapshot, survivors, audit_rows)
       select
         'message',
         $2 || '-' || g::text,
         $2 || ' ' || g::text,
         'fixture',
         'Synthetic trash item for confirmation testing',
         clock_timestamp() + ($3 * interval '1 minute') + (g * interval '1 millisecond'),
         clock_timestamp() + interval '7 days',
         '{"schema":1,"rows":[]}'::jsonb,
         '[]'::jsonb,
         '[]'::jsonb
       from generate_series(1, $1) g
       returning id`,
      [count, prefix, offsetMinutes],
    );
    return (rows as { id: string }[]).map((row) => row.id);
  }

  it("binds Empty Trash to an exact confirmed snapshot, caps at 200, rejects mutations/leases/foreign actors, and replays idempotently", async () => {
    await db.exec("begin");
    try {
      await db.exec(
        "delete from public.admin_trash; delete from public.admin_trash_empty_confirmations;",
      );
      const emptyPrep = await call<EmptyConfirmation>(
        "select public.admin_trash_prepare_empty('admin-a') result",
      );
      expect(emptyPrep).toEqual({
        confirmationId: null,
        itemIds: [],
        itemCount: 0,
        totalEligible: 0,
        hasMore: false,
        expiresAt: null,
      });

      // 201 eligible items: batch capped at 200, #201 stays untouched.
      const seeded201 = await seedSyntheticTrash(201, "batch201");
      const prep201 = await call<EmptyConfirmation>(
        "select public.admin_trash_prepare_empty('admin-a') result",
      );
      expect(prep201.confirmationId).toEqual(expect.any(String));
      expect(prep201.itemCount).toBe(200);
      expect(prep201.totalEligible).toBe(201);
      expect(prep201.hasMore).toBe(true);
      expect(prep201.itemIds).toHaveLength(200);
      const untouchedId = seeded201.find((candidate) => !prep201.itemIds.includes(candidate))!;
      expect(untouchedId).toBeDefined();

      // New arrival after preview survives untouched.
      const [arrivedId] = await seedSyntheticTrash(1, "arrived-after-prep", 5);

      // Foreign actor fails closed without mutating Trash.
      await db.exec("savepoint sp_foreign");
      await expect(
        call("select public.admin_trash_empty_confirmed($1,'admin-b') result", [
          prep201.confirmationId,
        ]),
      ).rejects.toMatchObject({ code: "PT409", message: /another administrator/ });
      await db.exec("rollback to savepoint sp_foreign");
      expect(
        await call("select count(*)::int result from public.admin_trash where status='purging'"),
      ).toBe(0);

      // Owner submits: transitions ONLY the 200 confirmed items.
      const firstCommit = await call<EmptyResult>(
        "select public.admin_trash_empty_confirmed($1,'admin-a') result",
        [prep201.confirmationId],
      );
      expect(firstCommit.alreadyCommitted).toBe(false);
      expect(firstCommit.purgedIds).toEqual(prep201.itemIds);
      expect(firstCommit.purged).toHaveLength(200);
      expect(
        await call("select status result from public.admin_trash where id=$1", [untouchedId]),
      ).toBe("trashed");
      expect(
        await call("select status result from public.admin_trash where id=$1", [arrivedId]),
      ).toBe("trashed");

      // Mark 199 purged, leave 1 still purging; add another new arrival; duplicate submit resumes ONLY that 1.
      const resumedId = prep201.itemIds[0]!;
      await call("select public.admin_trash_mark_purged($1::uuid[]) result", [
        prep201.itemIds.slice(1),
      ]);
      const [arrivedAfterCommit] = await seedSyntheticTrash(1, "arrived-after-commit", 10);

      const secondCommit = await call<EmptyResult>(
        "select public.admin_trash_empty_confirmed($1,'admin-a') result",
        [prep201.confirmationId],
      );
      expect(secondCommit.alreadyCommitted).toBe(true);
      expect(secondCommit.purgedIds).toEqual(prep201.itemIds);
      expect(secondCommit.purged.map((row) => row.trashId)).toEqual([resumedId]);
      expect(
        await call("select status result from public.admin_trash where id=$1", [
          arrivedAfterCommit,
        ]),
      ).toBe("trashed");

      // Mark last item purged -> third submit returns identical receipt with empty pending purged list.
      await call("select public.admin_trash_mark_purged(array[$1]::uuid[]) result", [resumedId]);
      const thirdCommit = await call<EmptyResult>(
        "select public.admin_trash_empty_confirmed($1,'admin-a') result",
        [prep201.confirmationId],
      );
      expect(thirdCommit).toEqual({
        alreadyCommitted: true,
        confirmationId: prep201.confirmationId,
        purgedIds: prep201.itemIds,
        keptPaths: [],
        purged: [],
      });

      // Restore + arrival swap (same count!) fails closed with zero transitions.
      await db.exec("delete from public.admin_trash;");
      const [swapA] = await seedSyntheticTrash(2, "swap");
      const prepSwap = await call<EmptyConfirmation>(
        "select public.admin_trash_prepare_empty('admin-a') result",
      );
      await db.query("update public.admin_trash set status='restored' where id=$1", [swapA]);
      await seedSyntheticTrash(1, "swap-new", 5);
      await db.exec("savepoint sp_swap");
      await expect(
        call("select public.admin_trash_empty_confirmed($1,'admin-a') result", [
          prepSwap.confirmationId,
        ]),
      ).rejects.toMatchObject({ code: "PT409", message: /Trash changed/ });
      await db.exec("rollback to savepoint sp_swap");
      expect(
        await call("select count(*)::int result from public.admin_trash where status='purging'"),
      ).toBe(0);

      // Active lease on a confirmed item fails closed with zero transitions.
      await db.exec("delete from public.admin_trash;");
      const [leasedA] = await seedSyntheticTrash(2, "lease");
      const prepLease = await call<EmptyConfirmation>(
        "select public.admin_trash_prepare_empty('admin-a') result",
      );
      await db.query(
        "update public.admin_trash set storage_lease=gen_random_uuid(), storage_lease_until=clock_timestamp()+interval '2 minutes' where id=$1",
        [leasedA],
      );
      await db.exec("savepoint sp_lease");
      await expect(
        call("select public.admin_trash_empty_confirmed($1,'admin-a') result", [
          prepLease.confirmationId,
        ]),
      ).rejects.toMatchObject({ code: "PT409", message: /still being processed/ });
      await db.exec("rollback to savepoint sp_lease");
      expect(
        await call("select count(*)::int result from public.admin_trash where status='purging'"),
      ).toBe(0);

      // Expired confirmation fails closed with zero transitions.
      await db.exec("delete from public.admin_trash;");
      await seedSyntheticTrash(2, "expired-conf");
      const prepExpired = await call<EmptyConfirmation>(
        "select public.admin_trash_prepare_empty('admin-a') result",
      );
      await db.query(
        "update public.admin_trash_empty_confirmations set expires_at=clock_timestamp()-interval '1 second' where id=$1",
        [prepExpired.confirmationId],
      );
      await db.exec("savepoint sp_expired");
      await expect(
        call("select public.admin_trash_empty_confirmed($1,'admin-a') result", [
          prepExpired.confirmationId,
        ]),
      ).rejects.toMatchObject({ code: "PT409", message: /expired/ });
      await db.exec("rollback to savepoint sp_expired");
      expect(
        await call("select count(*)::int result from public.admin_trash where status='purging'"),
      ).toBe(0);

      // Confirmation timing invariant: wall-clock cutoff is sampled strictly AFTER advisory, confirmation,
      // and row locks, immediately before expiry validation and the first irreversible transition.
      const emptyFnDef = await call<string>(
        "select pg_get_functiondef('public.admin_trash_empty_confirmed(uuid,text)'::regprocedure) result",
      );
      const declareSection = emptyFnDef.slice(0, emptyFnDef.indexOf("begin"));
      expect(declareSection).not.toMatch(/clock_timestamp/i);
      const lockRowIdx = emptyFnDef.indexOf(
        "where id = any(confirmed_ids)\n  order by id\n  for update",
      );
      const postLockCutoffIdx = emptyFnDef.indexOf(
        "cutoff := pg_catalog.clock_timestamp();",
        lockRowIdx,
      );
      const expiryCheckIdx = emptyFnDef.indexOf("if confirmation.expires_at <= cutoff then");
      const firstPurgeIdx = emptyFnDef.indexOf("set status = 'purging'");
      expect(lockRowIdx).toBeGreaterThan(0);
      expect(postLockCutoffIdx).toBeGreaterThan(lockRowIdx);
      expect(expiryCheckIdx).toBeGreaterThan(postLockCutoffIdx);
      expect(firstPurgeIdx).toBeGreaterThan(expiryCheckIdx);

      // Already-committed replay remains separate from expiry validation: a committed confirmation
      // still replays cleanly even after its original expires_at window has elapsed.
      await db.exec("delete from public.admin_trash;");
      const [replayA, replayB] = await seedSyntheticTrash(2, "post-expiry-replay");
      const prepPostExpiryReplay = await call<EmptyConfirmation>(
        "select public.admin_trash_prepare_empty('admin-a') result",
      );
      const postExpiryFirstCommit = await call<{
        alreadyCommitted: boolean;
        purgedIds: string[];
      }>("select public.admin_trash_empty_confirmed($1,'admin-a') result", [
        prepPostExpiryReplay.confirmationId,
      ]);
      expect(postExpiryFirstCommit.alreadyCommitted).toBe(false);
      expect(new Set(postExpiryFirstCommit.purgedIds)).toEqual(new Set([replayA, replayB]));
      await db.query(
        "update public.admin_trash_empty_confirmations set expires_at=clock_timestamp()-interval '1 hour' where id=$1",
        [prepPostExpiryReplay.confirmationId],
      );
      const expiredReplay = await call<{
        alreadyCommitted: boolean;
        purgedIds: string[];
      }>("select public.admin_trash_empty_confirmed($1,'admin-a') result", [
        prepPostExpiryReplay.confirmationId,
      ]);
      expect(expiredReplay.alreadyCommitted).toBe(true);
      expect(expiredReplay.purgedIds).toEqual(postExpiryFirstCommit.purgedIds);
    } finally {
      await db.exec("rollback");
    }
  });

  it("holds exact-set confirmation invariants across the full 72-combination state matrix", async () => {
    const baseSizes = [1, 50, 199, 200, 201, 250] as const;
    const arrivals = [0, 1, 5] as const;
    const restoredFlags = [false, true] as const;
    const leasedFlags = [false, true] as const;

    await db.exec("begin");
    try {
      await db.exec(
        "delete from public.admin_trash; delete from public.admin_trash_empty_confirmations;",
      );
      let checked = 0;
      for (const base of baseSizes) {
        await db.exec("savepoint sp_base");
        await seedSyntheticTrash(base, `m-${base}`);
        const prep = await call<EmptyConfirmation>(
          "select public.admin_trash_prepare_empty('admin-matrix') result",
        );
        const expectedBatch = Math.min(base, 200);
        expect(prep.itemCount).toBe(expectedBatch);
        expect(prep.totalEligible).toBe(base);
        expect(prep.hasMore).toBe(base > 200);

        for (const arrived of arrivals) {
          for (const restored of restoredFlags) {
            for (const leased of leasedFlags) {
              await db.exec("savepoint sp_case");
              checked += 1;
              if (arrived > 0) await seedSyntheticTrash(arrived, `arr-${checked}`, 5);
              if (restored) {
                await db.query("update public.admin_trash set status='restored' where id=$1", [
                  prep.itemIds[0],
                ]);
              }
              if (leased) {
                const target = prep.itemIds[prep.itemIds.length - 1];
                await db.query(
                  "update public.admin_trash set storage_lease=gen_random_uuid(), storage_lease_until=clock_timestamp()+interval '2 minutes' where id=$1",
                  [target],
                );
              }
              if (restored || leased) {
                await db.exec("savepoint sp_submit");
                await expect(
                  call("select public.admin_trash_empty_confirmed($1,'admin-matrix') result", [
                    prep.confirmationId,
                  ]),
                ).rejects.toMatchObject({ code: "PT409" });
                await db.exec("rollback to savepoint sp_submit");
                expect(
                  await call(
                    "select count(*)::int result from public.admin_trash where status='purging'",
                  ),
                ).toBe(0);
              } else {
                const committed = await call<EmptyResult>(
                  "select public.admin_trash_empty_confirmed($1,'admin-matrix') result",
                  [prep.confirmationId],
                );
                expect(committed.purgedIds).toEqual(prep.itemIds);
                expect(
                  await call(
                    "select count(*)::int result from public.admin_trash where status='purging'",
                  ),
                ).toBe(expectedBatch);
                expect(
                  await call(
                    "select count(*)::int result from public.admin_trash where status='trashed'",
                  ),
                ).toBe(arrived + Math.max(0, base - 200));
              }
              await db.exec("rollback to savepoint sp_case");
            }
          }
        }
        await db.exec("rollback to savepoint sp_base");
      }
      expect(checked).toBe(72);
    } finally {
      await db.exec("rollback");
    }
  }, 30_000);

  it("preserves safety invariants across all 720 event orderings of confirmation and concurrent actions", async () => {
    const events = [
      "firstSubmit",
      "duplicateSubmit",
      "newArrival",
      "restoreOne",
      "acquireLease",
      "foreignSubmit",
    ] as const;
    type EventName = (typeof events)[number];

    function permutations<T>(items: readonly T[]): T[][] {
      if (items.length <= 1) return [[...items]];
      const out: T[][] = [];
      for (let i = 0; i < items.length; i++) {
        const rest = [...items.slice(0, i), ...items.slice(i + 1)];
        for (const tail of permutations(rest)) out.push([items[i]!, ...tail]);
      }
      return out;
    }

    const allOrderings = permutations(events);
    expect(allOrderings).toHaveLength(720);

    await db.exec("begin");
    try {
      await db.exec(
        "delete from public.admin_trash; delete from public.admin_trash_empty_confirmations;",
      );
      const [targetA, targetB] = await seedSyntheticTrash(2, "perm");
      const prep = await call<EmptyConfirmation>(
        "select public.admin_trash_prepare_empty('admin-perm') result",
      );
      expect(prep.itemIds).toHaveLength(2);

      for (const ordering of allOrderings) {
        await db.exec("savepoint sp_perm");
        let committedReceipt: string[] | null = null;
        let restoredBeforeCommit = false;
        let leased = false;
        let arrivedId: string | null = null;

        for (const step of ordering as EventName[]) {
          if (step === "foreignSubmit") {
            await db.exec("savepoint sp_op");
            await expect(
              call("select public.admin_trash_empty_confirmed($1,'admin-other') result", [
                prep.confirmationId,
              ]),
            ).rejects.toMatchObject({ code: "PT409" });
            await db.exec("rollback to savepoint sp_op");
          } else if (step === "newArrival") {
            const [created] = await seedSyntheticTrash(1, "perm-arrived", 5);
            arrivedId = created!;
          } else if (step === "restoreOne") {
            if (committedReceipt === null) {
              await db.query("update public.admin_trash set status='restored' where id=$1", [
                targetA,
              ]);
              restoredBeforeCommit = true;
            } else {
              // Once committed (purging), restore must reject with PT409.
              await db.exec("savepoint sp_op");
              await expect(restore(targetA!)).rejects.toMatchObject({ code: "PT409" });
              await db.exec("rollback to savepoint sp_op");
            }
          } else if (step === "acquireLease") {
            await db.query(
              "update public.admin_trash set storage_lease=gen_random_uuid(), storage_lease_until=clock_timestamp()+interval '2 minutes' where id=$1",
              [targetB],
            );
            leased = true;
          } else {
            // firstSubmit or duplicateSubmit
            if (committedReceipt === null) {
              if (restoredBeforeCommit || leased) {
                await db.exec("savepoint sp_op");
                await expect(
                  call("select public.admin_trash_empty_confirmed($1,'admin-perm') result", [
                    prep.confirmationId,
                  ]),
                ).rejects.toMatchObject({ code: "PT409" });
                await db.exec("rollback to savepoint sp_op");
              } else {
                const res = await call<EmptyResult>(
                  "select public.admin_trash_empty_confirmed($1,'admin-perm') result",
                  [prep.confirmationId],
                );
                expect(res.alreadyCommitted).toBe(false);
                expect(res.purgedIds).toEqual(prep.itemIds);
                committedReceipt = res.purgedIds;
              }
            } else if (leased) {
              await db.exec("savepoint sp_op");
              await expect(
                call("select public.admin_trash_empty_confirmed($1,'admin-perm') result", [
                  prep.confirmationId,
                ]),
              ).rejects.toMatchObject({ code: "PT409" });
              await db.exec("rollback to savepoint sp_op");
            } else {
              const res = await call<EmptyResult>(
                "select public.admin_trash_empty_confirmed($1,'admin-perm') result",
                [prep.confirmationId],
              );
              expect(res.alreadyCommitted).toBe(true);
              expect(res.purgedIds).toEqual(committedReceipt);
            }
          }
        }

        // Arrived item is NEVER touched in any of the 720 orderings.
        expect(
          await call("select status result from public.admin_trash where id=$1", [arrivedId]),
        ).toBe("trashed");
        // Confirmed rows are purging iff a submit succeeded before conflict/lease.
        expect(
          await call("select count(*)::int result from public.admin_trash where status='purging'"),
        ).toBe(committedReceipt ? 2 : 0);

        await db.exec("rollback to savepoint sp_perm");
      }
    } finally {
      await db.exec("rollback");
    }
  }, 60_000);

  it("retains shared attachment bytes across manual purge, auto-expiry, multi-hop transfer, eventual cleanup, and competing restore/lease races", async () => {
    await headers();
    await db.exec("begin");
    try {
      // 1. Staggered manual purge & restore: donor -> sibling preserves source_trash_id.
      const path1 = "events/20000000-0000-4000-8000-000000000001.jpg";
      const url1 = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${path1}`;
      await db.query(
        `insert into public.projects(id, term_id, council_id, slug, name, status, details)
         select id,'trash-test','fte-ssc',id,id,'Ongoing',jsonb_build_object('photos',jsonb_build_array($1::text))
         from unnest(array['ret-sib','ret-donor']) id`,
        [url1],
      );
      const sib = await removeProject("ret-sib");
      const donor = await removeProject("ret-donor");
      const donorTrashPath = `${donor.trashId}/admin-public-media/${path1}`;
      expect((await item(sib.trashId)).objects).toEqual([]);
      expect((await item(donor.trashId)).objects).toHaveLength(1);

      // Make donor older (expires sooner) and sibling younger.
      await db.query(
        "update public.admin_trash set expires_at=clock_timestamp()+interval '1 day' where id=$1",
        [donor.trashId],
      );
      await db.query(
        "update public.admin_trash set expires_at=clock_timestamp()+interval '6 days' where id=$1",
        [sib.trashId],
      );

      // Manual purge of donor transfers manifest entry to sibling without deleting bytes.
      expect(await call("select public.admin_trash_purge($1) result", [donor.trashId])).toEqual({
        purged: [{ trashId: donor.trashId, trashPaths: [], keptPaths: [donorTrashPath] }],
      });
      await call("select public.admin_trash_mark_purged(array[$1]::uuid[]) result", [
        donor.trashId,
      ]);
      expect((await item(sib.trashId)).objects).toEqual([
        {
          bucket: "admin-public-media",
          path: path1,
          trash_path: donorTrashPath,
          state: "pending",
          source_trash_id: donor.trashId,
        },
      ]);
      // Restoring sibling recovers object pointing to donor's original trash key!
      expect(await restore(sib.trashId)).toMatchObject({
        trashId: sib.trashId,
        objects: [
          {
            bucket: "admin-public-media",
            path: path1,
            trash_path: donorTrashPath,
            source_trash_id: donor.trashId,
            state: "return_pending",
          },
        ],
      });

      // 2. Auto-expiry + multi-hop A -> B -> C + eventual cleanup when all gone.
      const path2 = "events/20000000-0000-4000-8000-000000000002.jpg";
      const url2 = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${path2}`;
      await db.query(
        `insert into public.projects(id, term_id, council_id, slug, name, status, details)
         select id,'trash-test','fte-ssc',id,id,'Ongoing',jsonb_build_object('photos',jsonb_build_array($1::text))
         from unnest(array['hop-c','hop-b','hop-a']) id`,
        [url2],
      );
      const hopC = await removeProject("hop-c");
      const hopB = await removeProject("hop-b");
      const hopA = await removeProject("hop-a"); // holds the object initially
      const hopATrashPath = `${hopA.trashId}/admin-public-media/${path2}`;

      // Order expiries: A expired, B expires in 5d, C expires in 3d -> A transfers to B (longest expiry).
      await db.query(
        "update public.admin_trash set expires_at=clock_timestamp()-interval '1 hour' where id=$1",
        [hopA.trashId],
      );
      await db.query(
        "update public.admin_trash set expires_at=clock_timestamp()+interval '5 days' where id=$1",
        [hopB.trashId],
      );
      await db.query(
        "update public.admin_trash set expires_at=clock_timestamp()+interval '3 days' where id=$1",
        [hopC.trashId],
      );

      const auto1 = await call<{
        purged: { trashId: string; trashPaths: string[]; keptPaths: string[] }[];
      }>("select public.admin_trash_purge() result");
      expect(auto1.purged).toContainEqual({
        trashId: hopA.trashId,
        trashPaths: [],
        keptPaths: [hopATrashPath],
      });
      await call("select public.admin_trash_mark_purged(array[$1]::uuid[]) result", [hopA.trashId]);

      // Now purge B manually -> transfers to C, preserving original source_trash_id = hopA!
      expect(await call("select public.admin_trash_purge($1) result", [hopB.trashId])).toEqual({
        purged: [{ trashId: hopB.trashId, trashPaths: [], keptPaths: [hopATrashPath] }],
      });
      await call("select public.admin_trash_mark_purged(array[$1]::uuid[]) result", [hopB.trashId]);
      expect((await item(hopC.trashId)).objects).toEqual([
        {
          bucket: "admin-public-media",
          path: path2,
          trash_path: hopATrashPath,
          state: "pending",
          source_trash_id: hopA.trashId,
        },
      ]);

      // Eventual cleanup: once C also expires, no sibling remains -> returns hopA's trashPath for deletion!
      await db.query(
        "update public.admin_trash set expires_at=clock_timestamp()-interval '1 hour' where id=$1",
        [hopC.trashId],
      );
      const auto2 = await call<{
        purged: { trashId: string; trashPaths: string[]; keptPaths: string[] }[];
      }>("select public.admin_trash_purge() result");
      expect(auto2.purged).toContainEqual({
        trashId: hopC.trashId,
        trashPaths: [hopATrashPath],
        keptPaths: [],
      });
      await call("select public.admin_trash_mark_purged(array[$1]::uuid[]) result", [hopC.trashId]);

      // 3. Competing restore while donor is purging (unleased vs leased).
      const path3 = "events/20000000-0000-4000-8000-000000000003.jpg";
      const url3 = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${path3}`;
      await db.query(
        `insert into public.projects(id, term_id, council_id, slug, name, status, details)
         select id,'trash-test','fte-ssc',id,id,'Ongoing',jsonb_build_object('photos',jsonb_build_array($1::text))
         from unnest(array['race-sib','race-donor']) id`,
        [url3],
      );
      const raceSib = await removeProject("race-sib");
      const raceDonor = await removeProject("race-donor");
      const raceTrashPath = `${raceDonor.trashId}/admin-public-media/${path3}`;

      // Simulate donor already in purging state AND leased -> sibling restore fails closed PT409!
      await db.query(
        "update public.admin_trash set status='purging', storage_lease=gen_random_uuid(), storage_lease_until=clock_timestamp()+interval '2 minutes' where id=$1",
        [raceDonor.trashId],
      );
      await db.exec("savepoint sp_leased_restore");
      await expect(restore(raceSib.trashId)).rejects.toMatchObject({
        code: "PT409",
        message: /still moving/,
      });
      await db.exec("rollback to savepoint sp_leased_restore");

      // Release lease on purging donor -> sibling restore reclaims object from purging donor!
      await db.query(
        "update public.admin_trash set storage_lease=null, storage_lease_until=null where id=$1",
        [raceDonor.trashId],
      );
      expect(await restore(raceSib.trashId)).toMatchObject({
        objects: [
          {
            bucket: "admin-public-media",
            path: path3,
            trash_path: raceTrashPath,
            source_trash_id: raceDonor.trashId,
            state: "return_pending",
          },
        ],
      });
      const donorClaim = await call<{ objects: unknown[]; lease: string }>(
        "select public.admin_trash_claim_storage($1,'purging') result",
        [raceDonor.trashId],
      );
      expect(donorClaim.objects).toEqual([]);
      await call("select public.admin_trash_object_state($1,'[]',$2) result", [
        raceDonor.trashId,
        donorClaim.lease,
      ]);
      await call("select public.admin_trash_mark_purged(array[$1]::uuid[]) result", [
        raceDonor.trashId,
      ]);

      // 4. Competing purge while sibling is leased: interactive fails PT409; auto-expiry defers safely.
      const path4 = "events/20000000-0000-4000-8000-000000000004.jpg";
      const url4 = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${path4}`;
      await db.query(
        `insert into public.projects(id, term_id, council_id, slug, name, status, details)
         select id,'trash-test','fte-ssc',id,id,'Ongoing',jsonb_build_object('photos',jsonb_build_array($1::text))
         from unnest(array['lease-sib','lease-donor']) id`,
        [url4],
      );
      const leaseSib = await removeProject("lease-sib");
      const leaseDonor = await removeProject("lease-donor");
      await db.query(
        "update public.admin_trash set storage_lease=gen_random_uuid(), storage_lease_until=clock_timestamp()+interval '2 minutes' where id=$1",
        [leaseSib.trashId],
      );
      await db.exec("savepoint sp_leased_purge");
      await expect(
        call("select public.admin_trash_purge($1) result", [leaseDonor.trashId]),
      ).rejects.toMatchObject({ code: "PT409", message: /shared file/ });
      await db.exec("rollback to savepoint sp_leased_purge");

      // Expire leaseDonor -> automated expiry defers without deleting bytes!
      await db.query(
        "update public.admin_trash set expires_at=clock_timestamp()-interval '1 hour' where id=$1",
        [leaseDonor.trashId],
      );
      const deferredAuto = await call<{ purged: { trashId: string }[] }>(
        "select public.admin_trash_purge() result",
      );
      expect(deferredAuto.purged.some((row) => row.trashId === leaseDonor.trashId)).toBe(false);
      expect((await item(leaseDonor.trashId)).objects).toHaveLength(1);

      // Once sibling lease ends, auto-expiry transfers cleanly!
      await db.query(
        "update public.admin_trash set storage_lease=null, storage_lease_until=null where id=$1",
        [leaseSib.trashId],
      );
      const completedAuto = await call<{
        purged: { trashId: string; trashPaths: string[]; keptPaths: string[] }[];
      }>("select public.admin_trash_purge() result");
      expect(completedAuto.purged).toContainEqual({
        trashId: leaseDonor.trashId,
        trashPaths: [],
        keptPaths: [`${leaseDonor.trashId}/admin-public-media/${path4}`],
      });
      await call("select public.admin_trash_mark_purged(array[$1]::uuid[]) result", [
        leaseDonor.trashId,
      ]);

      // 5. Different storage_origin does NOT falsely match!
      const path5 = "events/20000000-0000-4000-8000-000000000005.jpg";
      const otherOrigin = "https://other-tenant.supabase.co";
      const url5A = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${path5}`;
      const url5B = `${otherOrigin}/storage/v1/object/public/admin-public-media/${path5}`;
      await db.query(
        `insert into public.projects(id, term_id, council_id, slug, name, status, details)
         values ('orig-b','trash-test','fte-ssc','orig-b','orig-b','Ongoing',jsonb_build_object('photos',jsonb_build_array($1::text))),
                ('orig-a','trash-test','fte-ssc','orig-a','orig-a','Ongoing',jsonb_build_object('photos',jsonb_build_array($2::text)))`,
        [url5B, url5A],
      );
      await call("select set_config('request.headers',$1,false) result", [
        JSON.stringify({
          "x-admin-actor": "fixture",
          "x-admin-reason-b64": Buffer.from("Fixture deletion reason").toString("base64"),
          "x-admin-storage-origin": otherOrigin,
        }),
      ]);
      const origB = await removeProject("orig-b");
      await headers();
      const origA = await removeProject("orig-a");
      expect(await call("select public.admin_trash_purge($1) result", [origA.trashId])).toEqual({
        purged: [
          {
            trashId: origA.trashId,
            trashPaths: [`${origA.trashId}/admin-public-media/${path5}`],
            keptPaths: [],
          },
        ],
      });
      expect((await item(origB.trashId)).objects).toHaveLength(1);

      // 6. Honest restore reporting: restored row referencing attachment absent from manifest returns verifyObjects.
      const path6 = "events/20000000-0000-4000-8000-000000000006.jpg";
      const url6 = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${path6}`;
      await db.query(
        `insert into public.projects(id, term_id, council_id, slug, name, status, details)
         select id,'trash-test','fte-ssc',id,id,'Ongoing',jsonb_build_object('photos',jsonb_build_array($1::text))
         from unnest(array['verify-trashed','verify-live']) id`,
        [url6],
      );
      const verifyTrashed = await removeProject("verify-trashed");
      expect((await item(verifyTrashed.trashId)).objects).toEqual([]);
      const verifyRestore = await call<{
        trashId: string;
        objects: unknown[];
        verifyObjects?: { bucket: string; path: string }[];
      }>("select public.admin_trash_restore($1,'fixture') result", [verifyTrashed.trashId]);
      expect(verifyRestore.objects).toEqual([]);
      expect(verifyRestore.verifyObjects).toEqual([{ bucket: "admin-public-media", path: path6 }]);

      // 7. Cross-kind restore verification: legacy_document with project survivor media and payment_submission qrUrl.
      const legPhoto = "events/20000000-0000-4000-8000-000000000007.jpg";
      const legDoc = "20000000-0000-4000-8000-000000000008.pdf";
      const legPhotoUrl = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${legPhoto}`;
      await db.exec(`
        update public.academic_terms set is_current = false where is_current;
        insert into public.academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on,publication_status,is_current)
        values ('leg-verify-term','fte-ssc','leg-verify-term','2026-2027','First Semester','2026-08-01','2026-12-31','published',true);
        insert into public.finance_documents(id,council_id,term_id,title,file_path)
        values ('leg-verify-doc','fte-ssc','leg-verify-term','Legacy verify','/documents/leg-verify.pdf');
      `);
      await db.query(
        `insert into public.projects(id,council_id,term_id,slug,name,status,details)
         values ('leg-verify-proj','fte-ssc','leg-verify-term','leg-verify-proj','Legacy verify proj','Ongoing',
           jsonb_build_object(
             'photos', jsonb_build_array($1::text),
             'documents', jsonb_build_array(
               jsonb_build_object('id','leg-verify-doc','url','/documents/leg-verify.pdf'),
               jsonb_build_object('id','other-upload','filePath',$2::text)
             )
           ))`,
        [legPhotoUrl, `council-documents/${legDoc}`],
      );
      const legDel = await call<Deletion & { status: string }>(
        "select public.admin_delete_legacy_document('finances','leg-verify-term','leg-verify-doc','Legacy verify') result",
      );
      expect(legDel).toMatchObject({ status: "deleted", trashId: expect.any(String) });
      const legRestore = await call<{
        objects: unknown[];
        verifyObjects?: { bucket: string; path: string }[];
      }>("select public.admin_trash_restore($1,'fixture') result", [legDel.trashId]);
      expect(legRestore.objects).toEqual([]);
      expect(legRestore.verifyObjects).toEqual([
        { bucket: "admin-public-media", path: legPhoto },
        { bucket: "council-documents", path: legDoc },
      ]);

      const payId = randomUUID();
      const subId = randomUUID();
      const qrPath = "payments/20000000-0000-4000-8000-000000000009.png";
      const qrUrl = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${qrPath}`;
      await call("select public.council_payment_save_payable($1,0,'fixture') result", [
        { id: payId, title: "QR Payable", slug: payId, version: 1 },
      ]);
      await db.query(
        `insert into public.council_payment_submissions
          (id,payable_id,reference,student_id,method_key,transaction_reference,quantity,total_cents,payment_status,version,data)
          values ($1,$2,$3,$3,'gcash',$3,1,500,'pending',1,jsonb_build_object('audit','[]'::jsonb,'method',jsonb_build_object('qrUrl',$4::text)))`,
        [subId, payId, `PAY-${subId}`, qrUrl],
      );
      const subDel = await call<Deletion>(
        "select public.admin_hard_delete_stage2('payment_submission',$1,1,$2,'fixture','Fixture deletion reason') result",
        [subId, `PAY-${subId}`],
      );
      const subRestore = await call<{
        objects: unknown[];
        verifyObjects?: { bucket: string; path: string }[];
      }>("select public.admin_trash_restore($1,'fixture') result", [subDel.trashId]);
      expect(subRestore.objects).toEqual([]);
      expect(subRestore.verifyObjects).toEqual([{ bucket: "admin-public-media", path: qrPath }]);

      // 8. Confirmed Empty Trash transfers shared attachment to a sibling outside the confirmed batch,
      //    and admin_trash_claim_storage returns null when a purging donor's only restorable sibling is leased.
      const path8 = "events/20000000-0000-4000-8000-000000000010.jpg";
      const url8 = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${path8}`;
      await db.query(
        `insert into public.projects(id, term_id, council_id, slug, name, status, details)
         select id,'trash-test','fte-ssc',id,id,'Ongoing',jsonb_build_object('photos',jsonb_build_array($1::text))
         from unnest(array['batch-sib','batch-donor']) id`,
        [url8],
      );
      const batchSib = await removeProject("batch-sib");
      const batchDonor = await removeProject("batch-donor");
      // Make batchDonor the newest item so limit=1 confirms ONLY batchDonor while batchSib stays outside the batch.
      await db.query(
        "update public.admin_trash set deleted_at=clock_timestamp()+interval '1 minute' where id=$1",
        [batchDonor.trashId],
      );
      const batchPrep = await call<{ confirmationId: string; itemIds: string[] }>(
        "select public.admin_trash_prepare_empty('fixture',1) result",
      );
      expect(batchPrep.itemIds).toEqual([batchDonor.trashId]);
      const batchEmpty = await call<{
        purged: { trashId: string; trashPaths: string[]; keptPaths: string[] }[];
        keptPaths: string[];
      }>("select public.admin_trash_empty_confirmed($1,'fixture') result", [
        batchPrep.confirmationId,
      ]);
      expect(batchEmpty.purged).toEqual([
        {
          trashId: batchDonor.trashId,
          trashPaths: [],
          keptPaths: [`${batchDonor.trashId}/admin-public-media/${path8}`],
        },
      ]);
      expect((await item(batchSib.trashId)).objects).toEqual([
        {
          bucket: "admin-public-media",
          path: path8,
          trash_path: `${batchDonor.trashId}/admin-public-media/${path8}`,
          source_trash_id: batchDonor.trashId,
          state: "pending",
        },
      ]);

      // Defense-in-depth: claim_storage on a purging row returns null when its only restorable sibling is leased.
      const path9 = "events/20000000-0000-4000-8000-000000000011.jpg";
      const url9 = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${path9}`;
      await db.query(
        `insert into public.projects(id, term_id, council_id, slug, name, status, details)
         select id,'trash-test','fte-ssc',id,id,'Ongoing',jsonb_build_object('photos',jsonb_build_array($1::text))
         from unnest(array['claim-sib','claim-donor']) id`,
        [url9],
      );
      const claimSib = await removeProject("claim-sib");
      const claimDonor = await removeProject("claim-donor");
      await db.query("update public.admin_trash set status='purging' where id=$1", [
        claimDonor.trashId,
      ]);
      await db.query(
        "update public.admin_trash set storage_lease=gen_random_uuid(), storage_lease_until=clock_timestamp()+interval '2 minutes' where id=$1",
        [claimSib.trashId],
      );
      expect(
        await call("select public.admin_trash_claim_storage($1,'purging') result", [
          claimDonor.trashId,
        ]),
      ).toBeNull();

      // 9. Stale-manifest restore & duplicate-moved non-orphan invariants in retain_shared_objects:
      //    (a) Recipient carrying a stale 'missing' manifest entry for a shared file receives donor's
      //        real 'moved' entry (replacing the stale entry) and restores cleanly with return_pending.
      const pathStale = "events/20000000-0000-4000-8000-000000000012.jpg";
      const urlStale = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${pathStale}`;
      await db.query(
        `insert into public.projects(id, term_id, council_id, slug, name, status, details)
         select id,'trash-test','fte-ssc',id,id,'Ongoing',jsonb_build_object('photos',jsonb_build_array($1::text))
         from unnest(array['stale-sib','stale-donor']) id`,
        [urlStale],
      );
      const staleSib = await removeProject("stale-sib");
      const staleDonor = await removeProject("stale-donor");
      // Seed stale 'missing' entry on staleSib and real 'moved' entry on staleDonor.
      await db.query(
        `update public.admin_trash
         set objects = jsonb_build_array(jsonb_build_object(
           'bucket','admin-public-media','path',$2::text,
           'trash_path',$1::text || '/admin-public-media/' || $2::text,'state','missing'))
         where id = $1`,
        [staleSib.trashId, pathStale],
      );
      await db.query(
        `update public.admin_trash
         set objects = jsonb_build_array(jsonb_build_object(
           'bucket','admin-public-media','path',$2::text,
           'trash_path',$1::text || '/admin-public-media/' || $2::text,'state','moved'))
         where id = $1`,
        [staleDonor.trashId, pathStale],
      );
      const stalePurge = await call<{
        purged: { trashId: string; trashPaths: string[]; keptPaths: string[] }[];
      }>("select public.admin_trash_purge($1, false) result", [staleDonor.trashId]);
      expect(stalePurge.purged).toEqual([
        {
          trashId: staleDonor.trashId,
          trashPaths: [],
          keptPaths: [`${staleDonor.trashId}/admin-public-media/${pathStale}`],
        },
      ]);
      expect((await item(staleSib.trashId)).objects).toEqual([
        {
          bucket: "admin-public-media",
          path: pathStale,
          trash_path: `${staleDonor.trashId}/admin-public-media/${pathStale}`,
          source_trash_id: staleDonor.trashId,
          state: "moved",
        },
      ]);
      const staleRestored = await call<{
        objects: { trash_path: string; state: string; source_trash_id?: string }[];
      }>("select public.admin_trash_restore($1,'fixture') result", [staleSib.trashId]);
      expect(staleRestored.objects).toEqual([
        expect.objectContaining({
          trash_path: `${staleDonor.trashId}/admin-public-media/${pathStale}`,
          source_trash_id: staleDonor.trashId,
          state: "return_pending",
        }),
      ]);

      //    (b) Sibling that already holds its own independent 'moved' copy at a different trash_path
      //        does NOT trigger a redundant transfer or orphan donor's separate trash_path.
      const pathDup = "events/20000000-0000-4000-8000-000000000013.jpg";
      const urlDup = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${pathDup}`;
      await db.query(
        `insert into public.projects(id, term_id, council_id, slug, name, status, details)
         select id,'trash-test','fte-ssc',id,id,'Ongoing',jsonb_build_object('photos',jsonb_build_array($1::text))
         from unnest(array['dup-sib','dup-donor']) id`,
        [urlDup],
      );
      const dupSib = await removeProject("dup-sib");
      const dupDonor = await removeProject("dup-donor");
      await db.query(
        `update public.admin_trash
         set objects = jsonb_build_array(jsonb_build_object(
           'bucket','admin-public-media','path',$2::text,
           'trash_path',$1::text || '/admin-public-media/' || $2::text,'state','moved'))
         where id = $1`,
        [dupSib.trashId, pathDup],
      );
      await db.query(
        `update public.admin_trash
         set objects = jsonb_build_array(jsonb_build_object(
           'bucket','admin-public-media','path',$2::text,
           'trash_path',$1::text || '/admin-public-media/' || $2::text,'state','moved'))
         where id = $1`,
        [dupDonor.trashId, pathDup],
      );
      const dupPurge = await call<{
        purged: { trashId: string; trashPaths: string[]; keptPaths: string[] }[];
      }>("select public.admin_trash_purge($1) result", [dupDonor.trashId]);
      expect(dupPurge.purged).toEqual([
        {
          trashId: dupDonor.trashId,
          trashPaths: [`${dupDonor.trashId}/admin-public-media/${pathDup}`],
          keptPaths: [],
        },
      ]);
      expect((await item(dupSib.trashId)).objects).toEqual([
        {
          bucket: "admin-public-media",
          path: pathDup,
          trash_path: `${dupSib.trashId}/admin-public-media/${pathDup}`,
          state: "moved",
        },
      ]);

      //    (c) Both donor and sibling have 'pending' manifests at different trash paths while bytes
      //        still live only at the live path: donor MUST transfer its pending entry to sibling
      //        (never treating two unmoved pending manifests as independent copies), and running
      //        actual purge + storage-double worker + restore preserves the live bytes.
      const pathPend = "events/20000000-0000-4000-8000-000000000014.jpg";
      const urlPend = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${pathPend}`;
      await db.query(
        `insert into public.projects(id, term_id, council_id, slug, name, status, details)
         select id,'trash-test','fte-ssc',id,id,'Ongoing',jsonb_build_object('photos',jsonb_build_array($1::text))
         from unnest(array['pend-sib','pend-donor']) id`,
        [urlPend],
      );
      const pendSib = await removeProject("pend-sib");
      const pendDonor = await removeProject("pend-donor");
      await db.query(
        `update public.admin_trash
         set objects = jsonb_build_array(jsonb_build_object(
           'bucket','admin-public-media','path',$2::text,
           'trash_path',$1::text || '/admin-public-media/' || $2::text,'state','pending'))
         where id = $1`,
        [pendSib.trashId, pathPend],
      );
      await db.query(
        `update public.admin_trash
         set objects = jsonb_build_array(jsonb_build_object(
           'bucket','admin-public-media','path',$2::text,
           'trash_path',$1::text || '/admin-public-media/' || $2::text,'state','pending'))
         where id = $1`,
        [pendDonor.trashId, pathPend],
      );

      // In-memory storage double starting with bytes ONLY at the live path (no trash copy yet).
      const liveStorage = new Map<string, string>([
        [`admin-public-media/${pathPend}`, "img-bytes"],
      ]);
      const trashStorage = new Map<string, string>();
      const runStorageWorker = async (
        trashId: string,
        status: "trashed" | "restored" | "purging",
      ) => {
        const claim = await call<{
          lease: string;
          objects: { bucket: string; path: string; trash_path: string; state: string }[];
        } | null>("select public.admin_trash_claim_storage($1,$2) result", [trashId, status]);
        if (!claim) return;
        const states: { trash_path: string; state: string }[] = [];
        for (const obj of claim.objects) {
          const liveKey = `${obj.bucket}/${obj.path}`;
          if (status === "restored" && obj.state === "return_pending") {
            if (trashStorage.has(obj.trash_path)) {
              liveStorage.set(liveKey, trashStorage.get(obj.trash_path)!);
              trashStorage.delete(obj.trash_path);
              states.push({ trash_path: obj.trash_path, state: "returned" });
            } else if (liveStorage.has(liveKey)) {
              states.push({ trash_path: obj.trash_path, state: "returned" });
            } else {
              states.push({ trash_path: obj.trash_path, state: "missing" });
            }
          } else if (status !== "restored" && obj.state === "pending") {
            if (liveStorage.has(liveKey)) {
              trashStorage.set(obj.trash_path, liveStorage.get(liveKey)!);
              liveStorage.delete(liveKey);
              states.push({ trash_path: obj.trash_path, state: "moved" });
            } else if (trashStorage.has(obj.trash_path)) {
              states.push({ trash_path: obj.trash_path, state: "moved" });
            } else {
              states.push({ trash_path: obj.trash_path, state: "missing" });
            }
          }
        }
        if (status === "purging") {
          for (const obj of claim.objects) {
            trashStorage.delete(obj.trash_path);
          }
        }
        await call("select public.admin_trash_object_state($1,$2,$3) result", [
          trashId,
          JSON.stringify(states),
          claim.lease,
        ]);
        if (status === "purging") {
          await call("select public.admin_trash_mark_purged(array[$1]::uuid[]) result", [trashId]);
        }
      };

      const pendPurge = await call<{
        purged: { trashId: string; trashPaths: string[]; keptPaths: string[] }[];
      }>("select public.admin_trash_purge($1) result", [pendDonor.trashId]);
      expect(pendPurge.purged).toEqual([
        {
          trashId: pendDonor.trashId,
          trashPaths: [],
          keptPaths: [`${pendDonor.trashId}/admin-public-media/${pathPend}`],
        },
      ]);
      // Run purging storage worker on donor: MUST NOT move or delete the shared bytes.
      await runStorageWorker(pendDonor.trashId, "purging");
      expect(liveStorage.get(`admin-public-media/${pathPend}`)).toBe("img-bytes");
      expect(trashStorage.size).toBe(0);
      expect((await item(pendSib.trashId)).objects).toEqual([
        {
          bucket: "admin-public-media",
          path: pathPend,
          trash_path: `${pendDonor.trashId}/admin-public-media/${pathPend}`,
          source_trash_id: pendDonor.trashId,
          state: "pending",
        },
      ]);
      // Move survivor's pending object to trash, then restore survivor -> bytes return intact to live!
      await runStorageWorker(pendSib.trashId, "trashed");
      expect(liveStorage.has(`admin-public-media/${pathPend}`)).toBe(false);
      expect(trashStorage.get(`${pendDonor.trashId}/admin-public-media/${pathPend}`)).toBe(
        "img-bytes",
      );
      await call("select public.admin_trash_restore($1,'fixture') result", [pendSib.trashId]);
      await runStorageWorker(pendSib.trashId, "restored");
      expect(liveStorage.get(`admin-public-media/${pathPend}`)).toBe("img-bytes");
      expect(trashStorage.size).toBe(0);
    } finally {
      await db.exec("rollback");
    }
  });

  it("transfers percent-encoded/query-variant shared public media on purge and normalizes verifyObjects on restore", async () => {
    await db.exec("begin");
    try {
      await headers();
      const path = `events/${randomUUID()}.jpg`;
      const canonicalUrl = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${path}`;
      const aliasUrl =
        `${mediaOrigin.replace("https://fixture.supabase.co", "https://:@FIXTURE.supabase.co:443")}` +
        `/storage/v1/object/public/admin%2Dpublic%2Dmedia/events/unused/%2e%2e/${path.slice("events/".length)}?download=1#cover`;
      const donorProj = `w2-alias-donor-${randomUUID().slice(0, 8)}`;
      const sibProj = `w2-alias-sib-${randomUUID().slice(0, 8)}`;

      await db.query(
        `insert into public.projects(id, term_id, council_id, slug, name, status, details)
         values ($1,'trash-test','fte-ssc',$1,$1,'Ongoing',jsonb_build_object('photos',jsonb_build_array($3::text))),
                ($2,'trash-test','fte-ssc',$2,$2,'Ongoing',jsonb_build_object('photos',jsonb_build_array($4::text)))`,
        [donorProj, sibProj, canonicalUrl, aliasUrl],
      );

      // Delete sibling first while donor is live -> sibling captures no object and has no storage_origin.
      const sib = await removeProject(sibProj);
      expect((await item(sib.trashId)).objects).toEqual([]);
      // Delete donor -> donor captures canonical object; mark it moved.
      const donor = await removeProject(donorProj);
      const donorTrashPath = `${donor.trashId}/admin-public-media/${path}`;
      const moveClaim = await call<{ lease: string }>(
        "select public.admin_trash_claim_storage($1,'trashed') result",
        [donor.trashId],
      );
      await call("select public.admin_trash_object_state($1,$2,$3) result", [
        donor.trashId,
        JSON.stringify([{ trash_path: donorTrashPath, state: "moved" }]),
        moveClaim.lease,
      ]);

      // Purging donor MUST match sibling's alias URL via object_matches and transfer the object.
      const purge = await call<{
        purged: { trashId: string; trashPaths: string[]; keptPaths: string[] }[];
      }>("select public.admin_trash_purge($1) result", [donor.trashId]);
      expect(purge.purged).toEqual([
        { trashId: donor.trashId, trashPaths: [], keptPaths: [donorTrashPath] },
      ]);
      expect((await item(sib.trashId)).objects).toEqual([
        {
          bucket: "admin-public-media",
          path,
          trash_path: donorTrashPath,
          source_trash_id: donor.trashId,
          state: "moved",
        },
      ]);

      // Separately verify normalize_media_ref resolves an alias URL into verifyObjects when no trash object is owned.
      const verifyPath = `payments/${randomUUID()}.png`;
      const verifyAlias =
        `${mediaOrigin.replace("https://fixture.supabase.co", "https://FIXTURE.supabase.co:443")}` +
        `/storage/v1/object/public/admin%2Dpublic%2Dmedia/payments/./${verifyPath.slice("payments/".length)}?v=2#qr`;
      const verifyProj = `w2-verify-${randomUUID().slice(0, 8)}`;
      const liveKeeper = `w2-keeper-${randomUUID().slice(0, 8)}`;
      await db.query(
        `insert into public.projects(id, term_id, council_id, slug, name, status, details)
         values ($1,'trash-test','fte-ssc',$1,$1,'Ongoing',jsonb_build_object('photos',jsonb_build_array($3::text))),
                ($2,'trash-test','fte-ssc',$2,$2,'Ongoing',jsonb_build_object('photos',jsonb_build_array($3::text)))`,
        [verifyProj, liveKeeper, verifyAlias],
      );
      const verifyTrash = await removeProject(verifyProj);
      expect((await item(verifyTrash.trashId)).objects).toEqual([]);
      const restored = await call<{
        objects: StorageObject[];
        verifyObjects?: { bucket: string; path: string }[];
      }>("select public.admin_trash_restore($1,'fixture') result", [verifyTrash.trashId]);
      expect(restored.objects).toEqual([]);
      expect(restored.verifyObjects).toEqual([{ bucket: "admin-public-media", path: verifyPath }]);
    } finally {
      await db.exec("rollback");
    }
  });

  it("reclaims from an unleased purging donor across normalized URLs while preserving original source_trash_id", async () => {
    await db.exec("begin");
    try {
      await headers();
      const path = `events/${randomUUID()}.webp`;
      const canonicalUrl = `${mediaOrigin}/storage/v1/object/public/admin-public-media/${path}`;
      const aliasB =
        `${mediaOrigin}/storage/v1/object/public/admin%2Dpublic%2Dmedia/events/./` +
        `${path.slice("events/".length)}?hop=b`;
      const aliasC =
        `${mediaOrigin.replace("https://fixture.supabase.co", "https://:@FIXTURE.supabase.co:443")}` +
        `/storage/v1/object/public/admin-public-media/events/unused/%2e%2e/${path.slice("events/".length)}#hop-c`;
      const projA = `w2-reclaim-a-${randomUUID().slice(0, 8)}`;
      const projB = `w2-reclaim-b-${randomUUID().slice(0, 8)}`;
      const projC = `w2-reclaim-c-${randomUUID().slice(0, 8)}`;

      await db.query(
        `insert into public.projects(id, term_id, council_id, slug, name, status, details)
         values ($1,'trash-test','fte-ssc',$1,$1,'Ongoing',jsonb_build_object('photos',jsonb_build_array($4::text))),
                ($2,'trash-test','fte-ssc',$2,$2,'Ongoing',jsonb_build_object('photos',jsonb_build_array($5::text))),
                ($3,'trash-test','fte-ssc',$3,$3,'Ongoing',jsonb_build_object('photos',jsonb_build_array($6::text)))`,
        [projA, projB, projC, canonicalUrl, aliasB, aliasC],
      );

      const trashC = await removeProject(projC);
      const trashB = await removeProject(projB);
      const trashA = await removeProject(projA);
      const trashPathA = `${trashA.trashId}/admin-public-media/${path}`;

      // Give B a later expiry than C so purging A transfers to B first.
      await db.query(
        "update public.admin_trash set expires_at = expires_at + interval '1 day' where id = $1",
        [trashB.trashId],
      );
      const moveA = await call<{ lease: string }>(
        "select public.admin_trash_claim_storage($1,'trashed') result",
        [trashA.trashId],
      );
      await call("select public.admin_trash_object_state($1,$2,$3) result", [
        trashA.trashId,
        JSON.stringify([{ trash_path: trashPathA, state: "moved" }]),
        moveA.lease,
      ]);

      // Hop 1: purge A -> transfers object to B with source_trash_id = A.
      await call("select public.admin_trash_purge($1) result", [trashA.trashId]);
      expect((await item(trashB.trashId)).objects).toEqual([
        {
          bucket: "admin-public-media",
          path,
          trash_path: trashPathA,
          source_trash_id: trashA.trashId,
          state: "moved",
        },
      ]);

      // Put B into unleased purging state, then restore C -> C must reclaim from purging B across aliasC preserving source_trash_id = A!
      await db.query(
        "update public.admin_trash set status = 'purging', storage_lease_until = null where id = $1",
        [trashB.trashId],
      );
      const restoredC = await call<{ objects: StorageObject[] }>(
        "select public.admin_trash_restore($1,'fixture') result",
        [trashC.trashId],
      );
      expect(restoredC.objects).toEqual([
        {
          bucket: "admin-public-media",
          path,
          trash_path: trashPathA,
          source_trash_id: trashA.trashId,
          state: "return_pending",
        },
      ]);
      expect((await item(trashB.trashId)).objects).toEqual([]);
    } finally {
      await db.exec("rollback");
    }
  });

  it("releases document_return_holds cleanly after multi-hop transfer and blocks spoofed re-uploads", async () => {
    await db.exec("begin");
    try {
      await headers();
      const docId = await call<string>("select public.admin_reserve_document_id() result");
      const docPath = `${docId}.pdf`;
      const docRef = `council-documents/${docPath}`;
      const originalObjId = randomUUID();
      const spoofedObjId = randomUUID();
      const projC = `w2-doc-proj-${randomUUID().slice(0, 8)}`;
      const recA = `w2-doc-rec-a-${randomUUID().slice(0, 8)}`;
      const recB = `w2-doc-rec-b-${randomUUID().slice(0, 8)}`;
      const ready = () =>
        call<boolean>("select public.admin_document_download_ready($1) result", [docPath]);

      await db.query(
        `insert into public.projects(id, term_id, council_id, slug, name, status)
         values ($1,'trash-test','fte-ssc',$1,$1,'Ongoing')`,
        [projC],
      );
      await db.query(
        `insert into public.council_document_attachments(id, term_id, project_id, name, mime, bytes)
         values ($1,'trash-test',$2,'Multi-hop Doc','application/pdf',42)`,
        [docId, projC],
      );
      await db.query(
        `insert into public.official_records(id, council_id, term_id, title, type, doc_date, status, file_path)
         values ($1,'fte-ssc','trash-test',$1,'Resolution','2025-12-01','Published',$3),
                ($2,'fte-ssc','trash-test',$2,'Resolution','2025-12-01','Published',$3)`,
        [recA, recB, docRef],
      );
      await db.query(
        "insert into storage.objects(id, bucket_id, name) values ($1,'council-documents',$2)",
        [originalObjId, docPath],
      );
      expect(await ready()).toBe(true);

      // Delete attachment C first (recA and recB are live -> C captures no objects; document_path_owners becomes 0).
      const trashC = await call<Deletion>(
        `select public.admin_trash_uploaded_document(
          'projects',$1,'trash-test',$2,'Multi-hop Doc','application/pdf',42,false,false) result`,
        [projC, docId],
      );
      expect((await item(trashC.trashId)).objects).toEqual([]);

      // Delete recB next (recA still live -> B captures no objects).
      const trashB = await call<Deletion>(
        `select public.admin_hard_delete('record',$1,'trash-test',
          (select created_at from public.official_records where id=$1),'fixture','Fixture deletion reason B') result`,
        [recB],
      );
      expect((await item(trashB.trashId)).objects).toEqual([]);

      // Delete recA last -> A captures the council-documents object and creates hold (A, docPath, originalObjId).
      const trashA = await call<Deletion>(
        `select public.admin_hard_delete('record',$1,'trash-test',
          (select created_at from public.official_records where id=$1),'fixture','Fixture deletion reason A') result`,
        [recA],
      );
      const trashPathA = `${trashA.trashId}/council-documents/${docPath}`;
      expect((await item(trashA.trashId)).objects).toEqual([
        { bucket: "council-documents", path: docPath, trash_path: trashPathA, state: "pending" },
      ]);

      // Move storage object to Trash preserving storage.objects.id and mark moved.
      await db.query("update storage.objects set bucket_id='trash', name=$2 where id=$1", [
        originalObjId,
        trashPathA,
      ]);
      const moveA = await call<{ lease: string }>(
        "select public.admin_trash_claim_storage($1,'trashed') result",
        [trashA.trashId],
      );
      await call("select public.admin_trash_object_state($1,$2,$3) result", [
        trashA.trashId,
        JSON.stringify([{ trash_path: trashPathA, state: "moved" }]),
        moveA.lease,
      ]);

      // Hop 1: purge A with B preferred -> transfers object to B with source_trash_id = A.
      await db.query(
        "update public.admin_trash set expires_at = expires_at + interval '1 day' where id = $1",
        [trashB.trashId],
      );
      const purgeA = await call<{
        purged: { trashId: string; trashPaths: string[]; keptPaths: string[] }[];
      }>("select public.admin_trash_purge($1) result", [trashA.trashId]);
      expect(purgeA.purged).toEqual([
        { trashId: trashA.trashId, trashPaths: [], keptPaths: [trashPathA] },
      ]);

      // Hop 2: mark B purging (unleased) and restore C -> C reclaims object preserving source_trash_id = A.
      await db.query(
        "update public.admin_trash set status = 'purging', storage_lease_until = null where id = $1",
        [trashB.trashId],
      );
      const restoredC = await call<{ objects: StorageObject[] }>(
        "select public.admin_trash_restore($1,'fixture') result",
        [trashC.trashId],
      );
      expect(restoredC.objects).toEqual([
        {
          bucket: "council-documents",
          path: docPath,
          trash_path: trashPathA,
          source_trash_id: trashA.trashId,
          state: "return_pending",
        },
      ]);
      expect(await ready()).toBe(false);

      // Spoofed re-upload at council-documents/{docPath} must NOT release the hold or mark returned.
      await db.query(
        "insert into storage.objects(id, bucket_id, name) values ($1,'council-documents',$2)",
        [spoofedObjId, docPath],
      );
      expect(await ready()).toBe(false);
      const recordReturn = async () => {
        const { lease } = await call<{ lease: string }>(
          "select public.admin_trash_claim_storage($1,'restored') result",
          [trashC.trashId],
        );
        return call<{ objects: StorageObject[] }>(
          "select public.admin_trash_object_state($1,$2,$3) result",
          [trashC.trashId, JSON.stringify([{ trash_path: trashPathA, state: "returned" }]), lease],
        );
      };
      expect((await recordReturn()).objects).toMatchObject([
        { trash_path: trashPathA, source_trash_id: trashA.trashId, state: "return_pending" },
      ]);
      expect(await ready()).toBe(false);

      // Genuine move preserving originalObjId releases hold (A, docPath) and flips download_ready to true.
      await db.query("delete from storage.objects where id = $1", [spoofedObjId]);
      await db.query(
        "update storage.objects set bucket_id='council-documents', name=$2 where id=$1",
        [originalObjId, docPath],
      );
      expect(await ready()).toBe(false);
      expect((await recordReturn()).objects).toMatchObject([
        { trash_path: trashPathA, source_trash_id: trashA.trashId, state: "returned" },
      ]);
      expect(await ready()).toBe(true);
    } finally {
      await db.exec("rollback");
    }
  });

  it("revokes table and function privileges on new #359 admin_trash_private objects from non-owner roles", async () => {
    for (const table of [
      "admin_trash_private.document_ids",
      "admin_trash_private.document_return_holds",
    ]) {
      for (const role of ["public", "anon", "authenticated", "service_role"]) {
        for (const priv of ["SELECT", "INSERT", "UPDATE", "DELETE"]) {
          expect(
            await call("select has_table_privilege($1, $2, $3) result", [role, table, priv]),
            `${role} ${priv} on ${table}`,
          ).toBe(false);
        }
      }
    }
  });
});

describe.skipIf(!pgliteModule)("Wave 2 P1-B2 111-migration baseline upgrade in PGlite", () => {
  const importPGlite = () => import(/* @vite-ignore */ pgliteModule!);

  const preflightInvalidSourceTrashIdSql = `
    select item.id as item_id, entry ->> 'path' as path, entry ->> 'source_trash_id' as bad_source_trash_id
    from public.admin_trash item
    cross join lateral pg_catalog.jsonb_array_elements(item.objects) entry
    where item.status <> 'purged'
      and entry ->> 'bucket' = 'council-documents'
      and nullif(entry ->> 'source_trash_id', '') is not null
      and (entry ->> 'source_trash_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  `;

  const preflightDuplicateSourcePathSql = `
    with candidates as (
      select
        item.id as item_id,
        item.status,
        coalesce(nullif(entry ->> 'source_trash_id', '')::uuid, item.id) as resolved_trash_id,
        entry ->> 'path' as path,
        entry ->> 'state' as state,
        entry ->> 'trash_path' as trash_path
      from public.admin_trash item
      cross join lateral pg_catalog.jsonb_array_elements(item.objects) entry
      where item.status <> 'purged'
        and entry ->> 'bucket' = 'council-documents'
    )
    select resolved_trash_id, path, count(*) as row_count, array_agg(item_id order by item_id) as item_ids
    from candidates
    group by resolved_trash_id, path
    having count(*) > 1;
  `;

  const preflightUnresolvedMatchesSql = `
    with candidates as (
      select
        item.id as item_id,
        item.status as item_status,
        item.deleted_at as item_deleted_at,
        case
          when nullif(entry ->> 'source_trash_id', '') is null then item.id
          when (entry ->> 'source_trash_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            then coalesce(nullif(entry ->> 'source_trash_id', '')::uuid, item.id)
          else null
        end as resolved_trash_id,
        entry
      from public.admin_trash item
      cross join lateral pg_catalog.jsonb_array_elements(item.objects) entry
      where item.status <> 'purged'
        and entry ->> 'bucket' = 'council-documents'
    ),
    candidate_paths as (
      select distinct
        entry ->> 'bucket' as bucket,
        entry ->> 'path' as path
      from candidates
    ),
    document_path_owners as (
      select
        cp.bucket,
        cp.path,
        (
          select pg_catalog.count(*)
          from (
            select mime
            from public.council_document_attachments
            where id = case
              when cp.path ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\\.(pdf|jpg|png|webp)$'
                then pg_catalog.split_part(cp.path, '.', 1)::uuid
            end
            union all
            select format as mime
            from public.finance_documents
            where id = pg_catalog.split_part(cp.path, '.', 1)
              and upload_bytes is not null
          ) documents
          where mime = case pg_catalog.split_part(cp.path, '.', 2)
            when 'pdf' then 'application/pdf'
            when 'jpg' then 'image/jpeg'
            when 'png' then 'image/png'
            when 'webp' then 'image/webp'
          end
        ) as owner_count
      from candidate_paths cp
    )
    select
      c.item_id,
      c.resolved_trash_id,
      c.item_status,
      c.entry ->> 'path' as path,
      c.entry ->> 'trash_path' as trash_path,
      c.entry ->> 'state' as state,
      coalesce(owners.owner_count, 0)::int as owner_count,
      source_item.deleted_at as source_deleted_at,
      c.item_deleted_at,
      trashed_any.id as trashed_any_id,
      trashed_any.created_at as trashed_any_created_at,
      live_any.id as live_any_id,
      live_any.created_at as live_any_created_at
    from candidates c
    left join public.admin_trash source_item
      on source_item.id = c.resolved_trash_id
    left join document_path_owners owners
      on owners.bucket = c.entry ->> 'bucket'
      and owners.path = c.entry ->> 'path'
    left join storage.objects trashed
      on trashed.bucket_id = 'trash'
      and trashed.name = c.entry ->> 'trash_path'
      and trashed.created_at <= coalesce(source_item.deleted_at, c.item_deleted_at)
    left join storage.objects live
      on live.bucket_id = 'council-documents'
      and live.name = c.entry ->> 'path'
      and live.created_at <= least(c.item_deleted_at, coalesce(source_item.deleted_at, c.item_deleted_at))
      and (c.item_status = 'restored' or c.entry ->> 'state' = 'pending')
      and coalesce(owners.owner_count, 0) = case when c.item_status = 'restored' then 1 else 0 end
    left join storage.objects trashed_any
      on trashed_any.bucket_id = 'trash' and trashed_any.name = c.entry ->> 'trash_path'
    left join storage.objects live_any
      on live_any.bucket_id = 'council-documents' and live_any.name = c.entry ->> 'path'
    where (
        c.item_status <> 'restored'
        or c.entry ->> 'state' <> 'returned'
        or live.id is null
        or trashed.id is not null
      )
      and coalesce(trashed.id, live.id) is null
    order by c.resolved_trash_id, c.entry ->> 'path';
  `;

  it("verifies all 4 P1-B2 baseline-upgrade cases and 1:1 preflight equivalence across the 111-migration baseline", async () => {
    const { PGlite } = await importPGlite();
    const upgradeDb = new PGlite();
    try {
      await upgradeDb.exec(`
        create role anon;
        create role authenticated;
        create role service_role bypassrls;
        grant usage on schema public to anon, authenticated, service_role;
        create schema storage;
        create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
        create table storage.objects(id uuid primary key, bucket_id text, name text, created_at timestamptz default now());
        insert into storage.buckets values ('trash','trash',true,256,array['application/pdf']);
      `);

      const allMigrations = readdirSync(directory)
        .filter((name) => name.endsWith(".sql"))
        .sort();
      const baselineMigrations = allMigrations.filter(
        (name) => name <= "20261204000002_site_settings_student_placeholders.sql",
      );
      const waveA2Migrations = [
        "20261212230618_normalize_trash_media_identity.sql",
        "20261212230800_admin_trash_confirmation_and_shared_retention.sql",
        "20261212231128_document_storage_identities.sql",
      ];
      expect(baselineMigrations).toHaveLength(111);
      for (const name of baselineMigrations) {
        await upgradeDb.exec(readFileSync(new URL(name, directory), "utf8"));
      }

      await upgradeDb.exec(`
        insert into public.councils(id,name) values ('fte-ssc','FTE');
        insert into public.academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on)
          values ('up-term','fte-ssc','up-term','2025-2026','First Semester','2025-08-01','2025-12-31');
        insert into public.projects(id,term_id,council_id,slug,name,status)
          values ('up-proj','up-term','fte-ssc','up-proj','Upgrade Project','Ongoing');
      `);

      const T0 = "2026-12-01T00:00:00Z";
      const T1 = "2026-12-02T00:00:00Z";
      const T_GAP = "2026-12-03T00:00:00Z";
      const T2 = "2026-12-04T00:00:00Z";
      const EXP = "2026-12-20T00:00:00Z";

      const insertTrash = (id: string, status: string, deletedAt: string, objects: unknown[]) =>
        upgradeDb.query(
          `insert into public.admin_trash
             (id, kind, root_id, label, term_id, actor, reason, deleted_at, expires_at, status, objects)
           values ($1::uuid,'uploaded_document',$2,'Upgrade fixture','up-term','fixture','Baseline fixture',$3,$4,$5,$6)`,
          [id, id, deletedAt, EXP, status, JSON.stringify(objects)],
        );

      const insertAttachment = (docId: string, name: string) =>
        upgradeDb.query(
          `insert into public.council_document_attachments(id, term_id, project_id, name, mime, bytes)
           values ($1,'up-term','up-proj',$2,'application/pdf',42)`,
          [docId, name],
        );

      // Case 1a: donor_before_recipient (genuine: trashed.created_at = T0 <= T1 = donor.deleted_at)
      const c1DonorA = randomUUID();
      const c1RecipB = randomUUID();
      const c1DocId = randomUUID();
      const c1Path = `${c1DocId}.pdf`;
      const c1TrashPath = `${c1DonorA}/council-documents/${c1Path}`;
      const c1ObjId = randomUUID();
      await insertAttachment(c1DocId, "Case 1a Genuine");
      await insertTrash(c1DonorA, "purging", T1, []);
      await insertTrash(c1RecipB, "restored", T2, [
        {
          bucket: "council-documents",
          path: c1Path,
          trash_path: c1TrashPath,
          source_trash_id: c1DonorA,
          state: "return_pending",
        },
      ]);
      await upgradeDb.query(
        "insert into storage.objects(id, bucket_id, name, created_at) values ($1,'trash',$2,$3)",
        [c1ObjId, c1TrashPath, T0],
      );

      // Case 1b: donor_before_recipient gap spoof (T1 < trashed.created_at = T_GAP <= T2 -> MUST BE REJECTED!)
      const c1bDonorA = randomUUID();
      const c1bRecipB = randomUUID();
      const c1bDocId = randomUUID();
      const c1bPath = `${c1bDocId}.pdf`;
      const c1bTrashPath = `${c1bDonorA}/council-documents/${c1bPath}`;
      const c1bSpoofTrashObjId = randomUUID();
      await insertAttachment(c1bDocId, "Case 1b Gap Spoof");
      await insertTrash(c1bDonorA, "purging", T1, []);
      await insertTrash(c1bRecipB, "restored", T2, [
        {
          bucket: "council-documents",
          path: c1bPath,
          trash_path: c1bTrashPath,
          source_trash_id: c1bDonorA,
          state: "return_pending",
        },
      ]);
      await upgradeDb.query(
        "insert into storage.objects(id, bucket_id, name, created_at) values ($1,'trash',$2,$3)",
        [c1bSpoofTrashObjId, c1bTrashPath, T_GAP],
      );

      // Case 2: recipient_before_donor (B deleted at T1, donor A deleted at T2, trashed.created_at = T_GAP <= T2)
      const c2DonorA = randomUUID();
      const c2RecipB = randomUUID();
      const c2DocId = randomUUID();
      const c2Path = `${c2DocId}.pdf`;
      const c2TrashPath = `${c2DonorA}/council-documents/${c2Path}`;
      const c2ObjId = randomUUID();
      await insertAttachment(c2DocId, "Case 2 Recipient Before Donor");
      await insertTrash(c2DonorA, "purging", T2, []);
      await insertTrash(c2RecipB, "restored", T1, [
        {
          bucket: "council-documents",
          path: c2Path,
          trash_path: c2TrashPath,
          source_trash_id: c2DonorA,
          state: "return_pending",
        },
      ]);
      await upgradeDb.query(
        "insert into storage.objects(id, bucket_id, name, created_at) values ($1,'trash',$2,$3)",
        [c2ObjId, c2TrashPath, T_GAP],
      );

      // Case 3a: missing_source_row with created_at <= T1 (resolves via fallback to candidate.item_deleted_at)
      const c3aMissingA = randomUUID();
      const c3aRecipB = randomUUID();
      const c3aDocId = randomUUID();
      const c3aPath = `${c3aDocId}.pdf`;
      const c3aTrashPath = `${c3aMissingA}/council-documents/${c3aPath}`;
      const c3aObjId = randomUUID();
      await insertAttachment(c3aDocId, "Case 3a Missing Source OK");
      await insertTrash(c3aRecipB, "restored", T1, [
        {
          bucket: "council-documents",
          path: c3aPath,
          trash_path: c3aTrashPath,
          source_trash_id: c3aMissingA,
          state: "return_pending",
        },
      ]);
      await upgradeDb.query(
        "insert into storage.objects(id, bucket_id, name, created_at) values ($1,'trash',$2,$3)",
        [c3aObjId, c3aTrashPath, T0],
      );

      // Case 3b: missing_source_row with created_at > T1 (fails closed -> unresolved, object_id = NULL)
      const c3bMissingA = randomUUID();
      const c3bRecipB = randomUUID();
      const c3bDocId = randomUUID();
      const c3bPath = `${c3bDocId}.pdf`;
      const c3bTrashPath = `${c3bMissingA}/council-documents/${c3bPath}`;
      const c3bLateObjId = randomUUID();
      await insertAttachment(c3bDocId, "Case 3b Missing Source Late");
      await insertTrash(c3bRecipB, "restored", T1, [
        {
          bucket: "council-documents",
          path: c3bPath,
          trash_path: c3bTrashPath,
          source_trash_id: c3bMissingA,
          state: "return_pending",
        },
      ]);
      await upgradeDb.query(
        "insert into storage.objects(id, bucket_id, name, created_at) values ($1,'trash',$2,$3)",
        [c3bLateObjId, c3bTrashPath, T_GAP],
      );

      // Case 4: preflight_equivalence_restored_return_pending_two_owners (NO trash object, live object <= T1, 2 active owners!)
      const c4RestoredId = randomUUID();
      const c4DocId = randomUUID();
      const c4Path = `${c4DocId}.pdf`;
      const c4TrashPath = `${c4RestoredId}/council-documents/${c4Path}`;
      const c4LiveObjId = randomUUID();
      await insertAttachment(c4DocId, "Case 4 Owner 1");
      await upgradeDb.query(
        `insert into public.finance_documents(id, council_id, term_id, title, format, doc_date, status, upload_bytes)
         values ($1,'fte-ssc','up-term','Case 4 Owner 2','application/pdf','2025-12-01','Published',42)`,
        [c4DocId],
      );
      await insertTrash(c4RestoredId, "restored", T1, [
        {
          bucket: "council-documents",
          path: c4Path,
          trash_path: c4TrashPath,
          state: "return_pending",
        },
      ]);
      await upgradeDb.query(
        "insert into storage.objects(id, bucket_id, name, created_at) values ($1,'council-documents',$2,$3)",
        [c4LiveObjId, c4Path, T0],
      );

      const queryRows = async <T>(sql: string, params: unknown[] = []): Promise<T[]> => {
        const { rows } = await upgradeDb.query(sql, params);
        return rows as T[];
      };

      // Run ALL 3 mandatory preflight queries against the 111-migration baseline BEFORE Wave A2!
      const q1 = await queryRows(preflightInvalidSourceTrashIdSql);
      expect(q1).toEqual([]);
      const q2 = await queryRows(preflightDuplicateSourcePathSql);
      expect(q2).toEqual([]);
      const q3 = await queryRows<{
        item_id: string;
        resolved_trash_id: string;
        path: string;
        owner_count: number;
      }>(preflightUnresolvedMatchesSql);

      const expectedUnresolvedKeys = [
        `${c1bDonorA}:${c1bPath}`,
        `${c3bMissingA}:${c3bPath}`,
        `${c4RestoredId}:${c4Path}`,
      ].sort();
      expect(q3.map((row) => `${row.resolved_trash_id}:${row.path}`).sort()).toEqual(
        expectedUnresolvedKeys,
      );
      const c4PreflightRow = q3.find((row) => row.resolved_trash_id === c4RestoredId);
      expect(c4PreflightRow?.owner_count).toBe(2);

      // Apply Wave A2 sequentially (20261212230618 -> 20261212230800 -> 20261212231128)
      for (const name of waveA2Migrations) {
        await upgradeDb.exec(readFileSync(new URL(name, directory), "utf8"));
      }

      // Inspect post-apply holds and assert exact 1:1 equivalence with Query 3!
      const holds = await queryRows<{
        trash_id: string;
        path: string;
        object_id: string | null;
      }>("select trash_id, path, object_id from admin_trash_private.document_return_holds");
      const holdMap = new Map(holds.map((row) => [`${row.trash_id}:${row.path}`, row.object_id]));

      // Resolved holds: keyed by original donor/source_trash_id (NOT recipient id!) with exact object_id.
      expect(holdMap.get(`${c1DonorA}:${c1Path}`)).toBe(c1ObjId);
      expect(holdMap.has(`${c1RecipB}:${c1Path}`)).toBe(false);
      expect(holdMap.get(`${c2DonorA}:${c2Path}`)).toBe(c2ObjId);
      expect(holdMap.has(`${c2RecipB}:${c2Path}`)).toBe(false);
      expect(holdMap.get(`${c3aMissingA}:${c3aPath}`)).toBe(c3aObjId);
      expect(holdMap.has(`${c3aRecipB}:${c3aPath}`)).toBe(false);

      // Unresolved holds: EXACT 1:1 match with Query 3!
      const actualNullKeys = holds
        .filter((row) => row.object_id === null)
        .map((row) => `${row.trash_id}:${row.path}`)
        .sort();
      expect(actualNullKeys).toEqual(expectedUnresolvedKeys);

      // Helper to verify spoof rejection + genuine return release on resolved transferred holds.
      const verifyReturnFlow = async (
        recipientId: string,
        sourceId: string,
        docPath: string,
        trashPath: string,
        originalId: string,
        testSpoof: boolean,
      ) => {
        const isReady = async () =>
          (
            await queryRows<{ result: boolean }>(
              "select public.admin_document_download_ready($1) result",
              [docPath],
            )
          )[0]!.result;

        expect(await isReady()).toBe(false);

        const commitReturn = async () => {
          const [{ result: claim }] = await queryRows<{ result: { lease: string } }>(
            "select public.admin_trash_claim_storage($1,'restored') result",
            [recipientId],
          );
          const [{ result: saved }] = await queryRows<{
            result: { objects: Record<string, unknown>[] };
          }>("select public.admin_trash_object_state($1,$2,$3) result", [
            recipientId,
            JSON.stringify([{ trash_path: trashPath, state: "returned" }]),
            claim.lease,
          ]);
          return saved.objects;
        };

        if (testSpoof) {
          const spoofId = randomUUID();
          await upgradeDb.query(
            "insert into storage.objects(id, bucket_id, name) values ($1,'council-documents',$2)",
            [spoofId, docPath],
          );
          expect(await isReady()).toBe(false);
          expect(await commitReturn()).toMatchObject([
            { trash_path: trashPath, source_trash_id: sourceId, state: "return_pending" },
          ]);
          expect(await isReady()).toBe(false);
          await upgradeDb.query("delete from storage.objects where id = $1", [spoofId]);
        }

        // Genuine bucket move preserving storage.objects.id
        await upgradeDb.query(
          "update storage.objects set bucket_id='council-documents', name=$2 where id=$1",
          [originalId, docPath],
        );
        expect(await isReady()).toBe(false);
        expect(await commitReturn()).toMatchObject([
          { trash_path: trashPath, source_trash_id: sourceId, state: "returned" },
        ]);
        expect(await isReady()).toBe(true);
        const remainingHold = await upgradeDb.query(
          "select 1 from admin_trash_private.document_return_holds where trash_id = $1 and path = $2",
          [sourceId, docPath],
        );
        expect(remainingHold.rows).toHaveLength(0);
      };

      await verifyReturnFlow(c1RecipB, c1DonorA, c1Path, c1TrashPath, c1ObjId, true);
      await verifyReturnFlow(c2RecipB, c2DonorA, c2Path, c2TrashPath, c2ObjId, false);
      await verifyReturnFlow(c3aRecipB, c3aMissingA, c3aPath, c3aTrashPath, c3aObjId, false);
    } finally {
      await upgradeDb.close();
    }
  }, 30_000);
});

describe("20261212231128 document storage identities migration shape", () => {
  it("serializes admin_trash backfill with SHARE ROW EXCLUSIVE lock and reloads PostgREST before commit", () => {
    const sql = readFileSync(
      new URL("20261212231128_document_storage_identities.sql", directory),
      "utf8",
    )
      .replace(/--[^\n]*/g, "")
      .toLowerCase();

    const beginIndex = sql.search(/\bbegin\s*;/);
    const lockIndex = sql.search(
      /\block\s+table\s+public\.admin_trash\s+in\s+share\s+row\s+exclusive\s+mode\s*;/,
    );
    const backfillWithIndex = sql.search(/\bwith\s+backfill_candidates\s+as\s*\(/);
    const backfillInsertIndex = sql.search(
      /\binsert\s+into\s+admin_trash_private\.document_return_holds\b/,
    );
    const triggerIndex = sql.search(
      /\bcreate\s+trigger\s+track_document_returns\b[\s\S]*?\bon\s+public\.admin_trash\b/,
    );
    const notifyIndex = sql.search(/\bnotify\s+pgrst\s*,\s*'reload schema'\s*;/);
    const commitIndex = sql.search(/\bcommit\s*;/);

    expect(beginIndex).toBeGreaterThanOrEqual(0);
    expect(lockIndex).toBeGreaterThan(beginIndex);
    expect(backfillWithIndex).toBeGreaterThan(lockIndex);
    expect(backfillInsertIndex).toBeGreaterThan(backfillWithIndex);
    expect(triggerIndex).toBeGreaterThan(backfillInsertIndex);
    expect(notifyIndex).toBeGreaterThan(triggerIndex);
    expect(commitIndex).toBeGreaterThan(notifyIndex);
  });
});
