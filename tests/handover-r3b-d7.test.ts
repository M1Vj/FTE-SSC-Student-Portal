import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  resolve(process.cwd(), "src/components/admin/clearance/clearance-workspace.tsx"),
  "utf8",
);

describe("clearance recovery guidance", () => {
  it("keeps one live fence announcement and a non-live per-case hint", () => {
    expect(source.match(/<p role="status" className="clearance-desk__banner">/g)).toHaveLength(1);
    expect(source).toContain("selected && mustRefresh");
    expect(source).toContain("This student needs a status check before a new decision.");
  });

  it("retains the per-case recovery lock", () => {
    expect(source).toContain(
      "const mustRefresh = uncertainIds.has(selectedId) || blockedCaseIds.includes(selectedId);",
    );
    expect(source).toContain("onRecoveryBlockedChange?.(recoveryBlocked);");
  });
});
