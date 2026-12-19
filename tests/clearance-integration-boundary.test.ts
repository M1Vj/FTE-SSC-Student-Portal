import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { readClearanceCommand } from "../src/server/clearance/request";
import {
  loadClearanceSnapshot,
  type ClearanceSnapshotReader,
} from "../src/server/clearance/snapshot";
import { newClearanceRecord } from "../src/domain/clearance-commands";
const template = {
  id: "demo",
  revision: 1,
  termId: "term",
  requirements: [{ id: "dues", label: "Dues", kind: "payment" as const, sourceId: "payable" }],
  signoffRoles: ["finance"],
};
const body = {
  action: "sign",
  role: "finance",
  requestId: "r1",
  expectedVersion: 0,
  expectedEvaluationDigest: "a".repeat(64),
};
const request = (value: unknown, headers = { "content-type": "application/json" }) =>
  new Request("https://example.test", { method: "POST", headers, body: JSON.stringify(value) });
const token = "a".repeat(64);
function reader(): ClearanceSnapshotReader {
  return {
    tokens: vi.fn(async () => ({ evidenceToken: token, transactionToken: token })),
    case: vi.fn(async () => ({ record: newClearanceRecord(template, "DEMO-1"), template })),
    grants: vi.fn(async () => [
      { subject: "officer:demo", termId: "term", action: "read", role: null, active: true },
    ]),
    evidence: vi.fn(async () => []),
  };
}
describe("clearance command boundary", () => {
  it("accepts only expected sign fields", async () =>
    expect(await readClearanceCommand(request(body))).toEqual(body));
  for (const extra of ["actor", "evidence", "grants", "studentId", "canVerifyManual", "__proto__"])
    it(`rejects ${extra}`, async () => {
      const input = JSON.parse(JSON.stringify(body));
      Object.defineProperty(input, extra, { value: true, enumerable: true });
      await expect(readClearanceCommand(request(input))).rejects.toThrow();
    });
  it("rejects oversized body", async () =>
    expect(
      readClearanceCommand(request({ ...body, role: "x".repeat(16_800_000) })),
    ).rejects.toThrow());
  it("rejects nonjson", async () =>
    expect(
      readClearanceCommand(request(body, { "content-type": "text/plain" })),
    ).rejects.toThrow());
  it("rejects unsafe revision", async () =>
    expect(
      readClearanceCommand(request({ ...body, expectedVersion: Number.MAX_SAFE_INTEGER + 1 })),
    ).rejects.toThrow());
  it("requires manual basis", async () =>
    expect(
      readClearanceCommand(
        request({ ...body, action: "verify_manual", requirementId: "dues", reason: "Seen" }),
      ),
    ).rejects.toThrow());
  it("accepts manual verification without actor", async () =>
    expect(
      await readClearanceCommand(
        request({
          action: "verify_manual",
          requirementId: "dues",
          reason: "Reviewed",
          evidenceDescription: "Receipt inspected",
          requestId: "r",
          expectedVersion: 0,
          expectedEvaluationDigest: "a".repeat(64),
        }),
      ),
    ).toMatchObject({ action: "verify_manual" }));
});
describe("consistent trusted clearance snapshot", () => {
  it("returns unknown evidence safely", async () =>
    expect(await loadClearanceSnapshot("case", "officer:demo", reader())).toMatchObject({
      sourceRevision: token,
    }));
  it("rejects missing permission before evidence", async () => {
    const r = reader();
    r.grants = async () => [];
    await expect(loadClearanceSnapshot("case", "officer:demo", r)).rejects.toThrow();
    expect(r.evidence).not.toHaveBeenCalled();
  });
  it("rejects source/grant changes", async () => {
    const r = reader();
    r.tokens = vi
      .fn()
      .mockResolvedValueOnce({ evidenceToken: token, transactionToken: token })
      .mockResolvedValueOnce({ evidenceToken: token, transactionToken: "b".repeat(64) });
    await expect(loadClearanceSnapshot("case", "officer:demo", r)).rejects.toThrow();
  });
  it("rejects case change", async () => {
    const r = reader();
    const old = { record: newClearanceRecord(template, "DEMO-1"), template };
    r.case = vi
      .fn()
      .mockResolvedValueOnce(old)
      .mockResolvedValueOnce({ ...old, record: { ...old.record, version: 1 } });
    await expect(loadClearanceSnapshot("case", "officer:demo", r)).rejects.toThrow();
  });
  it("rejects malformed tokens", async () => {
    const r = reader();
    r.tokens = async () => ({ evidenceToken: "x", transactionToken: "x" });
    await expect(loadClearanceSnapshot("case", "officer:demo", r)).rejects.toThrow();
  });
});

describe("authenticated mutation response", () => {
  it("rejects unauthenticated before body/guard/database", async () => {
    const { clearanceMutationResponse } = await import("../src/server/clearance/http");
    const guard = vi.fn(),
      tx = vi.fn();
    const response = await clearanceMutationResponse(request(body), "case", {
      authenticatedSubject: async () => null,
      assertMutationRequest: guard,
      transaction: tx,
      now: () => "2026-11-09T00:00:00Z",
    });
    expect(response.status).toBe(401);
    expect(guard).not.toHaveBeenCalled();
    expect(tx).not.toHaveBeenCalled();
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
  it("does not expose internal errors or run database after guard failure", async () => {
    const { clearanceMutationResponse } = await import("../src/server/clearance/http");
    const tx = vi.fn();
    const response = await clearanceMutationResponse(request(body), "case", {
      authenticatedSubject: async () => "officer:demo",
      assertMutationRequest: async () => {
        throw new Error("private credential error");
      },
      transaction: tx,
      now: () => "2026-11-09T00:00:00Z",
    });
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("credential");
    expect(tx).not.toHaveBeenCalled();
  });
});

it("accepts a valid hundred-requirement evaluation token", async () => {
  const { evaluateClearance } = await import("../src/domain/clearance");
  const many = {
    ...template,
    requirements: Array.from({ length: 100 }, (_, i) => ({
      id: `requirement-${i}`,
      label: `Requirement ${i}`,
      kind: "payment" as const,
      sourceId: `payable-${i}`,
    })),
  };
  const evaluation = evaluateClearance(many, "DEMO-1", []);
  expect(evaluation.evaluationToken.length).toBeGreaterThan(12000);
  const command = {
    ...body,
    expectedEvaluationDigest: (await import("node:crypto"))
      .createHash("sha256")
      .update(evaluation.evaluationToken)
      .digest("hex"),
  };
  expect(await readClearanceCommand(request(command))).toEqual(command);
});

it("binds digest to server evaluation and commits only the derived command", async () => {
  const { clearanceMutationResponse } = await import("../src/server/clearance/http");
  const { evaluateClearance } = await import("../src/domain/clearance");
  const { createHash } = await import("node:crypto");
  const record = newClearanceRecord(template, "DEMO-1");
  const evaluation = evaluateClearance(template, "DEMO-1", []);
  const commit = vi.fn(async () => ({ caseId: "case", version: 1 }));
  const dependencies = {
    authenticatedSubject: async () => "officer:demo",
    assertMutationRequest: async () => {},
    now: () => "2026-11-09T00:00:00Z",
    transaction: async <T>(
      work: (tx: import("../src/server/clearance/execute").ClearanceTransaction) => Promise<T>,
    ) =>
      work({
        readCase: async () => ({ record, template, evidence: [], sourceRevision: token }),
        readGrants: async () =>
          ["read", "override"].map((action) => ({
            subject: "officer:demo",
            termId: "term",
            action,
            role: null,
            active: true,
          })),
        commit,
      }),
  };
  const command = {
    action: "hold",
    requirementId: "dues",
    reason: "Check",
    requestId: "r1",
    expectedVersion: 0,
    expectedEvaluationDigest: createHash("sha256").update(evaluation.evaluationToken).digest("hex"),
  };
  const response = await clearanceMutationResponse(request(command), "case", dependencies);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ caseId: "case", version: 1, reloadRequired: true });
  expect(commit).toHaveBeenCalledTimes(1);
  const stale = await clearanceMutationResponse(
    request({ ...command, expectedEvaluationDigest: "b".repeat(64) }),
    "case",
    dependencies,
  );
  expect(stale.status).toBe(409);
  expect(commit).toHaveBeenCalledTimes(1);
});
