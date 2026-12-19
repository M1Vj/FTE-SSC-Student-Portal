import { describe, expect, it } from "vitest";
import type { Expense } from "../src/domain/fixture";
import {
  buildSpendingCsv,
  buildSpendingPreview,
} from "../src/components/admin/finances/spending-preview";

const validInput = {
  description: "Laboratory supplies",
  category: "Learning facilities",
  amount: "1250.75",
  date: "2026-09-26",
  receipt: "OR-2026-001",
};

const expense: Expense = {
  receipt: "OR-2026-001",
  description: "Laboratory supplies",
  category: "Learning facilities",
  transacted: "26 Sep",
  posted: "2026-09-26",
  amountCents: 125_075,
  status: "Approved",
};

describe("admin spending preview boundaries", () => {
  it("keeps ordinary exact-cent amounts as integer centavos", () => {
    const result = buildSpendingPreview(validInput);

    expect(result.preview?.amountCents).toBe(125_075);
    expect(result.errors).toEqual({});
  });

  it("accepts the largest amount represented by safe integer centavos", () => {
    const result = buildSpendingPreview({
      ...validInput,
      amount: "90071992547409.91",
    });

    expect(result.preview?.amountCents).toBe(Number.MAX_SAFE_INTEGER);
    expect(result.errors.amount).toBeUndefined();
  });

  it("rejects an amount whose centavos exceed safe integer precision", () => {
    const result = buildSpendingPreview({
      ...validInput,
      amount: "90071992547409.92",
    });

    expect(result.preview).toBeNull();
    expect(result.errors.amount).toBeDefined();
  });

  it("rejects fractions smaller than one cent instead of rounding them away", () => {
    const result = buildSpendingPreview({
      ...validInput,
      amount: "1.000000000000001",
    });

    expect(result.preview).toBeNull();
    expect(result.errors.amount).toBeDefined();
  });

  it("accepts a real leap day in strict ISO calendar-date form", () => {
    const result = buildSpendingPreview({ ...validInput, date: "2024-02-29" });

    expect(result.preview?.date).toBe("2024-02-29");
    expect(result.errors.date).toBeUndefined();
  });

  it.each(["2026-02-30", "2026-9-6", "2026-09-26T00:00:00"])(
    "rejects an impossible or non-ISO date: %s",
    (date) => {
      const result = buildSpendingPreview({ ...validInput, date });

      expect(result.preview).toBeNull();
      expect(result.errors.date).toBeDefined();
    },
  );
});

describe("admin spending CSV boundary", () => {
  it("writes the CSV header as one comma-separated row, including empty exports", () => {
    expect(buildSpendingCsv([])).toBe("receipt,description,category,amount_php,date,status");
  });

  it.each(["=1+1", "+SUM(A1:A2)", "-2+3", "@SUM(A1)", " \t=1+1", "\r\n=1+1"])(
    "guards formula-leading CSV text: %s",
    (description) => {
      const csv = buildSpendingCsv([{ ...expense, description }]);
      const normalized = description.replace(/\r\n|\r/g, "\n");

      expect(csv).toContain(`"'${normalized}"`);
    },
  );

  it("keeps ordinary quotes escaped and numeric amounts unquoted", () => {
    const csv = buildSpendingCsv([
      {
        ...expense,
        description: 'The chair said "approved"',
        amountCents: -1250,
      },
    ]);

    expect(csv).toContain('"The chair said ""approved"""');
    expect(csv).toContain(",-12.50,");
    expect(csv).not.toContain("'-12.50");
  });
});
