import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const referenceShellCss = readFileSync(
  resolve(process.cwd(), "src/design-system/reference-shell.css"),
  "utf8",
);

function extractBlock(source: string, marker: string): string {
  const markerIndex = source.indexOf(marker);
  if (markerIndex < 0) return "";

  const openBrace = source.indexOf("{", markerIndex);
  if (openBrace < 0) return "";

  let depth = 0;
  for (let index = openBrace; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(openBrace + 1, index);
  }

  return "";
}

describe("public header reduced motion", () => {
  it("preserves horizontal centering while disabling header transitions", () => {
    const headerSelector = ".reference-shell .public-site-header:not(.public-navigation-fallback)";
    const reducedMotionBlock = extractBlock(
      referenceShellCss,
      "@media (prefers-reduced-motion: reduce)",
    );
    const transformResetRules = [...reducedMotionBlock.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , declarations]) => /transform:\s*none\s*!important/.test(declarations))
      .flatMap(([, selectors]) => selectors.split(",").map((selector) => selector.trim()));

    expect(referenceShellCss).toMatch(
      /\.reference-shell \.public-site-header\s*\{[^}]*left:\s*50%;[^}]*transform:\s*translateX\(-50%\);/s,
    );
    expect(transformResetRules).not.toContain(headerSelector);
    expect(reducedMotionBlock).toMatch(
      /\.reference-shell \.public-site-header:not\(\.public-navigation-fallback\)\s*\{\s*transition:\s*none\s*!important;/,
    );
  });
});
