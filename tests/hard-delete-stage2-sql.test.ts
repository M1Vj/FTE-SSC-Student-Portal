import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

const directory = new URL("../supabase/migrations/", import.meta.url);
const signature = "public.admin_hard_delete_stage2(text,uuid,integer,text,text,text)";
const modulePath = process.env.CLEARANCE_PGLITE_MODULE;

it.skipIf(!modulePath)(
  "deletes the four Stage 2 kinds atomically through the service-only RPC",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ modulePath!);
    const db = new PGlite();
    const rows = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows;
    const dump = (tables: string[]) =>
      Promise.all(
        tables.map((table) =>
          rows(`select to_jsonb(t) as row from public.${table} t order by to_jsonb(t)`),
        ),
      );
    const paymentTables = [
      "council_payables",
      "council_payment_submissions",
      "council_payment_collection_records",
      "council_payment_email_deliveries",
      "council_payment_proof_observations",
      "council_payment_audit",
    ];
    const attendanceTables = [
      "events",
      ...[
        "events",
        "records",
        "excuses",
        "audit",
        "attempts",
        "prepared_devices",
        "registration_limits",
        "registrations",
      ].map((table) => `event_attendance_${table}`),
    ];
    const restore = async (kind: string, root: string) => {
      const [{ id, objects }] = await rows(
        "select id,objects from public.admin_trash where kind=$1 and root_id=$2",
        [kind, root],
      );
      const returning = (objects as Record<string, unknown>[]).map((object) => ({
        ...object,
        state: "return_pending",
      }));
      expect(await rows("select public.admin_trash_restore($1,'operator') result", [id])).toEqual([
        { result: { trashId: id, kind, objects: returning, skippedLinks: [] } },
      ]);
    };
    const remove = (kind: string, id: string, version: number, label: string) =>
      rows(
        "select public.admin_hard_delete_stage2($1,$2,$3,$4,'operator','Remove synthetic fixture') result",
        [kind, id, version, label],
      );
    try {
      await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      grant usage on schema public to anon, authenticated, service_role;
      create schema storage;
      create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects(id uuid primary key, bucket_id text, name text, created_at timestamptz default now());
    `);
      for (const name of readdirSync(directory)
        .filter((name) => name.endsWith(".sql"))
        .sort())
        await db.exec(readFileSync(new URL(name, directory), "utf8"));

      for (const role of ["anon", "authenticated", "service_role"]) {
        expect(
          await rows("select has_function_privilege($1,$2,'EXECUTE') ok", [role, signature]),
        ).toEqual([{ ok: role === "service_role" }]);
      }
      const payable = randomUUID(),
        otherPayable = randomUUID();
      const shared = `/api/sandbox/admin-media/payments/${randomUUID()}.webp`;
      const cover = `/api/sandbox/admin-media/payments/${randomUUID()}.jpg`;
      const oldCover = `/api/sandbox/admin-media/payments/${randomUUID()}.jpg`;
      await rows("select public.council_payment_save_payable($1,0,'operator')", [
        {
          id: payable,
          title: "Fixture payable",
          slug: "fixture-payable",
          version: 1,
          coverUrl: oldCover,
        },
      ]);
      await rows("select public.council_payment_save_payable($1,1,'operator')", [
        {
          id: payable,
          title: "Fixture payable",
          slug: "fixture-payable",
          version: 2,
          coverUrl: cover,
          methods: [{ qrUrl: shared }],
        },
      ]);
      await rows("select public.council_payment_save_payable($1,0,'operator')", [
        {
          id: otherPayable,
          title: "Other payable",
          slug: "other-payable",
          version: 1,
          coverUrl: shared,
        },
      ]);
      const paid = randomUUID(),
        pending = randomUUID(),
        single = randomUUID(),
        unrelated = randomUUID();
      const proof = (id: string) => `${id}/${randomUUID()}.webp`;
      const paidProof = proof(paid),
        pendingProof = proof(pending),
        singleProof = proof(single),
        unrelatedProof = proof(unrelated);
      for (const [id, owner, reference, status, file] of [
        [paid, payable, "PAY-1111-1111", "verified", paidProof],
        [pending, payable, "PAY-2222-2222", "pending", pendingProof],
        [single, otherPayable, "PAY-3333-3333", "verified", singleProof],
        [unrelated, otherPayable, "PAY-4444-4444", "pending", unrelatedProof],
      ]) {
        await rows(
          `insert into public.council_payment_submissions
        (id,payable_id,reference,student_id,method_key,transaction_reference,quantity,total_cents,payment_status,version,data)
        values ($1,$2,$3,$3,'gcash',$3,2,540000,$4,1,$5)`,
          [
            id,
            owner,
            reference,
            status,
            {
              proofPath: file,
              lines: [{ variantId: "XL", quantity: 2, totalCents: 540000 }],
              audit: [{ action: "submitted" }],
            },
          ],
        );
        await rows(
          "insert into public.council_payment_audit(payable_id,submission_id,actor,action,detail) values($1,$2,'operator','submitted','{}')",
          [owner, id],
        );
        await rows(
          'insert into public.council_payment_email_deliveries(submission_id,data) values($1,\'{"status":"sent"}\')',
          [id],
        );
        await rows(
          "insert into public.council_payment_proof_observations(path,object_id) values($1,$2)",
          [file, randomUUID()],
        );
      }
      await rows(
        "insert into public.council_payment_collection_records(payable_id,data) values($1,$2)",
        [
          payable,
          {
            version: 1,
            roster: [{ studentId: "synthetic" }],
            remittances: [{ amountCents: 1000 }],
            audit: [],
          },
        ],
      );
      await rows(
        `update public.council_payables set config=config || '{"closedOutAt":"2026-12-01T12:00:00Z"}' where id=$1`,
        [payable],
      );
      const beforePayments = await dump(paymentTables);
      await db.exec("set role service_role");
      await expect(remove("payable", payable, 2, "Wrong label")).rejects.toMatchObject({
        code: "PT422",
      });
      await expect(remove("payable", payable, 1, "Fixture payable")).rejects.toMatchObject({
        code: "PT409",
      });
      expect(
        await rows(
          "select id from public.council_payment_submissions where payable_id = $1 order by id",
          [payable],
        ),
      ).toEqual([paid, pending].sort().map((id) => ({ id })));

      expect(await remove("payable", payable, 2, "Fixture payable")).toEqual([
        {
          result: {
            id: payable,
            label: "Fixture payable",
            trashId: expect.any(String),
            storagePaths: [
              cover,
              oldCover,
              `council-payment-proofs/${paidProof}`,
              `council-payment-proofs/${pendingProof}`,
            ].sort(),
          },
        },
      ]);
      for (const table of [
        "council_payment_submissions",
        "council_payment_collection_records",
        "council_payment_audit",
      ])
        expect(
          await rows(`select payable_id from public.${table} where payable_id = $1`, [payable]),
        ).toEqual([]);
      expect(await rows("select id from public.council_payables where id = $1", [payable])).toEqual(
        [],
      );
      expect(
        await rows(
          "select submission_id from public.council_payment_email_deliveries where submission_id in ($1,$2)",
          [paid, pending],
        ),
      ).toEqual([]);
      expect(
        await rows(
          "select path from public.council_payment_proof_observations where path in ($1,$2)",
          [paidProof, pendingProof],
        ),
      ).toEqual([]);
      expect(await remove("payment_submission", single, 1, "PAY-3333-3333")).toEqual([
        {
          result: {
            id: single,
            label: "PAY-3333-3333",
            trashId: expect.any(String),
            storagePaths: [`council-payment-proofs/${singleProof}`],
          },
        },
      ]);
      expect(
        await rows("select id from public.council_payment_submissions where payable_id = $1", [
          otherPayable,
        ]),
      ).toEqual([{ id: unrelated }]);
      expect(
        await rows(
          "select submission_id from public.council_payment_audit where submission_id in ($1,$2)",
          [single, unrelated],
        ),
      ).toEqual([{ submission_id: unrelated }]);
      expect(
        await rows("select public.council_payment_summaries($1) result", [otherPayable]),
      ).toMatchObject([
        {
          result: [
            { payableId: otherPayable, verifiedCents: 0, pendingCount: 1, submittedCents: 540000 },
          ],
        },
      ]);
      await db.exec("reset role");
      await db.exec(
        "select set_config('fte.hard_delete_payment_audit','on',false); grant delete on public.council_payment_audit to service_role; set role service_role;",
      );
      await expect(
        rows("delete from public.council_payment_audit where submission_id = $1", [unrelated]),
      ).rejects.toThrow("append-only");
      await db.exec("reset role; select set_config('fte.hard_delete_payment_audit','off',false);");

      const event = randomUUID(),
        code = event.replaceAll("-", ""),
        session = randomUUID();
      const registration = randomUUID(),
        record = randomUUID(),
        exc1 = randomUUID(),
        exc2 = randomUUID();
      const publicId = "stage-two-public-event";
      await db.exec(`
      insert into public.councils(id,name) values('fte-ssc','FTE');
      insert into public.academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on,publication_status,is_current)
        values ('term','fte-ssc','term','2026-2027','First Semester','2026-08-01','2026-12-31','published',true);
      insert into public.events(id,council_id,term_id,slug,title,event_date)
        values ('${publicId}','fte-ssc','term','stage-two-public-event','Public Event','2026-12-01');
    `);
      await rows(
        "insert into public.event_attendance_events(id,code,public_event_id,data) values($1,$2,$3,$4)",
        [
          event,
          code,
          publicId,
          {
            title: "Fixture attendance",
            status: "open",
            fields: ["name"],
            roster: [],
            pinSecret: "synthetic",
            sessions: [{ id: session }],
          },
        ],
      );
      const student = { name: "Fixture Student", studentId: "SYN-1" };
      await rows(
        "insert into public.event_attendance_registrations(id,event_id,student,recovery_hash,pass_hash) values($1,$2,$3,repeat('a',64),repeat('b',64))",
        [registration, event, student],
      );
      await rows(
        "insert into public.event_attendance_records(id,event_id,session_id,student,source,registration_id) values($1,$2,$3,$4,'scan',$5)",
        [record, event, session, student, registration],
      );
      await rows(
        "insert into public.event_attendance_attempts(attempt_id,event_id,session_id,registration_id,actor,record_id,result) values(gen_random_uuid(),$1,$2,$3,'operator',$4,'{}')",
        [event, session, registration, record],
      );
      await rows(
        "insert into public.event_attendance_prepared_devices(event_id,actor,device_id) values($1,'operator','device')",
        [event],
      );
      await rows(
        "insert into public.event_attendance_registration_limits(event_id,student_id,window_at,attempts) values($1,'SYN-1',now(),1)",
        [event],
      );
      for (const [id, name, studentId] of [
        [exc1, "First excuse", "SYN-1"],
        [exc2, "Second excuse", "SYN-2"],
      ]) {
        const snapshot = {
          id,
          revision: 1,
          status: "Submitted",
          student: { name, studentId },
          attachment: { key: `${event}/${id}` },
        };
        await rows(
          "insert into public.event_attendance_excuses(id,event_id,reference,student_id,data) values($1,$2,$3,$4,$5)",
          [id, event, `FTEEX1:${id.replaceAll("-", "")}${"a".repeat(11)}`, studentId, snapshot],
        );
        await rows(
          "insert into public.event_attendance_audit(event_id,actor,action,snapshot) values($1,'operator','excuse-decision',$2)",
          [event, snapshot],
        );
      }
      const beforeAttendance = await dump(attendanceTables);
      await db.exec("set role service_role");
      expect(await remove("attendance_excuse", exc1, 1, "First excuse")).toEqual([
        {
          result: {
            id: exc1,
            label: "First excuse",
            trashId: expect.any(String),
            storagePaths: [`event-attendance-excuses/${event}/${exc1}`],
          },
        },
      ]);
      expect(
        await rows("select id from public.event_attendance_excuses where event_id=$1", [event]),
      ).toEqual([{ id: exc2 }]);
      expect(
        await rows(
          "select snapshot->>'id' as id from public.event_attendance_audit where event_id=$1",
          [event],
        ),
      ).toEqual([{ id: exc2 }]);
      expect(
        await rows("select id from public.event_attendance_records where event_id=$1", [event]),
      ).toEqual([{ id: record }]);
      expect(await remove("attendance_event", event, 1, "Fixture attendance")).toEqual([
        {
          result: {
            id: event,
            label: "Fixture attendance",
            trashId: expect.any(String),
            storagePaths: [`event-attendance-excuses/${event}/${exc2}`],
          },
        },
      ]);
      for (const table of [
        "records",
        "excuses",
        "audit",
        "attempts",
        "prepared_devices",
        "registration_limits",
        "registrations",
      ])
        expect(
          await rows(`select event_id from public.event_attendance_${table} where event_id=$1`, [
            event,
          ]),
        ).toEqual([]);
      expect(await rows("select public.public_event_attendance($1) result", [code])).toEqual([
        { result: null },
      ]);
      expect(await rows("select id from public.events where id=$1", [publicId])).toEqual([
        { id: publicId },
      ]);
      expect(
        await rows(
          "select entity_kind,entity_id from public.admin_tombstones order by entity_kind",
        ),
      ).toEqual([
        { entity_kind: "attendance_event", entity_id: event },
        { entity_kind: "attendance_excuse", entity_id: exc1 },
        { entity_kind: "payable", entity_id: payable },
        { entity_kind: "payment_submission", entity_id: single },
      ]);
      await db.exec("reset role");
      const snapshotKeys = await rows(`
        select kind, root_id, jsonb_array_length(objects) as objects,
          jsonb_array_length(audit_rows) as audit_rows
        from public.admin_trash order by kind
      `);
      expect(snapshotKeys).toEqual([
        { kind: "attendance_event", root_id: event, objects: 1, audit_rows: 1 },
        { kind: "attendance_excuse", root_id: exc1, objects: 1, audit_rows: 1 },
        { kind: "payable", root_id: payable, objects: 2, audit_rows: 4 },
        { kind: "payment_submission", root_id: single, objects: 1, audit_rows: 1 },
      ]);
      await restore("attendance_event", event);
      await restore("attendance_excuse", exc1);
      await restore("payment_submission", single);
      await restore("payable", payable);
      expect(await dump(paymentTables)).toEqual(beforePayments);
      expect(await dump(attendanceTables)).toEqual(beforeAttendance);
    } finally {
      await db.close();
    }
  },
  30_000,
);
