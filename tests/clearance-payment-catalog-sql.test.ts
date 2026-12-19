import { expect, it, vi, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase/env", () => ({
  getSupabaseEnv: () => ({ url: "https://synthetic.invalid", anonKey: "TEST-ANON" }),
  hasAnySupabaseConfiguration: () => true,
}));
vi.mock("../src/lib/supabase/service-role", () => ({ readServiceRoleKey: () => "TEST-SERVICE" }));
import { newPayable } from "../src/domain/payments-fixture";
import { savePayable } from "../src/server/payments/store";
import type { Payable } from "../src/domain/payments";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.skipIf(!process.env.CLEARANCE_PGLITE_MODULE).each(["fresh", "upgrade"])(
  "%s: real payable saves create only confirmed exact-term sources and scoped receipts stop after remapping",
  async (scenario) => {
    const { PGlite } = await import(/* @vite-ignore */ process.env.CLEARANCE_PGLITE_MODULE!);
    const db = new PGlite();
    const actor = "officer:00000000-0000-4000-8000-000000000010";
    const directory = new URL("../supabase/migrations/", import.meta.url);
    try {
      vi.stubEnv("NODE_ENV", "production");
      await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
grant usage on schema public to anon,authenticated,service_role;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());`);
      for (const file of readdirSync(directory)
        .filter(
          (name) =>
            name.endsWith(".sql") && name <= "20261110000016_clearance_payment_term_mapping.sql",
        )
        .sort())
        if (scenario === "fresh" || !file.startsWith("20261110000016"))
          await db.exec(readFileSync(new URL(file, directory), "utf8"));
      await db.exec(`revoke select on pg_catalog.pg_largeobject from public;
create role mapping_operator login noinherit;grant fte_clearance_operator to mapping_operator;
create role mapping_runtime login noinherit;grant fte_clearance_runtime to mapping_runtime;
insert into councils(id,name) values('fte-ssc','Synthetic FTE SSC'),('other','Other council');
insert into academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on) values
('term-a','fte-ssc','term-a','2026-2027','First Semester','2026-08-01','2026-12-20'),
('term-b','fte-ssc','term-b','2026-2027','Second Semester','2027-01-01','2027-05-20'),
('foreign-term','other','foreign-term','2026-2027','First Semester','2026-08-01','2026-12-20');
insert into admin_accounts(id,council_id,email,sections) values('00000000-0000-4000-8000-000000000010','fte-ssc','synthetic@example.invalid','{dashboard}');`);
      for (const term of ["term-a", "term-b"])
        for (const action of ["read", "configure"])
          await db.query(
            "insert into clearance_access_grants(subject,term_id,action) values($1,$2,$3)",
            [actor, term, action],
          );
      const rpc = async (config: unknown, version: number) => {
        await db.exec("set role service_role");
        try {
          return (
            await db.query("select council_payment_save_payable($1,$2,$3) result", [
              JSON.stringify(config),
              version,
              actor,
            ])
          ).rows[0].result;
        } finally {
          await db.exec("reset role");
        }
      };
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, options: RequestInit) => {
          expect(url).toBe("https://synthetic.invalid/rest/v1/rpc/council_payment_save_payable");
          const body = JSON.parse(String(options.body));
          try {
            return Response.json(await rpc(body.p_config, body.p_expected_version));
          } catch (error) {
            return Response.json({ message: (error as Error).message }, { status: 409 });
          }
        }),
      );
      const catalog = async (term: string) => {
        await db.exec(
          "set session authorization mapping_operator;begin;set local role fte_clearance_operator",
        );
        try {
          expect((await db.query("select clearance_assert_operator_acl() allowed")).rows).toEqual([
            { allowed: true },
          ]);
          await db.query("select set_config('request.jwt.claims',$1,true)", [
            JSON.stringify({
              role: "authenticated",
              sub: actor,
              clearance_subject: actor,
              clearance_session_epoch: "1",
            }),
          ]);
          return (
            await db.query("select clearance_operator_context($1,$2,$3) result", [
              actor,
              term,
              "template",
            ])
          ).rows[0].result.sources.payments;
        } finally {
          await db.exec("rollback;set session authorization postgres;reset role");
        }
      };
      const legacy = await savePayable(
        { ...newPayable(), title: "Synthetic dues", slug: "synthetic-dues" },
        actor,
      );
      expect(legacy).not.toHaveProperty("termId");
      const repair = readFileSync(
        new URL("20261110000016_clearance_payment_term_mapping.sql", directory),
        "utf8",
      );
      await db.exec(repair); // populated upgrade or idempotent fresh-install replay
      expect(
        (await db.query("select config from council_payables where id=$1", [legacy.id])).rows[0]
          .config,
      ).toEqual(legacy);
      expect(await catalog("term-a")).toEqual([]);
      await expect(savePayable({ ...legacy, termId: "term-a" }, actor)).rejects.toThrow();
      await expect(
        savePayable(
          { ...legacy, termId: "foreign-term", clearanceTermMappingConfirmed: true },
          actor,
        ),
      ).rejects.toThrow();
      await expect(
        savePayable({ ...legacy, termId: "missing", clearanceTermMappingConfirmed: true }, actor),
      ).rejects.toThrow();
      let mapped: Payable = await savePayable(
        { ...legacy, termId: "term-a", clearanceTermMappingConfirmed: true },
        actor,
      );
      expect(mapped).toMatchObject({ termId: "term-a", councilId: "fte-ssc", version: 2 });
      expect(mapped).not.toHaveProperty("clearanceTermMappingConfirmed");
      expect(await catalog("term-a")).toEqual([
        { id: mapped.id, label: mapped.title, version: 2, chargeCents: mapped.priceCents },
      ]);
      expect(await catalog("term-b")).toEqual([]);
      const audit = (
        await db.query(
          "select detail from council_payment_audit where payable_id=$1 order by created_at,id",
          [mapped.id],
        )
      ).rows;
      expect(
        audit.some(
          (row: { detail: { clearanceTermMappingConfirmed?: boolean } }) =>
            row.detail.clearanceTermMappingConfirmed === true,
        ),
      ).toBe(true);
      const { termId: _t, councilId: _c, ...oldClient } = mapped;
      void _t;
      void _c;
      mapped = await savePayable({ ...oldClient, title: "Ordinary title edit" }, actor);
      expect(mapped).toMatchObject({ termId: "term-a", councilId: "fte-ssc", version: 3 });
      await expect(savePayable({ ...oldClient, title: "Stale replay" }, actor)).rejects.toThrow();
      const template = {
        id: "template",
        revision: 1,
        termId: "term-a",
        requirements: [{ id: "dues", label: "Dues", kind: "payment", sourceId: mapped.id }],
        signoffRoles: [],
        sourcePlan: {
          templateId: "template",
          templateRevision: 1,
          termId: "term-a",
          status: "approved",
          approvedBy: actor,
          authorityReference: "Synthetic explicit policy approval",
          reviewedStudentIds: ["S-1"],
          bindings: [
            {
              requirementId: "dues",
              kind: "payment",
              sourceId: mapped.id,
              chargeCents: mapped.priceCents,
            },
          ],
        },
      };
      await db.query(
        "insert into clearance_template_versions(template_id,revision,term_id,definition) values('template',1,'term-a',$1)",
        [JSON.stringify(template)],
      );
      const caseId = "00000000-0000-4000-8000-000000000030";
      await db.query(
        "insert into clearance_cases(id,template_id,template_revision,term_id,student_id,state) values($1,'template',1,'term-a','S-1','{}')",
        [caseId],
      );
      const receipt = "00000000-0000-4000-8000-000000000040";
      await db.query(
        "insert into council_payment_submissions(id,payable_id,reference,student_id,method_key,transaction_reference,quantity,total_cents,payment_status,version,data) values($1,$2,'PAY-TEST-0001','S-1','cash','TEST',1,$3,'verified',1,$4)",
        [
          receipt,
          mapped.id,
          mapped.priceCents,
          JSON.stringify({
            id: receipt,
            payableId: mapped.id,
            identity: { studentId: "S-1" },
            paymentStatus: "verified",
            totalCents: mapped.priceCents,
            paidCents: mapped.priceCents,
          }),
        ],
      );
      const evidence = async () => {
        await db.exec(
          "set session authorization mapping_runtime;begin;set local role fte_clearance_runtime",
        );
        try {
          expect((await db.query("select clearance_assert_runtime_acl() allowed")).rows).toEqual([
            { allowed: true },
          ]);
          await db.query("select set_config('request.jwt.claims',$1,true)", [
            JSON.stringify({
              role: "authenticated",
              sub: actor,
              clearance_subject: actor,
              clearance_session_epoch: "1",
            }),
          ]);
          return (
            await db.query("select clearance_read_scoped_source($1,$2,'term-a','dues',$3) result", [
              caseId,
              actor,
              mapped.id,
            ])
          ).rows[0].result;
        } finally {
          await db.exec("rollback;set session authorization postgres;reset role");
        }
      };
      expect(JSON.stringify(await evidence())).toContain(receipt);
      mapped = await savePayable(
        { ...mapped, termId: "term-b", clearanceTermMappingConfirmed: true },
        actor,
      );
      expect(await catalog("term-a")).toEqual([]);
      expect(await catalog("term-b")).toHaveLength(1);
      await expect(evidence()).rejects.toThrow("Clearance source configuration needs review");
      const oldAuditCount = (await db.query("select count(*)::int n from council_payment_audit"))
        .rows[0].n;
      await expect(
        savePayable({ ...mapped, termId: null, councilId: null }, actor),
      ).rejects.toThrow();
      expect((await db.query("select count(*)::int n from council_payment_audit")).rows[0].n).toBe(
        oldAuditCount,
      );
      mapped = await savePayable(
        { ...mapped, termId: null, councilId: null, clearanceTermMappingConfirmed: true },
        actor,
      );
      expect(await catalog("term-b")).toEqual([]);
      await expect(evidence()).rejects.toThrow("Clearance source configuration needs review");
      expect(
        (
          await db.query("select count(*)::int n from council_payment_submissions where id=$1", [
            receipt,
          ])
        ).rows[0].n,
      ).toBe(1);
      // Metadata type changes cannot bypass explicit confirmation.
      await db.query(
        'update council_payables set config=config||\'{"termId":1,"councilId":"fte-ssc"}\'::jsonb where id=$1',
        [mapped.id],
      );
      await expect(
        rpc(
          { ...mapped, version: mapped.version + 1, termId: "1", councilId: "fte-ssc" },
          mapped.version,
        ),
      ).rejects.toThrow("confirmation");
      await expect(
        rpc(
          {
            ...mapped,
            version: mapped.version + 1,
            termId: "1",
            councilId: "fte-ssc",
            clearanceTermMappingConfirmed: true,
          },
          mapped.version,
        ),
      ).rejects.toThrow("existing");
      expect(await catalog("term-a")).toEqual([]);
      await expect(evidence()).rejects.toThrow("Clearance source configuration needs review");
    } finally {
      await db.close();
    }
  },
  30000,
);
