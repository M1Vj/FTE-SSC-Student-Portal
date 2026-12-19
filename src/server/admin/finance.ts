import "server-only";

import { getAdminStore } from "./get-store";
import { publicAvailableCents } from "@/domain/public-funds";

/**
 * Term finance reader.
 *
 * Rules (verified against the code):
 * - "spent" sums every NON-VOIDED admin expense (Approved AND Published).
 *   This matches SandboxAdminStore.getFundsSummary, which reduces with
 *   `status === "Voided" ? 0 : amountCents`. Approved-but-unpublished
 *   expenses therefore DO count toward spent.
 * - Voided expenses NEVER count (they contribute 0).
 * - "committed" comes from the funds snapshot (FUNDS.committedCents), a
 *   separate reservation that never overlaps "spent": committed funds are
 *   not expenses, and spent expenses are not committed. The two are
 *   disjoint, so balance subtracts both.
 * - balanceCents = openingCents + inflowCents - spentCents - committedCents.
 */
export type FinanceRules = {
  readonly spentIncludes: readonly ["Approved", "Published"];
  readonly voidedCounts: false;
  readonly approvedUnpublishedCounts: true;
  readonly committedOverlapsSpent: false;
};

export const FINANCE_RULES: FinanceRules = {
  spentIncludes: ["Approved", "Published"],
  voidedCounts: false,
  approvedUnpublishedCounts: true,
  committedOverlapsSpent: false,
};

export type TermFinance = {
  termId: string | null;
  openingCents: number;
  inflowCents: number;
  spentCents: number;
  committedCents: number;
  balanceCents: number;
  rules: FinanceRules;
};

export function computeTermFinance(
  expenses: readonly { status: string; amountCents: number }[],
  funds: { openingCents: number; inflowCents: number; committedCents: number },
  onlyPublished: boolean,
): Omit<TermFinance, "termId" | "rules"> {
  const spentCents = expenses.reduce(
    (total, expense) =>
      total +
      (expense.status === "Voided" || (onlyPublished && expense.status !== "Published")
        ? 0
        : expense.amountCents),
    0,
  );
  return {
    openingCents: funds.openingCents,
    inflowCents: funds.inflowCents,
    spentCents,
    committedCents: funds.committedCents,
    balanceCents: funds.openingCents + funds.inflowCents - spentCents - funds.committedCents,
  };
}

/** Admin view: spent counts Approved + Published, voided never counts. */
export async function getTermFinance(termId?: string): Promise<TermFinance> {
  const store = getAdminStore();
  // Resolve once and pin every read. Preserve current-term report semantics:
  // a historical caller selection must never relabel current figures.
  const current = await store.getCurrentTerm();
  const [expenses, summary] = await Promise.all([
    store.listExpenses(true, current.id),
    store.getFundsSummary(current.id),
  ]);
  void termId;
  return {
    termId: current?.id ?? null,
    ...computeTermFinance(expenses, summary, false),
    rules: FINANCE_RULES,
  };
}

export async function getPublicFinance(termId?: string): Promise<TermFinance> {
  const store = getAdminStore();
  const current = await store.getCurrentTerm();
  const funds = await store.getPublicFunds(current.id);
  const { openingCents, inflowCents, committedCents } = funds;
  const spentCents = funds.spentOverrideCents ?? funds.publishedSpentCents;
  void termId;
  return {
    termId: current.id,
    openingCents,
    inflowCents,
    committedCents,
    spentCents,
    balanceCents: publicAvailableCents(openingCents, inflowCents, spentCents, committedCents),
    rules: FINANCE_RULES,
  };
}
