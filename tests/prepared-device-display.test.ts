import { afterEach, expect, it, vi } from "vitest";
import { preparedDeviceDisplay } from "@/server/event-attendance/prepared-device-display";
import type { AdminAccess } from "@/server/admin/permissions";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ accounts: vi.fn(), officers: vi.fn() }));
vi.mock("@/server/admin/admin-accounts", () => ({ listAdminAccounts: mocks.accounts }));
vi.mock("@/server/admin/get-store", () => ({
  getAdminStore: () => ({ listOfficers: mocks.officers }),
}));
afterEach(() => vi.resetAllMocks());
it("projects officer display names and falls back without leaking account details", async () => {
  const access: AdminAccess = {
    accountId: "env:synthetic",
    displayName: "Council admin",
    email: "",
    sections: ["event-attendance"],
    isSuperAdmin: true,
  };
  const base = { eventId: "event", deviceId: "device", preparedAt: "2026-10-25T00:00:00Z" };
  mocks.accounts.mockResolvedValue([
    { id: "account", officerId: "profile", email: "private@example.invalid" },
  ]);
  mocks.officers.mockResolvedValue([{ id: "profile", name: "Synthetic Officer" }]);
  const result = await preparedDeviceDisplay(
    ["env:synthetic", "officer:account", "officer:missing"].map((actor) => ({ ...base, actor })),
    access,
  );
  expect(result.map((row) => row.officerName)).toEqual([
    "Council admin",
    "Synthetic Officer",
    "Unknown officer",
  ]);
  expect(JSON.stringify(result)).not.toContain("private@example.invalid");
  mocks.accounts.mockRejectedValue(new Error("synthetic outage"));
  expect(
    (await preparedDeviceDisplay([{ ...base, actor: "officer:account" }], access))[0]!.officerName,
  ).toBe("Unknown officer");
});
