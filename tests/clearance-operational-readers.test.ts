import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { createOperationalClearanceReaders } from "../src/server/clearance/operational-readers";
const actor = "officer:00000000-0000-4000-8000-000000000010";
const scope = {
  termId: "term",
  templateId: "template",
  templateRevision: 1,
  termLabel: "Term",
  templateLabel: "Template",
  role: "finance",
};
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
function fixture(result: unknown, fail = "", afterCaseId?: string) {
  let epoch = 7;
  const release = vi.fn();
  const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
    void values;
    if (sql === fail) throw Error("private DB information");
    return {
      rows: sql.includes("clearance_assert_runtime_acl")
        ? [{ allowed: true }]
        : sql.includes(" AS result")
          ? [{ result }]
          : [],
    };
  });
  const connect = vi.fn(async () => ({ query, release }));
  const reader = createOperationalClearanceReaders(scope, {
    pool: { connect },
    readSession: async () => ({ subject: actor, officerEpoch: epoch }),
    now: () => "2026-11-10T00:00:00Z",
    afterCaseId,
  });
  return {
    reader,
    query,
    release,
    connect,
    rotate: () => {
      epoch++;
    },
  };
}
it("uses verified transaction claims, parameterized scope and mandatory role reduction", async () => {
  const f = fixture([id(1)]);
  expect(await f.reader.listCaseIds(actor, scope)).toEqual([id(1)]);
  expect(f.query.mock.calls[0][0]).toBe("BEGIN");
  expect(f.query.mock.calls.some(([s]) => s === "SET LOCAL ROLE fte_clearance_runtime")).toBe(true);
  const c = f.query.mock.calls.find(([s]) => s.includes(" AS result"))!;
  expect(c[1]).toEqual([actor, "term", "template", 1, "cases", null, null]);
  expect(f.release).toHaveBeenCalledWith(false);
});
it("returns explicit25-row page and cursor without pretending the roster is complete", async () => {
  const f = fixture(Array.from({ length: 26 }, (_, n) => id(n + 1)));
  expect(await f.reader.listCaseIds(actor, scope)).toHaveLength(25);
  expect(f.reader.readPageInfo()).toEqual({
    nextCursor: id(25),
    hasMore: true,
    pageSize: 25,
  });
});
it.each([
  [id(2), id(1)],
  [id(1), id(1)],
  Array.from({ length: 27 }, (_, n) => id(n + 1)),
  ["invalid"],
])("rejects malformed or unordered pages %#", async (rows) => {
  const f = fixture(rows);
  await expect(f.reader.listCaseIds(actor, scope)).rejects.toThrow();
});
it("rejects page rows behind supplied cursor", async () => {
  const f = fixture([id(1)], "", id(2));
  await expect(f.reader.listCaseIds(actor, scope)).rejects.toThrow();
});
it("checks requested actor before checkout", async () => {
  const f = fixture([]);
  await expect(f.reader.listCaseIds("officer:other", scope)).rejects.toThrow();
  expect(f.connect).not.toHaveBeenCalled();
});
it("rejects cross-term scope before checkout", async () => {
  const f = fixture([]);
  await expect(f.reader.listCaseIds(actor, { ...scope, termId: "other" })).rejects.toThrow();
  expect(f.connect).not.toHaveBeenCalled();
});
it("discard lost commit without rollback or retry", async () => {
  const f = fixture([], "COMMIT");
  await expect(f.reader.listCaseIds(actor, scope)).rejects.toMatchObject({
    status: 503,
  });
  expect(f.connect).toHaveBeenCalledTimes(1);
  expect(f.release).toHaveBeenCalledWith(true);
  expect(f.query.mock.calls.some(([s]) => s === "ROLLBACK")).toBe(false);
});
it("bound reader rejects a changed session", async () => {
  const f = fixture([]);
  await f.reader.listCaseIds(actor, scope);
  f.rotate();
  await expect(f.reader.listCaseIds(actor, scope)).rejects.toMatchObject({
    status: 401,
  });
  expect(f.connect).toHaveBeenCalledTimes(1);
});
