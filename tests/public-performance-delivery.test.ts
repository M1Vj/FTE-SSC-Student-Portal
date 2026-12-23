import { readFileSync, readdirSync } from "node:fs";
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

  const sheets = (path: string) =>
    [...read(path).matchAll(/^import "(?:\.\.\/)+([^"]+\.css)";$/gm)].map((match) => match[1]);

  it("gives every route the shared styles and only public routes the public sheets", () => {
    expect(sheets("app/layout.tsx")).toEqual([
      "styles/globals.css",
      "src/design-system/tokens.css",
      "styles/root-shared.css",
    ]);
    const shared = read("styles/root-shared.css");
    for (const rule of [
      "--public-ink: var(--ds-ink-strong);",
      "--ds-brand-royal: #061847;",
      "dialog::backdrop {",
      ".fte-brand-mark {",
      "@keyframes brand-mark-rise {",
      ".public-loader .public-loader-caption {",
    ]) {
      expect(shared).toContain(rule);
    }
    expect(read("next.config.ts")).not.toContain("cssChunking:");
  });

  it("keeps the public sheets in cascade order, ahead of component styles", () => {
    expect(sheets("app/(site)/public-styles.ts")).toEqual([
      "src/design-system/motion.css",
      "styles/public-experience.css",
      "styles/public-project-motion.css",
      "src/design-system/components.css",
      "src/design-system/patterns.css",
      "src/design-system/events.css",
      "src/design-system/stories-base.css",
      "src/design-system/reference-shell.css",
      "styles/reference-fidelity.css",
      "styles/reference-officers-base.css",
      "styles/reference-hero-handoff.css",
      "styles/responsive-layout-fixes.css",
      "styles/public-section-system.css",
      "styles/public-showcase.css",
      "styles/public-dialogs.css",
      "styles/event-hero-card.css",
      "styles/public-polish.css",
      "styles/public-footer.css",
      "styles/public-mobile-memory.css",
      "styles/public-design-polish.css",
    ]);
    expect(read("app/(site)/layout.tsx")).toMatch(/^import "\.\/public-styles";\n/);
    expect(read("app/not-found.tsx")).toMatch(/^import "\.\/\(site\)\/public-styles";\n/);
    // A second layout importing them would load a late copy that overrides page styles.
    const importers = readdirSync("app", { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".tsx"))
      .filter((file) => read(`app/${file}`).includes('/public-styles"'));
    expect(importers.sort()).toEqual(["(site)/layout.tsx", "not-found.tsx"]);
    expect(read("app/(site)/(public)/page.tsx")).toMatch(
      /^import "\.\.\/\.\.\/\.\.\/styles\/reference-officers\.css";\n/,
    );
    expect(sheets("app/(site)/(public-details)/projects/[slug]/page.tsx")).toEqual([
      "src/design-system/stories.css",
      "styles/reference-projects.css",
    ]);
    expect(sheets("app/(site)/pay/layout.tsx")).toEqual([
      "styles/payments.css",
      "styles/payments-student.css",
    ]);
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
