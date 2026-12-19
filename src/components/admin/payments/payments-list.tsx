"use client";
import { PaymentsSeparationNote } from "./separation-note";
import { useId, useState } from "react";
import { money, PAYABLE_LABELS, type Payable } from "@/domain/payments";
import { optionLabel } from "@/domain/site-settings";
import { useOptionSettings } from "../settings/lists-context";
import {
  Button,
  ButtonLink,
  EmptyState,
  ScrollTable,
  Surface,
  TextField,
  SelectField,
  StatusChip,
  usePageTitle,
} from "@/components/admin/ui";

export type PayableSummary = Payable & {
  submittedCents: number;
  verifiedCents: number;
  pendingCount: number;
};
export function PaymentsList({ payables }: { payables: PayableSummary[] }) {
  usePageTitle({ title: "Payments" });
  const options = useOptionSettings();
  const searchId = useId();
  const [query, setQuery] = useState(""),
    [status, setStatus] = useState("");
  const search = query.trim().toLowerCase();
  function clearFilters() {
    setQuery("");
    setStatus("");
    document.getElementById(searchId)?.focus();
  }
  const rows = payables.filter(
    (p) =>
      (!status || p.status === status) &&
      `${p.title} ${p.slug} ${p.category} ${optionLabel(options, "payableCategories", p.category)}`
        .toLowerCase()
        .includes(search),
  );
  return (
    <div className="pay-admin-stack pay-payables-list">
      <PaymentsSeparationNote />
      <p className="pay-list-intro">
        Create collections and verify payment submissions. Submitted and verified figures are order
        values, not actual receipts or net cash received.
      </p>
      <p
        className="admin-kit-sr-only"
        role="status"
        aria-label="Payables search status"
        aria-atomic="true"
      >
        {rows.length === 0
          ? payables.length === 0
            ? "No collections yet."
            : "No matching collections."
          : `${rows.length} ${rows.length === 1 ? "collection" : "collections"} found.`}
      </p>
      <div className="pay-admin-actions pay-list-toolbar">
        <div className="pay-list-search">
          <svg
            className="pay-list-search__icon"
            viewBox="0 0 16 16"
            width="16"
            height="16"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          >
            <circle cx="7" cy="7" r="4.5" />
            <path d="M10.5 10.5L14 14" />
          </svg>
          <TextField
            id={searchId}
            label="Search payables"
            type="search"
            placeholder="Search payables…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <SelectField
          className="pay-list-status"
          label="Payable status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">All statuses</option>
          {Object.entries(PAYABLE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <ButtonLink
          className="pay-list-new"
          href="/admin/payments/new"
          variant="primary"
          icon={
            <svg
              viewBox="0 0 20 20"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              aria-hidden="true"
            >
              <path d="M10 4v12M4 10h12" />
            </svg>
          }
        >
          New payable
        </ButtonLink>
      </div>
      <Surface label="Payables" variant="list" header={{ title: "Payables" }}>
        <ScrollTable
          caption="Council payables"
          rows={rows}
          rowKey={(p) => p.id}
          rowHref={(p) => `/admin/payments/${p.id}`}
          rowLabel={(p) => `Open ${p.title}`}
          columns={[
            { key: "title", header: "Payable", render: (p) => p.title },
            {
              key: "status",
              header: "Status",
              render: (p) => (
                <StatusChip
                  domain="payable"
                  state={p.status}
                  tone={p.status === "draft" ? "neutral" : undefined}
                >
                  {PAYABLE_LABELS[p.status]}
                </StatusChip>
              ),
            },
            {
              key: "submitted",
              header: "Submitted (incl. pending)",
              align: "end",
              render: (p) => money(p.submittedCents),
            },
            {
              key: "verified",
              header: "Verified",
              align: "end",
              render: (p) => money(p.verifiedCents),
            },
            { key: "pending", header: "Pending", align: "end", render: (p) => p.pendingCount },
          ]}
          mobile={{
            primary: (p) => p.title,
            meta: (p) => (
              <span className="pay-list-meta">
                <StatusChip
                  domain="payable"
                  state={p.status}
                  tone={p.status === "draft" ? "neutral" : undefined}
                >
                  {PAYABLE_LABELS[p.status]}
                </StatusChip>
                <span className="pay-list-pending">{p.pendingCount} pending</span>
              </span>
            ),
            trailing: (p) => (
              <span className="pay-list-totals">
                <span>
                  <span>Verified</span> <strong>{money(p.verifiedCents)}</strong>
                </span>
                <span>
                  <span>Submitted (incl. pending)</span> <strong>{money(p.submittedCents)}</strong>
                </span>
              </span>
            ),
          }}
          emptyState={
            payables.length === 0 ? (
              <EmptyState
                title="No collections yet"
                description="Create a payable when your council is ready to collect payments."
                variant="true-empty"
                announce={false}
                embedded
              >
                <ButtonLink href="/admin/payments/new" variant="secondary">
                  Create your first payable
                </ButtonLink>
              </EmptyState>
            ) : (
              <EmptyState
                title="No matching collections"
                description="Try a different search or clear both filters to see all collections."
                variant="no-matches"
                announce={false}
                embedded
              >
                <Button type="button" variant="secondary" onClick={clearFilters}>
                  Clear filters
                </Button>
              </EmptyState>
            )
          }
        />
      </Surface>
    </div>
  );
}
