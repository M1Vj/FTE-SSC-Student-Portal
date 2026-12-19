import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  createClearanceDisplaySnapshot,
  displayCaseSql,
  displayContextSql,
  displaySourceSql,
} from "../src/server/clearance/display-snapshot";
const actor = "officer:00000000-0000-4000-8000-000000000010";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const scope = { termId: "term", templateId: "template", templateRevision: 1 };
afterEach(() => vi.restoreAllMocks());
function fixture() {
  let epoch = 1;
  let fail = "";
  let hook: (sql: string) => void = () => {};
  const release = vi.fn();
  const query = vi.fn(async (sql: string, _values?: readonly unknown[]) => {
    void _values;
    hook(sql);
    if (sql === fail) throw Error("secret database information");
    return {
      rows: sql.includes("clearance_assert_runtime_acl")
        ? [{ allowed: true }]
        : sql.includes(" AS result")
          ? [{ result: { items: [epoch] } }]
          : [],
    };
  });
  const session = vi.fn(async () => ({ subject: actor, officerEpoch: epoch }));
  const connect = vi.fn(async () => ({ query, release }));
  const snapshot = createClearanceDisplaySnapshot(scope, { connect }, session);
  return {
    snapshot,
    query,
    release,
    connect,
    session,
    rotate: () => epoch++,
    fail: (sql: string) => {
      fail = sql;
    },
    hook: (value: typeof hook) => {
      hook = value;
    },
  };
}
const caseRead = (f: ReturnType<typeof fixture>, n = 1) =>
  f.snapshot.read(displayCaseSql, [id(n), actor], actor);
const sourceRead = (f: ReturnType<typeof fixture>) =>
  f.snapshot.read(displaySourceSql, [id(1), actor, "term", "payment", id(10)], actor);
it("reuses immutable values only after the authorized locking RPC, within one case transaction", async () => {
  const f = fixture();
  const result = await f.snapshot.withDisplaySnapshot([id(1)], () =>
    f.snapshot.withDisplayCase(id(1), async () => {
      expect(f.snapshot.lockedSession()).toBeUndefined();
      const first = (await caseRead(f)) as { items: number[] };
      first.items.push(99);
      expect(f.snapshot.lockedSession()).toEqual({ subject: actor, officerEpoch: 1 });
      return caseRead(f);
    }),
  );
  expect(result).toEqual({ items: [1] });
  expect(f.query.mock.calls.filter(([sql]) => sql === displayCaseSql)).toHaveLength(1);
  expect(f.session).toHaveBeenCalledTimes(3);
  expect(f.release).toHaveBeenCalledWith(false);
  expect(f.snapshot.lockedSession()).toBeUndefined();
  await f.snapshot.withDisplaySnapshot([id(1)], () =>
    f.snapshot.withDisplayCase(id(1), () => caseRead(f)),
  );
  expect(f.query.mock.calls.filter(([sql]) => sql === displayCaseSql)).toHaveLength(2);
});
it.each(["before commit", "after commit"])(
  "rejects epoch rotation %s without releasing output",
  async (phase) => {
    const f = fixture();
    if (phase === "after commit")
      f.hook((sql) => {
        if (sql === "COMMIT") f.rotate();
      });
    await expect(
      f.snapshot.withDisplaySnapshot([id(1)], () =>
        f.snapshot.withDisplayCase(id(1), async () => {
          await caseRead(f);
          if (phase === "before commit") f.rotate();
          return "private data";
        }),
      ),
    ).rejects.toMatchObject({ status: 401 });
    expect(f.snapshot.isActive()).toBe(false);
    expect(f.release).toHaveBeenCalledWith(phase === "after commit");
  },
);
it.each(
  [[], [id(2), id(1)], [id(1), id(1)], Array.from({ length: 6 }, (_, i) => id(i + 1)), ["bad"]].map(
    (ids) => ({ ids }),
  ),
)("rejects unbounded or unordered case scopes %#", async ({ ids }) => {
  const f = fixture();
  await expect(f.snapshot.withDisplaySnapshot(ids, async () => {})).rejects.toMatchObject({
    status: 403,
  });
  expect(f.connect).not.toHaveBeenCalled();
});
it.each([
  ["SELECT public.clearance_prepare_request() AS result", [], actor],
  [displayCaseSql, [id(2), actor], actor],
  [displayCaseSql, [id(1), actor], "officer:other"],
  [displayContextSql, [actor, "other", "template", 1, "inputs", id(1), null], actor],
  [displayContextSql, [actor, "term", "template", 1, "cases", null, null], actor],
  [displaySourceSql, [id(1), actor, "other", "payment", id(10)], actor],
] as const)(
  "denies non-read, cross-case, cross-actor or cross-scope operations %#",
  async (sql, values, subject) => {
    const f = fixture();
    await expect(
      f.snapshot.withDisplaySnapshot([id(1)], () =>
        f.snapshot.withDisplayCase(id(1), async () => {
          await caseRead(f);
          return f.snapshot.read(sql, values, subject);
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });
  },
);
it("does not pin sessions or serve context before SQL authorization holds locks", async () => {
  const f = fixture();
  await expect(
    f.snapshot.withDisplaySnapshot([id(1)], () =>
      f.snapshot.withDisplayCase(id(1), () =>
        f.snapshot.read(
          displayContextSql,
          [actor, "term", "template", 1, "inputs", id(1), null],
          actor,
        ),
      ),
    ),
  ).rejects.toMatchObject({ status: 403 });
});
it("source rollback clears retained values without losing preceding case authorization", async () => {
  const f = fixture();
  await f.snapshot.withDisplaySnapshot([id(1)], () =>
    f.snapshot.withDisplayCase(id(1), async () => {
      await caseRead(f);
      f.fail(displaySourceSql);
      await expect(sourceRead(f)).rejects.toMatchObject({ status: 503 });
      f.fail("");
      expect(f.snapshot.lockedSession()).toBeDefined();
      await caseRead(f);
      await sourceRead(f);
    }),
  );
  expect(f.query.mock.calls.filter(([sql]) => sql === displayCaseSql)).toHaveLength(2);
  expect(
    f.query.mock.calls.some(([sql]) => sql === "ROLLBACK TO SAVEPOINT clearance_display_source"),
  ).toBe(true);
});
it("failed first case releases its lock evidence and healthy next case remains readable", async () => {
  const f = fixture();
  await f.snapshot.withDisplaySnapshot([id(1), id(2)], async () => {
    await expect(
      f.snapshot.withDisplayCase(id(1), async () => {
        await caseRead(f);
        throw Error("bad case");
      }),
    ).rejects.toMatchObject({ status: 503 });
    expect(f.snapshot.lockedSession()).toBeUndefined();
    await f.snapshot.withDisplayCase(id(2), () => caseRead(f, 2));
  });
  expect(f.query.mock.calls.some(([sql]) => sql === "COMMIT")).toBe(true);
});
it.each([
  "ROLLBACK TO SAVEPOINT clearance_display_source",
  "RELEASE SAVEPOINT clearance_display_source",
  "ROLLBACK TO SAVEPOINT clearance_display_case",
])("poisons the entire display when savepoint recovery is uncertain: %s", async (failure) => {
  const f = fixture();
  await expect(
    f.snapshot.withDisplaySnapshot([id(1)], async () => {
      try {
        await f.snapshot.withDisplayCase(id(1), async () => {
          await caseRead(f);
          f.hook((sql) => {
            if (sql === displaySourceSql) {
              f.fail(failure);
              throw Error("source failed");
            }
          });
          try {
            await sourceRead(f);
          } catch {
            /* evidence may represent source error as unknown */
          }
          if (failure.includes("_case")) throw Error("bad case");
          return "private data";
        });
      } catch {
        /* application isolates unavailable cases */
      }
      return "must not escape";
    }),
  ).rejects.toMatchObject({ status: 503 });
  expect(f.query.mock.calls.some(([sql]) => sql === "COMMIT")).toBe(false);
});
it("fails closed on lost COMMIT without retry or rollback, and destroys the connection", async () => {
  const f = fixture();
  f.fail("COMMIT");
  await expect(
    f.snapshot.withDisplaySnapshot([id(1)], () =>
      f.snapshot.withDisplayCase(id(1), () => caseRead(f)),
    ),
  ).rejects.toMatchObject({ status: 503 });
  expect(f.connect).toHaveBeenCalledTimes(1);
  expect(f.release).toHaveBeenCalledWith(true);
  expect(f.query.mock.calls.some(([sql]) => sql === "ROLLBACK")).toBe(false);
});
it("stops a display at its total query budget and rolls back without releasing data", async () => {
  const f = fixture();
  const start = Date.now();
  const now = vi.spyOn(Date, "now").mockReturnValue(start);
  await expect(
    f.snapshot.withDisplaySnapshot([id(1)], () =>
      f.snapshot.withDisplayCase(id(1), async () => {
        await caseRead(f);
        now.mockReturnValue(start + 5001);
        return "private";
      }),
    ),
  ).rejects.toMatchObject({ status: 503 });
  expect(f.query.mock.calls.some(([sql]) => sql === "COMMIT")).toBe(false);
});

it("enforces actual sorted case access, not just membership in a sorted input", async () => {
  const f = fixture();
  await expect(
    f.snapshot.withDisplaySnapshot([id(1), id(2)], () =>
      f.snapshot.withDisplayCase(id(2), () => caseRead(f, 2)),
    ),
  ).rejects.toMatchObject({ status: 403 });
  expect(f.query.mock.calls.some(([sql]) => sql === displayCaseSql)).toBe(false);
});
it("does not retain source payloads within a case", async () => {
  const f = fixture();
  await f.snapshot.withDisplaySnapshot([id(1)], () =>
    f.snapshot.withDisplayCase(id(1), async () => {
      await caseRead(f);
      await sourceRead(f);
      await sourceRead(f);
    }),
  );
  expect(f.query.mock.calls.filter(([sql]) => sql === displaySourceSql)).toHaveLength(2);
});
it.each(["BEGIN", "ROLLBACK"])("discards a connection after uncertain %s", async (failure) => {
  const f = fixture();
  f.fail(failure);
  await expect(
    f.snapshot.withDisplaySnapshot([id(1)], async () => {
      throw Error("stop");
    }),
  ).rejects.toMatchObject({ status: 503 });
  expect(f.release).toHaveBeenCalledWith(true);
});
it("never returns a projection after connection release fails", async () => {
  const f = fixture();
  f.release.mockImplementation(() => {
    throw Error("private connection information");
  });
  await expect(
    f.snapshot.withDisplaySnapshot([id(1)], () =>
      f.snapshot.withDisplayCase(id(1), () => caseRead(f)),
    ),
  ).rejects.toMatchObject({ status: 503 });
});
