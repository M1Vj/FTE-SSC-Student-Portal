import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("isolates the SQL NULL revision probe with matching notice evidence and a successful control", () => {
  const sql = readFileSync("tests/sql/event-attendance-null-guards.sql", "utf8");
  const probe = sql.slice(sql.indexOf("DECLARE original"));
  expect(probe).toContain("'notice',original.data->'privacyNotice'");
  expect(probe).toContain(
    "'noticeVersion',original.data->'privacyNotice'->>'version','action','consent'",
  );
  expect(probe).toContain("denied := public.register_event_pass(repeat('A',32),NULL,candidate)");
  expect(probe).toContain(
    "denied=jsonb_build_object('error','Event changed. Reload and try again.')",
  );
  expect(probe).toContain(
    "NOT EXISTS(SELECT 1 FROM public.event_attendance_registrations WHERE student_id='NULL-REV')",
  );
  expect(probe).toContain(
    "accepted := public.register_event_pass(repeat('A',32),original.revision,candidate)",
  );
  expect(probe).toContain("NOT (accepted ? 'error')");
});
