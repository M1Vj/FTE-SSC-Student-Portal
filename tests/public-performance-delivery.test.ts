import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("public performance delivery", () => {
  it("keeps the unchanged Latin variable faces and their extended glyphs", () => {
    const css = read("styles/globals.css");
    for (const family of ["inter", "plus-jakarta-sans"]) {
      for (const subset of ["latin", "latin-ext"]) {
        const file = `${family}-${subset}-wght-normal.woff2`;
        const hash = (path: string) =>
          createHash("sha256").update(readFileSync(path)).digest("hex");
        expect(hash(`public/fonts/${file}`)).toBe(
          hash(`node_modules/@fontsource-variable/${family}/files/${file}`),
        );
        expect(css).toContain(`/fonts/${file}`);
      }
    }
    expect(css.match(/font-display: swap/g)).toHaveLength(4);
    expect(css).toContain("size-adjust: 105.75%");
    expect(css).toContain("ascent-override: 98.16%");
    expect(css).toContain("descent-override: 20.99%");
    expect(read("app/layout.tsx").match(/rel="preload"/g)).toHaveLength(1);
    expect(read("app/layout.tsx")).toContain("/fonts/plus-jakarta-sans-latin-wght-normal.woff2");
  });

  it("preserves root style inheritance for public, admin and not-found routes", () => {
    expect(read("app/layout.tsx")).toContain('import "../styles/public-experience.css"');
    expect(read("app/layout.tsx")).toContain('import "../src/design-system/stories.css"');
    expect(read("app/(public)/layout.tsx")).not.toContain('import "../../styles/');
    expect(read("next.config.ts")).not.toContain("cssChunking:");
  });

  it("never lets caches store admin, access or API responses", async () => {
    const { default: nextConfig } = await import("../next.config");
    const rules = (await nextConfig.headers?.()) ?? [];
    for (const source of ["/admin/:path*", "/access/:path*", "/api/:path*"]) {
      expect(rules.find((rule) => rule.source === source)?.headers).toContainEqual({
        key: "Cache-Control",
        value: "private, no-store",
      });
    }
  });

  it("serves the self-hosted fonts with a long immutable cache lifetime", async () => {
    const { default: nextConfig } = await import("../next.config");
    const rules = (await nextConfig.headers?.()) ?? [];
    const fonts = rules.find((rule) => rule.source === "/fonts/:file*.woff2");
    expect(fonts?.headers).toContainEqual({
      key: "Cache-Control",
      value: "public, max-age=31536000, immutable",
    });
  });
});
