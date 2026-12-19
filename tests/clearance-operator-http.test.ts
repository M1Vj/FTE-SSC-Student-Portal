import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  DELETE as setupDelete,
  GET as setupGet,
  HEAD as setupHead,
  OPTIONS as setupOptions,
  PATCH as setupPatch,
  POST as setupPost,
  PUT as setupPut,
} from "../app/api/admin/clearance/setup/route";
import {
  operatorHttpResponse,
  operatorSessionKey,
  type OperatorServices,
} from "../src/server/clearance/operator-http";
const scope = { termId: "term", templateId: "template", termLabel: "Term" };
const session = {
  subject: "officer:00000000-0000-4000-8000-000000000001",
  officerEpoch: 1,
  sessionScope: "a".repeat(64),
};
const request = (body: unknown, method = "POST") =>
  new Request("https://example.test/api", {
    method,
    headers: { "Content-Type": "application/json" },
    ...(method === "GET" || method === "HEAD" ? {} : { body: JSON.stringify(body) }),
  });

function expectOperatorHeaders(response: Response) {
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
}

afterEach(() => {
  vi.unstubAllEnvs();
});

it("rejects GET/PUT/OPTIONS (and HEAD/PATCH/DELETE) with 405 and full operatorResponseHeaders on setup route and operatorHttpResponse", async () => {
  for (const [method, handler] of [
    ["GET", setupGet],
    ["HEAD", setupHead],
    ["PUT", setupPut],
    ["PATCH", setupPatch],
    ["DELETE", setupDelete],
    ["OPTIONS", setupOptions],
  ] as const) {
    const response = await handler();
    expect(response.status, method).toBe(405);
    expectOperatorHeaders(response);
    expect(await response.json()).toEqual({ error: "Method not allowed." });
  }

  vi.stubEnv("CLEARANCE_SETUP_ENABLED", "");
  const unavailablePost = await setupPost(request({ action: "bootstrap" }));
  expect(unavailablePost.status).toBe(503);
  expectOperatorHeaders(unavailablePost);
  expect(await unavailablePost.json()).toEqual({ error: "Clearance is unavailable." });

  const open = vi.fn();
  for (const method of ["GET", "PUT", "OPTIONS"]) {
    const response = await operatorHttpResponse(request({ action: "bootstrap" }, method), scope, {
      guard: async () => {},
      readSession: async () => session,
      open,
    });
    expect(response.status, method).toBe(405);
    expectOperatorHeaders(response);
  }
  expect(open).not.toHaveBeenCalled();
});
it("rejects unknown/browser authority before opening services", async () => {
  const open = vi.fn();
  for (const body of [
    { action: "unknown" },
    { action: "bootstrap", actor: session.subject },
    { action: "reload", sessionKey: "wrong" },
  ]) {
    const response = await operatorHttpResponse(request(body), scope, {
      guard: async () => {},
      readSession: async () => session,
      open,
    });
    expect(response.ok).toBe(false);
  }
  expect(open).not.toHaveBeenCalled();
});
it("rejects removed roster actions (preview_roster, stage_roster, inspect_roster, confirm_roster) with 400 before opening services", async () => {
  const open = vi.fn();
  const sessionKey = operatorSessionKey(session, scope);
  const handle = "00000000-0000-4000-8000-000000000020";
  const input = {
    termId: scope.termId,
    rows: [{ studentId: "S-1", name: "Synthetic One" }],
    resolutions: [],
  };
  for (const body of [
    { action: "preview_roster", sessionKey, input },
    {
      action: "stage_roster",
      sessionKey,
      handle,
      input,
      attestations: [{ row: 1, studentId: "S-1", evidenceReference: "Verified" }],
    },
    { action: "inspect_roster", sessionKey, handle },
    {
      action: "confirm_roster",
      sessionKey,
      handle,
      digest: "d".repeat(64),
      reviewedExactIds: true,
      confirmedImport: true,
    },
  ]) {
    const response = await operatorHttpResponse(request(body), scope, {
      guard: async () => {},
      readSession: async () => session,
      open,
    });
    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  }
  expect(open).not.toHaveBeenCalled();
});
it("bootstraps read-only configuration and binds current session", async () => {
  const state = { versions: [], approvals: [], active: null, audit: [] };
  const services = {
    sourceCatalog: async () => ({ payments: [], attendance: [] }),
    configuration: { read: vi.fn(async () => state) },
  } as unknown as OperatorServices;
  const response = await operatorHttpResponse(request({ action: "bootstrap" }), scope, {
    guard: async () => {},
    readSession: async () => session,
    open: async () => services,
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    sessionKey: operatorSessionKey(session, scope),
    result: { ...scope, configuration: state, sourceCatalog: { payments: [], attendance: [] } },
  });
});
it("projects optional rosterSummary into bootstrap and reload when services.rosterSummary is supplied", async () => {
  const state = { versions: [], approvals: [], active: null, audit: [] };
  const summary = { revision: 3, verifiedStudentCount: 12 };
  const services = {
    sourceCatalog: async () => ({ payments: [], attendance: [] }),
    configuration: { read: vi.fn(async () => state) },
    rosterSummary: async () => summary,
  } as unknown as OperatorServices;
  const sessionKey = operatorSessionKey(session, scope);
  for (const payload of [{ action: "bootstrap" }, { action: "reload", sessionKey }]) {
    const response = await operatorHttpResponse(request(payload), scope, {
      guard: async () => {},
      readSession: async () => session,
      open: async () => services,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      sessionKey,
      result: {
        ...scope,
        configuration: state,
        sourceCatalog: { payments: [], attendance: [] },
        rosterSummary: summary,
      },
    });
  }
});
it("prefers single-transaction services.readBootstrap on bootstrap and reload and rejects malformed rosterSummary", async () => {
  const state = { versions: [], approvals: [], active: null, audit: [] };
  const summary = { revision: 5, verifiedStudentCount: 18 };
  const readBootstrap = vi.fn(async () => ({
    configuration: state,
    sourceCatalog: { payments: [], attendance: [] },
    rosterSummary: summary,
  }));
  const readConfig = vi.fn();
  const sourceCatalog = vi.fn();
  const paymentPolicy = vi.fn();
  const rosterSummary = vi.fn();
  const services = {
    readBootstrap,
    sourceCatalog,
    paymentPolicy,
    rosterSummary,
    configuration: { read: readConfig },
  } as unknown as OperatorServices;
  const sessionKey = operatorSessionKey(session, scope);
  for (const payload of [{ action: "bootstrap" }, { action: "reload", sessionKey }]) {
    const response = await operatorHttpResponse(request(payload), scope, {
      guard: async () => {},
      readSession: async () => session,
      open: async () => services,
    });
    expect(response.status).toBe(200);
    expectOperatorHeaders(response);
    expect(await response.json()).toEqual({
      sessionKey,
      result: {
        ...scope,
        configuration: state,
        sourceCatalog: { payments: [], attendance: [] },
        rosterSummary: summary,
      },
    });
  }
  expect(readBootstrap).toHaveBeenCalledTimes(2);
  expect(readBootstrap).toHaveBeenNthCalledWith(1, {
    termId: scope.termId,
    templateId: scope.templateId,
  });
  expect(readConfig).not.toHaveBeenCalled();
  expect(sourceCatalog).not.toHaveBeenCalled();
  expect(paymentPolicy).not.toHaveBeenCalled();
  expect(rosterSummary).not.toHaveBeenCalled();

  const badSummary = await operatorHttpResponse(request({ action: "bootstrap" }), scope, {
    guard: async () => {},
    readSession: async () => session,
    open: async () =>
      ({
        readBootstrap: async () => ({
          configuration: state,
          sourceCatalog: { payments: [], attendance: [] },
          rosterSummary: { revision: -1, verifiedStudentCount: 0 },
        }),
        sourceCatalog,
        configuration: { read: readConfig },
      }) as unknown as OperatorServices,
  });
  expect(badSummary.status).toBe(503);
  expectOperatorHeaders(badSummary);
});
it("does not release private result after session change", async () => {
  const readSession = vi
    .fn()
    .mockResolvedValueOnce(session)
    .mockResolvedValueOnce({ ...session, officerEpoch: 2 });
  const services = {
    sourceCatalog: async () => ({ payments: [], attendance: [] }),
    configuration: { read: async () => ({}) },
  } as unknown as OperatorServices;
  const response = await operatorHttpResponse(request({ action: "bootstrap" }), scope, {
    guard: async () => {},
    readSession,
    open: async () => services,
  });
  expect(response.status).toBe(401);
});
