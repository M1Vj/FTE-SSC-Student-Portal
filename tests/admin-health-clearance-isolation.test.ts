import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  configured: false,
  any: false,
  loginLimit: 5,
  mode: "sandbox",
  reason: "no_supabase",
}));
vi.mock("@/domain/fixture", () => ({ FIXTURE_VERSION: "synthetic" }));
vi.mock("@/domain/supabase-board-repository", () => ({
  getSiteSettingsWithSource: async () => ({ source: "fixture" }),
}));
vi.mock("@/lib/supabase/env", () => ({
  getSupabaseEnv: () => null,
  getPublicDataMode: () => "fixture",
  hasAnySupabaseConfiguration: () => state.any,
  isSupabaseConfigured: () => state.configured,
}));
vi.mock("@/lib/auth/local-auth", () => ({ getLoginAttemptLimit: () => state.loginLimit }));
vi.mock("@/server/admin/get-store", () => ({
  getWriteCapability: () => ({ mode: state.mode, reason: state.reason }),
}));
import { GET } from "../app/api/health/route";
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  for (const key of Object.keys(process.env).filter((key) => key.startsWith("CLEARANCE_")))
    vi.stubEnv(key, "");
  Object.assign(state, {
    configured: false,
    any: false,
    loginLimit: 5,
    mode: "sandbox",
    reason: "no_supabase",
  });
});
afterEach(() => vi.unstubAllEnvs());
it("emits true for an unconfigured development fixture without changing liveness", async () => {
  const response = await GET();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect((await response.json()).e2eClearanceIsolated).toBe(true);
});
it.each([
  "SETUP_ENABLED",
  "SETUP_SCOPE",
  "RELEASE_ENABLED",
  "RELEASE_SCOPE",
  "OPERATOR_DATABASE_URL",
  "OFFICER_DATABASE_URL",
  "DATABASE_CA",
  "FUTURE_OPTION",
])("rejects presence of CLEARANCE_%s without leaking values", async (suffix) => {
  const key = `CLEARANCE_${suffix}`;
  vi.stubEnv(key, "synthetic-sensitive-marker");
  const response = await GET();
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.e2eClearanceIsolated).toBe(false);
  expect(JSON.stringify(body)).not.toContain("synthetic-sensitive-marker");
  expect(JSON.stringify(body)).not.toContain(key);
});
it.each(["false", " "])("fails closed for nonempty disabled-looking value %s", async (value) => {
  vi.stubEnv("CLEARANCE_SETUP_ENABLED", value);
  expect((await (await GET()).json()).e2eClearanceIsolated).toBe(false);
});
it("allows explicitly empty clearance settings", async () => {
  vi.stubEnv("CLEARANCE_OPERATOR_DATABASE_URL", "");
  expect((await (await GET()).json()).e2eClearanceIsolated).toBe(true);
});
it("omits signal in production", async () => {
  vi.stubEnv("NODE_ENV", "production");
  expect(await (await GET()).json()).not.toHaveProperty("e2eClearanceIsolated");
});
it("omits signal for partial external configuration", async () => {
  state.any = true;
  expect(await (await GET()).json()).not.toHaveProperty("e2eClearanceIsolated");
});

it.each(["live", "unavailable"])("omits signal for non-sandbox mode %s", async (mode) => {
  state.mode = mode;
  expect(await (await GET()).json()).not.toHaveProperty("e2eClearanceIsolated");
});
it("omits signal for a different sandbox reason", async () => {
  state.reason = "no_service_role";
  expect(await (await GET()).json()).not.toHaveProperty("e2eClearanceIsolated");
});
it("omits signal below the supported login limit", async () => {
  state.loginLimit = 4;
  expect(await (await GET()).json()).not.toHaveProperty("e2eClearanceIsolated");
});
