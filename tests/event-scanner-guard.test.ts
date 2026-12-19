import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertMatchingScannerAdmission,
  scannerActor,
} from "@/server/event-attendance/scanner-guard";

const { requireSection } = vi.hoisted(() => ({ requireSection: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/permissions", () => ({ requireAdminSection: requireSection }));
const origin = "https://board.example.invalid";
const ADM_A = "a".repeat(64);
const ADM_B = "b".repeat(64);
function request(from = origin, extraHeaders: Record<string, string> = {}) {
  return new Request(`${origin}/api/admin/event-attendance/scanner`, {
    method: "POST",
    headers: { origin: from, host: "board.example.invalid", ...extraHeaders },
  });
}

afterEach(() => vi.unstubAllEnvs());

describe("scanner mutation authorization", () => {
  it.each([
    { accountId: "primary:synthetic-admin", isSuperAdmin: true },
    { accountId: "officer:synthetic-officer", isSuperAdmin: false },
  ])("accepts the serving origin for $accountId without an env account", async (access) => {
    vi.stubEnv("NODE_ENV", "production");
    requireSection.mockResolvedValue(access);
    await expect(scannerActor(request())).resolves.toBe(access.accountId);
    expect(requireSection).toHaveBeenCalledWith("event-attendance");
    await expect(scannerActor(request("https://elsewhere.example.invalid"))).rejects.toThrow(
      "This request origin is not allowed.",
    );
  });

  it("enforces X-Admin-Admission matching when present while preserving omitted-header callers", async () => {
    vi.stubEnv("NODE_ENV", "production");
    requireSection.mockResolvedValue({
      accountId: "officer:synthetic-officer",
      admissionId: ADM_B,
      isSuperAdmin: false,
    });

    // Positive control: matching 64-hex admissionId succeeds.
    await expect(scannerActor(request(origin, { "X-Admin-Admission": ADM_B }))).resolves.toBe(
      "officer:synthetic-officer",
    );

    // Mismatched, malformed, empty, or uppercase header fails closed.
    for (const bad of [ADM_A, "", "   ", "not-hex", "B".repeat(64)]) {
      await expect(scannerActor(request(origin, { "X-Admin-Admission": bad }))).rejects.toThrow(
        "Session revoked.",
      );
    }

    // Missing current admissionId fails closed whenever header is present.
    requireSection.mockResolvedValue({
      accountId: "officer:synthetic-officer",
      admissionId: null,
      isSuperAdmin: false,
    });
    await expect(scannerActor(request(origin, { "X-Admin-Admission": ADM_B }))).rejects.toThrow(
      "Session revoked.",
    );
    expect(() =>
      assertMatchingScannerAdmission(request(origin, { "X-Admin-Admission": ADM_B }), {
        admissionId: undefined,
      }),
    ).toThrow("Session revoked.");
    // Omitted header remains allowed for legacy callers.
    expect(() =>
      assertMatchingScannerAdmission(request(origin), { admissionId: null }),
    ).not.toThrow();
  });
});
