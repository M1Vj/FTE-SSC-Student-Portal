import { describe, expect, it } from "vitest";
import { describeAuditEntry } from "@/server/admin/history";
import type { AuditEntry } from "@/server/admin/store";
function entry(before: unknown, after: unknown): AuditEntry {
  return {
    id: "term-audit",
    occurredAt: "2026-10-04T00:00:00.000Z",
    actor: "test",
    action: "academic_terms.update",
    entityType: "academic_terms",
    entityId: "TERM-TEST",
    before,
    after,
    requestId: "history-test",
    reason: "Completed term review",
  };
}
describe("live term audit descriptions", () => {
  it.each([
    ["draft", "published", "Published"],
    ["published", "archived", "Archived"],
    ["archived", "published", "Restored"],
  ])("describes %s → %s as %s from the atomic row-trigger snapshots", (before, after, label) => {
    expect(
      describeAuditEntry(
        "term",
        entry({ publication_status: before }, { publication_status: after }),
      )?.label,
    ).toBe(label);
  });
  it("names both ends of a current-pointer switch", () => {
    for (const before of [true, false])
      expect(
        describeAuditEntry("term", entry({ is_current: before }, { is_current: !before }))?.label,
      ).toBe("Current term changed");
  });
});
