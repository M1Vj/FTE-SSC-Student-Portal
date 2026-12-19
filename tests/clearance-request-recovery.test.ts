import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { evaluateClearance } from "../src/domain/clearance";
import { applyClearanceCommand, newClearanceRecord } from "../src/domain/clearance-commands";
import {
  bindClearanceAuditCommand,
  canonicalClearanceCaseId,
  clearanceCommandDigest,
  clearanceCommandToWire,
} from "../src/server/clearance/command-binding";
import { ClearanceAccessError } from "../src/server/clearance/access";
import { clearanceMutationResponse } from "../src/server/clearance/http";
import { clearanceRecoveryResponse } from "../src/server/clearance/request-recovery-http";
import {
  recoverClearanceRequest,
  type ClearanceRecoveryRequest,
} from "../src/server/clearance/request-recovery";
import type { ClearanceWireCommand } from "../src/server/clearance/request";

const actor = "officer:demo";
const caseId = "case-1";
const command: ClearanceWireCommand = {
  action: "sign",
  role: "finance",
  requestId: "uncertain-1",
  expectedVersion: 0,
  expectedEvaluationDigest: "a".repeat(64),
};
const envelope = (input: ClearanceRecoveryRequest, status = "committed") => ({
  caseId: input.p_case,
  actor: input.p_actor,
  requestId: input.p_request,
  commandDigest: input.p_digest,
  observedVersion: 1,
  status,
  ...(status === "committed" ? { version: 1 } : {}),
});
const request = (body: unknown) =>
  new Request("https://example.test/recover", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

describe("server command correlation binding", () => {
  it.each([
    "ABCDEF01-2345-6789-ABCD-EF0123456789",
    "ABCDEF0123456789ABCDEF0123456789",
    "abcd-ef01-2345-6789-abcd-ef01-2345-6789",
  ])("normalizes PostgreSQL UUID alias %s before binding and lookup", async (alias) => {
    const canonical = "abcdef01-2345-6789-abcd-ef0123456789";
    expect(canonicalClearanceCaseId(alias)).toBe(canonical);
    expect(clearanceCommandDigest(alias, actor, command)).toBe(
      clearanceCommandDigest(canonical, actor, command),
    );
    const rpc = vi.fn(async (input: ClearanceRecoveryRequest) => envelope(input));
    expect(await recoverClearanceRequest(alias, actor, command, rpc)).toMatchObject({
      status: "committed",
      caseId: canonical,
    });
    expect(rpc).toHaveBeenCalledWith(expect.objectContaining({ p_case: canonical }));
  });
  it("keeps synthetic slugs explicit and rejects unsafe case identifiers", () => {
    expect(canonicalClearanceCaseId("synthetic-case-1")).toBe("synthetic-case-1");
    for (const bad of ["", "case/id", " case ", "case\u200b1", "x".repeat(129)])
      expect(() => canonicalClearanceCaseId(bad)).toThrow();
  });
  it("uses stable strict fields, not object key order", () => {
    const reverse = Object.fromEntries(Object.entries(command).reverse()) as ClearanceWireCommand;
    expect(clearanceCommandDigest(caseId, actor, reverse)).toBe(
      clearanceCommandDigest(caseId, actor, command),
    );
  });
  it.each([
    ["case-2", actor, command],
    [caseId, "officer:other", command],
    [caseId, actor, { ...command, role: "dean" }],
    [caseId, actor, { ...command, requestId: "other" }],
    [caseId, actor, { ...command, expectedVersion: 1 }],
    [caseId, actor, { ...command, expectedEvaluationDigest: "b".repeat(64) }],
  ])("binds every identity and command field %#", (c, a, cmd) => {
    expect(clearanceCommandDigest(c, a, cmd)).not.toBe(
      clearanceCommandDigest(caseId, actor, command),
    );
  });
  it("binds reason, manual evidence and action without normalizing whitespace", () => {
    const manual = {
      requestId: "manual",
      expectedVersion: 0,
      expectedEvaluationDigest: "a".repeat(64),
      action: "verify_manual" as const,
      requirementId: "manual",
      reason: "Reviewed",
      evidenceDescription: "Receipt inspected",
    };
    const digest = clearanceCommandDigest(caseId, actor, manual);
    for (const diff of [
      { reason: "Reviewed " },
      { evidenceDescription: "Other evidence" },
      { requirementId: "other" },
    ])
      expect(clearanceCommandDigest(caseId, actor, { ...manual, ...diff })).not.toBe(digest);
    const withoutEvidence = { ...manual };
    Reflect.deleteProperty(withoutEvidence, "evidenceDescription");
    expect(
      clearanceCommandDigest(caseId, actor, {
        ...withoutEvidence,
        action: "remove_manual_verification",
      }),
    ).not.toBe(digest);
  });
  it("rejects added identity or digest fields", () => {
    for (const key of ["actor", "commandDigest", "grants", "studentId"])
      expect(() => clearanceCommandDigest(caseId, actor, { ...command, [key]: "spoof" })).toThrow();
  });
  it("converts internal evaluation token to the same wire digest", () => {
    const token = "large private internal token";
    const base = { ...command };
    Reflect.deleteProperty(base, "expectedEvaluationDigest");
    const wire = clearanceCommandToWire({ ...base, expectedEvaluationToken: token });
    expect(wire.expectedEvaluationDigest).toBe(createHash("sha256").update(token).digest("hex"));
    expect(wire).not.toHaveProperty("expectedEvaluationToken");
  });
});

describe("inactive request recovery", () => {
  it.each(["committed", "not_found", "unknown"])("decodes %s without replaying", async (status) => {
    const rpc = vi.fn(async (input: ClearanceRecoveryRequest) => envelope(input, status));
    const result = await recoverClearanceRequest(caseId, actor, command, rpc);
    expect(result).toMatchObject({ status, automaticRetryAllowed: false, reloadRequired: true });
    expect(result).not.toHaveProperty("actor");
    expect(result).not.toHaveProperty("commandDigest");
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it.each([
    { actor: "officer:other" },
    { caseId: "other" },
    { requestId: "other" },
    { commandDigest: "b".repeat(64) },
    { version: 2 },
    { version: "1" },
    { observedVersion: 0 },
    { observedVersion: 0.5 },
    { observedVersion: Number.MAX_SAFE_INTEGER + 1 },
    { privateData: "PRIVATE-RECORD" },
    { status: "saved" },
  ])("treats wrong or malformed binding as unknown: %j", async (diff) => {
    const result = await recoverClearanceRequest(caseId, actor, command, async (input) => ({
      ...envelope(input),
      ...diff,
    }));
    expect(result.status).toBe("unknown");
    expect(JSON.stringify(result)).not.toContain("PRIVATE-RECORD");
  });
  it("allows a receipt after later state changes but requires reload", async () => {
    const result = await recoverClearanceRequest(caseId, actor, command, async (input) => ({
      ...envelope(input),
      observedVersion: 20,
    }));
    expect(result).toMatchObject({ status: "committed", version: 1, reloadRequired: true });
  });
  it("maps missing, malformed and failed lookup to unknown, never not_found", async () => {
    for (const value of [null, [], undefined, {}, { status: "not_found" }])
      expect(
        (await recoverClearanceRequest(caseId, actor, command, async () => value)).status,
      ).toBe("unknown");
    expect(
      (
        await recoverClearanceRequest(caseId, actor, command, async () => {
          throw Error("PRIVATE-CREDENTIAL");
        })
      ).status,
    ).toBe("unknown");
  });
  it.each([401, 403] as const)("propagates current authorization failure %s", async (status) => {
    await expect(
      recoverClearanceRequest(caseId, actor, command, async () => {
        throw new ClearanceAccessError(status);
      }),
    ).rejects.toMatchObject({ status });
  });
  it("freezes command before asynchronous lookup", async () => {
    const mutable = { ...command };
    const result = await recoverClearanceRequest(caseId, actor, mutable, async (input) => {
      mutable.requestId = "retargeted";
      return envelope(input);
    });
    expect(result.requestId).toBe(command.requestId);
  });
});

describe("recovery HTTP privacy", () => {
  it("authenticates before guard, parsing and storage", async () => {
    const guard = vi.fn(),
      rpc = vi.fn();
    const response = await clearanceRecoveryResponse(request({}), caseId, {
      authenticatedSubject: async () => null,
      assertRecoveryRequest: guard,
      rpc,
    });
    expect(response.status).toBe(401);
    expect(guard).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
  it("stops before parsing or storage after origin/rate failure", async () => {
    const rpc = vi.fn();
    const response = await clearanceRecoveryResponse(request({}), caseId, {
      authenticatedSubject: async () => actor,
      assertRecoveryRequest: async () => {
        throw Error("PRIVATE-ERROR");
      },
      rpc,
    });
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("PRIVATE-ERROR");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("rejects client-provided actor and digest", async () => {
    const rpc = vi.fn();
    const response = await clearanceRecoveryResponse(
      request({ ...command, actor, commandDigest: "a".repeat(64) }),
      caseId,
      {
        authenticatedSubject: async () => actor,
        assertRecoveryRequest: async () => {},
        rpc,
      },
    );
    expect(response.status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("returns an unknown failure without reflecting backend details", async () => {
    const response = await clearanceRecoveryResponse(request(command), caseId, {
      authenticatedSubject: async () => actor,
      assertRecoveryRequest: async () => {},
      rpc: async () => {
        throw Error("PRIVATE-ERROR");
      },
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      status: "unknown",
      automaticRetryAllowed: false,
    });
  });
});

describe("lost acknowledgement without duplicate signoff", () => {
  it.each(["case-1", "ABCDEF01-2345-6789-ABCD-EF0123456789"])(
    "persists and recovers a lost acknowledgement for %s",
    async (inputCaseId) => {
      const caseId = canonicalClearanceCaseId(inputCaseId);
      const template = {
        id: "demo",
        revision: 1,
        termId: "term",
        signoffRoles: ["finance"],
        requirements: [
          {
            id: "manual",
            label: "Inspection",
            kind: "payment" as const,
            sourceId: "synthetic-source",
          },
        ],
      };
      let record = newClearanceRecord(template, "DEMO-1");
      const access = {
        actor,
        canView: true,
        canOverride: true,
        canRevoke: true,
        canVerifyManual: true,
        signoffRoles: ["finance"],
      };
      const verified = applyClearanceCommand(
        record,
        template,
        [],
        access,
        {
          action: "verify_manual",
          requirementId: "manual",
          reason: "Seen",
          evidenceDescription: "Inspected synthetic evidence",
          requestId: "prepare",
          expectedVersion: 0,
          expectedEvaluationToken: evaluateClearance(template, "DEMO-1", []).evaluationToken,
        },
        "2026-11-09T00:00:00Z",
      );
      record = verified.record;
      const wire = {
        ...command,
        expectedVersion: 1,
        expectedEvaluationDigest: createHash("sha256")
          .update(verified.evaluation.evaluationToken)
          .digest("hex"),
      };
      const commit = vi.fn(async (input: { record: typeof record; caseId: string }) => {
        expect(input.caseId).toBe(caseId);
        record = input.record;
        throw Error("lost ACK after synthetic commit");
      });
      const deps = {
        authenticatedSubject: async () => actor,
        assertMutationRequest: async () => {},
        now: () => "2026-11-09T00:00:01Z",
        transaction: async <T>(
          work: (tx: import("../src/server/clearance/execute").ClearanceTransaction) => Promise<T>,
        ) =>
          work({
            readCase: async () => ({ record, template, evidence: [], sourceRevision: "source-1" }),
            readGrants: async () => [
              { subject: actor, termId: "term", action: "read", role: null, active: true },
              { subject: actor, termId: "term", action: "sign", role: "finance", active: true },
            ],
            commit,
          }),
      };
      expect((await clearanceMutationResponse(request(wire), inputCaseId, deps)).status).toBe(503);
      const entry = record.audit.at(-1)!;
      expect(entry.commandDigest).toBe(clearanceCommandDigest(caseId, actor, wire));
      const recovered = await recoverClearanceRequest(inputCaseId, actor, wire, async (input) => ({
        ...envelope(input),
        caseId,
        actor: entry.actor,
        requestId: entry.requestId,
        commandDigest: entry.commandDigest,
        version: entry.version,
        observedVersion: record.version,
      }));
      expect(recovered).toMatchObject({ status: "committed", version: 2 });
      expect((await clearanceMutationResponse(request(wire), inputCaseId, deps)).status).toBe(409);
      expect(commit).toHaveBeenCalledTimes(1);
      expect(record.signoffs).toHaveLength(1);
      expect(record.audit).toHaveLength(2);
      expect(record.audit[0]).not.toHaveProperty("commandDigest");
      expect(() => bindClearanceAuditCommand(record, caseId, "officer:other", wire)).toThrow();
    },
  );
});
