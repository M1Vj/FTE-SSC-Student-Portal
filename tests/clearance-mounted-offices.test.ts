import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { openOfficerApplication } from "../src/server/clearance/officer-application";
import { fixture, manual, sign } from "./fixtures/officer-application-fixture";
import { officerHttpResponse } from "../src/server/clearance/officer-http-host";
import type { ClearanceCase, RevokeSignoffRequest } from "../src/domain/clearance-workspace";

const scope = {
  termId: "term",
  templateId: "template",
  templateRevision: 1,
  termLabel: "Term",
  templateLabel: "Template",
  role: "finance",
};
async function signedFixture(
  actions: Parameters<typeof fixture>[0] = ["read", "verify_manual", "sign", "revoke"],
) {
  const f = fixture(actions);
  const app = await openOfficerApplication(scope, f.deps);
  const verification = manual(app.initialCases[0]);
  await app.onAdmit(verification);
  const verified = (await app.onVerifyManual(verification)).item;
  const signature = sign(verified);
  await app.onAdmit(signature);
  return { ...f, app, signed: (await app.onSign(signature)).item };
}
function revoke(item: ClearanceCase): RevokeSignoffRequest {
  return {
    action: "revoke",
    caseId: item.id,
    role: "finance",
    reason: "Incorrect review",
    confirmed: true,
    expectedVersion: item.revision,
    expectedEvaluationToken: item.evaluation.evaluationToken,
    requestId: "revoke-original",
  };
}
it("projects dedicated revocation access and preserves the signature in append-only audit", async () => {
  const f = fixture(["read", "verify_manual", "sign", "revoke"]);
  const app = await openOfficerApplication(scope, f.deps);
  const verify = manual(app.initialCases[0]);
  await app.onAdmit(verify);
  const verified = (await app.onVerifyManual(verify)).item;
  const signature = sign(verified);
  await app.onAdmit(signature);
  const signed = (await app.onSign(signature)).item;
  expect(signed.canRevoke).toBe(true);
  expect(signed.revocableRoles).toEqual(["finance"]);
  const request = {
    action: "revoke" as const,
    caseId: signed.id,
    role: "finance",
    reason: "Incorrect office review",
    confirmed: true as const,
    expectedVersion: signed.revision,
    expectedEvaluationToken: signed.evaluation.evaluationToken,
    requestId: "revoke-one",
  };
  const before = structuredClone(f.records.get("one")!.audit);
  expect(await app.onAdmit(request)).toBe(true);
  const receipt = await app.onRevoke(request);
  expect(receipt.item.revocableRoles).toEqual([]);
  const record = f.records.get("one")!;
  expect(record.audit.slice(0, -1)).toEqual(before);
  expect(record.audit.at(-1)).toMatchObject({ action: "revoke", reason: request.reason });
  expect(record.audit.at(-1)!.invalidatedSignoffs).toHaveLength(1);
});
it("requires dedicated revoke access without requiring a sign grant", async () => {
  const f = await signedFixture();
  f.setGrants(
    ["read", "revoke"].map((action) => ({
      subject: "officer:synthetic",
      termId: "term",
      action: action as "read" | "revoke",
      role: null,
      active: true,
    })),
  );
  const app = await openOfficerApplication({ ...scope, role: null }, f.deps);
  const item = await app.onRefresh("one");
  expect(item.authorizedRole).toBeNull();
  expect(item.canRevoke).toBe(true);
  expect(await app.onAdmit(revoke(item))).toBe(true);
  expect((await app.onRevoke(revoke(item))).item.evaluation.missingSignoffRoles).toContain(
    "finance",
  );
  const denied = await signedFixture(["read", "verify_manual", "sign"]);
  expect(denied.signed.canRevoke).toBeUndefined();
  await expect(denied.app.onAdmit(revoke(denied.signed))).rejects.toMatchObject({
    status: 403,
    message: "Clearance access is required.",
  });
});
it("rejects unconfirmed, forged and stale revoke commands before mutation", async () => {
  const f = await signedFixture();
  const command = revoke(f.signed);
  for (const request of [
    { ...command, confirmed: false },
    { ...command, role: "unknown" },
    { ...command, actor: "officer:other" },
    { ...command, expectedVersion: 0 },
    { ...command, reason: "" },
  ]) {
    await expect(f.app.onAdmit(request as RevokeSignoffRequest)).rejects.toThrow();
  }
  expect(f.fences.size).toBe(0);
  expect(f.commits()).toBe(2);
});
it("freshly refuses revoked permissions after admission and retains the durable fence", async () => {
  const f = await signedFixture();
  const command = revoke(f.signed);
  await f.app.onAdmit(command);
  f.setGrants([
    { subject: "officer:synthetic", termId: "term", action: "read", role: null, active: true },
  ]);
  await expect(f.app.onRevoke(command)).rejects.toMatchObject({
    status: 403,
    message: "Clearance access is required.",
  });
  expect(f.fences.has("one")).toBe(true);
  expect(f.commits()).toBe(2);
});
it("preserves unknown revoke outcome and recovers the original command without replay", async () => {
  const f = await signedFixture();
  const command = revoke(f.signed);
  await f.app.onAdmit(command);
  f.loseResponse();
  await expect(f.app.onRevoke(command)).rejects.toThrow();
  expect(await f.app.onRecover(command)).toMatchObject({
    status: "committed",
    requestId: command.requestId,
    version: 3,
    automaticRetryAllowed: false,
  });
  await expect(f.app.onRevoke(command)).rejects.toThrow();
  expect(f.commits()).toBe(3);
});
it("enforces the host guard and mutation CSRF guard for revocation", async () => {
  const f = await signedFixture();
  const command = revoke(f.signed);
  const hostGuard = vi.fn(async () => {});
  const open = vi.fn((_request: Request, options: { loadInitialCases: boolean }) =>
    openOfficerApplication(scope, f.deps, options),
  );
  const send = () =>
    officerHttpResponse(
      new Request("https://example.test/clearance", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "revoke", sessionKey: f.app.sessionKey, request: command }),
      }),
      { guard: hostGuard, open },
    );
  hostGuard.mockRejectedValueOnce(Error("Rejected origin"));
  expect((await send()).status).toBe(503);
  expect(open).not.toHaveBeenCalled();
  vi.mocked(f.deps.assertMutationRequest).mockRejectedValueOnce(Error("Rejected CSRF"));
  expect((await send()).status).toBe(503);
  expect(f.fences.size).toBe(0);
  expect(f.commits()).toBe(2);
});
