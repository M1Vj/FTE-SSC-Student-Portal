import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
const sql = readFileSync(
  "supabase/migrations/20261110000005_clearance_approved_commit_fence.sql",
  "utf8",
);
describe("inactive approved config/roster SQL integration contract", () => {
  it("replaces the existing fingerprint input, leaving no granted legacy path", () => {
    expect(sql).toContain("rename to clearance_source_tokens_legacy");
    expect(sql).toContain("create function public.clearance_source_tokens(");
    expect(sql).toContain("revoke all on function public.clearance_source_tokens_legacy");
    expect(sql).not.toMatch(/grant\s+execute/i);
    const old = readFileSync(
      "supabase/migrations/20261109000002_clearance_atomic_commit.sql",
      "utf8",
    );
    expect(old).toContain("public.clearance_source_tokens(p_case,p_actor)->>'transactionToken'");
  });
  it("takes configuration and roster locks before the case lock and checks exact active template", () => {
    expect(sql.indexOf("clearance_configuration_history in share mode")).toBeLessThan(
      sql.indexOf("c:=public.clearance_fence_case"),
    );
    expect(sql.indexOf("where singleton for share")).toBeLessThan(
      sql.indexOf("c:=public.clearance_fence_case"),
    );
    expect(sql).toContain("approval->'template' is distinct from t.definition");
    expect(sql).toContain("identity_row is null or membership_row is null");
  });
  it("keeps broad conflict revisions out of semantic evidence without requiring configure", () => {
    expect(sql).toContain("'configurationGeneration',generation");
    expect(sql).toContain("'rosterRevision',roster_version");
    expect(sql).toContain("tokens->>'evidenceToken',evidence_proof");
    expect(sql).toContain("tokens->>'transactionToken',proof");
    const semantic = sql.slice(
      sql.indexOf("evidence_proof:="),
      sql.indexOf("return jsonb_build_object(", sql.indexOf("evidence_proof:=")),
    );
    expect(semantic).not.toContain("roster_version");
    expect(semantic).not.toContain("generation");
    expect(sql).not.toContain("clearance_assert_roster_plan_access");
  });
  it("inactive root supplies fixed same-connection adapter, not arbitrary injected transaction", () => {
    const root = readFileSync("src/server/clearance/atomic-officer-application.ts", "utf8");
    expect(root).toContain('"transaction"');
    expect(root).toContain("transaction: createAtomicClearanceTransaction(");
    expect(readFileSync("app/(admin)/admin/clearance/page.tsx", "utf8")).not.toContain(
      "openAtomicOfficerApplication",
    );
  });
});
