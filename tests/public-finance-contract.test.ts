import { describe, expect, it } from "vitest";
import { renderFundsForTest } from "./helpers/render-funds";
import { CURRENT_PUBLICATION, PUBLIC_TERMS } from "../src/domain/public-board-fixture";

const term = { ...PUBLIC_TERMS[0], isCurrent: true };

function renderFinance(publication = CURRENT_PUBLICATION, includeExplorer = false) {
  return renderFundsForTest(publication, term, includeExplorer);
}

describe("Public Finance reference contract", () => {
  it("starts with the Public Finance heading outside the translucent surface", () => {
    const markup = renderFinance();
    const heading = markup.indexOf('<h2 id="funds-title">Public Finance</h2>');
    const surface = markup.indexOf('class="funds-overview-panel finance-panel"');

    expect(heading).toBeGreaterThanOrEqual(0);
    expect(surface).toBeGreaterThan(heading);
    expect(markup).not.toContain("funds-section-icon");
    expect(markup).not.toContain("Published funds and expenses for this term.");
  });

  it("keeps the separated Total allocation row after every category row", () => {
    const markup = renderFinance();
    const list = markup.slice(markup.indexOf('class="spending-list"'));
    const totalRow = list.indexOf('<li class="spending-list-total"');
    const lastRow = list.slice(0, list.indexOf("</ul>")).lastIndexOf("<li");

    expect(totalRow).toBeGreaterThanOrEqual(0);
    expect(totalRow).toBe(lastRow);
  });

  it("does not treat a missing source amount as zero", () => {
    const publication = {
      ...CURRENT_PUBLICATION,
      funds: { ...CURRENT_PUBLICATION.funds, openingCents: null },
    };
    const markup = renderFinance(publication);
    const sourcePoolMetric =
      markup.match(/data-metric="Starting Balance"[\s\S]*?<\/button>/u)?.[0] ?? "";

    expect(sourcePoolMetric).toContain('data-percent="unavailable"');
    expect(sourcePoolMetric).toContain("Unavailable");
  });

  it("places every published transaction in the named Spending Explorer dialog", () => {
    const markup = renderFinance(CURRENT_PUBLICATION, true);
    const dialogStart = markup.indexOf('<dialog id="funds-explorer-dialog"');
    const dialogEnd = markup.indexOf("</dialog>", dialogStart);
    const dialog = markup.slice(dialogStart, dialogEnd + "</dialog>".length);
    const transactionCount = [...dialog.matchAll(/data-funds-transaction=/gu)].length;

    expect(markup).toContain(`All spending (${CURRENT_PUBLICATION.expenses.length})`);
    expect(markup).toContain('aria-controls="funds-explorer-dialog"');
    expect(dialogStart).toBeGreaterThanOrEqual(0);
    expect(dialog).toContain('aria-labelledby="funds-explorer-title"');
    expect(dialog).toContain('type="search"');
    expect(dialog).toContain('for="funds-explorer-category"');
    expect(dialog).toContain('id="funds-explorer-category"');
    expect(dialog).toContain('id="funds-explorer-transactions-list"');
    expect(transactionCount).toBe(CURRENT_PUBLICATION.expenses.length);
    expect(markup.indexOf("data-funds-transaction=")).toBeGreaterThan(dialogStart);
    expect(markup).not.toContain("Showing category documents, then returning to spending.");
  });
});
