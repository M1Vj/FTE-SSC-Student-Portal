import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

const storiesCss =
  read("src/design-system/stories-base.css") + read("src/design-system/stories.css");
const publicExperienceCss = read("styles/public-experience.css");
const publicPolishCss = read("styles/public-polish.css");
const pubfPolishSpec = read("tests/e2e/pubf-polish.spec.ts");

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

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function stripJsComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

function extractBlock(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, "m"));
  return match?.[1] ?? "";
}

describe("Q11 project story seamless backdrop contract", () => {
  it("keeps .public-project-story[data-project-story-page] transparent without a 100vmax box-shadow in light and dark modes", () => {
    const baseStoryBlock = extractBlock(
      storiesCss,
      ".public-project-story[data-project-story-page]",
    );
    expect(baseStoryBlock).toContain("background: transparent;");
    expect(baseStoryBlock).toContain("box-shadow: none;");
    expect(baseStoryBlock).toContain("clip-path: none;");
    expect(baseStoryBlock).not.toContain("#eff5fc");

    const refStoryBlock = extractBlock(
      storiesCss,
      ".reference-shell .public-project-story[data-project-story-page]",
    );
    expect(refStoryBlock).toContain("background: transparent;");
    expect(refStoryBlock).toContain("box-shadow: none;");
    expect(refStoryBlock).toContain("clip-path: none;");

    const darkRefStoryBlock = extractBlock(
      storiesCss,
      '[data-theme="dark"] .reference-shell .public-project-story[data-project-story-page]',
    );
    expect(darkRefStoryBlock).toContain("background: transparent;");
    expect(darkRefStoryBlock).toContain("box-shadow: none;");
    expect(darkRefStoryBlock).toContain("clip-path: none;");

    const darkExperienceBlock = extractBlock(
      publicExperienceCss,
      '[data-theme="dark"] .public-experience .public-project-story[data-project-story-page]',
    );
    expect(darkExperienceBlock).toContain("background: transparent;");
    expect(darkExperienceBlock).toContain("box-shadow: none;");
    expect(darkExperienceBlock).toContain("clip-path: none;");
    expect(darkExperienceBlock).not.toContain("#0f2242");

    const polishBlock = extractBlock(
      publicPolishCss,
      '.public-experience .public-project-story[data-project-story-page],\n[data-theme="dark"] .public-experience .public-project-story[data-project-story-page]',
    );
    expect(polishBlock).toContain("background: transparent;");
    expect(polishBlock).toContain("box-shadow: none;");
    expect(polishBlock).toContain("clip-path: none;");
    const activePolishCss = stripCssComments(publicPolishCss);
    expect(activePolishCss).not.toContain("100vmax");
    expect(activePolishCss).not.toContain("#0f2242");
  });

  it("preserves crisp detail cards and related-project surfaces in light and dark modes", () => {
    const lightDetailCard = extractBlock(
      storiesCss,
      ".reference-shell .public-project-story[data-project-story-page] .public-project-detail-section",
    );
    expect(lightDetailCard).toContain("background: rgb(255 255 255 / 82%);");
    expect(lightDetailCard).toContain("border: 1px solid rgb(9 75 201 / 12%);");

    const darkDetailCard = extractBlock(
      storiesCss,
      '[data-theme="dark"]\n  .reference-shell\n  .public-project-story[data-project-story-page]\n  .public-project-detail-section',
    );
    expect(darkDetailCard).toContain("background: #10243b;");
    expect(darkDetailCard).toContain("border-color: #344f70;");

    const darkRelatedCard = extractBlock(
      storiesCss,
      '[data-theme="dark"]\n  .reference-shell\n  .public-project-story[data-project-story-page]\n  .public-project-related-card',
    );
    expect(darkRelatedCard).toContain(
      "background: linear-gradient(155deg, #132c5c 0%, #0b1936 100%);",
    );
    expect(darkRelatedCard).toContain("border-color: rgb(157 193 240 / 22%);");

    expect(publicExperienceCss).toContain(
      '[data-theme="dark"] .public-experience .public-project-story-unavailable',
    );
  });

  it("maintains WCAG AA (>= 4.5:1) contrast for story text over the transparent portal backdrop and card surfaces", () => {
    const pairs: Array<[string, string, string]> = [
      // Light mode over portal backdrop (#e9f1fa worst-case light paper)
      ["light breadcrumb text on backdrop", "#566986", "#e9f1fa"],
      ["light breadcrumb link on backdrop", "#154b9d", "#e9f1fa"],
      ["light masthead h1 on backdrop", "#081a46", "#e9f1fa"],
      ["light masthead summary on backdrop", "#425673", "#e9f1fa"],
      ["light rail link on backdrop", "#475569", "#e9f1fa"],
      ["light rail active link on backdrop", "#03038a", "#e9f1fa"],
      ["light fact-row label on card", "#475569", "#fbfdff"],
      // Dark mode over portal backdrop (#10223e brightest radial glow pixel)
      ["dark masthead h1 on backdrop", "#edf3fb", "#10223e"],
      ["dark masthead summary on backdrop", "#b9c9dc", "#10223e"],
      ["dark breadcrumb text on backdrop", "#afc1d9", "#10223e"],
      ["dark breadcrumb link on backdrop", "#a9caff", "#10223e"],
      ["dark rail link on backdrop", "#c3cfdf", "#10223e"],
      ["dark rail active link on backdrop", "#8dbfff", "#10223e"],
      ["dark all-projects link on backdrop", "#8dbfff", "#10223e"],
      // Dark mode inside detail / related / unavailable cards
      ["dark detail h2 on card", "#edf3fb", "#10243b"],
      ["dark detail prose on card", "#d5e0ef", "#10243b"],
      ["dark fact-row label on card", "#9db1c7", "#10243b"],
      ["dark related heading on backdrop", "#edf3fb", "#10223e"],
      ["dark related title on photo fallback card", "#ffffff", "#132c5c"],
      ["dark related status on photo fallback card", "#e2ecfc", "#132c5c"],
      ["dark unavailable title on card", "#f4f7fc", "#0d1f3d"],
      ["dark unavailable copy on card", "#c3cfdf", "#0d1f3d"],
      ["dark unavailable link on card", "#8dbfff", "#0d1f3d"],
    ];

    for (const [label, fg, bg] of pairs) {
      expect(contrast(fg, bg), `${label} (${fg} on ${bg})`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("updates PUBF P14 e2e spec to assert transparent seamless backdrop instead of 100vmax shadow", () => {
    const activeSpec = stripJsComments(pubfPolishSpec);
    expect(activeSpec).not.toContain("100vmax");
    expect(activeSpec).not.toContain("#0f2242");
    expect(activeSpec).toContain('expect(probe.backgroundColor).toBe("rgba(0, 0, 0, 0)")');
    expect(activeSpec).toContain('expect(probe.shadow).toBe("none")');
    expect(activeSpec).toContain('expect(probe.clipPath).toBe("none")');
  });
});
