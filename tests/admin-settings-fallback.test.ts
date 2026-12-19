import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const pageSource = readFileSync(join(__dirname, "../app/(admin)/admin/settings/page.tsx"), "utf8");

describe("admin settings initial load", () => {
  it("loads settings and recent changes through the access-scoped admin reader", () => {
    // The scoped reader is what keeps a non-super settings editor out of the
    // super-only site_settings audit entries, so the page must read through it
    // rather than the unscoped adminReader.
    expect(pageSource).toContain("adminReader.for(access)");
    expect(pageSource).toContain("reader.getSiteSettings()");
    expect(pageSource).toContain(".listAudit(200)");
  });

  it("renders one settings form with the loaded values and filtered audit", () => {
    expect(pageSource).toContain("<SettingsClient");
    expect(pageSource).toContain("initial={initial}");
    expect(pageSource).toContain("recentChanges={auditResult ?? []}");
  });
});
