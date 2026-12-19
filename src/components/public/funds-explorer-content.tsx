"use client";
import { optionLabel } from "@/domain/site-settings";
import { usePublicCopy } from "./public-copy";
import { DocumentActionLabel } from "../ui/document-action-label";
import { useId, useLayoutEffect, useRef, type RefObject } from "react";
import type { PublicExpense as TermExpense } from "@/domain/amount-masking";
import { PublicMoney } from "./public-money";
import { usePublicPickerMotion } from "./morph-dialog";
import {
  ALL_FUNDS_CATEGORIES,
  EXPLORER_ALL_CATEGORIES_OPTION_VALUE,
  decodeExplorerCategoryOptionValue,
  encodeExplorerCategoryOptionValue,
  explorerCsvAriaLabel,
  explorerSpendingListAriaLabel,
  formatExpenseMeta,
  formatExplorerCategoryCaption,
  normalizeFundsCategorySelection,
  selectFundsCategory,
  type FundsCategorySelection,
} from "./funds-helpers";

type Props = {
  active: boolean;
  displayedExpenses: readonly TermExpense[];
  visibleExpenses: readonly TermExpense[];
  categorySummaries: readonly { category: string }[];
  selectedExpenseCategory: FundsCategorySelection | string;
  transactionSearch: string;
  publicationKey: string;
  transactionsListRef: RefObject<HTMLDivElement | null>;
  categorySelectRef: RefObject<HTMLSelectElement | null>;
  onClose: () => void;
  onSearch: (value: string) => void;
  onCategory: (value: FundsCategorySelection) => void;
  onDownloadCsv: () => void;
  onFindDocument: (expense: TermExpense) => void;
};
function ExpenseTransaction({
  expense,
  onFindDocument,
}: {
  expense: TermExpense;
  onFindDocument: (expense: TermExpense) => void;
}) {
  const settings = usePublicCopy();
  const idBase = useId();
  const titleId = `${idBase}-title`;
  const receiptId = `${idBase}-receipt`;
  const categoryLabel = optionLabel(settings, "financeCategories", expense.category);
  const metaText = formatExpenseMeta(categoryLabel, expense.transacted, expense.posted);
  return (
    <article className="funds-transaction" role="listitem" data-funds-transaction={expense.receipt}>
      <div className="funds-transaction-lead">
        <div className="funds-transaction-header">
          <strong id={titleId}>{expense.description}</strong>
        </div>
        <div className="funds-transaction-meta">
          <span>{metaText}</span>
        </div>
      </div>
      <div className="funds-transaction-amount">
        <strong className="funds-amount-value">
          <PublicMoney amount={expense.amountCents} />
        </strong>
      </div>
      <div className="funds-transaction-evidence">
        <span id={receiptId} className="funds-receipt-tag">
          <span className="sr-only">Receipt </span>
          {expense.receipt}
        </span>
        <a
          className="funds-find-document public-document-action"
          href={`#receipts-${encodeURIComponent(expense.receipt)}`}
          aria-describedby={`${titleId} ${receiptId}`}
          onClick={(event) => {
            event.preventDefault();
            onFindDocument(expense);
          }}
        >
          <DocumentActionLabel />
        </a>
      </div>
    </article>
  );
}

export default function FundsExplorerContent({
  active,
  displayedExpenses,
  visibleExpenses,
  categorySummaries,
  selectedExpenseCategory,
  transactionSearch,
  publicationKey,
  transactionsListRef,
  categorySelectRef,
  onClose,
  onSearch,
  onCategory,
  onDownloadCsv,
  onFindDocument,
}: Props) {
  const settings = usePublicCopy();
  usePublicPickerMotion(categorySelectRef);
  const searchRef = useRef<HTMLInputElement>(null);
  const selection = normalizeFundsCategorySelection(selectedExpenseCategory);
  const isAllCategories = selection.scope === "all";
  const selectedOptionValue = encodeExplorerCategoryOptionValue(selection);
  const hasSearch = transactionSearch.trim().length > 0;
  const hasActiveFilters = hasSearch || !isAllCategories;
  const selectedCategoryLabel = isAllCategories
    ? "All categories"
    : optionLabel(settings, "financeCategories", selection.category);
  useLayoutEffect(() => {
    if (active) searchRef.current?.focus({ preventScroll: true });
  }, [active]);
  return (
    <div className="funds-explorer-dialog-content">
      <header className="funds-explorer-dialog-header" role="presentation">
        <div>
          <h2 id="funds-explorer-title">Spending explorer</h2>
          <p
            className="funds-explorer-status"
            data-funds-transactions-count
            role="status"
            aria-live="polite"
          >
            {`${displayedExpenses.length} of ${visibleExpenses.length} records`}
            {isAllCategories
              ? " · All categories"
              : ` · ${formatExplorerCategoryCaption(selectedCategoryLabel)}`}
          </p>
        </div>
        <button
          type="button"
          className="funds-explorer-close public-dialog-close"
          aria-label="Close"
          onClick={onClose}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
            <path
              d="m6 6 12 12M18 6 6 18"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </header>

      <div className="funds-explorer-controls">
        <label className="funds-search-label" htmlFor="funds-explorer-search">
          Search spending records
        </label>
        <input
          id="funds-explorer-search"
          ref={searchRef}
          className="funds-explorer-search"
          type="search"
          value={transactionSearch}
          onChange={(event) => onSearch(event.currentTarget.value)}
          placeholder="Search descriptions or receipts"
          autoComplete="off"
        />
        <label className="funds-search-label" htmlFor="funds-explorer-category">
          Filter spending by category
        </label>
        <div className="funds-explorer-category-field">
          <select
            id="funds-explorer-category"
            ref={categorySelectRef}
            value={selectedOptionValue}
            onChange={(event) =>
              onCategory(decodeExplorerCategoryOptionValue(event.currentTarget.value))
            }
          >
            <option value={EXPLORER_ALL_CATEGORIES_OPTION_VALUE}>All categories</option>
            {categorySummaries.map((summary) => {
              const optionValue = encodeExplorerCategoryOptionValue(
                selectFundsCategory(summary.category),
              );
              return (
                <option key={optionValue} value={optionValue}>
                  {formatExplorerCategoryCaption(
                    optionLabel(settings, "financeCategories", summary.category),
                  )}
                </option>
              );
            })}
          </select>
        </div>
        <button
          type="button"
          className="funds-csv-trigger ds-button ds-button--secondary outline-btn"
          disabled={displayedExpenses.length === 0}
          onClick={() => onDownloadCsv()}
          aria-label={explorerCsvAriaLabel({
            displayedCount: displayedExpenses.length,
            category: selection,
            categoryLabel: selectedCategoryLabel,
            hasSearch,
          })}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M12 3v12m-5-5 5 5 5-5M5 17v4h14v-4"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Download CSV
        </button>
      </div>

      <div className="funds-explorer-transactions" id="funds-explorer-transactions">
        <div
          ref={transactionsListRef}
          key={publicationKey}
          id="funds-explorer-transactions-list"
          className="funds-explorer-transactions-list"
          data-funds-evidence-scroll
          role="list"
          aria-label={explorerSpendingListAriaLabel({
            category: selection,
            categoryLabel: selectedCategoryLabel,
          })}
          tabIndex={0}
        >
          {displayedExpenses.map((expense) => (
            <ExpenseTransaction
              key={expense.receipt}
              expense={expense}
              onFindDocument={onFindDocument}
            />
          ))}
          {displayedExpenses.length === 0 ? (
            <div role="listitem">
              <p className="funds-detail-note" style={{ color: "var(--ds-ink-subtle)" }}>
                {visibleExpenses.length === 0
                  ? isAllCategories
                    ? "No published expenses for this term."
                    : "No published expenses in this category."
                  : "No matching spending records. Clear your search or switch to all categories."}
              </p>
              {hasActiveFilters ? (
                <button
                  type="button"
                  className="funds-csv-trigger ds-button ds-button--secondary outline-btn"
                  style={{ marginTop: "12px", minHeight: "44px" }}
                  onClick={() => {
                    onSearch("");
                    onCategory(ALL_FUNDS_CATEGORIES);
                    searchRef.current?.focus({ preventScroll: true });
                  }}
                >
                  Reset filters
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
