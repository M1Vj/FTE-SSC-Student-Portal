import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  inspectClearanceFence,
  prepareClearanceFence,
  type ClearanceFenceRequest,
} from "../src/server/clearance/durable-fence";
import { bindExistingSessionFenceRpc } from "../src/server/clearance/session-rpc-binding";
import { ClearanceAccessError } from "../src/server/clearance/access";
const actor = "officer:demo";
const command = {
  action: "sign" as const,
  role: "finance",
  requestId: "request-1",
  expectedVersion: 0,
  expectedEvaluationDigest: "a".repeat(64),
};
const clear = {
  caseId: "case-1",
  observedVersion: 0,
  automaticRetryAllowed: false,
  status: "clear",
};
const admitted = {
  caseId: "case-1",
  requestId: "request-1",
  automaticRetryAllowed: false,
  status: "admitted",
};

describe("private durable clearance fencing", () => {
  it("restores only exact authoritative observations", async () => {
    expect(await inspectClearanceFence("case-1", actor, async () => clear)).toEqual({
      status: "clear",
      observedVersion: 0,
    });
    expect(
      await inspectClearanceFence("case-1", actor, async () => ({
        ...clear,
        status: "pending",
        requestId: "request-1",
        recoveryStatus: "not_found",
      })),
    ).toEqual({
      status: "pending",
      observedVersion: 0,
      requestId: "request-1",
      recoveryStatus: "not_found",
    });
  });
  it.each([
    null,
    {},
    { ...clear, caseId: "other" },
    { ...clear, automaticRetryAllowed: true },
    { ...clear, observedVersion: -1 },
    { ...clear, observedVersion: 1.5 },
    { ...clear, privateReason: "secret" },
    { ...clear, status: "pending" },
    { ...clear, status: "pending", requestId: "request-1", recoveryStatus: "cancelled" },
  ])("fails closed on malformed observations %j", async (value) => {
    expect(await inspectClearanceFence("case-1", actor, async () => value)).toEqual({
      status: "blocked",
    });
  });
  it("never treats a committed observation on pending fence as permission to dispatch", async () => {
    expect(
      (
        await inspectClearanceFence("case-1", actor, async () => ({
          ...clear,
          status: "pending",
          requestId: "request-1",
          recoveryStatus: "committed",
        }))
      ).status,
    ).toBe("pending");
  });
  it.each([
    null,
    {},
    { ...admitted, requestId: "other" },
    { ...admitted, caseId: "other" },
    { ...admitted, status: "blocked" },
    { ...admitted, automaticRetryAllowed: true },
    { ...admitted, payload: "private" },
  ])("rejects unsafe admission receipt %j", async (value) => {
    expect(await prepareClearanceFence("case-1", actor, command, async () => value)).toBe(false);
  });
  it("admits once and emits only minimized binding metadata", async () => {
    const rpc = vi.fn(async (input: ClearanceFenceRequest) => {
      expect(Object.keys(input).sort()).toEqual([
        "operation",
        "p_actor",
        "p_case",
        "p_digest",
        "p_expected_version",
        "p_request",
      ]);
      expect(input).not.toHaveProperty("reason");
      return admitted;
    });
    expect(await prepareClearanceFence("case-1", actor, command, rpc)).toBe(true);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it("does not retry lost prepare responses or read failures", async () => {
    const rpc = vi.fn(async () => {
      throw Error("lost");
    });
    expect(await prepareClearanceFence("case-1", actor, command, rpc)).toBe(false);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(await inspectClearanceFence("case-1", actor, rpc)).toEqual({ status: "blocked" });
    expect(rpc).toHaveBeenCalledTimes(2);
  });
  it("propagates revoked authentication instead of presenting data", async () => {
    const rpc = async () => {
      throw new ClearanceAccessError(401);
    };
    await expect(inspectClearanceFence("case-1", actor, rpc)).rejects.toThrow();
    await expect(prepareClearanceFence("case-1", actor, command, rpc)).rejects.toThrow();
  });
  it("isolates command mutation during admission", async () => {
    const source = { ...command };
    expect(
      await prepareClearanceFence("case-1", actor, source, async () => {
        source.requestId = "changed";
        return admitted;
      }),
    ).toBe(true);
  });
});

describe("existing session durable fence binding", () => {
  const inspect: ClearanceFenceRequest = { operation: "inspect", p_case: "case-1", p_actor: actor };
  it("checks identity and epoch before and after admission", async () => {
    const readSession = vi
      .fn()
      .mockResolvedValueOnce({ subject: actor, officerEpoch: 7 })
      .mockResolvedValueOnce({ subject: actor, officerEpoch: 8 });
    const execute = vi.fn(async () => admitted);
    const rpc = bindExistingSessionFenceRpc(actor, { readSession, execute });
    await expect(prepareClearanceFence("case-1", actor, command, rpc)).rejects.toThrow();
    expect(execute).toHaveBeenCalledTimes(1);
    expect(readSession).toHaveBeenCalledTimes(2);
  });
  it("rejects changed account before any read", async () => {
    const execute = vi.fn(async () => clear);
    const rpc = bindExistingSessionFenceRpc(actor, {
      readSession: async () => ({ subject: "officer:other", officerEpoch: 7 }),
      execute,
    });
    await expect(rpc(inspect)).rejects.toThrow();
    expect(execute).not.toHaveBeenCalled();
  });
  it("rejects cross-actor input and extra private payload", async () => {
    const execute = vi.fn(async () => clear);
    const rpc = bindExistingSessionFenceRpc(actor, {
      readSession: async () => ({ subject: actor, officerEpoch: 7 }),
      execute,
    });
    await expect(rpc({ ...inspect, p_actor: "officer:other" })).rejects.toThrow();
    await expect(rpc({ ...inspect, secret: "private" } as ClearanceFenceRequest)).rejects.toThrow();
    expect(execute).not.toHaveBeenCalled();
  });
  it("permits exact scoped inspection without exposing session assertion", async () => {
    const execute = vi.fn(async (request, assertion) => {
      expect(request).toEqual(inspect);
      expect(assertion.clearance_session_epoch).toBe("7");
      return clear;
    });
    const rpc = bindExistingSessionFenceRpc(actor, {
      readSession: async () => ({ subject: actor, officerEpoch: 7 }),
      execute,
    });
    expect(await inspectClearanceFence("case-1", actor, rpc)).toEqual({
      status: "clear",
      observedVersion: 0,
    });
  });
});
