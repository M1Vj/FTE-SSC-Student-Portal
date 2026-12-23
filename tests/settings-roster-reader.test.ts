import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/env", () => ({
  getSupabaseEnv: () => ({ url: "https://synthetic.invalid", anonKey: "TEST-ANON" }),
}));
vi.mock("@/lib/supabase/service-role", () => ({ readServiceRoleKey: () => "TEST-SERVICE" }));
vi.mock("@/server/admin/data-mode", () => ({ isExplicitSandbox: () => false }));
vi.mock("@/server/clearance/installed-runtime", () => ({
  clearanceSetupScope: () => ({ termId: "term" }),
}));
import { readSettingsRoster } from "@/server/admin/settings-roster-reader";

const fetcher = vi.fn();
const row = { studentId: "23-1-90001", name: "Synthetic One", program: "BSIT", year: "2" };
const respond = (...rows: unknown[]) =>
  fetcher.mockResolvedValue(Response.json({ count: rows.length, updatedAt: null, rows }));
beforeEach(() => {
  fetcher.mockReset();
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => vi.unstubAllGlobals());

it("reads program and year, and nothing else the function might return", async () => {
  respond({ ...row, extra: "ignored" });
  expect((await readSettingsRoster("live", 10)).rows).toEqual([row]);
});

it("treats fields an older function does not return as blank", async () => {
  respond({ studentId: row.studentId, name: row.name });
  expect((await readSettingsRoster("live", 10)).rows).toEqual([{ ...row, program: "", year: "" }]);
});

it("accepts the longest program and year the roster allows", async () => {
  const longest = { ...row, program: "P".repeat(80), year: "Y".repeat(24) };
  respond(longest);
  expect((await readSettingsRoster("live", 10)).rows).toEqual([longest]);
});

it.each([
  { program: "P".repeat(81) },
  { year: "Y".repeat(25) },
  { program: "BS\tIT" },
  { year: "2\u200b" },
  { program: " BSIT" },
  { program: null },
  { year: 2 },
  { name: "" },
])("rejects an unsafe row %j", async (change) => {
  respond({ ...row, ...change });
  await expect(readSettingsRoster("live", 10)).rejects.toThrow("Invalid Settings roster row.");
});
