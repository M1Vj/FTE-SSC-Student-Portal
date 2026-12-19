import { afterEach, describe, expect, it, vi } from "vitest";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";

async function getContentSecurityPolicy(environment: "development" | "production") {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", environment);

  const { default: config } = await import("../next.config");
  const headers = await config.headers?.();
  const contentSecurityPolicy = headers
    ?.flatMap(({ headers: routeHeaders }) => routeHeaders)
    .find(({ key }) => key === "Content-Security-Policy")?.value;

  if (!contentSecurityPolicy) {
    throw new Error("Content-Security-Policy header is missing");
  }

  return contentSecurityPolicy;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("Content-Security-Policy header", () => {
  it.each(["development", "production"] as const)(
    "scopes payment blob images and scanner blob workers in %s",
    async (environment) => {
      vi.resetModules();
      vi.stubEnv("NODE_ENV", environment);
      const { default: config } = await import("../next.config");
      const rules = (await config.headers?.()) ?? [];
      const effectiveCsp = (path: string) => {
        let result = "";
        for (const rule of rules) {
          if (!getPathMatch(rule.source)(path)) continue;
          for (const header of rule.headers) {
            if (header.key.toLowerCase() === "content-security-policy") result = header.value;
          }
        }
        expect(result).not.toBe("");
        return result;
      };
      for (const path of ["/admin/payments", "/admin/payments/", "/admin/payments/example/proof"]) {
        expect(effectiveCsp(path)).toContain("img-src 'self' blob:");
      }
      for (const path of [
        "/",
        "/pay",
        "/pay/status",
        "/pay/receipt/example",
        "/finances",
        "/admin",
        "/admin/",
        "/admin/settings",
        "/admin/attendance",
        "/admin/payments-other",
        "/access/login",
        "/api/payments",
        "/fonts/inter.woff2",
      ]) {
        expect(effectiveCsp(path)).not.toContain("blob:");
      }
      const scannerCsp = effectiveCsp("/admin/event-attendance/example/scan");
      expect(scannerCsp).toContain("worker-src 'self' blob:");
      expect(scannerCsp).not.toContain("img-src 'self' blob:");
      // Both features need blob URLs, scoped to their distinct private use cases.
      const blobRules = rules.filter((rule) =>
        rule.headers.some((header) => header.value.includes("blob:")),
      );
      expect(blobRules.map((rule) => rule.source).sort()).toEqual([
        "/admin/event-attendance/:code/scan",
        "/admin/payments/:path*",
      ]);
    },
  );

  it("permits eval only in development while keeping production unchanged", async () => {
    const developmentCsp = await getContentSecurityPolicy("development");
    const productionCsp = await getContentSecurityPolicy("production");
    const productionScriptSource = "script-src 'self' 'unsafe-inline';";

    expect(productionCsp).toContain(productionScriptSource);
    expect(productionCsp).not.toContain("'unsafe-eval'");
    expect(developmentCsp).toBe(
      productionCsp.replace(
        productionScriptSource,
        "script-src 'self' 'unsafe-inline' 'unsafe-eval';",
      ),
    );
  });
});
