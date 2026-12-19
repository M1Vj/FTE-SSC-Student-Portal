import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("../src/server/clearance/operator-runtime", () => ({
  createOperatorClearanceRuntime: vi.fn(() => ({ handle: vi.fn() })),
}));
vi.mock("../src/server/clearance/runtime", () => ({
  createOfficerClearanceRuntime: vi.fn(() => ({ handle: vi.fn() })),
}));
import {
  clearanceReleaseAvailable,
  operatorRuntime,
  officerRuntime,
} from "../src/server/clearance/installed-runtime";
const deskScope = {
  termId: "term",
  termLabel: "Term",
  templateId: "template",
  templateLabel: "Template",
  templateRevision: 1,
};
const scope = { ...deskScope, role: null };
afterEach(() => vi.unstubAllEnvs());
it("stays closed without explicit release even when credentials exist", () => {
  vi.stubEnv("CLEARANCE_RELEASE_ENABLED", "");
  vi.stubEnv("CLEARANCE_RELEASE_SCOPE", JSON.stringify(scope));
  vi.stubEnv("CLEARANCE_OPERATOR_DATABASE_URL", "postgres://example");
  expect(clearanceReleaseAvailable()).toBe(false);
  expect(operatorRuntime()).toBe(null);
  expect(officerRuntime()).toBe(null);
});
it.each([
  null,
  {},
  { ...scope, role: "" },
  { ...scope, role: " finance" },
  { ...scope, role: "finance " },
  { ...scope, role: "finance\n" },
  { ...scope, role: "fin\u200bance" },
  { ...scope, role: "x".repeat(201) },
  { ...scope, role: 1 },
  { ...scope, role: false },
  { ...scope, role: [] },
  { ...scope, role: {} },
  { ...scope, templateRevision: 0 },
  { ...scope, extra: true },
])("rejects invalid server scope %j", (input) => {
  vi.stubEnv("CLEARANCE_RELEASE_ENABLED", "true");
  vi.stubEnv("CLEARANCE_RELEASE_SCOPE", JSON.stringify(input));
  expect(clearanceReleaseAvailable()).toBe(false);
});
it("requires separate operator and officer connections without fallback", () => {
  vi.stubEnv("CLEARANCE_RELEASE_ENABLED", "true");
  vi.stubEnv("CLEARANCE_RELEASE_SCOPE", JSON.stringify(scope));
  vi.stubEnv("CLEARANCE_OPERATOR_DATABASE_URL", "");
  vi.stubEnv("CLEARANCE_OFFICER_DATABASE_URL", "");
  expect(clearanceReleaseAvailable()).toBe(true);
  expect(operatorRuntime()).toBe(null);
  expect(officerRuntime()).toBe(null);
});

it.each([null, "finance", "Student Affairs", "x".repeat(200)])(
  "accepts a legacy release scope with role %j",
  (role) => {
    vi.stubEnv("CLEARANCE_RELEASE_ENABLED", "true");
    vi.stubEnv("CLEARANCE_RELEASE_SCOPE", JSON.stringify({ ...scope, role }));
    expect(clearanceReleaseAvailable()).toBe(true);
  },
);
it("accepts the old release flag only with its original null role shape", () => {
  vi.stubEnv("CLEARANCE_RELEASE_ENABLED", "true");
  vi.stubEnv("CLEARANCE_RELEASE_SCOPE", JSON.stringify({ ...scope, officeSelection: true }));
  expect(clearanceReleaseAvailable()).toBe(true);
  for (const input of [
    { ...scope, officeSelection: false },
    { ...scope, officeSelection: "true" },
    { ...scope, role: "finance", officeSelection: true },
  ]) {
    vi.stubEnv("CLEARANCE_RELEASE_SCOPE", JSON.stringify(input));
    expect(clearanceReleaseAvailable()).toBe(false);
  }
});
it("discards the old release role and keeps operator and desk connections separate", async () => {
  vi.resetModules();
  vi.stubEnv("CLEARANCE_RELEASE_ENABLED", "true");
  vi.stubEnv("CLEARANCE_RELEASE_SCOPE", JSON.stringify({ ...scope, role: "Student Affairs" }));
  vi.stubEnv("CLEARANCE_SETUP_ENABLED", "true");
  const setupScope = {
    termId: scope.termId,
    termLabel: scope.termLabel,
    templateId: scope.templateId,
  };
  vi.stubEnv("CLEARANCE_SETUP_SCOPE", JSON.stringify(setupScope));
  vi.stubEnv("CLEARANCE_OPERATOR_DATABASE_URL", "postgres://synthetic-operator");
  vi.stubEnv("CLEARANCE_OFFICER_DATABASE_URL", "postgres://synthetic-officer");
  const installed = await import("../src/server/clearance/installed-runtime");
  const operator = await import("../src/server/clearance/operator-runtime");
  const officer = await import("../src/server/clearance/runtime");
  expect(installed.operatorRuntime()).not.toBeNull();
  expect(installed.officerRuntime()).not.toBeNull();
  expect(operator.createOperatorClearanceRuntime).toHaveBeenCalledWith(
    expect.objectContaining({
      connectionString: "postgres://synthetic-operator",
      scope: setupScope,
    }),
  );
  expect(officer.createOfficerClearanceRuntime).toHaveBeenCalledWith(
    expect.objectContaining({
      connectionString: "postgres://synthetic-officer",
      scope: deskScope,
    }),
  );
});

it("accepts the release scope with no role or selection flag", () => {
  vi.stubEnv("CLEARANCE_RELEASE_ENABLED", "true");
  vi.stubEnv("CLEARANCE_RELEASE_SCOPE", JSON.stringify(deskScope));
  expect(clearanceReleaseAvailable()).toBe(true);
});
