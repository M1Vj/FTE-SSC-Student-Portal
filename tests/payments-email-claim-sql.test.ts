/**
 * Single-connection PGlite verification for 20261216150000_payment_email_claim_stale_guard.sql (#449).
 * Covers advisory lock namespace parity, legacy 3-arg compatibility, reviewed-snapshot stale guard,
 * pre-#462 unconfirmed normalization, cooldown vs stale precedence, finish attempt fencing, and ACLs.
 */
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

type PGliteDb = {
  close(): Promise<void>;
  exec(sql: string): Promise<unknown>;
  query<T = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<{ rows: T[] }>;
};

const pgliteModule = process.env.CLEARANCE_PGLITE_MODULE;
const migrationsDir = new URL("../supabase/migrations/", import.meta.url);
const targetMigration = "20261216150000_payment_email_claim_stale_guard.sql";
const claimSignature =
  "public.council_payment_email_claim(uuid,jsonb,boolean,text,text,boolean,boolean)";
const finishSignature = "public.council_payment_email_finish(uuid,jsonb)";

const PAYABLE_ID = "11111111-1111-4111-8111-111111111111";
const SUBMISSION_ID = "22222222-2222-4222-8222-222222222222";
const INELIGIBLE_SUBMISSION_ID = "33333333-3333-4333-8333-333333333333";

function orderedMigrations(): string[] {
  return readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();
}

async function createDb(scenario: "fresh" | "upgrade"): Promise<PGliteDb> {
  const { PGlite } = await import(/* @vite-ignore */ pgliteModule!);
  const db: PGliteDb = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());
  `);
  const files = orderedMigrations();
  expect(files).toContain(targetMigration);
  for (const file of files) {
    if (scenario === "upgrade" && file === targetMigration) continue;
    await db.exec(readFileSync(new URL(file, migrationsDir), "utf8"));
  }
  await db.exec(`
    insert into public.council_payables(id, slug, version, config)
    values (
      '${PAYABLE_ID}'::uuid,
      'synthetic-payment-claim',
      1,
      '{"id":"${PAYABLE_ID}","slug":"synthetic-payment-claim","version":1,"status":"open"}'::jsonb
    );
    insert into public.council_payment_submissions(
      id, payable_id, reference, student_id, method_key, transaction_reference,
      quantity, total_cents, payment_status, version, data
    )
    values (
      '${SUBMISSION_ID}'::uuid,
      '${PAYABLE_ID}'::uuid,
      'PAY-4490-0001',
      'S-449',
      'gcash',
      'TX-449-0001',
      1,
      45000,
      'verified',
      1,
      '{"receiptEmailConsent":"true","identity":{"studentId":"S-449","email":"payer@example.invalid"}}'::jsonb
    ),
    (
      '${INELIGIBLE_SUBMISSION_ID}'::uuid,
      '${PAYABLE_ID}'::uuid,
      'PAY-4490-0002',
      'S-450',
      'gcash',
      'TX-449-0002',
      1,
      45000,
      'verified',
      1,
      '{"receiptEmailConsent":"false","identity":{"studentId":"S-450","email":"payer2@example.invalid"}}'::jsonb
    );
  `);
  if (scenario === "upgrade") {
    // Seed a pre-#462 delivery row without an 'unconfirmed' property before applying 20261216150000.
    await db.exec(`
      insert into public.council_payment_email_deliveries(submission_id, data)
      values (
        '${SUBMISSION_ID}'::uuid,
        '{"status":"failed","reason":"pre-462 refusal","at":"2026-12-01T00:00:00Z","attempt":"pre-462-attempt"}'::jsonb
      );
    `);
    await db.exec(readFileSync(new URL(targetMigration, migrationsDir), "utf8"));
  }
  return db;
}

async function asRole<T>(db: PGliteDb, role: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role ${role}`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}

function attemptPayload(attempt: string, at = new Date().toISOString(), status = "sending") {
  return {
    status,
    reason: "Receipt delivery is in progress or unconfirmed.",
    at,
    attempt,
  };
}

describe.skipIf(!pgliteModule)("council_payment_email_claim stale guard SQL (#449)", () => {
  it("verifies advisory lock namespace parity, FOR UPDATE locking, single overload, and ACLs", async () => {
    const db = await createDb("fresh");
    try {
      // Single overload for PostgREST PGRST203 safety
      const overloads = await db.query<{ sig: string; def: string }>(`
          select oid::regprocedure::text as sig, pg_get_functiondef(oid) as def
          from pg_proc
          where pronamespace = 'public'::regnamespace
            and proname in ('council_payment_email_claim', 'council_payment_email_finish')
          order by sig
        `);
      expect(overloads.rows.map((row) => row.sig)).toEqual([
        "council_payment_email_claim(uuid,jsonb,boolean,text,text,boolean,boolean)",
        "council_payment_email_finish(uuid,jsonb)",
      ]);

      // Both functions must use the exact hyphenated baseline advisory lock key and FOR UPDATE
      for (const row of overloads.rows) {
        expect(row.def).toContain("pg_advisory_xact_lock");
        expect(row.def).toContain("hashtextextended('council-payment-email:'");
        expect(row.def).not.toContain("council_payment_email:");
        expect(row.def.toLowerCase()).toContain("for update");
      }

      // ACL verification across public and all application/clearance roles
      for (const sig of [claimSignature, finishSignature]) {
        const publicPriv = await db.query<{ allowed: boolean }>(
          "select has_function_privilege('public', to_regprocedure($1), 'EXECUTE') as allowed",
          [sig],
        );
        expect(publicPriv.rows[0]?.allowed, `public EXECUTE on ${sig}`).toBe(false);

        for (const role of [
          "anon",
          "authenticated",
          "fte_clearance_runtime",
          "fte_clearance_operator",
          "service_role",
        ]) {
          const priv = await db.query<{ allowed: boolean }>(
            "select has_function_privilege($1, to_regprocedure($2), 'EXECUTE') as allowed",
            [role, sig],
          );
          expect(priv.rows[0]?.allowed, `${role} EXECUTE on ${sig}`).toBe(role === "service_role");
        }
      }

      // Runtime enforcement: non-service roles fail with 42501 on both RPCs
      for (const role of [
        "anon",
        "authenticated",
        "fte_clearance_runtime",
        "fte_clearance_operator",
      ]) {
        await asRole(db, role, async () => {
          await expect(
            db.query("select public.council_payment_email_claim($1::uuid, $2::jsonb, false)", [
              SUBMISSION_ID,
              JSON.stringify(attemptPayload("denied-claim")),
            ]),
          ).rejects.toMatchObject({ code: "42501" });
          await expect(
            db.query("select public.council_payment_email_finish($1::uuid, $2::jsonb)", [
              SUBMISSION_ID,
              JSON.stringify(attemptPayload("denied-finish", "2026-12-08T00:00:00Z", "sent")),
            ]),
          ).rejects.toMatchObject({ code: "42501" });
        });
      }
    } finally {
      await db.close();
    }
  }, 30_000);

  it("preserves legacy 3-arg compatibility (raw p_data on claim, SQL NULL on decline) and eligibility guard", async () => {
    const db = await createDb("fresh");
    try {
      await asRole(db, "service_role", async () => {
        // Ineligible submission fails closed
        await expect(
          db.query("select public.council_payment_email_claim($1::uuid, $2::jsonb, false)", [
            INELIGIBLE_SUBMISSION_ID,
            JSON.stringify(attemptPayload("ineligible-1")),
          ]),
        ).rejects.toThrow("receipt email not eligible");

        // 3-arg first claim succeeds and returns raw p_data
        const first = attemptPayload("legacy-1");
        const claim1 = await db.query<{ result: Record<string, unknown> | null }>(
          "select public.council_payment_email_claim($1::uuid, $2::jsonb, false) as result",
          [SUBMISSION_ID, JSON.stringify(first)],
        );
        expect(claim1.rows[0]?.result).toEqual(first);

        // 3-arg second claim with p_retry=false returns SQL NULL
        const claim2 = await db.query<{ result: Record<string, unknown> | null }>(
          "select public.council_payment_email_claim($1::uuid, $2::jsonb, false) as result",
          [SUBMISSION_ID, JSON.stringify(attemptPayload("legacy-2"))],
        );
        expect(claim2.rows[0]?.result).toBeNull();

        // 3-arg retry inside 1-minute sending cooldown returns SQL NULL
        const claim3 = await db.query<{ result: Record<string, unknown> | null }>(
          "select public.council_payment_email_claim($1::uuid, $2::jsonb, true) as result",
          [SUBMISSION_ID, JSON.stringify(attemptPayload("legacy-3"))],
        );
        expect(claim3.rows[0]?.result).toBeNull();

        // Finish first attempt as failed -> 3-arg retry succeeds with raw p_data
        const failed = { ...first, status: "failed", reason: "refused" };
        await db.query("select public.council_payment_email_finish($1::uuid, $2::jsonb)", [
          SUBMISSION_ID,
          JSON.stringify(failed),
        ]);
        const fourth = attemptPayload("legacy-4");
        const claim4 = await db.query<{ result: Record<string, unknown> | null }>(
          "select public.council_payment_email_claim($1::uuid, $2::jsonb, true) as result",
          [SUBMISSION_ID, JSON.stringify(fourth)],
        );
        expect(claim4.rows[0]?.result).toEqual(fourth);

        // Stale finish from legacy-1 cannot overwrite legacy-4
        await db.query("select public.council_payment_email_finish($1::uuid, $2::jsonb)", [
          SUBMISSION_ID,
          JSON.stringify({ ...first, status: "sent", reason: "" }),
        ]);
        const stored = await db.query<{ data: Record<string, unknown> }>(
          "select data from public.council_payment_email_deliveries where submission_id = $1::uuid",
          [SUBMISSION_ID],
        );
        expect(stored.rows[0]?.data).toEqual(fourth);
      });
    } finally {
      await db.close();
    }
  }, 30_000);

  it("enforces checked-mode snapshot semantics: missing evidence, reviewed absence, stale mismatches, and cooldown precedence", async () => {
    const db = await createDb("fresh");
    try {
      await asRole(db, "service_role", async () => {
        const callChecked = async (
          data: Record<string, unknown>,
          retry: boolean,
          expectedAttempt: string | null,
          expectedStatus: string | null,
          expectedUnconfirmed: boolean | null,
        ) => {
          const res = await db.query<{
            result: {
              claimed: boolean;
              reason: string | null;
              delivery: Record<string, unknown> | null;
            };
          }>(
            "select public.council_payment_email_claim($1::uuid, $2::jsonb, $3::boolean, $4::text, $5::text, $6::boolean, true) as result",
            [
              SUBMISSION_ID,
              JSON.stringify(data),
              retry,
              expectedAttempt,
              expectedStatus,
              expectedUnconfirmed,
            ],
          );
          return res.rows[0]!.result;
        };

        // Case 3: p_expected_status IS NULL fails closed with stale even when no row exists
        expect(await callChecked(attemptPayload("c-null"), true, null, null, null)).toEqual({
          claimed: false,
          reason: "stale",
          delivery: null,
        });

        // Unrecognized p_expected_status fails closed with stale
        expect(await callChecked(attemptPayload("c-bad"), true, null, "bogus", false)).toEqual({
          claimed: false,
          reason: "stale",
          delivery: null,
        });

        // Case 4a: 'none' rejects non-null attempt or unconfirmed=true even when no row exists
        expect(
          await callChecked(attemptPayload("c-none-att"), true, "att-1", "none", false),
        ).toEqual({
          claimed: false,
          reason: "stale",
          delivery: null,
        });
        expect(await callChecked(attemptPayload("c-none-unc"), true, null, "none", true)).toEqual({
          claimed: false,
          reason: "stale",
          delivery: null,
        });

        // Case 4b: explicitly reviewed absence claims when no row exists
        const first = attemptPayload("att-1");
        expect(await callChecked(first, true, null, "none", false)).toEqual({
          claimed: true,
          reason: null,
          delivery: first,
        });

        // Case 4c: 'none' fails closed with stale once a row exists
        expect(await callChecked(attemptPayload("att-2"), true, null, "none", false)).toEqual({
          claimed: false,
          reason: "stale",
          delivery: first,
        });

        // Case 6 (stale beats cooldown): mismatched attempt/status/unconfirmed on active 'sending' row
        // inside 1-minute cooldown MUST return reason='stale' (NOT 'cooldown')
        expect(
          await callChecked(attemptPayload("att-wrong-id"), true, "wrong-att", "sending", false),
        ).toEqual({
          claimed: false,
          reason: "stale",
          delivery: first,
        });
        expect(
          await callChecked(attemptPayload("att-wrong-st"), true, "att-1", "failed", false),
        ).toEqual({
          claimed: false,
          reason: "stale",
          delivery: first,
        });
        expect(
          await callChecked(attemptPayload("att-wrong-unc"), true, "att-1", "sending", true),
        ).toEqual({
          claimed: false,
          reason: "stale",
          delivery: first,
        });
        expect(
          await callChecked(attemptPayload("att-empty-att"), true, "", "sending", false),
        ).toEqual({
          claimed: false,
          reason: "stale",
          delivery: first,
        });
        expect(
          await callChecked(attemptPayload("att-null-unc"), true, "att-1", "sending", null),
        ).toEqual({
          claimed: false,
          reason: "stale",
          delivery: first,
        });
        // p_retry=false on existing row returns stale in checked mode
        expect(
          await callChecked(attemptPayload("att-no-retry"), false, "att-1", "sending", false),
        ).toEqual({
          claimed: false,
          reason: "stale",
          delivery: first,
        });

        // Case 7 (P2-B5 cooldown preservation): MATCHING snapshot on active 'sending' row
        // within 1-minute window returns reason='cooldown' (NOT 'stale')
        expect(
          await callChecked(attemptPayload("att-cooldown-1"), true, "att-1", "sending", false),
        ).toEqual({
          claimed: false,
          reason: "cooldown",
          delivery: first,
        });

        // Also verify matching unconfirmed=true active 'sending' row inside 1-minute window
        const unconfirmedActive = {
          ...first,
          status: "sending",
          unconfirmed: true,
          reason: "The mail server response was lost after sending.",
        };
        await db.query("select public.council_payment_email_finish($1::uuid, $2::jsonb)", [
          SUBMISSION_ID,
          JSON.stringify(unconfirmedActive),
        ]);
        // Mismatched unconfirmed=false -> stale
        expect(
          await callChecked(attemptPayload("att-unc-mismatch"), true, "att-1", "sending", false),
        ).toEqual({
          claimed: false,
          reason: "stale",
          delivery: unconfirmedActive,
        });
        // Matched unconfirmed=true inside 1-minute window -> cooldown
        expect(
          await callChecked(attemptPayload("att-unc-cooldown"), true, "att-1", "sending", true),
        ).toEqual({
          claimed: false,
          reason: "cooldown",
          delivery: unconfirmedActive,
        });

        // Once cooldown expires (> 1 minute old), matching snapshot claims cleanly
        const expiredUnconfirmed = {
          ...unconfirmedActive,
          at: new Date(Date.now() - 120_000).toISOString(),
        };
        await db.query("select public.council_payment_email_finish($1::uuid, $2::jsonb)", [
          SUBMISSION_ID,
          JSON.stringify(expiredUnconfirmed),
        ]);
        const second = attemptPayload("att-2");
        expect(await callChecked(second, true, "att-1", "sending", true)).toEqual({
          claimed: true,
          reason: null,
          delivery: second,
        });

        // Finish att-2 as sent -> stale att-1 cannot claim; matching att-2 sent can resend
        const sent = { ...second, status: "sent", reason: "" };
        await db.query("select public.council_payment_email_finish($1::uuid, $2::jsonb)", [
          SUBMISSION_ID,
          JSON.stringify(sent),
        ]);
        expect(
          await callChecked(attemptPayload("att-3-stale"), true, "att-2", "sending", false),
        ).toEqual({
          claimed: false,
          reason: "stale",
          delivery: sent,
        });
        const third = attemptPayload("att-3");
        expect(await callChecked(third, true, "att-2", "sent", false)).toEqual({
          claimed: true,
          reason: null,
          delivery: third,
        });
      });
    } finally {
      await db.close();
    }
  }, 30_000);

  it("normalizes pre-#462 delivery rows lacking an unconfirmed key on upgrade", async () => {
    const db = await createDb("upgrade");
    try {
      await asRole(db, "service_role", async () => {
        // Pre-#462 row has status='failed', attempt='pre-462-attempt', and NO 'unconfirmed' key
        const mismatch = await db.query<{
          result: { claimed: boolean; reason: string | null; delivery: Record<string, unknown> };
        }>(
          "select public.council_payment_email_claim($1::uuid, $2::jsonb, true, 'pre-462-attempt', 'failed', true, true) as result",
          [SUBMISSION_ID, JSON.stringify(attemptPayload("post-upgrade-mismatch"))],
        );
        expect(mismatch.rows[0]?.result).toEqual({
          claimed: false,
          reason: "stale",
          delivery: {
            status: "failed",
            reason: "pre-462 refusal",
            at: "2026-12-01T00:00:00Z",
            attempt: "pre-462-attempt",
          },
        });

        // Matching p_expected_unconfirmed=false claims cleanly
        const claimed = attemptPayload("post-upgrade-ok");
        const matched = await db.query<{
          result: { claimed: boolean; reason: string | null; delivery: Record<string, unknown> };
        }>(
          "select public.council_payment_email_claim($1::uuid, $2::jsonb, true, 'pre-462-attempt', 'failed', false, true) as result",
          [SUBMISSION_ID, JSON.stringify(claimed)],
        );
        expect(matched.rows[0]?.result).toEqual({
          claimed: true,
          reason: null,
          delivery: claimed,
        });
      });
    } finally {
      await db.close();
    }
  }, 30_000);
});
