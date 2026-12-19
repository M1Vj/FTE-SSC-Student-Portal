import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("../src/server/admin/primary-accounts", () => ({
  resolvePrimaryAccounts: async () => [{ username: "officer", email: "admin@example.invalid" }],
}));
const auth = vi.hoisted(() => ({ actor: { actor: "admin@example.invalid" } }));
vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("../src/server/admin/actor", () => ({ getAdminActor: async () => auth.actor }));
vi.mock("../src/server/admin/admin-accounts", () => ({
  resolveOfficerSession: async () => null,
  readOfficerSessionCookie: async () => null,
}));
vi.mock("../src/lib/auth/local-auth", () => ({
  trustedClientThrottleKey: () => "direct",
  consumeWriteAttempt: () => true,
  readAdminAccounts: () => [{ username: "officer", email: "admin@example.invalid" }],
  allowedRequestOriginForAccount: (_a: unknown, origin: string) =>
    origin === "http://localhost:3002",
}));
vi.mock("../src/lib/supabase/env", () => ({
  getSupabaseEnv: () => null,
  hasAnySupabaseConfiguration: () => false,
}));
vi.mock("../src/lib/supabase/service-role", () => ({ readServiceRoleKey: () => null }));
import { GET, POST } from "../app/api/admin/payments/upgrade/route";
import { paymentFixtures } from "../src/domain/payments-fixture";
import { NOT_ON_ROSTER, reportGroupKey } from "../src/domain/payments-up1";

const origin = "http://localhost:3002",
  id = paymentFixtures()[0].id;
const request = (path: string, body?: unknown) =>
  new Request(origin + path, {
    method: body ? "POST" : "GET",
    headers: { origin, host: "localhost:3002", "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
const csv = async (params: Record<string, string>) => {
  const response = await GET(
    request(
      `/api/admin/payments/upgrade?${new URLSearchParams({ payableId: id, export: "csv", ...params })}`,
    ),
  );
  return {
    status: response.status,
    lines: (await response.text()).replace(/^\uFEFF/, "").split("\r\n"),
  };
};
beforeEach(async () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("SETTINGS_ENCRYPTION_KEY", "11".repeat(32));
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", origin);
  delete (globalThis as Record<string, unknown>).__ftePaymentsSandbox;
  delete (globalThis as Record<string, unknown>).__ftePaymentRates;
  const imported = await POST(
    request("/api/admin/payments/upgrade", {
      action: "roster",
      payableId: id,
      version: 1,
      roster: "Student ID,Name,Program,Year\nS-1,Ana,BSIT,3\nS-2,Ben,BSEd,2",
    }),
  );
  expect(imported.status).toBe(200);
});

describe("Program & year CSV export carries the view (M-2)", () => {
  it("Scenario: Given the BSIT · 3 dialog, When Download this group (CSV) is used, Then only BSIT · 3 is in the file", async () => {
    const group = reportGroupKey({ program: "BSIT", year: "3" });
    const { status, lines } = await csv({ group });
    expect(status).toBe(200);
    expect(lines.slice(1).every((l) => l.split(",")[0] === '"BSIT"')).toBe(true);
    expect(lines.some((l) => l.includes("'S-1"))).toBe(true);
    expect(lines.some((l) => l.includes("'S-2"))).toBe(false);
  });

  it("Scenario: Given a page search and filters, When the page CSV is used, Then only matching groups are exported", async () => {
    expect((await csv({ query: "bsed · 2" })).lines.slice(1).map((l) => l.split(",")[0])).toEqual([
      '"BSEd"',
      '"BSEd"',
    ]);
    expect((await csv({ program: "BSIT", year: "4" })).lines).toHaveLength(1);
    expect((await csv({})).lines).toHaveLength(5);
    expect((await csv({ group: NOT_ON_ROSTER })).lines).toHaveLength(1);
  });

  it("Scenario: Given an oversized filter value, Then the export is refused", async () => {
    expect((await csv({ query: "x".repeat(201) })).status).toBe(400);
  });
});
