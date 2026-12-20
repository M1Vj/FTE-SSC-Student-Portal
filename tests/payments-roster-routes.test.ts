import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("../src/server/admin/primary-accounts", () => ({
  resolvePrimaryAccounts: async () => [{ username: "officer", email: "admin@example.invalid" }],
}));
const auth = vi.hoisted(() => ({
  actor: { actor: "admin@example.invalid" } as { actor: string } | null,
  officer: null as { email: string; sections: string[] } | null,
}));
vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("../src/server/admin/actor", () => ({ getAdminActor: async () => auth.actor }));
vi.mock("../src/server/admin/admin-accounts", () => ({
  resolveOfficerSession: async () => auth.officer,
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
const metadata = (params: Record<string, string> = {}) =>
  GET(
    request(
      `/api/admin/payments/upgrade?${new URLSearchParams({ payableId: id, export: "metadata", ...params })}`,
    ),
  );
beforeEach(async () => {
  auth.actor = { actor: "admin@example.invalid" };
  auth.officer = null;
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

describe("Program & year report metadata export", () => {
  it("Scenario: Given the filtered group dialog, When the metadata export is used, Then it names the exact population and is an attachment", async () => {
    const response = await metadata({ program: "BSEd", year: "2", query: "bsed · 2" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store, private");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="council-program-report-metadata.json"',
    );
    expect(await response.json()).toEqual({
      payableId: id,
      termId: null,
      populationBasis: "expected-payer-roster-plus-additional-submitters",
      expectedPayerRosterCount: 2,
      includedSectionCount: 1,
      includedExpectedPayerCount: 1,
      includedObservedSubmittersOutsideRosterCount: 0,
    });
    const { lines } = await csv({ program: "BSEd", year: "2", query: "bsed · 2" });
    expect(lines.slice(1).every((l) => l.split(",")[0] === '"BSEd"')).toBe(true);
    expect(lines.some((l) => l.includes("'S-2"))).toBe(true);
    expect(lines.some((l) => l.includes("'S-1"))).toBe(false);
  });

  it("Scenario: Given a filter that matches no group, When the report is read, Then counts are zero and the roster stays intact", async () => {
    expect(await (await metadata({ query: "No matching group" })).json()).toEqual({
      payableId: id,
      termId: null,
      populationBasis: "expected-payer-roster-plus-additional-submitters",
      expectedPayerRosterCount: 2,
      includedSectionCount: 0,
      includedExpectedPayerCount: 0,
      includedObservedSubmittersOutsideRosterCount: 0,
    });
    const legacy = await GET(
      request(`/api/admin/payments/upgrade?${new URLSearchParams({ payableId: id })}`),
    );
    expect(legacy.status).toBe(200);
    const body = await legacy.json();
    expect(body.report.rosterCount).toBe(2);
    expect(body.report.withoutRoster).toBe(false);
    expect(body.report.students.map((s: { studentId: string }) => s.studentId)).toEqual([
      "S-1",
      "S-2",
    ]);
    expect((await csv({ query: "No matching group" })).lines).toHaveLength(1);
  });

  it("Scenario: Given an emptied roster, When the metadata export is used, Then the report is observed-only with zero counts", async () => {
    const cleared = await POST(
      request("/api/admin/payments/upgrade", {
        action: "roster",
        payableId: id,
        version: 2,
        roster: [],
      }),
    );
    expect(cleared.status).toBe(200);
    expect(await (await metadata()).json()).toEqual({
      payableId: id,
      termId: null,
      populationBasis: "observed-submitters-only",
      expectedPayerRosterCount: 0,
      includedSectionCount: 0,
      includedExpectedPayerCount: 0,
      includedObservedSubmittersOutsideRosterCount: 0,
    });
    expect((await csv({})).lines).toHaveLength(1);
  });

  it("Scenario: Given no sign-in, a Finances-only officer, a Payments officer and an oversized query, Then access and the filter limit hold", async () => {
    auth.actor = null;
    auth.officer = null;
    expect((await metadata()).status).toBe(401);
    auth.officer = { email: "finances@example.invalid", sections: ["finances"] };
    expect((await metadata()).status).toBe(403);
    auth.officer = { email: "payments@example.invalid", sections: ["payments"] };
    expect((await metadata()).status).toBe(200);
    auth.officer = null;
    auth.actor = { actor: "admin@example.invalid" };
    expect((await metadata({ query: "x".repeat(201) })).status).toBe(400);
  });
});
