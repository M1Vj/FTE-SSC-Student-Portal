import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  publicPublication,
  type AmountMasking,
  type PublicPublication,
} from "@/domain/amount-masking";
import {
  CURRENT_PUBLICATION,
  HISTORICAL_PUBLICATION,
  PUBLIC_TERMS,
} from "@/domain/public-board-fixture";
import type { AcademicTerm, TermPublication } from "@/domain/public-board";
import {
  DEFAULT_SITE_SETTINGS,
  validateOptionLists,
  type SiteSettings,
} from "@/domain/site-settings";
import { PublicCopyProvider } from "@/components/public/public-copy";
import { ToastProvider } from "@/components/ui/toast";
import {
  ALL_FUNDS_CATEGORIES,
  EXPLORER_ALL_CATEGORIES_OPTION_VALUE,
  SEMESTRAL_BUDGET_EXPLANATION,
  accessibleMetricButtonLabel,
  buildFundsCategorySelectEventDetail,
  buildMetricDetails,
  decodeExplorerCategoryOptionValue,
  encodeExplorerCategoryOptionValue,
  explorerCsvAriaLabel,
  explorerSpendingListAriaLabel,
  filterExplorerExpenses,
  formatCategoryShareLabel,
  formatExpenseMeta,
  formatExplorerCategoryCaption,
  formatOverviewCategoryCaption,
  formatSplitPhpCurrency,
  hasItemizedSpendDiscrepancy,
  itemizedSpendNoteText,
  linkedFinanceCategoryAriaLabel,
  normalizeDocumentCategorySelection,
  overviewCategoryAriaLabel,
  parseFundsCategorySelectEvent,
  positiveShareCategories,
  resolveSelectedCategory,
  selectFundsCategory,
} from "@/components/public/funds-helpers";
import {
  DocumentsLibrary,
  getLinkedDocumentsForCategory,
} from "@/components/public/documents-library";
import {
  FundsOverview,
  expensesCsvFilename,
  filterExpensesByCategory,
} from "@/components/public/funds-overview";
import FundsExplorerContent from "@/components/public/funds-explorer-content";

vi.mock("@/components/public/morph-dialog", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/public/morph-dialog")>()),
  morphPublicDialog: (_dialog: unknown, _trigger: unknown, _open: boolean, done?: () => void) =>
    done?.(),
  disposePublicDialogMotion: vi.fn(),
  usePublicPopoverMotion: vi.fn(),
  usePublicPickerMotion: vi.fn(),
}));
vi.mock("@/components/public/section-arrival", () => ({
  useSectionArrival: vi.fn(),
}));

const MASKING_MODES: readonly AmountMasking[] = ["leading", "thousands", "all", "off"];
const MASKED_ONLY_MODES: readonly AmountMasking[] = ["leading", "thousands", "all"];
const currentTerm: AcademicTerm = { ...PUBLIC_TERMS[0], isCurrent: true };
const historicalTerm: AcademicTerm = { ...PUBLIC_TERMS[1], isCurrent: false };

function customSettingsWithRenamedCategory(): SiteSettings {
  const baseLists = DEFAULT_SITE_SETTINGS.optionLists!;
  return {
    ...DEFAULT_SITE_SETTINGS,
    optionLists: {
      ...baseLists,
      financeCategories: baseLists.financeCategories.map((option) =>
        option.value === "Operations" ? { ...option, label: "Campus Logistics" } : option,
      ),
    },
  };
}

function visibleTextFromMarkup(markup: string): string {
  return markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}

describe("R27 public funds helpers", () => {
  it("formats negative, sub-peso negative, zero, and positive PHP split currency cleanly", () => {
    expect(formatSplitPhpCurrency(-30)).toEqual({ whole: "-₱30", fraction: ".00" });
    expect(formatSplitPhpCurrency(-0.5)).toEqual({ whole: "-₱0", fraction: ".50" });
    expect(formatSplitPhpCurrency(-1234.56)).toEqual({ whole: "-₱1,234", fraction: ".56" });
    expect(formatSplitPhpCurrency(-0)).toEqual({ whole: "₱0", fraction: ".00" });
    expect(formatSplitPhpCurrency(-0.004)).toEqual({ whole: "₱0", fraction: ".00" });
    expect(formatSplitPhpCurrency(8235.2)).toEqual({ whole: "₱8,235", fraction: ".20" });
  });

  it("provides plain-language metric explanations without banned jargon", () => {
    const pub = publicPublication(
      {
        ...CURRENT_PUBLICATION,
        funds: {
          ...CURRENT_PUBLICATION.funds,
          outflowCents: 105_000_00,
          spentNote: "Includes reconciled late posting.",
        },
      },
      "leading",
    );

    for (const key of ["available", "starting", "expenditure", "budget"] as const) {
      const details = buildMetricDetails(key, pub);
      expect(details.description.length).toBeGreaterThan(10);
      expect(details.description).not.toMatch(
        /\b(?:Source pool|Published spend|Committed|Approved obligations)\b/i,
      );
    }

    expect(buildMetricDetails("starting", pub).label).toBe("Starting Balance");
    expect(buildMetricDetails("expenditure", pub).description).toContain(
      "Includes reconciled late posting.",
    );
    expect(buildMetricDetails("budget", pub).description).toContain("set aside");
    expect(SEMESTRAL_BUDGET_EXPLANATION).not.toMatch(/Approved obligations|Committed/i);
  });

  it.each(MASKING_MODES)(
    "includes truthful value or Unavailable in metric aria-labels for %s mode",
    (mode) => {
      const pub = publicPublication(CURRENT_PUBLICATION, mode);
      const availableLabel = accessibleMetricButtonLabel(
        "Available balance",
        pub.funds.availableCents,
      );
      const missingLabel = accessibleMetricButtonLabel("Starting Balance", null);

      if (mode === "off") {
        expect(availableLabel).toContain("₱8,235.20");
      } else {
        expect(availableLabel).toContain("Amount hidden");
        expect(availableLabel).not.toContain("8,235");
        expect(availableLabel).not.toContain("8235");
      }
      expect(missingLabel).toBe(
        "Starting Balance: Unavailable. Show percentage of Starting Balance",
      );
    },
  );

  it("falls back to all categories when switching to a term without the prior category", () => {
    const historicalCategories = publicPublication(HISTORICAL_PUBLICATION, "off").finance
      .categories;
    expect(resolveSelectedCategory("Training", historicalCategories)).toBe("all");
    expect(resolveSelectedCategory("Events", historicalCategories)).toBe("Events");
    expect(resolveSelectedCategory("all", historicalCategories)).toBe("all");
  });

  it("omits zero-share categories from the stacked bar and reports tiny shares truthfully without probing masked amounts", () => {
    const tinyFixture: TermPublication = {
      ...CURRENT_PUBLICATION,
      expenses: [
        { ...CURRENT_PUBLICATION.expenses[0], amountCents: 1_000_000_00 },
        {
          ...CURRENT_PUBLICATION.expenses[1],
          receipt: "OR-TINY",
          category: "Operations",
          amountCents: 100,
        },
        {
          ...CURRENT_PUBLICATION.expenses[2],
          receipt: "OR-ZERO",
          category: "Zero Cat",
          amountCents: 0,
        },
      ],
    };

    const unmasked = publicPublication(tinyFixture, "off");
    const barCats = positiveShareCategories(unmasked.finance.categories);
    expect(barCats.map((c) => c.category)).toEqual([CURRENT_PUBLICATION.expenses[0].category]);

    const tiny = unmasked.finance.categories.find((c) => c.category === "Operations")!;
    const zero = unmasked.finance.categories.find((c) => c.category === "Zero Cat")!;
    expect(formatCategoryShareLabel(tiny, true)).toBe("<0.1%");
    expect(formatCategoryShareLabel(zero, true)).toBe("0.0%");
    expect(formatCategoryShareLabel(tiny, false)).toBeNull();
    expect(formatCategoryShareLabel({ ...tiny, share: 0.04 }, true)).toBe("<0.1%");

    // In every masked mode, rounded-to-zero shares report "<0.1%" uniformly
    // without falsely claiming "0.0%" on tiny spend and without probing masked text.
    for (const mode of MASKED_ONLY_MODES) {
      const masked = publicPublication(tinyFixture, mode);
      const maskedTiny = masked.finance.categories.find((c) => c.category === "Operations")!;
      const maskedZero = masked.finance.categories.find((c) => c.category === "Zero Cat")!;
      expect(formatCategoryShareLabel(maskedTiny, true)).toBe("<0.1%");
      expect(formatCategoryShareLabel(maskedZero, true)).toBe("<0.1%");
    }
  });

  it("reports verified discrepancies only when unmasked amounts differ and never infers hidden amounts or invents discrepancies when unavailable", () => {
    const unmaskedDiffWithNote = publicPublication(
      {
        ...CURRENT_PUBLICATION,
        funds: {
          ...CURRENT_PUBLICATION.funds,
          outflowCents: 105_000_00,
          spentNote: "Includes reconciled late posting.",
        },
      },
      "off",
    );
    expect(
      hasItemizedSpendDiscrepancy(unmaskedDiffWithNote.funds, unmaskedDiffWithNote.finance.total),
    ).toBe(true);
    expect(
      itemizedSpendNoteText(unmaskedDiffWithNote.funds, unmaskedDiffWithNote.finance.total),
    ).toBe(
      "Itemized receipts below total separately from Expenditure above: Includes reconciled late posting.",
    );

    const unmaskedEqualWithNote = publicPublication(
      {
        ...CURRENT_PUBLICATION,
        funds: {
          ...CURRENT_PUBLICATION.funds,
          spentNote: "Verified against treasurer ledger.",
        },
      },
      "off",
    );
    expect(
      hasItemizedSpendDiscrepancy(unmaskedEqualWithNote.funds, unmaskedEqualWithNote.finance.total),
    ).toBe(false);
    expect(
      itemizedSpendNoteText(unmaskedEqualWithNote.funds, unmaskedEqualWithNote.finance.total),
    ).toBe("Verified against treasurer ledger.");

    // Unavailable Expenditure (null) must never invent a discrepancy.
    for (const mode of MASKING_MODES) {
      const unavailableWithNote = publicPublication(
        {
          ...CURRENT_PUBLICATION,
          funds: {
            ...CURRENT_PUBLICATION.funds,
            outflowCents: null,
            spentNote: "Pending final bank reconciliation.",
          },
        },
        mode,
      );
      expect(
        hasItemizedSpendDiscrepancy(unavailableWithNote.funds, unavailableWithNote.finance.total),
      ).toBe(false);
      expect(
        itemizedSpendNoteText(unavailableWithNote.funds, unavailableWithNote.finance.total),
      ).toBe("Pending final bank reconciliation.");

      const unavailableNoNote = publicPublication(
        {
          ...CURRENT_PUBLICATION,
          funds: {
            ...CURRENT_PUBLICATION.funds,
            outflowCents: null,
          },
        },
        mode,
      );
      expect(
        hasItemizedSpendDiscrepancy(unavailableNoNote.funds, unavailableNoNote.finance.total),
      ).toBe(false);
      expect(
        itemizedSpendNoteText(unavailableNoNote.funds, unavailableNoNote.finance.total),
      ).toBeNull();
    }

    // Masked modes must never infer hidden amounts to claim a discrepancy.
    for (const mode of MASKED_ONLY_MODES) {
      const maskedWithNote = publicPublication(
        {
          ...CURRENT_PUBLICATION,
          funds: {
            ...CURRENT_PUBLICATION.funds,
            outflowCents: 105_000_00,
            spentNote: "Includes reconciled late posting.",
          },
        },
        mode,
      );
      expect(hasItemizedSpendDiscrepancy(maskedWithNote.funds, maskedWithNote.finance.total)).toBe(
        false,
      );
      expect(itemizedSpendNoteText(maskedWithNote.funds, maskedWithNote.finance.total)).toBe(
        "Includes reconciled late posting.",
      );

      const maskedMatching = publicPublication(CURRENT_PUBLICATION, mode);
      expect(hasItemizedSpendDiscrepancy(maskedMatching.funds, maskedMatching.finance.total)).toBe(
        false,
      );
      expect(itemizedSpendNoteText(maskedMatching.funds, maskedMatching.finance.total)).toBeNull();
    }
  });

  it("matches displayed category labels and formatted dates in search without matching hidden raw category keys or probing masked amounts", () => {
    const settings = customSettingsWithRenamedCategory();
    const pub = publicPublication(
      {
        ...CURRENT_PUBLICATION,
        expenses: [
          {
            ...CURRENT_PUBLICATION.expenses[0],
            receipt: "OR-ISO-1",
            category: "Operations",
            description: "Printer ink refill",
            transacted: "2026-08-05",
            posted: "2026-08-07",
            amountCents: 1_245_000,
          },
        ],
      },
      "leading",
    );

    expect(filterExplorerExpenses(pub.expenses, "all", "campus logistics", settings)).toHaveLength(
      1,
    );
    expect(filterExplorerExpenses(pub.expenses, "all", "operations", settings)).toHaveLength(0);
    expect(filterExplorerExpenses(pub.expenses, "all", "5 aug 2026", settings)).toHaveLength(1);
    expect(filterExplorerExpenses(pub.expenses, "all", "12450", settings)).toHaveLength(0);
    expect(filterExplorerExpenses(pub.expenses, "all", "12,450", settings)).toHaveLength(0);
  });

  it("builds displayed-category and filtered CSV filenames distinct from complete exports without raw query text", () => {
    expect(expensesCsvFilename("ay-2026-2027-first-semester", "all")).toBe(
      "fte-ssc-expenses-ay-2026-2027-first-semester.csv",
    );
    expect(expensesCsvFilename("ay-2026-2027-first-semester", "Campus Logistics")).toBe(
      "fte-ssc-expenses-ay-2026-2027-first-semester-campus-logistics.csv",
    );
    expect(expensesCsvFilename("ay-2026-2027-first-semester", "all", { filtered: true })).toBe(
      "fte-ssc-expenses-ay-2026-2027-first-semester-filtered.csv",
    );
    expect(
      expensesCsvFilename("ay-2026-2027-first-semester", "Campus Logistics", { filtered: true }),
    ).toBe("fte-ssc-expenses-ay-2026-2027-first-semester-campus-logistics-filtered.csv");
    expect(expensesCsvFilename("ay-2026-2027-first-semester", "###")).not.toBe(
      expensesCsvFilename("ay-2026-2027-first-semester", "all"),
    );
  });

  it("uses explicit scope to avoid reserved-label CSV filename collisions while preserving ordinary names", () => {
    const slug = "ay-2026-2027-first-semester";
    const allCategories = expensesCsvFilename(slug, undefined, { scope: "all" });
    const searchedAll = expensesCsvFilename(slug, undefined, { scope: "all", filtered: true });
    const categoryAll = expensesCsvFilename(slug, "all", { scope: "category" });
    const categoryAllSearched = expensesCsvFilename(slug, "all", {
      scope: "category",
      filtered: true,
    });
    const categoryFiltered = expensesCsvFilename(slug, "Filtered", { scope: "category" });
    const categoryFilteredSearched = expensesCsvFilename(slug, "Filtered", {
      scope: "category",
      filtered: true,
    });
    const categoryFilteredCategory = expensesCsvFilename(slug, "Filtered Category", {
      scope: "category",
    });
    const categoryFilteredDoubleDash = expensesCsvFilename(slug, "Filtered--Category", {
      scope: "category",
    });
    const campusLogistics = expensesCsvFilename(slug, "Campus Logistics", { scope: "category" });
    const campusLogisticsSearched = expensesCsvFilename(slug, "Campus Logistics", {
      scope: "category",
      filtered: true,
    });
    const campusLogisticsFiltered = expensesCsvFilename(slug, "Campus Logistics Filtered", {
      scope: "category",
    });
    const campusLogisticsFilteredSearched = expensesCsvFilename(slug, "Campus Logistics Filtered", {
      scope: "category",
      filtered: true,
    });

    // Ordinary filenames remain unchanged.
    expect(allCategories).toBe("fte-ssc-expenses-ay-2026-2027-first-semester.csv");
    expect(searchedAll).toBe("fte-ssc-expenses-ay-2026-2027-first-semester-filtered.csv");
    expect(campusLogistics).toBe(
      "fte-ssc-expenses-ay-2026-2027-first-semester-campus-logistics.csv",
    );
    expect(campusLogisticsSearched).toBe(
      "fte-ssc-expenses-ay-2026-2027-first-semester-campus-logistics-filtered.csv",
    );

    // Colliding category display labels stay distinct from all-categories and searched exports.
    expect(categoryAll).toBe("fte-ssc-expenses-ay-2026-2027-first-semester-all.csv");
    expect(categoryAll).not.toBe(allCategories);
    expect(categoryAllSearched).not.toBe(searchedAll);
    expect(categoryFiltered).not.toBe(searchedAll);
    expect(categoryFilteredSearched).not.toBe(categoryFiltered);
    expect(categoryFiltered).not.toBe(categoryFilteredCategory);
    expect(categoryFiltered).not.toBe(categoryFilteredDoubleDash);
    expect(campusLogisticsFiltered).not.toBe(campusLogisticsSearched);
    expect(campusLogisticsFilteredSearched).not.toBe(campusLogisticsFiltered);

    const allNames = [
      allCategories,
      searchedAll,
      categoryAll,
      categoryAllSearched,
      categoryFiltered,
      categoryFilteredSearched,
      categoryFilteredCategory,
      categoryFilteredDoubleDash,
      campusLogistics,
      campusLogisticsSearched,
      campusLogisticsFiltered,
      campusLogisticsFilteredSearched,
    ];
    expect(new Set(allNames).size).toBe(allNames.length);
  });

  it("formats expense meta without dangling separators and labels filtered CSV downloads accurately", () => {
    expect(formatExpenseMeta("Operations", "", "")).toBe("Operations");
    expect(formatExpenseMeta("Operations", "", "2026-08-07")).toBe("Operations · 7 Aug 2026");
    expect(formatExpenseMeta("Operations", "2026-08-05", "")).toBe("Operations · 5 Aug 2026");

    expect(
      explorerCsvAriaLabel({
        displayedCount: 0,
        category: "all",
        categoryLabel: "All categories",
        hasSearch: true,
      }),
    ).toBe("No matching expenses to download as CSV");
    expect(
      explorerCsvAriaLabel({
        displayedCount: 1,
        category: "all",
        categoryLabel: "All categories",
        hasSearch: true,
      }),
    ).toBe("Download 1 matching expense as CSV");
    expect(
      explorerCsvAriaLabel({
        displayedCount: 2,
        category: "Operations",
        categoryLabel: "Campus Logistics",
        hasSearch: true,
      }),
    ).toBe('Download 2 matching expenses in category "Campus Logistics" as CSV');
    expect(
      explorerCsvAriaLabel({
        displayedCount: 3,
        category: "Training",
        categoryLabel: "Training",
        hasSearch: false,
      }),
    ).toBe('Download expenses in category "Training" as CSV');
    expect(
      explorerCsvAriaLabel({
        displayedCount: 1,
        category: selectFundsCategory("   "),
        categoryLabel: "   ",
        hasSearch: false,
      }),
    ).toBe("Download expenses in selected category as CSV");
    expect(
      explorerCsvAriaLabel({
        displayedCount: 1,
        category: selectFundsCategory("   "),
        categoryLabel: "   ",
        hasSearch: true,
      }),
    ).toBe("Download 1 matching expense in selected category as CSV");

    expect(
      explorerSpendingListAriaLabel({
        category: ALL_FUNDS_CATEGORIES,
        categoryLabel: "All categories",
      }),
    ).toBe("All spending");
    expect(
      explorerSpendingListAriaLabel({
        category: "all",
        categoryLabel: "All categories",
      }),
    ).toBe("All spending");
    expect(
      explorerSpendingListAriaLabel({
        category: selectFundsCategory("Operations"),
        categoryLabel: "Campus Logistics",
      }),
    ).toBe('Spending in category "Campus Logistics"');
    expect(
      explorerSpendingListAriaLabel({
        category: selectFundsCategory("   "),
        categoryLabel: "   ",
      }),
    ).toBe("Spending in selected category");
  });

  it("keeps aggregate selection distinct from literal stored 'all' and arbitrary category keys across helpers and option encodings", () => {
    const baseLists = DEFAULT_SITE_SETTINGS.optionLists!;
    const literalAllSettings: SiteSettings = {
      ...DEFAULT_SITE_SETTINGS,
      optionLists: {
        ...baseLists,
        financeCategories: [
          ...baseLists.financeCategories,
          { value: "all", label: "General Pool", archived: false },
          { value: "category:all", label: "Prefixed All", archived: false },
        ],
      },
    };
    expect(validateOptionLists(literalAllSettings.optionLists)).toEqual([]);

    const pub = publicPublication(
      {
        ...CURRENT_PUBLICATION,
        expenses: [
          {
            ...CURRENT_PUBLICATION.expenses[0],
            receipt: "OR-KEY-01",
            category: "all",
            description: "Council ledger supplies",
            transacted: "2026-08-05",
            posted: "2026-08-07",
            amountCents: 150_000,
          },
          {
            ...CURRENT_PUBLICATION.expenses[1],
            receipt: "OR-KEY-TR",
            category: "Training",
            description: "Workshop kits",
            transacted: "2026-08-08",
            posted: "2026-08-09",
            amountCents: 250_000,
          },
          {
            ...CURRENT_PUBLICATION.expenses[2],
            receipt: "OR-KEY-CAT03",
            category: "category:all",
            description: "Prefixed reserve item",
            transacted: "2026-08-10",
            posted: "2026-08-11",
            amountCents: 100_000,
          },
        ],
      },
      "leading",
    );

    const historicalCategories = publicPublication(HISTORICAL_PUBLICATION, "off").finance
      .categories;
    const allKeySelection = selectFundsCategory("all");
    const prefixedKeySelection = selectFundsCategory("category:all");

    // Structured resolution separates aggregate from literal stored "all" and falls back when missing.
    expect(resolveSelectedCategory(ALL_FUNDS_CATEGORIES, pub.finance.categories)).toEqual(
      ALL_FUNDS_CATEGORIES,
    );
    expect(resolveSelectedCategory(allKeySelection, pub.finance.categories)).toEqual(
      allKeySelection,
    );
    expect(resolveSelectedCategory(allKeySelection, historicalCategories)).toEqual(
      ALL_FUNDS_CATEGORIES,
    );

    // Filtering separates aggregate from literal stored "all" and prefixed keys.
    expect(
      filterExpensesByCategory(pub.expenses, ALL_FUNDS_CATEGORIES).map((e) => e.receipt),
    ).toEqual(["OR-KEY-01", "OR-KEY-TR", "OR-KEY-CAT03"]);
    expect(filterExpensesByCategory(pub.expenses, allKeySelection).map((e) => e.receipt)).toEqual([
      "OR-KEY-01",
    ]);
    expect(
      filterExpensesByCategory(pub.expenses, prefixedKeySelection).map((e) => e.receipt),
    ).toEqual(["OR-KEY-CAT03"]);

    // Explorer search respects literal stored "all" category scope and displayed labels without leaking raw key "all".
    expect(
      filterExplorerExpenses(pub.expenses, ALL_FUNDS_CATEGORIES, "", literalAllSettings),
    ).toHaveLength(3);
    expect(
      filterExplorerExpenses(pub.expenses, allKeySelection, "", literalAllSettings).map(
        (e) => e.receipt,
      ),
    ).toEqual(["OR-KEY-01"]);
    expect(
      filterExplorerExpenses(pub.expenses, allKeySelection, "general pool", literalAllSettings),
    ).toHaveLength(1);
    expect(
      filterExplorerExpenses(pub.expenses, allKeySelection, "all", literalAllSettings),
    ).toHaveLength(0);
    expect(
      filterExplorerExpenses(pub.expenses, allKeySelection, "workshop", literalAllSettings),
    ).toHaveLength(0);

    // CSV and list aria-labels distinguish aggregate from literal stored "all" / "all published" / "All".
    const aggregateCsvLabel = explorerCsvAriaLabel({
      displayedCount: 3,
      category: ALL_FUNDS_CATEGORIES,
      categoryLabel: "All categories",
      hasSearch: false,
    });
    const literalAllCsvLabel = explorerCsvAriaLabel({
      displayedCount: 1,
      category: allKeySelection,
      categoryLabel: "all",
      hasSearch: false,
    });
    const literalAllPublishedCsvLabel = explorerCsvAriaLabel({
      displayedCount: 1,
      category: selectFundsCategory("all published"),
      categoryLabel: "all published",
      hasSearch: false,
    });
    expect(aggregateCsvLabel).toBe("Download all published expenses as CSV");
    expect(literalAllCsvLabel).toBe('Download expenses in category "all" as CSV');
    expect(literalAllPublishedCsvLabel).toBe(
      'Download expenses in category "all published" as CSV',
    );
    expect(literalAllCsvLabel).not.toBe(aggregateCsvLabel);
    expect(literalAllPublishedCsvLabel).not.toBe(aggregateCsvLabel);
    expect(
      explorerCsvAriaLabel({
        displayedCount: 1,
        category: allKeySelection,
        categoryLabel: "all",
        hasSearch: true,
      }),
    ).toBe('Download 1 matching expense in category "all" as CSV');

    const aggregateListLabel = explorerSpendingListAriaLabel({
      category: ALL_FUNDS_CATEGORIES,
      categoryLabel: "All categories",
    });
    const literalAllListLabel = explorerSpendingListAriaLabel({
      category: allKeySelection,
      categoryLabel: "all",
    });
    const literalCapitalAllListLabel = explorerSpendingListAriaLabel({
      category: selectFundsCategory("All"),
      categoryLabel: "All",
    });
    expect(aggregateListLabel).toBe("All spending");
    expect(literalAllListLabel).toBe('Spending in category "all"');
    expect(literalCapitalAllListLabel).toBe('Spending in category "All"');
    expect(literalAllListLabel.toLowerCase()).not.toBe(aggregateListLabel.toLowerCase());
    expect(literalCapitalAllListLabel.toLowerCase()).not.toBe(aggregateListLabel.toLowerCase());

    // Option value encoding is bijective across aggregate and arbitrary user keys without restricting key names.
    const selections = [
      ALL_FUNDS_CATEGORIES,
      selectFundsCategory("all"),
      selectFundsCategory("category:all"),
      selectFundsCategory("category:category:all"),
      selectFundsCategory("category:Training"),
      selectFundsCategory("Training"),
      selectFundsCategory("Total"),
      selectFundsCategory(""),
    ];
    const encoded = selections.map((selection) => encodeExplorerCategoryOptionValue(selection));
    expect(new Set(encoded).size).toBe(selections.length);
    expect(encoded[0]).toBe(EXPLORER_ALL_CATEGORIES_OPTION_VALUE);
    expect(encoded[5]).toBe("Training");
    for (let index = 0; index < selections.length; index++) {
      expect(decodeExplorerCategoryOptionValue(encoded[index]!)).toEqual(selections[index]);
    }
  });

  it("discriminates explicit aggregate Total from literal stored category 'Total' in event payloads and document linking while preserving legacy untagged payloads", () => {
    const aggDetail = buildFundsCategorySelectEventDetail(ALL_FUNDS_CATEGORIES, true);
    const literalTotalDetail = buildFundsCategorySelectEventDetail(
      selectFundsCategory("Total"),
      true,
    );
    const literalAllDetail = buildFundsCategorySelectEventDetail(selectFundsCategory("all"), false);

    expect(aggDetail).toEqual({ scope: "all", category: "Total", previewDocuments: true });
    expect(literalTotalDetail).toEqual({
      scope: "category",
      category: "Total",
      previewDocuments: true,
    });
    expect(literalAllDetail).toEqual({
      scope: "category",
      category: "all",
      previewDocuments: false,
    });

    // Parsing explicit scope payloads keeps aggregate and literal "Total" distinct.
    expect(parseFundsCategorySelectEvent(aggDetail)).toEqual({
      selection: ALL_FUNDS_CATEGORIES,
      previewDocuments: true,
    });
    expect(parseFundsCategorySelectEvent(literalTotalDetail)).toEqual({
      selection: selectFundsCategory("Total"),
      previewDocuments: true,
    });
    expect(parseFundsCategorySelectEvent(literalAllDetail)).toEqual({
      selection: selectFundsCategory("all"),
      previewDocuments: false,
    });

    // Legacy untagged payloads keep "Total" as aggregate and every other key (including "all") as literal.
    expect(parseFundsCategorySelectEvent({ category: "Total", previewDocuments: true })).toEqual({
      selection: ALL_FUNDS_CATEGORIES,
      previewDocuments: true,
    });
    expect(parseFundsCategorySelectEvent({ category: "all", previewDocuments: true })).toEqual({
      selection: selectFundsCategory("all"),
      previewDocuments: true,
    });
    expect(parseFundsCategorySelectEvent({ category: "Other", previewDocuments: false })).toEqual({
      selection: selectFundsCategory("Other"),
      previewDocuments: false,
    });

    // Invalid or empty payloads fail closed.
    expect(parseFundsCategorySelectEvent(null)).toBeNull();
    expect(parseFundsCategorySelectEvent({})).toBeNull();
    expect(parseFundsCategorySelectEvent({ category: "" })).toBeNull();
    expect(parseFundsCategorySelectEvent({ scope: "category" })).toBeNull();
    expect(parseFundsCategorySelectEvent({ scope: "category", category: "" })).toBeNull();
    expect(parseFundsCategorySelectEvent({ scope: "unknown", category: "Total" })).toBeNull();
    expect(normalizeDocumentCategorySelection(null)).toBeNull();
    expect(normalizeDocumentCategorySelection("")).toBeNull();
    expect(normalizeDocumentCategorySelection("Total")).toEqual(ALL_FUNDS_CATEGORIES);
    expect(normalizeDocumentCategorySelection("all")).toEqual(selectFundsCategory("all"));

    expect(
      explorerCsvAriaLabel({
        displayedCount: 1,
        category: selectFundsCategory("Total"),
        categoryLabel: "Total",
        hasSearch: false,
      }),
    ).toBe('Download expenses in category "Total" as CSV');
    expect(
      explorerSpendingListAriaLabel({
        category: selectFundsCategory("Total"),
        categoryLabel: "Total",
      }),
    ).toBe('Spending in category "Total"');

    const totalScopeBase = publicPublication(
      {
        ...CURRENT_PUBLICATION,
        expenses: [
          {
            ...CURRENT_PUBLICATION.expenses[0],
            receipt: "R1",
            category: "Total",
            description: "Literal total receipt",
            amountCents: 100_000,
          },
          {
            ...CURRENT_PUBLICATION.expenses[1],
            receipt: "R2",
            category: "Other",
            description: "Other category receipt",
            amountCents: 200_000,
          },
          {
            ...CURRENT_PUBLICATION.expenses[2],
            receipt: "R3",
            category: "all",
            description: "Literal all receipt",
            amountCents: 50_000,
          },
        ],
      },
      "off",
    );
    const totalScopePub: PublicPublication = {
      ...totalScopeBase,
      projectDocumentLinks: [
        { receipts: ["R1"], documentIds: ["TotalDoc"] },
        { receipts: ["R2"], documentIds: ["OtherDoc"] },
        { receipts: ["R3"], documentIds: ["AllDoc"] },
      ],
    };

    expect(
      [...getLinkedDocumentsForCategory(totalScopePub, selectFundsCategory("Total"))].sort(),
    ).toEqual(["R1", "TotalDoc"]);
    expect([...getLinkedDocumentsForCategory(totalScopePub, ALL_FUNDS_CATEGORIES)].sort()).toEqual([
      "AllDoc",
      "OtherDoc",
      "R1",
      "R2",
      "R3",
      "TotalDoc",
    ]);
    expect([...getLinkedDocumentsForCategory(totalScopePub, "Total")].sort()).toEqual([
      "AllDoc",
      "OtherDoc",
      "R1",
      "R2",
      "R3",
      "TotalDoc",
    ]);
    expect([...getLinkedDocumentsForCategory(totalScopePub, "all")].sort()).toEqual([
      "AllDoc",
      "R3",
    ]);
    expect(
      [...getLinkedDocumentsForCategory(totalScopePub, selectFundsCategory("Other"))].sort(),
    ).toEqual(["OtherDoc", "R2"]);
    expect([...getLinkedDocumentsForCategory(totalScopePub, null)]).toEqual([]);
  });

  it("disambiguates colliding captions across explorer, overview, and linked marks including case and whitespace variants while preserving ordinary labels", () => {
    // Explorer options & status: only normalized "all categories" collides with aggregate.
    expect(formatExplorerCategoryCaption("All categories")).toBe('Category "All categories"');
    expect(formatExplorerCategoryCaption("all categories")).toBe('Category "all categories"');
    expect(formatExplorerCategoryCaption("ALL CATEGORIES")).toBe('Category "ALL CATEGORIES"');
    expect(formatExplorerCategoryCaption("  all   categories  ")).toBe(
      'Category "all   categories"',
    );
    expect(formatExplorerCategoryCaption("All\tcategories")).toBe('Category "All\tcategories"');
    expect(formatExplorerCategoryCaption("All\u00a0categories")).toBe(
      'Category "All\u00a0categories"',
    );
    for (const ordinary of [
      "all",
      "All",
      "Total",
      "General Pool",
      "All categories pool",
      "Training",
    ]) {
      expect(formatExplorerCategoryCaption(ordinary)).toBe(ordinary);
    }

    // Overview folder caption & aria-label: only normalized "total" collides with aggregate Total.
    expect(formatOverviewCategoryCaption("Total")).toBe('Category "Total"');
    expect(formatOverviewCategoryCaption("total")).toBe('Category "total"');
    expect(formatOverviewCategoryCaption("  TOTAL  ")).toBe('Category "TOTAL"');
    expect(formatOverviewCategoryCaption("\tTotal\u00a0")).toBe('Category "Total"');
    expect(overviewCategoryAriaLabel("Total", "28.6%")).toBe(
      'Show category "Total" receipts, 28.6% of spending',
    );
    expect(overviewCategoryAriaLabel("  total  ", null)).toBe('Show category "total" receipts');
    expect(overviewCategoryAriaLabel("   ", "5.0%")).toBe(
      "Show selected category receipts, 5.0% of spending",
    );
    expect(overviewCategoryAriaLabel("   ", null)).toBe("Show selected category receipts");
    for (const ordinary of [
      "Reserve Total",
      "General Pool",
      "Student support",
      "all",
      "All categories",
    ]) {
      expect(formatOverviewCategoryCaption(ordinary)).toBe(ordinary);
      expect(overviewCategoryAriaLabel(ordinary, "20.0%")).toBe(
        `Show ${ordinary} receipts, 20.0% of spending`,
      );
      expect(overviewCategoryAriaLabel(ordinary, null)).toBe(`Show ${ordinary} receipts`);
    }

    // Linked document marks: aggregate stays "Linked to Total", colliding literal "total" disambiguates, ordinary labels stay verbatim.
    expect(linkedFinanceCategoryAriaLabel(null)).toBe("Linked to finance");
    expect(linkedFinanceCategoryAriaLabel(ALL_FUNDS_CATEGORIES)).toBe("Linked to Total");
    expect(linkedFinanceCategoryAriaLabel(ALL_FUNDS_CATEGORIES, "Total")).toBe("Linked to Total");
    expect(linkedFinanceCategoryAriaLabel(ALL_FUNDS_CATEGORIES, "Reserve Total")).toBe(
      "Linked to Total",
    );
    expect(linkedFinanceCategoryAriaLabel(selectFundsCategory("Total"))).toBe(
      'Linked to category "Total"',
    );
    expect(linkedFinanceCategoryAriaLabel(selectFundsCategory("Total"), "Total")).toBe(
      'Linked to category "Total"',
    );
    expect(linkedFinanceCategoryAriaLabel(selectFundsCategory("Beta"), "Total")).toBe(
      'Linked to category "Total"',
    );
    expect(linkedFinanceCategoryAriaLabel(selectFundsCategory("Beta"), "total")).toBe(
      'Linked to category "total"',
    );
    expect(linkedFinanceCategoryAriaLabel(selectFundsCategory("Beta"), "  TOTAL  ")).toBe(
      'Linked to category "TOTAL"',
    );
    expect(linkedFinanceCategoryAriaLabel(selectFundsCategory("Beta"), "\tTotal\u00a0")).toBe(
      'Linked to category "Total"',
    );
    expect(linkedFinanceCategoryAriaLabel(selectFundsCategory("   "), "   ")).toBe(
      "Linked to selected category",
    );
    for (const ordinary of [
      "Reserve Total",
      "General Pool",
      "Student support",
      "Finance",
      "All categories",
      "all",
    ]) {
      expect(linkedFinanceCategoryAriaLabel(selectFundsCategory("Custom"), ordinary)).toBe(
        `Linked to ${ordinary}`,
      );
    }
  });
});

describe("R27 public funds SSR & accessibility contracts", () => {
  it("renders truthful aria-labels, accessible category totals, no false aria-controls on non-dialog filters, and plain-language visible copy", () => {
    const pub = publicPublication(CURRENT_PUBLICATION, "off");
    const markup = renderToStaticMarkup(
      createElement(FundsOverview, { publication: pub, term: currentTerm }),
    );

    expect(markup).toContain(
      'aria-label="Available balance: ₱8,235.20. Show percentage of Starting Balance"',
    );
    expect(markup).toContain(
      'aria-label="Starting Balance: ₱135,000.00. Show percentage of Starting Balance"',
    );
    expect(markup).toContain('aria-controls="metricPopover"');
    expect(markup).toContain('aria-controls="commitPopover"');
    expect(markup).toContain('class="source-merge" role="note"');
    expect(markup).toContain('<span class="sr-only">plus</span>');
    expect(markup).toContain('<span class="sr-only">minus</span>');
    expect(markup).toContain('<span class="sr-only">equals</span>');
    expect(markup).toContain(SEMESTRAL_BUDGET_EXPLANATION);

    // Check visible text (not CSS class names like "math-box committed") for banned jargon.
    const visibleText = visibleTextFromMarkup(markup);
    expect(visibleText).not.toContain("Approved obligations");
    expect(visibleText).not.toMatch(/\b(?:Source pool|Published spend|Committed)\b/i);

    expect(markup).not.toContain('<strong id="metricPopoverValue">0%</strong>');
    expect(markup).toContain(
      'id="categoricalSpendingTitle" class="funds-categorical-title" tabindex="-1"',
    );

    // Only the "All spending" dialog trigger may carry aria-controls="funds-explorer-dialog".
    const explorerControlsMatches = markup.match(/aria-controls="funds-explorer-dialog"/g) ?? [];
    expect(explorerControlsMatches).toHaveLength(1);
    expect(markup).not.toMatch(
      /class="funds-category-option[^"]*"[^>]*aria-controls="funds-explorer-dialog"/,
    );

    // Category buttons keep exact accessible name AND expose category total via aria-describedby.
    const studentSupportMatch = markup.match(
      /<button[^>]*data-funds-category="Student support"[^>]*>/,
    )?.[0];
    expect(studentSupportMatch).toBeDefined();
    expect(studentSupportMatch).toContain(
      'aria-label="Show Student support receipts, 29.6% of spending"',
    );
    const describedById = studentSupportMatch?.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(describedById).toBeTruthy();
    expect(markup).toContain(
      `<span class="funds-category-option-total" id="${describedById}"><span style="font-size:inherit;font-weight:inherit;color:inherit">₱32,884.50</span></span>`,
    );

    // Masked mode exposes accessible hidden description via aria-describedby without duplicating in aria-label.
    const maskedPub = publicPublication(CURRENT_PUBLICATION, "leading");
    const maskedMarkup = renderToStaticMarkup(
      createElement(FundsOverview, { publication: maskedPub, term: currentTerm }),
    );
    const maskedBtn = maskedMarkup.match(
      /<button[^>]*data-funds-category="Student support"[^>]*>/,
    )?.[0];
    expect(maskedBtn).toContain('aria-label="Show Student support receipts, 29.6% of spending"');
    expect(maskedBtn).not.toContain("Amount hidden");
    const maskedDescId = maskedBtn?.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(maskedDescId).toBeTruthy();
    expect(maskedMarkup).toContain(
      `<span class="funds-category-option-total" id="${maskedDescId}"><span style="font-size:inherit;font-weight:inherit;color:inherit" aria-hidden="true">₱3*,***.**</span><span class="sr-only">Amount hidden, five-figure amount starting with 3</span></span>`,
    );
  });

  it("omits zero-share categories from the stacked bar while keeping them selectable in the stack", () => {
    const pub = publicPublication(
      {
        ...CURRENT_PUBLICATION,
        expenses: [
          CURRENT_PUBLICATION.expenses[0],
          {
            ...CURRENT_PUBLICATION.expenses[1],
            receipt: "OR-ZERO-1",
            category: "Zero Cat",
            amountCents: 0,
          },
        ],
      },
      "off",
    );
    const markup = renderToStaticMarkup(
      createElement(FundsOverview, { publication: pub, term: currentTerm }),
    );

    expect(markup).not.toMatch(/class="seg(?:\s+active)?"\s+data-category="Zero Cat"/);
    expect(markup).toContain('data-funds-category="Zero Cat"');
    expect(markup).toMatch(
      /class="seg"\s+data-category="Learning facilities"[^>]*aria-pressed="false"/,
    );
  });

  it("surfaces spentNote visibly on complete zero-item terms as well as incomplete terms", () => {
    // 1. Complete zero-item term: spentNote must be rendered visibly OUTSIDE inert #reconcileBody.
    const completeZeroCats = publicPublication(
      {
        ...CURRENT_PUBLICATION,
        expenses: [],
        funds: {
          ...CURRENT_PUBLICATION.funds,
          outflowCents: 5_000_00,
          spentNote: "Prior term carryover adjustment.",
        },
      },
      "leading",
    );
    expect(completeZeroCats.finance.complete).toBe(true);
    expect(completeZeroCats.finance.categories).toHaveLength(0);
    const completeZeroMarkup = renderToStaticMarkup(
      createElement(FundsOverview, { publication: completeZeroCats, term: currentTerm }),
    );
    expect(completeZeroMarkup).toContain('data-funds-spend-note="true"');
    const outsideReconcile = completeZeroMarkup.replace(
      /<div class="reconcile-body[\s\S]*?<\/div><\/div><\/div>/,
      "",
    );
    expect(outsideReconcile).toContain("Prior term carryover adjustment.");

    // 2. Incomplete populated term: spentNote rendered visibly without claiming discrepancy when masked.
    const incompleteWithCats = publicPublication(
      {
        ...CURRENT_PUBLICATION,
        funds: {
          ...CURRENT_PUBLICATION.funds,
          committedCents: null,
          availableCents: null,
          outflowCents: 120_000_00,
          spentNote: "Includes unitemized bank fee.",
        },
      },
      "leading",
    );
    const markupWithCats = renderToStaticMarkup(
      createElement(FundsOverview, { publication: incompleteWithCats, term: currentTerm }),
    );
    expect(markupWithCats).toContain("Includes unitemized bank fee.");
    expect(markupWithCats).toContain('data-funds-spend-note="true"');
    expect(markupWithCats).not.toContain("total separately from Expenditure above");

    // 3. Incomplete zero-item term.
    const incompleteZeroCats = publicPublication(
      {
        ...CURRENT_PUBLICATION,
        expenses: [],
        funds: {
          ...CURRENT_PUBLICATION.funds,
          committedCents: null,
          availableCents: null,
          outflowCents: 5_000_00,
          spentNote: "Carryover while budget is pending.",
        },
      },
      "leading",
    );
    const markupZeroCats = renderToStaticMarkup(
      createElement(FundsOverview, { publication: incompleteZeroCats, term: currentTerm }),
    );
    expect(markupZeroCats).toContain("Carryover while budget is pending.");
    expect(markupZeroCats).toContain('data-funds-spend-note="true"');
  });

  it("keeps exact View document accessible name while giving each link a distinct accessible description via aria-describedby", () => {
    const pub = publicPublication(CURRENT_PUBLICATION, "off");
    const populated = renderToStaticMarkup(
      createElement(FundsExplorerContent, {
        active: true,
        displayedExpenses: pub.expenses,
        visibleExpenses: pub.expenses,
        categorySummaries: pub.finance.categories,
        selectedExpenseCategory: "all",
        transactionSearch: "",
        publicationKey: pub.id,
        transactionsListRef: { current: null },
        categorySelectRef: { current: null },
        onClose: () => undefined,
        onSearch: () => undefined,
        onCategory: () => undefined,
        onDownloadCsv: () => undefined,
        onFindDocument: () => undefined,
      }),
    );

    const first = pub.expenses[0];
    const firstLinkTag = populated.match(
      new RegExp(`<a[^>]*href="#receipts-${encodeURIComponent(first.receipt)}"[^>]*>`),
    )?.[0];
    expect(firstLinkTag).toBeDefined();
    // Preserves exact accessible name "View document" (matching design-system.spec.ts:68).
    expect(firstLinkTag).not.toContain("aria-label=");
    const describedBy = firstLinkTag?.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(describedBy).toBeTruthy();
    const [titleId, receiptId] = describedBy!.split(" ");
    expect(populated).toContain(`<strong id="${titleId}">${first.description}</strong>`);
    expect(populated).toContain(
      `<span id="${receiptId}" class="funds-receipt-tag"><span class="sr-only">Receipt </span>${first.receipt}</span>`,
    );
    expect(populated).not.toMatch(/class="funds-receipt-tag"[^>]*aria-label=/);

    const emptySearch = renderToStaticMarkup(
      createElement(FundsExplorerContent, {
        active: true,
        displayedExpenses: [],
        visibleExpenses: pub.expenses,
        categorySummaries: pub.finance.categories,
        selectedExpenseCategory: "Training",
        transactionSearch: "no-match",
        publicationKey: pub.id,
        transactionsListRef: { current: null },
        categorySelectRef: { current: null },
        onClose: () => undefined,
        onSearch: () => undefined,
        onCategory: () => undefined,
        onDownloadCsv: () => undefined,
        onFindDocument: () => undefined,
      }),
    );
    expect(emptySearch).toContain('disabled=""');
    expect(emptySearch).toContain('aria-label="No matching expenses to download as CSV"');
    expect(emptySearch).toContain("Reset filters");
    expect(emptySearch).toContain('<div role="listitem">');

    const literalAllExplorer = renderToStaticMarkup(
      createElement(FundsExplorerContent, {
        active: true,
        displayedExpenses: [],
        visibleExpenses: [],
        categorySummaries: [{ category: "all" }, { category: "Training" }],
        selectedExpenseCategory: selectFundsCategory("all"),
        transactionSearch: "",
        publicationKey: pub.id,
        transactionsListRef: { current: null },
        categorySelectRef: { current: null },
        onClose: () => undefined,
        onSearch: () => undefined,
        onCategory: () => undefined,
        onDownloadCsv: () => undefined,
        onFindDocument: () => undefined,
      }),
    );
    expect(literalAllExplorer).toContain('<option value="all">All categories</option>');
    expect(literalAllExplorer).toContain('<option value="category:all" selected="">all</option>');
    expect(literalAllExplorer).toContain("0 of 0 records · all");
    expect(literalAllExplorer).toContain('aria-label="Spending in category &quot;all&quot;"');
    expect(literalAllExplorer).toContain("No published expenses in this category.");
    expect(literalAllExplorer).toContain("Reset filters");
  });

  it("disambiguates colliding overview folder/bar captions and explorer captions in SSR without double-wrapping ARIA or altering ordinary controls", () => {
    const baseLists = DEFAULT_SITE_SETTINGS.optionLists!;
    const collidingSettings: SiteSettings = {
      ...DEFAULT_SITE_SETTINGS,
      optionLists: {
        ...baseLists,
        financeCategories: [
          ...baseLists.financeCategories,
          { value: "Alpha", label: "  all   categories  ", archived: false },
          { value: "Total", label: "Total", archived: false },
          { value: "Gamma", label: "Reserve Total", archived: false },
          { value: "all", label: "all", archived: false },
        ],
      },
    };
    const whitespaceTotalSettings: SiteSettings = {
      ...DEFAULT_SITE_SETTINGS,
      optionLists: {
        ...baseLists,
        financeCategories: [
          ...baseLists.financeCategories,
          { value: "Beta", label: "  total  ", archived: false },
          { value: "Gamma", label: "Reserve Total", archived: false },
        ],
      },
    };
    expect(validateOptionLists(collidingSettings.optionLists)).toEqual([]);
    expect(validateOptionLists(whitespaceTotalSettings.optionLists)).toEqual([]);

    const overviewPub = publicPublication(
      {
        ...CURRENT_PUBLICATION,
        expenses: [
          {
            ...CURRENT_PUBLICATION.expenses[0],
            receipt: "OR-T1",
            category: "Total",
            amountCents: 100_000,
          },
          {
            ...CURRENT_PUBLICATION.expenses[1],
            receipt: "OR-G1",
            category: "Gamma",
            amountCents: 200_000,
          },
          {
            ...CURRENT_PUBLICATION.expenses[2],
            receipt: "OR-A1",
            category: "all",
            amountCents: 100_000,
          },
        ],
      },
      "off",
    );
    const overviewMarkup = renderToStaticMarkup(
      createElement(
        PublicCopyProvider,
        { settings: collidingSettings },
        createElement(FundsOverview, { publication: overviewPub, term: currentTerm }),
      ),
    );
    expect(overviewMarkup).toContain('data-funds-category="Total"');
    expect(overviewMarkup).toContain(
      'aria-label="Show category &quot;Total&quot; receipts, 25.0% of spending"',
    );
    expect(overviewMarkup).toContain(
      '<span class="funds-category-name">Category &quot;Total&quot;</span>',
    );
    expect(overviewMarkup).toContain('aria-label="Category &quot;Total&quot;, 25.0 percent"');
    expect(overviewMarkup).toContain('aria-label="Show Reserve Total receipts, 50.0% of spending"');
    expect(overviewMarkup).toContain('<span class="funds-category-name">Reserve Total</span>');
    expect(overviewMarkup).toContain('aria-label="Reserve Total, 50.0 percent"');
    expect(overviewMarkup).toContain('<span class="funds-category-name">all</span>');
    expect(overviewMarkup).toContain('<span class="funds-category-name">Total</span>');

    const whitespaceOverviewPub = publicPublication(
      {
        ...CURRENT_PUBLICATION,
        expenses: [
          {
            ...CURRENT_PUBLICATION.expenses[0],
            receipt: "OR-B1",
            category: "Beta",
            amountCents: 100_000,
          },
          {
            ...CURRENT_PUBLICATION.expenses[1],
            receipt: "OR-G2",
            category: "Gamma",
            amountCents: 300_000,
          },
        ],
      },
      "off",
    );
    const whitespaceOverviewMarkup = renderToStaticMarkup(
      createElement(
        PublicCopyProvider,
        { settings: whitespaceTotalSettings },
        createElement(FundsOverview, { publication: whitespaceOverviewPub, term: currentTerm }),
      ),
    );
    expect(whitespaceOverviewMarkup).toContain('data-funds-category="Beta"');
    expect(whitespaceOverviewMarkup).toContain(
      'aria-label="Show category &quot;total&quot; receipts, 25.0% of spending"',
    );
    expect(whitespaceOverviewMarkup).toContain(
      '<span class="funds-category-name">Category &quot;total&quot;</span>',
    );
    expect(whitespaceOverviewMarkup).toContain(
      'aria-label="Category &quot;total&quot;, 25.0 percent"',
    );

    const explorerMarkup = renderToStaticMarkup(
      createElement(
        PublicCopyProvider,
        { settings: collidingSettings },
        createElement(FundsExplorerContent, {
          active: true,
          displayedExpenses: overviewPub.expenses.slice(0, 1),
          visibleExpenses: overviewPub.expenses.slice(0, 1),
          categorySummaries: [{ category: "Alpha" }, { category: "Gamma" }, { category: "all" }],
          selectedExpenseCategory: selectFundsCategory("Alpha"),
          transactionSearch: "",
          publicationKey: overviewPub.id,
          transactionsListRef: { current: null },
          categorySelectRef: { current: null },
          onClose: () => undefined,
          onSearch: () => undefined,
          onCategory: () => undefined,
          onDownloadCsv: () => undefined,
          onFindDocument: () => undefined,
        }),
      ),
    );
    expect(explorerMarkup).toContain('<option value="all">All categories</option>');
    expect(explorerMarkup).toContain(
      '<option value="Alpha" selected="">Category &quot;all   categories&quot;</option>',
    );
    expect(explorerMarkup).toContain('<option value="Gamma">Reserve Total</option>');
    expect(explorerMarkup).toContain('<option value="category:all">all</option>');
    expect(explorerMarkup).toContain("1 of 1 records · Category &quot;all   categories&quot;");
    expect(explorerMarkup).toContain(
      'aria-label="Spending in category &quot;all   categories&quot;"',
    );
    expect(explorerMarkup).toContain(
      'aria-label="Download expenses in category &quot;all   categories&quot; as CSV"',
    );
  });
});

const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("R27 mounted public funds navigation and state journeys", () => {
  let dom: { window: Window & typeof globalThis };
  let root: Root | null = null;
  let container: HTMLDivElement;
  let createRoot: typeof import("react-dom/client").createRoot;
  let scrollToMock: ReturnType<typeof vi.fn>;
  let createObjectURLMock: ReturnType<typeof vi.fn<(obj: Blob | MediaSource) => string>>;
  let originalCreateObjectURL: typeof URL.createObjectURL;
  let originalRevokeObjectURL: typeof URL.revokeObjectURL;
  let capturedBlobs: Blob[] = [];
  let capturedDownloads: string[] = [];

  // Controllable browser environment for real mounted counter animation transitions.
  let reducedMotionMatches = true;
  let mobileRenderingMatches = false;
  let nextRafId = 1;
  const rafQueue = new Map<number, FrameRequestCallback>();
  let observerInstances: Array<{
    callback: IntersectionObserverCallback;
    targets: Set<Element>;
    disconnected: boolean;
  }> = [];

  function triggerIntersection(target: Element, isIntersecting: boolean) {
    for (const obs of observerInstances) {
      if (obs.disconnected || !obs.targets.has(target)) continue;
      obs.callback(
        [{ target, isIntersecting } as IntersectionObserverEntry],
        obs as unknown as IntersectionObserver,
      );
    }
  }

  function flushNextRaf(timestamp: number) {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(timestamp);
  }

  beforeAll(async () => {
    originalCreateObjectURL = URL.createObjectURL;
    originalRevokeObjectURL = URL.revokeObjectURL;
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://synthetic.invalid/",
    });
    for (const key of [
      "window",
      "document",
      "navigator",
      "Node",
      "HTMLElement",
      "HTMLDialogElement",
      "HTMLInputElement",
      "HTMLSelectElement",
      "HTMLAnchorElement",
      "Event",
      "MouseEvent",
      "KeyboardEvent",
      "CustomEvent",
      "HashChangeEvent",
      "MutationObserver",
    ] as const) {
      vi.stubGlobal(key, key === "window" ? dom.window : dom.window[key]);
    }
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

    const requestFrame = (cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    };
    const cancelFrame = (id: number) => {
      rafQueue.delete(id);
    };
    vi.stubGlobal("requestAnimationFrame", requestFrame);
    vi.stubGlobal("cancelAnimationFrame", cancelFrame);
    dom.window.requestAnimationFrame = requestFrame;
    dom.window.cancelAnimationFrame = cancelFrame;

    class MockIntersectionObserver {
      private record: {
        callback: IntersectionObserverCallback;
        targets: Set<Element>;
        disconnected: boolean;
      };
      constructor(callback: IntersectionObserverCallback) {
        this.record = { callback, targets: new Set(), disconnected: false };
        observerInstances.push(this.record);
      }
      observe(target: Element) {
        this.record.targets.add(target);
      }
      unobserve(target: Element) {
        this.record.targets.delete(target);
      }
      disconnect() {
        this.record.disconnected = true;
        this.record.targets.clear();
      }
      takeRecords() {
        return [];
      }
    }
    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
    (dom.window as unknown as Record<string, unknown>).IntersectionObserver =
      MockIntersectionObserver;

    dom.window.matchMedia = (query: string) =>
      ({
        get matches() {
          if (query.includes("prefers-reduced-motion")) return reducedMotionMatches;
          return mobileRenderingMatches;
        },
        media: query,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList;
    vi.stubGlobal("matchMedia", dom.window.matchMedia);

    vi.stubGlobal("getComputedStyle", () => ({
      transform: "none",
      filter: "none",
      backdropFilter: "none",
      perspective: "none",
    }));

    const dialogProto = dom.window.HTMLDialogElement.prototype as HTMLDialogElement & {
      showModal?: () => void;
      close?: () => void;
    };
    dialogProto.showModal = function showModal() {
      this.setAttribute("open", "");
      if (!this.open) {
        Object.defineProperty(this, "open", { value: true, configurable: true, writable: true });
      }
    };
    dialogProto.close = function close() {
      this.removeAttribute("open");
      if (this.open) {
        Object.defineProperty(this, "open", { value: false, configurable: true, writable: true });
      }
    };
    dom.window.HTMLElement.prototype.scrollIntoView = vi.fn();
    dom.window.document.addEventListener("click", (event) => {
      const link = (event.target as HTMLElement | null)?.closest?.(
        "a[download]",
      ) as HTMLAnchorElement | null;
      if (link) {
        capturedDownloads.push(link.download);
        event.preventDefault();
      }
    });

    ({ createRoot } = await import("react-dom/client"));
  });

  beforeEach(() => {
    vi.clearAllMocks();
    capturedBlobs = [];
    capturedDownloads = [];
    reducedMotionMatches = true;
    mobileRenderingMatches = false;
    rafQueue.clear();
    observerInstances = [];
    scrollToMock = vi.fn();
    dom.window.scrollTo = scrollToMock as unknown as typeof window.scrollTo;
    vi.stubGlobal("scrollTo", scrollToMock);
    createObjectURLMock = vi.fn<(obj: Blob | MediaSource) => string>((obj) => {
      if (obj instanceof Blob) capturedBlobs.push(obj);
      return "blob:r27-funds-csv";
    });
    dom.window.URL.createObjectURL = createObjectURLMock;
    dom.window.URL.revokeObjectURL = vi.fn();
    URL.createObjectURL = createObjectURLMock;
    URL.revokeObjectURL = vi.fn();
    dom.window.history.replaceState(null, "", "/");
    document.body.style.overflow = "";
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(async () => {
    if (root) await act(async () => root!.unmount());
    root = null;
    container.remove();
    document.body.style.overflow = "";
  });

  afterAll(() => {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    dom.window.close();
    vi.unstubAllGlobals();
  });

  async function renderPublicBoard(
    publication: PublicPublication,
    term: AcademicTerm = currentTerm,
    settings: SiteSettings = DEFAULT_SITE_SETTINGS,
  ) {
    root ??= createRoot(container);
    await act(async () => {
      root!.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            PublicCopyProvider,
            { settings },
            createElement(FundsOverview, {
              publication,
              term,
            }),
          ),
        ),
      );
    });
  }

  async function renderBoard(
    publication: TermPublication = CURRENT_PUBLICATION,
    term: AcademicTerm = currentTerm,
    mode: AmountMasking = "leading",
    settings: SiteSettings = DEFAULT_SITE_SETTINGS,
  ) {
    await renderPublicBoard(publicPublication(publication, mode), term, settings);
  }

  function setInputValue(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(
      dom.window.HTMLInputElement.prototype,
      "value",
    )!.set!;
    setter.call(input, value);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  }

  function setSelectValue(select: HTMLSelectElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(
      dom.window.HTMLSelectElement.prototype,
      "value",
    )!.set!;
    setter.call(select, value);
    select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  }

  it("reads the spending bar as one picture on phones and leaves selecting to the rows", async () => {
    mobileRenderingMatches = true;
    await renderBoard();
    const bar = container.querySelector<HTMLElement>(".bar")!;
    const segments = [...bar.querySelectorAll<HTMLElement>(".seg")];
    expect(segments.length).toBeGreaterThan(1);
    expect(bar.getAttribute("role")).toBe("img");
    expect(bar.querySelectorAll("button, a, [tabindex]")).toHaveLength(0);
    for (const segment of segments)
      expect(bar.getAttribute("aria-label")).toContain(segment.dataset.category);
    expect(bar.getAttribute("aria-label")).toMatch(/\d percent/);

    const category = segments[1]!.dataset.category!;
    const row = container.querySelector<HTMLButtonElement>(
      `.funds-category-option[data-funds-category="${category}"]`,
    )!;
    await act(async () => row.click());
    expect(row.getAttribute("aria-pressed")).toBe("true");
    expect(bar.querySelector<HTMLElement>(".seg.active")?.dataset.category).toBe(category);
  });

  it("keeps each spending bar segment a button for a mouse", async () => {
    await renderBoard();
    const bar = container.querySelector<HTMLElement>(".bar")!;
    expect(bar.getAttribute("role")).toBe("group");
    const segments = [...bar.querySelectorAll<HTMLButtonElement>("button.seg")];
    expect(segments).toHaveLength(bar.children.length);
    for (const segment of segments) expect(segment.getAttribute("aria-label")).toMatch(/percent$/);
  });

  it("keeps mounted Available balance exact across animated transitions to zero, different fraction, same whole, masked, reduced motion, and interruption", async () => {
    reducedMotionMatches = false;
    const nowSpy = vi.spyOn(performance, "now").mockReturnValue(1000);
    try {
      const balanceEl = () => container.querySelector<HTMLElement>(".balance-figure")!;
      const moneyEl = () => container.querySelector<HTMLElement>(".balance-figure .funds-money")!;

      // 1. Mount nonzero .20 (₱8,235.20), run animation to completion, then switch to zero (₱0.00).
      await renderBoard(CURRENT_PUBLICATION, currentTerm, "off");
      expect(balanceEl().textContent).toBe("₱8,235.20");
      await act(async () => {
        triggerIntersection(balanceEl(), true);
        flushNextRaf(1200);
      });
      // Mid-animation value should be between 0 and target.
      expect(balanceEl().textContent).not.toBe("₱8,235.20");
      expect(balanceEl().textContent).toMatch(/^₱[\d,]+\.\d{2}$/);
      await act(async () => {
        flushNextRaf(1900);
      });
      expect(balanceEl().textContent).toBe("₱8,235.20");

      // Switch to zero term: must be exact "₱0.00" (never stale "₱0.20" from detached text nodes!).
      const zeroPub: TermPublication = {
        ...HISTORICAL_PUBLICATION,
        funds: { ...HISTORICAL_PUBLICATION.funds, availableCents: 0 },
      };
      await renderBoard(zeroPub, historicalTerm, "off");
      expect(balanceEl().textContent).toBe("₱0.00");

      // 2. Switch to different fraction (₱1,234.75), animate halfway, then interrupt with SAME whole (₱1,234.25) under reduced motion.
      const fracA: TermPublication = {
        ...CURRENT_PUBLICATION,
        funds: { ...CURRENT_PUBLICATION.funds, availableCents: 123_475 },
      };
      await renderBoard(fracA, currentTerm, "off");
      await act(async () => {
        triggerIntersection(balanceEl(), true);
        flushNextRaf(1150);
      });
      expect(balanceEl().textContent).not.toBe("₱1,234.75");

      reducedMotionMatches = true;
      const sameWholeDiffFrac: TermPublication = {
        ...HISTORICAL_PUBLICATION,
        funds: { ...HISTORICAL_PUBLICATION.funds, availableCents: 123_425 },
      };
      await renderBoard(sameWholeDiffFrac, historicalTerm, "off");
      expect(balanceEl().textContent).toBe("₱1,234.25");

      // 3. Interrupt mid-animation directly into zero (₱8,235.20 mid-flight -> ₱0.00).
      reducedMotionMatches = false;
      await renderBoard(CURRENT_PUBLICATION, currentTerm, "off");
      await act(async () => {
        triggerIntersection(balanceEl(), true);
        flushNextRaf(1200);
      });
      expect(balanceEl().textContent).not.toBe("₱8,235.20");
      await renderBoard(zeroPub, historicalTerm, "off");
      expect(balanceEl().textContent).toBe("₱0.00");

      // 4. Interrupt mid-animation by leaving viewport -> snaps immediately to exact target.
      await renderBoard(CURRENT_PUBLICATION, currentTerm, "off");
      await act(async () => {
        triggerIntersection(balanceEl(), true);
        flushNextRaf(1200);
      });
      expect(balanceEl().textContent).not.toBe("₱8,235.20");
      await act(async () => {
        triggerIntersection(balanceEl(), false);
      });
      expect(balanceEl().textContent).toBe("₱8,235.20");

      // 5. Switch from animated nonzero .20 (and sub-peso .50 with same whole "₱0") to masked modes:
      // must never leak raw digits or old fraction into visible or sr-only DOM.
      await renderBoard(CURRENT_PUBLICATION, currentTerm, "leading");
      expect(balanceEl().hasAttribute("data-counter")).toBe(false);
      expect(moneyEl().textContent).toBe("₱8,***.**");
      expect(balanceEl().textContent).toContain("Amount hidden");
      expect(balanceEl().textContent).not.toMatch(/8,235|8235|\.20/);

      const subPesoPub: TermPublication = {
        ...CURRENT_PUBLICATION,
        funds: { ...CURRENT_PUBLICATION.funds, availableCents: 50 },
      };
      await renderBoard(subPesoPub, currentTerm, "off");
      await act(async () => {
        triggerIntersection(balanceEl(), true);
        flushNextRaf(1250);
      });
      await renderBoard(subPesoPub, currentTerm, "leading");
      expect(moneyEl().textContent).toBe("₱0.**");
      expect(balanceEl().textContent).not.toContain(".50");
      expect(balanceEl().textContent).not.toMatch(/\.\d{2}/);

      // 6. Negative sub-peso (-₱0.50) keeps leading minus before ₱ throughout animation and settles exact.
      const negSubPeso: TermPublication = {
        ...HISTORICAL_PUBLICATION,
        funds: { ...HISTORICAL_PUBLICATION.funds, availableCents: -50 },
      };
      await renderBoard(negSubPeso, historicalTerm, "off");
      await act(async () => {
        triggerIntersection(balanceEl(), true);
        flushNextRaf(1200);
      });
      expect(balanceEl().textContent).not.toContain("₱-");
      await act(async () => {
        flushNextRaf(1900);
      });
      expect(balanceEl().textContent).toBe("-₱0.50");
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("explains metrics in plain language, keeps popover open on inner click, and focuses heading on #spentRoute", async () => {
    await renderBoard();

    const budgetTrigger = container.querySelector<HTMLButtonElement>(
      '[data-metric="Semestral Budget"]',
    )!;
    await act(async () => budgetTrigger.click());
    const popover = container.querySelector<HTMLElement>("#metricPopover")!;
    expect(popover.getAttribute("aria-hidden")).toBe("false");
    expect(container.querySelector("#metricPopoverDescription")!.textContent).toContain(
      "set aside",
    );

    // Clicking inside the metric popover must not accidentally dismiss it.
    await act(async () => popover.click());
    expect(popover.getAttribute("aria-hidden")).toBe("false");

    await act(async () => {
      document.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(popover.getAttribute("aria-hidden")).toBe("true");

    // Expand balance breakdown and use #spentRoute to jump to Spending by category.
    const reconcileToggle = container.querySelector<HTMLButtonElement>("#reconcileToggle")!;
    await act(async () => reconcileToggle.click());
    expect(reconcileToggle.getAttribute("aria-expanded")).toBe("true");

    const spentRoute = container.querySelector<HTMLButtonElement>("#spentRoute")!;
    await act(async () => spentRoute.click());
    expect(document.activeElement?.id).toBe("categoricalSpendingTitle");
  });

  it("resets category, reconciliation, and body scroll lock across populated-to-populated and populated-to-zero-expense term switches", async () => {
    await renderBoard(CURRENT_PUBLICATION, currentTerm, "off");

    // Select a category that does not exist in the historical term and open reconciliation.
    const trainingFolder = container.querySelector<HTMLButtonElement>(
      '.funds-category-option[data-funds-category="Training"]',
    )!;
    const trainingSeg = container.querySelector<HTMLButtonElement>(
      '.seg[data-category="Training"]',
    )!;
    await act(async () => trainingFolder.click());
    expect(trainingFolder.getAttribute("aria-pressed")).toBe("true");
    expect(trainingSeg.getAttribute("aria-pressed")).toBe("true");

    await act(async () => container.querySelector<HTMLButtonElement>("#reconcileToggle")!.click());
    expect(
      container.querySelector<HTMLButtonElement>("#reconcileToggle")!.getAttribute("aria-expanded"),
    ).toBe("true");

    // Open Spending Explorer (locks document.body.style.overflow = "hidden").
    const allSpendingBtn = container.querySelector<HTMLButtonElement>(".funds-view-all")!;
    await act(async () => {
      allSpendingBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(document.body.style.overflow).toBe("hidden");

    // 1. Switch to another POPULATED term (HISTORICAL_PUBLICATION): must close dialog,
    // unlock body scroll, collapse reconciliation, and reset category to "all".
    await renderBoard(HISTORICAL_PUBLICATION, historicalTerm, "off");
    expect(document.body.style.overflow).toBe("");
    expect(container.querySelector<HTMLDialogElement>("#funds-explorer-dialog")!.open).toBe(false);
    expect(container.querySelector("#funds-explorer-search")).toBeNull();
    expect(
      container.querySelector<HTMLButtonElement>("#reconcileToggle")!.getAttribute("aria-expanded"),
    ).toBe("false");
    expect(
      container
        .querySelector<HTMLButtonElement>('.funds-category-option[data-funds-category="all"]')!
        .getAttribute("aria-pressed"),
    ).toBe("true");

    // 2. Re-open explorer and reconciliation, then switch to a complete ZERO-EXPENSE term with spentNote.
    await act(async () => container.querySelector<HTMLButtonElement>("#reconcileToggle")!.click());
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".funds-view-all")!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(document.body.style.overflow).toBe("hidden");

    const zeroExpensePub: TermPublication = {
      ...CURRENT_PUBLICATION,
      expenses: [],
      funds: {
        ...CURRENT_PUBLICATION.funds,
        outflowCents: 5_000_00,
        spentNote: "Prior term carryover adjustment.",
      },
    };
    await renderBoard(zeroExpensePub, currentTerm, "off");

    expect(document.body.style.overflow).toBe("");
    expect(
      container.querySelector<HTMLButtonElement>("#reconcileToggle")!.getAttribute("aria-expanded"),
    ).toBe("false");
    expect(container.querySelector("#funds-explorer-dialog")).toBeNull();
    // spentNote must be visible outside collapsed #reconcileBody on complete zero-item terms.
    const visibleNote = container.querySelector<HTMLElement>('[data-funds-spend-note="true"]');
    expect(visibleNote).not.toBeNull();
    expect(visibleNote!.closest("#reconcileBody")).toBeNull();
    expect(visibleNote!.textContent).toBe("Prior term carryover adjustment.");
  });

  it("uses displayed categories in search and CSV filenames, distinguishes filtered CSVs without raw queries, preserves masked CSVs, and disambiguates View document via aria-describedby", async () => {
    const settings = customSettingsWithRenamedCategory();
    await renderBoard(CURRENT_PUBLICATION, currentTerm, "leading", settings);

    // Select renamed category ("Operations" -> "Campus Logistics") on main view and export CSV.
    const opsFolder = container.querySelector<HTMLButtonElement>(
      '.funds-category-option[data-funds-category="Operations"]',
    )!;
    await act(async () => opsFolder.click());
    const mainCsv = container.querySelector<HTMLButtonElement>(
      ".spend-actions .funds-csv-trigger",
    )!;
    expect(mainCsv.getAttribute("aria-label")).toBe(
      'Download expenses in category "Campus Logistics" as CSV',
    );
    await act(async () => mainCsv.click());
    expect(capturedDownloads[0]).toBe(
      "fte-ssc-expenses-ay-2026-2027-first-semester-campus-logistics.csv",
    );
    const mainCsvText = await capturedBlobs[0].text();
    expect(mainCsvText).toContain("Campus Logistics");
    expect(mainCsvText).toContain("₱5,***.**");
    expect(mainCsvText).not.toMatch(/5275|5,275/);

    const trigger = container.querySelector<HTMLButtonElement>(".funds-view-all")!;
    await act(async () => {
      trigger.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const search = container.querySelector<HTMLInputElement>("#funds-explorer-search")!;
    const categorySelect = container.querySelector<HTMLSelectElement>("#funds-explorer-category")!;
    expect(search).not.toBeNull();

    // Searching raw hidden stored category key ("Operations") must NOT match the renamed row.
    await act(async () => setInputValue(search, "Operations"));
    expect(container.querySelectorAll("[data-funds-transaction]").length).toBe(0);

    // Searching customized display label ("Campus Logistics") matches 1 row.
    await act(async () => setInputValue(search, "Campus Logistics"));
    expect(container.querySelectorAll("[data-funds-transaction]").length).toBe(1);

    // Filtered CSV download from all categories must be distinct from complete export & omit raw search query.
    const dialogCsv = container.querySelector<HTMLButtonElement>(
      "#funds-explorer-dialog .funds-csv-trigger",
    )!;
    expect(dialogCsv.getAttribute("aria-label")).toBe("Download 1 matching expense as CSV");
    await act(async () => dialogCsv.click());
    expect(capturedDownloads[1]).toBe("fte-ssc-expenses-ay-2026-2027-first-semester-filtered.csv");
    expect(capturedDownloads[1]).not.toContain("campus-logistics");
    const csvText = await capturedBlobs[1].text();
    const lines = csvText.trim().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("Campus Logistics");
    expect(lines[1]).toContain("₱5,***.**");
    expect(lines[1]).not.toMatch(/5275|5,275/);

    // Category + search filter must include displayed category + "-filtered" and NEVER raw search query.
    await act(async () => {
      setSelectValue(categorySelect, "Operations");
      setInputValue(search, "clean-up");
    });
    expect(container.querySelectorAll("[data-funds-transaction]").length).toBe(1);
    expect(dialogCsv.getAttribute("aria-label")).toBe(
      'Download 1 matching expense in category "Campus Logistics" as CSV',
    );
    await act(async () => dialogCsv.click());
    expect(capturedDownloads[2]).toBe(
      "fte-ssc-expenses-ay-2026-2027-first-semester-campus-logistics-filtered.csv",
    );
    expect(capturedDownloads[2]).not.toContain("clean-up");
    expect(capturedDownloads[2]).not.toContain("operations");

    // Search miss disables CSV and exposes Reset filters recovery returning focus to search.
    await act(async () => setInputValue(search, "no-such-spending-item"));
    expect(container.querySelectorAll("[data-funds-transaction]").length).toBe(0);
    expect(dialogCsv.disabled).toBe(true);

    const resetBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>("#funds-explorer-transactions-list button"),
    ).find((button) => button.textContent?.trim() === "Reset filters")!;
    expect(resetBtn).toBeDefined();
    await act(async () => resetBtn.click());
    expect(search.value).toBe("");
    expect(categorySelect.value).toBe("all");
    expect(container.querySelectorAll("[data-funds-transaction]").length).toBe(
      CURRENT_PUBLICATION.expenses.length,
    );
    expect(document.activeElement).toBe(search);

    // View document link preserves exact accessible name ("View document") and adds distinct description via aria-describedby.
    const firstExpense = CURRENT_PUBLICATION.expenses[0];
    const firstDocLink = container.querySelector<HTMLAnchorElement>(
      "[data-funds-transaction] a.funds-find-document",
    )!;
    expect(firstDocLink.getAttribute("aria-label")).toBeNull();
    expect(firstDocLink.textContent?.replace(/\s+/g, " ").trim()).toBe("View document →");
    const descIds = firstDocLink.getAttribute("aria-describedby")?.split(" ") ?? [];
    expect(descIds).toHaveLength(2);
    const describedText = descIds
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ");
    expect(describedText).toContain(firstExpense.description);
    expect(describedText).toContain(`Receipt ${firstExpense.receipt}`);

    // Clicking View document when #documents is absent restores focus to trigger and notifies user.
    await act(async () => firstDocLink.click());
    expect(document.activeElement).toBe(trigger);
    expect(container.querySelector(".toast")?.textContent).toContain("Documents section");
  });

  it("disambiguates colliding category labels across both CSV buttons without leaking queries or changing CSV rows and headers", async () => {
    const baseLists = DEFAULT_SITE_SETTINGS.optionLists!;
    const labelOverrides: Record<string, string> = {
      Operations: "all",
      Training: "Filtered",
      "Student support": "Campus Logistics",
      "Learning facilities": "Campus Logistics Filtered",
    };
    const settings: SiteSettings = {
      ...DEFAULT_SITE_SETTINGS,
      optionLists: {
        ...baseLists,
        financeCategories: baseLists.financeCategories.map((option) =>
          option.value in labelOverrides
            ? { ...option, label: labelOverrides[option.value] }
            : option,
        ),
      },
    };

    await renderBoard(CURRENT_PUBLICATION, currentTerm, "leading", settings);

    const mainCsv = container.querySelector<HTMLButtonElement>(
      ".spend-actions .funds-csv-trigger",
    )!;
    // Main caller: all categories.
    await act(async () => mainCsv.click());
    const mainAllName = capturedDownloads.at(-1)!;
    const mainAllLines = (await capturedBlobs.at(-1)!.text()).trim().split("\r\n");

    // Main caller: category display label "all".
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(
          '.funds-category-option[data-funds-category="Operations"]',
        )!
        .click(),
    );
    await act(async () => mainCsv.click());
    const mainCategoryAllName = capturedDownloads.at(-1)!;
    const mainCategoryAllLines = (await capturedBlobs.at(-1)!.text()).trim().split("\r\n");

    // Main caller: category display label "Filtered".
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('.funds-category-option[data-funds-category="Training"]')!
        .click(),
    );
    await act(async () => mainCsv.click());
    const mainCategoryFilteredName = capturedDownloads.at(-1)!;

    // Main caller: ordinary category display label "Campus Logistics".
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(
          '.funds-category-option[data-funds-category="Student support"]',
        )!
        .click(),
    );
    await act(async () => mainCsv.click());
    const mainCampusLogisticsName = capturedDownloads.at(-1)!;

    // Main caller: category display label "Campus Logistics Filtered".
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(
          '.funds-category-option[data-funds-category="Learning facilities"]',
        )!
        .click(),
    );
    await act(async () => mainCsv.click());
    const mainCampusLogisticsFilteredName = capturedDownloads.at(-1)!;

    // Open Spending Explorer to verify the second CSV button caller.
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".funds-view-all")!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const search = container.querySelector<HTMLInputElement>("#funds-explorer-search")!;
    const categorySelect = container.querySelector<HTMLSelectElement>("#funds-explorer-category")!;
    const dialogCsv = container.querySelector<HTMLButtonElement>(
      "#funds-explorer-dialog .funds-csv-trigger",
    )!;

    // Explorer caller: searched all categories.
    await act(async () => setInputValue(search, "OR-2026"));
    await act(async () => dialogCsv.click());
    const explorerSearchedAllName = capturedDownloads.at(-1)!;
    const explorerSearchedAllLines = (await capturedBlobs.at(-1)!.text()).trim().split("\r\n");

    // Explorer caller: category display label "all" (unsearched and searched).
    await act(async () => {
      setSelectValue(categorySelect, "Operations");
      setInputValue(search, "");
    });
    await act(async () => dialogCsv.click());
    const explorerCategoryAllName = capturedDownloads.at(-1)!;
    await act(async () => setInputValue(search, "OR-2026"));
    await act(async () => dialogCsv.click());
    const explorerCategoryAllSearchedName = capturedDownloads.at(-1)!;

    // Explorer caller: category display label "Filtered" (unsearched and searched).
    await act(async () => {
      setSelectValue(categorySelect, "Training");
      setInputValue(search, "");
    });
    await act(async () => dialogCsv.click());
    const explorerCategoryFilteredName = capturedDownloads.at(-1)!;
    await act(async () => setInputValue(search, "OR-2026"));
    await act(async () => dialogCsv.click());
    const explorerCategoryFilteredSearchedName = capturedDownloads.at(-1)!;

    // Explorer caller: searched "Campus Logistics".
    await act(async () => {
      setSelectValue(categorySelect, "Student support");
      setInputValue(search, "OR-2026");
    });
    await act(async () => dialogCsv.click());
    const explorerCampusLogisticsSearchedName = capturedDownloads.at(-1)!;

    // Explorer caller: "Campus Logistics Filtered" (unsearched and searched).
    await act(async () => {
      setSelectValue(categorySelect, "Learning facilities");
      setInputValue(search, "");
    });
    await act(async () => dialogCsv.click());
    const explorerCampusLogisticsFilteredName = capturedDownloads.at(-1)!;
    await act(async () => setInputValue(search, "OR-2026"));
    await act(async () => dialogCsv.click());
    const explorerCampusLogisticsFilteredSearchedName = capturedDownloads.at(-1)!;

    // Ordinary names preserved across both callers.
    expect(mainAllName).toBe("fte-ssc-expenses-ay-2026-2027-first-semester.csv");
    expect(mainCampusLogisticsName).toBe(
      "fte-ssc-expenses-ay-2026-2027-first-semester-campus-logistics.csv",
    );
    expect(explorerSearchedAllName).toBe(
      "fte-ssc-expenses-ay-2026-2027-first-semester-filtered.csv",
    );
    expect(explorerCampusLogisticsSearchedName).toBe(
      "fte-ssc-expenses-ay-2026-2027-first-semester-campus-logistics-filtered.csv",
    );

    // Colliding display labels are distinct on both callers and never leak the search query.
    expect(mainCategoryAllName).toBe("fte-ssc-expenses-ay-2026-2027-first-semester-all.csv");
    expect(explorerCategoryAllName).toBe(mainCategoryAllName);
    expect(mainCategoryAllName).not.toBe(mainAllName);
    expect(explorerCategoryAllSearchedName).not.toBe(explorerSearchedAllName);
    expect(mainCategoryFilteredName).not.toBe(explorerSearchedAllName);
    expect(explorerCategoryFilteredName).toBe(mainCategoryFilteredName);
    expect(explorerCategoryFilteredSearchedName).not.toBe(explorerCategoryFilteredName);
    expect(mainCampusLogisticsFilteredName).not.toBe(explorerCampusLogisticsSearchedName);
    expect(explorerCampusLogisticsFilteredName).toBe(mainCampusLogisticsFilteredName);
    expect(explorerCampusLogisticsFilteredSearchedName).not.toBe(
      explorerCampusLogisticsFilteredName,
    );
    for (const filename of [
      explorerSearchedAllName,
      explorerCategoryAllSearchedName,
      explorerCategoryFilteredSearchedName,
      explorerCampusLogisticsSearchedName,
      explorerCampusLogisticsFilteredSearchedName,
    ]) {
      expect(filename).not.toContain("or-2026");
    }

    // Headers, row counts, and masked values stay unchanged across both callers.
    const expectedHeader =
      "Receipt,Description,Category,Transaction date,Posted date,Amount (PHP),Status";
    expect(mainAllLines[0].replace(/^\uFEFF/, "")).toBe(expectedHeader);
    expect(mainAllLines).toHaveLength(CURRENT_PUBLICATION.expenses.length + 1);
    expect(explorerSearchedAllLines[0].replace(/^\uFEFF/, "")).toBe(expectedHeader);
    expect(explorerSearchedAllLines).toHaveLength(CURRENT_PUBLICATION.expenses.length + 1);
    expect(mainCategoryAllLines[0].replace(/^\uFEFF/, "")).toBe(expectedHeader);
    expect(mainCategoryAllLines).toHaveLength(2);
    expect(mainCategoryAllLines[1]).toContain('"all"');
    expect(mainCategoryAllLines[1]).toContain("₱5,***.**");
    expect(mainCategoryAllLines[1]).not.toMatch(/5275|5,275/);
  });

  it("clears interrupted counter state before returning to the same amount object under reduced motion", async () => {
    reducedMotionMatches = false;
    const nowSpy = vi.spyOn(performance, "now").mockReturnValue(1000);
    try {
      const balanceEl = () => container.querySelector<HTMLElement>(".balance-figure")!;
      const moneyEl = () => container.querySelector<HTMLElement>(".balance-figure .funds-money")!;

      const samePub = publicPublication(CURRENT_PUBLICATION, "off");
      const zeroPub = publicPublication(
        {
          ...HISTORICAL_PUBLICATION,
          funds: { ...HISTORICAL_PUBLICATION.funds, availableCents: 0 },
        },
        "off",
      );
      const maskedPub = publicPublication(CURRENT_PUBLICATION, "leading");

      // 1. Start animation on samePub (₱8,235.20), stop mid-flight, navigate to zero.
      await renderPublicBoard(samePub, currentTerm);
      expect(balanceEl().textContent).toBe("₱8,235.20");
      await act(async () => {
        triggerIntersection(balanceEl(), true);
        flushNextRaf(1200);
      });
      expect(balanceEl().textContent).not.toBe("₱8,235.20");

      await renderPublicBoard(zeroPub, historicalTerm);
      expect(balanceEl().textContent).toBe("₱0.00");

      // 2. Enable reduced motion and navigate back to the exact same amount object reference.
      reducedMotionMatches = true;
      await renderPublicBoard(samePub, currentTerm);
      expect(balanceEl().textContent).toBe("₱8,235.20");

      // 3. Normal motion still runs and settles cleanly after returning via zero.
      reducedMotionMatches = false;
      await renderPublicBoard(zeroPub, historicalTerm);
      await renderPublicBoard(samePub, currentTerm);
      expect(balanceEl().textContent).toBe("₱8,235.20");
      await act(async () => {
        triggerIntersection(balanceEl(), true);
        flushNextRaf(1200);
      });
      expect(balanceEl().textContent).not.toBe("₱8,235.20");
      await act(async () => {
        flushNextRaf(1900);
      });
      expect(balanceEl().textContent).toBe("₱8,235.20");

      // 4. Mid-flight switch to masked preserves masking and never resurrects stale digits on return.
      await renderPublicBoard(zeroPub, historicalTerm);
      await renderPublicBoard(samePub, currentTerm);
      await act(async () => {
        triggerIntersection(balanceEl(), true);
        flushNextRaf(1200);
      });
      expect(balanceEl().textContent).not.toBe("₱8,235.20");

      await renderPublicBoard(maskedPub, currentTerm);
      expect(balanceEl().hasAttribute("data-counter")).toBe(false);
      expect(moneyEl().textContent).toBe("₱8,***.**");
      expect(balanceEl().textContent).not.toMatch(/8,235|8235|\.20/);

      reducedMotionMatches = true;
      await renderPublicBoard(samePub, currentTerm);
      expect(balanceEl().textContent).toBe("₱8,235.20");
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("keeps aggregate Total distinct from literal stored category 'all' across both expense views, CSV exports, and reset controls", async () => {
    const baseLists = DEFAULT_SITE_SETTINGS.optionLists!;
    const literalLabelSettings: SiteSettings = {
      ...DEFAULT_SITE_SETTINGS,
      optionLists: {
        ...baseLists,
        financeCategories: [
          ...baseLists.financeCategories,
          { value: "all", label: "all", archived: false },
          { value: "category:all", label: "category:all", archived: false },
        ],
      },
    };
    const renamedLabelSettings: SiteSettings = {
      ...DEFAULT_SITE_SETTINGS,
      optionLists: {
        ...baseLists,
        financeCategories: [
          ...baseLists.financeCategories,
          { value: "all", label: "General Pool", archived: false },
          { value: "category:all", label: "Prefixed Pool", archived: false },
        ],
      },
    };
    expect(validateOptionLists(literalLabelSettings.optionLists)).toEqual([]);
    expect(validateOptionLists(renamedLabelSettings.optionLists)).toEqual([]);

    const literalAllPublication: TermPublication = {
      ...CURRENT_PUBLICATION,
      expenses: [
        {
          ...CURRENT_PUBLICATION.expenses[0],
          receipt: "OR-KEY-01",
          category: "all",
          description: "Council ledger paper",
          amountCents: 150_000,
        },
        {
          ...CURRENT_PUBLICATION.expenses[1],
          receipt: "OR-TR-02",
          category: "Training",
          description: "Leadership workshop",
          amountCents: 250_000,
        },
        {
          ...CURRENT_PUBLICATION.expenses[2],
          receipt: "OR-CATALL-03",
          category: "category:all",
          description: "Prefixed reserve kit",
          amountCents: 100_000,
        },
      ],
    };

    const dispatchedCategories: Array<{
      scope?: "all" | "category";
      category?: string;
      previewDocuments?: boolean;
    }> = [];
    const onCategorySelect = (event: Event) => {
      dispatchedCategories.push((event as CustomEvent).detail);
    };
    dom.window.addEventListener("fte-ssc:category-select", onCategorySelect);
    try {
      await renderBoard(literalAllPublication, currentTerm, "leading", literalLabelSettings);

      const bar = container.querySelector<HTMLElement>("#bar")!;
      const totalBtn = container.querySelector<HTMLButtonElement>(
        ".spending-list-total .funds-category-option",
      )!;
      const literalAllBtn = container.querySelector<HTMLButtonElement>(
        'li:not(.spending-list-total) > .funds-category-option[data-funds-category="all"]',
      )!;
      const literalAllSeg = container.querySelector<HTMLButtonElement>(
        '.seg[data-category="all"]',
      )!;
      const prefixedBtn = container.querySelector<HTMLButtonElement>(
        'li:not(.spending-list-total) > .funds-category-option[data-funds-category="category:all"]',
      )!;
      const mainCsv = container.querySelector<HTMLButtonElement>(
        ".spend-actions .funds-csv-trigger",
      )!;

      // 1. Initial aggregate state must not collide with the literal stored "all" category row or bar segment.
      expect(bar.className).not.toContain("has-active");
      expect(totalBtn.getAttribute("aria-pressed")).toBe("true");
      expect(literalAllBtn.getAttribute("aria-pressed")).toBe("false");
      expect(literalAllSeg.getAttribute("aria-pressed")).toBe("false");
      expect(mainCsv.getAttribute("aria-label")).toBe("Download all published expenses as CSV");

      await act(async () => mainCsv.click());
      const mainAggFilename = capturedDownloads.at(-1)!;
      const mainAggLines = (await capturedBlobs.at(-1)!.text()).trim().split("\r\n");
      expect(mainAggFilename).toBe("fte-ssc-expenses-ay-2026-2027-first-semester.csv");
      expect(mainAggLines).toHaveLength(4);

      // 2. Selecting literal stored "all" in the main view isolates its row, selection state, event detail, and CSV filename.
      await act(async () => literalAllBtn.click());
      expect(bar.className).toContain("has-active");
      expect(totalBtn.getAttribute("aria-pressed")).toBe("false");
      expect(literalAllBtn.getAttribute("aria-pressed")).toBe("true");
      expect(literalAllSeg.getAttribute("aria-pressed")).toBe("true");
      expect(dispatchedCategories.at(-1)).toEqual({
        scope: "category",
        category: "all",
        previewDocuments: false,
      });
      expect(mainCsv.getAttribute("aria-label")).toBe('Download expenses in category "all" as CSV');

      await act(async () => mainCsv.click());
      const mainLiteralAllFilename = capturedDownloads.at(-1)!;
      const mainLiteralAllLines = (await capturedBlobs.at(-1)!.text()).trim().split("\r\n");
      expect(mainLiteralAllFilename).toBe("fte-ssc-expenses-ay-2026-2027-first-semester-all.csv");
      expect(mainLiteralAllFilename).not.toBe(mainAggFilename);
      expect(mainLiteralAllLines).toHaveLength(2);
      expect(mainLiteralAllLines[1]).toContain("OR-KEY-01");
      expect(mainLiteralAllLines[1]).not.toContain("OR-TR-02");
      expect(mainLiteralAllLines[1]).toContain("₱1,***.**");
      expect(mainLiteralAllLines[1]).not.toMatch(/1500|1,500/);

      // Selecting prefixed stored key "category:all" stays distinct from both aggregate and literal "all".
      await act(async () => prefixedBtn.click());
      expect(prefixedBtn.getAttribute("aria-pressed")).toBe("true");
      expect(literalAllBtn.getAttribute("aria-pressed")).toBe("false");
      expect(totalBtn.getAttribute("aria-pressed")).toBe("false");
      await act(async () => mainCsv.click());
      const mainPrefixedLines = (await capturedBlobs.at(-1)!.text()).trim().split("\r\n");
      expect(mainPrefixedLines).toHaveLength(2);
      expect(mainPrefixedLines[1]).toContain("OR-CATALL-03");

      // 3. Reset controls on main view: Total row click and fte-ssc:selection-clear return to aggregate.
      await act(async () => literalAllSeg.click());
      expect(literalAllBtn.getAttribute("aria-pressed")).toBe("true");
      expect(totalBtn.getAttribute("aria-pressed")).toBe("false");

      await act(async () => totalBtn.click());
      expect(totalBtn.getAttribute("aria-pressed")).toBe("true");
      expect(literalAllBtn.getAttribute("aria-pressed")).toBe("false");
      expect(dispatchedCategories.at(-1)).toEqual({
        scope: "all",
        category: "Total",
        previewDocuments: false,
      });
      await act(async () => mainCsv.click());
      expect(capturedDownloads.at(-1)).toBe(mainAggFilename);
      expect((await capturedBlobs.at(-1)!.text()).trim().split("\r\n")).toHaveLength(4);

      await act(async () => literalAllBtn.click());
      expect(literalAllBtn.getAttribute("aria-pressed")).toBe("true");
      await act(async () => {
        dom.window.dispatchEvent(new dom.window.CustomEvent("fte-ssc:selection-clear"));
      });
      expect(totalBtn.getAttribute("aria-pressed")).toBe("true");
      expect(literalAllBtn.getAttribute("aria-pressed")).toBe("false");

      // 4. Spending Explorer: distinct option values, exact row filtering, CSV filename/rows, and Reset filters control.
      await act(async () => literalAllBtn.click());
      await act(async () => {
        container.querySelector<HTMLButtonElement>(".funds-view-all")!.click();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      const select = container.querySelector<HTMLSelectElement>("#funds-explorer-category")!;
      const search = container.querySelector<HTMLInputElement>("#funds-explorer-search")!;
      const dialogCsv = container.querySelector<HTMLButtonElement>(
        "#funds-explorer-dialog .funds-csv-trigger",
      )!;
      const list = container.querySelector<HTMLElement>("#funds-explorer-transactions-list")!;
      const status = container.querySelector<HTMLElement>("[data-funds-transactions-count]")!;

      const optionValues = Array.from(select.options).map((option) => option.value);
      expect(optionValues).toHaveLength(4);
      expect(new Set(optionValues).size).toBe(4);
      expect(select.value).toBe("all");
      expect(container.querySelectorAll("[data-funds-transaction]").length).toBe(3);
      expect(status.textContent).toBe("3 of 3 records · All categories");
      expect(list.getAttribute("aria-label")).toBe("All spending");
      expect(dialogCsv.getAttribute("aria-label")).toBe("Download all published expenses as CSV");

      // Aggregate Explorer CSV matches aggregate rows and filename.
      await act(async () => dialogCsv.click());
      expect(capturedDownloads.at(-1)).toBe(mainAggFilename);
      expect((await capturedBlobs.at(-1)!.text()).trim().split("\r\n")).toHaveLength(4);

      // Select literal stored "all" option ("category:all").
      const literalAllOptionValue = encodeExplorerCategoryOptionValue(selectFundsCategory("all"));
      expect(literalAllOptionValue).not.toBe("all");
      await act(async () => setSelectValue(select, literalAllOptionValue));
      expect(select.value).toBe(literalAllOptionValue);
      expect(
        Array.from(container.querySelectorAll("[data-funds-transaction]")).map((el) =>
          el.getAttribute("data-funds-transaction"),
        ),
      ).toEqual(["OR-KEY-01"]);
      expect(status.textContent).toBe("1 of 1 records · all");
      expect(list.getAttribute("aria-label")).toBe('Spending in category "all"');
      expect(dialogCsv.getAttribute("aria-label")).toBe(
        'Download expenses in category "all" as CSV',
      );

      await act(async () => dialogCsv.click());
      const explorerLiteralAllFilename = capturedDownloads.at(-1)!;
      const explorerLiteralAllLines = (await capturedBlobs.at(-1)!.text()).trim().split("\r\n");
      expect(explorerLiteralAllFilename).toBe(mainLiteralAllFilename);
      expect(explorerLiteralAllFilename).not.toBe(mainAggFilename);
      expect(explorerLiteralAllLines).toHaveLength(2);
      expect(explorerLiteralAllLines[1]).toContain("OR-KEY-01");
      expect(explorerLiteralAllLines[1]).not.toContain("OR-TR-02");

      // Search inside literal stored "all" produces distinct searched filename without raw query text.
      await act(async () => setInputValue(search, "OR-KEY"));
      expect(container.querySelectorAll("[data-funds-transaction]").length).toBe(1);
      expect(dialogCsv.getAttribute("aria-label")).toBe(
        'Download 1 matching expense in category "all" as CSV',
      );
      await act(async () => dialogCsv.click());
      const explorerLiteralAllFilteredName = capturedDownloads.at(-1)!;
      expect(explorerLiteralAllFilteredName).toBe(
        "fte-ssc-expenses-ay-2026-2027-first-semester-all-filtered.csv",
      );
      expect(explorerLiteralAllFilteredName).not.toContain("or-key");
      expect(explorerLiteralAllFilteredName).not.toBe(
        "fte-ssc-expenses-ay-2026-2027-first-semester-filtered.csv",
      );

      // Search miss inside literal stored "all" -> Reset filters restores aggregate & focuses search.
      await act(async () => setInputValue(search, "no-match-anywhere"));
      expect(container.querySelectorAll("[data-funds-transaction]").length).toBe(0);
      expect(dialogCsv.disabled).toBe(true);
      const resetBtn = Array.from(
        container.querySelectorAll<HTMLButtonElement>("#funds-explorer-transactions-list button"),
      ).find((button) => button.textContent?.trim() === "Reset filters")!;
      expect(resetBtn).toBeDefined();
      await act(async () => resetBtn.click());
      expect(search.value).toBe("");
      expect(select.value).toBe("all");
      expect(container.querySelectorAll("[data-funds-transaction]").length).toBe(3);
      expect(status.textContent).toBe("3 of 3 records · All categories");
      expect(document.activeElement).toBe(search);

      // Select prefixed stored key "category:all" -> isolates OR-CATALL-03 cleanly.
      const prefixedOptionValue = encodeExplorerCategoryOptionValue(
        selectFundsCategory("category:all"),
      );
      await act(async () => setSelectValue(select, prefixedOptionValue));
      expect(select.value).toBe(prefixedOptionValue);
      expect(
        Array.from(container.querySelectorAll("[data-funds-transaction]")).map((el) =>
          el.getAttribute("data-funds-transaction"),
        ),
      ).toEqual(["OR-CATALL-03"]);

      // Select back to aggregate option ("all") -> restores all 3 rows.
      await act(async () => setSelectValue(select, EXPLORER_ALL_CATEGORIES_OPTION_VALUE));
      expect(container.querySelectorAll("[data-funds-transaction]").length).toBe(3);

      // 5. Renamed label on literal stored "all" ("General Pool") uses displayed label in search, ARIA, and CSV filename without leaking hidden raw key "all".
      await renderBoard(literalAllPublication, currentTerm, "leading", renamedLabelSettings);
      await act(async () => setSelectValue(select, literalAllOptionValue));
      expect(status.textContent).toBe("1 of 1 records · General Pool");
      expect(list.getAttribute("aria-label")).toBe('Spending in category "General Pool"');
      expect(dialogCsv.getAttribute("aria-label")).toBe(
        'Download expenses in category "General Pool" as CSV',
      );
      await act(async () => dialogCsv.click());
      expect(capturedDownloads.at(-1)).toBe(
        "fte-ssc-expenses-ay-2026-2027-first-semester-general-pool.csv",
      );
      await act(async () => setInputValue(search, "all"));
      expect(container.querySelectorAll("[data-funds-transaction]").length).toBe(0);
      await act(async () => setInputValue(search, "General Pool"));
      expect(container.querySelectorAll("[data-funds-transaction]").length).toBe(1);

      // Term switch while literal stored "all" is selected resets cleanly to aggregate Total.
      await renderBoard(HISTORICAL_PUBLICATION, historicalTerm, "leading", renamedLabelSettings);
      expect(
        container
          .querySelector<HTMLButtonElement>(".spending-list-total .funds-category-option")!
          .getAttribute("aria-pressed"),
      ).toBe("true");
    } finally {
      dom.window.removeEventListener("fte-ssc:category-select", onCategorySelect);
    }
  });

  it("highlights only literal 'Total' documents on category click while aggregate Total links all and preserves legacy untagged events", async () => {
    const baseLists = DEFAULT_SITE_SETTINGS.optionLists!;
    const renamedTotalSettings: SiteSettings = {
      ...DEFAULT_SITE_SETTINGS,
      optionLists: {
        ...baseLists,
        financeCategories: [
          ...baseLists.financeCategories,
          { value: "Total", label: "Reserve Total", archived: false },
          { value: "Other", label: "Other", archived: false },
          { value: "all", label: "General Pool", archived: false },
        ],
      },
    };
    expect(validateOptionLists(renamedTotalSettings.optionLists)).toEqual([]);

    const totalPubBase = publicPublication(
      {
        ...CURRENT_PUBLICATION,
        records: [
          {
            ...CURRENT_PUBLICATION.records[0],
            id: "TotalDoc",
            title: "Literal total project doc",
          },
          {
            ...CURRENT_PUBLICATION.records[0],
            id: "OtherDoc",
            title: "Other category project doc",
          },
        ],
        reports: [],
        financeDocuments: [],
        expenses: [
          {
            ...CURRENT_PUBLICATION.expenses[0],
            receipt: "R1",
            category: "Total",
            description: "Literal total receipt",
            amountCents: 100_000,
          },
          {
            ...CURRENT_PUBLICATION.expenses[1],
            receipt: "R2",
            category: "Other",
            description: "Other receipt",
            amountCents: 200_000,
          },
          {
            ...CURRENT_PUBLICATION.expenses[2],
            receipt: "R3",
            category: "all",
            description: "Literal all receipt",
            amountCents: 50_000,
          },
        ],
      },
      "off",
    );
    const totalPub: PublicPublication = {
      ...totalPubBase,
      projectDocumentLinks: [
        { receipts: ["R1"], documentIds: ["TotalDoc"] },
        { receipts: ["R2"], documentIds: ["OtherDoc"] },
      ],
    };

    const dispatched: Array<{
      scope?: "all" | "category";
      category?: string;
      previewDocuments?: boolean;
    }> = [];
    const onCategorySelect = (event: Event) => {
      dispatched.push((event as CustomEvent).detail);
    };
    dom.window.addEventListener("fte-ssc:category-select", onCategorySelect);
    try {
      root ??= createRoot(container);
      await act(async () => {
        root!.render(
          createElement(
            ToastProvider,
            null,
            createElement(
              PublicCopyProvider,
              { settings: renamedTotalSettings },
              createElement(FundsOverview, { publication: totalPub, term: currentTerm }),
              createElement(DocumentsLibrary, { publication: totalPub, term: currentTerm }),
            ),
          ),
        );
      });

      const linkedRowIds = () =>
        Array.from(container.querySelectorAll<HTMLElement>("#documents .record-row.linked"))
          .map((row) => row.getAttribute("data-document-id"))
          .sort();
      const totalRowBtn = container.querySelector<HTMLButtonElement>(
        ".spending-list-total .funds-category-option",
      )!;
      const literalTotalBtn = container.querySelector<HTMLButtonElement>(
        'li:not(.spending-list-total) > .funds-category-option[data-funds-category="Total"]',
      )!;
      const mainCsv = container.querySelector<HTMLButtonElement>(
        ".spend-actions .funds-csv-trigger",
      )!;

      // 1. Selecting literal stored "Total" highlights ONLY R1 + TotalDoc, uses category color and renamed label.
      await act(async () => literalTotalBtn.click());
      expect(dispatched.at(-1)).toEqual({
        scope: "category",
        category: "Total",
        previewDocuments: false,
      });
      expect(mainCsv.getAttribute("aria-label")).toBe(
        'Download expenses in category "Reserve Total" as CSV',
      );
      expect(linkedRowIds()).toEqual(["R1", "TotalDoc"]);
      const literalTotalRow = container.querySelector<HTMLElement>(
        '#documents .record-row[data-document-id="R1"]',
      )!;
      expect(literalTotalRow.style.getPropertyValue("--link-color").trim()).toBe("#0c5df4");
      expect(literalTotalRow.querySelector(".linked-mark")?.getAttribute("aria-label")).toBe(
        "Linked to Reserve Total",
      );

      // 2. Selecting aggregate Total links ALL receipts and linked project docs, keeping "Linked to Total" & #0b4bc8.
      await act(async () => totalRowBtn.click());
      expect(dispatched.at(-1)).toEqual({
        scope: "all",
        category: "Total",
        previewDocuments: false,
      });
      expect(mainCsv.getAttribute("aria-label")).toBe("Download all published expenses as CSV");
      expect(linkedRowIds()).toEqual(["OtherDoc", "R1", "R2", "R3", "TotalDoc"]);
      expect(literalTotalRow.style.getPropertyValue("--link-color").trim()).toBe("#0b4bc8");
      expect(literalTotalRow.querySelector(".linked-mark")?.getAttribute("aria-label")).toBe(
        "Linked to Total",
      );

      // 3. Legacy untagged Total event preserves aggregate linking; untagged "all" and "Other" link only their literal categories.
      await act(async () => {
        dom.window.dispatchEvent(
          new dom.window.CustomEvent("fte-ssc:category-select", {
            detail: { category: "all", previewDocuments: true },
          }),
        );
      });
      expect(linkedRowIds()).toEqual(["R3"]);

      await act(async () => {
        dom.window.dispatchEvent(
          new dom.window.CustomEvent("fte-ssc:category-select", {
            detail: { category: "Total", previewDocuments: true },
          }),
        );
      });
      expect(linkedRowIds()).toEqual(["OtherDoc", "R1", "R2", "R3", "TotalDoc"]);
      expect(literalTotalRow.querySelector(".linked-mark")?.getAttribute("aria-label")).toBe(
        "Linked to Total",
      );

      await act(async () => {
        dom.window.dispatchEvent(
          new dom.window.CustomEvent("fte-ssc:category-select", {
            detail: { category: "Other", previewDocuments: true },
          }),
        );
      });
      expect(linkedRowIds()).toEqual(["OtherDoc", "R2"]);

      // 4. Clearing selection removes document links and returns FundsOverview to aggregate Total.
      await act(async () => literalTotalBtn.click());
      expect(linkedRowIds()).toEqual(["R1", "TotalDoc"]);
      const clearBtn = container.querySelector<HTMLButtonElement>(
        ".public-documents-clear-selection",
      )!;
      await act(async () => clearBtn.click());
      expect(linkedRowIds()).toEqual([]);
      expect(totalRowBtn.getAttribute("aria-pressed")).toBe("true");
      expect(literalTotalBtn.getAttribute("aria-pressed")).toBe("false");
    } finally {
      dom.window.removeEventListener("fte-ssc:category-select", onCategorySelect);
    }
  });

  it("disambiguates colliding captions across explorer options/status, receipt linked marks, and overview folder/aria for exact, case, and whitespace variants while preserving ordinary controls and CSV data", async () => {
    const baseLists = DEFAULT_SITE_SETTINGS.optionLists!;
    const exactCollidingSettings: SiteSettings = {
      ...DEFAULT_SITE_SETTINGS,
      optionLists: {
        ...baseLists,
        financeCategories: [
          ...baseLists.financeCategories,
          { value: "Alpha", label: "All categories", archived: false },
          { value: "Beta", label: "Total", archived: false },
          { value: "Gamma", label: "General Pool", archived: false },
        ],
      },
    };
    const variantCollidingSettings: SiteSettings = {
      ...DEFAULT_SITE_SETTINGS,
      optionLists: {
        ...baseLists,
        financeCategories: [
          ...baseLists.financeCategories,
          { value: "Alpha", label: "  all   categories  ", archived: false },
          { value: "Beta", label: "  TOTAL  ", archived: false },
          { value: "Gamma", label: "Reserve Total", archived: false },
        ],
      },
    };
    const unrenamedTotalSettings: SiteSettings = {
      ...DEFAULT_SITE_SETTINGS,
      optionLists: {
        ...baseLists,
        financeCategories: [
          ...baseLists.financeCategories,
          { value: "Total", label: "Total", archived: false },
          { value: "Gamma", label: "General Pool", archived: false },
        ],
      },
    };
    expect(validateOptionLists(exactCollidingSettings.optionLists)).toEqual([]);
    expect(validateOptionLists(variantCollidingSettings.optionLists)).toEqual([]);
    expect(validateOptionLists(unrenamedTotalSettings.optionLists)).toEqual([]);

    const buildPairPub = (betaKey: string): PublicPublication => {
      const base = publicPublication(
        {
          ...CURRENT_PUBLICATION,
          records: [
            { ...CURRENT_PUBLICATION.records[0], id: "AlphaDoc", title: "Alpha project doc" },
            { ...CURRENT_PUBLICATION.records[0], id: "BetaDoc", title: "Beta project doc" },
            { ...CURRENT_PUBLICATION.records[0], id: "GammaDoc", title: "Gamma project doc" },
          ],
          reports: [],
          financeDocuments: [],
          expenses: [
            {
              ...CURRENT_PUBLICATION.expenses[0],
              receipt: "R1",
              category: "Alpha",
              description: "Alpha receipt",
              amountCents: 100_000,
            },
            {
              ...CURRENT_PUBLICATION.expenses[1],
              receipt: "R2",
              category: betaKey,
              description: "Beta receipt",
              amountCents: 200_000,
            },
            {
              ...CURRENT_PUBLICATION.expenses[2],
              receipt: "R3",
              category: "Gamma",
              description: "Gamma receipt",
              amountCents: 100_000,
            },
          ],
        },
        "off",
      );
      return {
        ...base,
        projectDocumentLinks: [
          { receipts: ["R1"], documentIds: ["AlphaDoc"] },
          { receipts: ["R2"], documentIds: ["BetaDoc"] },
          { receipts: ["R3"], documentIds: ["GammaDoc"] },
        ],
      };
    };

    const mountPair = async (
      pub: PublicPublication,
      term: AcademicTerm,
      settings: SiteSettings,
    ) => {
      root ??= createRoot(container);
      await act(async () => {
        root!.render(
          createElement(
            ToastProvider,
            null,
            createElement(
              PublicCopyProvider,
              { settings },
              createElement(FundsOverview, { publication: pub, term }),
              createElement(DocumentsLibrary, { publication: pub, term }),
            ),
          ),
        );
      });
    };

    const linkedRowIds = () =>
      Array.from(container.querySelectorAll<HTMLElement>("#documents .record-row.linked"))
        .map((row) => row.getAttribute("data-document-id"))
        .sort();

    // 1. Exact colliding labels ("All categories" & "Total") alongside ordinary "General Pool".
    const pub = buildPairPub("Beta");
    await mountPair(pub, currentTerm, exactCollidingSettings);

    const totalRow = container.querySelector<HTMLElement>(".spending-list-total")!;
    const totalRowBtn = totalRow.querySelector<HTMLButtonElement>(".funds-category-option")!;
    const litBetaBtn = container.querySelector<HTMLButtonElement>(
      'li:not(.spending-list-total) > .funds-category-option[data-funds-category="Beta"]',
    )!;
    const litBetaSeg = container.querySelector<HTMLButtonElement>('.seg[data-category="Beta"]')!;
    const ordGammaBtn = container.querySelector<HTMLButtonElement>(
      'li:not(.spending-list-total) > .funds-category-option[data-funds-category="Gamma"]',
    )!;
    const ordGammaSeg = container.querySelector<HTMLButtonElement>('.seg[data-category="Gamma"]')!;
    const mainCsv = container.querySelector<HTMLButtonElement>(
      ".spend-actions .funds-csv-trigger",
    )!;

    // Overview folder captions, button aria-labels, bar segment aria-labels, and aggregate Total row.
    expect(totalRow.querySelector(".funds-category-name")?.textContent).toBe("Total");
    expect(litBetaBtn.querySelector(".funds-category-name")?.textContent).toBe('Category "Total"');
    expect(litBetaBtn.getAttribute("aria-label")).toBe(
      'Show category "Total" receipts, 50.0% of spending',
    );
    expect(litBetaSeg.getAttribute("aria-label")).toBe('Category "Total", 50.0 percent');
    expect(ordGammaBtn.querySelector(".funds-category-name")?.textContent).toBe("General Pool");
    expect(ordGammaBtn.getAttribute("aria-label")).toBe(
      "Show General Pool receipts, 25.0% of spending",
    );
    expect(ordGammaSeg.getAttribute("aria-label")).toBe("General Pool, 25.0 percent");

    // Clicking literal "Total" links only Beta receipt/doc with disambiguated linked-mark & raw CSV data.
    await act(async () => litBetaBtn.click());
    expect(linkedRowIds()).toEqual(["BetaDoc", "R2"]);
    const r2Mark = () =>
      container.querySelector<HTMLElement>(
        '#documents .record-row[data-document-id="R2"] .linked-mark',
      )!;
    expect(r2Mark().getAttribute("aria-label")).toBe('Linked to category "Total"');
    expect(r2Mark().getAttribute("title")).toBe('Linked to category "Total"');
    expect(
      container
        .querySelector<HTMLElement>('#documents .record-row[data-document-id="R2"]')!
        .style.getPropertyValue("--link-color")
        .trim(),
    ).toBe("#0c5df4");
    await act(async () => mainCsv.click());
    expect(capturedDownloads.at(-1)).toBe("fte-ssc-expenses-ay-2026-2027-first-semester-total.csv");
    const mainBetaCsv = await capturedBlobs.at(-1)!.text();
    expect(mainBetaCsv).toContain('"Total"');
    expect(mainBetaCsv).not.toContain('Category "Total"');

    // Aggregate Total still links all 6 docs with "Linked to Total" & #0b4bc8.
    await act(async () => totalRowBtn.click());
    expect(linkedRowIds()).toEqual(["AlphaDoc", "BetaDoc", "GammaDoc", "R1", "R2", "R3"]);
    expect(r2Mark().getAttribute("aria-label")).toBe("Linked to Total");
    expect(r2Mark().getAttribute("title")).toBe("Linked to Total");
    expect(
      container
        .querySelector<HTMLElement>('#documents .record-row[data-document-id="R2"]')!
        .style.getPropertyValue("--link-color")
        .trim(),
    ).toBe("#0b4bc8");

    // Legacy untagged events keep "Total" as aggregate and "Beta" as colliding literal.
    await act(async () => {
      dom.window.dispatchEvent(
        new dom.window.CustomEvent("fte-ssc:category-select", {
          detail: { category: "Beta", previewDocuments: true },
        }),
      );
    });
    expect(linkedRowIds()).toEqual(["BetaDoc", "R2"]);
    expect(r2Mark().getAttribute("aria-label")).toBe('Linked to category "Total"');
    expect(r2Mark().getAttribute("title")).toBe('Linked to category "Total"');

    await act(async () => {
      dom.window.dispatchEvent(
        new dom.window.CustomEvent("fte-ssc:category-select", {
          detail: { category: "Total", previewDocuments: true },
        }),
      );
    });
    expect(linkedRowIds()).toEqual(["AlphaDoc", "BetaDoc", "GammaDoc", "R1", "R2", "R3"]);
    expect(r2Mark().getAttribute("aria-label")).toBe("Linked to Total");

    // Ordinary control keeps verbatim "Linked to General Pool".
    await act(async () => ordGammaBtn.click());
    expect(linkedRowIds()).toEqual(["GammaDoc", "R3"]);
    const r3Mark = container.querySelector<HTMLElement>(
      '#documents .record-row[data-document-id="R3"] .linked-mark',
    )!;
    expect(r3Mark.getAttribute("aria-label")).toBe("Linked to General Pool");
    expect(r3Mark.getAttribute("title")).toBe("Linked to General Pool");

    // Explorer options & status disambiguate literal "All categories" from aggregate while keeping raw CSV & search.
    await act(async () => {
      container.querySelector<HTMLButtonElement>(".funds-view-all")!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const select = container.querySelector<HTMLSelectElement>("#funds-explorer-category")!;
    const status = container.querySelector<HTMLElement>("[data-funds-transactions-count]")!;
    const search = container.querySelector<HTMLInputElement>("#funds-explorer-search")!;
    const dialogCsv = container.querySelector<HTMLButtonElement>(
      "#funds-explorer-dialog .funds-csv-trigger",
    )!;
    const list = container.querySelector<HTMLElement>("#funds-explorer-transactions-list")!;

    const alphaOptVal = encodeExplorerCategoryOptionValue(selectFundsCategory("Alpha"));
    const gammaOptVal = encodeExplorerCategoryOptionValue(selectFundsCategory("Gamma"));
    const optText = (val: string) =>
      Array.from(select.options)
        .find((option) => option.value === val)
        ?.textContent?.trim();

    expect(optText(EXPLORER_ALL_CATEGORIES_OPTION_VALUE)).toBe("All categories");
    expect(optText(alphaOptVal)).toBe('Category "All categories"');
    expect(optText(gammaOptVal)).toBe("General Pool");
    expect(status.textContent?.trim()).toBe("3 of 3 records · All categories");

    await act(async () => setSelectValue(select, alphaOptVal));
    expect(status.textContent?.trim()).toBe('1 of 1 records · Category "All categories"');
    expect(list.getAttribute("aria-label")).toBe('Spending in category "All categories"');
    expect(dialogCsv.getAttribute("aria-label")).toBe(
      'Download expenses in category "All categories" as CSV',
    );
    expect(
      Array.from(container.querySelectorAll("[data-funds-transaction]")).map((el) =>
        el.getAttribute("data-funds-transaction"),
      ),
    ).toEqual(["R1"]);
    await act(async () => dialogCsv.click());
    const alphaCsv = await capturedBlobs.at(-1)!.text();
    expect(alphaCsv).toContain('"All categories"');
    expect(alphaCsv).not.toContain('Category "All categories"');

    // Ordinary control in Explorer stays verbatim.
    await act(async () => setSelectValue(select, gammaOptVal));
    expect(status.textContent?.trim()).toBe("1 of 1 records · General Pool");

    // Reset filters returns to aggregate "All categories".
    await act(async () => setSelectValue(select, alphaOptVal));
    await act(async () => setInputValue(search, "no-match"));
    const resetBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>("#funds-explorer-transactions-list button"),
    ).find((button) => button.textContent?.trim() === "Reset filters")!;
    await act(async () => resetBtn.click());
    expect(select.value).toBe(EXPLORER_ALL_CATEGORIES_OPTION_VALUE);
    expect(status.textContent?.trim()).toBe("3 of 3 records · All categories");
    await act(async () =>
      container.querySelector<HTMLButtonElement>(".funds-explorer-close")!.click(),
    );

    // 2. Case and whitespace variants ("  all   categories  " & "  TOTAL  ") alongside ordinary "Reserve Total".
    await mountPair(pub, currentTerm, variantCollidingSettings);

    const varBetaBtn = container.querySelector<HTMLButtonElement>(
      'li:not(.spending-list-total) > .funds-category-option[data-funds-category="Beta"]',
    )!;
    const varBetaSeg = container.querySelector<HTMLButtonElement>('.seg[data-category="Beta"]')!;
    const varGammaBtn = container.querySelector<HTMLButtonElement>(
      'li:not(.spending-list-total) > .funds-category-option[data-funds-category="Gamma"]',
    )!;
    expect(varBetaBtn.querySelector(".funds-category-name")?.textContent).toBe('Category "TOTAL"');
    expect(varBetaBtn.getAttribute("aria-label")).toBe(
      'Show category "TOTAL" receipts, 50.0% of spending',
    );
    expect(varBetaSeg.getAttribute("aria-label")).toBe('Category "TOTAL", 50.0 percent');
    expect(varGammaBtn.querySelector(".funds-category-name")?.textContent).toBe("Reserve Total");

    await act(async () => varBetaBtn.click());
    expect(linkedRowIds()).toEqual(["BetaDoc", "R2"]);
    expect(r2Mark().getAttribute("aria-label")).toBe('Linked to category "TOTAL"');
    expect(r2Mark().getAttribute("title")).toBe('Linked to category "TOTAL"');

    await act(async () => varGammaBtn.click());
    expect(
      container
        .querySelector<HTMLElement>('#documents .record-row[data-document-id="R3"] .linked-mark')!
        .getAttribute("aria-label"),
    ).toBe("Linked to Reserve Total");

    await act(async () => {
      container.querySelector<HTMLButtonElement>(".funds-view-all")!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const varSelect = container.querySelector<HTMLSelectElement>("#funds-explorer-category")!;
    const varStatus = container.querySelector<HTMLElement>("[data-funds-transactions-count]")!;
    expect(
      Array.from(varSelect.options)
        .find((option) => option.value === alphaOptVal)
        ?.textContent?.trim(),
    ).toBe('Category "all   categories"');
    await act(async () => setSelectValue(varSelect, alphaOptVal));
    expect(varStatus.textContent?.trim()).toBe('1 of 1 records · Category "all   categories"');
    await act(async () =>
      container.querySelector<HTMLButtonElement>(".funds-explorer-close")!.click(),
    );

    // 3. Unrenamed literal key "Total" keeps distinct folder/aria/linked-mark while preserving raw key & receipt set.
    const unrenamedPub = buildPairPub("Total");
    await mountPair(unrenamedPub, currentTerm, unrenamedTotalSettings);
    const unrenamedLitBtn = container.querySelector<HTMLButtonElement>(
      'li:not(.spending-list-total) > .funds-category-option[data-funds-category="Total"]',
    )!;
    expect(unrenamedLitBtn.querySelector(".funds-category-name")?.textContent).toBe(
      'Category "Total"',
    );
    expect(unrenamedLitBtn.getAttribute("aria-label")).toBe(
      'Show category "Total" receipts, 50.0% of spending',
    );
    await act(async () => unrenamedLitBtn.click());
    expect(linkedRowIds()).toEqual(["BetaDoc", "R2"]);
    expect(r2Mark().getAttribute("aria-label")).toBe('Linked to category "Total"');
    expect(r2Mark().getAttribute("title")).toBe('Linked to category "Total"');

    // Clear selection & term switch cleanly clear links and restore aggregate Total.
    await act(async () =>
      container.querySelector<HTMLButtonElement>(".public-documents-clear-selection")!.click(),
    );
    expect(linkedRowIds()).toEqual([]);
    expect(
      container
        .querySelector<HTMLButtonElement>(".spending-list-total .funds-category-option")!
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });
});
