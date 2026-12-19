import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * KIT3 v3 token contrast contract (ART §2 + §8), measured against the
 * SHIPPED stylesheets — not constants written next to the assertions.
 *
 * The test parses custom properties out of src/design-system/tokens.css,
 * styles/reference-fidelity.css and styles/admin-kit.css in cascade order,
 * resolves var() chains across those files plus color-mix()/rgb(), and
 * asserts the contrast floors on the resolved values. Any token that cannot
 * be resolved (rename, typo, unhandled function) throws, so the test FAILS
 * instead of silently passing on stale literals.
 *
 * The live computed-style probe in tests/e2e/admin-kit.spec.ts re-verifies
 * the same pairs in a real browser (including translucent/oklab blends).
 */

const FILES = [
  "src/design-system/tokens.css",
  "styles/reference-fidelity.css",
  "styles/admin-kit.css",
] as const;

type Theme = "light" | "dark";

function collectVars(css: string): { light: Map<string, string>; dark: Map<string, string> } {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const light = new Map<string, string>();
  const dark = new Map<string, string>();
  function walk(block: string, darkCtx: boolean): void {
    let i = 0;
    while (i < block.length) {
      const open = block.indexOf("{", i);
      if (open < 0) break;
      const selector = block.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < block.length && depth > 0) {
        if (block[j] === "{") depth++;
        else if (block[j] === "}") depth--;
        j++;
      }
      const body = block.slice(open + 1, j - 1);
      const isDark =
        darkCtx || selector.includes('data-theme="dark"') || selector.includes("data-theme='dark");
      if (selector.startsWith("@")) {
        walk(body, isDark);
      } else {
        for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
          (isDark ? dark : light).set(m[1]!, m[2]!.trim());
        }
      }
      i = j;
    }
  }
  walk(clean, false);
  return { light, dark };
}

const lightVars = new Map<string, string>();
const darkVars = new Map<string, string>();
for (const file of FILES) {
  const { light, dark } = collectVars(readFileSync(file, "utf8"));
  for (const [k, v] of light) lightVars.set(k, v);
  for (const [k, v] of dark) darkVars.set(k, v);
}
// Dark inherits every light value it does not override (the real cascade).
for (const [k, v] of lightVars) {
  if (!darkVars.has(k)) darkVars.set(k, v);
}

function varsFor(theme: Theme): Map<string, string> {
  return theme === "light" ? lightVars : darkVars;
}

function srgbToOklab([r, g, b]: [number, number, number]): [number, number, number] {
  const toLinear = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const rl = toLinear(r);
  const gl = toLinear(g);
  const bl = toLinear(b);
  const l = 0.4122214708 * rl + 0.5363325363 * gl + 0.0514459929 * bl;
  const m = 0.2119034982 * rl + 0.6806995451 * gl + 0.1073969566 * bl;
  const s = 0.0883024619 * rl + 0.2817188376 * gl + 0.6299787005 * bl;
  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);
  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ];
}

function oklabToSrgb([L, a, b]: [number, number, number]): [number, number, number] {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const toSrgb = (v: number) => {
    const c = Math.min(
      1,
      Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055),
    );
    return Math.round(c * 255);
  };
  return [
    toSrgb(0.9794606523 * l - 0.0253508104 * m + 0.0457622851 * s),
    toSrgb(-1.0509787195 * l + 1.9773471222 * m + 0.0735815219 * s),
    toSrgb(0.0642601068 * l - 0.2850155768 * m + 1.2207651097 * s),
  ];
}

function splitTopLevel(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of value) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if ((ch === "," || ch === " ") && depth === 0) {
      if (current !== "") parts.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  if (current !== "") parts.push(current);
  return parts.filter((p) => p !== ",");
}

type Rgba = { rgb: [number, number, number]; alpha: number };

/** Resolve one token to an sRGB color, following the shipped var() chain. */
function resolveColor(name: string, theme: Theme, seen: string[] = []): Rgba {
  if (seen.includes(name))
    throw new Error(`Circular token reference: ${[...seen, name].join(" -> ")}`);
  const raw = varsFor(theme).get(name);
  if (raw === undefined)
    throw new Error(`Token ${name} is missing from the shipped CSS (${theme})`);
  let value = raw;
  for (let i = 0; i < 25; i++) {
    const m = /var\(\s*(--[\w-]+)\s*(,\s*(.+))?\)/.exec(value);
    if (!m) break;
    const inner = resolveColor(m[1]!, theme, [...seen, name]);
    const replacement = rgbaToCss(inner);
    value = value.slice(0, m.index) + replacement + value.slice(m.index + m[0].length);
  }
  if (value.includes("var(")) throw new Error(`Cannot resolve ${name} (${theme}): ${value}`);
  return parseColor(value.trim(), theme, `${name} (${theme})`);
}

function rgbaToCss(c: Rgba): string {
  return c.alpha >= 1
    ? `rgb(${c.rgb[0]} ${c.rgb[1]} ${c.rgb[2]})`
    : `rgb(${c.rgb[0]} ${c.rgb[1]} ${c.rgb[2]} / ${c.alpha})`;
}

function parseColor(value: string, theme: Theme, what: string): Rgba {
  const hex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(value);
  if (hex) {
    const h = hex[1]!;
    const full =
      h.length === 3
        ? h
            .split("")
            .map((c) => c + c)
            .join("")
        : h;
    return {
      rgb: [
        parseInt(full.slice(0, 2), 16),
        parseInt(full.slice(2, 4), 16),
        parseInt(full.slice(4, 6), 16),
      ],
      alpha: 1,
    };
  }
  const rgb = /^rgba?\(\s*([^)]+)\)$/.exec(value);
  if (rgb) {
    const parts = splitTopLevel(rgb[1]!).map((p) => p.replace(/,$/, ""));
    const alphaPart = parts.find((p) => p.startsWith("/"));
    const nums = parts.filter((p) => !p.startsWith("/")).map(Number);
    if (nums.length < 3 || nums.some((n) => !Number.isFinite(n))) {
      throw new Error(`Cannot parse color ${what}: ${value}`);
    }
    return {
      rgb: [nums[0]!, nums[1]!, nums[2]!],
      alpha: alphaPart ? Number(alphaPart.slice(1)) : nums[3] !== undefined ? nums[3]! : 1,
    };
  }
  const mix = /^color-mix\(\s*in oklab\s*,\s*(.+)\)$/.exec(value);
  if (mix) {
    const stops = splitTopLevel(mix[1]!);
    if (stops.length < 2) throw new Error(`Cannot parse color-mix ${what}: ${value}`);
    const first = /^(.+?)\s+([\d.]+)%$/.exec(stops[0]!.trim());
    const aColor = first ? first[1]!.trim() : stops[0]!.trim();
    const aPct = first ? Number(first[2]) / 100 : 0.5;
    const bColor = stops[1]!.trim().replace(/\s+[\d.]+%$/, "");
    const a = parseColor(aColor, theme, what);
    const b = parseColor(bColor, theme, what);
    if (a.alpha < 1 || b.alpha < 1) {
      throw new Error(`Translucent color-mix stop in ${what}: ${value}`);
    }
    const mixed = srgbToOklab(a.rgb).map(
      (v, i) => v * aPct + (srgbToOklab(b.rgb)[i] as number) * (1 - aPct),
    ) as [number, number, number];
    return { rgb: oklabToSrgb(mixed), alpha: 1 };
  }
  if (value === "transparent") return { rgb: [0, 0, 0], alpha: 0 };
  throw new Error(`Cannot parse color ${what}: ${value}`);
}

function flatten(fg: Rgba, bgHex: [number, number, number]): [number, number, number] {
  if (fg.alpha >= 1) return fg.rgb;
  return [
    Math.round(fg.rgb[0] * fg.alpha + bgHex[0] * (1 - fg.alpha)),
    Math.round(fg.rgb[1] * fg.alpha + bgHex[1] * (1 - fg.alpha)),
    Math.round(fg.rgb[2] * fg.alpha + bgHex[2] * (1 - fg.alpha)),
  ];
}

function luminance([r, g, b]: [number, number, number]): number {
  const conv = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * conv(r) + 0.7152 * conv(g) + 0.0722 * conv(b);
}

function ratioOf(fg: Rgba, bg: Rgba): number {
  const bgFlat = flatten(bg, [255, 255, 255]);
  const fgFlat = flatten(fg, bgFlat);
  const [hi, lo] = [luminance(fgFlat), luminance(bgFlat)].sort((x, y) => y - x);
  return ((hi as number) + 0.05) / ((lo as number) + 0.05);
}

function tokenRatio(fg: string, bg: string, theme: Theme): number {
  return ratioOf(resolveColor(fg, theme), resolveColor(bg, theme));
}

const TEXT_PAIRS: Array<[string, string]> = [
  ["--adm-ink", "--adm-bg"],
  ["--adm-ink", "--adm-surface"],
  ["--adm-ink-2", "--adm-bg"],
  ["--adm-ink-2", "--adm-surface"],
  ["--adm-ink-muted", "--adm-bg"],
  ["--adm-ink-muted", "--adm-surface"],
  ["--adm-primary-ink", "--adm-primary"],
  ["--adm-link", "--adm-surface"],
];

const CHIP_PAIRS: Array<[string, [string, string]]> = [
  ["neutral", ["--adm-ink-2", "--adm-info-bg"]],
  ["success", ["--adm-success", "--adm-success-bg"]],
  ["warning", ["--adm-warning", "--adm-warning-bg"]],
  ["danger", ["--adm-danger", "--adm-danger-bg"]],
  ["info", ["--adm-link", "--adm-info-bg"]],
  ["muted", ["--adm-ink-muted", "--adm-surface-sunken"]],
];

const UI_PAIRS: Array<[string, [string, string]]> = [
  ["control boundary", ["--adm-control-border", "--adm-surface"]],
  ["track", ["--adm-track", "--adm-surface"]],
  ["warning dot", ["--adm-warning-dot", "--adm-surface"]],
  ["focus ring", ["--adm-focus", "--adm-surface"]],
  ["danger button text", ["--adm-danger-ink", "--adm-danger"]],
];

describe.each(["light", "dark"] as const)("%s shipped tokens", (theme) => {
  it.each(TEXT_PAIRS)("%s on %s reaches 4.5:1", (fg, bg) => {
    const ratio = tokenRatio(fg, bg, theme);
    expect(
      ratio,
      `${theme} ${fg} on ${bg} resolves then measures ${ratio.toFixed(2)}`,
    ).toBeGreaterThanOrEqual(4.5);
  });

  it.each(CHIP_PAIRS)("StatusChip %s tone reaches 4.5:1", (_tone, [fg, bg]) => {
    const ratio = tokenRatio(fg, bg, theme);
    expect(
      ratio,
      `${theme} chip resolves then measures ${ratio.toFixed(2)}`,
    ).toBeGreaterThanOrEqual(4.5);
  });

  it.each(UI_PAIRS)("%s holds the 3:1 UI floor", (_label, [fg, bg]) => {
    const ratio = tokenRatio(fg, bg, theme);
    expect(ratio, `${theme} resolves then measures ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(3);
  });

  it("fails loudly when a token disappears from the shipped CSS", () => {
    expect(() => resolveColor("--adm-no-such-token", theme)).toThrow(
      /missing from the shipped CSS/,
    );
  });
});
