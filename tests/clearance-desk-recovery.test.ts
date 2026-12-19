import { describe, expect, it } from "vitest";
import type { ClearanceCase, SignoffRequest } from "../src/domain/clearance-workspace";
import {
  snapshotPendingClearanceOperation,
  reconcileClearanceDeskOperation,
  type ClearanceDeskRecoveryResult,
} from "../src/domain/clearance-desk-recovery";
const item: ClearanceCase = {
  id: "case-a",
  revision: 1,
  studentId: "2026-001",
  name: "Sample Student",
  program: "BSED",
  year: "1",
  authorizedRole: "Finance officer",
  evaluation: {
    scope: {
      studentId: "2026-001",
      templateId: "template-a",
      templateRevision: 1,
      termId: "term-a",
    },
    requirements: [],
    eligibleForSignoff: true,
    cleared: false,
    evaluationToken: "evidence-a",
    missingSignoffRoles: ["Finance officer", "Dean"],
    staleSignoffRoles: [],
  },
};
const request: SignoffRequest = {
  caseId: item.id,
  expectedRevision: 1,
  evaluationToken: "evidence-a",
  role: "Finance officer",
  requestId: "request-a",
};

const pending = () => snapshotPendingClearanceOperation(item, request);
const result = (): ClearanceDeskRecoveryResult => ({
  status: "committed",
  caseId: item.id,
  requestId: request.requestId,
  version: 2,
  reloadRequired: true,
  automaticRetryAllowed: false,
});
const fresh = () => ({ ...structuredClone(item), revision: 2 });
describe("clearance desk recovery fencing", () => {
  it("requires the original receipt and fresh scope without claiming current signoff", () => {
    const current = fresh();
    expect(reconcileClearanceDeskOperation(pending(), result(), current)).toBe(current);
    expect(current.evaluation.cleared).toBe(false);
  });
  it.each(["unknown", "not_found"] as const)("never unlocks on %s", (status) => {
    expect(() =>
      reconcileClearanceDeskOperation(
        pending(),
        { ...result(), status, observedVersion: 1 } as ClearanceDeskRecoveryResult,
        fresh(),
      ),
    ).toThrow();
  });
  it("freezes original command before callback mutation", () => {
    const before = structuredClone(item);
    const command = structuredClone(request);
    const original = snapshotPendingClearanceOperation(before, command);
    before.studentId = "other";
    command.requestId = "other";
    expect(original.before.studentId).toBe(item.studentId);
    expect(original.request.requestId).toBe(request.requestId);
  });
  it.each([
    { caseId: "other" },
    { requestId: "other" },
    { version: 3 },
    { version: 1 },
    { reloadRequired: false },
    { automaticRetryAllowed: true },
  ])("rejects mismatched recovery %j", (patch) => {
    expect(() =>
      reconcileClearanceDeskOperation(
        pending(),
        { ...result(), ...patch } as ClearanceDeskRecoveryResult,
        fresh(),
      ),
    ).toThrow();
  });
  it.each([{ id: "other" }, { studentId: "other" }, { revision: 1 }, { revision: NaN }])(
    "rejects wrong fresh projection %j",
    (patch) => {
      expect(() =>
        reconcileClearanceDeskOperation(pending(), result(), { ...fresh(), ...patch }),
      ).toThrow();
    },
  );
  it.each(["studentId", "termId", "templateId", "templateRevision"])(
    "rejects changed scope %s",
    (key) => {
      const next = fresh();
      (next.evaluation.scope as unknown as Record<string, unknown>)[key] = "other";
      expect(() => reconcileClearanceDeskOperation(pending(), result(), next)).toThrow();
    },
  );
  it("accepts a newer projection without restoring historical approvals", () => {
    expect(
      reconcileClearanceDeskOperation(pending(), result(), { ...fresh(), revision: 7 }).revision,
    ).toBe(7);
  });
  it("rejects unrelated original command", () => {
    expect(() =>
      snapshotPendingClearanceOperation(item, { ...request, caseId: "other" }),
    ).toThrow();
  });
  it("supports manual verification without changing original explanation", () => {
    const operation = snapshotPendingClearanceOperation(item, {
      caseId: item.id,
      action: "verify_manual",
      requirementId: "dues",
      reason: "Paper receipt",
      evidenceDescription: "Receipt inspected",
      expectedVersion: 1,
      expectedEvaluationToken: item.evaluation.evaluationToken,
      requestId: request.requestId,
    });
    expect(reconcileClearanceDeskOperation(operation, result(), fresh()).revision).toBe(2);
  });
});
