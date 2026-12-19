import { it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  officerHttpResponse,
  type OfficerBootstrap,
} from "../src/server/clearance/officer-http-host";
import { openOfficerApplication } from "../src/server/clearance/officer-application";
import { createOfficerHttpClient } from "../src/components/admin/clearance/officer-http-client";
import { fixture, manual, sign } from "./fixtures/officer-application-fixture";
const scope = {
  termId: "term",
  templateId: "template",
  templateRevision: 1,
  termLabel: "Synthetic",
  templateLabel: "Synthetic",
  role: "finance",
};
function host() {
  const f = fixture();
  const guard = vi.fn(async () => {});
  const open = vi.fn((_request: Request, options: { loadInitialCases: boolean }) =>
    openOfficerApplication(scope, f.deps, options),
  );
  const request = (body: unknown) =>
    officerHttpResponse(
      new Request("https://example.test/clearance", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
      { guard, open },
    );
  return { ...f, guard, open, request };
}
it("boots only serializable data and saves manual then sign through fresh HTTP instances", async () => {
  const h = host();
  const bootstrap = (await (await h.request({ action: "bootstrap" })).json())
    .result as OfficerBootstrap;
  expect(Object.keys(bootstrap).sort()).toEqual([
    "afterCaseId",
    "initialCases",
    "pageInfo",
    "sessionKey",
    "templateLabel",
    "termLabel",
    "unavailableCaseCount",
  ]);
  const send = vi.fn(async (_url, init) =>
    h.request(JSON.parse(init!.body as string)),
  ) as unknown as typeof fetch;
  const client = createOfficerHttpClient("/clearance", bootstrap, send);
  const first = bootstrap.initialCases[0];
  expect((await client.onInspectFence(first.id)).status).toBe("clear");
  const manualReceipt = await client.onVerifyManual!(manual(first));
  const receipt = await client.onSign(sign(manualReceipt.item));
  expect(receipt.item.revision).toBe(2);
  expect(h.commits()).toBe(2);
  expect(h.open).toHaveBeenCalledTimes(4);
});
it("lost response does not replay on a new HTTP request, read recovery finds commit", async () => {
  const h = host();
  const app = {
    ...(await openOfficerApplication(scope, h.deps)),
    afterCaseId: null,
    pageInfo: { pageSize: 25 as const, nextCursor: null, hasMore: false },
  };
  const command = manual(app.initialCases[0]);
  h.loseResponse();
  const body = {
    action: "verify_manual",
    sessionKey: app.sessionKey,
    request: command,
  };
  expect((await h.request(body)).status).toBe(503);
  expect((await h.request(body)).ok).toBe(false);
  const recovered = await (await h.request({ ...body, action: "recover" })).json();
  expect(recovered.result.status).toBe("committed");
  expect(h.commits()).toBe(1);
});
it("revoked session and old session key cannot mutate", async () => {
  const h = host();
  const app = {
    ...(await openOfficerApplication(scope, h.deps)),
    afterCaseId: null,
    pageInfo: { pageSize: 25 as const, nextCursor: null, hasMore: false },
  };
  h.setSession({ subject: "officer:synthetic", officerEpoch: 2 });
  expect(
    (
      await h.request({
        action: "verify_manual",
        sessionKey: app.sessionKey,
        request: manual(app.initialCases[0]),
      })
    ).status,
  ).toBe(401);
  h.setSession(null);
  expect((await h.request({ action: "bootstrap" })).status).toBe(401);
  expect(h.commits()).toBe(0);
});
it("rejects untrusted fields and oversized bodies before opening the app", async () => {
  const h = host();
  for (const body of [
    { action: "bootstrap", actor: "env:admin" },
    { action: "constructor" },
    { action: "sign", sessionKey: "a".repeat(64), request: [] },
    { action: "bootstrap", padding: "x".repeat(17000) },
  ])
    expect((await h.request(body)).status).toBe(400);
  expect(h.open).not.toHaveBeenCalled();
});
it("guards before reads and never leaks thrown private details", async () => {
  const h = host();
  h.guard.mockRejectedValueOnce(Error("secret database URL"));
  const response = await h.request({ action: "bootstrap" });
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain("secret");
  expect(h.open).not.toHaveBeenCalled();
  expect(response.headers.get("cache-control")).toBe("private, no-store");
});
it("rejects cross-origin client targets and sends no retry after network failure", async () => {
  const h = host();
  const app = {
    ...(await openOfficerApplication(scope, h.deps)),
    afterCaseId: null,
    pageInfo: { pageSize: 25 as const, nextCursor: null, hasMore: false },
  };
  expect(() => createOfficerHttpClient("//evil.test", app)).toThrow();
  const send = vi.fn().mockRejectedValue(Error("lost"));
  const client = createOfficerHttpClient("/clearance", app, send);
  await expect(client.onSign(sign(app.initialCases[0]))).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(1);
});
it("concurrent duplicate combined requests commit exactly once", async () => {
  const h = host();
  const app = {
    ...(await openOfficerApplication(scope, h.deps)),
    afterCaseId: null,
    pageInfo: { pageSize: 25 as const, nextCursor: null, hasMore: false },
  };
  const body = {
    action: "verify_manual",
    sessionKey: app.sessionKey,
    request: manual(app.initialCases[0]),
  };
  const results = await Promise.all([h.request(body), h.request(body)]);
  expect(results.filter((r) => r.ok)).toHaveLength(1);
  expect(h.commits()).toBe(1);
});
it("client rejects responses belonging to another session", async () => {
  const h = host();
  const app = {
    ...(await openOfficerApplication(scope, h.deps)),
    afterCaseId: null,
    pageInfo: { pageSize: 25 as const, nextCursor: null, hasMore: false },
  };
  const send = vi.fn(async () =>
    Response.json({ sessionKey: "b".repeat(64), result: app.initialCases[0] }),
  );
  const client = createOfficerHttpClient("/clearance", app, send);
  await expect(client.onRefresh("one")).rejects.toThrow("Invalid clearance response");
});
it("nonbootstrap requests do not reproject the complete roster", async () => {
  const h = host();
  const readStudent = vi.spyOn(h.deps, "readStudent");
  const bootstrap = (await (await h.request({ action: "bootstrap" })).json())
    .result as OfficerBootstrap;
  expect(readStudent).toHaveBeenCalledTimes(2);
  readStudent.mockClear();
  await h.request({
    action: "inspect",
    sessionKey: bootstrap.sessionKey,
    caseId: "one",
  });
  expect(readStudent).toHaveBeenCalledTimes(0);
  await h.request({
    action: "refresh",
    sessionKey: bootstrap.sessionKey,
    caseId: "one",
  });
  expect(readStudent).toHaveBeenCalledTimes(1);
  readStudent.mockClear();
  await h.request({
    action: "verify_manual",
    sessionKey: bootstrap.sessionKey,
    request: manual(bootstrap.initialCases[0]),
  });
  expect(readStudent.mock.calls.length).toBeLessThanOrEqual(2);
});
