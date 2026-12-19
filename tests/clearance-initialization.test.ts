import { it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  createClearanceInitialization,
  type ClearanceInitializationPlan,
} from "../src/server/clearance/initialization";
const plan: ClearanceInitializationPlan = {
  termId: "term",
  templateId: "t",
  generation: 1,
  revision: 1,
  digest: "a".repeat(64),
  rosterRevision: 0,
  studentIds: ["S-1"],
  template: {
    id: "t",
    termId: "term",
    revision: 1,
    requirements: [],
    signoffRoles: ["finance"],
    sourcePlan: {
      templateId: "t",
      templateRevision: 1,
      termId: "term",
      status: "approved",
      approvedBy: "officer:1",
      authorityReference: "synthetic policy",
      reviewedStudentIds: ["S-1"],
      bindings: [],
    },
  },
};
function fixture(fail = "", badReceipt = false) {
  let epoch = 1;
  const query = vi.fn(
    async (
      sql: string,
      _args?: readonly unknown[],
    ): Promise<{ rows: Record<string, unknown>[] }> => {
      void _args;
      if (sql.includes("clearance_assert_operator_acl")) return { rows: [{ allowed: true }] };
      if (sql === fail) throw Error("private db password");
      if (sql.includes("AS result"))
        return {
          rows: [
            {
              result: sql.includes("initialization_plan")
                ? plan
                : badReceipt
                  ? { requestId: "other" }
                  : {
                      requestId: "r1",
                      templateId: "t",
                      termId: "term",
                      revision: 1,
                      insertedCases: 1,
                      reviewedCases: 1,
                      historicalReceipt: true,
                    },
            },
          ],
        };
      return { rows: [] };
    },
  );
  const release = vi.fn();
  return {
    query,
    release,
    revoke: () => epoch++,
    api: createClearanceInitialization(
      "officer:1",
      async () => ({ subject: "officer:1", officerEpoch: epoch }),
      { connect: async () => ({ query, release }) },
    ),
  };
}
it("reads a concrete plan using scoped authenticated transaction", async () => {
  const f = fixture();
  expect(await f.api.plan("term", "t")).toEqual(plan);
  expect(f.query).toHaveBeenCalledWith("SET LOCAL ROLE fte_clearance_operator");
  expect(f.release).toHaveBeenCalledWith(false);
});
it("requires exact explicit confirmation before SQL", async () => {
  const f = fixture();
  await expect(
    f.api.confirm("r1", plan, { initializeEmptyCases: true } as never),
  ).rejects.toThrow();
  expect(f.query).not.toHaveBeenCalled();
});
it("initializes only through fixed parameterized RPC", async () => {
  const f = fixture();
  await f.api.confirm("r1", plan, {
    initializeEmptyCases: true,
    reviewedExactStudents: true,
  });
  expect(f.query.mock.calls.find(([q]) => q.includes("clearance_initialize"))?.[1]).toEqual([
    "officer:1",
    "term",
    "t",
    "r1",
    JSON.stringify(plan),
    true,
  ]);
});
it("uncertain commit destroys connection without replay or rollback claim", async () => {
  const f = fixture("COMMIT");
  await expect(
    f.api.confirm("r1", plan, {
      initializeEmptyCases: true,
      reviewedExactStudents: true,
    }),
  ).rejects.toThrow("Clearance permissions are unavailable");
  expect(f.query.mock.calls.filter(([q]) => q.includes("clearance_initialize"))).toHaveLength(1);
  expect(f.query).not.toHaveBeenCalledWith("ROLLBACK");
  expect(f.release).toHaveBeenCalledWith(true);
});
it("malformed receipt rolls back before commit", async () => {
  const f = fixture("", true);
  await expect(
    f.api.confirm("r1", plan, {
      initializeEmptyCases: true,
      reviewedExactStudents: true,
    }),
  ).rejects.toThrow();
  expect(f.query).toHaveBeenCalledWith("ROLLBACK");
  expect(f.query).not.toHaveBeenCalledWith("COMMIT");
});
it("rejects extra plan fields and malformed approved policy", async () => {
  const f = fixture();
  for (const p of [
    { ...plan, actor: "forged" },
    { ...plan, template: {} },
  ])
    await expect(
      f.api.confirm("r1", p as never, {
        initializeEmptyCases: true,
        reviewedExactStudents: true,
      }),
    ).rejects.toThrow();
  expect(f.query).not.toHaveBeenCalled();
});
it("read-only recovery never calls initialization", async () => {
  const f = fixture();
  f.query.mockImplementation(async (sql) => ({
    rows: sql.includes("clearance_assert_operator_acl")
      ? [{ allowed: true }]
      : sql.includes("AS result")
        ? [
            {
              result: {
                status: "unknown",
                receipt: null,
                automaticRetryAllowed: false,
              },
            },
          ]
        : [],
  }));
  expect(await f.api.recover("term", "t", "r1")).toEqual({
    status: "unknown",
    receipt: null,
    automaticRetryAllowed: false,
  });
  expect(f.query.mock.calls.some(([q]) => q.includes("public.clearance_initialize("))).toBe(false);
});
it("private or mismatched recovery data rejected before release", async () => {
  const f = fixture();
  f.query.mockImplementation(async (sql) => ({
    rows: sql.includes("clearance_assert_operator_acl")
      ? [{ allowed: true }]
      : sql.includes("AS result")
        ? [
            {
              result: {
                status: "unknown",
                receipt: null,
                automaticRetryAllowed: false,
                private: "secret",
              },
            },
          ]
        : [],
  }));
  await expect(f.api.recover("term", "t", "r1")).rejects.toThrow();
  expect(f.query).toHaveBeenCalledWith("ROLLBACK");
});

it("rejects valid plan for another requested scope", async () => {
  const f = fixture();
  await expect(f.api.plan("other", "t")).rejects.toThrow();
  expect(f.query).toHaveBeenCalledWith("ROLLBACK");
});
