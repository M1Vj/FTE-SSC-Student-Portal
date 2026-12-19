import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createAccountSession,
  readAdminAccounts,
  sessionCookieName,
  type AdminAccount,
} from "../src/lib/auth/local-auth";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({
  headers: new Headers(),
  cookie: undefined as string | undefined,
  officer: null as null | { email: string; sections: string[] },
}));
vi.mock("next/headers", () => ({
  headers: async () => state.headers,
  cookies: async () => ({
    get: (name: string) =>
      name === "__Host-fte-local-admin" && state.cookie ? { value: state.cookie } : undefined,
  }),
}));
vi.mock("../src/server/admin/admin-accounts", () => ({
  readOfficerSessionCookie: async () => null,
  resolveOfficerSession: async () => state.officer,
}));
vi.mock("../src/server/payments/store", () => ({
  paymentBackend: () => ({ mode: "live" }),
  consumePublicPaymentRate: vi.fn(),
}));

import { paymentAdmin } from "../src/server/payments/http";

const origin = "https://stage.example.invalid";
const secret = "cd".repeat(32);
const passwordHash = `scrypt$${"ab".repeat(16)}$${"ef".repeat(64)}`;
const row = {
  id: "54b8845d-dd8b-47f6-ae1c-3835c4855aec",
  council_id: "fte-ssc",
  username: "hosted-primary",
  email: "primary@example.invalid",
  password_hash: passwordHash,
  active: true,
  session_epoch: 7,
  updated_at: "2026-11-16T00:00:00Z",
};
const account: AdminAccount = {
  primaryId: row.id,
  username: row.username,
  email: row.email,
  passwordHash,
  secret,
  sessionEpoch: "7",
  origin,
  secure: true,
  universal: false,
};
let sequence = 0;
const transport = vi.fn();
function request(headers: Record<string, string> = {}) {
  const req = new Request(`${origin}/api/admin/payments`, {
    method: "POST",
    headers: {
      host: "stage.example.invalid",
      origin,
      "x-real-ip": `192.0.2.${++sequence}`,
      ...headers,
    },
  });
  state.headers = req.headers;
  return req;
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("FTE_DATA_MODE", "live");
  vi.stubEnv("SUPABASE_URL", "https://database.example.invalid");
  vi.stubEnv("SUPABASE_ANON_KEY", "synthetic-anon");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service");
  vi.stubEnv("LOCAL_ADMIN_SESSION_SECRET", secret);
  vi.stubEnv("LOCAL_ADMIN_TRUST_PROXY", "true");
  vi.stubEnv("LOCAL_ADMIN_TRUSTED_PROXY_HOPS", "1");
  // Deliberately stale env credentials must never authorize the hosted primary.
  vi.stubEnv("LOCAL_ADMIN_USERNAME", "env-only");
  vi.stubEnv("LOCAL_ADMIN_PASSWORD_HASH", passwordHash);
  vi.stubEnv("LOCAL_ADMIN_EMAIL", "env@example.invalid");
  vi.stubEnv("LOCAL_ADMIN_ORIGIN", "https://canonical.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://canonical.example.invalid");
  state.cookie = createAccountSession(account);
  state.officer = null;
  transport.mockReset().mockImplementation(async () => Response.json([row]));
  vi.stubGlobal("fetch", transport);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("hosted primary payment mutation guard", () => {
  it("Scenario: Given a current hosted primary session on the serving origin, When saving, Then payment and settings writes authorize", async () => {
    expect(sessionCookieName(account)).toBe("__Host-fte-local-admin");
    expect(readAdminAccounts().map((entry) => entry.username)).toEqual(["env-only"]);
    await expect(paymentAdmin(request(), true)).resolves.toBe(row.email);
    await expect(paymentAdmin(request(), true, "settings")).resolves.toBe(row.email);
    expect(transport).toHaveBeenCalled();
    for (const [url, options] of transport.mock.calls) {
      expect(url).toContain("/rest/v1/admin_primary_accounts?");
      expect(options).toMatchObject({ cache: "no-store", redirect: "error" });
    }
  });

  it.each([
    ["disabled", [{ ...row, active: false }]],
    ["missing", []],
    ["stale epoch", [{ ...row, session_epoch: 8 }]],
    ["ambiguous primary rows", [{ ...row }, { ...row }]],
    [
      "changed password",
      [{ ...row, password_hash: `scrypt$${"aa".repeat(16)}$${"bb".repeat(64)}` }],
    ],
  ])(
    "Scenario: Given a %s hosted primary, When saving, Then no primary mutation is authorized",
    async (_reason, rows) => {
      transport.mockImplementation(async () => Response.json(rows));
      await expect(paymentAdmin(request(), true)).rejects.toMatchObject({ status: 401 });
    },
  );

  it("Scenario: Given a hosted lookup outage, When an env-only session is supplied, Then no fallback authorizes it", async () => {
    state.cookie = createAccountSession(readAdminAccounts()[0]);
    transport.mockImplementation(async () => {
      throw new Error("synthetic outage");
    });
    await expect(paymentAdmin(request(), true)).rejects.toMatchObject({ status: 401 });
  });

  it("Scenario: Given the primary disappears after actor resolution, When the mutation guard refreshes it, Then the write is refused", async () => {
    transport
      .mockImplementationOnce(async () => Response.json([row]))
      .mockImplementationOnce(async () => Response.json([row]))
      .mockImplementation(async () => Response.json([]));
    await expect(paymentAdmin(request(), true)).rejects.toMatchObject({ status: 403 });
    expect(transport).toHaveBeenCalledTimes(3);
  });

  it.each(["https://foreign.example.invalid", "http://stage.example.invalid", "null"])(
    "Scenario: Given a current primary and Origin %s, When saving, Then CSRF origin checks reject it",
    async (from) => {
      await expect(paymentAdmin(request({ origin: from }), true)).rejects.toMatchObject({
        status: 403,
      });
    },
  );

  it("Scenario: Given no Origin, When a current primary saves, Then the mutation is rejected", async () => {
    const req = request();
    req.headers.delete("origin");
    await expect(paymentAdmin(req, true)).rejects.toMatchObject({ status: 403 });
  });

  it("Scenario: Given a token issued on another origin, When used on this serving host, Then the session is rejected", async () => {
    state.cookie = createAccountSession({ ...account, origin: "https://other.example.invalid" });
    await expect(paymentAdmin(request(), true)).rejects.toMatchObject({ status: 401 });
  });

  it("Scenario: Given repeated authorized writes, When the client allowance is exhausted, Then the unchanged throttle rejects", async () => {
    const req = request();
    let accepted = 0;
    for (; accepted < 100; accepted += 1) {
      try {
        await paymentAdmin(req, true);
      } catch (error) {
        expect(error).toMatchObject({ status: 429 });
        break;
      }
    }
    expect(accepted).toBeGreaterThan(0);
    expect(accepted).toBeLessThan(100);
  });

  it("Scenario: Given officers with separate payments and settings permissions, When saving, Then section permissions remain enforced", async () => {
    state.cookie = undefined;
    // Officer permissions remain separate from primary account credentials.
    vi.stubEnv("LOCAL_ADMIN_ORIGIN", origin);
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", origin);
    state.officer = { email: "officer@example.invalid", sections: ["payments"] };
    await expect(paymentAdmin(request(), true)).resolves.toBe(state.officer.email);
    await expect(
      paymentAdmin(request({ origin: "https://foreign.example.invalid" }), true),
    ).rejects.toMatchObject({ status: 403 });
    await expect(paymentAdmin(request(), true, "settings")).rejects.toMatchObject({ status: 403 });
    state.officer.sections = ["settings"];
    await expect(paymentAdmin(request(), true, "settings")).resolves.toBe(state.officer.email);
    await expect(paymentAdmin(request(), true)).rejects.toMatchObject({ status: 403 });
    state.officer.sections = ["finances"];
    await expect(paymentAdmin(request(), true)).rejects.toMatchObject({ status: 403 });
  });
});
