"use client";

import { useId, useSyncExternalStore, type CSSProperties } from "react";
import type { PublicAmount, PublicCategory, PublicExpense } from "@/domain/amount-masking";
import { optionLabel } from "@/domain/site-settings";
import { useToast } from "@/components/ui/toast";
import { formatPublicDate } from "@/lib/public-format";
import { MOBILE_RENDERING_QUERY } from "./mobile-rendering";
import { usePublicCopy } from "./public-copy";
import { PublicMoney } from "./public-money";
import {
  ALL_FUNDS_CATEGORIES,
  formatCategoryShareLabel,
  formatOverviewCategoryCaption,
  overviewCategoryAriaLabel,
  positiveShareCategories,
  selectFundsCategory,
  type FundsCategorySelection,
} from "./funds-helpers";

/** Expenses listed under an open category before the full list takes over. */
const INLINE_EXPENSES = 5;
/** Colour pairs live in public-finance.css as [data-tone]. */
const TONES = 8;

function subscribeToTouch(notify: () => void) {
  const media = window.matchMedia?.(MOBILE_RENDERING_QUERY);
  media?.addEventListener("change", notify);
  return () => media?.removeEventListener("change", notify);
}

type SpendingByCategoryProps = Readonly<{
  categories: readonly PublicCategory[];
  total: PublicAmount;
  comparable: boolean;
  selection: FundsCategorySelection;
  /** The published expenses inside the selection. */
  expenses: readonly PublicExpense[];
  onSelect: (selection: FundsCategorySelection) => void;
  /** The open category was pressed again. */
  onClose: () => void;
  onShowAll: (selection: FundsCategorySelection, trigger: HTMLButtonElement) => void;
}>;

function CategoryExpenses({
  id,
  label,
  expenses,
  onShowAll,
}: {
  id: string;
  label: string;
  expenses: readonly PublicExpense[];
  onShowAll: (trigger: HTMLButtonElement) => void;
}) {
  const showToast = useToast();
  const listed = expenses.slice(0, INLINE_EXPENSES);
  return (
    <div className="category-expenses" id={id} role="group" aria-label={`Expenses in ${label}`}>
      {listed.length ? (
        <ul>
          {listed.map((expense) => {
            const rawDate = expense.transacted.trim() || expense.posted.trim();
            return (
              <li key={expense.receipt}>
                <span className="category-expense-name">{expense.description}</span>
                <span className="category-expense-meta">
                  {rawDate ? <span>{formatPublicDate(rawDate)}</span> : null}
                  <a
                    href={`#receipts-${encodeURIComponent(expense.receipt)}`}
                    aria-label={`Receipt ${expense.receipt} for ${expense.description}`}
                    onClick={(event) => {
                      if (document.getElementById("documents")) return;
                      event.preventDefault();
                      showToast("Documents section is unavailable on this page.");
                    }}
                  >
                    Receipt
                  </a>
                </span>
                <span className="category-expense-amount">
                  <PublicMoney amount={expense.amountCents} />
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p>No published expenses in this category.</p>
      )}
      {expenses.length > listed.length ? (
        <button
          type="button"
          className="category-expenses-all"
          aria-haspopup="dialog"
          aria-controls="funds-explorer-dialog"
          onClick={(event) => onShowAll(event.currentTarget)}
        >
          Show all {expenses.length}
        </button>
      ) : null}
    </div>
  );
}

export function SpendingByCategory({
  categories,
  total,
  comparable,
  selection,
  expenses,
  onSelect,
  onClose,
  onShowAll,
}: SpendingByCategoryProps) {
  const settings = usePublicCopy();
  const baseId = useId();
  // Small shares are only a few pixels wide on a phone, too narrow to tap. There
  // the bar is a picture and the 44px rows below it are the controls.
  const barIsPicture = useSyncExternalStore(
    subscribeToTouch,
    () => window.matchMedia?.(MOBILE_RENDERING_QUERY).matches ?? false,
    () => false,
  );
  const barCategories = comparable ? positiveShareCategories(categories) : [];
  const isAllSelected = selection.scope === "all";
  const isSelected = (category: string) =>
    selection.scope === "category" && selection.category === category;
  const toggle = (category: string) =>
    isSelected(category) ? onClose() : onSelect(selectFundsCategory(category));
  const labelFor = (category: string) =>
    formatOverviewCategoryCaption(optionLabel(settings, "financeCategories", category));

  const spokenShare = (summary: PublicCategory) =>
    formatCategoryShareLabel(summary, true) === "<0.1%"
      ? "less than 0.1 percent"
      : `${summary.share.toFixed(1)} percent`;

  return (
    <div className="spending-by-category">
      {barCategories.length ? (
        <div
          className={`bar${isAllSelected ? "" : " has-active"}`}
          id="bar"
          role={barIsPicture ? "img" : "group"}
          aria-label={
            barIsPicture
              ? `Share of spending by category: ${barCategories
                  .map((summary) => `${labelFor(summary.category)}, ${spokenShare(summary)}`)
                  .join("; ")}`
              : "Share of spending by category"
          }
        >
          {barCategories.map((summary) => {
            const index = categories.indexOf(summary);
            const selected = isSelected(summary.category);
            const segment = {
              className: selected ? "seg active" : "seg",
              "data-category": summary.category,
              "data-tone": index % TONES,
              style: { "--w": summary.share } as CSSProperties,
            };
            const share = <span className="pct">{formatCategoryShareLabel(summary, true)}</span>;
            return barIsPicture ? (
              <span key={summary.category} {...segment}>
                {share}
              </span>
            ) : (
              <button
                key={summary.category}
                type="button"
                {...segment}
                aria-pressed={selected}
                aria-label={`${labelFor(summary.category)}, ${spokenShare(summary)}`}
                aria-describedby={`${baseId}-total-${index}`}
                onClick={() => toggle(summary.category)}
              >
                {share}
              </button>
            );
          })}
        </div>
      ) : null}

      <ul
        className="spending-list"
        data-funds-category-filter="true"
        aria-label="Expense categories"
      >
        {categories.map((summary, index) => {
          const share = formatCategoryShareLabel(summary, comparable);
          const label = optionLabel(settings, "financeCategories", summary.category);
          const selected = isSelected(summary.category);
          const expensesId = `${baseId}-expenses-${index}`;
          return (
            <li key={summary.category} data-category={summary.category}>
              <button
                type="button"
                className="funds-category-option"
                aria-pressed={selected}
                aria-controls={selected ? expensesId : undefined}
                data-funds-category={summary.category}
                data-tone={index % TONES}
                aria-label={overviewCategoryAriaLabel(label, share)}
                aria-describedby={`${baseId}-total-${index}`}
                onClick={() => toggle(summary.category)}
              >
                <span className="category-mark" aria-hidden="true" />
                <span className="funds-category-name">{labelFor(summary.category)}</span>
                <span className="funds-category-share">{share}</span>
                <span className="funds-category-option-total" id={`${baseId}-total-${index}`}>
                  <PublicMoney amount={summary.amountCents} />
                </span>
                <svg
                  className="category-chevron"
                  viewBox="0 0 20 20"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="m5.5 8 4.5 4.5L14.5 8"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              {selected ? (
                <CategoryExpenses
                  id={expensesId}
                  label={labelFor(summary.category)}
                  expenses={expenses}
                  onShowAll={(trigger) => onShowAll(selection, trigger)}
                />
              ) : null}
            </li>
          );
        })}
        <li className="spending-list-total" data-category="Total">
          <button
            type="button"
            className="funds-category-option"
            aria-pressed={isAllSelected}
            data-funds-category="all"
            onClick={() => onSelect(ALL_FUNDS_CATEGORIES)}
          >
            <span className="funds-category-name">Total</span>
            <span className="funds-category-share">{comparable ? "100%" : null}</span>
            <span className="funds-category-option-total">
              <PublicMoney amount={total} />
            </span>
          </button>
        </li>
      </ul>
    </div>
  );
}
