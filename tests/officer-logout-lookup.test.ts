import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { hashOfficerPassword } from "../src/server/admin/account-crypto";
import { signOfficerSession } from "../src/lib/auth/officer-session";

const state = vi.hoisted(() => ({
  token: undefined as string | undefined,
  secureToken: undefined as string | undefined,
  sets: [] as string[],
  warn: vi.fn(),
  throwOnLookup: false,
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3002", origin: "http://localhost:3002" }),
  cookies: async () => ({
    get: (name: string) => {
      const value = name === "fte-local-admin" ? state.token : state.secureToken;
      return value ? { value } : undefined;
    },
    set: (name: string, value: string, options: { maxAge: number }) => {
      expect(value).toBe("");
      expect(options.maxAge).toBe(0);
      state.sets.push(name);
      if (name === "fte-local-admin") state.token = undefined;
      if (name === "__Host-fte-local-admin") state.secureToken = undefined;
    },
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/server/admin/get-store", () => ({
  getWriteCapability: () => {
    if (state.throwOnLookup) throw new Error("synthetic lookup throw");
    return { mode: "live" };
  },
}));
vi.mock("@/lib/supabase/env", () => ({
  getSupabaseEnv: () => ({ url: "https://logout.invalid" }),
}));
vi.mock("@/lib/supabase/service-role", () => ({ readServiceRoleKey: () => "synthetic-key" }));
vi.mock("@/lib/logger", () => ({ logger: { warn: state.warn, error: vi.fn() } }));

const secret = "c".repeat(64);
const row = {
  id: "OFF-test",
  council_id: "fte-ssc",
  email: "officer@example.test",
  active: true,
  session_epoch: 7,
  sections: ["dashboard"],
  created_at: "2026-10-01T00:00:00Z",
  updated_at: "2026-10-01T00:00:00Z",
};
beforeEach(() => {
  vi.stubEnv("LOCAL_ADMIN_SESSION_SECRET", secret);
  state.token = signOfficerSession(row.id, 7, secret);
  state.secureToken = undefined;
  state.sets.length = 0;
  state.throwOnLookup = false;
  vi.clearAllMocks();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function backend(
  failure?: "http" | "network" | "json" | "schema" | "missing" | "inactive" | "epoch" | "revoke",
) {
  const calls: string[] = [];
  let epoch = 7;
  let version = 1;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      expect(url.origin).toBe("https://logout.invalid");
      calls.push(init?.method ?? "GET");
      if (failure === "http") return Response.json({}, { status: 503 });
      if (failure === "network") throw new Error("synthetic offline");
      if (failure === "json") return new Response("invalid JSON");
      if (failure === "schema") return Response.json([{}]);
      if (failure === "missing") return Response.json([]);
      if (init?.method === "POST") {
        if (failure === "revoke") return Response.json({}, { status: 503 });
        const body = JSON.parse(String(init.body));
        if (body.p_expected_version !== version) return Response.json([]);
        epoch = body.p_account.session_epoch;
        version += 1;
        return Response.json([{ ...row, ...body.p_account, version }]);
      }
      return Response.json([
        {
          ...row,
          version,
          active: failure !== "inactive",
          session_epoch: failure === "epoch" ? 8 : epoch,
        },
      ]);
    }),
  );
  return calls;
}

it.each(["http", "network", "json", "schema"] as const)(
  "clears cookies and reports partial signout after initial %s lookup failure",
  async (failure) => {
    const original = state.token;
    const calls = backend(failure);
    const { logout } = await import("../app/(site)/(public)/access/actions");
    await expect(logout()).rejects.toThrow("redirect:/access?signout=partial");
    expect(state.sets).toEqual(["fte-local-admin", "__Host-fte-local-admin"]);
    expect(calls).toEqual(["GET"]);
    expect(state.warn).toHaveBeenCalledWith("officer_logout_revoke_failed", { officerId: row.id });
    const { resolveOfficerSession } = await import("@/server/admin/admin-accounts");
    expect(state.token).toBeUndefined();
    expect(state.secureToken).toBeUndefined();
    expect(await resolveOfficerSession(original)).toBeNull();
    backend();
    expect(await resolveOfficerSession(original)).toMatchObject({ id: row.id, sessionEpoch: 7 });
  },
);
it.each(["missing", "inactive", "epoch"] as const)(
  "quietly clears a known-invalid %s account",
  async (failure) => {
    backend(failure);
    const { logout } = await import("../app/(site)/(public)/access/actions");
    await expect(logout()).rejects.toThrow("redirect:/");
    expect(state.warn).not.toHaveBeenCalled();
  },
);
it.each(["absent", "forged", "expired", "malformed", "ambiguous"])(
  "does not read or revoke for %s cookies",
  async (kind) => {
    const calls = backend("http");
    if (kind === "absent") state.token = undefined;
    if (kind === "forged") state.token = signOfficerSession(row.id, 7, "d".repeat(64));
    if (kind === "expired")
      state.token = signOfficerSession(row.id, 7, secret, Math.floor(Date.now() / 1000) - 3601);
    if (kind === "malformed") state.token = "invalid";
    if (kind === "ambiguous") state.secureToken = state.token;
    const { logout } = await import("../app/(site)/(public)/access/actions");
    await expect(logout()).rejects.toThrow("redirect:/");
    expect(calls).toEqual([]);
    expect(state.warn).not.toHaveBeenCalled();
  },
);
it("reports partial for failed revocation after a successful lookup", async () => {
  backend("revoke");
  const { logout } = await import("../app/(site)/(public)/access/actions");
  await expect(logout()).rejects.toThrow("redirect:/access?signout=partial");
});
it("confirms global revocation and rejects the old token afterwards", async () => {
  const original = state.token;
  backend();
  const { logout } = await import("../app/(site)/(public)/access/actions");
  await expect(logout()).rejects.toThrow("redirect:/");
  const { resolveOfficerSession } = await import("@/server/admin/admin-accounts");
  expect(state.token).toBeUndefined();
  expect(await resolveOfficerSession(original)).toBeNull();
  expect(state.warn).not.toHaveBeenCalled();
});

it("scopes live officer credentials and session lookups to the portal council", async () => {
  const { verifyOfficerCredentials, resolveOfficerSession } =
    await import("@/server/admin/admin-accounts");
  const password = "synthetic-officer-password";
  const local = { ...row, password_hash: await hashOfficerPassword(password) };
  const foreign = { ...local, id: "OFF-other", council_id: "other-council" };
  let rows = [foreign];
  const fetch = vi.fn(async (input: string) => {
    const { pathname, searchParams } = new URL(input);
    expect(pathname).toBe("/rest/v1/admin_accounts");
    // Model equality filters before the REST row limit, including shared email.
    return Response.json(
      rows
        .filter((account) =>
          (["id", "email", "council_id"] as const).every(
            (key) => !searchParams.has(key) || searchParams.get(key) === `eq.${account[key]}`,
          ),
        )
        .slice(0, 1),
    );
  });
  vi.stubGlobal("fetch", fetch);
  expect(await verifyOfficerCredentials(foreign.email, password)).toBeNull();
  rows = [foreign, local];
  expect(await verifyOfficerCredentials(local.email, password)).toMatchObject({ id: local.id });
  expect(await resolveOfficerSession(signOfficerSession(foreign.id, 7, secret))).toBeNull();
  expect(await resolveOfficerSession(state.token)).toMatchObject({ id: local.id });
  expect(fetch.mock.calls.map(([url]) => new URL(url).searchParams.get("council_id"))).toEqual(
    Array(4).fill("eq.fte-ssc"),
  );
});

it.each(["other-council", undefined])(
  "rejects account rows with council ownership %s even if returned by the backend",
  async (council_id) => {
    const { verifyOfficerCredentials, resolveOfficerSession, resolveOfficerLogoutSession } =
      await import("@/server/admin/admin-accounts");
    const password = "synthetic-officer-password";
    const account = { ...row, council_id, password_hash: await hashOfficerPassword(password) };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json([account])),
    );
    // A row outside the requested council is an unreliable lookup. Reject
    // access without counting this as a definitive password failure.
    expect(await verifyOfficerCredentials(account.email, password)).toBeUndefined();
    expect(await resolveOfficerLogoutSession(state.token)).toEqual({
      status: "unavailable",
      accountId: row.id,
    });
    expect(await resolveOfficerSession(state.token)).toBeNull();
  },
);

it("preserves Officer B session and cookies when stale Officer A calls bound logout(admA), including when DB is unavailable", async () => {
  const { deriveAdminAdmissionId } = await import("@/server/admin/admission");
  const tokenA = signOfficerSession("OFF-A", 1, secret);
  const admA = deriveAdminAdmissionId("officer", "OFF-A", tokenA, secret)!;
  const original = state.token!;
  const admB = deriveAdminAdmissionId("officer", row.id, original, secret)!;

  for (const failure of [undefined, "http"] as const) {
    state.sets.length = 0;
    state.warn.mockClear();
    const calls = backend(failure);
    const { logout } = await import("../app/(site)/(public)/access/actions");
    await expect(logout(admA)).rejects.toThrow("redirect:/");
    expect(calls).toEqual([]);
    expect(state.sets).toEqual([]);
    expect(state.warn).not.toHaveBeenCalled();

    // Malformed bound admissionId also fails closed without touching B.
    await expect(logout("not-a-valid-hex")).rejects.toThrow("redirect:/");
    expect(calls).toEqual([]);
    expect(state.sets).toEqual([]);
  }

  // Matching bound admissionId (Officer B) executes normal revocation + DAL2 S1 partial on DB outage.
  state.sets.length = 0;
  const outageCalls = backend("http");
  const { logout } = await import("../app/(site)/(public)/access/actions");
  await expect(logout(admB)).rejects.toThrow("redirect:/access?signout=partial");
  expect(outageCalls).toEqual(["GET"]);
  expect(state.sets).toEqual(["fte-local-admin", "__Host-fte-local-admin"]);

  expect(state.token).toBeUndefined();
  expect(state.secureToken).toBeUndefined();
  // The cleared cookie cannot authorize a retry, even with the old admission.
  state.sets.length = 0;
  const recovered = backend();
  const fd = new FormData();
  fd.set("admissionId", admB);
  await expect(logout(fd)).rejects.toThrow("redirect:/");
  expect(recovered).toEqual([]);
  expect(state.sets).toEqual([]);
  const { resolveOfficerSession } = await import("@/server/admin/admin-accounts");
  expect(await resolveOfficerSession(original)).toMatchObject({ id: row.id });

  // The old admission cannot revoke a fresh session for the same officer.
  state.token = signOfficerSession(row.id, 7, secret);
  const fresh = state.token;
  await expect(logout(fd)).rejects.toThrow("redirect:/");
  expect(state.token).toBe(fresh);
  expect(state.sets).toEqual([]);
  expect(recovered).toEqual(["GET"]);

  fd.set("admissionId", deriveAdminAdmissionId("officer", row.id, fresh, secret)!);
  await expect(logout(fd)).rejects.toThrow("redirect:/");
  expect(state.sets).toEqual(["fte-local-admin", "__Host-fte-local-admin"]);
  expect(state.token).toBeUndefined();
  expect(await resolveOfficerSession(original)).toBeNull();

  // Already signed out (no active cookie): bound logout redirects cleanly without revoking or clearing.
  state.sets.length = 0;
  const emptyCalls = backend("http");
  await expect(logout(admA)).rejects.toThrow("redirect:/");
  expect(emptyCalls).toEqual([]);
  expect(state.sets).toEqual([]);
});

it("clears cookies, warns, and reports partial sign-out when bound officer logout lookup throws unexpectedly", async () => {
  const { deriveAdminAdmissionId } = await import("@/server/admin/admission");
  const admB = deriveAdminAdmissionId("officer", row.id, state.token!, secret)!;
  state.throwOnLookup = true;
  const { logout } = await import("../app/(site)/(public)/access/actions");
  await expect(logout(admB)).rejects.toThrow("redirect:/access?signout=partial");
  expect(state.sets).toEqual(["fte-local-admin", "__Host-fte-local-admin"]);
  expect(state.warn).toHaveBeenCalledWith("officer_logout_revoke_failed", { officerId: row.id });
});

it.each([
  { id: "different-account" },
  { active: undefined },
  { active: "false" },
  { active: null },
  { session_epoch: undefined },
  { session_epoch: "1" },
  { session_epoch: 0 },
  { session_epoch: -1 },
  { session_epoch: 1.5 },
  { session_epoch: Number.MAX_SAFE_INTEGER + 1 },
])("treats an indeterminate officer lookup as unavailable (%#)", async (change) => {
  const accounts = await import("@/server/admin/admin-accounts");
  const { logout } = await import("../app/(site)/(public)/access/actions");
  const lookup = vi.fn(async () => Response.json([{ ...row, session_epoch: 1, ...change }]));
  vi.stubGlobal("fetch", lookup);
  state.token = signOfficerSession(row.id, 1, secret);
  expect(await accounts.resolveOfficerLogoutSession(state.token)).toEqual({
    status: "unavailable",
    accountId: row.id,
  });
  expect(await accounts.resolveOfficerSession(state.token)).toBeNull();
  expect(await accounts.loadOfficerAccount(row.id)).toBeNull();
  await expect(logout()).rejects.toThrow("redirect:/access?signout=partial");
  expect(lookup).toHaveBeenCalledTimes(4);
  expect(state.token).toBeUndefined();
  expect(state.warn).toHaveBeenCalledWith("officer_logout_revoke_failed", { officerId: row.id });
});

it.each([
  { id: "other" },
  { email: "another@example.invalid" },
  { officer_id: "different-profile" },
  { active: false },
  { active: 1 },
  { session_epoch: 7 },
  { session_epoch: undefined },
])(
  "reports partial sign-out if the save does not confirm the requested revocation (%#)",
  async (change) => {
    const { logout } = await import("../app/(site)/(public)/access/actions");
    const lookup = vi
      .fn()
      .mockResolvedValueOnce(Response.json([row]))
      .mockResolvedValueOnce(Response.json([{ ...row, version: 1 }]))
      .mockResolvedValueOnce(Response.json([{ ...row, version: 2, session_epoch: 8, ...change }]));
    vi.stubGlobal("fetch", lookup);
    await expect(logout()).rejects.toThrow("redirect:/access?signout=partial");
    expect(lookup).toHaveBeenCalledTimes(3);
    expect(state.token).toBeUndefined();
  },
);
