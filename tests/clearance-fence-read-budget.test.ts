import { afterEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ pool: undefined as unknown, readSession: vi.fn() }));
vi.mock("../src/server/clearance/postgres-pool", () => ({
  createClearancePostgresPool: () => h.pool,
}));
vi.mock("../src/server/clearance/runtime-guard", () => ({
  readClearanceOfficerSession: () => h.readSession(),
  guardClearanceRequest: async () => {},
}));
import { createOfficerClearanceRuntime } from "../src/server/clearance/runtime";
import { newClearanceRecord } from "../src/domain/clearance-commands";
import { canonicalClearanceJson } from "../src/server/clearance/canonical-json";
import { evaluateClearance } from "../src/domain/clearance";
import type { ConfiguredClearanceTemplate } from "../src/server/clearance/source-plan";

const actor = "officer:00000000-0000-4000-8000-000000000010";
const id = "00000000-0000-4000-8000-000000000001";
const source = "00000000-0000-4000-8000-000000000020";
const scope = {
  termId: "term",
  templateId: "template",
  templateRevision: 1,
  termLabel: "Term",
  templateLabel: "Template",
};
const template: ConfiguredClearanceTemplate = {
  id: "template",
  termId: "term",
  revision: 1,
  signoffRoles: ["finance"],
  requirements: [{ id: "dues", label: "Dues", kind: "payment", sourceId: source }],
  sourcePlan: {
    templateId: "template",
    templateRevision: 1,
    termId: "term",
    status: "approved",
    authorityReference: "Synthetic approval",
    approvedBy: "Council",
    reviewedStudentIds: ["DEMO-1"],
    bindings: [{ requirementId: "dues", sourceId: source, kind: "payment", chargeCents: 5000 }],
  },
};
function fixture(paid = false) {
  let epoch = 7,
    canRead = true,
    pending = false,
    catalogValid = true;
  let connectionCount = 0,
    networkBudgetMs = 0;
  let loseCommit = false;
  const queries: string[] = [];
  let record = newClearanceRecord(template, "DEMO-1");
  const grants = () => [
    { subject: actor, termId: "term", action: "read", role: null, active: canRead },
    { subject: actor, termId: "term", action: "sign", role: "finance", active: canRead },
  ];
  const digest = createHash("sha256").update(canonicalClearanceJson(template)).digest("hex");
  const approved = () => ({
    configuration: { active: { revision: 1, digest }, approval: { revision: 1, digest, template } },
    roster: {
      revision: 1,
      identities: [{ studentId: "DEMO-1", name: "Synthetic student" }],
      memberships: [{ studentId: "DEMO-1", termId: "term" }],
    },
  });
  h.readSession.mockImplementation(async () => {
    networkBudgetMs += 150;
    return { subject: actor, officerEpoch: epoch };
  });
  const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
    queries.push(sql);
    networkBudgetMs += 150;
    if (loseCommit && sql === "COMMIT" && record.version > 0) {
      loseCommit = false;
      throw Error("Lost commit response");
    }
    if (sql.includes("clearance_assert_runtime_acl")) return { rows: [{ allowed: true }] };
    let result: unknown;
    if (sql.includes("clearance_read_officer_context")) {
      result =
        values?.[4] === "cases"
          ? [id]
          : values?.[4] === "grants"
            ? grants()
            : values?.[4] === "student"
              ? { studentId: "DEMO-1", name: "Synthetic student", program: "", year: "" }
              : approved();
    } else if (sql.includes("clearance_read_atomic_case")) {
      if (!catalogValid) throw Error("Changed policy catalog proof");
      result = {
        caseId: id,
        record,
        template,
        grants: grants(),
        evidenceToken: "a".repeat(64),
        transactionToken: "b".repeat(64),
      };
    } else if (sql.includes("clearance_read_scoped_source"))
      result = paid
        ? {
            caseId: id,
            caseVersion: record.version,
            templateId: "template",
            templateRevision: 1,
            termId: "term",
            studentId: "DEMO-1",
            requirementId: "dues",
            sourceId: source,
            kind: "payment",
            complete: true,
            source: {
              payable: { id: source, version: 1, config: { id: source, version: 1 } },
              submissions: [
                {
                  id: "receipt",
                  payable_id: source,
                  student_id: "DEMO-1",
                  payment_status: "verified",
                  total_cents: 5000,
                  data: {
                    id: "receipt",
                    payableId: source,
                    identity: { studentId: "DEMO-1" },
                    paymentStatus: "verified",
                    totalCents: 5000,
                    paidCents: 5000,
                  },
                },
              ],
            },
          }
        : {};
    else if (sql.includes("clearance_prepare_request"))
      result = {
        caseId: id,
        requestId: values![2],
        status: "admitted",
        automaticRetryAllowed: false,
      };
    else if (sql.includes("clearance_commit_case")) {
      record = JSON.parse(String(values![4]));
      result = { caseId: id, version: record.version };
    } else if (sql.includes("clearance_recover_request"))
      result = {
        caseId: id,
        actor,
        requestId: values![2],
        commandDigest: values![3],
        observedVersion: record.version,
        ...(record.version > 0 ? { status: "committed", version: 1 } : { status: "not_found" }),
      };
    else if (sql.includes("clearance_inspect_fence"))
      result = {
        caseId: id,
        observedVersion: 0,
        automaticRetryAllowed: false,
        ...(pending
          ? { status: "pending", requestId: "original-request", recoveryStatus: "not_found" }
          : { status: "clear" }),
      };
    return { rows: result === undefined ? [] : [{ result }] };
  });
  h.pool = {
    connect: async () => {
      connectionCount++;
      return { query, release: vi.fn() };
    },
    close: async () => {},
  };
  const runtime = createOfficerClearanceRuntime({ connectionString: "synthetic", scope });
  const sessionKey = createHash("sha256")
    .update(JSON.stringify([JSON.stringify([actor, 7]), "term", "template", 1, null]))
    .digest("hex");
  const inspect = () =>
    runtime.handle(
      new Request("https://example.test/clearance", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "inspect", sessionKey, caseId: id }),
      }),
    );
  const signRequest = {
    caseId: id,
    role: "finance",
    requestId: "original-paid-sign",
    expectedRevision: 0,
    evaluationToken: evaluateClearance(template, "DEMO-1", [
      {
        ...record.scope,
        requirementId: "dues",
        sourceId: source,
        kind: "payment",
        revision: 1,
        sourceToken: "a".repeat(64),
        final: true,
        chargeCents: 5000,
        paidCents: 5000,
      },
    ]).evaluationToken,
  };
  const sign = () =>
    runtime.handle(
      new Request("https://example.test/clearance", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "sign",
          sessionKey,
          request: signRequest,
        }),
      }),
    );
  const recover = () =>
    runtime.handle(
      new Request("https://example.test/clearance", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "recover",
          sessionKey,
          request: signRequest,
        }),
      }),
    );
  const print = () =>
    runtime.print(
      new Request("https://example.test/clearance/print", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ caseId: id, afterCaseId: null }),
      }),
    );
  return {
    inspect,
    sign,
    recover,
    print,
    loseCommit: () => {
      loseCommit = true;
    },
    resetMetrics: () => {
      connectionCount = 0;
      networkBudgetMs = 0;
      queries.length = 0;
    },
    queries,
    query,
    record,
    setRead: (value: boolean) => {
      canRead = value;
    },
    setPending: () => {
      pending = true;
    },
    rotate: () => {
      epoch++;
    },
    invalidateCatalog: () => {
      catalogValid = false;
    },
    metrics: () => ({
      connections: connectionCount,
      sqlQueries: queries.length,
      sourceReads: queries.filter((s) => s.includes("clearance_read_scoped_source")).length,
      networkBudgetMs,
    }),
  };
}
afterEach(() => vi.clearAllMocks());
it("prints one private case with both durable fence checks and one trusted projection transaction", async () => {
  const f = fixture(true);
  const response = await f.print();
  expect(response.status).toBe(200);
  const value = await response.json();
  expect(value.result).toMatchObject({
    caseId: id,
    revision: 0,
    student: { id: "DEMO-1" },
    finances: { balanceCents: 0 },
  });
  expect(f.metrics()).toMatchObject({ connections: 4, sourceReads: 1 });
  expect(f.metrics().networkBudgetMs).toBeLessThan(15_000);
  expect(f.queries.filter((s) => s.includes("clearance_inspect_fence"))).toHaveLength(2);
  expect(
    f.queries.some((s) =>
      /clearance_commit_case|clearance_prepare_request|clearance_cancel/.test(s),
    ),
  ).toBe(false);
});
it("refuses private print before reading sources while the original fence remains pending", async () => {
  const f = fixture(true);
  f.setPending();
  expect((await f.print()).status).toBe(503);
  expect(f.metrics().sourceReads).toBe(0);
  expect(f.queries.filter((s) => s.includes("clearance_inspect_fence"))).toHaveLength(1);
});
it("discards the print projection when the final fence reports a different version", async () => {
  const f = fixture(true),
    query = f.query.getMockImplementation()!;
  let fences = 0;
  f.query.mockImplementation(async (sql, values) => {
    const r = await query(sql, values);
    if (sql.includes("clearance_inspect_fence") && ++fences === 2)
      return {
        rows: [
          {
            result: {
              caseId: id,
              status: "clear",
              observedVersion: 1,
              automaticRetryAllowed: false,
            },
          },
        ],
      };
    return r;
  });
  expect((await f.print()).status).toBe(503);
  expect(f.queries.filter((s) => s.includes("clearance_inspect_fence"))).toHaveLength(2);
});
it("discards the print when the account epoch changes during its source projection", async () => {
  const f = fixture(true),
    query = f.query.getMockImplementation()!;
  f.query.mockImplementation(async (sql, values) => {
    const r = await query(sql, values);
    if (sql.includes("clearance_read_scoped_source")) f.rotate();
    return r;
  });
  expect((await f.print()).status).toBe(401);
  expect(f.queries.some((s) => /clearance_commit_case|clearance_prepare_request/.test(s))).toBe(
    false,
  );
});
it("batches paid sign admission, authoritative commit and fresh receipt within a bounded real-adapter read count", async () => {
  const f = fixture(true);
  const response = await f.sign();
  expect({
    status: response.status,
    metrics: f.metrics(),
    body: await response.json(),
  }).toMatchObject({ status: 200 });
  expect(f.queries.filter((s) => s.includes("clearance_commit_case"))).toHaveLength(1);
  expect(f.metrics().connections).toBeLessThanOrEqual(5);
  expect(f.metrics().networkBudgetMs).toBeLessThan(15_000);
});
it("recovers the immutable original sign after a lost commit without replay within the same read budget", async () => {
  const f = fixture(true);
  f.loseCommit();
  expect((await f.sign()).status).toBe(503);
  expect(f.queries.filter((s) => s.includes("clearance_commit_case"))).toHaveLength(1);
  f.resetMetrics();
  const result = await f.recover();
  expect(result.status).toBe(200);
  expect((await result.json()).result).toMatchObject({
    status: "committed",
    requestId: "original-paid-sign",
    version: 1,
    automaticRetryAllowed: false,
  });
  expect(f.queries.some((s) => /clearance_prepare_request|clearance_commit_case/.test(s))).toBe(
    false,
  );
  expect(f.metrics().connections).toBeLessThanOrEqual(3);
  expect(f.metrics().networkBudgetMs).toBeLessThan(15_000);
});
it.each(["grant", "catalog"])(
  "rechecks %s in the atomic command after admission rather than trusting the receipt projection",
  async (change) => {
    const f = fixture(true),
      query = f.query.getMockImplementation()!;
    f.query.mockImplementation(async (sql, values) => {
      const result = await query(sql, values);
      if (sql.includes("clearance_prepare_request")) {
        if (change === "grant") f.setRead(false);
        else f.invalidateCatalog();
      }
      return result;
    });
    expect((await f.sign()).ok).toBe(false);
    expect(f.queries.some((s) => s.includes("clearance_commit_case"))).toBe(false);
  },
);
it("retains the mandatory atomic case proof before fence admission on the same transaction", async () => {
  const f = fixture(true);
  expect((await f.sign()).status).toBe(200);
  const prepare = f.queries.findIndex((s) => s.includes("clearance_prepare_request"));
  expect(f.queries[prepare - 1]).toContain("clearance_read_atomic_case");
  expect(f.queries[prepare + 1]).toBe("COMMIT");
});
it("inspects an empty durable fence without re-evaluating payable evidence or exceeding the unchanged client deadline", async () => {
  const f = fixture();
  const response = await f.inspect();
  expect(response.status).toBe(200);
  expect((await response.json()).result).toEqual({ status: "clear", observedVersion: 0 });
  expect(f.metrics()).toMatchObject({ sourceReads: 0 });
  expect(f.metrics().connections).toBeLessThanOrEqual(6);
  // Deterministic 150ms per SQL/session verification models serial distant DB
  // roundtrips, not an assertion of live latency or a relaxed request timeout.
  expect(f.metrics().networkBudgetMs).toBeLessThan(15_000);
});
it("keeps original pending identity and performs the dedicated fence RPC without writes", async () => {
  const f = fixture();
  f.setPending();
  const result = await (await f.inspect()).json();
  expect(result.result).toMatchObject({
    status: "pending",
    requestId: "original-request",
    recoveryStatus: "not_found",
  });
  expect(f.queries.filter((s) => s.includes("clearance_inspect_fence"))).toHaveLength(1);
  expect(
    f.queries.some((s) => /clearance_prepare_request|clearance_apply|clearance_cancel/i.test(s)),
  ).toBe(false);
});
it("rejects changed grants and stale session before releasing fence status", async () => {
  const f = fixture();
  f.setRead(false);
  expect((await f.inspect()).status).toBe(403);
  expect(f.queries.some((s) => s.includes("clearance_inspect_fence"))).toBe(false);
  const stale = fixture();
  stale.rotate();
  expect((await stale.inspect()).status).toBe(401);
});
it("retains the atomic case catalog-proof read and fails closed when it is stale", async () => {
  const f = fixture();
  f.invalidateCatalog();
  expect((await f.inspect()).status).toBe(503);
  expect(f.queries.some((s) => s.includes("clearance_read_atomic_case"))).toBe(true);
  expect(f.queries.some((s) => s.includes("clearance_inspect_fence"))).toBe(false);
});
it("discards status after account epoch changes during the locked case read", async () => {
  const f = fixture();
  const query = f.query.getMockImplementation()!;
  let rotated = false;
  f.query.mockImplementation(async (sql, values) => {
    const result = await query(sql, values);
    if (!rotated && sql.includes("clearance_read_atomic_case")) {
      rotated = true;
      f.rotate();
    }
    return result;
  });
  expect((await f.inspect()).status).toBe(401);
  expect(f.queries.some((s) => s.includes("clearance_inspect_fence"))).toBe(false);
});
it("does not inspect a case whose trusted atomic reader finds a different scope", async () => {
  const f = fixture();
  f.record.scope.termId = "other-term";
  expect((await f.inspect()).status).toBe(503);
  expect(f.queries.some((s) => s.includes("clearance_inspect_fence"))).toBe(false);
});
