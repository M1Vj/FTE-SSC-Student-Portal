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

  it("pairs the four lines into two block lines with the accent on two and four", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const shell = readFileSync(
      resolve(process.cwd(), "src/components/public/public-shell.tsx"),
      "utf8",
    );
    const css = readFileSync(resolve(process.cwd(), "styles/public-footer.css"), "utf8");

    const start = shell.indexOf("footerStatementSentence(settings)}");
    const statementBranch = shell.slice(start, shell.indexOf("</p>", start));
    expect(statementBranch.match(/<span>/g)).toHaveLength(2);
    expect(statementBranch).toMatch(
      /\{settings\.footerStatementLine1\}\s*<em>\{settings\.footerStatementLine2\}<\/em>/,
    );
    expect(statementBranch).toMatch(
      /\{settings\.footerStatementLine3\}\s*<em>\{settings\.footerStatementLine4\}<\/em>/,
    );
    expect(css).toMatch(/\.public-footer-statement > span\s*\{[^}]*display:\s*block;/);
    expect(css).toMatch(
      /\.public-footer-statement em\s*\{[^}]*color:\s*#8cbaff;[^}]*font-style:\s*normal;/,
    );
  });
});
