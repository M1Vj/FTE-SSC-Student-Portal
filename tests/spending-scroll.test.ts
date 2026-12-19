import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { renderFundsForTest } from "./helpers/render-funds";
import { CURRENT_PUBLICATION, PUBLIC_TERMS } from "../src/domain/public-board-fixture";

describe("Spending Explorer dialog", () => {
  it("renders every published receipt in the modal list", () => {
    const markup = renderFundsForTest(
      CURRENT_PUBLICATION,
      { ...PUBLIC_TERMS[0], isCurrent: true },
      true,
    );

    expect(CURRENT_PUBLICATION.expenses.length).toBe(13);
    expect(markup.match(/data-funds-transaction=/g)).toHaveLength(
      CURRENT_PUBLICATION.expenses.length,
    );
    expect(markup).not.toContain('id="funds-spending-title"');
    expect(markup).not.toContain('class="funds-explorer-transactions-header"');
    expect(markup).toContain('aria-label="All spending"');
    expect(markup).toContain('tabindex="0"');
    expect(markup).toContain("All spending (13)");
    expect(markup).toContain('aria-labelledby="funds-explorer-title"');
    expect(markup).toContain('type="search"');
    expect(markup).not.toContain("Show fewer spending rows");
    for (const expense of CURRENT_PUBLICATION.expenses) {
      expect(markup).toContain(`href="#receipts-${encodeURIComponent(expense.receipt)}"`);
    }
  });

  it("keeps the Explorer list independently scrollable at desktop and mobile widths", () => {
    const css = readFileSync(
      resolve(process.cwd(), "src/design-system/reference-spending.css"),
      "utf8",
    );

    expect(css).toContain(".funds-explorer-dialog {");
    expect(css).toContain("max-height: calc(100dvh - 48px)");
    expect(css).toContain(".funds-explorer-transactions-list {");
    expect(css).toContain("overflow: auto !important;");
    expect(css).toContain("overscroll-behavior: contain !important;");
    expect(css).toContain("@media (max-width: 760px)");
    expect(css).toContain("height: min(820px, calc(100dvh - 32px))");
    expect(css).not.toContain("inset: auto 0 0;");
    expect(css).not.toContain("border-radius: 24px 24px 0 0;");
    expect(css).not.toContain("border-radius: 20px 20px 0 0;");
  });
});
