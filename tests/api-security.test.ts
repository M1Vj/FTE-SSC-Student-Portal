import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { readBoundedJson } from "../src/lib/auth/api-input";

describe("admin API input boundary", () => {
  it("accepts bounded JSON and rejects malformed or oversized bodies", async () => {
    expect(
      await readBoundedJson(
        new Request("http://localhost", { method: "PUT", body: '{"ok":true}' }),
      ),
    ).toEqual({ ok: true });
    await expect(
      readBoundedJson(new Request("http://localhost", { method: "PUT", body: "{" })),
    ).rejects.toThrow();
    await expect(
      readBoundedJson(
        new Request("http://localhost", { method: "PUT", body: "x".repeat(1024) }),
        64,
      ),
    ).rejects.toThrow("invalid_payload");
  });

  it("keeps service-role references out of client modules", () => {
    const roots = ["app", "src"];
    const visit = (directory: string): string[] =>
      readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        return entry.isDirectory() ? visit(path) : /\.[cm]?[jt]sx?$/.test(entry.name) ? [path] : [];
      });
    for (const path of roots.flatMap(visit)) {
      const source = readFileSync(path, "utf8");
      if (!/^\s*["']use client["'];?/u.test(source)) continue;
      expect(source, path).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
      expect(source, path).not.toContain("@/lib/supabase/service-role");
    }
    const bundleRoots = [".next/static", ".next/e2e/static"];
    for (const root of bundleRoots) {
      let files: string[] = [];
      try {
        files = visit(root);
      } catch {
        continue;
      }
      for (const path of files) {
        const source = readFileSync(path, "utf8");
        expect(source, path).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
      }
    }
  });
});
