import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ list: vi.fn(), env: vi.fn(), configured: vi.fn(), key: vi.fn() }));
vi.mock("../src/server/admin/get-store", () => ({ getAdminStore: () => ({ listTerms: h.list }) }));
vi.mock("../src/lib/supabase/env", () => ({
  getSupabaseEnv: h.env,
  hasAnySupabaseConfiguration: h.configured,
}));
vi.mock("../src/lib/supabase/service-role", () => ({ readServiceRoleKey: h.key }));
import {
  listPayableClearanceTerms,
  optionalPayableClearanceTerms,
} from "../src/server/payments/clearance-terms";
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  h.list
    .mockReset()
    .mockResolvedValue([
      { id: "actual-exact-term", semester: "Second Semester", academicYear: "2026-2027" },
    ]);
  h.env.mockReset().mockReturnValue({ url: "https://synthetic.invalid", anonKey: "TEST" });
  h.key.mockReset().mockReturnValue("TEST-SERVICE");
  h.configured.mockReset().mockReturnValue(true);
});
afterEach(() => vi.unstubAllEnvs());
it("uses exact authoritative IDs and labels without inferring a default", async () => {
  expect(await listPayableClearanceTerms()).toEqual([
    { id: "actual-exact-term", label: "Second Semester AY 2026-2027" },
  ]);
});
it("keeps optional mapping unavailable if authoritative terms fail", async () => {
  h.list.mockRejectedValue(new Error("Unavailable"));
  expect(await optionalPayableClearanceTerms()).toBeNull();
});
it.each(["production", "development"])(
  "does not expose sandbox terms under partial %s configuration",
  async (environment) => {
    vi.stubEnv("NODE_ENV", environment);
    h.key.mockReturnValue(null);
    expect(await optionalPayableClearanceTerms()).toBeNull();
    expect(h.list).not.toHaveBeenCalled();
  },
);
it("only allows synthetic terms in an explicitly unconfigured development sandbox", async () => {
  vi.stubEnv("NODE_ENV", "development");
  h.env.mockReturnValue(null);
  h.key.mockReturnValue(null);
  h.configured.mockReturnValue(false);
  expect(await optionalPayableClearanceTerms()).toHaveLength(1);
});
