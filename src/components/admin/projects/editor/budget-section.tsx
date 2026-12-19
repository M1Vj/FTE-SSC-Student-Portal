"use client";

import { useState } from "react";
import { formatMoneyDisplay, MoneyField, TextField } from "@/components/admin/ui";
import { MAX_PROJECT_RECEIPTS } from "@/domain/project-receipts";
import type { EditorDraft } from "../project-editor-helpers";
import { budgetUsage, formatPeso } from "../project-editor-helpers";
import { EditorReadOnlyValue, EditorSection } from "./section";

export type ExpenseOption = { receipt: string; description: string; amountCents: number };

export function BudgetSection({
  draft,
  errors,
  expenses,
  canSelectReceipts,
  receiptSelectionChanged,
  locked,
  onChange,
}: {
  draft: EditorDraft;
  errors: Record<string, string>;
  expenses: readonly ExpenseOption[];
  canSelectReceipts: boolean;
  receiptSelectionChanged: boolean;
  locked: boolean;
  onChange: (patch: Partial<EditorDraft>) => void;
}) {
  const usage = budgetUsage(draft.budgetSpentCents, draft.budgetPlannedCents);
  const [query, setQuery] = useState("");
  const selected = new Set(draft.linkedReceipts);
  const byReceipt = new Map(expenses.map((expense) => [expense.receipt, expense]));
  const search = query.trim().toLowerCase();
  const matches = expenses.filter(({ receipt, description, amountCents }) =>
    `${receipt} ${description} ${formatPeso(amountCents)}`.toLowerCase().includes(search),
  );
  const editable = !locked && canSelectReceipts;
  const limitReached = selected.size >= MAX_PROJECT_RECEIPTS;
  const missingAmount = draft.linkedReceipts.some((receipt) => !byReceipt.has(receipt));
  const total = draft.linkedReceipts.reduce(
    (sum, receipt) => sum + (byReceipt.get(receipt)?.amountCents ?? 0),
    0,
  );

  function toggleReceipt(receipt: string) {
    if (selected.has(receipt)) selected.delete(receipt);
    else if (!limitReached) selected.add(receipt);
    const linkedReceipts = [...selected];
    onChange({
      linkedReceipts,
      ...(linkedReceipts.every((id) => byReceipt.has(id))
        ? {
            budgetSpentCents: linkedReceipts.reduce(
              (sum, id) => sum + (byReceipt.get(id)?.amountCents ?? 0),
              0,
            ),
          }
        : {}),
    });
  }

  return (
    <EditorSection id="section-budget" title="Budget" helpId="project-editor.budget">
      <div className="project-editor-grid-2">
        {locked ? (
          <EditorReadOnlyValue label="Planned budget">
            {formatMoneyDisplay(draft.budgetPlannedCents)}
          </EditorReadOnlyValue>
        ) : (
          <MoneyField
            id="edit-budget-planned"
            label="Planned budget"
            helpId="project-editor.budget-planned"
            valueCents={draft.budgetPlannedCents}
            error={errors["edit-budget-planned"]}
            onCentsChange={(cents) => onChange({ budgetPlannedCents: cents })}
          />
        )}
        {locked || selected.size > 0 || receiptSelectionChanged ? (
          <EditorReadOnlyValue label="Spent so far">
            {formatMoneyDisplay(draft.budgetSpentCents)}
          </EditorReadOnlyValue>
        ) : (
          <MoneyField
            id="edit-budget-spent"
            label="Spent so far"
            helpId="project-editor.budget-spent"
            valueCents={draft.budgetSpentCents}
            error={errors["edit-budget-spent"]}
            onCentsChange={(cents) => onChange({ budgetSpentCents: cents })}
          />
        )}
      </div>
      <p className="project-editor-budget-line">
        {usage.planned > 0
          ? `${formatPeso(draft.budgetSpentCents ?? 0)} of ${formatPeso(draft.budgetPlannedCents)} used (${usage.percent}%)`
          : `${formatPeso(draft.budgetSpentCents ?? 0)} spent · no planned budget set`}
      </p>
      <div
        className={`project-editor-bar${usage.over ? " is-over" : ""}`}
        role="img"
        aria-label={
          usage.planned > 0
            ? `Budget used ${usage.percent} percent${usage.over ? ", over budget" : ""}`
            : "No planned budget set"
        }
      >
        <span style={{ width: `${usage.barWidth}%` }} />
      </div>
      <div className="project-editor-receipts" role="group" aria-labelledby="edit-receipts-label">
        <p className="admin-kit-field__label" id="edit-receipts-label">
          Linked receipts
        </p>
        {draft.linkedReceipts.length > 0 ? (
          <ul className="project-editor-receipt-chips" aria-label="Selected receipts">
            {draft.linkedReceipts.map((receipt) => (
              <li key={receipt}>
                <span>
                  {receipt}
                  {byReceipt.has(receipt) ? "" : " · details unavailable"}
                </span>
                {editable ? (
                  <button
                    type="button"
                    aria-label={`Remove receipt ${receipt}`}
                    onClick={() => toggleReceipt(receipt)}
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="project-editor-empty">No receipts selected.</p>
        )}
        <p className="project-editor-budget-line" role="status">
          {draft.linkedReceipts.length} selected ·{" "}
          {missingAmount
            ? `Available total ${formatPeso(total)}`
            : `Receipt total ${formatPeso(total)}`}
        </p>
        {editable ? (
          <>
            <TextField
              id="edit-receipt"
              label="Search receipts"
              helpId="project-editor.receipt"
              type="search"
              value={query}
              error={errors["edit-receipt"]}
              onChange={(event) => setQuery(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.preventDefault();
              }}
            />
            {limitReached ? (
              <p className="project-editor-empty">
                Up to {MAX_PROJECT_RECEIPTS} receipts can be selected.
              </p>
            ) : null}
            {matches.length > 0 ? (
              <ul className="project-editor-receipt-options" aria-label="Expense receipts">
                {matches.map(({ receipt, description, amountCents }) => (
                  <li key={receipt}>
                    <label>
                      <input
                        type="checkbox"
                        checked={selected.has(receipt)}
                        disabled={limitReached && !selected.has(receipt)}
                        onChange={() => toggleReceipt(receipt)}
                      />
                      <span>
                        <strong>{receipt}</strong>
                        <span>{description}</span>
                      </span>
                      <span>{formatPeso(amountCents)}</span>
                    </label>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="project-editor-empty" role="status">
                {expenses.length === 0 ? "No expenses in this term." : "No matching receipts."}
              </p>
            )}
          </>
        ) : null}
      </div>
    </EditorSection>
  );
}
