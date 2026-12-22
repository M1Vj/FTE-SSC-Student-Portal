import { publicPublication, type AmountMasking } from "../../src/domain/amount-masking";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { AcademicTerm, TermPublication } from "../../src/domain/public-board";
import { FundsOverview } from "../../src/components/public/funds-overview";
import FundsExplorerContent from "../../src/components/public/funds-explorer-content";

export function renderFundsForTest(
  publication: TermPublication,
  term: AcademicTerm,
  includeExplorer = false,
  masking: AmountMasking = "off",
) {
  const display = publicPublication(publication, masking);
  const board = renderToStaticMarkup(createElement(FundsOverview, { publication: display, term }));
  if (!includeExplorer) return board;
  const content = renderToStaticMarkup(
    createElement(FundsExplorerContent, {
      active: false,
      displayedExpenses: display.expenses,
      visibleExpenses: display.expenses,
      categorySummaries: display.finance.categories,
      selectedExpenseCategory: "all",
      transactionSearch: "",
      publicationKey: publication.id,
      transactionsListRef: { current: null },
      categorySelectRef: { current: null },
      onClose: () => undefined,
      onSearch: () => undefined,
      onCategory: () => undefined,
      onDownloadCsv: () => undefined,
      onFindDocument: () => undefined,
    }),
  );
  return board.replace("</dialog>", `${content}</dialog>`);
}
