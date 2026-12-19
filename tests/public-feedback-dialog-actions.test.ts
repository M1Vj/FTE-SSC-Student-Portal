import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const dialogsCss = readFileSync(resolve(root, "styles/public-dialogs.css"), "utf8");
const shellCss = readFileSync(resolve(root, "src/design-system/reference-shell.css"), "utf8");

function extractBlock(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`^${escaped}\\s*\\{([^}]*)\\}`, "m"));
  if (!match) {
    throw new Error(`Could not find CSS block for selector: ${selector}`);
  }
  return match[1];
}

function extractDeclaration(block: string, property: string): string {
  const match = block.match(new RegExp(`(?:^|;)\\s*${property}:\\s*([^;]+);`, "m"));
  if (!match) {
    throw new Error(`Could not find declaration "${property}" in block:\n${block}`);
  }
  return match[1].trim();
}

describe("public feedback dialog actions background parity (Q6)", () => {
  it("matches the overall light-mode card background and preserves the top border", () => {
    const dialogBlock = extractBlock(
      dialogsCss,
      "dialog.public-feedback-dialog,\ndialog.public-admin-login-dialog",
    );
    const bodyBlock = extractBlock(
      dialogsCss,
      ".public-feedback-dialog .feedback-body,\n.public-admin-login-dialog .admin-login-dialog-body",
    );
    const actionsBlock = extractBlock(dialogsCss, ".public-feedback-dialog .feedback-actions");

    const cardBg = extractDeclaration(dialogBlock, "background");
    const bodyBg = extractDeclaration(bodyBlock, "background");
    const actionsBg = extractDeclaration(actionsBlock, "background");

    expect(cardBg).toBe("#f8faff");
    expect(bodyBg).toBe(cardBg);
    expect(actionsBg).toBe(cardBg);
    expect(actionsBg).not.toBe("#eef3fa");
    expect(extractDeclaration(actionsBlock, "border-top")).toBe("1px solid #d2ddec");
  });

  it("matches the overall dark-mode card background and preserves the top border", () => {
    const darkDialogBlock = extractBlock(
      dialogsCss,
      '[data-theme="dark"] dialog.public-feedback-dialog,\n[data-theme="dark"] dialog.public-admin-login-dialog',
    );
    const darkBodyBlock = extractBlock(
      dialogsCss,
      '[data-theme="dark"] .public-feedback-dialog .feedback-body,\n[data-theme="dark"] .public-admin-login-dialog .admin-login-dialog-body',
    );
    const darkActionsBlock = extractBlock(
      dialogsCss,
      '[data-theme="dark"] .public-feedback-dialog .feedback-actions',
    );

    const darkCardBg = extractDeclaration(darkDialogBlock, "background");
    const darkBodyBg = extractDeclaration(darkBodyBlock, "background");
    const darkActionsBg = extractDeclaration(darkActionsBlock, "background");

    expect(darkCardBg).toBe("#111d32");
    expect(darkBodyBg).toBe(darkCardBg);
    expect(darkActionsBg).toBe(darkCardBg);
    expect(darkActionsBg).not.toBe("#19283f");
    expect(extractDeclaration(darkActionsBlock, "border-top-color")).toBe("#40516d");
  });

  it("removes the tinted footer band from base reference-shell .feedback-actions", () => {
    const baseActionsBlock = extractBlock(shellCss, ".feedback-actions");
    expect(extractDeclaration(baseActionsBlock, "background")).toBe("transparent");
    expect(extractDeclaration(baseActionsBlock, "border-top")).toBe(
      "1px solid rgba(9, 75, 201, 0.1)",
    );
  });
});
