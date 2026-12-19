import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { createRosterJournalStore } from "../src/server/clearance/roster-journal-store";
const handle = "00000000-0000-0000-0000-000000000001";
const rec = {
  handle,
  actor: "officer:1",
  sessionScope: "test-scope",
  epoch: 1,
  termId: "term",
  stageId: handle,
  applicationId: handle,
  application: null,
};
function setup(result: unknown, options: { commitFail?: boolean; rotate?: boolean } = {}) {
  let epoch = 1;
  const query = vi.fn(async (sql: string) => {
    if (sql.includes("clearance_assert_operator_acl")) return { rows: [{ allowed: true }] };
    if (sql.includes("clearance_roster_journal")) {
      if (options.rotate) epoch = 2;
      return { rows: [{ result }] };
    }
    if (sql === "COMMIT" && options.commitFail) throw Error("lost response");
    return { rows: [] };
  });
  const release = vi.fn();
  const pool = { connect: vi.fn(async () => ({ query, release })) };
  const store = createRosterJournalStore(
    "officer:1",
    "test-scope",
    async () => ({ subject: "officer:1", officerEpoch: epoch }),
    pool,
  );
  return { store, query, release, pool };
}
it("parameterizes caller values and commits successful insert", async () => {
  const s = setup(true);
  await s.store.insert(rec);
  expect(s.query.mock.calls.some(([q]) => q === "COMMIT")).toBe(true);
  expect(s.query.mock.calls.filter(([q]) => q.includes("clearance_roster_journal"))).toHaveLength(
    1,
  );
  expect(s.release).toHaveBeenCalledWith(false);
});
it("rejects false insert response and rolls back", async () => {
  const s = setup(false);
  await expect(s.store.insert(rec)).rejects.toThrow();
  expect(s.query).toHaveBeenCalledWith("ROLLBACK");
  expect(s.query).not.toHaveBeenCalledWith("COMMIT");
});
it("does not retry an uncertain COMMIT and destroys connection", async () => {
  const s = setup(true, { commitFail: true });
  await expect(s.store.insert(rec)).rejects.toThrow();
  expect(s.query.mock.calls.filter(([q]) => q.includes("clearance_roster_journal"))).toHaveLength(
    1,
  );
  expect(s.release).toHaveBeenCalledWith(true);
});
it("rechecks session before commit", async () => {
  const s = setup(rec, { rotate: true });
  await expect(s.store.read("officer:1", "test-scope", handle)).rejects.toThrow();
  expect(s.query).not.toHaveBeenCalledWith("COMMIT");
});
it("rejects another actor before connection", async () => {
  const s = setup(rec);
  await expect(s.store.read("officer:2", "test-scope", handle)).rejects.toThrow();
  expect(s.pool.connect).not.toHaveBeenCalled();
});
it("rejects cross-scope response", async () => {
  const s = setup({ ...rec, sessionScope: "other-scope" });
  await expect(s.store.read("officer:1", "test-scope", handle)).rejects.toThrow();
});
it("rejects unexpected private data fields", async () => {
  const s = setup({ ...rec, studentName: "Private" });
  await expect(s.store.read("officer:1", "test-scope", handle)).rejects.toThrow();
});
it("rejects mismatched application request", async () => {
  const s = setup({
    ...rec,
    application: { termId: "term", requestId: "wrong", planId: handle, digest: "a".repeat(64) },
  });
  await expect(s.store.read("officer:1", "test-scope", handle)).rejects.toThrow();
});
it("rejects oversized list", async () => {
  const s = setup(Array(21).fill(rec));
  await expect(s.store.list("officer:1", "test-scope", 20)).rejects.toThrow();
});
it("bounds requested page before connecting", async () => {
  const s = setup([]);
  await expect(s.store.list("officer:1", "test-scope", 21)).rejects.toThrow();
  expect(s.pool.connect).not.toHaveBeenCalled();
});
