import { it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { officerHttpResponse } from "../src/server/clearance/officer-http-host";
import { openOfficerApplication } from "../src/server/clearance/officer-application";
import { fixture, manual } from "./fixtures/officer-application-fixture";
import { ClearanceAccessError } from "../src/server/clearance/access";
const scope = {
  termId: "term",
  templateId: "template",
  templateRevision: 1,
  termLabel: "Synthetic",
  templateLabel: "Synthetic",
  role: "finance",
};
const req = (body: unknown) =>
  new Request("https://example.test/clearance", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
it("independent: guard denies mutations before opening or durable admission", async () => {
  const f = fixture();
  const app = await openOfficerApplication(scope, f.deps);
  const open = vi.fn(() => Promise.resolve(app));
  const r = await officerHttpResponse(
    req({
      action: "verify_manual",
      sessionKey: app.sessionKey,
      request: manual(app.initialCases[0]),
    }),
    {
      guard: async () => {
        throw new ClearanceAccessError(403);
      },
      open,
    },
  );
  expect(r.status).toBe(403);
  expect(open).not.toHaveBeenCalled();
  expect(f.fences.size).toBe(0);
  expect(f.commits()).toBe(0);
});
it("independent: nested privilege injection cannot reserve a fence or mutate", async () => {
  const f = fixture();
  const app = await openOfficerApplication(scope, f.deps);
  const r = await officerHttpResponse(
    req({
      action: "verify_manual",
      sessionKey: app.sessionKey,
      request: { ...manual(app.initialCases[0]), actor: "env:admin" },
    }),
    { guard: async () => {}, open: () => openOfficerApplication(scope, f.deps) },
  );
  expect(r.ok).toBe(false);
  expect(f.fences.size).toBe(0);
  expect(f.commits()).toBe(0);
});
it("independent: logout during projection releases no roster", async () => {
  const f = fixture();
  const original = f.deps.readStudent;
  f.deps.readStudent = async (id, actor) => {
    const s = await original(id, actor);
    f.setSession(null);
    return s;
  };
  const r = await officerHttpResponse(req({ action: "bootstrap" }), {
    guard: async () => {},
    open: () => openOfficerApplication(scope, f.deps),
  });
  expect(r.status).toBe(401);
  expect(await r.text()).not.toContain("Synthetic one");
});
it("independent: wrong content type and method never open application", async () => {
  const open = vi.fn();
  const guard = vi.fn();
  for (const request of [
    new Request("https://example.test/clearance"),
    new Request("https://example.test/clearance", { method: "POST", body: "{}" }),
  ]) {
    const r = await officerHttpResponse(request, { guard, open });
    expect([405, 415]).toContain(r.status);
    expect(r.headers.get("cache-control")).toBe("private, no-store");
  }
  expect(open).not.toHaveBeenCalled();
});
