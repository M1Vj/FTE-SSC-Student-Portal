import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

const directory = new URL("../supabase/migrations/", import.meta.url);
const migrationName = "20261130000701_hard_delete_foundation.sql";
const scopedMigrationName = "20261201000601_hard_delete_scoped.sql";
const recordLinksMigrationName = "20261203000101_official_record_project_links.sql";
const migration = (name: string) => readFileSync(new URL(name, directory), "utf8");
const signature = "public.admin_hard_delete(text,text,text,timestamptz,text,text)";
const scopedSignature = "public.admin_hard_delete_scoped(text,text,text,timestamptz,text,text)";
const pgliteModule = process.env.CLEARANCE_PGLITE_MODULE;

it("uses a private tombstone table and a service-only deletion RPC", () => {
  const sql = migration(migrationName);
  expect(sql).toContain("alter table public.admin_tombstones enable row level security");
  expect(sql).toContain("security definer set search_path = ''");
  expect(sql).toContain(`revoke all on function ${signature.replaceAll(",", ", ")}`);
  expect(sql).toContain(`grant execute on function ${signature.replaceAll(",", ", ")}`);
});

it.skipIf(!pgliteModule)(
  "deletes the selected content, purges audit snapshots, and protects unrelated rows",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ pgliteModule!);
    const db = new PGlite();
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
        .filter((name) => name.endsWith(".sql") && name <= migrationName)
        .sort())
        await db.exec(migration(name));
      await db.exec(migration(migrationName));
      await db.exec(`
      insert into public.councils(id, name) values ('fte-ssc', 'FTE');
      insert into public.academic_terms(id, council_id, slug, academic_year, name, starts_on, ends_on, publication_status, is_current)
      values ('current', 'fte-ssc', 'current', '2026-2027', 'First Semester', '2026-08-01', '2026-12-31', 'published', true),
             ('old', 'fte-ssc', 'old', '2025-2026', 'First Semester', '2025-08-01', '2025-12-31', 'archived', false);
      insert into public.expenses(receipt, council_id, term_id, description, amount_cents)
      values ('R-A', 'fte-ssc', 'current', 'First receipt', 1000),
             ('R-B', 'fte-ssc', 'current', 'Second receipt', 1500),
             ('R-A', 'fte-ssc', 'old', 'Same receipt in another term', 500);
      insert into public.projects(id, council_id, term_id, slug, name, status, published, details)
      values ('first', 'fte-ssc', 'current', 'first', 'Published Project', 'Completed', true, '{"linkedReceipts":["R-A"],"budgetSpentCents":1000}'),
             ('second', 'fte-ssc', 'current', 'second', 'Second Project', 'Ongoing', true, '{"linkedReceipts":["R-A","R-B"],"budgetSpentCents":2500}');
      insert into public.officers(id, council_id, term_id, name, portrait_path)
      values ('OFF-A', 'fte-ssc', 'current', 'Test Officer', 'officer-portraits/OFF-A/00000000-0000-4000-8000-000000000001.jpg');
      insert into public.admin_accounts(council_id, email, officer_id)
      values ('fte-ssc', 'hard-delete@example.invalid', 'OFF-A');
      insert into public.meetings(id, council_id, term_id, title, meeting_date)
      values ('MEET-A', 'fte-ssc', 'current', 'Meeting A', '2026-09-01'),
             ('MEET-B', 'fte-ssc', 'current', 'Meeting B', '2026-09-02');
      insert into public.meeting_attendance(meeting_id, term_id, officer_id, status)
      values ('MEET-A','current','OFF-A','Present'), ('MEET-B','current','OFF-A','Present');
      insert into public.events(id, council_id, term_id, slug, title, event_date)
      values ('EV-A', 'fte-ssc', 'old', 'event-a', 'Event A', '2025-09-01'),
             ('EV-B', 'fte-ssc', 'old', 'event-b', 'Event B', '2025-09-02'),
             ('EV-C', 'fte-ssc', 'current', 'event-c', 'Event C', '2026-09-03');
      insert into public.event_images(event_id, position, src, alt, is_cover)
      values ('EV-A', 0, '/api/sandbox/admin-media/events/00000000-0000-4000-8000-000000000001.jpg', 'A', true),
             ('EV-A', 1, '/api/sandbox/admin-media/events/00000000-0000-4000-8000-000000000002.jpg', 'A shared', false),
             ('EV-C', 0, '/api/sandbox/admin-media/events/00000000-0000-4000-8000-000000000002.jpg', 'C shared', true);
      insert into public.term_funds(term_id, inflow_cents) values ('old', 500);
      insert into public.admin_audit_log(actor, action, entity_type, entity_id, "after")
      values ('admin', 'term_funds.update', 'term_funds', 'old', '{"termId":"old","inflowCents":500}');
      insert into public.official_records(id, council_id, term_id, title) values ('REC-A','fte-ssc','current','Record A');
      insert into public.messages(id, council_id, term_id, topic) values ('MSG-A','fte-ssc','current','Help');
    `);
      for (const role of ["anon", "authenticated", "service_role"]) {
        expect(
          (await db.query("select has_function_privilege($1,$2,'EXECUTE') ok", [role, signature]))
            .rows,
        ).toEqual([{ ok: role === "service_role" }]);
        expect(
          (
            await db.query("select has_table_privilege($1,'public.admin_tombstones','SELECT') ok", [
              role,
            ])
          ).rows,
        ).toEqual([{ ok: role === "service_role" }]);
      }
      const remove = (kind: string, id: string, table: string, term = "current", key = "id") =>
        db.query(
          `select public.admin_hard_delete($1,$2,$3,(select updated_at from public.${table} where ${key} = $2 ${key === "receipt" ? "and term_id = $3" : ""}),'admin','Scenario test reason') result`,
          [kind, id, term],
        );
      const rows = async (sql: string) => (await db.query(sql)).rows;
      await db.exec("set role service_role");
      await expect(
        db.query(
          "select public.admin_hard_delete('project','first','current','2000-01-01','admin','Scenario test reason')",
        ),
      ).rejects.toMatchObject({ code: "PT409" });
      await remove("project", "first", "projects");
      expect(
        await rows("select receipt from expenses where term_id = 'current' order by receipt"),
      ).toEqual([{ receipt: "R-A" }, { receipt: "R-B" }]);
      expect(
        await rows("select label, actor, reason from admin_tombstones where entity_id = 'first'"),
      ).toEqual([{ label: "Published Project", actor: "admin", reason: "Scenario test reason" }]);
      expect(await rows("select id from admin_audit_log where entity_id = 'first'")).toEqual([]);
      expect(await rows("select id from projects where id = 'first'")).toEqual([]);

      await remove("expense", "R-A", "expenses", "current", "receipt");
      expect(await rows("select details from projects where id = 'second'")).toEqual([
        { details: { linkedReceipts: ["R-B"], budgetSpentCents: 1500 } },
      ]);
      expect(await rows("select term_id from expenses where receipt = 'R-A'")).toEqual([
        { term_id: "old" },
      ]);
      expect(
        await rows(
          "select coalesce(\"after\", \"before\")->>'term_id' as term from admin_audit_log where entity_id = 'R-A'",
        ),
      ).toEqual([{ term: "old" }]);

      await remove("meeting", "MEET-A", "meetings");
      expect(await rows("select meeting_id from meeting_attendance")).toEqual([
        { meeting_id: "MEET-B" },
      ]);
      expect(await rows("select id from admin_audit_log where entity_id like 'MEET-A:%'")).toEqual(
        [],
      );
      const deletedOfficer = await remove("officer", "OFF-A", "officers");
      expect(deletedOfficer.rows[0]?.result.storagePaths).toEqual([
        "officer-portraits/OFF-A/00000000-0000-4000-8000-000000000001.jpg",
      ]);
      expect(await rows("select officer_id, version from admin_accounts")).toEqual([
        { officer_id: null, version: 2 },
      ]);
      expect(await rows("select meeting_id from meeting_attendance")).toEqual([]);
      expect(await rows("select id from admin_audit_log where entity_id like '%:OFF-A'")).toEqual(
        [],
      );

      const deletedEvent = await remove("event", "EV-A", "events", "old");
      expect(deletedEvent.rows[0]?.result.storagePaths).toEqual([
        "/api/sandbox/admin-media/events/00000000-0000-4000-8000-000000000001.jpg",
      ]);
      expect(await rows("select event_id from event_images")).toEqual([{ event_id: "EV-C" }]);
      await remove("message", "MSG-A", "messages");
      await remove("record", "REC-A", "official_records");
      expect(
        await rows("select id from admin_audit_log where entity_id in ('REC-A','MSG-A')"),
      ).toEqual([]);

      await expect(remove("term", "current", "academic_terms")).rejects.toMatchObject({
        code: "PT409",
      });
      await db.exec("reset role");
      await db.exec(`
        insert into public.clearance_term_policies(council_id, term_id, mode, revision, authority_reference)
        values ('fte-ssc','old','all_payables',1,'fixture authority');
      `);
      await db.exec("set role service_role");
      await expect(remove("term", "old", "academic_terms", "old")).rejects.toMatchObject({
        code: "PT409",
        message: expect.stringContaining("protected administration records"),
      });
      expect(await rows("select id from events where id = 'EV-B'")).toEqual([{ id: "EV-B" }]);
      expect(await rows("select id from admin_tombstones where entity_id = 'old'")).toEqual([]);
      await db.exec("reset role");
      await db.exec("delete from public.clearance_term_policies where term_id = 'old'");
      await db.exec("set role service_role");
      await remove("term", "old", "academic_terms", "old");
      expect(await rows("select id from academic_terms")).toEqual([{ id: "current" }]);
      expect(await rows("select id from events")).toEqual([{ id: "EV-C" }]);
      expect(
        await rows(
          "select id from admin_audit_log where coalesce(\"after\", \"before\")->>'term_id' = 'old'",
        ),
      ).toEqual([]);
      expect(await rows("select term_id from term_funds")).toEqual([]);
      expect(
        await rows(
          "select id from admin_audit_log where entity_type = 'term_funds' and entity_id = 'old'",
        ),
      ).toEqual([]);
      expect(await rows("select count(*)::int as count from admin_tombstones")).toEqual([
        { count: 8 },
      ]);
      await db.exec("reset role");
      await expect(db.exec("delete from admin_audit_log")).rejects.toThrow("append-only");

      for (const name of readdirSync(directory)
        .filter(
          (name) => name.endsWith(".sql") && name > migrationName && name < scopedMigrationName,
        )
        .sort())
        await db.exec(migration(name));
      await db.exec(migration(scopedMigrationName));

      await db.exec(`
        create role unprivileged;
        update public.academic_terms
          set starts_on = '2000-01-01', ends_on = '2000-12-31' where id = 'current';
        insert into public.academic_terms
          (id, council_id, slug, academic_year, name, starts_on, ends_on, publication_status, is_current)
        select 'fallback', 'fte-ssc', 'fallback', '2026-2027', 'Second Semester',
          decision_date - 1, decision_date + 1, 'published', false
        from (select (clock_timestamp() at time zone 'Asia/Manila')::date decision_date) as today;
        insert into public.officers(id, council_id, term_id, name, portrait_path)
        values ('OFF-SCOPED', 'fte-ssc', 'current', 'Flagged officer',
                'officer-portraits/OFF-SCOPED/00000000-0000-4000-8000-000000000001.jpg'),
               ('OFF-SCOPED', 'fte-ssc', 'fallback', 'Fallback officer', null),
               ('OFF-STALE', 'fte-ssc', 'current', 'Stale officer', null);
      `);
      for (const role of ["anon", "authenticated", "unprivileged", "service_role"]) {
        expect(
          (
            await db.query("select has_function_privilege($1,$2,'EXECUTE') ok", [
              role,
              scopedSignature,
            ])
          ).rows,
        ).toEqual([{ ok: role === "service_role" }]);
      }

      const officerVersion = async (id: string, term: string): Promise<string> =>
        (
          await db.query(
            "select updated_at::text as version from public.officers where id=$1 and term_id=$2",
            [id, term],
          )
        ).rows[0].version;
      const scopedRemove = (id: string, term: string, version: string, kind = "officer") =>
        db.query(
          "select public.admin_hard_delete_scoped($1,$2,$3,$4,'admin','Scenario test reason') result",
          [kind, id, term, version],
        );
      const termChanged = { code: "PT409", message: "The current academic term changed." };
      const lifecycleLock = `
        select granted from pg_locks
        where locktype = 'advisory' and mode = 'ExclusiveLock' and objsubid = 1
          and classid::bigint = ((hashtextextended('fte-ssc:terms', 0) >> 32) & 4294967295)
          and objid::bigint = (hashtextextended('fte-ssc:terms', 0) & 4294967295)
      `;

      await db.exec("set role service_role");
      const staleVersion = await officerVersion("OFF-STALE", "current");
      const flaggedVersion = await officerVersion("OFF-SCOPED", "current");
      const fallbackVersion = await officerVersion("OFF-SCOPED", "fallback");
      await expect(scopedRemove("OFF-SCOPED", "fallback", fallbackVersion)).rejects.toMatchObject(
        termChanged,
      );
      await expect(
        scopedRemove("OFF-SCOPED", "current", flaggedVersion, "event"),
      ).rejects.toMatchObject({ code: "PT422" });

      await db.exec("begin; select set_config('fte.hard_delete_audit', 'off', true)");
      expect((await scopedRemove("OFF-SCOPED", "current", flaggedVersion)).rows).toEqual([
        {
          result: {
            id: "OFF-SCOPED",
            label: "Flagged officer",
            storagePaths: ["officer-portraits/OFF-SCOPED/00000000-0000-4000-8000-000000000001.jpg"],
          },
        },
      ]);
      expect(await rows(lifecycleLock)).toEqual([{ granted: true }]);
      expect(await rows("select current_setting('fte.hard_delete_audit', true) as value")).toEqual([
        { value: "off" },
      ]);
      await db.exec("commit");
      expect(await rows(lifecycleLock)).toEqual([]);
      expect(await rows("select term_id from officers where id = 'OFF-SCOPED'")).toEqual([
        { term_id: "fallback" },
      ]);
      expect(
        await rows(`
        select "after"->>'term_id' as term from admin_audit_log where entity_id = 'OFF-SCOPED'
      `),
      ).toEqual([{ term: "fallback" }]);
      expect(
        await rows("select label from admin_tombstones where entity_id = 'OFF-SCOPED'"),
      ).toEqual([{ label: "Flagged officer" }]);

      const switched = await rows(`
        select public.admin_manage_term('current', 'fallback',
          (select updated_at from public.academic_terms where id = 'fallback'))->>'ok' as ok
      `);
      expect(switched).toEqual([{ ok: "true" }]);
      await expect(scopedRemove("OFF-STALE", "current", staleVersion)).rejects.toMatchObject(
        termChanged,
      );
      expect(await rows("select id from officers where id = 'OFF-STALE'")).toEqual([
        { id: "OFF-STALE" },
      ]);
      expect(await rows("select id from admin_tombstones where entity_id = 'OFF-STALE'")).toEqual(
        [],
      );

      await db.exec("begin");
      await db.query(
        "select public.admin_hard_delete('officer','OFF-STALE','current',$1,'admin','Scenario test reason')",
        [staleVersion],
      );
      expect(await rows("select id from officers where id = 'OFF-STALE'")).toEqual([]);
      await db.exec("rollback");
      expect(await rows("select id from officers where id = 'OFF-STALE'")).toEqual([
        { id: "OFF-STALE" },
      ]);

      await db.exec("reset role; update public.academic_terms set is_current = false");
      await db.exec("set role service_role");
      expect((await scopedRemove("OFF-SCOPED", "fallback", fallbackVersion)).rows).toEqual([
        { result: { id: "OFF-SCOPED", label: "Fallback officer", storagePaths: [] } },
      ]);
      expect(await rows("select id from officers where id = 'OFF-SCOPED'")).toEqual([]);
    } finally {
      await db.close();
    }
  },
  30_000,
);

it.skipIf(!pgliteModule)(
  "changes the migrated hard delete to redact only identifiable official record links",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ pgliteModule!);
    const db = new PGlite();
    try {
      await db.exec(`
        create role anon;
        create role authenticated;
        create role service_role bypassrls;
        create role unprivileged;
        grant usage on schema public to anon, authenticated, service_role;
        create schema storage;
        create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
        create table storage.objects(id uuid primary key, bucket_id text, name text, created_at timestamptz default now());
      `);
      for (const name of readdirSync(directory)
        .filter((name) => name.endsWith(".sql") && name < recordLinksMigrationName)
        .sort()) {
        await db.exec(migration(name));
      }
      await db.exec(`
        insert into public.councils(id, name) values ('fte-ssc', 'FTE');
        insert into public.academic_terms
          (id, council_id, slug, academic_year, name, starts_on, ends_on, publication_status, is_current)
        values ('current', 'fte-ssc', 'current', '2026-2027', 'First Semester', '2026-08-01', '2026-12-31', 'published', true),
               ('old', 'fte-ssc', 'old', '2025-2026', 'First Semester', '2025-08-01', '2025-12-31', 'archived', false);
        insert into public.official_records(id, council_id, term_id, title, file_path)
        values ('42','fte-ssc','current','Official record','/documents/official.pdf'),
               ('42','fte-ssc','old','Earlier record','/documents/official.pdf'),
               ('SAME','fte-ssc','current','Shared path record','/documents/shared.pdf'),
               ('UNKNOWN','fte-ssc','current','Unknown competitor path','/documents/unknown.pdf'),
               ('Canonical.id','fte-ssc','current','Canonical record',chr(9)),
               ('odd:id','fte-ssc','current','Noncanonical record',null);
        insert into public.reports(id, council_id, term_id, title, file_path)
        values ('42','fte-ssc','current','Independent report','/documents/report.pdf'),
               ('SAME','fte-ssc','current','Shares official PDF','/documents/shared.pdf'),
               ('Canonical.id','fte-ssc','old','Other term competitor',null);
        insert into public.finance_documents(id, council_id, term_id, title, file_path)
        values ('42','fte-ssc','current','Independent finance document','/documents/finance.pdf'),
               ('UNKNOWN','fte-ssc','current','Unresolved finance document',chr(9));
        insert into public.expenses(receipt, council_id, term_id, description, amount_cents, file_path)
        values ('42','fte-ssc','current','Independent expense',100,'/documents/receipt.pdf'),
               ('NEXT','fte-ssc','current','Remaining receipt',200,'/documents/next.pdf');
      `);

      const recordLink = { id: "42", filePath: " /documents/official.pdf " };
      const reportLink = { id: "42", filePath: "/documents/report.pdf" };
      const retainedAfterRecords = [
        reportLink,
        { id: "42", filePath: "/documents/finance.pdf" },
        { id: "42", filePath: "/documents/receipt.pdf" },
        { id: "42" },
        { id: 42, filePath: "/documents/official.pdf" },
        { id: "42", filePath: { unexpected: true } },
        "opaque placeholder",
        null,
        { id: "SAME", filePath: "/documents/shared.pdf" },
        { id: "UNKNOWN", filePath: "/documents/unknown.pdf" },
        { id: "Canonical.id", filePath: "/documents/another.pdf" },
        { id: "odd:id", filePath: "/documents/odd:id.pdf" },
      ];
      const documents = [
        recordLink,
        ...retainedAfterRecords,
        { id: "Canonical.id", filePath: "\t/documents/Canonical.id.pdf\u00a0" },
        { id: "Canonical.id", filePath: null },
        { id: "odd:id" },
      ];
      const details = { documents, linkedReceipts: ["42", "NEXT"], budgetSpentCents: 300 };
      const opaqueDetails = { documents: recordLink };
      await db.query(
        `insert into public.projects(id, council_id, term_id, slug, name, status, details)
         values ('target','fte-ssc','current','target','Fixture project','Completed',$1::jsonb),
                ('old-project','fte-ssc','old','old-project','Other term project','Completed',$1::jsonb),
                ('opaque','fte-ssc','current','opaque','Opaque project','Completed',$2::jsonb)`,
        [JSON.stringify(details), JSON.stringify(opaqueDetails)],
      );
      await db.exec(`
        update public.projects set name = 'Renamed project' where id = 'target';
        insert into public.admin_audit_log(actor, action, entity_type, entity_id, "before", "after")
        select 'admin', 'projects.update', 'projects', 'historic-term-change',
          to_jsonb(previous_project), to_jsonb(next_project)
        from public.projects previous_project cross join public.projects next_project
        where previous_project.id = 'target' and next_project.id = 'old-project';
      `);

      const rows = async (sql: string, params?: string[]) => (await db.query(sql, params)).rows;
      const projectDetails = async (id: string) =>
        (await rows("select details from public.projects where id = $1", [id]))[0].details;
      const priorSnapshots = () =>
        rows(`select "before" -> 'details' as before_details, "after" -> 'details' as after_details
          from public.admin_audit_log where entity_id = 'target' and action = 'projects.update'
            and "before" ->> 'name' = 'Fixture project' and "after" ->> 'name' = 'Renamed project'`);
      const remove = (id: string, kind: "record" | "expense" = "record", scoped = true) => {
        const rpc = scoped ? "admin_hard_delete_scoped" : "admin_hard_delete";
        const target = kind === "record" ? "official_records where id" : "expenses where receipt";
        return rows(
          `select public.${rpc}(
            $1, $2, 'current',
            (select updated_at from public.${target} = $2 and term_id = 'current'),
            'admin', 'Scenario test reason') result`,
          [kind, id],
        );
      };

      await db.exec("set role service_role; begin");
      await remove("42");
      expect((await projectDetails("target")).documents).not.toContainEqual(reportLink);
      expect((await priorSnapshots())[0].before_details.documents).not.toContainEqual(reportLink);
      expect((await priorSnapshots())[0].after_details.documents).not.toContainEqual(reportLink);
      expect(await rows("select id from reports where id = '42'")).toEqual([{ id: "42" }]);
      await db.exec("rollback; reset role");

      await db.exec(migration(recordLinksMigrationName));
      for (const rpc of [signature, scopedSignature]) {
        for (const role of ["anon", "authenticated", "unprivileged", "service_role"]) {
          expect(
            await rows("select has_function_privilege($1,$2,'EXECUTE') ok", [role, rpc]),
          ).toEqual([{ ok: role === "service_role" }]);
        }
      }

      await db.exec("set role service_role; begin");
      await remove("42");
      expect((await projectDetails("target")).documents).not.toContainEqual(recordLink);
      await db.exec("rollback");
      expect(await projectDetails("target")).toEqual(details);
      expect(await priorSnapshots()).toEqual([{ before_details: details, after_details: details }]);
      expect(await rows("select entity_id from admin_tombstones")).toEqual([]);
      await expect(
        rows(`select public.admin_hard_delete_scoped(
          'record', '42', 'current', '2000-01-01', 'admin', 'Scenario test reason')`),
      ).rejects.toMatchObject({ code: "PT409" });

      expect(await remove("42")).toEqual([
        { result: { id: "42", label: "Official record", storagePaths: [] } },
      ]);
      expect(await remove("SAME")).toEqual([
        { result: { id: "SAME", label: "Shared path record", storagePaths: [] } },
      ]);
      await remove("UNKNOWN");
      await remove("Canonical.id", "record", false);
      await remove("odd:id");
      const cleanedDetails = { ...details, documents: retainedAfterRecords };
      expect(await projectDetails("target")).toEqual(cleanedDetails);
      expect(await priorSnapshots()).toEqual([
        { before_details: cleanedDetails, after_details: cleanedDetails },
      ]);
      expect(
        await rows(`select "before" -> 'details' as before_details, "after" -> 'details' as after_details
          from public.admin_audit_log where entity_id = 'historic-term-change'`),
      ).toEqual([{ before_details: cleanedDetails, after_details: details }]);
      expect(await projectDetails("old-project")).toEqual(details);
      expect(await projectDetails("opaque")).toEqual(opaqueDetails);
      expect(
        await rows(`select "after" -> 'details' as details
          from admin_audit_log where entity_id = 'old-project' and action = 'projects.insert'`),
      ).toEqual([{ details }]);
      expect(await rows("select term_id, id from official_records")).toEqual([
        { term_id: "old", id: "42" },
      ]);
      expect(await rows("select count(*)::int as count from admin_tombstones")).toEqual([
        { count: 5 },
      ]);

      await remove("42", "expense");
      const remainingDocuments = retainedAfterRecords.filter(
        (document) =>
          typeof document !== "object" || document === null || String(document.id) !== "42",
      );
      expect(await projectDetails("target")).toEqual({
        documents: remainingDocuments,
        linkedReceipts: ["NEXT"],
        budgetSpentCents: 200,
      });
      const expenseHistory = {
        ...cleanedDetails,
        documents: remainingDocuments,
        linkedReceipts: ["NEXT"],
      };
      expect(await priorSnapshots()).toEqual([
        { before_details: expenseHistory, after_details: expenseHistory },
      ]);
      expect(await projectDetails("old-project")).toEqual(details);
    } finally {
      await db.close();
    }
  },
  30_000,
);
