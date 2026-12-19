import { it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  createOperatorContextAccess,
  readOperatorRosterSnapshot,
} from "../src/server/clearance/operator-context";
import { withClearanceOperatorTransaction } from "../src/server/clearance/operator-transaction";
const actor = "officer:00000000-0000-4000-8000-000000000001";
const scope = { termId: "term", templateId: "template" };
function fixture(value: unknown, acl = true) {
  let epoch = 1;
  const session = async () => ({ subject: actor, officerEpoch: epoch });
  const query = vi.fn(async (sql: string, args?: readonly unknown[]) => {
    void args;
    return {
      rows: sql.includes("assert_operator_acl")
        ? [{ allowed: acl }]
        : sql.includes(" AS result")
          ? [{ result: value }]
          : [],
    };
  });
  const release = vi.fn();
  const connect = vi.fn(async () => ({ query, release }));
  return { query, release, pool: { connect }, session, revoke: () => epoch++ };
}
const context = () => ({
  actor,
  term: { id: "term", label: "Term" },
  templateId: "template",
  grants: ["read", "configure"].map((action) => ({
    subject: actor,
    termId: "term",
    action,
    role: null,
    active: true,
  })),
  roster: {
    revision: 1,
    identities: [{ studentId: "S-1", name: "Synthetic" }],
    memberships: [{ termId: "term", studentId: "S-1" }],
  },
  sources: { payments: [], attendance: [] },
  proof: "a".repeat(64),
});
it("reads bounded term context through isolated audited operator role", async () => {
  const f = fixture(context());
  const api = createOperatorContextAccess(actor, f.session, f.pool, scope);
  expect((await api.read()).roster.identities).toHaveLength(1);
  expect(f.query.mock.calls[1][0]).toBe("SET LOCAL ROLE fte_clearance_operator");
  expect(() => api.current()).toThrow();
});
it("keeps configuration context inside one transaction and clears it afterwards", async () => {
  const f = fixture(context());
  const original = f.query.getMockImplementation()!;
  f.query.mockImplementation(async (sql, args) =>
    sql.includes("configuration_lock")
      ? {
          rows: [
            {
              result: {
                generation: 0,
                state: { versions: [], approvals: [], active: null, audit: [] },
              },
            },
          ],
        }
      : original(sql, args),
  );
  const api = createOperatorContextAccess(actor, f.session, f.pool, scope);
  await api.repository.transaction(scope, async () => {
    expect(api.current().term.id).toBe("term");
  });
  expect(f.pool.connect).toHaveBeenCalledTimes(1);
  expect(() => api.current()).toThrow();
});
it("global identity lookup is not restricted to target-term members", async () => {
  const snapshot = {
    revision: 1,
    identities: [{ studentId: "OTHER", name: "Existing elsewhere" }],
    memberships: [{ termId: "term", studentId: "CURRENT" }],
  };
  const f = fixture(snapshot);
  expect(await readOperatorRosterSnapshot(actor, f.session, f.pool, "term", ["OTHER"])).toEqual(
    snapshot,
  );
  expect(f.query.mock.calls.find(([s]) => s.includes("roster_snapshot"))?.[1]).toEqual([
    actor,
    "term",
    '["OTHER"]',
  ]);
});
it("rejects leaked identities and cross-term memberships", async () => {
  for (const snapshot of [
    { revision: 1, identities: [{ studentId: "LEAK", name: "Other" }], memberships: [] },
    { revision: 1, identities: [], memberships: [{ termId: "foreign", studentId: "S-1" }] },
  ]) {
    const f = fixture(snapshot);
    await expect(
      readOperatorRosterSnapshot(actor, f.session, f.pool, "term", ["S-1"]),
    ).rejects.toThrow();
    expect(f.query.mock.calls.map((c) => c[0])).toContain("ROLLBACK");
  }
});
it("ACL failure prevents application work", async () => {
  const f = fixture(context(), false);
  const work = vi.fn();
  await expect(
    withClearanceOperatorTransaction(f.pool, f.session, { actor }, work),
  ).rejects.toThrow();
  expect(work).not.toHaveBeenCalled();
});
it("revocation before commit rolls back without retry", async () => {
  const f = fixture(null);
  await expect(
    withClearanceOperatorTransaction(f.pool, f.session, { actor }, async () => {
      f.revoke();
      return true;
    }),
  ).rejects.toThrow();
  expect(f.query.mock.calls.map((c) => c[0])).toContain("ROLLBACK");
  expect(f.pool.connect).toHaveBeenCalledTimes(1);
});
it("commit uncertainty discards without replay or rollback", async () => {
  const f = fixture(null);
  const original = f.query.getMockImplementation()!;
  f.query.mockImplementation(async (sql, args) => {
    if (sql === "COMMIT") throw Error("lost acknowledgement");
    return original(sql, args);
  });
  await expect(
    withClearanceOperatorTransaction(f.pool, f.session, { actor }, async () => true),
  ).rejects.toThrow();
  expect(f.release).toHaveBeenCalledWith(true);
  expect(f.query.mock.calls.map((c) => c[0])).not.toContain("ROLLBACK");
});
