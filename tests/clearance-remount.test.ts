import { describe, expect, it } from "vitest";
import { matchesRestoredClearanceScope } from "../src/domain/clearance-remount";
import type { ClearanceCase } from "../src/domain/clearance-workspace";
const before: ClearanceCase = {
  id: "case-1",
  revision: 2,
  studentId: "DEMO",
  name: "Synthetic student",
  program: "BS",
  year: "2",
  authorizedRole: "finance",
  evaluation: {
    scope: { studentId: "DEMO", termId: "term", templateId: "template", templateRevision: 1 },
    requirements: [],
    eligibleForSignoff: true,
    cleared: false,
    evaluationToken: "token",
    missingSignoffRoles: ["finance"],
    staleSignoffRoles: [],
  },
};
describe("remount projection identity and monotonicity", () => {
  it("accepts fresh same-scope projection at both known and observed versions", () => {
    expect(matchesRestoredClearanceScope(before, { ...before, revision: 3 }, 3)).toBe(true);
  });
  it.each([0, 1, 2, 2.5, NaN, Infinity])(
    "rejects projection %s older than fence observation",
    (revision) => {
      expect(matchesRestoredClearanceScope(before, { ...before, revision }, 3)).toBe(false);
    },
  );
  it.each(["id", "studentId"] as const)("rejects changed %s", (field) => {
    expect(matchesRestoredClearanceScope(before, { ...before, [field]: "other" }, 2)).toBe(false);
  });
  it.each(["studentId", "termId", "templateId", "templateRevision"] as const)(
    "rejects changed scope %s",
    (field) => {
      const after = structuredClone(before);
      Object.assign(after.evaluation.scope, {
        [field]: field === "templateRevision" ? 2 : "other",
      });
      expect(matchesRestoredClearanceScope(before, after, 2)).toBe(false);
    },
  );
  it("does not reuse an earlier projection after confirmed progress", () => {
    expect(matchesRestoredClearanceScope({ ...before, revision: 4 }, before, 2)).toBe(false);
  });
});
