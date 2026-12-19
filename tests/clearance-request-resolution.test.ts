import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  cancelPendingRequest,
  inspectPendingResolution,
  validatePendingCancellation,
} from "../src/server/clearance/request-resolution";
import { resolveClearanceAccess } from "../src/server/clearance/access";
import { openOfficerApplication } from "../src/server/clearance/officer-application";
import { fixture } from "./fixtures/officer-application-fixture";

const request = {
  caseId: "one",
  requestId: "original",
  expectedVersion: 0,
  reason: "Interrupted synthetic save",
  confirmed: true as const,
};
const cancelled = {
  caseId: "one",
  requestId: "original",
  status: "cancelled",
  observedVersion: 0,
  reloadRequired: true,
  automaticRetryAllowed: false,
};
const pending = {
  caseId: "one",
  requestId: "original",
  status: "pending",
  expectedVersion: 0,
  observedVersion: 0,
  createdAt: "2026-11-10T00:00:00Z",
};
const scope = {
  termId: "term",
  templateId: "template",
  templateRevision: 1,
  termLabel: "Synthetic",
  templateLabel: "Synthetic",
  role: "finance",
};
const rpc = (value: unknown) => ({
  inspect: vi.fn(async () => value),
  cancel: vi.fn(async () => value),
});

it.each([
  { ...request, confirmed: false },
  { ...request, reason: "" },
  { ...request, reason: " x " },
  { ...request, reason: "x\u200b" },
  { ...request, reason: "x".repeat(1001) },
  { ...request, requestId: "x".repeat(129) },
  { ...request, requestId: "x\n" },
  { ...request, expectedVersion: 1.1 },
  { ...request, expectedVersion: Number.MAX_SAFE_INTEGER },
  { ...request, actor: "officer:forged" },
])("rejects nonexact cancellation %j", (value) => {
  expect(() => validatePendingCancellation(value)).toThrow();
});
it("requires dedicated resolver plus read grants, never sign/configure or env identity", () => {
  const grants = (subject: string, actions: string[]) =>
    actions.map((action) => ({
      subject,
      termId: "term",
      action,
      role: action === "sign" ? "finance" : null,
      active: true,
    }));
  expect(
    resolveClearanceAccess(
      "officer:one",
      "term",
      grants("officer:one", ["read", "sign", "configure"]),
    ).canResolveRequests,
  ).not.toBe(true);
  expect(
    resolveClearanceAccess("officer:one", "term", grants("officer:one", ["resolve_request"]))
      .canResolveRequests,
  ).not.toBe(true);
  expect(
    resolveClearanceAccess("env:admin", "term", grants("env:admin", ["read", "resolve_request"]))
      .canResolveRequests,
  ).not.toBe(true);
  expect(
    resolveClearanceAccess(
      "officer:one",
      "term",
      grants("officer:one", ["read", "resolve_request"]),
    ).canResolveRequests,
  ).toBe(true);
});
it.each([
  { ...pending, expectedVersion: 1 },
  { ...pending, requestId: "x".repeat(129) },
  { ...pending, createdAt: "invalid" },
  { ...pending, privateReason: "leak" },
  { ...pending, caseId: "two" },
])("rejects invalid resolution projection %j", async (value) => {
  await expect(inspectPendingResolution("one", "officer:one", rpc(value))).rejects.toMatchObject({
    status: 503,
  });
});
it.each([
  { ...cancelled, status: "committed" },
  { ...cancelled, automaticRetryAllowed: true },
  { ...cancelled, reloadRequired: false },
  { ...cancelled, requestId: "other" },
  { ...cancelled, privateReason: "leak" },
  { ...cancelled, observedVersion: -1 },
])("rejects contradictory cancellation acknowledgement %j", async (value) => {
  await expect(cancelPendingRequest(request, "officer:one", rpc(value))).rejects.toMatchObject({
    status: 503,
  });
});
it("snapshots exact cancellation and dispatches only once, without retry on lost response", async () => {
  const capability = rpc(cancelled);
  expect(await cancelPendingRequest(request, "officer:one", capability)).toEqual(cancelled);
  expect(capability.cancel).toHaveBeenCalledExactlyOnceWith(request, "officer:one");
  capability.cancel.mockRejectedValueOnce(Error("lost"));
  await expect(cancelPendingRequest(request, "officer:one", capability)).rejects.toThrow("lost");
  expect(capability.cancel).toHaveBeenCalledTimes(2);
});
it("application checks fresh dedicated grants and session before and after resolution", async () => {
  const f = fixture(["read", "resolve_request"]);
  const capability = rpc(pending);
  const deps = { ...f.deps, resolution: capability };
  const app = await openOfficerApplication(scope, deps);
  expect(app.initialCases[0].canResolveRequests).toBe(true);
  expect(await app.onInspectResolution("one")).toEqual(pending);
  f.setGrants([]);
  await expect(app.onInspectResolution("one")).rejects.toMatchObject({ status: 403 });
  expect(capability.inspect).toHaveBeenCalledTimes(1);
  f.setSession(null);
  await expect(app.onCancelPending(request)).rejects.toMatchObject({ status: 401 });
  expect(capability.cancel).not.toHaveBeenCalled();
});
it("application keeps cancellation behind mutation guard and does not issue a decision", async () => {
  const f = fixture(["read", "resolve_request"]);
  const capability = rpc(cancelled);
  const app = await openOfficerApplication(scope, { ...f.deps, resolution: capability });
  expect(await app.onCancelPending(request)).toEqual(cancelled);
  expect(f.deps.assertMutationRequest).toHaveBeenCalledTimes(1);
  expect(f.commits()).toBe(0);
  await expect(app.onCancelPending({ ...request, caseId: "outside" })).rejects.toMatchObject({
    status: 403,
  });
  expect(capability.cancel).toHaveBeenCalledTimes(1);
});
