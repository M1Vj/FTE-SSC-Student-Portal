import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

const directory = new URL("../supabase/migrations/", import.meta.url);
const migrationName = "20261201000401_legacy_document_delete.sql";
const migration = (name: string) => readFileSync(new URL(name, directory), "utf8");
const pglite = process.env.CLEARANCE_PGLITE_MODULE;
const deleteSql = "select public.admin_delete_legacy_document($1, $2, $3, $4) as result";
const reason = "Correct the catalog entry.";
const actor = "synthetic-admin";
const requestId = "legacy-document-sql-test";
const uploadId = "d0000000-0000-4000-8000-000000000001";

it("takes the term lifecycle lock before selecting the effective current term", () => {
  const sql = migration(migrationName);
  const lock = sql.indexOf("pg_advisory_xact_lock(hashtextextended('fte-ssc:terms', 0))");
  expect(lock).toBeGreaterThan(-1);
  expect(sql.indexOf("decision_date := (clock_timestamp()", lock)).toBeGreaterThan(lock);
  expect(sql.indexOf("delete from public.finance_documents", lock)).toBeGreaterThan(lock);
});

it.skipIf(!pglite)(
  "atomically deletes the exact current-term catalog entry and only its identifiable project links",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ pglite!);
    const db = new PGlite();
    try {
      await db.exec(`
        create role anon;
        create role authenticated;
        create role service_role bypassrls;
        grant usage on schema public to anon, authenticated, service_role;
        create schema storage;
        create table storage.buckets(
          id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
        );
        create table storage.objects(
          id uuid primary key, bucket_id text, name text, created_at timestamptz default now()
        );
      `);
      for (const name of readdirSync(directory)
        .filter((name) => name.endsWith(".sql") && name <= migrationName)
        .sort()) {
        await db.exec(migration(name));
      }
      await db.exec(`
        insert into public.councils(id, name) values ('fte-ssc', 'FTE'), ('other', 'Other');
        insert into public.academic_terms
          (id, council_id, slug, academic_year, name, starts_on, ends_on, publication_status, is_current)
        values
          ('flagged', 'fte-ssc', 'flagged', '2024-2025', 'First Semester', '2024-08-01', '2024-12-31', 'published', true),
          ('fallback', 'fte-ssc', 'fallback', '2026-2027', 'First Semester',
            (clock_timestamp() at time zone 'Asia/Manila')::date - 1,
            (clock_timestamp() at time zone 'Asia/Manila')::date + 1, 'published', false),
          ('foreign', 'other', 'foreign', '2026-2027', 'First Semester', '2026-08-01', '2026-12-31', 'published', true);

        insert into public.finance_documents(id, council_id, term_id, title, file_path, upload_bytes)
          values ('42', 'fte-ssc', 'flagged', 'Ledger 42', '/documents/42.pdf', null),
                 ('42', 'fte-ssc', 'fallback', 'Ledger 42', '/documents/42.pdf', null),
                 ('Ambiguous', 'fte-ssc', 'flagged', 'Ambiguous ledger', '/documents/shared.pdf', null),
                 ('Rollback', 'fte-ssc', 'flagged', 'Rollback ledger', '/documents/rollback.pdf', null),
                 ('Foreign', 'other', 'foreign', 'Foreign ledger', '/documents/foreign.pdf', null),
                 ('${uploadId}', 'fte-ssc', 'flagged', 'Uploaded ledger', null, 120);
        insert into storage.objects(id, bucket_id, name) values
          ('${uploadId}', 'council-documents', '${uploadId}.pdf');
        insert into public.reports(id, council_id, term_id, title, file_path)
          values ('42', 'fte-ssc', 'flagged', 'Report 42', 'https://test.invalid/42.pdf'),
                 ('Ambiguous', 'fte-ssc', 'flagged', 'Another entry for the shared PDF', '/documents/shared.pdf');
        insert into public.official_records(id, council_id, term_id, title, file_path)
          values ('42', 'fte-ssc', 'flagged', 'Official 42', '/documents/official-42.pdf'),
                 ('Ambiguous', 'fte-ssc', 'flagged', 'Unresolved file for the same ID', null);
        insert into public.expenses(receipt, council_id, term_id, description, amount_cents, file_path)
          values ('42', 'fte-ssc', 'flagged', 'Expense 42', 500, '/documents/expense-42.pdf');
        insert into public.projects(id, council_id, term_id, slug, name, status, details)
        values
          ('target', 'fte-ssc', 'flagged', 'target', 'Target', 'Completed',
             '{"description":"Keep this","linkedReceipts":["42"],"documents":[
                {"id":"42","filePath":"/documents/42.pdf","label":"Remove"},
                {"id":"42","filePath":"https://test.invalid/42.pdf","label":"Report"},
                {"id":"42","filePath":"/documents/official-42.pdf","label":"Official"},
                {"id":"42","filePath":"/documents/expense-42.pdf","label":"Expense"},
                {"id":42,"filePath":"/documents/42.pdf","label":"Numeric JSON value"},
                {"id":"42","label":"Missing URL"},
                {"id":"different","filePath":"/documents/42.pdf","label":"Shared URL"},
                {"id":"Ambiguous","filePath":"/documents/shared.pdf","label":"Ambiguous"},
                null,
                {"id":"Rollback","filePath":"/documents/rollback.pdf","label":"Rollback"}]}'),
          ('fallback-project', 'fte-ssc', 'fallback', 'fallback-project', 'Fallback', 'Completed',
             '{"documents":[{"id":"42","filePath":"/documents/42.pdf","label":"Other term"}]}'),
          ('foreign-project', 'other', 'foreign', 'foreign-project', 'Alien', 'Completed',
             '{"documents":[{"id":"42","filePath":"/documents/42.pdf","label":"Other council"}]}');

        create function public.test_reject_rollback_link_update() returns trigger language plpgsql
          as $$ begin
            if old.details -> 'documents' @> '[{"id":"Rollback"}]'::jsonb
              and not (new.details -> 'documents' @> '[{"id":"Rollback"}]'::jsonb) then
              raise exception 'Synthetic project update failure';
            end if;
            return new;
          end $$;
        create trigger test_reject_rollback_link_update before update on public.projects
          for each row execute function public.test_reject_rollback_link_update();
      `);

      const signature = "public.admin_delete_legacy_document(text,text,text,text)";
      for (const [role, canExecute] of [
        ["anon", false],
        ["authenticated", false],
        ["service_role", true],
      ]) {
        const { rows } = await db.query(
          "select has_function_privilege($1, $2, 'EXECUTE') as allowed",
          [role, signature],
        );
        expect(rows).toEqual([{ allowed: canExecute }]);
      }
      await db.exec("set role service_role");
      const deleteEntry = async (section: string, termId: string, id: string, title: string) =>
        (await db.query(deleteSql, [section, termId, id, title])).rows[0];
      await expect(deleteEntry("finances", "flagged", "42", "Ledger 42")).rejects.toMatchObject({
        code: "PT422",
      });
      await db.query("select set_config('request.headers', $1, false)", [
        JSON.stringify({
          "x-admin-actor": actor,
          "x-request-id": requestId,
          "x-admin-reason-b64": Buffer.from(reason).toString("base64"),
        }),
      ]);
      const termChanged = { result: { status: "term_changed" } };
      const entryChanged = { result: { status: "entry_changed" } };
      await db.exec("begin");
      expect(await deleteEntry("finances", "fallback", "42", "Ledger 42")).toEqual(termChanged);
      expect(
        (
          await db.query(`
          select exists (select 1 from pg_locks
            where locktype = 'advisory' and granted
              and classid::bigint = ((hashtextextended('fte-ssc:terms', 0) >> 32) & 4294967295)
              and objid::bigint = (hashtextextended('fte-ssc:terms', 0) & 4294967295)
              and objsubid = 1) as locked
        `)
        ).rows,
      ).toEqual([{ locked: true }]);
      await db.exec("rollback");
      expect(await deleteEntry("finances", "foreign", "Foreign", "Foreign ledger")).toEqual(
        termChanged,
      );
      expect(await deleteEntry("finances", "flagged", "42", "ledger 42")).toEqual(entryChanged);
      expect(await deleteEntry("finances", "flagged", uploadId, "Uploaded ledger")).toEqual(
        entryChanged,
      );
      await expect(
        deleteEntry("official_records", "flagged", "42", "Official 42"),
      ).rejects.toMatchObject({
        code: "PT422",
      });

      const deleted = { result: { status: "deleted", projectsChanged: true } };
      expect(await deleteEntry("finances", "flagged", "42", "Ledger 42")).toEqual(deleted);
      expect(await deleteEntry("finances", "flagged", "42", "Ledger 42")).toEqual(entryChanged);
      expect(await deleteEntry("finances", "flagged", "Ambiguous", "Ambiguous ledger")).toEqual({
        result: { status: "deleted", projectsChanged: false },
      });
      expect(await deleteEntry("records", "flagged", "42", "Report 42")).toEqual(deleted);
      await expect(
        deleteEntry("finances", "flagged", "Rollback", "Rollback ledger"),
      ).rejects.toThrow("Synthetic project update failure");

      await db.exec("reset role");
      const { rows: projects } = await db.query(
        "select id, details from public.projects order by id",
      );
      expect(projects).toEqual([
        {
          id: "fallback-project",
          details: {
            documents: [{ id: "42", filePath: "/documents/42.pdf", label: "Other term" }],
          },
        },
        {
          id: "foreign-project",
          details: {
            documents: [{ id: "42", filePath: "/documents/42.pdf", label: "Other council" }],
          },
        },
        {
          id: "target",
          details: {
            description: "Keep this",
            linkedReceipts: ["42"],
            documents: [
              { id: "42", filePath: "/documents/official-42.pdf", label: "Official" },
              { id: "42", filePath: "/documents/expense-42.pdf", label: "Expense" },
              { id: 42, filePath: "/documents/42.pdf", label: "Numeric JSON value" },
              { id: "42", label: "Missing URL" },
              { id: "different", filePath: "/documents/42.pdf", label: "Shared URL" },
              { id: "Ambiguous", filePath: "/documents/shared.pdf", label: "Ambiguous" },
              null,
              { id: "Rollback", filePath: "/documents/rollback.pdf", label: "Rollback" },
            ],
          },
        },
      ]);
      expect((await db.query("select id from storage.objects")).rows).toEqual([{ id: uploadId }]);
      expect((await db.query("select id from public.official_records order by id")).rows).toEqual([
        { id: "42" },
        { id: "Ambiguous" },
      ]);
      expect((await db.query("select receipt from public.expenses")).rows).toEqual([
        { receipt: "42" },
      ]);
      expect((await db.query("select id from public.reports")).rows).toEqual([{ id: "Ambiguous" }]);
      expect((await db.query("select id from public.finance_documents order by id")).rows).toEqual([
        { id: "42" },
        { id: "Foreign" },
        { id: "Rollback" },
        { id: uploadId },
      ]);

      const { rows: audit } = await db.query(
        `select action, entity_id, actor, request_id, reason from public.admin_audit_log
          where request_id = $1 order by action, entity_id`,
        [requestId],
      );
      expect(audit).toEqual(
        [
          ["finance_documents.delete", "42"],
          ["finance_documents.delete", "Ambiguous"],
          ["projects.update", "target"],
          ["projects.update", "target"],
          ["reports.delete", "42"],
        ].map(([action, entity_id]) => ({
          action,
          entity_id,
          actor,
          request_id: requestId,
          reason,
        })),
      );

      await db.exec(`
        insert into public.reports(id, council_id, term_id, title, file_path) values
          ('No-catalog-URL', 'fte-ssc', 'flagged', 'Report without a file URL', null),
          ('No-project-URL', 'fte-ssc', 'flagged', 'Report with a file URL', '/documents/report.pdf');
        insert into public.finance_documents(id, council_id, term_id, title, file_path) values
          ('Blank-finance-URL', 'fte-ssc', 'flagged', 'Finance record without a file URL', chr(9));
        insert into public.projects(id, council_id, term_id, slug, name, status, published, details)
        values ('legacy-links', 'fte-ssc', 'flagged', 'legacy-links', 'Legacy links', 'Completed', true,
          '{"documents":[
            {"id":"No-catalog-URL","filePath":"/documents/old-location.pdf","label":"Independent project file"},
            {"id":"No-catalog-URL","label":"URL-less report reference"},
            {"id":"Blank-finance-URL","filePath":"/documents/finance.pdf","label":"Independent finance file"},
            {"id":"Blank-finance-URL","filePath":"\\u00a0\\t","label":"Blank finance reference"},
            {"id":"No-project-URL","filePath":"\\t/documents/report.pdf\\u2028","label":"Padded report reference"},
            {"id":"No-project-URL","label":"Project URL missing"},
            {"id":"No-project-URL","filePath":"/documents/different.pdf","label":"Different file"},
            {"id":"unrelated","filePath":"/documents/old-location.pdf","label":"Unrelated"}]}');
      `);
      await db.exec("set role service_role");
      expect(
        await deleteEntry("records", "flagged", "No-catalog-URL", "Report without a file URL"),
      ).toEqual(deleted);
      expect(
        await deleteEntry(
          "finances",
          "flagged",
          "Blank-finance-URL",
          "Finance record without a file URL",
        ),
      ).toEqual(deleted);
      expect(
        await deleteEntry("records", "flagged", "No-project-URL", "Report with a file URL"),
      ).toEqual(deleted);
      await db.exec("reset role; set role anon");
      expect(
        (
          await db.query(`select details -> 'documents' as documents from public.projects
          where id = 'legacy-links'`)
        ).rows,
      ).toEqual([
        {
          documents: [
            {
              id: "No-catalog-URL",
              filePath: "/documents/old-location.pdf",
              label: "Independent project file",
            },
            {
              id: "Blank-finance-URL",
              filePath: "/documents/finance.pdf",
              label: "Independent finance file",
            },
            { id: "No-project-URL", filePath: "/documents/different.pdf", label: "Different file" },
            { id: "unrelated", filePath: "/documents/old-location.pdf", label: "Unrelated" },
          ],
        },
      ]);
      await db.exec("reset role");

      await db.exec("set role service_role");
      const switched = await db.query(`
        select public.admin_manage_term('current', 'fallback', updated_at) as result
          from public.academic_terms where id = 'fallback'
      `);
      expect(switched.rows).toMatchObject([{ result: { ok: true } }]);
      expect(await deleteEntry("finances", "flagged", "Rollback", "Rollback ledger")).toEqual(
        termChanged,
      );
      await db.exec(
        "reset role; update public.academic_terms set is_current = false where id = 'fallback'; set role service_role",
      );
      expect(await deleteEntry("finances", "fallback", "42", "Ledger 42")).toEqual(deleted);

      await db.exec(`
        reset role;
        insert into public.reports(id, council_id, term_id, title, file_path) values
          ('Gone', 'fte-ssc', 'flagged', 'Deleted report', chr(9) || '/documents/gone.pdf'),
          ('Recreated', 'fte-ssc', 'flagged', 'Old report', '/documents/reused.pdf'),
          ('PR-OLD-003', 'fte-ssc', 'flagged', 'Independent published report', '/documents/PR-OLD-003.pdf');
        insert into public.official_records(id, council_id, term_id, title, file_path) values
          ('PR-OLD-001', 'fte-ssc', 'flagged', 'Deleted official record', chr(9)),
          ('PR-OLD-002', 'fte-ssc', 'flagged', 'Deleted official record with URL', '/documents/official.pdf'),
          ('PR-OLD-003', 'fte-ssc', 'flagged', 'Record sharing another publication', null);
        insert into public.projects(id, council_id, term_id, slug, name, status, published, details)
        values
          ('orphan-project', 'fte-ssc', 'flagged', 'orphan-project', 'Archived story', 'Completed', true,
            '{"documents":[{"id":"Gone","filePath":"\\t/documents/gone.pdf\\ufeff"},
                           {"id":"Gone","filePath":"/documents/different.pdf"},
                           {"id":"Gone"},{"id":"Recreated","filePath":"/documents/reused.pdf"},
                           {"id":"PR-OLD-001","filePath":"/documents/PR-OLD-001.pdf"},
                           {"id":"PR-OLD-001","filePath":"/documents/another-version.pdf"},
                           {"id":"PR-OLD-002","filePath":"/documents/official.pdf"},
                           {"id":"PR-OLD-003","filePath":"/documents/PR-OLD-003.pdf"}]}'),
          ('orphan-other-term', 'fte-ssc', 'fallback', 'orphan-other-term', 'Other story', 'Completed', true,
            '{"documents":[{"id":"Gone","filePath":"/documents/gone.pdf"}]}');
        delete from public.reports where term_id = 'flagged' and id in ('Gone', 'Recreated');
        delete from public.official_records where term_id = 'flagged'
          and id in ('PR-OLD-001', 'PR-OLD-002', 'PR-OLD-003');
        insert into public.reports(id, council_id, term_id, title, file_path)
          values ('Recreated', 'fte-ssc', 'flagged', 'Recreated report', '/documents/new.pdf');
      `);
      await db.exec(migration(migrationName));
      await db.exec(migration(migrationName));
      const { rows: repaired } = await db.query(`
        select id, details -> 'documents' as documents
        from public.projects where id in ('orphan-project', 'orphan-other-term') order by id
      `);
      expect(repaired).toEqual([
        { id: "orphan-other-term", documents: [{ id: "Gone", filePath: "/documents/gone.pdf" }] },
        {
          id: "orphan-project",
          documents: [
            { id: "Gone", filePath: "/documents/different.pdf" },
            { id: "Gone" },
            { id: "Recreated", filePath: "/documents/reused.pdf" },
            { id: "PR-OLD-001", filePath: "/documents/another-version.pdf" },
            { id: "PR-OLD-003", filePath: "/documents/PR-OLD-003.pdf" },
          ],
        },
      ]);
      const { rows: repairs } = await db.query(`
        select entity_id, reason from public.admin_audit_log
          where actor = 'migration:legacy-document-links'
      `);
      expect(repairs).toEqual(
        Array.from({ length: 3 }, () => ({
          entity_id: "orphan-project",
          reason: "Remove links to previously deleted catalog entries.",
        })),
      );
    } finally {
      await db.close();
    }
  },
  30_000,
);
