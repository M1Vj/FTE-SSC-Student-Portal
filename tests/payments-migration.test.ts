import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const sql = readFileSync(
  "supabase/migrations/20261024000102_council_payments_review.sql",
  "utf8",
).toLowerCase();
describe("payment review migration guards (static only)", () => {
  it("guards cumulative pending and verified quantities independently of pending uniqueness", () => {
    const abuse = readFileSync(
      "supabase/migrations/20261024000103_council_payments_abuse.sql",
      "utf8",
    ).toLowerCase();
    expect(abuse).toMatch(
      /select coalesce\(sum\(quantity\),0\) into used_quantity[\s\S]*?payment_status in \('pending','verified'\)/,
    );
    expect(abuse).toMatch(
      /if requested_quantity > \(config->>'maxquantity'\)::integer or requested_quantity\+used_quantity > \(config->>'perpayerlimit'\)::integer then raise exception 'payer limit'; end if;/,
    );
  });
  it("keeps pending reservations without expiry and constrains duplicate pending students", () => {
    const abuse = readFileSync(
      "supabase/migrations/20261024000103_council_payments_abuse.sql",
      "utf8",
    ).toLowerCase();
    expect(abuse).not.toContain("30 minutes");
    expect(abuse).toContain("create unique index council_payment_one_pending");
    expect(abuse).toContain("where payment_status='pending'");
    expect(abuse).toContain("council_payment_release_stale");
    expect(abuse).toContain("s.version<>(pick->>'version')::integer");
    expect(abuse).toContain("current_row.payment_status='pending'");
    expect(abuse).toContain("s.id<>current_row.id");
    expect(abuse).toContain("pg_advisory_xact_lock");
    expect(abuse).toContain(
      "alter table public.council_payment_rate_buckets enable row level security",
    );
    expect(abuse.indexOf("if used>client_limit then return false")).toBeLessThan(
      abuse.indexOf("values(p_namespace,'global'"),
    );
  });
  it("resets inherited service privileges before restoring narrow grants", () => {
    expect(sql).toMatch(
      /revoke all on[^;]*council_payment_audit[^;]*from public,\s*anon,\s*authenticated,\s*service_role/,
    );
    expect(sql).toMatch(/grant select,\s*insert on public.council_payment_audit to service_role/);
  });
  it("rejects updates and deletes on the payment audit trail", () => {
    expect(sql).toMatch(
      /before update or delete on public.council_payment_audit[\s\S]*reject_admin_audit_log_mutation\(\)/,
    );
  });
});
