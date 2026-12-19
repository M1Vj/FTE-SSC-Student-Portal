import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { enterClearanceRuntimeRole } from "../src/server/clearance/runtime-acl";
import { createOperationalClearanceReaders } from "../src/server/clearance/operational-readers";
it("sets only dedicated role and requires exact affirmative audit before returning", async () => {
  const query = vi.fn(async (sql: string) => {
    void sql;
    return { rows: [{ allowed: true }] };
  });
  await enterClearanceRuntimeRole({ query, release: () => {} });
  expect(query.mock.calls.map((x) => x[0])).toEqual([
    "SET LOCAL ROLE fte_clearance_runtime",
    "SELECT public.clearance_assert_runtime_acl() AS allowed",
  ]);
});
it.each([
  { rows: [] },
  { rows: [{ allowed: false }] },
  { rows: [{ allowed: true, secret: "extra" }] },
  { rows: [{ allowed: true }, { allowed: true }] },
])("rejects malformed or failed ACL result %j", async ({ rows }) => {
  const query = vi.fn(async (sql: string) => {
    void sql;
    return { rows };
  });
  await expect(enterClearanceRuntimeRole({ query, release: () => {} })).rejects.toThrow();
});
it("audit failure prevents claims and every application read, rolls back", async () => {
  const query = vi.fn(async (sql: string) => ({
    rows: sql.includes("assert_runtime_acl") ? [{ allowed: false }] : [],
  }));
  const r = createOperationalClearanceReaders(
    {
      termId: "t",
      templateId: "t",
      templateRevision: 1,
      termLabel: "T",
      templateLabel: "T",
      role: null,
    },
    {
      pool: { connect: async () => ({ query, release: () => {} }) },
      readSession: async () => ({
        subject: "officer:00000000-0000-4000-8000-000000000001",
        officerEpoch: 1,
      }),
      now: () => "2026-11-10T00:00:00Z",
    },
  );
  await expect(
    r.listCaseIds("officer:00000000-0000-4000-8000-000000000001", {
      termId: "t",
      templateId: "t",
      templateRevision: 1,
      termLabel: "T",
      templateLabel: "T",
      role: null,
    }),
  ).rejects.toThrow();
  const calls = query.mock.calls.map((x) => x[0]);
  expect(calls).toContain("ROLLBACK");
  expect(calls.some((s) => s.includes("set_config") || s.includes("read_officer_context"))).toBe(
    false,
  );
});
