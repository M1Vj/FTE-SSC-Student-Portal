import { describe, expect, it } from "vitest";
import config from "../next.config";
describe("scanner-only camera and worker policy", () => {
  it("keeps separate nonoverlapping global and scanner rules with one header of each type", async () => {
    const rules = await config.headers!();
    const global = rules.find((r) => r.source === "/((?!admin/event-attendance/[^/]+/scan$).*)")!;
    const scanner = rules.find((r) => r.source === "/admin/event-attendance/:code/scan")!;
    expect(global).toBeDefined();
    expect(scanner).toBeDefined();
    for (const rule of [global, scanner])
      for (const name of ["Permissions-Policy", "Content-Security-Policy"])
        expect(rule.headers.filter((h) => h.key === name)).toHaveLength(1);
    expect(global.headers.find((h) => h.key === "Permissions-Policy")!.value).toBe(
      "camera=(), microphone=(), geolocation=()",
    );
    expect(global.headers.find((h) => h.key === "Content-Security-Policy")!.value).not.toContain(
      "worker-src",
    );
    expect(scanner.headers.find((h) => h.key === "Permissions-Policy")!.value).toBe(
      "camera=(self), microphone=(), geolocation=()",
    );
    expect(scanner.headers.find((h) => h.key === "Content-Security-Policy")!.value).toContain(
      "worker-src 'self' blob:",
    );
  });
});
