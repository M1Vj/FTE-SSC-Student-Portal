import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactElement } from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { AdminExpense, AdminExpenseStatus } from "../src/domain/admin-data";
import { buildExpenseCsv } from "../src/components/admin/finances/spending-preview";
import { content as financesHelp } from "../src/components/admin/help/content/finances";
import {
  FINANCE_PAGE_SIZE,
  buildCorrectionFormData,
  buildCorrectionPayload,
  buildExpenseProjectMap,
  buildExpenseSaveFormData,
  buildPublishFormData,
  buildVoidFormData,
  categoryTotals,
  changedExpenseFields,
  clampPage,
  dataHealthNotice,
  filterExpenses,
  financePageSizeForWidth,
  formatAuditDate,
  formatExpenseDate,
  formatExpenseDateShort,
  isReceiptConflictError,
  isValidIsoDate,
  isVersionConflictError,
  formatMoneyInput,
  isMoneyDraftChanged,
  parseMoneyCents,
  nextReceiptNumber,
  normalizeExpenseSort,
  normalizeExpenseStatus,
  projectLinksWithExpenses,
  readMultiParam,
  readRawMultiParam,
  sortExpenses,
  summarizeSelectedValues,
  validateExpenseForm,
} from "../src/components/admin/finances/finances-lib";

const pageReads = vi.hoisted(() => ({
  access: vi.fn(),
  listExpenses: vi.fn(),
  getFundsSummary: vi.fn(),
  getFinancesTerm: vi.fn(),
  getPublicFunds: vi.fn(),
  listLegacyDocumentCatalog: vi.fn(),
  listProjects: vi.fn(),
  getAdminSettings: vi.fn(),
}));
vi.mock("@/server/admin/permissions", () => ({ requireAdminSection: pageReads.access }));
vi.mock("@/server/admin/reader", () => ({
  adminReader: { for: () => pageReads, getAdminSettings: pageReads.getAdminSettings },
}));
vi.mock("@/server/admin/store", () => ({ EXPENSE_CATEGORIES: ["Training", "Operations"] }));
vi.mock("@/components/admin/finances/finances-client", () => ({
  FinancesClient: function FinancesClient() {
    return null;
  },
  FinancesLoadError: function FinancesLoadError() {
    return null;
  },
}));
vi.mock("@/components/admin/ui/states", () => ({ LoadingRegion: () => null }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/admin/finances",
}));

describe("finance dialog rendered regression contracts", () => {
  it("hides expense writes when the reader supplies no version", async () => {
    const { ExpenseDetailDialog } = await import(
      process.env.FIN_PROOF_EXPENSE_MODULE ?? "../src/components/admin/finances/expense-sheets"
    );
    const markup = renderToStaticMarkup(
      createElement(ExpenseDetailDialog, {
        expense: expense("OR-2026-041", "2026-09-01", 10000),
        categories: ["Training"],
        projectTitle: null,
        allowCorrections: true,
        onClose: () => {},
        onEdit: () => {},
        onVoidRequest: () => {},
      }),
    );
    expect(markup).toContain("Reload this expense before making changes.");
    expect(markup).not.toContain("Void…");
    expect(markup).not.toMatch(/>Edit<|>Publish</);
  });
  it("offers direct void for Approved expenses and announces the receipt file tab", async () => {
    const { ExpenseDetailDialog } = await import("../src/components/admin/finances/expense-sheets");
    const markup = renderToStaticMarkup(
      createElement(ExpenseDetailDialog, {
        expense: {
          ...expense("OR-2026-041", "2026-09-01", 10000),
          filePath: "/documents/receipt.pdf",
          updatedAt: "2026-10-01T00:00:00Z",
        },
        categories: ["Training"],
        projectTitle: null,
        allowCorrections: false,
        onClose: () => {},
        onEdit: () => {},
        onVoidRequest: () => {},
      }),
    );
    expect(markup).toContain("Void…");
    expect(markup).toContain("(opens in new tab)");
    expect(markup).toMatch(/class="fin-desc__receipt">No linked project/);
  });
  it("shows corrections for published expenses only when enabled", async () => {
    const { ExpenseDetailDialog } = await import("../src/components/admin/finances/expense-sheets");
    const props = {
      expense: {
        ...expense("OR-2026-041", "2026-09-01", 10000, "Training", "Published"),
        updatedAt: "2026-10-01T00:00:00Z",
      },
      categories: ["Training"],
      projectTitle: null,
      onClose: () => {},
      onEdit: () => {},
      onVoidRequest: () => {},
    };
    expect(
      renderToStaticMarkup(
        createElement(ExpenseDetailDialog, { ...props, allowCorrections: true }),
      ),
    ).toContain("<span>Correct…</span>");
    expect(
      renderToStaticMarkup(
        createElement(ExpenseDetailDialog, { ...props, allowCorrections: false }),
      ),
    ).not.toContain("Correct…");
  });
  it("removes the unimplemented upload input from the log form", async () => {
    const { ExpenseFormDialog } = await import("../src/components/admin/finances/expense-sheets");
    const markup = renderToStaticMarkup(
      createElement(ExpenseFormDialog, {
        open: true,
        onOpenChange: () => {},
        mode: { kind: "log" },
        expense: null,
        categories: ["Training"],
        suggestedReceipt: "OR-2026-001",
        today: "2026-10-01",
      }),
    );
    expect(markup).not.toContain('type="file"');
    expect(markup).toContain("Description");
  });
});

describe("finance page load and authorization boundaries", () => {
  beforeEach(() => {
    pageReads.access.mockResolvedValue({ sections: ["finances"] });
    pageReads.listExpenses.mockResolvedValue([]);
    pageReads.getFundsSummary.mockResolvedValue({ availableCents: 0 });
    pageReads.getFinancesTerm.mockResolvedValue({
      id: "TERM-2026-2027-FIRST",
      semester: "First Semester",
      academicYear: "2026-2027",
    });
    pageReads.getPublicFunds.mockResolvedValue(null);
    pageReads.listLegacyDocumentCatalog.mockResolvedValue({
      termId: "TERM-2026-2027-FIRST",
      entries: [],
    });
    pageReads.listProjects.mockResolvedValue([]);
    pageReads.getAdminSettings.mockResolvedValue({ allowCorrections: false });
    vi.clearAllMocks();
  });
  it.each(["listExpenses", "getFundsSummary"] as const)(
    "%s failure offers safe Retry instead of a 500",
    async (read) => {
      pageReads[read].mockRejectedValue(new Error("private upstream details"));
      const { default: page } = await import("../app/(admin)/admin/finances/page");
      const result = (await page()) as ReactElement;
      expect(typeof result.type === "function" && result.type.name).toBe("FinancesLoadError");
      expect(JSON.stringify(result)).not.toContain("private upstream details");
    },
  );
  it.each(["listProjects", "getAdminSettings"] as const)(
    "%s fallback is disclosed",
    async (read) => {
      pageReads[read].mockRejectedValue(new Error("unavailable"));
      const { default: page } = await import("../app/(admin)/admin/finances/page");
      const result = (await page()) as ReactElement<{
        children: ReactElement<{ dataDegraded: string }>;
      }>;
      expect(result.props.children.props.dataDegraded).toContain("did not load");
    },
  );
  it("a finance officer without Projects access still gets the ledger", async () => {
    // The scoped reader throws before it returns a promise.
    pageReads.listProjects.mockImplementation(() => {
      throw Object.assign(new Error("Forbidden"), { code: "forbidden" });
    });
    const { default: page } = await import("../app/(admin)/admin/finances/page");
    const result = (await page()) as ReactElement<{
      children: ReactElement<{ dataDegraded: string | null; projects: unknown[] }>;
    }>;
    expect(result.props.children.props.projects).toEqual([]);
    expect(result.props.children.props.dataDegraded).toBe(
      dataHealthNotice({ projectsOk: false, settingsOk: true, projectsForbidden: true }),
    );
  });
  it("a restricted officer cannot trigger financial reads", async () => {
    pageReads.access.mockRejectedValue({ code: "forbidden" });
    const { default: page } = await import("../app/(admin)/admin/finances/page");
    await expect(page()).rejects.toMatchObject({ code: "forbidden" });
    expect(pageReads.listExpenses).not.toHaveBeenCalled();
    expect(pageReads.getFinancesTerm).not.toHaveBeenCalled();
    expect(pageReads.getFundsSummary).not.toHaveBeenCalled();
    expect(pageReads.getPublicFunds).not.toHaveBeenCalled();
  });
});

function expense(
  receipt: string,
  transactedOn: string,
  amountCents: number,
  category = "Training",
  status: AdminExpenseStatus = "Approved",
  description = receipt,
): AdminExpense {
  return {
    receipt,
    description,
    category,
    transactedOn,
    postedOn: status === "Published" ? transactedOn : null,
    amountCents,
    status,
    voidReason: status === "Voided" ? "Duplicate entry" : null,
    voidedAt: status === "Voided" ? `${transactedOn}T10:00:00.000Z` : null,
  };
}

describe("finance expense helpers", () => {
  it("formats transaction dates with the year", () => {
    expect(formatExpenseDate("2026-08-05")).toBe("5 Aug 2026");
  });

  it("validates actual ISO calendar dates, including leap days", () => {
    expect(isValidIsoDate("2024-02-29")).toBe(true);
    expect(isValidIsoDate("2026-02-30")).toBe(false);
    expect(isValidIsoDate("2026-13-01")).toBe(false);
    expect(isValidIsoDate("2026-9-01")).toBe(false);
  });

  it("suggests the first receipt for the current year when only older receipts exist", () => {
    expect(nextReceiptNumber(["OR-2025-099", "bad-value"], "2026")).toBe("OR-2026-001");
  });

  it("continues the greatest receipt sequence in the current year", () => {
    expect(nextReceiptNumber(["OR-2026-041", "OR-2026-007"], "2026")).toBe("OR-2026-042");
  });

  it("does not suggest a receipt outside the three-digit format", () => {
    expect(nextReceiptNumber(["OR-2026-999"], "2026")).toBeNull();
  });

  it("filters by category, status, description, and receipt without changing the source list", () => {
    const rows = [
      expense("OR-2026-041", "2026-08-05", 1_245_000, "Training", "Approved", "Workshop snacks"),
      expense("OR-2026-042", "2026-08-06", 250_000, "Operations", "Published", "Printer ink"),
    ];

    expect(filterExpenses(rows, { q: "SNACKS", category: "Training", status: "Approved" })).toEqual(
      [rows[0]],
    );
    expect(
      filterExpenses(rows, { q: "OR-2026-042", category: "all", status: "Published" }),
    ).toEqual([rows[1]]);
    expect(rows.map((row) => row.receipt)).toEqual(["OR-2026-041", "OR-2026-042"]);
  });

  it("sorts newest dates and high amounts first with deterministic ties", () => {
    const rows = [
      expense("OR-2026-002", "2026-08-05", 2_000),
      expense("OR-2026-003", "2026-08-06", 1_000),
      expense("OR-2026-004", "2026-08-06", 3_000),
    ];

    expect(sortExpenses(rows, "date-desc").map((row) => row.receipt)).toEqual([
      "OR-2026-004",
      "OR-2026-003",
      "OR-2026-002",
    ]);
    expect(sortExpenses(rows, "amount-desc").map((row) => row.receipt)).toEqual([
      "OR-2026-004",
      "OR-2026-002",
      "OR-2026-003",
    ]);
  });

  it("excludes voided expenses from category totals and sorts totals high to low", () => {
    const rows = [
      expense("OR-2026-041", "2026-08-05", 1_245_000, "Training"),
      expense("OR-2026-042", "2026-08-06", 250_000, "Operations"),
      expense("OR-2026-043", "2026-08-07", 9_000_000, "Operations", "Voided"),
    ];

    expect(categoryTotals(rows)).toEqual([
      { category: "Training", totalCents: 12_450_00, count: 1 },
      { category: "Operations", totalCents: 2_500_00, count: 1 },
    ]);
  });

  it("normalizes URL state and clamps invalid pages", () => {
    expect(normalizeExpenseSort("amount-desc")).toBe("amount-desc");
    expect(normalizeExpenseSort("unknown")).toBe("date-desc");
    expect(normalizeExpenseStatus("Voided")).toBe("Voided");
    expect(normalizeExpenseStatus("unknown")).toBe("all");
    expect(clampPage(5, 3)).toBe(3);
    expect(clampPage(Number.NaN, 3)).toBe(1);
    expect(clampPage(Number.POSITIVE_INFINITY, 3)).toBe(1);
    expect(clampPage(0, 3)).toBe(1);
    expect(clampPage(-4, 3)).toBe(1);
    expect(clampPage(2.7, 3)).toBe(2);
    expect(clampPage(1, 0)).toBe(1);
    expect(FINANCE_PAGE_SIZE).toBe(10);
  });

  // Council R1: the form validator shipped module-private in expense-sheets.tsx,
  // so no unit could reach it. It now lives beside the other pure helpers.
  it("accepts a well-formed expense draft", () => {
    expect(
      validateExpenseForm({
        receipt: "OR-2026-041",
        description: "Printer ink",
        category: "Training",
        date: "2026-09-30",
        amountCents: 1150000,
        categories: ["Training", "Student support"],
        today: "2026-10-02",
      }),
    ).toEqual({});
  });

  it("names every invalid expense draft field with an inline message", () => {
    expect(
      validateExpenseForm({
        receipt: "OR-26-41",
        description: "  a  ",
        category: "Nonsense",
        date: "2026-02-31",
        amountCents: 0,
        categories: ["Training"],
        today: "2026-10-02",
      }),
    ).toEqual({
      receipt: "Use a receipt number like OR-2026-041.",
      description: "Use 3 to 160 characters.",
      category: "Choose a listed expense category.",
      transactedOn: "Use a real calendar date.",
      amount: "Enter an amount greater than zero.",
    });
  });

  it("refuses a future date, a null amount and an over-long description", () => {
    const long = "x".repeat(161);
    expect(
      validateExpenseForm({
        receipt: "  OR-2026-041  ",
        description: long,
        category: "Training",
        date: "2026-10-03",
        amountCents: null,
        categories: ["Training"],
        today: "2026-10-02",
      }),
    ).toEqual({
      description: "Use 3 to 160 characters.",
      transactedOn: "The transaction date cannot be in the future.",
      amount: "Enter an amount greater than zero.",
    });
    expect(
      validateExpenseForm({
        receipt: "  OR-2026-041  ",
        description: "abc",
        category: "Training",
        date: "2026-10-02",
        amountCents: -1,
        categories: ["Training"],
        today: "2026-10-02",
      }).amount,
    ).toBe("Enter an amount greater than zero.");
    expect(
      validateExpenseForm({
        receipt: "  OR-2026-041  ",
        description: "abc",
        category: "Training",
        date: "2026-10-02",
        amountCents: 100,
        categories: ["Training"],
        today: "2026-10-02",
      }),
    ).toEqual({});
  });

  it("exports only the supplied rows in their current order with full dates", () => {
    const csv = buildExpenseCsv([
      {
        receipt: "OR-2026-042",
        description: "Printer ink",
        category: "Training",
        amountCents: 1_245_050,
        date: "2026-08-05",
        status: "Approved",
      },
    ]);

    expect(csv.split("\n")).toEqual([
      "receipt,description,category,amount_php,date,status",
      '"OR-2026-042","Printer ink","Training",12450.50,"2026-08-05","Approved"',
    ]);
  });

  it("guards formula-leading text in CSV fields", () => {
    const csv = buildExpenseCsv([
      {
        receipt: "OR-2026-042",
        description: "=SUM(1,2)",
        category: "+Operations",
        amountCents: 1_000,
        date: "2026-08-05",
        status: "@Approved",
      },
    ]);

    expect(csv).toContain('"\'=SUM(1,2)"');
    expect(csv).toContain('"\'+Operations"');
    expect(csv).toContain('"\'@Approved"');
  });

  it("parses and groups money as integer cents", () => {
    expect(parseMoneyCents("12450.5")).toBe(1_245_050);
    expect(parseMoneyCents("100000000.00")).toBe(10_000_000_000);
    expect(parseMoneyCents("100000000.01")).toBeNull();
    expect(formatMoneyInput(1_245_050)).toBe("12,450.50");
    expect(parseMoneyCents("12,450.50")).toBe(1_245_050);
    expect(parseMoneyCents("12,45.50")).toBeNull();
    expect(parseMoneyCents("1.239")).toBeNull();
    expect(parseMoneyCents("-1.00")).toBeNull();
    expect(formatMoneyInput(null)).toBe("");
  });

  it("clears the amount dirty state when a draft returns to its starting value", () => {
    expect(isMoneyDraftChanged("12,450.00", 1_245_000)).toBe(false);
    expect(isMoneyDraftChanged("12,451.00", 1_245_000)).toBe(true);
    expect(isMoneyDraftChanged("not money", null)).toBe(true);
    expect(isMoneyDraftChanged("", null)).toBe(false);
  });

  it("counts category chips from the matching query and status", async () => {
    const { categoryCounts } = await import("../src/components/admin/finances/finances-lib");
    const rows = [
      expense("OR-2026-041", "2026-08-05", 1_245_000, "Training"),
      expense("OR-2026-042", "2026-08-06", 250_000, "Operations", "Published"),
      expense("OR-2026-043", "2026-08-07", 90_000, "Operations", "Voided"),
    ];

    expect(
      categoryCounts(filterExpenses(rows, { q: "", category: "all", status: "Approved" })),
    ).toEqual([{ value: "Training", count: 1 }]);
  });

  it("formats the mobile meta date with the shared admin year", () => {
    expect(formatExpenseDateShort("2026-09-28")).toBe("28 Sep 2026");
    expect(formatExpenseDateShort("not-a-date")).toBe("not-a-date");
  });

  it("reads multi-select URL params with repeated and comma-joined values", () => {
    const params = (query: string) => new URLSearchParams(query);
    const known = ["Training", "Operations"];
    expect(readMultiParam(params(""), "category", known)).toEqual(known);
    expect(readMultiParam(params("category=Training"), "category", known)).toEqual(["Training"]);
    expect(
      readMultiParam(params("category=Training&category=Operations"), "category", known),
    ).toEqual(["Training", "Operations"]);
    expect(readMultiParam(params("category=Training,Operations"), "category", known)).toEqual([
      "Training",
      "Operations",
    ]);
    expect(readMultiParam(params("category=Bogus"), "category", known)).toEqual(known);
    expect(readMultiParam(params("category=__all__"), "category", known)).toEqual(known);
  });

  it("filters by several categories at once", () => {
    const rows = [
      expense("OR-2026-041", "2026-08-05", 1_245_000, "Training"),
      expense("OR-2026-042", "2026-08-06", 250_000, "Operations", "Published"),
      expense("OR-2026-043", "2026-08-07", 90_000, "Training", "Voided"),
    ];
    const filtered = filterExpenses(rows, {
      q: "",
      category: "all",
      status: "all",
      categories: ["Training"],
    });
    expect(filtered.map((row) => row.receipt)).toEqual(["OR-2026-041", "OR-2026-043"]);
  });

  it("reads raw multi-select params without the empty-means-all fallback", () => {
    const params = (query: string) => new URLSearchParams(query);
    expect(readRawMultiParam(params(""), "category", ["Training", "Operations"])).toEqual([]);
    expect(
      readRawMultiParam(params("category=Training"), "category", ["Training", "Operations"]),
    ).toEqual(["Training"]);
  });

  it("derives project links from linked receipts and filters by them", () => {
    const projects = [
      { slug: "basa", title: "Project Basa", details: { linkedReceipt: "OR-2026-041" } },
      {
        slug: "garden",
        title: "Garden",
        details: { linkedReceipts: ["OR-2026-042", "OR-2026-043"] },
      },
    ];
    const rows = [
      expense("OR-2026-041", "2026-08-05", 1_245_000, "Training"),
      expense("OR-2026-042", "2026-08-06", 250_000, "Operations", "Published"),
      expense("OR-2026-043", "2026-08-06", 350_000, "Operations", "Published"),
    ];
    expect(buildExpenseProjectMap(projects).get("OR-2026-041")).toEqual({
      slug: "basa",
      title: "Project Basa",
    });
    expect(projectLinksWithExpenses(projects, rows)).toEqual([
      { slug: "garden", title: "Garden", count: 2 },
      { slug: "basa", title: "Project Basa", count: 1 },
    ]);
    const projectOf = (row: (typeof rows)[number]) =>
      buildExpenseProjectMap(projects).get(row.receipt)?.slug ?? null;
    expect(
      filterExpenses(rows, {
        q: "",
        category: "all",
        status: "all",
        projectSlugs: ["basa"],
        projectOf,
      }).map((row) => row.receipt),
    ).toEqual(["OR-2026-041"]);
  });

  it("keeps unlinked expenses when no project is ticked", () => {
    const rows = [
      expense("OR-2026-041", "2026-08-05", 1_245_000, "Training"),
      expense("OR-2026-042", "2026-08-06", 250_000, "Operations", "Published"),
    ];
    const projectOf = () => null;
    const base = { q: "", category: "all", status: "all", projectOf } as const;
    expect(filterExpenses(rows, { ...base, projectSlugs: [] }).map((row) => row.receipt)).toEqual([
      "OR-2026-041",
      "OR-2026-042",
    ]);
    expect(
      filterExpenses(rows, { ...base, projectSlugs: ["basa"] }).map((row) => row.receipt),
    ).toEqual([]);
  });

  it("builds a correction patch with only the changed fields", () => {
    const original = {
      description: "Workshop snacks",
      category: "Training",
      transactedOn: "2026-08-05",
      amountCents: 1_245_000,
    };
    expect(buildCorrectionPayload(original, original)).toEqual({ patch: {}, changes: [] });
    expect(
      buildCorrectionPayload(original, {
        ...original,
        description: "Workshop meals",
        amountCents: 1_300_000,
      }),
    ).toEqual({
      patch: { description: "Workshop meals", amountCents: 1_300_000 },
      changes: [
        { label: "Description", from: "Workshop snacks", to: "Workshop meals" },
        { label: "Amount", from: "₱12,450.00", to: "₱13,000.00" },
      ],
    });
  });
});

describe("spending bar regression (w12-FIN)", () => {
  it("gives every non-zero category a positive fill share", async () => {
    const { spendingByCategory } = await import("../src/components/admin/dashboard/dashboard-data");
    const rows = spendingByCategory([
      { category: "Training", amountCents: 1_245_000, status: "Published" },
      { category: "Operations", amountCents: 250_000, status: "Published" },
      { category: "Voided kind", amountCents: 90_000, status: "Voided" },
    ]);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.totalCents).toBeGreaterThan(0n);
      expect(row.share).toBeGreaterThan(0);
    }
    expect(rows.map((row) => row.name)).not.toContain("Voided kind");
  });
});

describe("fix round 1 (visual F1, adversary F3/F4)", () => {
  it("keeps filter tokens short: one token per value, collapsed past two", () => {
    expect(summarizeSelectedValues(["Training"], 2)).toEqual([
      { kind: "inline", value: "Training" },
    ]);
    expect(summarizeSelectedValues(["Training", "Operations"], 2)).toEqual([
      { kind: "inline", value: "Training" },
      { kind: "inline", value: "Operations" },
    ]);
    // Three or more values collapse to a bounded "N selected" label so the
    // token row never joins an unbounded list (fails if joined instead).
    expect(summarizeSelectedValues(["Training", "Operations", "Communications"], 2)).toEqual([
      { kind: "collapsed", count: 3, label: "3 selected" },
    ]);
    expect(
      summarizeSelectedValues(["Training", "Operations", "Communications", "Student support"], 2),
    ).toEqual([{ kind: "collapsed", count: 4, label: "4 selected" }]);
  });

  it("detects duplicate-receipt conflicts so the form can refresh and retry", () => {
    // Fails if conflict detection ever degrades to a generic error branch.
    expect(
      isReceiptConflictError({
        code: "conflict",
        message: "That receipt number is already in use.",
      }),
    ).toBe(true);
    expect(
      isReceiptConflictError({ code: "conflict", message: "Voided expenses can't be edited." }),
    ).toBe(false);
    expect(
      isReceiptConflictError({ code: "invalid_input", message: "That receipt number is bad." }),
    ).toBe(false);
  });

  it("reports a non-blocking notice only when a fallback fired", () => {
    expect(dataHealthNotice({ projectsOk: true, settingsOk: true })).toBeNull();
    expect(dataHealthNotice({ projectsOk: false, settingsOk: true })).toContain("Project");
    expect(dataHealthNotice({ projectsOk: true, settingsOk: false })).toContain("correction");
    expect(dataHealthNotice({ projectsOk: false, settingsOk: false })).toContain("Project");
    // Security S9: a section denial reports the role cause, not a failure.
    expect(
      dataHealthNotice({ projectsOk: false, settingsOk: true, projectsForbidden: true }),
    ).toContain("role");
  });

  it("detects version races for exactly-once retry", () => {
    const changed = { code: "conflict", message: "Someone changed this item. Reload and review." };
    const missing = {
      code: "invalid_input",
      message: "This item changed. Reload and review before saving.",
    };
    expect(isVersionConflictError(changed)).toBe(true);
    expect(isVersionConflictError(missing)).toBe(true);
    expect(
      isVersionConflictError({ code: "conflict", message: "Only Approved can publish." }),
    ).toBe(false);
    expect(isVersionConflictError({ code: "conflict", message: "That receipt is in use." })).toBe(
      false,
    );
  });

  it("keeps the client matcher aligned with the server's stale-write wording", () => {
    // The client cannot import server code, so it matches the stale-write
    // phrase. The stores own that wording in one exported constant, so a
    // server-side copy change must fail here instead of silently turning
    // every stale edit into a generic error with no retry offered.
    const policy = readFileSync(join(process.cwd(), "src/server/admin/delete-policy.ts"), "utf8");
    const store = readFileSync(join(process.cwd(), "src/server/admin/sandbox-store.ts"), "utf8");
    const constant = /STALE_CONFLICT_MESSAGE\s*=\s*"([^"]+)"/.exec(policy)?.[1] ?? "";
    expect(constant).not.toBe("");
    expect(isVersionConflictError({ code: "conflict", message: constant })).toBe(true);
    // The compare-and-swap refusal in the sandbox store carries the same phrase.
    expect(store).toContain(constant);
  });
});

describe("council locks: versioned FormData builders (FIN-T1)", () => {
  it("sends the rendered stamp on save/publish/void/correct, never a blank one", () => {
    const stamp = "2026-10-02T00:00:00.000Z";
    const save = buildExpenseSaveFormData({
      receipt: "OR-2026-001",
      description: "Pens",
      category: "Operations",
      transactedOn: "2026-10-01",
      amount: "100",
      stamp,
    });
    expect(save.get("expectedUpdatedAt")).toBe(stamp);
    expect(buildPublishFormData("OR-2026-001", stamp).get("expectedUpdatedAt")).toBe(stamp);
    expect(buildVoidFormData("OR-2026-001", "Duplicate entry", stamp).get("reason")).toBe(
      "Duplicate entry",
    );
    // Adversary FIN-T1a: the void stamp assertion was missing (only the
    // reason was checked), so a dropped stamp regressed silently.
    expect(
      buildVoidFormData("OR-2026-001", "Duplicate entry", stamp).get("expectedUpdatedAt"),
    ).toBe(stamp);
    expect(
      buildCorrectionFormData({
        receipt: "OR-2026-001",
        reason: "Fix it",
        patchJson: "{}",
        stamp,
      }).get("expectedUpdatedAt"),
    ).toBe(stamp);
  });

  it("omits expectedUpdatedAt when the DTO lacks a stamp (server fails loudly)", () => {
    expect(buildPublishFormData("OR-2026-001", undefined).has("expectedUpdatedAt")).toBe(false);
    expect(buildPublishFormData("OR-2026-001", "").has("expectedUpdatedAt")).toBe(false);
    expect(
      buildVoidFormData("OR-2026-001", "Duplicate entry", undefined).has("expectedUpdatedAt"),
    ).toBe(false);
    expect(
      buildExpenseSaveFormData({
        receipt: "OR-2026-001",
        description: "Pens",
        category: "Operations",
        transactedOn: "2026-10-01",
        amount: "100",
      }).has("expectedUpdatedAt"),
    ).toBe(false);
  });
});

describe("council locks: help 4-part entries (V-F5) and tour copy (V-F6)", () => {
  it("every finances help entry carries what + changes + publicSees in second person", async () => {
    const { content } = await import("../src/components/admin/help/content/finances");
    const entries = Object.entries(content);
    expect(entries.length).toBeGreaterThan(10);
    for (const [id, entry] of entries) {
      expect(entry.what, `${id} what`).toMatch(/^You /);
      expect(entry.changes?.length ?? 0, `${id} changes`).toBeGreaterThan(0);
      expect(entry.publicSees.trim(), `${id} publicSees`).not.toBe("");
    }
  });

  it("the open-row tour step names the list, never a single row", async () => {
    const { tour } = await import("../src/components/admin/help/tours/finances");
    const step = tour.steps.find((s) => s.target.includes("finances-row"));
    expect(step?.title).toBe("Expense list");
    expect(step?.body).toMatch(/in this list/);
  });
});

describe("council round 1: conflict field diff (FIN-D)", () => {
  const base = {
    description: "Original",
    category: "Training",
    transactedOn: "2026-09-01",
    amountCents: 10000,
  };
  it("names every field the server changed", () => {
    expect(
      changedExpenseFields(base, { ...base, description: "Edited", amountCents: 20000 }),
    ).toEqual(["Description", "Amount"]);
  });
  it("is empty when nothing changed", () => {
    expect(changedExpenseFields(base, { ...base })).toEqual([]);
  });
});

describe("council round 2: Manila day for void timestamps (FIN-J1)", () => {
  it("uses the Manila calendar day, not the UTC slice", () => {
    // 2026-10-01T17:30:00Z is Oct 02 in Asia/Manila.
    expect(formatAuditDate("2026-10-01T17:30:00.000Z")).toBe("2 Oct 2026");
    expect(formatAuditDate("2026-10-01")).toBe("1 Oct 2026");
    expect(formatAuditDate("not-a-date")).toBe("not-a-date");
  });
});

describe("council round 2: helpId coverage (FIN-M1)", () => {
  it("resolves every helpId referenced in the fence", () => {
    const referenced = [
      "finances.filter-status",
      "finances.filter-category",
      "finances.filter-project",
      "finances.description",
      "finances.date",
      "finances.category",
      "finances.receipt-number",
      "finances.amount",
      "finances.publish",
      "finances.receipt-file",
    ];
    for (const id of referenced) {
      expect(financesHelp[id], `missing help entry ${id}`).toBeDefined();
    }
  });
});

describe("council round 2: width-aware page size (S5, lesson 10)", () => {
  it("uses 25 rows on desktop and 10 on phones", () => {
    expect(financePageSizeForWidth(1440)).toBe(25);
    expect(financePageSizeForWidth(768)).toBe(25);
    expect(financePageSizeForWidth(767)).toBe(10);
    expect(financePageSizeForWidth(390)).toBe(10);
    expect(financePageSizeForWidth(320)).toBe(10);
  });
});
