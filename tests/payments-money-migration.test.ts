import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read = (name: string) =>
  readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8");

describe("payments money-fix SQL contracts (static; behaviour is probed with PGlite)", () => {
  it("PM-04: the duplicate guard and officer search use the canonical reference", () => {
    const sql = read("20261025000111_council_payments_reference_canonical.sql");
    expect(sql).toContain("drop index public.council_payment_transaction_in_use");
    const canonical =
      "upper(regexp_replace(normalize(transaction_reference, NFKC), '[^A-Za-z0-9]', '', 'g'))";
    expect(sql).toContain(
      `create unique index council_payment_transaction_in_use on public.council_payment_submissions(\n  method_key, ${canonical}\n) where payment_status<>'rejected'`,
    );
    expect(sql).toContain(`check (${canonical} <> '') not valid`);
    expect(sql).toContain(
      "reference_query text := upper(regexp_replace(normalize(coalesce(p_query,''), NFKC), '[^A-Za-z0-9]', '', 'g'))",
    );
    expect(sql).toContain("strpos(transaction_reference, reference_query)>0");
    expect(sql).toContain("from public,anon,authenticated");
    expect(sql).toContain("to service_role");
  });
  it("PM-02/PM-03/H-3/M-8: close-out reconciles, history is append-only, remittances stay open", () => {
    const sql = read("20261025000112_council_payments_reconcile.sql");
    const fn = sql.split("create or replace function public.council_payment_collection_change")[1];
    expect(fn).toContain("p_action not in ('remittance','correct_remittance')");
    expect(fn).toContain("if pending_count > 0 then raise exception");
    expect(fn).not.toContain("jsonb_array_length(records->'remittances')=0");
    expect(fn).toContain(
      "'verifiedCents',verified_cents,'remittedCents',remitted_cents,'varianceCents',verified_cents-remitted_cents",
    );
    expect(fn).toContain("'closedOutBy',p_actor");
    expect(fn).toContain("length(reason) not between 10 and 500");
    expect(fn).toContain("length(reason) not between 10 and 1000");
    expect(fn).not.toContain("on conflict(payable_id)");
    expect(sql).toContain("array['remittances','remittanceCorrections','audit']");
    expect(sql).toMatch(
      /create trigger council_payment_records_closed before insert or update on public\.council_payment_collection_records for each row execute function public\.council_payment_records_guard\(\);/,
    );
    expect(sql).toContain(
      "revoke all on function public.council_payment_records_guard() from public,anon,authenticated",
    );
  });
  it("H-4: closed-collection submission corrections need 10 to 1000 characters", () => {
    const sql = read("20261025000113_council_payments_correction_reason.sql");
    expect(sql).toContain("create or replace function public.council_payment_closed_guard()");
    expect(sql).toContain("not between 10 and 1000");
    expect(sql).not.toContain("not between 5 and 1000");
    expect(sql).toContain("audited correction must preserve historical audit prefix");
  });
  it("M-6: the page RPC filters and projects the receipt email state", () => {
    const sql = read("20261025000114_council_payments_email_filter.sql");
    expect(sql).toContain(
      "drop function public.council_payment_submission_page(uuid,text,text,text,integer,integer);",
    );
    expect(sql).toContain("p_email text default ''");
    expect(sql).toContain(
      "left join public.council_payment_email_deliveries d on d.submission_id=s.id",
    );
    expect(sql).toContain("jsonb_build_object('receiptDelivery', receipt)");
    expect(sql).toContain("to service_role");
  });
});
