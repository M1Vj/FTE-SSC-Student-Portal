import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  host: "preview.example.test",
  primary: vi.fn(),
  officer: vi.fn(),
  pool: null as unknown,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (m.jar.has(name) ? { value: m.jar.get(name) } : undefined),
  }),
  headers: async () => new Headers({ host: m.host }),
}));
vi.mock("../src/server/admin/primary-accounts", () => ({ resolvePrimaryAccounts: m.primary }));
vi.mock("../src/server/admin/admin-accounts", () => ({
  readOfficerSessionCookie: async () => m.jar.get("__Host-fte-local-admin") ?? null,
  resolveOfficerLogoutSession: m.officer,
}));
vi.mock("../src/server/clearance/postgres-pool", () => ({
  createClearancePostgresPool: () => m.pool,
}));
import {
  createAccountSession,
  SECURE_SESSION_COOKIE,
  SESSION_COOKIE,
} from "../src/lib/auth/local-auth";
import {
  createOperatorClearanceRuntime,
  readOperatorSession,
} from "../src/server/clearance/operator-runtime";
import {
  guardClearanceRequest,
  guardClearanceOperatorRequest,
  readClearanceOfficerSession,
} from "../src/server/clearance/runtime-guard";
import { resolveClearanceAccess } from "../src/server/clearance/access";
import { operatorHttpResponse } from "../src/server/clearance/operator-http";
const id = "00000000-0000-4000-8000-000000000071";
const account = {
  primaryId: id,
  username: "synthetic-primary",
  sessionEpoch: "3",
  passwordHash: `scrypt$${"a".repeat(32)}$${"b".repeat(128)}`,
  secret: "c".repeat(64),
  origin: "https://preview.example.test",
  secure: true,
  universal: false,
};
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("LOCAL_ADMIN_USERNAME", "");
  vi.stubEnv("LOCAL_ADMIN_ORIGIN", "");
  m.jar.clear();
  m.host = "preview.example.test";
  m.primary.mockResolvedValue([account]);
  m.officer.mockResolvedValue({ status: "invalid" });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
function syntheticRuntime() {
  const subject = `primary:${id}`;
  const grants = ["read", "configure"].map((action) => ({
    subject,
    termId: "term",
    action,
    role: null,
    active: true,
  }));
  m.pool = {
    connect: async () => ({
      query: async (sql: string) => ({
        rows: sql.includes("clearance_assert_operator_acl")
          ? [{ allowed: true }]
          : sql.includes("clearance_operator_context")
            ? [
                {
                  result: {
                    actor: subject,
                    term: { id: "term", label: "Term" },
                    templateId: "draft",
                    grants,
                    roster: { revision: 0, identities: [], memberships: [] },
                    sources: { payments: [], attendance: [] },
                    proof: "d".repeat(64),
                  },
                },
              ]
            : sql.includes("clearance_configuration_lock")
              ? [
                  {
                    result: {
                      generation: 0,
                      state: { versions: [], approvals: [], active: null, audit: [] },
                    },
                  },
                ]
              : [],
      }),
      release() {},
    }),
    close: async () => {},
  };
  return createOperatorClearanceRuntime({
    connectionString: "postgres://synthetic-operator",
    scope: { termId: "term", termLabel: "Term", templateId: "draft" },
  });
}
it("keeps legitimate mounted setup activity alive through idle time without extending absolute expiry", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const issued = new Date("2026-11-16T00:00:00Z");
  vi.setSystemTime(issued);
  m.jar.set(SECURE_SESSION_COOKIE, createAccountSession(account));
  const runtime = syntheticRuntime();
  const request = () =>
    new Request(`${account.origin}/api/admin/clearance/setup`, {
      method: "POST",
      headers: {
        host: m.host,
        origin: account.origin,
        "content-type": "application/json",
      },
      body: JSON.stringify({ action: "bootstrap" }),
    });
  vi.setSystemTime(new Date(issued.getTime() + 29 * 60_000));
  expect((await runtime.handle(request())).status).toBe(200);
  vi.setSystemTime(new Date(issued.getTime() + 31 * 60_000));
  expect((await runtime.handle(request())).status).toBe(200);
  vi.setSystemTime(new Date(issued.getTime() + 59 * 60_000));
  expect((await runtime.handle(request())).status).toBe(200);
  vi.setSystemTime(new Date(issued.getTime() + 60 * 60_000));
  expect((await runtime.handle(request())).status).toBe(401);
});
it.each(["foreign", "malformed", "invalid-cookie", "unprivileged"])(
  "does not renew primary idle time for %s setup requests",
  async (outcome) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const issued = new Date("2026-11-16T00:00:00Z");
    vi.setSystemTime(issued);
    const token = createAccountSession(account);
    m.jar.set(SECURE_SESSION_COOKIE, token);
    const runtime = syntheticRuntime();
    if (outcome === "invalid-cookie") m.jar.set(SECURE_SESSION_COOKIE, token + "invalid");
    if (outcome === "unprivileged")
      m.pool = {
        connect: async () => ({
          query: async () => {
            throw Error("denied fixture");
          },
          release() {},
        }),
        close: async () => {},
      };
    // The runtime captures its pool when created, so create after the fixture change.
    const mounted = outcome === "unprivileged" ? syntheticDeniedRuntime() : runtime;
    vi.setSystemTime(new Date(issued.getTime() + 29 * 60_000));
    const response = await mounted.handle(
      new Request(`${account.origin}/api/admin/clearance/setup`, {
        method: "POST",
        headers: {
          host: m.host,
          origin: outcome === "foreign" ? "https://foreign.example.test" : account.origin,
          "content-type": "application/json",
        },
        body: outcome === "malformed" ? "invalid" : JSON.stringify({ action: "bootstrap" }),
      }),
    );
    expect(response.ok).toBe(false);
    m.jar.set(SECURE_SESSION_COOKIE, token);
    vi.setSystemTime(new Date(issued.getTime() + 31 * 60_000));
    expect(await readOperatorSession()).toBeNull();
  },
);
function syntheticDeniedRuntime() {
  return createOperatorClearanceRuntime({
    connectionString: "postgres://synthetic-operator",
    scope: { termId: "term", termLabel: "Term", templateId: "draft" },
  });
}
it("uses the verified hosted primary UUID and durable epoch for setup and the desk", async () => {
  m.jar.set(SECURE_SESSION_COOKIE, createAccountSession(account));
  expect(await readOperatorSession()).toMatchObject({ subject: `primary:${id}`, primaryEpoch: 3 });
  expect(await readClearanceOfficerSession()).toEqual({
    subject: `primary:${id}`,
    primaryEpoch: 3,
  });
});
it("accepts a valid officer's same serving origin without legacy env admin configuration", async () => {
  m.jar.set(SECURE_SESSION_COOKIE, "synthetic-officer-cookie");
  m.officer.mockResolvedValue({
    status: "valid",
    account: { id, sessionEpoch: 2, sections: ["dashboard", "clearance"] },
  });
  await expect(
    guardClearanceRequest(
      new Request("https://preview.example.test/api/admin/clearance/desk", {
        headers: { host: m.host, origin: "https://preview.example.test" },
      }),
    ),
  ).resolves.toBeUndefined();
});
it("rejects foreign, ambiguous, stale and unavailable primary credentials", async () => {
  const token = createAccountSession(account);
  m.jar.set(SECURE_SESSION_COOKIE, token);
  m.host = "foreign.example.test";
  m.primary.mockResolvedValue([{ ...account, origin: "https://foreign.example.test" }]);
  expect(await readOperatorSession()).toBeNull();
  m.host = "preview.example.test";
  m.primary.mockResolvedValue([account]);
  m.jar.set(SESSION_COOKIE, token);
  expect(await readOperatorSession()).toBeNull();
  m.jar.delete(SESSION_COOKIE);
  m.primary.mockResolvedValue([{ ...account, sessionEpoch: "4" }]);
  expect(await readOperatorSession()).toBeNull();
  m.primary.mockResolvedValue([]);
  expect(await readOperatorSession()).toBeNull();
});
it("rejects unknown UUID/epoch, duplicate principals and unavailable durable officer checks", async () => {
  m.jar.set(SECURE_SESSION_COOKIE, createAccountSession(account));
  m.primary.mockResolvedValue([{ ...account, primaryId: "malformed" }]);
  expect(await readOperatorSession()).toBeNull();
  m.primary.mockResolvedValue([{ ...account, primaryId: undefined }]);
  expect(await readOperatorSession()).toBeNull();
  m.primary.mockResolvedValue([account, account]);
  expect(await readOperatorSession()).toBeNull();
  m.primary.mockResolvedValue([account]);
  m.officer.mockResolvedValue({ status: "valid", account: { id, sessionEpoch: 2 } });
  expect(await readOperatorSession()).toBeNull();
  m.officer.mockResolvedValue({ status: "unavailable" });
  await expect(readOperatorSession()).rejects.toMatchObject({ status: 503 });
});
it("keeps operator requests behind exact serving-origin and cross-site checks", async () => {
  m.jar.set(SECURE_SESSION_COOKIE, createAccountSession(account));
  const denied: Record<string, string>[] = [
    { host: m.host, origin: "https://foreign.example.test" },
    { host: m.host },
    { host: m.host, origin: account.origin, "sec-fetch-site": "cross-site" },
  ];
  for (const headers of denied)
    await expect(
      guardClearanceOperatorRequest(new Request(`${account.origin}/setup`, { headers })),
    ).rejects.toMatchObject({ status: 403 });
  await expect(
    guardClearanceOperatorRequest(
      new Request(`${account.origin}/setup`, {
        headers: { host: m.host, origin: account.origin },
      }),
    ),
  ).resolves.toBeUndefined();
});
it("binds primary operator bootstrap and restricts its explicit grants to setup capabilities", async () => {
  const subject = `primary:${id}`;
  const grants = [
    "read",
    "configure",
    "sign",
    "override",
    "revoke",
    "verify_manual",
    "resolve_request",
  ].map((action) => ({
    subject,
    termId: "term",
    action,
    role: action === "sign" ? "finance" : null,
    active: true,
  }));
  expect(resolveClearanceAccess(subject, "term", grants)).toMatchObject({
    canView: true,
    canConfigure: true,
    canOverride: false,
    canRevoke: false,
    canVerifyManual: false,
    signoffRoles: [],
  });
  expect(resolveClearanceAccess(subject, "other-term", grants)).toMatchObject({
    canView: false,
    canConfigure: false,
    signoffRoles: [],
  });
  expect(resolveClearanceAccess(subject, "term", [])).toMatchObject({
    canView: false,
    canConfigure: false,
    signoffRoles: [],
  });
  const response = await operatorHttpResponse(
    new Request("https://preview.example.test/setup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "bootstrap" }),
    }),
    { termId: "term", termLabel: "Term", templateId: "draft-template" },
    {
      guard: async () => {},
      readSession: async () => ({ subject, primaryEpoch: 3, sessionScope: "a".repeat(64) }),
      open: async () =>
        ({
          sourceCatalog: async () => ({ payments: [], attendance: [] }),
          configuration: {
            read: async () => ({ versions: [], approvals: [], active: null, audit: [] }),
          },
        }) as never,
    },
  );
  expect(response.status).toBe(200);
});
