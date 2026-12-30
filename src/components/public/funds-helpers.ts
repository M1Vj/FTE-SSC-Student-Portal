import type {
  PublicAmount,
  PublicCategory,
  PublicExpense,
  PublicPublication,
} from "@/domain/amount-masking";
import { optionLabel, type SiteSettings } from "@/domain/site-settings";
import { formatPublicDate } from "@/lib/public-format";

export type FundsMetricKey = "available" | "starting" | "expenditure" | "budget";

export type FundsCategorySelection =
  Readonly<{ scope: "all" }> | Readonly<{ scope: "category"; category: string }>;

export const ALL_FUNDS_CATEGORIES: FundsCategorySelection = Object.freeze({ scope: "all" });

export function selectFundsCategory(category: string): FundsCategorySelection {
  return { scope: "category", category };
}

export function isAllFundsCategories(selection: FundsCategorySelection | string): boolean {
  return typeof selection === "string" ? selection === "all" : selection.scope === "all";
}

export function isSameFundsCategorySelection(
  left: FundsCategorySelection,
  right: FundsCategorySelection,
): boolean {
  if (left.scope !== right.scope) return false;
  return left.scope === "all" || (right.scope === "category" && left.category === right.category);
}

/**
 * Normalize a legacy string selection (`"all"` for aggregate, otherwise a
 * category key) or structured `FundsCategorySelection` into a
 * `FundsCategorySelection`. Structured selections never collide with a literal
 * stored `"all"` category key.
 */
export function normalizeFundsCategorySelection(
  selection: FundsCategorySelection | string,
): FundsCategorySelection {
  if (typeof selection !== "string") return selection;
  return selection === "all" ? ALL_FUNDS_CATEGORIES : selectFundsCategory(selection);
}

export const EXPLORER_ALL_CATEGORIES_OPTION_VALUE = "all";
const EXPLORER_CATEGORY_OPTION_PREFIX = "category:";

/**
 * Bijective encoding of a category selection into a `<select>` `<option value>`
 * string. Aggregate uses `"all"`; ordinary category keys keep their exact value
 * while `"all"` and keys starting with `"category:"` are prefixed so no
 * user-defined category key can collide with aggregate or another category.
 */
export function encodeExplorerCategoryOptionValue(
  selection: FundsCategorySelection | string,
): string {
  const normalized = normalizeFundsCategorySelection(selection);
  if (normalized.scope === "all") return EXPLORER_ALL_CATEGORIES_OPTION_VALUE;
  if (
    normalized.category === EXPLORER_ALL_CATEGORIES_OPTION_VALUE ||
    normalized.category.startsWith(EXPLORER_CATEGORY_OPTION_PREFIX)
  ) {
    return `${EXPLORER_CATEGORY_OPTION_PREFIX}${normalized.category}`;
  }
  return normalized.category;
}

export function decodeExplorerCategoryOptionValue(value: string): FundsCategorySelection {
  if (value === EXPLORER_ALL_CATEGORIES_OPTION_VALUE) return ALL_FUNDS_CATEGORIES;
  if (value.startsWith(EXPLORER_CATEGORY_OPTION_PREFIX)) {
    return selectFundsCategory(value.slice(EXPLORER_CATEGORY_OPTION_PREFIX.length));
  }
  return selectFundsCategory(value);
}

export type FundsCategorySelectEventDetail = Readonly<{
  scope?: FundsCategorySelection["scope"];
  category?: string;
  previewDocuments?: boolean;
}>;

export type ParsedFundsCategorySelectEvent = Readonly<{
  selection: FundsCategorySelection;
  previewDocuments: boolean;
}>;

/**
 * Normalize a `DocumentsLibrary` / `fte-ssc:category-select` category value
 * into a structured `FundsCategorySelection`. Legacy untagged strings keep
 * `"Total"` as aggregate and treat every other non-empty string (including
 * `"all"`) as a literal category key.
 */
export function normalizeDocumentCategorySelection(
  category: FundsCategorySelection | string | null | undefined,
): FundsCategorySelection | null {
  if (!category) return null;
  if (typeof category !== "string") {
    if (category.scope === "all") return ALL_FUNDS_CATEGORIES;
    if (
      category.scope === "category" &&
      typeof category.category === "string" &&
      category.category.length > 0
    ) {
      return selectFundsCategory(category.category);
    }
    return null;
  }
  return category === "Total" ? ALL_FUNDS_CATEGORIES : selectFundsCategory(category);
}

export function buildFundsCategorySelectEventDetail(
  selection: FundsCategorySelection,
  previewDocuments = false,
): Readonly<{
  scope: FundsCategorySelection["scope"];
  category: string;
  previewDocuments: boolean;
}> {
  return selection.scope === "all"
    ? { scope: "all", category: "Total", previewDocuments }
    : { scope: "category", category: selection.category, previewDocuments };
}

export function parseFundsCategorySelectEvent(
  detail: unknown,
): ParsedFundsCategorySelectEvent | null {
  if (!detail || typeof detail !== "object") return null;
  const { scope, category, previewDocuments } = detail as {
    scope?: unknown;
    category?: unknown;
    previewDocuments?: unknown;
  };
  const shouldPreview = Boolean(previewDocuments);
  if (scope === "all") {
    return { selection: ALL_FUNDS_CATEGORIES, previewDocuments: shouldPreview };
  }
  if (scope === "category") {
    if (typeof category !== "string" || category.length === 0) return null;
    return { selection: selectFundsCategory(category), previewDocuments: shouldPreview };
  }
  if (scope !== undefined) return null;
  if (typeof category !== "string" || category.length === 0) return null;
  return {
    selection: category === "Total" ? ALL_FUNDS_CATEGORIES : selectFundsCategory(category),
    previewDocuments: shouldPreview,
  };
}

export type FundsMetricDetails = Readonly<{
  key: FundsMetricKey;
  label: string;
  percent: number | null;
  percentText: string;
  description: string;
}>;

export const SEMESTRAL_BUDGET_EXPLANATION =
  "Funds set aside for approved semester plans and projects, not yet spent.";

const phpFormatter = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Format a numeric PHP value into its whole and fractional display segments
 * using the same currency formatter as `publicAmount`, preserving a leading
 * minus sign before the peso symbol (e.g. `-₱0.50`, never `₱-0.50`).
 */
export function formatSplitPhpCurrency(value: number): { whole: string; fraction: string } {
  const normalized = Object.is(value, -0) || Math.abs(value) < 0.005 ? 0 : value;
  const formatted = phpFormatter.format(normalized);
  const dot = formatted.lastIndexOf(".");
  if (dot < 0) return { whole: formatted, fraction: ".00" };
  return { whole: formatted.slice(0, dot), fraction: formatted.slice(dot) };
}

export function formatMetricPercentText(percent: number | null): string {
  if (percent === null || !Number.isFinite(percent)) return "Unavailable";
  return `${Number.isInteger(percent) ? percent.toFixed(0) : percent.toFixed(1)}%`;
}

export function buildMetricDetails(
  key: FundsMetricKey,
  publication: Pick<PublicPublication, "funds" | "finance">,
): FundsMetricDetails {
  const spentNote = publication.funds.spentNote?.trim();
  switch (key) {
    case "available":
      return {
        key,
        label: "Available balance",
        percent: publication.finance.availablePct,
        percentText: formatMetricPercentText(publication.finance.availablePct),
        description: "Remaining funds after spending and set-aside semester plans.",
      };
    case "starting":
      return {
        key,
        label: "Starting Balance",
        percent: publication.finance.sourcePct,
        percentText: formatMetricPercentText(publication.finance.sourcePct),
        description: "Opening funds plus published inflow for this term.",
      };
    case "expenditure":
      return {
        key,
        label: "Expenditure",
        percent: publication.finance.outflowPct,
        percentText: formatMetricPercentText(publication.finance.outflowPct),
        description: spentNote
          ? `Total published council spending recorded for this term. ${spentNote}`
          : "Total published council spending recorded for this term.",
      };
    case "budget":
      return {
        key,
        label: "Semestral Budget",
        percent: publication.finance.committedPct,
        percentText: formatMetricPercentText(publication.finance.committedPct),
        description: "Funds set aside for approved semester plans, not yet spent.",
      };
  }
}

/**
 * Complete accessible label for a primary fund figure button so screen readers
 * announce unmasked amounts, masked descriptions, and unavailable values alike.
 */
export function accessibleMetricButtonLabel(label: string, amount: PublicAmount | null): string {
  const valueText =
    amount === null
      ? "Unavailable"
      : amount.masked
        ? `${amount.text}. ${amount.accessible}`
        : amount.accessible;
  return `${label}: ${valueText}. Show percentage of Starting Balance`;
}

/**
 * Fall back to the aggregate selection when a stored category selection does
 * not exist in the active publication's categories (e.g. immediately across
 * term switches). Accepts structured `FundsCategorySelection` values so a
 * literal stored `"all"` category never collides with aggregate, while
 * preserving legacy string compatibility.
 */
export function resolveSelectedCategory(
  selected: FundsCategorySelection,
  categorySummaries: readonly Pick<PublicCategory, "category">[],
): FundsCategorySelection;
export function resolveSelectedCategory(
  selected: string,
  categorySummaries: readonly Pick<PublicCategory, "category">[],
): string;
export function resolveSelectedCategory(
  selected: FundsCategorySelection | string,
  categorySummaries: readonly Pick<PublicCategory, "category">[],
): FundsCategorySelection | string;
export function resolveSelectedCategory(
  selected: FundsCategorySelection | string,
  categorySummaries: readonly Pick<PublicCategory, "category">[],
): FundsCategorySelection | string {
  if (typeof selected === "string") {
    if (selected === "all") return "all";
    return categorySummaries.some((summary) => summary.category === selected) ? selected : "all";
  }
  if (selected.scope === "all") return ALL_FUNDS_CATEGORIES;
  return categorySummaries.some((summary) => summary.category === selected.category)
    ? selected
    : ALL_FUNDS_CATEGORIES;
}

/** Only categories with a positive share belong in the proportional stacked bar. */
export function positiveShareCategories<T extends Pick<PublicCategory, "share">>(
  categories: readonly T[],
): readonly T[] {
  return categories.filter((summary) => summary.share > 0);
}

/**
 * Format a category's share label truthfully without claiming `0.0%` for a
 * tiny positive category and without probing masked amounts.
 */
export function formatCategoryShareLabel(
  summary: Pick<PublicCategory, "share" | "amountCents">,
  comparable: boolean,
): string | null {
  if (!comparable) return null;
  if (summary.share > 0 && summary.share < 0.1) return "<0.1%";
  if (summary.share === 0) {
    return summary.amountCents.cents === 0 ? "0.0%" : "<0.1%";
  }
  return `${summary.share.toFixed(1)}%`;
}

/**
 * Detect a verified discrepancy between headline Expenditure and itemized
 * published receipts. Never infers hidden amounts when masked or invents a
 * discrepancy when Expenditure is unavailable.
 */
export function hasItemizedSpendDiscrepancy(
  funds: Pick<PublicPublication["funds"], "outflowCents">,
  itemizedTotal: PublicAmount,
): boolean {
  if (funds.outflowCents?.cents === undefined || itemizedTotal.cents === undefined) {
    return false;
  }
  return funds.outflowCents.cents !== itemizedTotal.cents;
}

export function itemizedSpendNoteText(
  funds: Pick<PublicPublication["funds"], "outflowCents" | "spentNote">,
  itemizedTotal: PublicAmount,
): string | null {
  const spentNote = funds.spentNote?.trim();
  if (hasItemizedSpendDiscrepancy(funds, itemizedTotal)) {
    return spentNote
      ? `Itemized receipts below total separately from Expenditure above: ${spentNote}`
      : "Itemized receipts total below differs from Expenditure reported above.";
  }
  return spentNote || null;
}

/**
 * Filter Spending Explorer rows by category and search query using visible
 * descriptions, receipts, displayed category labels, and dates—never raw
 * stored category keys when renamed or raw amounts, so masked values cannot be
 * probed via search.
 */
export function filterExplorerExpenses(
  expenses: readonly PublicExpense[],
  category: FundsCategorySelection | string,
  query: string,
  settings?: Pick<SiteSettings, "optionLists">,
): readonly PublicExpense[] {
  const selection = normalizeFundsCategorySelection(category);
  const byCategory =
    selection.scope === "all"
      ? expenses
      : expenses.filter((expense) => expense.category === selection.category);
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery) return byCategory;
  return byCategory.filter((expense) => {
    const displayedCategory = optionLabel(settings, "financeCategories", expense.category);
    const displayedTransacted = expense.transacted ? formatPublicDate(expense.transacted) : "";
    const displayedPosted = expense.posted ? formatPublicDate(expense.posted) : "";
    const metaText = formatExpenseMeta(displayedCategory, expense.transacted, expense.posted);
    return [
      expense.description,
      expense.receipt,
      displayedCategory,
      displayedTransacted,
      displayedPosted,
      expense.transacted,
      expense.posted,
      metaText,
    ].some((field) => field.toLocaleLowerCase().includes(normalizedQuery));
  });
}

function normalizeCaptionKey(label: string): string {
  return label.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

/**
 * Disambiguate a literal category label in Spending Explorer options and status
 * only when its normalized text collides with aggregate `"All categories"`.
 * Ordinary labels (including `"all"`, `"Total"`, and custom names) remain
 * verbatim.
 */
export function formatExplorerCategoryCaption(categoryLabel: string): string {
  const trimmed = categoryLabel.trim();
  return normalizeCaptionKey(categoryLabel) === "all categories"
    ? `Category "${trimmed}"`
    : categoryLabel;
}

/**
 * Disambiguate a literal category label in Funds Overview folder captions and
 * share-bar segment labels only when its normalized text collides with
 * aggregate `"Total"`. Ordinary labels remain verbatim.
 */
export function formatOverviewCategoryCaption(categoryLabel: string): string {
  const trimmed = categoryLabel.trim();
  return normalizeCaptionKey(categoryLabel) === "total" ? `Category "${trimmed}"` : categoryLabel;
}

/**
 * Accessible name for a literal category folder button in Funds Overview.
 * Preserves ordinary labels verbatim while disambiguating literal categories
 * whose normalized display label collides with aggregate `"Total"` (or blank
 * whitespace-only labels).
 */
export function overviewCategoryAriaLabel(categoryLabel: string, share: string | null): string {
  const shareSuffix = share ? `, ${share} of spending` : "";
  const trimmed = categoryLabel.trim();
  if (!trimmed) return `Show selected category receipts${shareSuffix}`;
  if (normalizeCaptionKey(categoryLabel) === "total") {
    return `Show category "${trimmed}" receipts${shareSuffix}`;
  }
  return `Show ${categoryLabel} receipts${shareSuffix}`;
}

/**
 * Accessible label and tooltip for linked document marks in `DocumentsLibrary`.
 * Aggregate scope keeps `"Linked to Total"`, ordinary category labels keep
 * `"Linked to <label>"`, and literal categories whose normalized display label
 * collides with `"Total"` render `Linked to category "<label>"`.
 */
export function linkedFinanceCategoryAriaLabel(
  selection: FundsCategorySelection | null,
  categoryLabel?: string | null,
): string {
  if (selection === null) return "Linked to finance";
  if (selection.scope === "all") return "Linked to Total";
  const raw = categoryLabel ?? selection.category;
  const trimmed = raw.trim();
  if (!trimmed) return "Linked to selected category";
  if (normalizeCaptionKey(raw) === "total") {
    return `Linked to category "${trimmed}"`;
  }
  return `Linked to ${raw}`;
}

function selectedCategoryAriaPhrase(categoryLabel: string): string {
  const trimmed = categoryLabel.trim();
  return trimmed ? `in category "${trimmed}"` : "in selected category";
}

export function explorerCsvAriaLabel(args: {
  displayedCount: number;
  category: FundsCategorySelection | string;
  categoryLabel: string;
  hasSearch: boolean;
}): string {
  const { displayedCount, category, categoryLabel, hasSearch } = args;
  const isAll = isAllFundsCategories(category);
  if (displayedCount === 0) return "No matching expenses to download as CSV";
  if (hasSearch) {
    const noun = displayedCount === 1 ? "expense" : "expenses";
    return isAll
      ? `Download ${displayedCount} matching ${noun} as CSV`
      : `Download ${displayedCount} matching ${noun} ${selectedCategoryAriaPhrase(categoryLabel)} as CSV`;
  }
  return isAll
    ? "Download all published expenses as CSV"
    : `Download expenses ${selectedCategoryAriaPhrase(categoryLabel)} as CSV`;
}

export function explorerSpendingListAriaLabel(args: {
  category: FundsCategorySelection | string;
  categoryLabel: string;
}): string {
  const { category, categoryLabel } = args;
  return isAllFundsCategories(category)
    ? "All spending"
    : `Spending ${selectedCategoryAriaPhrase(categoryLabel)}`;
}

export function formatExpenseMeta(
  categoryLabel: string,
  transacted: string,
  posted: string,
): string {
  const rawDate = transacted.trim() || posted.trim();
  const formattedDate = rawDate ? formatPublicDate(rawDate) : "";
  return formattedDate ? `${categoryLabel} · ${formattedDate}` : categoryLabel;
}
