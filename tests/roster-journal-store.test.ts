import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { createRosterJournalStore } from "../src/server/clearance/roster-journal-store";
const record = {
  handle: "00000000-0000-4000-8000-000000000010",
  actor: "officer:1",
  sessionScope: "synthetic-session",
  epoch: 1,
  termId: "term",
  stageId: "00000000-0000-4000-8000-000000000011",
  applicationId: "00000000-0000-4000-8000-000000000012",
  application: null,
};
function setup(result: unknown, fail = "") {
  let epoch = 1;
  const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
    void values;
    if (sql.includes("clearance_assert_operator_acl")) return { rows: [{ allowed: true }] };
    if (sql.startsWith(fail) && fail) throw Error("private failure");
    return { rows: sql.includes(" AS result") ? [{ result }] : [] };
  });
  const release = vi.fn();
  const store = createRosterJournalStore(
    record.actor,
    record.sessionScope,
    async () => ({ subject: record.actor, officerEpoch: epoch }),
    { connect: async () => ({ query, release }) },
  );
  return {
    store,
    query,
    release,
    revoke: () => {
      epoch++;
    },
  };
}
it("journals with transaction-local authenticated session and parameterized SQL", async () => {
  const { store, query, release } = setup(true);
  await store.insert(record);
  const sql = query.mock.calls.map((x) => x[0]);
  expect(sql[0]).toBe("BEGIN");
  expect(sql).toContain("SET LOCAL ROLE fte_clearance_operator");
  expect(sql.at(-1)).toBe("COMMIT");
  expect(release).toHaveBeenCalledWith(false);
  const call = query.mock.calls.find((x) => x[0].includes(" AS result"))!;
  expect(call[1]).toEqual([record.actor, record.sessionScope, 1, "insert", JSON.stringify(record)]);
});
it("commit uncertainty discards connection without retry", async () => {
  const { store, query, release } = setup(true, "COMMIT");
  await expect(store.insert(record)).rejects.toThrow();
  expect(query.mock.calls.filter((x) => x[0].includes(" AS result"))).toHaveLength(1);
  expect(release).toHaveBeenCalledWith(true);
});
it("cross-session row and extra private data are rejected", async () => {
  for (const bad of [
    { ...record, sessionScope: "foreign-session" },
    { ...record, secret: "private" },
  ]) {
    const { store, query } = setup(bad);
    await expect(store.read(record.actor, record.sessionScope, record.handle)).rejects.toThrow();
    expect(query.mock.calls.map((x) => x[0])).not.toContain("COMMIT");
  }
});
it("scoped pending pages preserve keyset cursor", async () => {
  const { store, query } = setup([record]);
  expect(
    await store.list(record.actor, record.sessionScope, 20, "00000000-0000-4000-8000-000000000009"),
  ).toEqual([record]);
  expect(
    JSON.parse(String(query.mock.calls.find((x) => x[0].includes(" AS result"))![1]![4])),
  ).toEqual({ limit: 20, after: "00000000-0000-4000-8000-000000000009" });
});
it("malformed page size and caller actor never query database", async () => {
  const { store, query } = setup([]);
  await expect(store.list("officer:2", record.sessionScope, 20)).rejects.toThrow();
  await expect(store.list(record.actor, record.sessionScope, 21)).rejects.toThrow();
  expect(query).not.toHaveBeenCalled();
});
it("rejected application claim remains false, never retry", async () => {
  const { store, query } = setup(false);
  expect(
    await store.claimApplication(record, {
      termId: "term",
      requestId: record.applicationId,
      planId: record.handle,
      digest: "a".repeat(64),
    }),
  ).toBe(false);
  expect(query.mock.calls.filter((x) => x[0].includes(" AS result"))).toHaveLength(1);
});
