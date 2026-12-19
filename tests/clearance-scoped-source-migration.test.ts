import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
const sql = readFileSync(
  "supabase/migrations/20261109000003_clearance_scoped_source_read.sql",
  "utf8",
);
const executable = sql.replace(/--[^\n]*/g, "");
function sourceFiles(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sourceFiles(join(root, entry.name)) : [join(root, entry.name)],
  );
}
describe("inactive scoped SQL clearance boundary", () => {
  it("creates only a stable read function with fixed empty search path", () => {
    expect(executable).toMatch(
      /returns jsonb language plpgsql stable security definer set search_path=''/,
    );
    expect(executable).not.toMatch(/\b(insert|update|delete|truncate|alter|grant)\b/i);
    expect(executable.match(/create function/g)).toHaveLength(1);
  });
  it("revokes every exposed role in the same migration transaction", () => {
    expect(executable).toMatch(/^\s*begin;/);
    expect(executable).toMatch(
      /revoke all on function public\.clearance_read_scoped_source\(uuid,text,text,text,uuid\)\s+from public,anon,authenticated,service_role;/,
    );
    expect(executable).toMatch(/commit;\s*$/);
  });
  it("binds trusted subject, account epoch, active grant and case term", () => {
    for (const fragment of [
      "claims->>'clearance_subject' is distinct from p_actor",
      "claims->>'role' is distinct from 'authenticated'",
      "jsonb_typeof(claims->'sub') is distinct from 'string'",
      "claims->>'clearance_session_epoch'=a.session_epoch::text",
      "a.council_id='fte-ssc' and a.active",
      "c.term_id is distinct from p_term",
      "g.subject=p_actor and g.term_id=c.term_id and g.action='read' and g.active",
    ])
      expect(sql).toContain(fragment);
  });
  it("binds approved immutable mapping and reviewed student ID", () => {
    for (const fragment of [
      "plan->>'status' is distinct from 'approved'",
      "plan->'templateRevision' is distinct from to_jsonb(c.template_revision)",
      "plan->'reviewedStudentIds' @> jsonb_build_array(c.student_id)",
      "binding->>'sourceId' is distinct from p_source::text",
      "requirement->>'sourceId' is distinct from p_source::text",
    ])
      expect(sql).toContain(fragment);
  });
  it("uses database string predicates, never a JavaScript Unicode approximation", () => {
    expect(sql).toContain(
      "upper(btrim(p.data#>>'{identity,studentId}'))=upper(btrim(c.student_id))",
    );
    expect(sql).toContain("nullif(btrim(p.student_id),'') is null");
    expect(sql).toContain("nullif(btrim(r.student->>'studentId'),'') is null");
    expect(sql).toContain("nullif(btrim(e.student_id),'') is null");
  });
  it("rejects row and output overflow rather than truncating complete results", () => {
    expect(sql.match(/limit 10001/g)).toHaveLength(5);
    expect(sql.match(/if row_count>10000/g)).toHaveLength(4);
    expect(sql).toContain("if devices>10000");
    expect(sql).toContain("octet_length(result::text)>4194304");
  });
  it("does not return raw source rows, bearer references or source secrets", () => {
    expect(executable).not.toMatch(/to_jsonb\([pert]\)|select [pert]\.\*/);
    for (const privateField of [
      "pinSecret",
      "pass_hash",
      "recovery_hash",
      "attachments",
      "transaction_reference",
      "notice_evidence",
    ]) {
      expect(executable).not.toContain(privateField);
    }
    expect(sql).toContain("Never return a private object smuggled under an expected scalar field");
  });
  it("restricts the reviewed display adapter to server-only, lock-bound fixed reads", () => {
    const display = readFileSync("src/server/clearance/display-snapshot.ts", "utf8");
    expect(display).toContain('import "server-only";');
    expect(display).toContain(
      'import type { ClearanceReadConnection, ClearanceReadPool } from "./transaction-read-transport";',
    );
    expect([...display.matchAll(/"(SELECT public\.[^"\n]+)"/g)].map((match) => match[1])).toEqual([
      "SELECT public.clearance_read_atomic_case($1::uuid,$2::text) AS result",
      "SELECT public.clearance_read_officer_context($1::text,$2::text,$3::text,$4::bigint,$5::text,$6::uuid,$7::uuid) AS result",
      "SELECT public.clearance_read_scoped_source($1::uuid,$2::text,$3::text,$4::text,$5::uuid) AS result",
    ]);
    for (const checkedRead of ["displayCaseSql", "displayContextSql", "displaySourceSql"])
      expect(display).toContain(`if (sql === ${checkedRead})`);
    expect(display).toContain("} else throw new ClearanceAccessError(403);");
    for (const requiredBoundary of [
      "await enterClearanceRuntimeRole(connection);",
      "actor !== state.session.subject",
      "values[0] !== state.caseId",
      "!state.locked",
      "values[2] !== scope.termId",
      "const current = await freshIdentity();",
      "current.subject !== session.subject ||",
      "clearanceSessionEpoch(current) !== clearanceSessionEpoch(session)",
      "ids.length > 5",
    ])
      expect(display).toContain(requiredBoundary);
    expect(display.match(/await checkIdentity\(\);/g)).toHaveLength(2);
    expect(display).not.toMatch(/createClearancePostgresPool|new Pool|process\.env|fetch\(/);
    expect(display).not.toMatch(/clearance_(prepare_request|commit_case|cancel_pending_request)/);
  });
  it("keeps scoped SQL inside server adapters and out of application routes", () => {
    const adapters = new Set([
      "src/server/clearance/transaction-read-transport.ts",
      "src/server/clearance/atomic-transaction.ts",
      "src/server/clearance/operational-readers.ts",
      // Reviewed fixed-read helper used only inside the operational adapter's
      // locked display boundary. This is an exact-file exception, not a folder.
      "src/server/clearance/display-snapshot.ts",
    ]);
    for (const file of [...sourceFiles("app"), ...sourceFiles("src")]) {
      if (/\.(tsx?|mjs)$/.test(file)) {
        if (adapters.has(file)) continue;
        const content = readFileSync(file, "utf8");
        expect(content, file).not.toContain("clearance_read_scoped_source");
        if (file === "src/server/clearance/roster-setup.ts") {
          expect(content).toContain('import "server-only";');
          expect(content).toContain(
            'import type { ClearanceReadConnection, ClearanceReadPool } from "./transaction-read-transport";',
          );
          expect(content.match(/transaction-read-transport/g)).toHaveLength(1);
        }
        if (
          ![
            "src/server/clearance/atomic-officer-application.ts",
            "src/server/clearance/initialization.ts",
            "src/server/clearance/postgres-pool.ts",
            "src/server/clearance/runtime-acl.ts",
            "src/server/clearance/operator-context.ts",
            "src/server/clearance/operator-transaction.ts",
            "src/server/clearance/configuration-sql-repository.ts",
            "src/server/clearance/roster-setup.ts",
          ].includes(file)
        )
          expect(content, file).not.toContain("transaction-read-transport");
        if (file.startsWith("app/")) {
          expect(content, file).not.toContain("atomic-transaction");
          expect(content, file).not.toContain("atomic-officer-application");
        }
      }
    }
  });
});
