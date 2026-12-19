import { describe, expect, it } from "vitest";
import {
  DEFAULT_SITE_SETTINGS,
  footerStatementLines,
  footerStatementSentence,
  usesLegacyFooterQuote,
} from "@/domain/site-settings";

describe("public footer statement helpers (SET/P11)", () => {
  it("returns the four lines in display order", () => {
    expect(footerStatementLines(DEFAULT_SITE_SETTINGS)).toEqual([
      "Transparency creates",
      "trust.",
      "Accountability builds",
      "leadership.",
    ]);
  });

  it("builds the full sentence for the footer aria-label", () => {
    expect(footerStatementSentence(DEFAULT_SITE_SETTINGS)).toBe(
      "Transparency creates trust. Accountability builds leadership.",
    );
    expect(
      footerStatementSentence({ ...DEFAULT_SITE_SETTINGS, footerStatementLine4: "service." }),
    ).toBe("Transparency creates trust. Accountability builds service.");
  });

  it("collapses stray whitespace before joining", () => {
    expect(
      footerStatementSentence({
        ...DEFAULT_SITE_SETTINGS,
        footerStatementLine1: "  Transparency   creates ",
      }),
    ).toBe("Transparency creates trust. Accountability builds leadership.");
  });

  it("uses the statement for default settings and for edited lines", () => {
    expect(usesLegacyFooterQuote(DEFAULT_SITE_SETTINGS)).toBe(false);
    expect(
      usesLegacyFooterQuote({ ...DEFAULT_SITE_SETTINGS, footerStatementLine4: "service." }),
    ).toBe(false);
  });

  it("keeps a customized legacy quote only while all four lines stay default", () => {
    const customQuote = {
      ...DEFAULT_SITE_SETTINGS,
      footerQuote: "Students first, always.",
    };
    expect(usesLegacyFooterQuote(customQuote)).toBe(true);
    expect(usesLegacyFooterQuote({ ...customQuote, footerStatementLine2: "partnership." })).toBe(
      false,
    );
  });

  it("wires the four default lines into two reveal-lines with the accent on two and four", async () => {
    // Four visual lines is a layout outcome, so what is proved here is the two
    // things that produce it: the shell pairs line 1+2 and line 3+4 into two
    // reveal-lines with <em> on the accent line, and the sheet makes every one
    // of those four a block box so no two can share a visual line. A headless
    // measurement in tests/e2e/public-footer.spec.ts then confirms the rendered
    // result. Neither half is asserted against markup this file builds itself.
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const shell = readFileSync(
      resolve(process.cwd(), "src/components/public/public-shell.tsx"),
      "utf8",
    );
    const css = readFileSync(resolve(process.cwd(), "styles/public-footer.css"), "utf8");

    for (const [field, index] of [
      ["footerStatementLine1", 1],
      ["footerStatementLine2", 2],
      ["footerStatementLine3", 3],
      ["footerStatementLine4", 4],
    ] as const) {
      expect(shell, `line ${index} is rendered`).toContain(`{settings.${field}}`);
    }
    // Two reveal-lines in the statement branch, each pairing a plain line with
    // an accented one. The legacy one-line branch adds a third in the file.
    const statementBranch = shell.slice(
      shell.indexOf("footerStatementSentence(settings)"),
      shell.indexOf("</p>", shell.indexOf("footerStatementSentence(settings)")),
    );
    expect(statementBranch.match(/className="reveal-line"/g)).toHaveLength(2);
    expect(statementBranch).toMatch(
      /\{settings\.footerStatementLine1\}\s*<em>\{settings\.footerStatementLine2\}<\/em>/,
    );
    expect(statementBranch).toMatch(
      /\{settings\.footerStatementLine3\}\s*<em>\{settings\.footerStatementLine4\}<\/em>/,
    );
    // Every one of the four is its own block, so each takes a visual line.
    expect(css).toMatch(/\.reveal-line\s*\{[\s\S]*?display:\s*block/);
    expect(css).toMatch(/\.reveal-line em\s*\{[\s\S]*?display:\s*block/);
    // The accent colour and the upright style come from the reference sheet, which
    // is what the live footer renders inside; this sheet only owns the
    // centring and the block boxes.
    const fidelity = readFileSync(resolve(process.cwd(), "styles/reference-fidelity.css"), "utf8");
    expect(fidelity).toMatch(
      /\.reference-shell \.public-footer-signature em\s*\{[^}]*color:\s*#8cbaff;[^}]*font-style:\s*normal;/s,
    );
  });
});
