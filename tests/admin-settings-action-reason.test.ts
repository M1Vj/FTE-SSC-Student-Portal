import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  saveAdminSettings: vi.fn(),
  revalidateAfterAdminChange: vi.fn(),
  guardMutation: vi.fn(),
  requireSuperAdmin: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/revalidate", () => ({
  revalidateAfterAdminChange: mocks.revalidateAfterAdminChange,
}));
vi.mock("@/server/admin/get-store", () => ({
  getAdminStore: () => ({ saveAdminSettings: mocks.saveAdminSettings }),
}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: mocks.guardMutation }));
vi.mock("@/server/admin/permissions", () => ({ requireSuperAdmin: mocks.requireSuperAdmin }));

import { saveAdminSettingsAction } from "../src/server/admin/actions/admin-settings";

function settingsForm(allowCorrections: string, reason?: string) {
  const form = new FormData();
  form.set("allowCorrections", allowCorrections);
  if (reason !== undefined) form.set("reason", reason);
  return form;
}

afterEach(() => {
  vi.resetAllMocks();
});

describe("admin corrections setting audit reason", () => {
  it("validates and forwards a supplied reason through the guarded store write", async () => {
    mocks.guardMutation.mockResolvedValue({
      ok: true,
      mode: "sandbox",
      data: { actor: "admin@example.invalid", requestId: "infra-request" },
    });
    mocks.saveAdminSettings.mockResolvedValue({
      ok: true,
      mode: "sandbox",
      data: { allowCorrections: true },
    });

    const result = await saveAdminSettingsAction(
      null,
      settingsForm("true", "INFRA e2e helper setting change"),
    );

    expect(result.ok).toBe(true);
    expect(mocks.guardMutation).toHaveBeenCalledWith("admin-settings");
    expect(mocks.saveAdminSettings).toHaveBeenCalledWith(
      { allowCorrections: true },
      {
        actor: "admin@example.invalid",
        requestId: "infra-request",
        reason: "INFRA e2e helper setting change",
      },
    );
    expect(mocks.revalidateAfterAdminChange).toHaveBeenCalledWith("settings");
  });

  it("rejects an invalid supplied reason before the guarded write", async () => {
    const result = await saveAdminSettingsAction(null, settingsForm("true", "short"));

    expect(result.ok).toBe(false);
    expect(mocks.guardMutation).not.toHaveBeenCalled();
    expect(mocks.saveAdminSettings).not.toHaveBeenCalled();
  });
});
