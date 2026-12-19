import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

const pgliteModule = process.env.CLEARANCE_PGLITE_MODULE;
const directory = new URL("../supabase/migrations/", import.meta.url);

it.skipIf(!pgliteModule)(
  "keeps expense key and excuse decision corrections atomic with their audit history",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ pgliteModule!);
    const db = new PGlite();
    try {
      await db.exec(`
        create role anon;
        create role authenticated;
        create role service_role bypassrls;
        grant usage on schema public to service_role;
        create schema storage;
        create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
        create table storage.objects(id uuid primary key, bucket_id text, name text, created_at timestamptz default now());
      `);
      for (const name of readdirSync(directory)
        .filter((file) => file.endsWith(".sql"))
        .sort())
        await db.exec(readFileSync(new URL(name, directory), "utf8"));

      await db.exec(`
        insert into public.councils(id, name) values ('fte-ssc', 'FTE');
        insert into public.academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on)
        values ('term','fte-ssc','term','2026-2027','First Semester','2026-08-01','2026-12-31'),
               ('other','fte-ssc','other','2026-2027','Second Semester','2027-01-01','2027-06-30');
        insert into public.expenses(receipt,term_id,council_id,amount_cents,status,posted_on)
        values ('OR-2026-901','term','fte-ssc',100,'Approved',null),
               ('OR-2026-902','term','fte-ssc',250,'Approved',null),
               ('OR-2026-903','term','fte-ssc',20,'Published','2026-10-01'),
               ('OR-2026-901','other','fte-ssc',180,'Approved',null),
               ('OR-2026-904','other','fte-ssc',50,'Approved',null);
        insert into public.projects(id,term_id,council_id,slug,name,status,published,details)
        values ('project','term','fte-ssc','project','Project','Proposed',false,
          '{"linkedReceipts":["OR-2026-902","OR-2026-901"],"budgetSpentCents":350}'),
          ('other-project','other','fte-ssc','other-project','Other','Proposed',false,
          '{"linkedReceipt":"OR-2026-901","budgetSpentCents":180}');
      `);
      const change = (from: string, to: string) =>
        db.query(
          "update expenses set receipt = $2, amount_cents = 175 where term_id = 'term' and receipt = $1",
          [from, to],
        );
      await expect(change("OR-2026-901", "OR-2026-902")).rejects.toMatchObject({ code: "23505" });
      await expect(change("OR-2026-903", "OR-2026-904")).rejects.toThrow("Only draft receipt");
      const firstAudit = (
        await db.query(
          "select * from admin_audit_log where entity_id = 'OR-2026-901' and \"after\"->>'term_id' = 'term'",
        )
      ).rows[0];
      expect(firstAudit).toBeDefined();
      await change("OR-2026-901", "OR-2026-904");
      expect((await db.query("select id, details from projects order by id")).rows).toEqual([
        { id: "other-project", details: { linkedReceipt: "OR-2026-901", budgetSpentCents: 180 } },
        {
          id: "project",
          details: { linkedReceipts: ["OR-2026-902", "OR-2026-904"], budgetSpentCents: 425 },
        },
      ]);
      const audits = (
        await db.query(
          "select * from admin_audit_log where entity_type = 'expenses' and entity_id = 'OR-2026-904'",
        )
      ).rows;
      expect(audits).toEqual(
        expect.arrayContaining([
          { ...(firstAudit as object), entity_id: "OR-2026-904" },
          expect.objectContaining({
            action: "expenses.update",
            before: expect.objectContaining({ receipt: "OR-2026-901" }),
          }),
        ]),
      );
      expect(
        (
          await db.query(
            "select \"after\"->>'term_id' as term from admin_audit_log where entity_id='OR-2026-901'",
          )
        ).rows,
      ).toEqual([{ term: "other" }]);
      await expect(db.exec("update admin_audit_log set entity_id='fake'")).rejects.toThrow(
        "append-only",
      );
      await db.exec(
        "insert into council_payment_settings_audit(actor, version) values ('officer', 1)",
      );
      await expect(
        db.exec("update council_payment_settings_audit set version = 2"),
      ).rejects.toThrow("append-only");
      await db.exec(
        "update expenses set status='Voided' where term_id='term' and receipt='OR-2026-904'",
      );
      await expect(change("OR-2026-904", "OR-2026-905")).rejects.toThrow(
        "Voided expenses can't be corrected",
      );
      await expect(
        db.exec(
          "update expenses set description='changed' where term_id='term' and receipt='OR-2026-904'",
        ),
      ).rejects.toThrow("Voided expenses can't be corrected");

      const eventId = randomUUID();
      const excuseId = randomUUID();
      const code = eventId.replaceAll("-", "");
      await db.query("insert into event_attendance_events(id,code,data) values ($1,$2,'{}')", [
        eventId,
        code,
      ]);
      await db.query(
        "insert into event_attendance_excuses(id,event_id,reference,student_id,data) values ($1,$2,$3,'E-01',$4)",
        [
          excuseId,
          eventId,
          `FTEEX1:${"a".repeat(43)}`,
          { id: excuseId, status: "Submitted", revision: 1 },
        ],
      );
      const decide = async (revision: number, approved: boolean, reason: string, actor: string) =>
        (
          await db.query("select public.mutate_event_excuse($1,'decide',$2,$3) as result", [
            code,
            { id: excuseId, revision, approved, reason },
            actor,
          ])
        ).rows[0]?.result;
      await db.exec("set role service_role");
      expect(await decide(1, true, "Original reason", "officer")).toMatchObject({
        excuse: { status: "Approved", revision: 2 },
      });
      expect(await decide(2, false, "Corrected reason", "super-admin")).toMatchObject({
        error: "Corrections are turned off in Settings.",
      });
      await db.exec("reset role");
      await db.exec(`
        insert into admin_settings(council_id,allow_corrections) values ('fte-ssc',true)
        on conflict (council_id) do update set allow_corrections = true;
        set role service_role;
      `);
      for (const reason of ["", "         ", "Short", "a".repeat(501)])
        expect(await decide(2, false, reason, "super-admin")).toMatchObject({ error: /10 to 500/ });
      expect(await decide(2, false, "Corrected reason", "super-admin")).toMatchObject({
        excuse: { status: "Rejected", revision: 3 },
      });
      expect(await decide(2, true, "Outdated reason", "officer")).toMatchObject({
        error: /changed/,
      });
      await db.exec("reset role");
      expect(
        (
          await db.query(
            "select action, actor, reason, snapshot->>'status' as status from event_attendance_audit order by occurred_at",
          )
        ).rows,
      ).toEqual([
        {
          action: "excuse-decision",
          actor: "officer",
          reason: "Original reason",
          status: "Approved",
        },
        {
          action: "excuse-correction",
          actor: "super-admin",
          reason: "Corrected reason",
          status: "Rejected",
        },
      ]);
    } finally {
      await db.close();
    }
  },
  30_000,
);
