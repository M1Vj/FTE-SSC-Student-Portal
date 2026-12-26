import type { AdminExpense, AdminExpenseStatus } from "@/domain/admin-data";
import { formatMoney } from "@/domain/fixture";
import { formatAdminDate } from "@/components/admin/shared/format-date";
import { readProjectReceipts, type ProjectReceiptFields } from "@/domain/project-receipts";

export const FINANCE_PAGE_SIZE = 10;

/** Desktop register density: 25 rows per page on roomy viewports (v3 lesson 10). */
export const FINANCE_PAGE_SIZE_DESKTOP = 25;

/** Viewport widths at or below this value use the phone page size. */
export const FINANCE_PHONE_MAX_WIDTH = 767;

export function financePageSizeForWidth(width: number): number {
  return width <= FINANCE_PHONE_MAX_WIDTH ? FINANCE_PAGE_SIZE : FINANCE_PAGE_SIZE_DESKTOP;
}

export type ExpenseSort = "date-desc" | "date-asc" | "amount-desc" | "amount-asc";
export type ExpenseStatusFilter = "all" | AdminExpenseStatus;

export const EXPENSE_SORTS: readonly { value: ExpenseSort; label: string }[] = [
  { value: "date-desc", label: "Newest" },
  { value: "date-asc", label: "Oldest" },
  { value: "amount-desc", label: "Amount high–low" },
  { value: "amount-asc", label: "Amount low–high" },
];

export const EXPENSE_STATUS_OPTIONS: readonly { value: ExpenseStatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "Approved", label: "Approved (Not public yet)" },
  { value: "Published", label: "Published" },
  { value: "Voided", label: "Voided" },
];

export const STATUS_LABEL: Record<AdminExpenseStatus, string> = {
  Approved: "Not yet public",
  Published: "Public",
  Voided: "Voided",
};

export type StatusTone = "warning" | "success" | "default";

export const STATUS_TONE: Record<AdminExpenseStatus, StatusTone> = {
  Approved: "warning",
  Published: "success",
  Voided: "default",
};

export function formatExpenseDate(iso: string): string {
  return formatAdminDate(iso);
}

/**
 * Adversary FIN-J1: audit timestamps (voidedAt) are full ISO datetimes in
 * UTC. Slicing the date part reads the UTC day; convert to the Manila
 * calendar day the rest of the page uses before formatting.
 */
export function formatAuditDate(isoDateTime: string): string {
  return formatAdminDate(isoDateTime);
}

export function formatExpenseDateShort(iso: string): string {
  return formatAdminDate(iso);
}

// Mark new category links so a literal comma is never interpreted as a separator.
export function writeCategorySelection(params: URLSearchParams, values: readonly string[]): void {
  params.delete("category");
  params.delete("categoryEncoding");
  if (values.length === 0) return;
  for (const value of values) params.append("category", value);
  params.set("categoryEncoding", "literal");
}

export function readRawMultiParam(
  searchParams: { getAll(key: string): string[] },
  key: string,
  known: readonly string[],
): string[] {
  const values = searchParams.getAll(key);
  const literal = key === "category" && searchParams.getAll("categoryEncoding")[0] === "literal";
  const raw = (
    literal
      ? values
      : values.flatMap((value) => (known.includes(value.trim()) ? [value] : value.split(",")))
  )
    .map((value) => value.trim())
    .filter((value) => value !== "" && value !== "__all__");
  return [...new Set(raw.filter((value) => known.includes(value)))];
}

/**
 * Reads a multi-select URL param. Accepts repeated keys and comma-joined
 * values; unknown values are dropped, and an empty selection means "all".
 */
export function readMultiParam(
  searchParams: { getAll(key: string): string[] },
  key: string,
  known: readonly string[],
): string[] {
  const selected = readRawMultiParam(searchParams, key, known);
  return selected.length === 0 ? [...known] : selected;
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const MAX_EXPENSE_CENTS = 10_000_000_000;

export function parseMoneyCents(value: string): number | null {
  const normalized = value.trim();
  if (normalized.length > 32 || !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(normalized))
    return null;

  const [whole = "0", fraction = ""] = normalized.replaceAll(",", "").split(".");
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0") || "0");
  return cents <= BigInt(MAX_EXPENSE_CENTS) ? Number(cents) : null;
}

export function formatMoneyInput(cents: number | null): string {
  if (cents === null || !Number.isSafeInteger(cents) || cents < 0 || cents > MAX_EXPENSE_CENTS)
    return "";
  const whole = Math.floor(cents / 100).toLocaleString("en-US");
  const fraction = String(cents % 100).padStart(2, "0");
  return `${whole}.${fraction}`;
}

export function isMoneyDraftChanged(value: string, initialCents: number | null): boolean {
  if (value.trim() === "") return initialCents !== null;
  const parsed = parseMoneyCents(value);
  return parsed === null || parsed !== initialCents;
}

export function todayIso(timeZone = "Asia/Manila"): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function nextReceiptNumber(
  receipts: readonly string[],
  currentYear = todayIso().slice(0, 4),
): string | null {
  let bestYear = "";
  let bestSequence = 0;
  for (const receipt of receipts) {
    const match = /^OR-(\d{4})-(\d{3})$/.exec(receipt);
    if (!match) continue;
    const sequence = Number(match[2]);
    if (match[1] > bestYear || (match[1] === bestYear && sequence > bestSequence)) {
      bestYear = match[1];
      bestSequence = sequence;
    }
  }
  const year = bestYear > currentYear ? bestYear : currentYear;
  const sequence = bestYear === year ? bestSequence : 0;
  if (sequence >= 999) return null;
  return `OR-${year}-${String(sequence + 1).padStart(3, "0")}`;
}

export type ExpenseFilters = {
  q: string;
  category: string;
  status: ExpenseStatusFilter;
  /** Multi-select category values. Empty means no extra constraint. */
  categories?: readonly string[];
  /** Project slugs to keep. Empty means no constraint. */
  projectSlugs?: readonly string[];
  /** Derived linkage: expense receipt -> project slug, or null when unlinked. */
  projectOf?: (expense: AdminExpense) => string | null;
};

export function filterExpenses(
  expenses: readonly AdminExpense[],
  filters: ExpenseFilters,
): AdminExpense[] {
  const needle = filters.q.trim().toLowerCase();
  return expenses.filter(
    (expense) =>
      (filters.status === "all" || expense.status === filters.status) &&
      (filters.category === "all" || expense.category === filters.category) &&
      (!filters.categories ||
        filters.categories.length === 0 ||
        filters.categories.includes(expense.category)) &&
      (!filters.projectSlugs ||
        filters.projectSlugs.length === 0 ||
        (filters.projectOf
          ? filters.projectSlugs.includes(filters.projectOf(expense) ?? "")
          : true)) &&
      (needle === "" ||
        expense.description.toLowerCase().includes(needle) ||
        expense.receipt.toLowerCase().includes(needle)),
  );
}

function compareText(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function sortExpenses(expenses: readonly AdminExpense[], sort: ExpenseSort): AdminExpense[] {
  const rows = [...expenses];
  if (sort === "date-asc") {
    rows.sort(
      (a, b) => compareText(a.transactedOn, b.transactedOn) || compareText(a.receipt, b.receipt),
    );
  } else if (sort === "amount-desc") {
    rows.sort((a, b) => b.amountCents - a.amountCents || compareText(b.receipt, a.receipt));
  } else if (sort === "amount-asc") {
    rows.sort((a, b) => a.amountCents - b.amountCents || compareText(a.receipt, b.receipt));
  } else {
    rows.sort(
      (a, b) => compareText(b.transactedOn, a.transactedOn) || compareText(b.receipt, a.receipt),
    );
  }
  return rows;
}

export type CategoryTotal = {
  category: string;
  totalCents: number;
  count: number;
};

export function categoryTotals(expenses: readonly AdminExpense[]): CategoryTotal[] {
  const map = new Map<string, CategoryTotal>();
  for (const expense of expenses) {
    if (expense.status === "Voided") continue;
    const current = map.get(expense.category) ?? {
      category: expense.category,
      totalCents: 0,
      count: 0,
    };
    current.totalCents += expense.amountCents;
    current.count += 1;
    map.set(expense.category, current);
  }
  return [...map.values()].sort((a, b) => b.totalCents - a.totalCents);
}

export function categoryCounts(
  expenses: readonly AdminExpense[],
): { value: string; count: number }[] {
  const map = new Map<string, number>();
  for (const expense of expenses) {
    map.set(expense.category, (map.get(expense.category) ?? 0) + 1);
  }
  return [...map.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => compareText(a.value, b.value));
}

export function normalizeExpenseSort(value: string | null): ExpenseSort {
  if (value === "date-asc" || value === "amount-desc" || value === "amount-asc") return value;
  return "date-desc";
}

export function normalizeExpenseStatus(value: string | null): ExpenseStatusFilter {
  if (value === "Approved" || value === "Published" || value === "Voided") return value;
  return "all";
}

export function clampPage(value: number, pageCount: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(Math.max(Math.floor(value), 1), Math.max(pageCount, 1));
}

export function expenseMatchesReceipt(
  expenses: readonly AdminExpense[],
  receipt: string | null,
): AdminExpense | null {
  if (!receipt) return null;
  return expenses.find((expense) => expense.receipt === receipt) ?? null;
}

export type ExpenseProjectLink = {
  /** Project slug (stable value for filters and URLs). */
  slug: string;
  /** Project title shown in the table and filter. */
  title: string;
  /** How many expenses link to this project. */
  count: number;
};

export type ExpenseProject = {
  slug: string;
  title: string;
  details?: ProjectReceiptFields | null;
};

export function buildExpenseProjectMap(
  projects: readonly ExpenseProject[],
): Map<string, { slug: string; title: string }> {
  const map = new Map<string, { slug: string; title: string }>();
  for (const project of projects) {
    for (const receipt of readProjectReceipts(project.details)) {
      if (!map.has(receipt)) map.set(receipt, { slug: project.slug, title: project.title });
    }
  }
  return map;
}

/** Only projects that have at least one expense, each with its expense count. */
export function projectLinksWithExpenses(
  projects: readonly ExpenseProject[],
  expenses: readonly AdminExpense[],
): ExpenseProjectLink[] {
  const byReceipt = buildExpenseProjectMap(projects);
  const counts = new Map<string, number>();
  for (const expense of expenses) {
    const link = byReceipt.get(expense.receipt);
    if (link) counts.set(link.slug, (counts.get(link.slug) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([slug, count]) => ({
      slug,
      title: projects.find((project) => project.slug === slug)?.title ?? slug,
      count,
    }))
    .sort((a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : 0));
}

export type CorrectionChange = { label: string; from: string; to: string };

export type SelectedValueToken =
  { kind: "inline"; value: string } | { kind: "collapsed"; count: number; label: string };

/**
 * Summarizes a multi-select filter group's checked values for token display.
 * At most `maxInline` values render inline (one removable token each); more
 * collapse to a single "N selected" token so the toolbar never joins an
 * unbounded list at 390px. (Visual review F1.)
 */
export function summarizeSelectedValues(
  values: readonly string[],
  maxInline = 2,
): SelectedValueToken[] {
  if (values.length <= maxInline)
    return values.map((value) => ({ kind: "inline" as const, value }));
  return [{ kind: "collapsed" as const, count: values.length, label: `${values.length} selected` }];
}

/**
 * True when a mutation failure is a receipt-number conflict (two loggers
 * collided on the same suggestion). The form refreshes the list so the
 * suggestion recomputes while the draft stays intact for retry.
 * (Adversary F3.)
 */
export function isReceiptConflictError(error: { code: string; message: string }): boolean {
  return error.code === "conflict" && /receipt/i.test(error.message);
}

/**
 * True for the optimistic-concurrency failures: a stale or missing version
 * stamp ("Reload and review"). The failed attempt applied NOTHING (the store
 * checks the stamp before mutating), so exactly one retry with a fresh stamp
 * is safe for void/publish/update/correct alike. (Fix round 1: server
 * hot-reloads reseed stamps, so a transparent refresh-and-retry keeps
 * officers from losing work to concurrent edits.)
 */
export function isVersionConflictError(error: { code: string; message: string }): boolean {
  // Only version conflicts (reload-and-review) count: other conflict codes
  // (receipt collision, double void, wrong-status publish) share code
  // "conflict" but must NOT arm the version refresh-and-retry path, so the
  // code alone can never match — the message is the discriminator.
  return /reload and review/i.test(error.message);
}

/**
 * Non-blocking data-health notice for the finances page. listProjects() and
 * getAdminSettings() failures fall back silently server-side; the page passes
 * the outcome down so the UI can say so instead. (Adversary F4.)
 */
export function dataHealthNotice({
  projectsOk,
  settingsOk,
  projectsForbidden = false,
}: {
  projectsOk: boolean;
  settingsOk: boolean;
  // Security S9: a section denial is not a load failure — say hidden, not broken.
  projectsForbidden?: boolean;
}): string | null {
  if (projectsOk && settingsOk) return null;
  const parts: string[] = [];
  if (!projectsOk)
    parts.push(
      projectsForbidden
        ? "projects are hidden for your role, so the Project filter is unavailable"
        : "project list did not load, so the Project filter is unavailable",
    );
  if (!settingsOk) parts.push("correction settings did not load, so corrections are hidden");
  return `Some data did not load (${parts.join("; ")}). Reload to retry.`;
}

export type CorrectableExpenseFields = {
  description: string;
  category: string;
  transactedOn: string;
  amountCents: number;
};

/**
 * Builds the single-operation correction payload (patch plus a human-readable
 * review list) from the original expense and the edited fields.
 */
/**
 * Version-stamp rule (FIN V1, adversary FIN-T1): every mutation FormData
 * carries the rendered updatedAt as expectedUpdatedAt — never "" or made up.
 * A missing/blank stamp means the key is ABSENT (the server then fails
 * invalid_input so the UI reloads instead of overwriting blind).
 */
function setVersionStamp(formData: FormData, stamp: string | undefined): void {
  if (stamp) formData.set("expectedUpdatedAt", stamp);
}

export function buildExpenseSaveFormData(input: {
  receipt: string;
  originalReceipt?: string;
  description: string;
  category: string;
  transactedOn: string;
  amount: string;
  stamp?: string;
}): FormData {
  const formData = new FormData();
  formData.set("receipt", input.receipt);
  if (input.originalReceipt !== undefined) formData.set("originalReceipt", input.originalReceipt);
  formData.set("description", input.description);
  formData.set("category", input.category);
  formData.set("transactedOn", input.transactedOn);
  formData.set("amount", input.amount);
  setVersionStamp(formData, input.stamp);
  return formData;
}

export function buildPublishFormData(receipt: string, stamp?: string): FormData {
  const formData = new FormData();
  formData.set("receipt", receipt);
  setVersionStamp(formData, stamp);
  return formData;
}

export function buildVoidFormData(receipt: string, reason: string, stamp?: string): FormData {
  const formData = new FormData();
  formData.set("receipt", receipt);
  formData.set("reason", reason);
  setVersionStamp(formData, stamp);
  return formData;
}

export function buildCorrectionFormData(input: {
  receipt: string;
  reason: string;
  patchJson: string;
  stamp?: string;
}): FormData {
  const formData = new FormData();
  formData.set("kind", "expense");
  formData.set("id", input.receipt);
  formData.set("reason", input.reason);
  formData.set("patch", input.patchJson);
  setVersionStamp(formData, input.stamp);
  return formData;
}

/**
 * Adversary FIN-D: names the fields another officer changed on the server
 * while this draft was open, so re-saving after a version conflict is a
 * reviewed decision instead of a blind overwrite. Compares the live server
 * values against the values the draft started from (the opened snapshot).
 */
export function changedExpenseFields(
  opened: Pick<AdminExpense, "description" | "category" | "transactedOn" | "amountCents">,
  live: Pick<AdminExpense, "description" | "category" | "transactedOn" | "amountCents">,
): string[] {
  const changed: string[] = [];
  if (live.description !== opened.description) changed.push("Description");
  if (live.category !== opened.category) changed.push("Category");
  if (live.transactedOn !== opened.transactedOn) changed.push("Date");
  if (live.amountCents !== opened.amountCents) changed.push("Amount");
  return changed;
}

export function buildCorrectionPayload(
  original: Pick<AdminExpense, "description" | "category" | "transactedOn" | "amountCents">,
  updated: CorrectableExpenseFields,
): { patch: Record<string, unknown>; changes: CorrectionChange[] } {
  const patch: Record<string, unknown> = {};
  const changes: CorrectionChange[] = [];
  if (updated.description !== original.description) {
    patch.description = updated.description;
    changes.push({ label: "Description", from: original.description, to: updated.description });
  }
  if (updated.category !== original.category) {
    patch.category = updated.category;
    changes.push({ label: "Category", from: original.category, to: updated.category });
  }
  if (updated.transactedOn !== original.transactedOn) {
    patch.transactedOn = updated.transactedOn;
    changes.push({
      label: "Date",
      from: formatExpenseDate(original.transactedOn),
      to: formatExpenseDate(updated.transactedOn),
    });
  }
  if (updated.amountCents !== original.amountCents) {
    patch.amountCents = updated.amountCents;
    changes.push({
      label: "Amount",
      from: formatMoney(original.amountCents),
      to: formatMoney(updated.amountCents),
    });
  }
  return { patch, changes };
}

export function validateExpenseForm(input: {
  receipt: string;
  description: string;
  category: string;
  date: string;
  amountCents: number | null;
  categories: readonly string[];
  today: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!/^OR-\d{4}-\d{3}$/.test(input.receipt.trim())) {
    errors.receipt = "Use a receipt number like OR-2026-041.";
  }
  if (input.description.trim().length < 3 || input.description.trim().length > 160) {
    errors.description = "Use 3 to 160 characters.";
  }
  if (!input.categories.includes(input.category)) {
    errors.category = "Choose a listed expense category.";
  }
  if (!isValidIsoDate(input.date)) {
    errors.transactedOn = "Use a real calendar date.";
  } else if (input.date > input.today) {
    errors.transactedOn = "The transaction date cannot be in the future.";
  }
  if (input.amountCents === null || input.amountCents <= 0) {
    errors.amount = "Enter an amount greater than zero.";
  }
  return errors;
}
