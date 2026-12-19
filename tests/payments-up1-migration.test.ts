import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const sql = readFileSync(
  new URL("../supabase/migrations/20261024000104_council_payments_upgrade.sql", import.meta.url),
  "utf8",
);
const r2 = readFileSync(
  new URL("../supabase/migrations/20261024000105_council_payments_r2.sql", import.meta.url),
  "utf8",
);
describe("unapplied PAY UP1 SQL contracts (static only)", () => {
  it("rejects null/non-number and fractional remittances before appending records", () => {
    const remittance = sql
      .split("elsif p_action='remittance' then")[1]
      .split("elsif p_action='close'")[0];
    expect(remittance).toContain("jsonb_typeof(p_value->'amountCents') is distinct from 'number'");
    expect(remittance).toContain("::numeric not between 1 and 100000000");
    expect(remittance).toContain("<> trunc((p_value->>'amountCents')::numeric)");
    expect(remittance).toContain("array['from','to','notes','at']");
    expect(remittance).toContain("jsonb_typeof(p_value->field_name) is distinct from 'string'");
    expect(remittance).toContain("then 1000 else 160 end");
    expect(remittance).toContain("[[:cntrl:]]");
    expect(remittance).toContain("(p_value->>'at')::timestamptz > at_time");
    const fn = sql.split("create function public.council_payment_collection_change")[1];
    expect(fn).toContain("returns jsonb language plpgsql security invoker set search_path = ''");
    expect(sql).toContain("public.council_payment_collection_change(uuid,integer,text,jsonb,text)");
  });
  it("keeps a shared cooldown on the singleton settings row, including env fallback, with one conditional update", () => {
    const r3 = readFileSync(
      new URL(
        "../supabase/migrations/20261024000106_council_payments_smtp_test.sql",
        import.meta.url,
      ),
      "utf8",
    );
    expect(r3).toContain("add column last_test_at timestamptz");
    expect(r3).toContain("values(true,0,null) on conflict(id) do nothing");
    const body = r3.split("as $$")[1].split("$$;")[0];
    expect(body.match(/update public\.council_payment_smtp_settings/g)).toHaveLength(1);
    expect(body).toContain("last_test_at < now() - interval '60 seconds'");
    expect(body).toContain("return found");
    expect(r3).toContain("from public,anon,authenticated");
    expect(r3).toContain("to service_role");
  });
  it("permits credential revocation and restricts the narrow report RPC to the service role", () => {
    expect(r2).toContain("data->>'passwordCiphertext' = ''");
    expect(r2).toContain("not (data ? 'password')");
    expect(r2).toContain("returns jsonb language sql stable security invoker set search_path = ''");
    expect(r2).toContain("where s.payable_id = p_payable_id");
    expect(r2).toContain("order by s.created_at, s.id");
    expect(r2).toContain(
      "revoke all on function public.council_payment_report_rows(uuid) from public,anon,authenticated",
    );
    expect(r2).toContain(
      "grant execute on function public.council_payment_report_rows(uuid) to service_role",
    );
    const body = r2.split("as $$")[1].split("$$;")[0];
    expect(body).not.toMatch(
      /'audit'|'proofPath'|'email'|'privacy'|'transactionReference'|select\s+\*/i,
    );
    for (const field of [
      "studentId",
      "name",
      "college",
      "program",
      "year",
      "section",
      "paymentStatus",
      "totalCents",
    ])
      expect(body).toContain(`'${field}'`);
  });
  it("attaches the close-out guard to the exact events and tables, and detects removal", () => {
    const attachments = [
      ["payable", "update", "council_payables"],
      ["submission", "insert or update", "council_payment_submissions"],
      ["records", "insert or update", "council_payment_collection_records"],
    ];
    for (const [name, event, table] of attachments) {
      const declaration = new RegExp(
        `create\\s+trigger\\s+council_payment_${name}_closed\\s+before\\s+${event.replaceAll(" ", "\\s+")}\\s+on\\s+public\\.${table}\\s+for\\s+each\\s+row\\s+execute\\s+function\\s+public\\.council_payment_closed_guard\\(\\)\\s*;`,
        "i",
      );
      const attached = (source: string) => expect(source).toMatch(declaration);
      attached(sql);
      expect(() => attached(sql.replace(declaration, ""))).toThrow();
    }
  });
  it("protects every new table with RLS and service-only grants", () => {
    for (const name of [
      "collection_records",
      "smtp_settings",
      "settings_audit",
      "email_deliveries",
    ])
      expect(sql).toContain(`alter table public.council_payment_${name} enable row level security`);
    expect(sql).toContain("from public,anon,authenticated,service_role");
    expect(sql).not.toContain("to authenticated");
    expect(sql).toContain("council_payment_settings_audit_append_only");
  });
  it("serializes close-out, settings, email claims and keeps finances/storage separate", () => {
    expect(sql).toContain("where id=p_id for update");
    expect(sql).toContain("audited correction required");
    expect(sql).toContain("council_payment_submission_closed before insert or update");
    expect(sql).toContain("pg_advisory_xact_lock");
    expect(sql).toContain("data->>'attempt'=p_data->>'attempt'");
    expect(sql).toContain("data->>'receiptEmailConsent'='true'");
    expect(sql).not.toMatch(
      /public\.(expenses|term_funds|finances)|storage\.buckets|officer-portraits/,
    );
  });
});
