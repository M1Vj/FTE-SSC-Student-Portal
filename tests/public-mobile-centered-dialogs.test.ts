import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { morphPublicDialog } from "../src/components/public/morph-dialog";

const root = process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

const dialogsCss = read("styles/public-dialogs.css");
const officersCss =
  read("styles/reference-officers-base.css") + read("styles/reference-officers.css");
const patternsCss = read("src/design-system/patterns.css");
const shellCss = read("src/design-system/reference-shell.css");
const spendingCss = read("src/design-system/reference-spending.css");
const globalsCss = read("styles/globals.css");
const morphSource = read("src/components/public/morph-dialog.ts");

describe("Q10 mobile centered public dialogs (no bottom sheets or drag handles)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("removes bottom-sheet docking, flat bottom corners, and drag handles from public dialog CSS", () => {
    for (const css of [dialogsCss, officersCss, patternsCss, shellCss, spendingCss]) {
      expect(css).not.toMatch(/inset:\s*auto\s+0\s+0\s*;/);
      expect(css).not.toMatch(/border-radius:\s*(?:20|24|26|34)px\s+(?:20|24|26|34)px\s+0\s+0/);
    }

    expect(dialogsCss).not.toContain("inset: auto 8px 8px 8px");
    expect(shellCss).not.toContain("inset: auto 7px 7px 7px");
    expect(dialogsCss).not.toMatch(/dialog:is\([^)]*\)::before/);
    expect(dialogsCss).not.toContain("dialog.public-admin-login-dialog::before");
    expect(dialogsCss).not.toContain("height: calc(100% - 24px)");
    expect(dialogsCss).not.toContain("max-height: 44dvh !important");
  });

  it("centers all public dialogs with rounded 4-corner framing and preserves desktop header styling on mobile", () => {
    expect(dialogsCss).toMatch(
      /@media \(max-width: 767px\)[\s\S]*?:root\s+dialog:is\([\s\S]*?\.public-feedback-dialog[\s\S]*?\.public-admin-login-dialog[\s\S]*?\.officer-profile-dialog[\s\S]*?\.funds-explorer-dialog[\s\S]*?\.public-document-viewer-dialog[\s\S]*?\.public-project-photo-dialog[\s\S]*?\.public-project-dialog[\s\S]*?\.public-officer-attendance-dialog[\s\S]*?\)\s*\{[^}]*inset:\s*0;[^}]*max-width:\s*calc\(100vw - 24px\);[^}]*margin:\s*auto;[^}]*padding:\s*0;[^}]*overscroll-behavior:\s*contain;/,
    );

    // Must NOT strip the desktop navy .feedback-head into a flat sticky white sheet header on mobile.
    expect(dialogsCss).not.toMatch(
      /dialog\s+:is\(\.feedback-head,\s*\.funds-explorer-dialog-header,\s*\.responsive-dialog-header\)/,
    );
    expect(dialogsCss).not.toMatch(
      /dialog:is\(\.public-feedback-dialog,\s*\.public-admin-login-dialog\)\s*\.feedback-head/,
    );
    expect(dialogsCss).toMatch(
      /\.public-feedback-dialog \.feedback-head[\s\S]*?background:\s*#0d2b64;/,
    );
    expect(dialogsCss).toMatch(
      /\[data-theme="dark"\] \.public-feedback-dialog \.feedback-head[\s\S]*?background:\s*#172a49;/,
    );
  });

  it("keeps public responsive dialogs centered on mobile in globals.css without altering admin dialogs", () => {
    expect(globalsCss).toMatch(
      /@media \(max-width: 767px\)\s*\{\s*\.responsive-dialog:not\(\.admin-more-dialog\)\s*\{[^}]*inset:\s*0;[^}]*margin:\s*auto;[^}]*border-radius:\s*18px;/,
    );
    expect(globalsCss).toMatch(
      /\.public-more-dialog\s*\{[^}]*inset:\s*0;[^}]*margin:\s*auto;[^}]*border-radius:\s*18px;/,
    );
    expect(globalsCss).toMatch(
      /\.admin-shell \.responsive-dialog\s*\{[^}]*border-radius:\s*20px 20px 0 0;/,
    );
    expect(globalsCss).toMatch(
      /\.admin-more-dialog\s*\{[^}]*inset:\s*auto 0 0;[^}]*border-radius:\s*18px 18px 0 0;/,
    );
  });

  it("uses the same centered dialogOriginTransform morph on mobile (393px) as on desktop", () => {
    expect(morphSource).not.toContain("innerWidth <= 640");

    class MockElement {
      isConnected = true;
      dataset: Record<string, string> = {};
      children: MockElement[] = [];
      getBoundingClientRect() {
        return { left: 20, top: 40, width: 80, height: 40, right: 100, bottom: 80 };
      }
      animate = vi.fn(() => ({
        finished: new Promise<void>(() => {}),
        cancel: vi.fn(),
      }));
    }

    class MockDialog extends MockElement {
      open = false;
      getBoundingClientRect() {
        return { left: 12, top: 120, width: 369, height: 500, right: 381, bottom: 620 };
      }
      showModal() {
        this.open = true;
      }
    }

    vi.stubGlobal("HTMLElement", MockElement);
    vi.stubGlobal("HTMLDialogElement", MockDialog);
    vi.stubGlobal("innerWidth", 393);
    vi.stubGlobal("innerHeight", 852);
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.stubGlobal("getComputedStyle", () => ({ borderTopLeftRadius: "18px" }));

    const dialog = new MockDialog();
    const trigger = new MockElement();
    morphPublicDialog(
      dialog as unknown as HTMLDialogElement,
      trigger as unknown as HTMLElement,
      true,
    );

    expect(dialog.animate.mock.calls[0]).toMatchObject([
      [
        {
          transform: `translate(${20 - 12}px, ${40 - 120}px) scale(${80 / 369}, ${40 / 500})`,
        },
        { transform: "none" },
      ],
      { duration: 340 },
    ]);
  });
});
