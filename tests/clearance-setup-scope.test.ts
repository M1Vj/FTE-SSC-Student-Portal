import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("../src/server/clearance/operator-runtime", () => ({
  createOperatorClearanceRuntime: vi.fn(() => ({ handle: vi.fn() })),
}));
vi.mock("../src/server/clearance/runtime", () => ({
  createOfficerClearanceRuntime: vi.fn(() => ({ handle: vi.fn() })),
}));
import * as installed from "../src/server/clearance/installed-runtime";
const scope = { termId: "actual-term", termLabel: "Actual term", templateId: "unapproved-draft" };
afterEach(() => vi.unstubAllEnvs());
it("opens separately enabled setup before any approved desk revision exists", () => {
  vi.stubEnv("CLEARANCE_SETUP_ENABLED", "true");
  vi.stubEnv("CLEARANCE_SETUP_SCOPE", JSON.stringify(scope));
  vi.stubEnv("CLEARANCE_OPERATOR_DATABASE_URL", "postgres://synthetic-operator");
  vi.stubEnv("CLEARANCE_RELEASE_ENABLED", "");
  expect(installed.operatorRuntime()).not.toBeNull();
  expect(installed.clearanceReleaseAvailable()).toBe(false);
  expect(installed.officerRuntime()).toBeNull();
});
it.each([
  null,
  {},
  { ...scope, termId: "" },
  { ...scope, templateId: " draft" },
  { ...scope, termLabel: "bad\nlabel" },
  { ...scope, templateRevision: 1 },
  { ...scope, role: "finance" },
])("rejects malformed or desk-authority setup scope %j", (input) => {
  vi.stubEnv("CLEARANCE_SETUP_ENABLED", "true");
  vi.stubEnv("CLEARANCE_SETUP_SCOPE", JSON.stringify(input));
  expect(installed.clearanceSetupAvailable()).toBe(false);
  expect(installed.operatorRuntime()).toBeNull();
});
it("does not open setup merely because the officer desk is enabled", () => {
  vi.stubEnv("CLEARANCE_SETUP_ENABLED", "");
  vi.stubEnv("CLEARANCE_SETUP_SCOPE", JSON.stringify(scope));
  vi.stubEnv("CLEARANCE_RELEASE_ENABLED", "true");
  vi.stubEnv(
    "CLEARANCE_RELEASE_SCOPE",
    JSON.stringify({ ...scope, templateLabel: "Approved", templateRevision: 1, role: null }),
  );
  expect(installed.clearanceReleaseAvailable()).toBe(true);
  expect(installed.operatorRuntime()).toBeNull();
});
