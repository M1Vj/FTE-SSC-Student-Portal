import { vi } from "vitest";
import type { OfficerApplicationDependencies } from "../../src/server/clearance/officer-application";
import { newClearanceRecord, type ClearanceRecord } from "../../src/domain/clearance-commands";
import { loadMappedClearanceEvidence } from "../../src/server/clearance/evidence-loader";
import type { ClearanceGrant } from "../../src/server/clearance/access";
import type { ExistingClearanceSession } from "../../src/server/clearance/session-rpc-binding";
import type { ConfiguredClearanceTemplate } from "../../src/server/clearance/source-plan";
import type {
  ClearanceCase,
  ManualVerificationRequest,
  SignoffRequest,
} from "../../src/domain/clearance-workspace";
const defaultTemplate: ConfiguredClearanceTemplate = {
  id: "template",
  revision: 1,
  termId: "term",
  signoffRoles: ["finance", "dean"],
  requirements: [{ id: "dues", label: "Off-system dues", kind: "manual", sourceId: "manual-dues" }],
};
const actor = "officer:synthetic";
const now = "2026-11-09T00:00:00Z";
const token = "a".repeat(64);
export function fixture(
  actions: ClearanceGrant["action"][] = ["read", "verify_manual", "sign"],
  template: ConfiguredClearanceTemplate = defaultTemplate,
) {
  let session: ExistingClearanceSession | null = { subject: actor, officerEpoch: 1 };
  let grants: ClearanceGrant[] = actions.map((action) => ({
    subject: actor,
    termId: "term",
    action,
    role: action === "sign" ? template.signoffRoles[0] : null,
    active: true,
  }));
  const records = new Map<string, ClearanceRecord>(
    ["one", "two"].map((id, i) => [id, newClearanceRecord(template, `DEMO-${i + 1}`)]),
  );
  const fences = new Map<string, { requestId: string; digest: string; version: number }>();
  let lost = false,
    committed = 0;
  const deps: OfficerApplicationDependencies = {
    readSession: async () => session,
    listCaseIds: async () => ["one", "two"],
    readStudent: async (id) => ({
      studentId: records.get(id)!.scope.studentId,
      name: `Synthetic ${id}`,
      program: "Demo",
      year: "1",
    }),
    now: () => now,
    assertMutationRequest: vi.fn(async () => {}),
    snapshot: {
      tokens: async (id) => ({
        evidenceToken: token,
        transactionToken: String(records.get(id)!.version).padStart(64, "0"),
      }),
      case: async (id) =>
        records.has(id) ? structuredClone({ record: records.get(id)!, template }) : null,
      grants: async () => structuredClone(grants),
    },
    sources: { payment: vi.fn(async () => null), attendance: vi.fn(async () => null) },
    fence: vi.fn(async (request) => {
      const record = records.get(request.p_case)!;
      if (request.operation === "inspect")
        return {
          caseId: request.p_case,
          observedVersion: record.version,
          automaticRetryAllowed: false,
          ...(fences.has(request.p_case)
            ? {
                status: "pending",
                requestId: fences.get(request.p_case)!.requestId,
                recoveryStatus: "not_found",
              }
            : { status: "clear" }),
        };
      if (fences.has(request.p_case) || record.version !== request.p_expected_version) return null;
      fences.set(request.p_case, {
        requestId: request.p_request,
        digest: request.p_digest,
        version: request.p_expected_version,
      });
      return {
        caseId: request.p_case,
        requestId: request.p_request,
        status: "admitted",
        automaticRetryAllowed: false,
      };
    }),
    recovery: vi.fn(async (request) => {
      const record = records.get(request.p_case)!;
      const entry = record.audit.find(
        (entry) =>
          entry.requestId === request.p_request && entry.commandDigest === request.p_digest,
      );
      return {
        caseId: request.p_case,
        actor: request.p_actor,
        requestId: request.p_request,
        commandDigest: request.p_digest,
        observedVersion: record.version,
        status: entry ? "committed" : "not_found",
        ...(entry ? { version: entry.version } : {}),
      };
    }),
    transaction: async (work) =>
      work({
        readCase: async (id) => {
          const record = structuredClone(records.get(id)!);
          return {
            record,
            template,
            evidence: (
              await loadMappedClearanceEvidence(
                record,
                template,
                token,
                deps.sources,
                Date.parse(now),
              )
            ).evidence,
            sourceRevision: String(record.version).padStart(64, "0"),
          };
        },
        readGrants: async () => structuredClone(grants),
        commit: async (value) => {
          const fence = fences.get(value.caseId);
          const entry = value.record.audit.at(-1)!;
          if (
            !fence ||
            fence.digest !== entry.commandDigest ||
            fence.requestId !== entry.requestId ||
            records.get(value.caseId)!.version !== value.expectedVersion
          )
            throw Error("Atomic fence mismatch");
          records.set(value.caseId, structuredClone(value.record));
          fences.delete(value.caseId);
          committed++;
          if (lost) throw Error("Synthetic lost commit response");
          return { caseId: value.caseId, version: value.record.version };
        },
      }),
  };
  return {
    deps,
    records,
    fences,
    setSession: (value: ExistingClearanceSession | null) => (session = value),
    setGrants: (value: ClearanceGrant[]) => (grants = value),
    loseResponse: () => (lost = true),
    commits: () => committed,
  };
}
export function manual(item: ClearanceCase): ManualVerificationRequest {
  return {
    caseId: item.id,
    action: "verify_manual",
    requirementId: "dues",
    reason: "Checked paper record",
    evidenceDescription: "Synthetic paper receipt inspected",
    expectedVersion: item.revision,
    expectedEvaluationToken: item.evaluation.evaluationToken,
    requestId: `manual-${item.id}-${item.revision}`,
  };
}
export function sign(item: ClearanceCase): SignoffRequest {
  return {
    caseId: item.id,
    role: "finance",
    expectedRevision: item.revision,
    evaluationToken: item.evaluation.evaluationToken,
    requestId: `sign-${item.id}-${item.revision}`,
  };
}
