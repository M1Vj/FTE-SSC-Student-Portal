import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("owner term visibility decision of 2026-10-04", () => {
  it("keeps the older Second Semester published on fresh seed and seed replay", () => {
    const seed = readFileSync("supabase/seed-demo.sql", "utf8");
    const row = seed.split("\n").find((line) => line.trim().startsWith("('TERM-2025-2026-SECOND'"));
    expect(row).toMatch(/::date,\s*'published',/);
    const convergence = seed.match(
      /update public\.academic_terms\s+set ([\s\S]*?)where id = 'TERM-2025-2026-SECOND'/,
    )?.[1];
    expect(convergence).toContain("publication_status = 'published'");
  });
  it("deliberately expects two anon-visible terms to keep switching demonstrable", () => {
    const assertions = readFileSync("supabase/assert-seed-demo.sql", "utf8");
    const count = assertions
      .split("\n")
      .find((line) => line.includes("expect_count('academic_terms'"));
    expect(count).toMatch(/expect_count\('academic_terms',\s*2,/);
  });
});
