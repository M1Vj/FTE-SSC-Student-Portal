import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Guards v3-ART §8 and lesson 14 for the PROJ page stylesheets: layout only,
// tokens only, spacing strictly on the 4px scale.
const FILES = ["styles/admin-page-projects.css", "styles/admin-page-project-editor.css"] as const;

const SCALE = new Set([0, 4, 8, 12, 16, 20, 24, 32, 40]);

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function parseDeclarations(
  css: string,
  file: string,
): { file: string; prop: string; value: string }[] {
  return Array.from(
    stripComments(css).matchAll(/(?:^|[;{}])\s*([\w-]+)\s*:\s*([^;{}]+)/g),
    (match) => ({ file, prop: match[1].toLowerCase(), value: match[2].trim() }),
  );
}

function declarations(): { file: string; prop: string; value: string }[] {
  const out: { file: string; prop: string; value: string }[] = [];
  for (const file of FILES) {
    out.push(...parseDeclarations(readFileSync(file, "utf8"), file));
  }
  return out;
}

describe("PROJ page CSS invariants", () => {
  it("checks the first declaration and declarations nested in media queries", () => {
    expect(
      parseDeclarations(
        ".a {color: red; gap: 3px} @media (width < 768px) {.b {padding: 2px}}",
        "fixture",
      ),
    ).toEqual([
      { file: "fixture", prop: "color", value: "red" },
      { file: "fixture", prop: "gap", value: "3px" },
      { file: "fixture", prop: "padding", value: "2px" },
    ]);
  });

  it("uses no colour, shadow or radius literals", () => {
    const bad = declarations().filter(({ value }) =>
      /(#[0-9a-fA-F]{3,8}\b|rgba?\s*\(|hsla?\s*\(|\b(?:white|black|silver|red|blue|green|gray|grey)\b)/.test(
        value,
      ),
    );
    expect(bad, JSON.stringify(bad.slice(0, 5))).toEqual([]);
  });

  it("keeps every radius on a token", () => {
    const bad = declarations().filter(
      ({ prop, value }) =>
        prop.includes("radius") && !/^(var\(--adm-[a-z-]+\)|inherit)$/.test(value),
    );
    expect(bad, JSON.stringify(bad.slice(0, 5))).toEqual([]);
  });

  it("keeps spacing (gap/margin/padding) on the 4px scale", () => {
    const spacing = (prop: string) =>
      prop === "gap" ||
      prop.startsWith("gap-") ||
      prop === "margin" ||
      prop.startsWith("margin-") ||
      prop === "padding" ||
      prop.startsWith("padding-");
    const bad: { file: string; prop: string; value: string }[] = [];
    for (const { file, prop, value } of declarations()) {
      if (!spacing(prop)) continue;
      for (const match of value.matchAll(/(-?\d+(?:\.\d+)?)px/g)) {
        if (!SCALE.has(Number(match[1]))) bad.push({ file, prop, value });
      }
    }
    expect(bad, JSON.stringify(bad.slice(0, 5))).toEqual([]);
  });
});
