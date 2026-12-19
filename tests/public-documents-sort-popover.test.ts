import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

const referenceDocumentsCss = read("src/design-system/reference-documents.css");
const publicPolishCss = read("styles/public-polish.css");
const publicDialogsCss = read("styles/public-dialogs.css");
const tokensCss = read("src/design-system/tokens.css");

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

function extractBlock(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, "m"));
  return match?.[1] ?? "";
}

describe("Q20 documents sort popover visual parity with sibling filter picker", () => {
  it("harmonizes surface, border, radius, padding, and compact width with #public-documents-scope::picker(select)", () => {
    expect(publicDialogsCss).toContain("background: var(--ds-surface-base);");
    expect(publicDialogsCss).toContain("border: 1px solid var(--ds-border-default);");
    expect(publicDialogsCss).toContain("border-radius: 16px;");

    const lightPopover = extractBlock(
      referenceDocumentsCss,
      ".sort-popover,\n.public-documents-sort-menu",
    );
    expect(lightPopover).toContain("background: var(--ds-surface-base);");
    expect(lightPopover).toContain("border: 1px solid var(--ds-border-default);");
    expect(lightPopover).toContain("border-radius: 16px;");
    expect(lightPopover).toContain("padding: 8px;");
    expect(lightPopover).toContain("color: var(--ds-ink-strong);");
    expect(lightPopover).toContain("font-family: var(--ds-type-family-sans);");
    expect(lightPopover).toContain("width: min(256px, calc(100vw - 24px));");
    expect(lightPopover).not.toContain("backdrop-filter:");

    const darkPopover = extractBlock(
      referenceDocumentsCss,
      '[data-theme="dark"] .sort-popover,\n[data-theme="dark"] .public-documents-sort-menu',
    );
    expect(darkPopover).toContain("background: var(--ds-surface-base);");
    expect(darkPopover).toContain("border-color: var(--ds-border-default);");
    expect(darkPopover).toContain("color: var(--ds-ink-strong);");
    expect(darkPopover).not.toContain("rgba(13, 27, 48");
  });

  it("harmonizes option rows, hover/selected fills, icon badge, and check indicator in light and dark modes", () => {
    const optionRow = extractBlock(referenceDocumentsCss, ".sort-option");
    expect(optionRow).toContain("min-height: 44px;");
    expect(optionRow).toContain("border-radius: 8px;");
    expect(optionRow).toContain("padding: 8px 10px;");
    expect(optionRow).toContain("grid-template-columns: 28px minmax(0, 1fr) 20px;");
    expect(optionRow).toContain("color: var(--ds-ink-strong);");

    const optionHover = extractBlock(referenceDocumentsCss, ".sort-option:hover");
    expect(optionHover).toContain("background: var(--ds-surface-muted);");

    const optionFocus = extractBlock(referenceDocumentsCss, ".sort-option:focus-visible");
    expect(optionFocus).toContain("background: var(--ds-surface-muted);");
    expect(optionFocus).toMatch(/outline:\s*2px solid/);

    const optionActive = extractBlock(referenceDocumentsCss, ".sort-option.active");
    expect(optionActive).toContain("background: var(--ds-surface-muted);");

    const darkOptionHoverFocus = extractBlock(
      referenceDocumentsCss,
      '[data-theme="dark"] .sort-option:hover,\n[data-theme="dark"] .sort-option:focus-visible',
    );
    expect(darkOptionHoverFocus).toContain("background: var(--ds-surface-muted);");

    const darkOptionActive = extractBlock(
      referenceDocumentsCss,
      '[data-theme="dark"] .sort-option.active',
    );
    expect(darkOptionActive).toContain("background: var(--ds-surface-muted);");

    const optionIcon = extractBlock(referenceDocumentsCss, ".sort-option .option-ico");
    expect(optionIcon).toContain("width: 28px;");
    expect(optionIcon).toContain("height: 28px;");
    expect(optionIcon).toContain("border-radius: 8px;");
    expect(optionIcon).toContain("background: var(--ds-surface-muted);");

    const optionCheck = extractBlock(referenceDocumentsCss, ".sort-option .option-check");
    expect(optionCheck).toContain("width: 20px;");
    expect(optionCheck).toContain("height: 20px;");
  });

  it("keeps option titles in strong ink and header/subtitles in muted WCAG AA ink in light and dark modes", () => {
    const head = extractBlock(referenceDocumentsCss, ".sort-popover-head");
    expect(head).toContain("font-size: 11px;");
    expect(head).toContain("font-weight: 600;");
    expect(head).toContain("color: #5b6a7d;");

    const title = extractBlock(referenceDocumentsCss, ".sort-option strong");
    expect(title).toContain("font-size: 14px;");
    expect(title).toContain("font-weight: 600;");
    expect(title).toContain("line-height: 1.3;");
    expect(title).toContain("color: var(--ds-ink-strong);");

    const subtitle = extractBlock(referenceDocumentsCss, ".sort-option > span > span");
    expect(subtitle).toContain("font-size: 12px;");
    expect(subtitle).toContain("line-height: 1.35;");
    expect(subtitle).toContain("color: #5b6a7d;");

    const darkHead = extractBlock(referenceDocumentsCss, '[data-theme="dark"] .sort-popover-head');
    expect(darkHead).toContain("color: var(--ds-ink-subtle);");

    const darkTitle = extractBlock(
      referenceDocumentsCss,
      '[data-theme="dark"] .sort-option strong',
    );
    expect(darkTitle).toContain("color: var(--ds-ink-strong);");

    const darkSubtitle = extractBlock(
      referenceDocumentsCss,
      '[data-theme="dark"] .sort-option > span > span',
    );
    expect(darkSubtitle).toContain("color: var(--ds-ink-subtle);");

    // Verify public-polish.css does not downgrade strong titles to muted ink.
    const polishLightMuted = extractBlock(
      publicPolishCss,
      "#docSortPopover .sort-popover-head,\n#docSortPopover .sort-option > span > span",
    );
    expect(polishLightMuted).toContain("color: #5b6a7d;");

    const polishLightStrong = extractBlock(
      publicPolishCss,
      "#docSortPopover .sort-option > span > strong",
    );
    expect(polishLightStrong).toContain("color: var(--ds-ink-strong);");

    const polishDarkMuted = extractBlock(
      publicPolishCss,
      '[data-theme="dark"] #docSortPopover .sort-popover-head,\n[data-theme="dark"] #docSortPopover .sort-option > span > span',
    );
    expect(polishDarkMuted).toContain("color: var(--ds-ink-subtle);");

    const polishDarkStrong = extractBlock(
      publicPolishCss,
      '[data-theme="dark"] #docSortPopover .sort-option > span > strong',
    );
    expect(polishDarkStrong).toContain("color: var(--ds-ink-strong);");
  });

  it("maintains WCAG AA (>= 4.5:1) contrast across resting, hover, and selected rows in light and dark modes", () => {
    expect(tokensCss).toContain("--ds-surface-base: var(--ds-brand-white);");
    expect(tokensCss).toContain("--ds-surface-muted: #f1f5f9;");
    expect(tokensCss).toContain("--ds-ink-strong: #0a102d;");
    expect(tokensCss).toContain("--ds-surface-base: #102540;");
    expect(tokensCss).toContain("--ds-surface-muted: #1a3a5c;");
    expect(tokensCss).toContain("--ds-ink-strong: #f1f6fd;");
    expect(tokensCss).toContain("--ds-ink-subtle: #9db1c7;");

    const pairs: Array<[string, string, string]> = [
      // Light mode
      ["light header on base", "#5b6a7d", "#ffffff"],
      ["light title on base", "#0a102d", "#ffffff"],
      ["light title on muted row", "#0a102d", "#f1f5f9"],
      ["light subtitle on base", "#5b6a7d", "#ffffff"],
      ["light subtitle on muted row", "#5b6a7d", "#f1f5f9"],
      ["light resting icon on muted badge", "#475569", "#f1f5f9"],
      ["light active icon on base badge", "#005ad4", "#ffffff"],
      ["light check mark on accent circle", "#ffffff", "#005ad4"],
      // Dark mode
      ["dark header on base", "#9db1c7", "#102540"],
      ["dark title on base", "#f1f6fd", "#102540"],
      ["dark title on muted row", "#f1f6fd", "#1a3a5c"],
      ["dark subtitle on base", "#9db1c7", "#102540"],
      ["dark subtitle on muted row", "#9db1c7", "#1a3a5c"],
      ["dark resting icon on subtle badge", "#aebfd4", "#15304f"],
      ["dark active icon on base badge", "#9cc2ff", "#102540"],
      ["dark check mark on primary circle", "#ffffff", "#2f6fed"],
    ];

    for (const [label, fg, bg] of pairs) {
      expect(contrast(fg, bg), `${label} (${fg} on ${bg})`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
