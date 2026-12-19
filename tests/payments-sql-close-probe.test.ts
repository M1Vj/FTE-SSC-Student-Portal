import { expect, it } from "vitest";
import { probeClosedPayable } from "../scripts/payments-sql-close-probe.mjs";

// Rehearsal-oracle tests only. These do not execute PostgreSQL.
const state = () => ({
  config: { status: "closed", closedOutAt: "2026-10-01T00:00:00Z" },
  version: 3,
  auditCount: 3,
});
it("accepts a close-out refusal with unchanged configuration/version/audit", async () => {
  await probeClosedPayable({
    snapshot: async () => state(),
    reopen: async () => {
      throw new Error("collection closed: audited submission corrections only");
    },
  });
});
it("rejects a missing guard or an unrelated SQL error", async () => {
  for (const reopen of [
    async () => {},
    async () => {
      throw new Error("stale payable");
    },
  ])
    await expect(probeClosedPayable({ snapshot: async () => state(), reopen })).rejects.toThrow();
});
it.each(["config", "version", "auditCount"] as const)(
  "rejects a refused reopen that changes %s",
  async (key) => {
    const current = state();
    await expect(
      probeClosedPayable({
        snapshot: async () => structuredClone(current),
        reopen: async () => {
          if (key === "config") current.config.status = "open";
          else current[key]++;
          throw new Error("collection closed");
        },
      }),
    ).rejects.toThrow("configuration/version/audit");
  },
);
