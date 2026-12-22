import { describe, expect, it } from "vitest";
import {
  buildExpensesCsv,
  computeAnchoredPopoverPosition,
  expenseCategorySummaries,
  expensesCsvFilename,
  filterExpensesByCategory,
} from "../src/components/public/funds-overview";
import { CURRENT_PUBLICATION, PUBLIC_TERMS } from "../src/domain/public-board-fixture";
import { renderFundsForTest } from "./helpers/render-funds";

const term = { ...PUBLIC_TERMS[0], isCurrent: true };

function renderFunds(publication: typeof CURRENT_PUBLICATION, includeExplorer = false) {
  return renderFundsForTest(publication, term, includeExplorer);
}

describe("FundsOverview sparse publication handling", () => {
  it("marks the funds view as one product frame with an interactive spending explorer", () => {
    const markup = renderFunds(CURRENT_PUBLICATION, true);

    expect(markup).toContain('data-chapter-theme="light"');
    expect(markup).toContain("data-funds-product");
    expect(markup).toContain('data-funds-expense-explorer="true"');
    expect(markup).toContain("Spending by category");
    expect(markup).toContain("Download CSV");
    expect(markup).toContain(`All spending (${CURRENT_PUBLICATION.expenses.length})`);
    expect(markup).toContain('data-funds-category="Student support"');
    expect(markup).toContain('data-category="Total"');
    expect(markup).toContain("funds-explorer-categories");
    expect(markup).toContain("funds-explorer-transactions");
  });

  it("explains the stars only while amounts are masked", () => {
    const masked = renderFundsForTest(CURRENT_PUBLICATION, term, false, "leading");
    expect(masked).toContain("A star (*) stands in for a digit that is hidden on the public site.");
    expect(renderFundsForTest(CURRENT_PUBLICATION, term, false, "off")).not.toContain(
      "data-hidden-amount-note",
    );
  });

  it("renders allocation bars without embedding presentation colors", () => {
    const markup = renderFunds(CURRENT_PUBLICATION);

    expect(markup).not.toContain("funds-category-track");
    expect(markup).not.toContain("#0157d0");
  });

  it("connects the allocation graphic to the same category controls and exact totals", () => {
    const markup = renderFunds(CURRENT_PUBLICATION);

    expect(markup).toContain('aria-label="Show Student support receipts, 29.6% of spending"');
    expect(markup).toContain('data-funds-category="Student support"');
    expect(markup).toContain('aria-controls="funds-explorer-dialog"');
    expect(markup).toContain('data-funds-category="Student support"');
  });

  it("omits all-null categories and does not claim an equation or reconciliation", () => {
    const sparsePublication = {
      ...CURRENT_PUBLICATION,
      expenses: [],
      funds: {
        ...CURRENT_PUBLICATION.funds,
        openingCents: null,
        inflowCents: null,
        outflowCents: null,
        committedCents: null,
        availableCents: null,
      },
    };
    const markup = renderFunds(sparsePublication);

    expect(markup).toContain("Unavailable");
    expect(markup).not.toContain("No published spending categories are available.");
    expect(markup).not.toContain("funds-category-track");
    expect(markup).not.toContain("Reconciliation");
    expect(markup).not.toContain("Published expenses reconcile to outflow");
    expect(markup).not.toMatch(/₱[\d,.]+\s*\+/);
  });

  it("ends at the balance when a complete ledger has zero spending categories", () => {
    const markup = renderFunds({
      ...CURRENT_PUBLICATION,
      expenses: [],
      funds: { ...CURRENT_PUBLICATION.funds, outflowCents: 0 },
    });

    expect(markup).toContain("How the balance works");
    expect(markup).not.toContain('data-funds-expense-explorer="true"');
    expect(markup).not.toContain("Spending by category");
    expect(markup).not.toContain("Download CSV");
    expect(markup).not.toContain("All spending (0)");
    expect(markup).not.toContain("stack-labels");
    expect(markup).not.toContain("total-row");
    expect(markup).not.toContain("No published spending categories");
  });

  it("keeps adjustments readable without drawing a misleading part-to-whole chart", () => {
    const publication = {
      ...CURRENT_PUBLICATION,
      expenses: [{ ...CURRENT_PUBLICATION.expenses[0], amountCents: -12500 }],
    };
    const markup = renderFunds(publication, true);
    expect(markup).not.toContain("funds-category-track");
    expect(markup).toContain("-₱125.00");
    expect(markup).not.toContain("0.0% of spending");
    expect(markup).toContain("data-funds-transaction=");
  });

  it("keeps the outflow comparison truthful when another category is unavailable", () => {
    const sparsePublication = {
      ...CURRENT_PUBLICATION,
      expenses: [],
      funds: {
        ...CURRENT_PUBLICATION.funds,
        committedCents: null,
      },
    };
    const markup = renderFunds(sparsePublication);

    expect(markup).toContain("Semestral Budget");
    expect(markup).not.toContain("Reconciliation");
    expect(markup).not.toContain("Published expenses reconcile to outflow");
    expect(markup).not.toMatch(/₱[\d,.]+\s*\+/);
  });

  it("routes every receipt to Documents instead of maintaining a second file viewer", () => {
    const publication = {
      ...CURRENT_PUBLICATION,
      expenses: CURRENT_PUBLICATION.expenses.map((expense, index) =>
        index === 0 ? { ...expense, filePath: "/documents/not-a-pdf.txt" } : expense,
      ),
      financeDocuments: CURRENT_PUBLICATION.financeDocuments.map((document, index) =>
        index === 0 ? { ...document, filePath: "/documents/not-a-pdf.txt" } : document,
      ),
    };
    const markup = renderFunds(publication, true);

    expect(markup).toContain('href="#receipts-OR-2026-041"');
    expect(markup).not.toContain("funds-voucher-trigger");
    expect(markup).not.toContain("DocumentViewerDialog");
    expect(markup).toContain('<dialog id="funds-explorer-dialog"');
  });

  it("renders the balance equation with inline term actions inside a rows-animated region", () => {
    const markup = renderFunds(CURRENT_PUBLICATION);

    expect(markup).toContain('id="reconcileBody"');
    expect(markup).toContain("reconcile-inner");
    expect(markup).toContain("math-label");
    expect(markup).toContain('id="spentRoute"');
    expect(markup).toContain('id="commitInfoBtn"');
    expect(markup).toContain("Explain Semestral Budget");
  });

  it("omits publication checks and finance documents links from the spending panel", () => {
    const markup = renderFunds(CURRENT_PUBLICATION);

    expect(markup).not.toContain("funds-publication-checks");
    expect(markup).not.toContain("funds-finance-documents");
    expect(markup).not.toContain("Publication checks");
    expect(markup).not.toContain("Browse finance documents");
    expect(markup).not.toContain("funds-finance-doc-card");
    expect(markup).not.toContain("First Semester Financial Report");
  });
});

describe("published expense explorer helpers", () => {
  it("groups published expenses by category and keeps exact centavo totals", () => {
    const summaries = expenseCategorySummaries(CURRENT_PUBLICATION.expenses);
    const studentSupport = summaries.find((summary) => summary.category === "Student support");

    expect(studentSupport).toEqual({
      category: "Student support",
      amountCents: 3_288_450,
      count: 3,
    });
    expect(summaries[0]?.amountCents).toBeGreaterThanOrEqual(summaries[1]?.amountCents ?? 0);
  });

  it("filters evidence rows by an existing category without inventing categories", () => {
    const filtered = filterExpensesByCategory(CURRENT_PUBLICATION.expenses, "Training");

    expect(filtered).toHaveLength(2);
    expect(filtered.every((expense) => expense.category === "Training")).toBe(true);
    expect(filterExpensesByCategory(CURRENT_PUBLICATION.expenses, "Unknown category")).toEqual([]);
  });

  it("escapes CSV values and uses a stable column order", () => {
    const csv = buildExpensesCsv([
      {
        ...CURRENT_PUBLICATION.expenses[0],
        description: 'Learning, "access"\nkit',
      },
    ]);

    expect(csv).toBe(
      [
        // The UTF-8 byte order mark prefixes the header record itself, so the
        // sheet has no empty first line.
        "\uFEFFReceipt,Description,Category,Transaction date,Posted date,Amount (PHP),Status",
        '"OR-2026-041","Learning, ""access""\nkit","Learning facilities","05 Aug 2026","07 Aug 2026","12450.00","Published"',
        "",
      ].join("\r\n"),
    );
  });

  it("uses a deterministic, filesystem-safe CSV filename", () => {
    // The en dash was transliterated away, so the digest guard is part of the
    // name: it is what keeps this file distinct from the ASCII-dash slug below.
    expect(expensesCsvFilename("AY 2026–2027 / First Semester")).toBe(
      "fte-ssc-expenses-ay-2026-2027-first-semester-3ed.csv",
    );
    expect(expensesCsvFilename("ay-2026-2027-first-semester", "Student support")).toBe(
      "fte-ssc-expenses-ay-2026-2027-first-semester-student-support.csv",
    );
  });

  it("keeps two slugs that transliterate identically on distinct filenames", () => {
    // A naive token collapses these onto one file; the digest guard keeps them apart.
    expect(expensesCsvFilename("AY 2026–2027 / First Semester")).not.toBe(
      expensesCsvFilename("AY 2026-2027 / First Semester"),
    );
  });

  it("renders category controls and keeps every published transaction in the Explorer dialog", () => {
    const markup = renderFunds(CURRENT_PUBLICATION, true);

    expect(markup).toContain('data-funds-expense-explorer="true"');
    expect(markup).toContain('data-funds-category="Student support"');
    expect(markup).toContain('class="funds-explorer-categories"');
    expect(markup).not.toContain("funds-category-track");
    expect(markup).toContain("data-funds-transactions-count");
    expect(markup).toContain("Download CSV");
    expect(markup.match(/data-funds-transaction=/g)).toHaveLength(
      CURRENT_PUBLICATION.expenses.length,
    );
    expect(markup).toContain('id="funds-explorer-dialog"');
    expect(markup).toContain('aria-label="All spending"');
    expect(markup).not.toContain('id="funds-spending-title"');
    expect(markup).toContain('aria-labelledby="funds-explorer-title"');
    expect(markup).toContain('type="search"');
    expect(markup).toContain("All spending (13)");
    expect(markup).not.toContain("Show fewer spending rows");
  });

  it("uses a single native category button for each allocation bar", () => {
    const markup = renderFunds(CURRENT_PUBLICATION);

    const categories = expenseCategorySummaries(CURRENT_PUBLICATION.expenses);
    expect(markup).not.toContain("funds-category-track");
    expect(markup.match(/data-funds-category=/g)).toHaveLength(categories.length + 1);
    expect(markup.match(/funds-category-card/g)?.length ?? 0).toBe(0);
  });

  it("prefix-guards formula payloads in text fields while leaving Amount numeric (loop-robust-r9)", () => {
    const csv = buildExpensesCsv([
      {
        ...CURRENT_PUBLICATION.expenses[0],
        receipt: "@external",
        description: "=CMD('calc')|run",
      },
    ]);

    expect(csv).toContain('"\'@external"');
    expect(csv).toContain("\"'=CMD('calc')|run\"");
    expect(csv).toContain(',"12450.00",');
    expect(csv).not.toContain("'12450.00");
  });
});

it("keeps the dormant explorer shell in SSR and loads its transactions only on interaction", () => {
  const markup = renderFunds(CURRENT_PUBLICATION);
  expect(markup).toContain('<dialog id="funds-explorer-dialog"');
  expect(markup).not.toContain("data-funds-transaction=");
  expect(markup).not.toContain('id="funds-explorer-search"');
});

describe("computeAnchoredPopoverPosition", () => {
  it("produces scroll-invariant host-relative coordinates when trigger and host scroll together", () => {
    const beforeScroll = computeAnchoredPopoverPosition({
      triggerRect: { left: 420, right: 560, top: 300, bottom: 356, width: 140 },
      hostOrigin: { x: 140, y: 120 },
      viewport: { width: 1440, height: 900 },
      popoverSize: { width: 188, height: 86 },
      align: "center",
      paddingX: 10,
      paddingY: 12,
      gap: 10,
    });
    const afterScrollDown200 = computeAnchoredPopoverPosition({
      triggerRect: { left: 420, right: 560, top: 100, bottom: 156, width: 140 },
      hostOrigin: { x: 140, y: -80 },
      viewport: { width: 1440, height: 900 },
      popoverSize: { width: 188, height: 86 },
      align: "center",
      paddingX: 10,
      paddingY: 12,
      gap: 10,
    });

    expect(afterScrollDown200).toEqual(beforeScroll);
    expect(beforeScroll).toEqual({ left: 256, top: 246 });
  });

  it("clamps narrow-viewport popovers inside viewport edges with zero horizontal overflow", () => {
    const metricAt320 = computeAnchoredPopoverPosition({
      triggerRect: { left: 16, right: 304, top: 320, bottom: 380, width: 288 },
      hostOrigin: { x: 0, y: 100 },
      viewport: { width: 320, height: 800 },
      popoverSize: { width: 188, height: 86 },
      align: "center",
      paddingX: 10,
      paddingY: 12,
      gap: 10,
    });
    expect(metricAt320.left).toBe(66);
    expect(metricAt320.left + 188).toBeLessThanOrEqual(310);

    const commitNearLeftEdgeAt320 = computeAnchoredPopoverPosition({
      triggerRect: { left: 120, right: 164, top: 410, bottom: 454, width: 44 },
      hostOrigin: { x: 0, y: 100 },
      viewport: { width: 320, height: 800 },
      popoverSize: { width: 236, height: 118 },
      align: "end",
      paddingX: 14,
      paddingY: 14,
      gap: 10,
    });
    expect(commitNearLeftEdgeAt320.left).toBe(14);
    expect(commitNearLeftEdgeAt320.left + 236).toBeLessThanOrEqual(306);
  });

  it("flips above the trigger when near the bottom of the viewport and respects minTop", () => {
    const flipped = computeAnchoredPopoverPosition({
      triggerRect: { left: 600, right: 644, top: 760, bottom: 804, width: 44 },
      hostOrigin: { x: 140, y: 200 },
      viewport: { width: 1440, height: 840 },
      popoverSize: { width: 236, height: 118 },
      align: "end",
      paddingX: 14,
      paddingY: 14,
      gap: 10,
      minTop: 84,
    });
    // 760 - 118 - 10 = 632 in viewport -> 632 - 200 = 432 relative to host
    expect(flipped).toEqual({ left: 268, top: 432 });
  });
});
