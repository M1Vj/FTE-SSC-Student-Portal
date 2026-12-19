import type { Expense } from "@/domain/fixture";

export type SpendingPreviewInput = {
  description: string;
  category: string;
  amount: string;
  date: string;
  receipt: string;
};

export type SpendingPreview = {
  description: string;
  category: string;
  amountCents: number;
  date: string;
  receipt: string;
};

export type SpendingPreviewErrors = Partial<Record<keyof SpendingPreviewInput, string>>;

function isValidSpendingIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day
  );
}

export function buildSpendingPreview(input: SpendingPreviewInput): {
  preview: SpendingPreview | null;
  errors: SpendingPreviewErrors;
} {
  const description = input.description.trim();
  const category = input.category.trim();
  const amountText = input.amount.trim();
  const amount = Number(amountText);
  const amountCents = Math.round(amount * 100);
  const amountPrecisionMismatch =
    !/^\d+(\.\d{1,2})?$/.test(amountText) ||
    !Number.isSafeInteger(amountCents) ||
    (Number.isFinite(amount) && Math.abs(amount - amountCents / 100) > 1e-9);
  const date = input.date.trim();
  const receipt = input.receipt.trim();
  const errors: SpendingPreviewErrors = {};

  if (!description) errors.description = "Description is required.";
  if (!category) errors.category = "Category is required.";
  if (
    !amountText ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amountCents < 1 ||
    amountPrecisionMismatch
  ) {
    errors.amount = "Enter a valid amount of at least ₱0.01 with no fractions of a cent.";
  }
  if (!date) errors.date = "Date is required.";
  else if (!isValidSpendingIsoDate(date)) errors.date = "Enter a valid date as YYYY-MM-DD.";
  if (!receipt) errors.receipt = "Official receipt number is required.";

  if (Object.keys(errors).length > 0) return { preview: null, errors };

  return {
    preview: {
      description,
      category,
      amountCents,
      date,
      receipt,
    },
    errors,
  };
}

function csvCell(value: string): string {
  const normalized = value.replace(/\r\n|\r/g, "\n");
  const shouldGuardFormula = /^[\s]*[=+\-@|%]/u.test(normalized);
  const safeValue = shouldGuardFormula ? `'${normalized}` : normalized;
  return `"${safeValue.replaceAll('"', '""')}"`;
}

export type SpendingCsvRow = {
  receipt: string;
  description: string;
  category: string;
  amountCents: number;
  date: string;
  status: string;
};

export function buildExpenseCsv(rows: readonly SpendingCsvRow[]): string {
  const header = ["receipt", "description", "category", "amount_php", "date", "status"];
  const headerRow = header.join(",");
  const lines = rows.map((row) =>
    [
      csvCell(row.receipt),
      csvCell(row.description),
      csvCell(row.category),
      (row.amountCents / 100).toFixed(2),
      csvCell(row.date),
      csvCell(row.status),
    ].join(","),
  );
  return [headerRow, ...lines].join("\n");
}

export function buildSpendingCsv(rows: readonly Expense[]): string {
  return buildExpenseCsv(
    rows.map((row) => ({
      receipt: row.receipt,
      description: row.description,
      category: row.category,
      amountCents: row.amountCents,
      date: row.posted,
      status: row.status,
    })),
  );
}
