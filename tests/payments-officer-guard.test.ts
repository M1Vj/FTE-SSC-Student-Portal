import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readAdminAccounts } from "../src/lib/auth/local-auth";
import { signOfficerSession } from "../src/lib/auth/officer-session";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ headers: new Headers(), cookies: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  headers: async () => state.headers,
  cookies: async () => ({
    get: (name: string) => {
      const value = state.cookies.get(name);
      return value ? { value } : undefined;
    },
  }),
}));
vi.mock("../src/server/payments/store", () => ({
  paymentBackend: () => ({ mode: "live" }),
  consumePublicPaymentRate: vi.fn(),
}));

import { paymentAdmin } from "../src/server/payments/http";

const origin = "https://payments-stage.example.invalid";
const secret = "ab".repeat(32);
const officer = {
  council_id: "fte-ssc",
  id: "41beb368-d836-4f3e-9775-afdf50669ee1",
  email: "officer@synthetic.invalid",
  sections: ["dashboard", "payments"],
  active: true,
  session_epoch: 4,
  created_at: "2026-11-16T00:00:00Z",
  updated_at: "2026-11-16T00:00:00Z",
};
const primary = {
  id: "54b8845d-dd8b-47f6-ae1c-3835c4855aec",
  council_id: "fte-ssc",
  username: "hosted-primary",
  email: "primary@synthetic.invalid",
  password_hash: `scrypt$${"cd".repeat(16)}$${"ef".repeat(64)}`,
  active: true,
  session_epoch: 7,
  updated_at: "2026-11-16T00:00:00Z",
};
const transport = vi.fn();
let officerRows: unknown[];
let sequence = 0;
function request(headers: Record<string, string> = {}) {
  const req = new Request(`${origin}/api/admin/payments`, {
    method: "POST",
    headers: {
      host: "payments-stage.example.invalid",
      origin,
      "x-real-ip": `198.51.100.${++sequence}`,
      ...headers,
    },
  });
  state.headers = req.headers;
  return req;
}
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("FTE_DATA_MODE", "live");
  vi.stubEnv("LOCAL_ADMIN_USERNAME", "");
  vi.stubEnv("LOCAL_ADMIN_PASSWORD_HASH", "");
  vi.stubEnv("LOCAL_ADMIN_EMAIL", "");
  vi.stubEnv("LOCAL_ADMIN_UNIVERSAL_USERNAME", "");
  vi.stubEnv("LOCAL_ADMIN_UNIVERSAL_PASSWORD_HASH", "");
  vi.stubEnv("LOCAL_ADMIN_ORIGIN", "https://canonical.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://canonical.example.invalid");
  vi.stubEnv("LOCAL_ADMIN_SESSION_SECRET", secret);
  vi.stubEnv("LOCAL_ADMIN_TRUST_PROXY", "true");
  vi.stubEnv("LOCAL_ADMIN_TRUSTED_PROXY_HOPS", "1");
  vi.stubEnv("SUPABASE_URL", "https://database.example.invalid");
  vi.stubEnv("SUPABASE_ANON_KEY", "synthetic-anon");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service");
  officerRows = [{ ...officer }];
  state.cookies.clear();
  state.cookies.set("__Host-fte-local-admin", signOfficerSession(officer.id, 4, secret));
  transport.mockReset().mockImplementation(async (url: string, options: RequestInit) => {
    expect(options.method ?? "GET").toBe("GET");
    if (url.includes("/admin_primary_accounts?")) return Response.json([primary]);
    if (url.includes(`/admin_accounts?id=eq.${officer.id}&`)) return Response.json(officerRows);
    throw Error("Unexpected synthetic transport request");
  });
  vi.stubGlobal("fetch", transport);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("hosted officer payment mutation guard", () => {
  it("Scenario: Given a real current officer session and no env primary account, When writing Payments at the serving origin, Then access is allowed", async () => {
    expect(readAdminAccounts()).toEqual([]);
    await expect(paymentAdmin(request())).resolves.toBe(officer.email);
    await expect(paymentAdmin(request(), true)).resolves.toBe(officer.email);
    expect(transport).toHaveBeenCalledWith(
      expect.stringContaining(`/admin_accounts?id=eq.${officer.id}&`),
      expect.objectContaining({ cache: "no-store", redirect: "error" }),
    );
  });
  it.each([
    ["foreign origin", { origin: "https://foreign.example.invalid" }],
    ["HTTP origin", { origin: "http://payments-stage.example.invalid" }],
    ["null origin", { origin: "null" }],
    ["different serving host", { host: "foreign.example.invalid" }],
    [
      "forwarded host spoof",
      {
        origin: "https://foreign.example.invalid",
        "x-forwarded-host": "foreign.example.invalid",
        "x-forwarded-proto": "https",
      },
    ],
  ])("Scenario: Given %s, Then the officer mutation is refused", async (_case, headers) => {
    await expect(paymentAdmin(request(headers), true)).rejects.toMatchObject({ status: 403 });
  });
  it("Scenario: Given a missing Origin, Then the officer mutation is refused", async () => {
    const req = request();
    req.headers.delete("origin");
    await expect(paymentAdmin(req, true)).rejects.toMatchObject({ status: 403 });
  });
  it.each([
    "localhost:3002",
    "127.0.0.1",
    "bad.example.invalid/path",
    "bad.example.invalid:99999",
    "user@host.invalid",
    "",
  ])(
    "Scenario: Given invalid production serving Host %s, Then no officer write is authorized",
    async (host) => {
      await expect(paymentAdmin(request({ host }), true)).rejects.toMatchObject({ status: 401 });
    },
  );
  it("Scenario: Given only Payments permission, Then Settings stays forbidden; explicit Settings permission stays separate", async () => {
    await expect(paymentAdmin(request(), true, "settings")).rejects.toMatchObject({ status: 403 });
    officerRows = [{ ...officer, sections: ["dashboard", "settings"] }];
    await expect(paymentAdmin(request(), true, "settings")).resolves.toBe(officer.email);
    await expect(paymentAdmin(request(), true)).rejects.toMatchObject({ status: 403 });
  });
  it.each([
    ["disabled", [{ ...officer, active: false }]],
    ["missing", []],
    ["stale epoch", [{ ...officer, session_epoch: 5 }]],
    ["ambiguous rows", [{ ...officer }, { ...officer }]],
    ["malformed account", [{ id: officer.id }]],
  ])(
    "Scenario: Given %s durable officer state, Then the current cookie cannot authorize",
    async (_case, rows) => {
      officerRows = rows;
      await expect(paymentAdmin(request(), true)).rejects.toMatchObject({ status: 401 });
    },
  );
  it("Scenario: Given an expired officer cookie, Then no mutation is authorized", async () => {
    state.cookies.set(
      "__Host-fte-local-admin",
      signOfficerSession(officer.id, 4, secret, Math.floor(Date.now() / 1000) - 3601),
    );
    await expect(paymentAdmin(request(), true)).rejects.toMatchObject({ status: 401 });
  });
  it("Scenario: Given conflicting secure and plain cookies, Then the officer session is refused", async () => {
    state.cookies.set("fte-local-admin", signOfficerSession(officer.id, 4, secret));
    await expect(paymentAdmin(request(), true)).rejects.toMatchObject({ status: 401 });
  });
  it("Scenario: Given an officer-state outage, Then no mutation is authorized", async () => {
    transport.mockImplementation(async (url: string) =>
      url.includes("/admin_primary_accounts?")
        ? Response.json([primary])
        : Response.json({ error: "synthetic unavailable" }, { status: 503 }),
    );
    await expect(paymentAdmin(request(), true)).rejects.toMatchObject({ status: 401 });
  });
  it("Scenario: Given a revoked epoch after an allowed read, Then the next mutation refreshes durable state and refuses", async () => {
    await expect(paymentAdmin(request())).resolves.toBe(officer.email);
    officerRows = [{ ...officer, session_epoch: 5 }];
    await expect(paymentAdmin(request(), true)).rejects.toMatchObject({ status: 401 });
  });
  it("Scenario: Given repeated authorized officer writes, Then the unchanged client throttle returns429", async () => {
    const req = request();
    let allowed = 0;
    for (; allowed < 100; allowed++) {
      try {
        await paymentAdmin(req, true);
      } catch (error) {
        expect(error).toMatchObject({ status: 429 });
        break;
      }
    }
    expect(allowed).toBeGreaterThan(0);
    expect(allowed).toBeLessThan(100);
  });
});
