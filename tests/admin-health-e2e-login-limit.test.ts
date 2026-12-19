import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../src/domain/supabase-board-repository", () => ({
  getSiteSettingsWithSource: vi.fn(async () => ({ source: "fixture" })),
}));

import { GET } from "../app/api/health/route";

const supabaseVariables = [
  "SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
];

function useNoSupabase() {
  for (const name of supabaseVariables) vi.stubEnv(name, "");
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("health e2e login-limit disclosure", () => {
  it("reports the effective e2e limit only in the development sandbox", async () => {
    useNoSupabase();
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("LOCAL_AUTH_E2E_LOGIN_LIMIT", "200");

    const response = await GET();
    const body = await response.json();

    expect(body.adminMode).toBe("sandbox");
    expect(body.adminWriteReason).toBe("no_supabase");
    expect(body.e2eLoginLimit).toBe(200);
  });

  it("reports the default limit in the development sandbox before the e2e override is applied", async () => {
    useNoSupabase();
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("LOCAL_AUTH_E2E_LOGIN_LIMIT", "");

    const response = await GET();
    const body = await response.json();

    expect(body.e2eLoginLimit).toBe(5);
  });

  it("does not expose the e2e limit in production", async () => {
    useNoSupabase();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("LOCAL_AUTH_E2E_LOGIN_LIMIT", "200");

    const response = await GET();
    const body = await response.json();

    expect(Object.hasOwn(body, "e2eLoginLimit")).toBe(false);
  });

  it("does not expose the e2e limit when a forged sandbox mode coexists with Supabase config", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("LOCAL_AUTH_E2E_LOGIN_LIMIT", "200");
    vi.stubEnv("LOCAL_ADMIN_MODE", "sandbox");
    vi.stubEnv("SUPABASE_URL", "https://board.example.supabase.co");
    vi.stubEnv("SUPABASE_ANON_KEY", "public-test-key");

    const response = await GET();
    const body = await response.json();

    expect(body.supabaseConfigured).toBe(true);
    expect(body.adminMode).toBe("sandbox");
    expect(body.adminWriteReason).toBe("no_service_role");
    expect(Object.hasOwn(body, "e2eLoginLimit")).toBe(false);
  });

  it("does not report sandbox health metadata for a partial Supabase configuration", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("LOCAL_AUTH_E2E_LOGIN_LIMIT", "200");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "placeholder-test-key");

    const response = await GET();
    const body = await response.json();

    expect(body.supabaseConfigured).toBe(false);
    expect(body.adminMode).toBe("sandbox");
    expect(body.adminWriteReason).toBe("no_supabase");
    expect(Object.hasOwn(body, "e2eLoginLimit")).toBe(false);
  });
});
