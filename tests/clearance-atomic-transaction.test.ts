import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { createAtomicClearanceTransaction } from "../src/server/clearance/atomic-transaction";
import { executeClearanceCommand } from "../src/server/clearance/execute";
import { newClearanceRecord } from "../src/domain/clearance-commands";
import { evaluateClearance } from "../src/domain/clearance";
import type { ConfiguredClearanceTemplate } from "../src/server/clearance/source-plan";
const id = "00000000-0000-4000-8000-000000000001",
  actor = "officer:synthetic",
  now = "2026-11-10T00:00:00Z";
const template: ConfiguredClearanceTemplate = {
  id: "template",
  termId: "term",
  revision: 1,
  requirements: [
    { id: "manual", kind: "manual", sourceId: "manual-source", label: "Paper record" },
  ],
  signoffRoles: ["finance"],
  sourcePlan: {
    templateId: "template",
    templateRevision: 1,
    termId: "term",
    status: "approved",
    authorityReference: "Synthetic reviewed policy",
    approvedBy: actor,
    reviewedStudentIds: ["DEMO-1"],
    bindings: [],
  },
};
function setup(withSource = false) {
  const selectedTemplate = structuredClone(template);
  if (withSource) {
    selectedTemplate.requirements[0] = {
      id: "manual",
      kind: "payment",
      sourceId: id,
      label: "Paper record",
    };
    selectedTemplate.sourcePlan!.bindings = [
      { requirementId: "manual", kind: "payment", sourceId: id, chargeCents: 100 },
    ];
  }
  let epoch = 1,
    fail = "",
    revokeAt = "";
  let sourceResult: unknown;
  const record = newClearanceRecord(selectedTemplate, "DEMO-1");
  const raw = {
    caseId: id,
    record,
    template: selectedTemplate,
    grants: ["read", "verify_manual"].map((action) => ({
      subject: actor,
      termId: "term",
      action,
      role: null,
      active: true,
    })),
    evidenceToken: "a".repeat(64),
    transactionToken: "b".repeat(64),
  };
  const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
    void values;
    if (sql === revokeAt) epoch++;
    if (fail && sql.startsWith(fail)) throw Error("private SQL failure");
    return {
      rows: sql.includes("clearance_assert_runtime_acl")
        ? [{ allowed: true }]
        : sql.includes("clearance_read_atomic_case")
          ? [{ result: structuredClone(raw) }]
          : sql.includes("clearance_read_scoped_source") && sourceResult
            ? [{ result: sourceResult }]
            : sql.includes("clearance_commit_case")
              ? [{ result: { caseId: id, version: 1 } }]
              : [],
    };
  });
  const release = vi.fn();
  const connect = vi.fn(async () => ({ query, release }));
  const tx = createAtomicClearanceTransaction(
    actor,
    async () => ({ subject: actor, officerEpoch: epoch }),
    { connect },
    () => now,
  );
  const command = {
    action: "verify_manual" as const,
    requirementId: "manual",
    reason: "Checked synthetic record",
    evidenceDescription: "Synthetic receipt",
    requestId: "request-1",
    expectedVersion: 0,
    expectedEvaluationToken: evaluateClearance(selectedTemplate, "DEMO-1", []).evaluationToken,
  };
  const execute = () =>
    executeClearanceCommand(id, command, {
      authenticatedSubject: async () => actor,
      assertMutationRequest: async () => {},
      now: () => now,
      transaction: tx,
    });
  return {
    tx,
    query,
    release,
    connect,
    raw,
    execute,
    fail: (s: string) => (fail = s),
    revokeAt: (s: string) => (revokeAt = s),
    returnSource: (value: unknown) => {
      sourceResult = value;
    },
  };
}
describe("inactive atomic clearance transaction adapter", () => {
  it("redacts connection acquisition errors before a transaction exists", async () => {
    const tx = createAtomicClearanceTransaction(
      actor,
      async () => ({ subject: actor, officerEpoch: 1 }),
      {
        connect: async () => {
          throw Error("private driver connection detail");
        },
      },
      () => now,
    );
    await expect(tx(async () => null)).rejects.toMatchObject({
      status: 503,
      message: "Clearance permissions are unavailable.",
    });
  });
  it("redacts unavailable session-reader errors", async () => {
    const connect = vi.fn();
    const tx = createAtomicClearanceTransaction(
      actor,
      async () => {
        throw Error("private session lookup");
      },
      { connect },
      () => now,
    );
    await expect(tx(async () => null)).rejects.toMatchObject({ status: 503 });
    expect(connect).not.toHaveBeenCalled();
  });
  it("uses one exclusive transaction for fenced snapshot, command and final COMMIT", async () => {
    const f = setup();
    expect(await f.execute()).toEqual({ caseId: id, version: 1 });
    expect(f.connect).toHaveBeenCalledTimes(1);
    const calls = f.query.mock.calls.map((c) => c[0]);
    expect(calls[0]).toBe("BEGIN");
    expect(calls[1]).toBe("SET LOCAL ROLE fte_clearance_runtime");
    expect(calls.at(-1)).toBe("COMMIT");
    expect(calls.filter((s) => s.includes("clearance_read_atomic_case"))).toHaveLength(1);
    expect(calls.filter((s) => s.includes("clearance_commit_case"))).toHaveLength(1);
    expect(f.release).toHaveBeenCalledWith(true);
    const state = JSON.parse(
      String(f.query.mock.calls.find((c) => c[0].includes("clearance_commit_case"))![1]![4]),
    );
    expect(state.audit[0].commandDigest).toMatch(/^[a-f0-9]{64}$/);
  });
  it.each([
    "BEGIN",
    "SET LOCAL ROLE",
    "SELECT public.clearance_read_atomic_case",
    "SELECT public.clearance_commit_case",
  ])("fails closed on %s without committing", async (failure) => {
    const f = setup();
    f.fail(failure);
    await expect(f.execute()).rejects.toThrow();
    expect(f.query.mock.calls.some((c) => c[0] === "COMMIT")).toBe(false);
    expect(f.release).toHaveBeenCalledWith(true);
  });
  it("rolls back a session revocation after mutation RPC but before COMMIT", async () => {
    const f = setup();
    f.revokeAt(
      "SELECT public.clearance_commit_case($1::uuid,$2::text,$3::bigint,$4::text,$5::jsonb) AS result",
    );
    await expect(f.execute()).rejects.toMatchObject({ status: 401 });
    expect(f.query.mock.calls.at(-1)![0]).toBe("ROLLBACK");
  });
  it("never retries or declares rollback after an uncertain COMMIT", async () => {
    const f = setup();
    f.fail("COMMIT");
    await expect(f.execute()).rejects.toThrow("outcome unknown");
    expect(f.query.mock.calls.filter((c) => c[0] === "COMMIT")).toHaveLength(1);
    expect(f.query.mock.calls.some((c) => c[0] === "ROLLBACK")).toBe(false);
    expect(f.release).toHaveBeenCalledWith(true);
  });
  it("isolates a source SQL error and permits explicit authorized manual verification", async () => {
    const f = setup(true);
    f.fail("SELECT public.clearance_read_scoped_source");
    expect(await f.execute()).toEqual({ caseId: id, version: 1 });
    const calls = f.query.mock.calls.map((c) => c[0]);
    const source = calls.findIndex((c) =>
      c.startsWith("SELECT public.clearance_read_scoped_source"),
    );
    expect(calls.slice(source - 1, source + 3)).toEqual([
      "SAVEPOINT clearance_source_read",
      calls[source],
      "ROLLBACK TO SAVEPOINT clearance_source_read",
      "RELEASE SAVEPOINT clearance_source_read",
    ]);
    expect(calls.at(-1)).toBe("COMMIT");
    expect(
      calls.filter((c) => c.startsWith("SELECT public.clearance_read_scoped_source")),
    ).toHaveLength(1);
  });
  it.each([
    "SAVEPOINT clearance_source_read",
    "ROLLBACK TO SAVEPOINT clearance_source_read",
    "RELEASE SAVEPOINT clearance_source_read",
  ])("fails closed when source isolation fails at %s", async (failure) => {
    const f = setup(true);
    f.fail(failure);
    await expect(f.execute()).rejects.toMatchObject({ status: 503 });
    const calls = f.query.mock.calls.map((c) => c[0]);
    expect(calls).not.toContain("COMMIT");
    expect(calls.some((c) => c.startsWith("SELECT public.clearance_commit_case"))).toBe(false);
    expect(calls.at(-1)).toBe("ROLLBACK");
    expect(f.release).toHaveBeenCalledWith(true);
  });
  it("rechecks session identity after source recovery rather than treating recovery as authorization", async () => {
    const f = setup(true);
    f.revokeAt("ROLLBACK TO SAVEPOINT clearance_source_read");
    await expect(f.execute()).rejects.toMatchObject({ status: 401 });
    expect(
      f.query.mock.calls.some((c) => c[0].startsWith("SELECT public.clearance_commit_case")),
    ).toBe(false);
  });
  it("source recovery never supplies a missing manual-verification grant", async () => {
    const f = setup(true);
    f.raw.grants = f.raw.grants.filter((g) => g.action !== "verify_manual");
    await expect(f.execute()).rejects.toMatchObject({ status: 503 });
    expect(
      f.query.mock.calls.some((c) => c[0].startsWith("SELECT public.clearance_commit_case")),
    ).toBe(false);
  });
  it.each([false, true])(
    "releases a successful SQL source read, failing closed if release fails (%s)",
    async (failRelease) => {
      const f = setup(true);
      f.returnSource({
        caseId: id,
        caseVersion: 0,
        templateId: "template",
        templateRevision: 1,
        termId: "term",
        studentId: "DEMO-1",
        requirementId: "manual",
        sourceId: id,
        kind: "payment",
        complete: true,
        source: { payable: null, submissions: [] },
      });
      if (failRelease) f.fail("RELEASE SAVEPOINT clearance_source_read");
      if (failRelease) await expect(f.execute()).rejects.toMatchObject({ status: 503 });
      else expect(await f.execute()).toEqual({ caseId: id, version: 1 });
      const calls = f.query.mock.calls.map((c) => c[0]);
      expect(calls).not.toContain("ROLLBACK TO SAVEPOINT clearance_source_read");
      expect(calls.filter((c) => c === "RELEASE SAVEPOINT clearance_source_read")).toHaveLength(1);
      expect(calls.includes("COMMIT")).toBe(!failRelease);
    },
  );
  it("rejects cross-case and cross-actor misuse before mutation", async () => {
    const f = setup();
    await expect(
      f.tx(async (tx) => {
        await tx.readCase(id);
        return tx.readGrants("officer:other", "term");
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(f.query.mock.calls.some((c) => c[0].includes("clearance_commit_case"))).toBe(false);
  });
  it("rejects malformed returned tokens and mismatched case IDs", async () => {
    const f = setup();
    f.raw.transactionToken = "bad";
    await expect(f.execute()).rejects.toMatchObject({ status: 503 });
    const other = setup();
    other.raw.caseId = "other";
    await expect(other.execute()).rejects.toMatchObject({ status: 503 });
  });
  it("rejects missing read grant without relying on configure grant", async () => {
    const f = setup();
    f.raw.grants = [];
    await expect(f.execute()).rejects.toMatchObject({ status: 403 });
  });
  it("does not accept a source token different from this locked snapshot", async () => {
    const f = setup();
    await expect(
      f.tx(async (tx) => {
        const loaded = (await tx.readCase(id))!;
        return tx.commit({
          caseId: id,
          actor,
          expectedVersion: 0,
          expectedSourceRevision: "c".repeat(64),
          record: loaded.record,
        });
      }),
    ).rejects.toMatchObject({ status: 403 });
  });
});
