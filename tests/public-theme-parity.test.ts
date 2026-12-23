import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

const layout = read("app/layout.tsx");
const provider = read("src/components/public/theme-provider.tsx");
const script = read("src/components/public/theme-script.ts");
const toggle = read("src/components/public/theme-toggle.tsx");
const shell = read("src/components/public/public-shell.tsx");
const tokens = read("src/design-system/tokens.css");
const globals = read("styles/globals.css");
const experience = read("styles/public-experience.css");
const loading = read("src/components/public/route-pending-overlay.tsx");
const errorPage = read("app/(site)/(public)/error.tsx");
const documents = read("src/components/public/documents-library.tsx");
const officers = read("src/components/public/officer-directory.tsx");

function luminance(hex: string): number {
  const channels = hex
    .replace("#", "")
    .match(/../g)!
    .map((part) => {
      const value = parseInt(part, 16) / 255;
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(foreground: string, background: string): number {
  const light = Math.max(luminance(foreground), luminance(background));
  const dark = Math.min(luminance(foreground), luminance(background));
  return (light + 0.05) / (dark + 0.05);
}

describe("public theme provider contract (hand-rolled, no new deps)", () => {
  it("layout suppresses hydration warnings and injects the no-flash theme script", () => {
    expect(layout).toContain("suppressHydrationWarning");
    expect(layout).toContain("fte-ssc-theme-no-flash");
    expect(layout).toContain("publicThemeNoFlashScript");
    expect(layout).toContain("PublicThemeProvider");
    expect(provider).toContain("PUBLIC_THEME_STORAGE_KEY");
    expect(script).toContain("fte-ssc-theme");
    expect(script).toContain("document.documentElement.dataset.theme");
    expect(script).toContain("prefers-color-scheme: dark");
  });

  it("keeps the no-flash script server-safe (single source of truth)", () => {
    expect(script).not.toContain("use client");
    expect(script).toContain("publicThemeNoFlashScript");
    expect(layout).toContain("@/components/public/theme-script");
    expect(layout).not.toContain(
      'publicThemeNoFlashScript } from "@/components/public/theme-provider"',
    );
  });

  it("provider supports light, dark, and system with persisted choice", () => {
    expect(provider).toContain('"light"');
    expect(provider).toContain('"dark"');
    expect(provider).toContain('"system"');
    expect(provider).toContain("localStorage");
    expect(provider).toContain("colorScheme");
    expect(provider).toContain("addEventListener");
  });

  it("layout declares color-scheme and per-scheme theme colors", () => {
    expect(layout).toContain('colorScheme: "light dark"');
    expect(layout).toContain("(prefers-color-scheme: dark)");
    expect(layout).toContain("#0a1729");
  });

  it("layout loads the Jakarta display face behind the hero token", () => {
    expect(layout).toContain("Plus_Jakarta_Sans");
    expect(layout).toContain("--font-jakarta");
  });
});

describe("theme toggle accessibility", () => {
  it("is an icon-only button with announced state and no new visible header copy", () => {
    expect(toggle).toContain('type="button"');
    expect(toggle).toContain("aria-label");
    expect(toggle).toContain("Switch to");
    expect(toggle).toContain("public-theme-sr-only");
    expect(toggle).not.toMatch(/>\s*(Light|Dark|Theme)\s*</);
  });

  it("is mounted in the desktop public header actions", () => {
    expect(shell).toContain(
      'import { ThemeToggle, ThemeTogglePlaceholder } from "@/components/public/theme-toggle"',
    );
    expect(shell).toContain("<ThemeToggle />");
  });
});

describe("dark theme contrast pairs (re-solved, AA >= 4.5)", () => {
  const pairs: Array<[string, string, string]> = [
    ["strong ink on page", "#f1f6fd", "#0a1729"],
    ["body ink on page", "#d5e0ef", "#0a1729"],
    ["muted ink on page", "#aebfd4", "#0a1729"],
    ["subtle ink on page", "#9db1c7", "#0a1729"],
    ["link ink on page", "#9cc2ff", "#0a1729"],
    ["primary action ink on action bg", "#ffffff", "#2f6fed"],
    ["completed pill", "#7fe0ac", "#0e3a26"],
    ["ongoing pill", "#a9c8ff", "#0f2f5e"],
    ["proposed pill", "#f0c979", "#3a2c10"],
    ["published pill", "#8fd8f2", "#123a4d"],
    ["late pill", "#f2a8a8", "#3f1d1d"],
    ["excused pill", "#eec27a", "#3c2a10"],
    ["archived pill", "#b9c4d6", "#232c3d"],
  ];

  for (const [name, foreground, background] of pairs) {
    it(`${name} keeps contrast >= 4.5 (${foreground} on ${background})`, () => {
      expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5);
    });
  }

  it("design tokens carry the dark remap with the solved values", () => {
    expect(tokens).toContain('[data-theme="dark"]');
    expect(tokens).toContain("--ds-surface-page: #0a1729");
    expect(tokens).toContain("--ds-ink-strong: #f1f6fd");
    expect(tokens).toContain("--ds-focus-color: #9cc2ff");
    expect(tokens).toContain("--ds-status-completed-ink: #7fe0ac");
  });

  it("legacy public tokens follow the dark remap", () => {
    expect(globals).toContain('[data-theme="dark"]');
    expect(globals).toContain("--paper: #0a1729");
    expect(globals).toContain("--ink: #edf3fb");
    expect(globals).toContain("--focus: #9cc2ff");
  });
});

describe("public parity: footer, truth copy, dropdowns, imagery", () => {
  it("footer reaches privacy, terms, and contact with the term query preserved", () => {
    expect(shell).toContain("`/privacy${termQuery}`");
    expect(shell).toContain("`/terms${termQuery}`");
    expect(shell).toContain("`/contact${termQuery}`");
  });

  it("prefetches finite route links while preserving native section anchors", () => {
    const routeLinks = shell.match(/<Link\b[\s\S]*?>/g) ?? [];
    expect(routeLinks).toHaveLength(5);
    for (const link of routeLinks) expect(link).toContain("prefetch={true}");
    expect(shell).toMatch(/<a[\s\S]*?href=\{sectionHref\(link.id\)\}/);
    expect(shell).not.toMatch(/<Link[^>]*href="\/access"/);
  });

  it("reserves term geometry without mounting a second control in the streamed fallback", () => {
    expect(shell.match(/from "@\/components\/public\/term-selector"/g)).toHaveLength(1);
    expect(shell.match(/<TermSelector\s/g)).toHaveLength(1);
    expect(shell.match(/<TermSelectorPlaceholder\s/g)).toHaveLength(1);
    expect(shell).toContain("fallback={");
    expect(shell).toContain("<PublicNavigationFallback");
  });

  it("loading and error states keep their truth copy", () => {
    expect(loading).toContain("Published portal information is loading.");
    expect(errorPage).toContain("The record could not load.");
    expect(errorPage).toContain("Please try again.");
    expect(errorPage).toContain("Try again");
  });

  it("documents empty state keeps grammatical copy with a live-region role", () => {
    expect(documents).toContain("No matching documents.");
    expect(documents).toContain('role="status"');
  });

  it("officer portraits defer offscreen work without changing the morph node", () => {
    expect(officers).toContain('loading="lazy"');
    expect(officers).toContain('decoding="async"');
    expect(officers).toContain("data-officer-card");
  });
});

describe("squeezy rail and reduced-motion guards", () => {
  it("squeezes rail overhead fluidly inside the existing grid below 900px", () => {
    expect(experience).toContain("@media (max-width: 900px)");
    expect(experience).toContain("--project-rail-gap: clamp(8px, 2vw, 16px)");
    expect(experience).toContain("--project-strip-width: clamp(4px, 1vw, 8px)");
  });

  it("theme toggle meets the minimum target size", () => {
    expect(experience).toContain(".public-theme-toggle");
    expect(experience).toContain("width: 40px");
    expect(experience).toContain("height: 40px");
  });

  it("reduced motion kills motion but holds the still frame (kill-then-still)", () => {
    const reduceBlocks = experience.match(
      /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\n\}/g,
    );
    expect(reduceBlocks).not.toBeNull();
    const combined = (reduceBlocks ?? []).join("\n");
    expect(combined).toContain("transition: none !important");
    expect(combined).toContain("animation: none !important");
    expect(combined).toContain("opacity: 1");
  });

  it("caps ambient decorative dim at 0.06 without dimming dialog backdrops", () => {
    expect(experience).toContain("opacity: 0.06 !important");
    expect(globals).toMatch(/dialog\.responsive-dialog\[open\]::backdrop \{\s*opacity: 1;/);
  });
});

const cssRoot = process.cwd();
const collectCss = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return collectCss(full);
    return full.endsWith(".css") ? [full] : [];
  });
const ownedCssFiles = collectCss(join(cssRoot, "styles")).concat(
  collectCss(join(cssRoot, "src", "design-system")),
);
const cssText = (path: string) => readFileSync(path, "utf8");

const clampPx = (clamp: string, viewport: number): number => {
  const match = clamp.match(/clamp\(\s*([\d.]+)px\s*,\s*([\d.]+)vw\s*,\s*([\d.]+)px\s*\)/);
  if (!match) throw new Error(`unparseable clamp: ${clamp}`);
  const [, min, vw, max] = match.map(Number);
  return Math.round(Math.min(Math.max(min, (vw / 100) * viewport), max) * 100) / 100;
};

describe("type truth scale (resolved values, not identifiers)", () => {
  const hero = cssText(join(cssRoot, "styles", "reference-hero-handoff.css"));
  const shared = cssText(join(cssRoot, "styles", "root-shared.css"));
  const fidelity = cssText(join(cssRoot, "styles", "reference-fidelity.css"));

  it("resolves body family to Jakarta (no Inter override survives)", () => {
    expect(fidelity).not.toMatch(/body\s*{[^}]*font-family/m);
    const bodyStack = globals.match(/body\s*{[^}]*font-family:\s*([^;]+);/ms)?.[1] ?? "";
    expect(bodyStack).toContain("--font-jakarta");
    const interPos = bodyStack.indexOf("--font-inter");
    expect(interPos === -1 || bodyStack.indexOf("--font-jakarta") < interPos).toBe(true);
  });

  it("resolves hero h1 to the truth rule (Inter, 760, clamp math)", () => {
    expect(shared).toMatch(/--font-display:\s*var\(--font-inter\)/);
    expect(hero).toMatch(/\.event-hero h1\s*{[^}]*font-family:\s*var\(--font-display\)/ms);
    expect(hero).toContain("font-weight: 760");
    expect(hero).toContain("line-height: 0.9");
    expect(hero).toContain("letter-spacing: -0.073em");
    expect(hero).toContain("font-size: clamp(54px, 5.15vw, 86px)");
    expect(clampPx("clamp(54px, 5.15vw, 86px)", 1440)).toBe(74.16);
  });

  it("collapses the desktop/tablet hero ladder onto truth", () => {
    expect(hero).not.toContain("clamp(52px, 6.4vw, 68px)");
    expect(hero).not.toContain("clamp(48px, 4.6vw, 74px)");
  });

  it("resolves the mobile hero override to 54px at 390", () => {
    const mobile =
      hero.match(
        /@media\s*\(max-width:\s*820px\)[\s\S]*?\.event-hero h1\s*{[^}]*font-size:\s*(clamp\([^;]+?\))/,
      )?.[1] ?? "";
    expect(mobile).toBe("clamp(54px, 12vw, 76px)");
    expect(clampPx(mobile, 390)).toBe(54);
  });

  it("holds every owned stylesheet on the truth weight/size scale", () => {
    const offScale =
      /(font-weight:\s*(550|620|680|720|735|750|770|780|790|810|820|840)\b)|(font-size:\s*8px\b)/;
    const bad = ownedCssFiles.filter((file) => offScale.test(cssText(file)));
    expect(bad).toEqual([]);
  });

  it("scopes 850 to display-only roles", () => {
    const hits: string[] = [];
    for (const file of ownedCssFiles) {
      const text = cssText(file);
      const lines = text.split("\n");
      lines.forEach((line, index) => {
        if (!line.includes("font-weight: 850")) return;
        const displayOnly =
          file.endsWith("src/design-system/tokens.css") ||
          (file.endsWith("styles/reference-admin.css") && [584, 603, 653, 684].includes(index + 1));
        if (!displayOnly) hits.push(`${file}:${index + 1}`);
      });
    }
    expect(hits).toEqual([]);
  });
});
