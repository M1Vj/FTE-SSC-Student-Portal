import Link from "next/link";
import { HelpTip } from "../help/help-tip";
import { Surface } from "@/components/admin/ui/surface";
import { formatMoney } from "@/domain/fixture";
import type { CategoryRow } from "./dashboard-data";
import { formatCategoryMoney } from "./dashboard-data";
import { ScrollRegion } from "./scroll-region";

export function SpendingBars({
  rows,
  balanceCents,
  hasLoggedExpenses,
  termScoped = false,
  hasCurrentTerm = true,
  unavailable = false,
}: {
  rows: readonly CategoryRow[];
  balanceCents: number | null;
  unavailable?: boolean;
  hasLoggedExpenses: boolean;
  /** The rows were filtered to the current term: say so when empty. */
  termScoped?: boolean;
  hasCurrentTerm?: boolean;
}) {
  return (
    <Surface
      header={{
        title: "Spending this term",
        // No block-level help here: the balance figure already carries its own
        // "Available balance ?" at its label, and two "?" marks in one header
        // read as decoration. The dashboard.spending copy stays in the help
        // system for the tour and the help index to use.
        end: (
          <span className="dash-spend-head">
            <span className="dash-balance">
              <span className="dash-balance__label">
                Available balance <HelpTip id="dashboard.balance" />
              </span>
              <span className="dash-balance__amount">
                {balanceCents === null ? "Balance unavailable" : formatMoney(balanceCents)}
              </span>
            </span>
            <Link className="dash-head-link" href="/admin/finances">
              Open finances
            </Link>
          </span>
        ),
      }}
      tourTarget="dashboard-spending"
      label="Spending this term"
    >
      {rows.length === 0 ? (
        <p className="dash-quiet" role="status">
          {unavailable
            ? "Spending is temporarily unavailable."
            : !hasCurrentTerm
              ? "No current term is set."
              : hasLoggedExpenses
                ? termScoped
                  ? "No spending this term yet."
                  : "No positive spending to chart. Open finances to review logged expenses."
                : "No spending recorded yet."}
        </p>
      ) : (
        <ScrollRegion label="Spending by category">
          <ul className="dash-spend-list">
            {rows.map((row) => (
              <li key={row.rollup ? "rollup" : `category:${row.name}`} className="dash-spend-row">
                <span className="dash-spend-name">{row.name}</span>
                <span className="dash-spend-track" aria-hidden="true">
                  <span className="dash-spend-fill" style={{ width: `${row.share}%` }} />
                </span>
                <span className="dash-spend-amount">{formatCategoryMoney(row.totalCents)}</span>
                <span className="dash-spend-pct">{row.percent}%</span>
              </li>
            ))}
          </ul>
        </ScrollRegion>
      )}
    </Surface>
  );
}
