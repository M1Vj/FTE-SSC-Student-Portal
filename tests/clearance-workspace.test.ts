import { describe, expect, it } from "vitest";
import {
  acceptSignoffReceipt,
  canSignCase,
  caseStatus,
  filterClearanceQueue,
  type ClearanceCase,
  type SignoffRequest,
  type SignoffReceipt,
} from "../src/domain/clearance-workspace";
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
const receipt = (): SignoffReceipt => ({
  requestId: "request-a",
  previousRevision: 1,
  signedEvaluationToken: "evidence-a",
  signedRole: "Finance officer",
  item: {
    ...structuredClone(item),
    revision: 2,
    evaluation: {
      ...structuredClone(item.evaluation),
      missingSignoffRoles: ["Dean"],
    },
  },
});
describe("clearance work queue", () => {
  it("recognizes only assigned ready signing role", () => {
    expect(canSignCase(item)).toBe(true);
    expect(canSignCase({ ...item, authorizedRole: "Other" })).toBe(false);
    expect(canSignCase({ ...item, authorizedRole: null })).toBe(false);
  });
  it("does not sign a mismatched student", () =>
    expect(canSignCase({ ...item, studentId: "other" })).toBe(false));
  it("does not equate eligible with all signed", () => expect(caseStatus(item)).toBe("ready"));
  it("blocks unknown evidence", () =>
    expect(
      canSignCase({
        ...item,
        evaluation: { ...item.evaluation, eligibleForSignoff: false },
      }),
    ).toBe(false));
  it("searches without altering names or joining identities", () => {
    expect(filterClearanceQueue([item], "  sample ", "ready")).toEqual([item]);
    expect(filterClearanceQueue([item], "2026-001", "review")).toEqual([]);
  });
  it("requires receipt of this exact operation before next", () =>
    expect(acceptSignoffReceipt(item, request, receipt()).revision).toBe(2));
  for (const [field, value] of [
    ["requestId", "wrong"],
    ["previousRevision", 0],
    ["signedEvaluationToken", "wrong"],
    ["signedRole", "Dean"],
  ] as const)
    it(`rejects mismatched receipt ${field}`, () => {
      const r = receipt();
      Object.assign(r, { [field]: value });
      expect(() => acceptSignoffReceipt(item, request, r)).toThrow();
    });
  for (const [field, value] of [
    ["id", "other"],
    ["studentId", "other"],
    ["revision", 1],
    ["revision", NaN],
  ] as const)
    it(`rejects changed/invalid case ${field} ${value}`, () => {
      const r = receipt();
      Object.assign(r.item, { [field]: value });
      expect(() => acceptSignoffReceipt(item, request, r)).toThrow();
    });
  for (const field of ["termId", "templateId", "studentId", "templateRevision"] as const)
    it(`rejects changed scope ${field}`, () => {
      const r = receipt();
      Object.assign(r.item.evaluation.scope, {
        [field]: field === "templateRevision" ? 2 : "wrong",
      });
      expect(() => acceptSignoffReceipt(item, request, r)).toThrow();
    });
  it("rejects still missing signoff", () => {
    const r = receipt();
    r.item.evaluation.missingSignoffRoles.push(request.role);
    expect(() => acceptSignoffReceipt(item, request, r)).toThrow();
  });
  it("rejects stale signature", () => {
    const r = receipt();
    r.item.evaluation.staleSignoffRoles.push(request.role);
    expect(() => acceptSignoffReceipt(item, request, r)).toThrow();
  });
});

import {
  canManuallyVerify,
  acceptManualVerificationReceipt,
  type ManualVerificationRequest,
  type ManualVerificationReceipt,
} from "../src/domain/clearance-workspace";
const unrecorded = (): ClearanceCase => ({
  ...structuredClone(item),
  canVerifyManual: true,
  evaluation: {
    ...structuredClone(item.evaluation),
    eligibleForSignoff: false,
    requirements: [
      {
        id: "attendance",
        label: "Assembly",
        status: "unknown",
        evidenceStatus: "unknown",
        balanceCents: null,
        evidenceToken: "source-1",
        override: null,
        staleOverride: false,
      },
    ],
  },
});
const manualRequest: ManualVerificationRequest = {
  caseId: item.id,
  action: "verify_manual",
  requirementId: "attendance",
  reason: "Attendance recorded on paper",
  evidenceDescription: "Evidence reviewed: signed roster reference R1",
  expectedVersion: 1,
  expectedEvaluationToken: item.evaluation.evaluationToken,
  requestId: "manual-1",
};
const manualReceipt = (): ManualVerificationReceipt => {
  const after = unrecorded();
  after.revision = 2;
  after.evaluation.requirements[0] = {
    ...after.evaluation.requirements[0],
    status: "manually_verified",
    override: {
      decision: "verify_manual",
      actor: "server-officer",
      reason: manualRequest.reason,
      evidenceDescription: manualRequest.evidenceDescription,
    },
  };
  return {
    requestId: manualRequest.requestId,
    previousVersion: 1,
    previousEvaluationToken: manualRequest.expectedEvaluationToken,
    requirementId: "attendance",
    item: after,
  };
};
describe("manual verification acknowledgement", () => {
  it("requires explicit grant separate from signoff", () => {
    expect(canManuallyVerify(unrecorded(), "attendance")).toBe(true);
    expect(canManuallyVerify({ ...unrecorded(), canVerifyManual: false }, "attendance")).toBe(
      false,
    );
  });
  it("blocks existing hold or waiver", () => {
    for (const decision of ["waive", "hold"] as const) {
      const b = unrecorded();
      b.evaluation.requirements[0].override = { decision, actor: "a", reason: "r" };
      expect(canManuallyVerify(b, "attendance")).toBe(false);
    }
  });
  it("accepts distinct manual verification without rewriting evidence", () => {
    const after = acceptManualVerificationReceipt(unrecorded(), manualRequest, manualReceipt());
    expect(after.evaluation.requirements[0].evidenceStatus).toBe("unknown");
    expect(after.evaluation.requirements[0].status).toBe("manually_verified");
    expect(after.evaluation.cleared).toBe(false);
  });
  it("rejects a waiver returned instead of verification", () => {
    const r = manualReceipt();
    r.item.evaluation.requirements[0].status = "waived";
    expect(() => acceptManualVerificationReceipt(unrecorded(), manualRequest, r)).toThrow();
  });
  it("rejects wrong requirement, request, student or version", () => {
    for (const modify of [
      (r: ManualVerificationReceipt) => {
        r.requirementId = "wrong";
      },
      (r: ManualVerificationReceipt) => {
        r.requestId = "wrong";
      },
      (r: ManualVerificationReceipt) => {
        r.item.studentId = "wrong";
      },
      (r: ManualVerificationReceipt) => {
        r.item.revision = 1;
      },
    ]) {
      const r = manualReceipt();
      modify(r);
      expect(() => acceptManualVerificationReceipt(unrecorded(), manualRequest, r)).toThrow();
    }
  });
  it("rejects mismatched evidence or reason", () => {
    for (const field of ["reason", "evidenceDescription"] as const) {
      const r = manualReceipt();
      r.item.evaluation.requirements[0].override![field] = "different";
      expect(() => acceptManualVerificationReceipt(unrecorded(), manualRequest, r)).toThrow();
    }
  });
  it("rejects stale manual decision", () => {
    const r = manualReceipt();
    r.item.evaluation.requirements[0].staleOverride = true;
    expect(() => acceptManualVerificationReceipt(unrecorded(), manualRequest, r)).toThrow();
  });
});
