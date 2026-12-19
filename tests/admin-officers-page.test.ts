import { describe, expect, it } from "vitest";
import { initials, officerEmptyState } from "@/components/admin/officers/officers-helpers";

describe("admin officers page states", () => {
  it("distinguishes an empty directory from a filter with no matches", () => {
    expect(officerEmptyState(0, 0)).toBe("empty");
    expect(officerEmptyState(18, 0)).toBe("no-match");
    expect(officerEmptyState(18, 10)).toBeNull();
  });

  it("uses safe initials for empty, long, and Unicode names", () => {
    expect(initials("")).toBe("?");
    expect(initials("  Ari   Calder ")).toBe("AC");
    expect(initials("界".repeat(80))).toBe("界");
    expect(initials("🌸 Ngữ")).toBe("🌸N");
  });
});
