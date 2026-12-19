import { afterEach, describe, expect, it, vi } from "vitest";

const { saveAdminSettingsAction } = vi.hoisted(() => ({
  saveAdminSettingsAction: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("../src/server/admin/actions/admin-settings", () => ({ saveAdminSettingsAction }));

import { setCorrectionsForE2EAction } from "../src/server/admin/actions/e2e-corrections";

const supabaseVariables = [
  "SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
];

function useDevelopmentSandbox() {
  vi.stubEnv("FTE_DATA_MODE", "sandbox");
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("LOCAL_AUTH_E2E_LOGIN_LIMIT", "200");
  for (const name of supabaseVariables) vi.stubEnv(name, "");
}

function formData(allowCorrections = true, reason = "INFRA test helper enables corrections") {
  const data = new FormData();
  data.set("allowCorrections", String(allowCorrections));
  data.set("reason", reason);
  return data;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("sandbox-only corrections test action", () => {
  it("refuses production even if a sandbox mode and e2e limit are forged", async () => {
    useDevelopmentSandbox();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("LOCAL_ADMIN_MODE", "sandbox");

    const result = await setCorrectionsForE2EAction(formData());

    expect(result.ok).toBe(false);
    expect(saveAdminSettingsAction).not.toHaveBeenCalled();
  });

  it("refuses Supabase configuration even if the caller forges sandbox mode", async () => {
    useDevelopmentSandbox();
    vi.stubEnv("LOCAL_ADMIN_MODE", "sandbox");
    vi.stubEnv("SUPABASE_URL", "https://board.example.supabase.co");
    vi.stubEnv("SUPABASE_ANON_KEY", "public-test-key");

    const result = await setCorrectionsForE2EAction(formData());

    expect(result.ok).toBe(false);
    expect(saveAdminSettingsAction).not.toHaveBeenCalled();
  });

  it("refuses partial Supabase configuration", async () => {
    useDevelopmentSandbox();
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "placeholder-test-key");

    const result = await setCorrectionsForE2EAction(formData());

    expect(result.ok).toBe(false);
    expect(saveAdminSettingsAction).not.toHaveBeenCalled();
  });

  it("refuses a missing or invalid reason", async () => {
    useDevelopmentSandbox();
    const result = await setCorrectionsForE2EAction(formData(true, "short"));

    expect(result.ok).toBe(false);
    expect(saveAdminSettingsAction).not.toHaveBeenCalled();
  });

  it("forwards the validated setting and reason to the existing guarded settings action", async () => {
    useDevelopmentSandbox();
    saveAdminSettingsAction.mockResolvedValue({
      ok: true,
      mode: "sandbox",
      data: { allowCorrections: true },
    });

    const result = await setCorrectionsForE2EAction(formData());

    expect(result.ok).toBe(true);
    expect(saveAdminSettingsAction).toHaveBeenCalledOnce();
    const submitted = saveAdminSettingsAction.mock.calls[0]?.[1] as FormData;
    expect(submitted.get("allowCorrections")).toBe("true");
    expect(submitted.get("reason")).toBe("INFRA test helper enables corrections");
  });
});
