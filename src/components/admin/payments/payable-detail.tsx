"use client";

import { PermanentDeleteButton } from "../ui/permanent-delete-button";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  FULFILMENT_LABELS,
  IDENTITY_FIELDS,
  PAYMENT_LABELS,
  PAYABLE_LABELS,
  RECEIPT_EMAIL_FILTERS,
  money,
  type Payable,
  type PaymentSubmission,
  type SubmissionFilters,
  type PaymentSummary,
} from "@/domain/payments";
import { PaymentForm } from "@/components/payments/payment-form";
import {
  Button,
  ButtonLink,
  Card,
  CorrectionBanner,
  Tabs,
  Dialog,
  ScrollTable,
  Surface,
  TextareaField,
  PageToolbar,
  FilterMenu,
  KeyFigures,
  KitEmptyState,
  PaginationBar,
  StatusChip,
  CheckboxField,
  Popover,
  SwitchField,
  usePopoverClose,
  usePageTitle,
  useAnnounce,
} from "@/components/admin/ui";
import { ClassCash } from "./class-cash";
import { ReviewShortcuts, type ShortcutTargets } from "./review-shortcuts";
import { paymentAction, paymentRead } from "./api";
import { StaleHolds } from "./stale-holds";
import { ProofPreview } from "./proof-preview";
import { PaymentsSeparationNote } from "./separation-note";
import { ReceiptEmailCard } from "./receipt-email";
import { SectionReport } from "./section-report";
import { Closeout } from "./closeout";
import { formatManila } from "@/components/payments/format";
import { OptionLabel } from "../settings/lists-context";

type View = "submissions" | "report" | "closeout";
type Decision = "verified" | "ready" | "claimed" | "rejected" | "cancelled" | "refunded";
const PAYER_REASON = new Set<Decision>(["rejected", "cancelled", "refunded"]);
const CORRECTION_MIN = 10;
const SUBMISSIONS_PER_PAGE = 50;

function ReviewMoreMenu({
  items,
}: {
  items: { label: string; danger?: boolean; disabled?: boolean; onSelect: () => void }[];
}) {
  const close = usePopoverClose();
  return (
    <div className="adm-more-actions" role="none">
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          className={`adm-more-actions__item${item.danger ? " is-danger" : ""}`}
          onClick={() => {
            close();
            item.onSelect();
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export function PayableDetail({
  payable: p,
  submissions,
  totalRows,
  filters,
  summary,
}: {
  payable: Payable;
  submissions: PaymentSubmission[];
  totalRows: number;
  filters: SubmissionFilters;
  summary?: PaymentSummary;
}) {
  usePageTitle({ title: p.title, parent: { label: "Payments", href: "/admin/payments" } });
  const router = useRouter();
  const params = useSearchParams();
  const urlTab = params.get("tab");
  const view: View = urlTab === "report" || urlTab === "closeout" ? urlTab : "submissions";
  const closedBanner = useRef<HTMLParagraphElement>(null);
  const focusBanner = useRef(false);
  const closed = !!p.closedOutAt;
  // Move focus once the refreshed page renders the closed banner, however slow the refresh.
  useEffect(() => {
    if (closed && focusBanner.current) {
      focusBanner.current = false;
      closedBanner.current?.focus();
    }
  }, [closed]);
  function switchView(next: string) {
    const search = new URLSearchParams(params.toString());
    if (next === "submissions") search.delete("tab");
    else search.set("tab", next);
    const qs = search.toString();
    router.replace(`/admin/payments/${p.id}${qs ? `?${qs}` : ""}`, { scroll: false });
  }
  const [query, setQuery] = useState(filters.query),
    [status, setStatus] = useState(filters.status),
    [fulfilment, setFulfilment] = useState(filters.fulfilment),
    [email, setEmail] = useState(filters.email ?? "");
  const [page, setPage] = useState(filters.page);
  const filterKey = JSON.stringify({ query, status, fulfilment, email, page });
  const serverKey = JSON.stringify({ ...filters, email: filters.email ?? "" });
  useEffect(() => {
    if (filterKey === serverKey) return;
    const timer = setTimeout(() => {
      const f = JSON.parse(filterKey) as SubmissionFilters;
      router.replace(
        `/admin/payments/${p.id}?${new URLSearchParams({ query: f.query, status: f.status, fulfilment: f.fulfilment, ...(f.email ? { email: f.email } : {}), page: String(f.page), ...(view === "submissions" ? {} : { tab: view }) })}`,
        { scroll: false },
      );
    }, 250);
    return () => clearTimeout(timer);
  }, [filterKey, serverKey, router, p.id, view]);
  const [selected, setSelected] = useState<PaymentSubmission | null>(null),
    [receiptReloadNonce, setReceiptReloadNonce] = useState(0),
    [cash, setCash] = useState(false),
    [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const rows = submissions;
  const totalPages = Math.ceil(totalRows / SUBMISSIONS_PER_PAGE);
  const hasFilters = !!(
    filters.query.trim() ||
    filters.status ||
    filters.fulfilment ||
    filters.email
  );
  const [reviewNotice, setReviewNotice] = useState("");
  const [refresh, setRefresh] = useState(0);
  const interruptedReceipts = useRef(new Set<string>());
  function refreshPayments() {
    setRefresh((value) => value + 1);
    router.refresh();
  }
  const reviewStatus = useRef<HTMLParagraphElement>(null);
  const visited = useRef(new Set<string>());
  const [stale, setStale] = useState(false);
  const [queueMode, setQueueMode] = useState(false);
  const [reasonFor, setReasonFor] = useState<"" | Decision>("");
  const [matched, setMatched] = useState(false);
  const needsHistoryCheck = selected?.paymentStatus === "pending" && !matched;
  const [correctionReason, setCorrectionReason] = useState("");
  const [correctionError, setCorrectionError] = useState("");
  const [holdsOpen, setHoldsOpen] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const announce = useAnnounce();
  const verifyButton = useRef<HTMLButtonElement>(null);
  const targets: ShortcutTargets = {
    verify: () => {
      if (needsHistoryCheck) document.getElementById("pay-history-checked")?.focus();
      else verifyButton.current?.focus();
    },
    reject: () => {
      if (!stale && selected?.paymentStatus === "pending") openReason("rejected");
    },
    next: () => void nextPending(),
    proof: () =>
      document.querySelector<HTMLElement>(".pay-review-proof [data-proof-toggle]")?.focus(),
  };
  function openReason(action: Decision) {
    if (reasonFor !== action) {
      setReason("");
      setCorrectionReason("");
      setCorrectionError("");
      setError("");
    }
    setReasonFor(action);
    const field = PAYER_REASON.has(action) ? "pay-reason-field" : "pay-correction-reason";
    requestAnimationFrame(() => document.getElementById(field)?.focus());
  }
  // On a closed-out collection every decision goes through the reason step.
  function decide(action: Decision) {
    if (closed || PAYER_REASON.has(action)) openReason(action);
    else void update(action);
  }
  const suffix = closed ? " (correction)" : "";
  async function nextPending(force = false) {
    if (busy && !force) return;
    if (selected) visited.current.add(selected.id);
    setBusy(true);
    setError("");
    setReviewNotice("");
    try {
      // Decisions shrink pending pages. Always restart the bounded scan at page 1.
      for (let page = 1; ; page++) {
        const data = await paymentRead(
          new URLSearchParams({
            payableId: p.id,
            status: "pending",
            query,
            fulfilment,
            page: String(page),
          }),
        );
        const next = (data.submissions as PaymentSubmission[]).find(
          (s) => !visited.current.has(s.id),
        );
        if (next) {
          setSelected(next);
          setQueueMode(true);
          setStale(false);
          setReason("");
          setCorrectionReason("");
          setCorrectionError("");
          setReasonFor("");
          setMatched(false);
          setReviewNotice(`Reviewing ${next.reference}.`);
          requestAnimationFrame(() => reviewStatus.current?.focus());
          return;
        }
        if (page * 50 >= data.total) {
          setReviewNotice(
            "No unvisited pending submissions in this search and fulfilment scope. Skipped records remain pending; restart review to include them or check for new submissions.",
          );
          requestAnimationFrame(() => reviewStatus.current?.focus());
          return;
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the next submission.");
    } finally {
      setBusy(false);
    }
  }
  async function reload() {
    if (!selected || busy) return;
    setBusy(true);
    try {
      const data = await paymentRead(new URLSearchParams({ id: selected.id }));
      setSelected(data.submission);
      setReceiptReloadNonce((n) => n + 1);
      setReasonFor("");
      setReason("");
      setCorrectionReason("");
      setCorrectionError("");
      setMatched(false);
      setStale(false);
      setError("");
      if (stale || selected.version !== data.submission.version) refreshPayments();
      setReviewNotice("Current record loaded. Review its status and audit before deciding.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not reload submission.");
    } finally {
      setBusy(false);
    }
  }
  const exportQuery = new URLSearchParams({
    payableId: p.id,
    export: "csv",
    query,
    status,
    fulfilment,
    email,
  });
  function openReview(s: PaymentSubmission) {
    setSelected(s);
    setError("");
    setReason("");
    setReasonFor("");
    setMatched(false);
    setReviewNotice("");
    setStale(false);
    setQueueMode(false);
    visited.current.clear();
  }
  async function openSubmission(id: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      openReview((await paymentRead(new URLSearchParams({ id }))).submission);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't open that payment. Try again.");
    } finally {
      setBusy(false);
    }
  }
  function close() {
    if (!busy) {
      setSelected(null);
      setQueueMode(false);
      setReasonFor("");
      setMatched(false);
      setReason("");
      setCorrectionReason("");
      setCorrectionError("");
      setError("");
      setReviewNotice("");
    }
  }
  async function update(action: Decision) {
    if (!selected || busy || stale || (action === "verified" && !matched)) return;
    if (p.closedOutAt && Array.from(correctionReason.trim()).length < CORRECTION_MIN) {
      setCorrectionError(
        `Write at least ${CORRECTION_MIN} characters so auditors know why this closed collection changed.`,
      );
      requestAnimationFrame(() => document.getElementById("pay-correction-reason")?.focus());
      return;
    }
    if (["rejected", "cancelled", "refunded"].includes(action) && reason.trim().length < 5) {
      setError("Write at least 5 characters so the payer and auditors know why.");
      requestAnimationFrame(() => document.getElementById("pay-reason-field")?.focus());
      return;
    }
    setBusy(true);
    setError("");
    try {
      const data = await paymentAction({
        action: "update",
        id: selected.id,
        change: {
          version: selected.version,
          action,
          reason: PAYER_REASON.has(action) ? reason : "",
          ...(action === "verified" ? { historyChecked: matched } : {}),
          ...(p.closedOutAt ? { correctionReason: correctionReason.trim() } : {}),
        },
      });
      setSelected(data.submission);
      setReason("");
      setCorrectionReason("");
      setCorrectionError("");
      setReasonFor("");
      const label =
        action === "ready" || action === "claimed"
          ? FULFILMENT_LABELS[action]
          : PAYMENT_LABELS[data.submission.paymentStatus as PaymentSubmission["paymentStatus"]];
      refreshPayments();
      if (queueMode && (action === "verified" || action === "rejected")) {
        announce(`${label}: ${data.submission.reference}. Loading the next one.`);
        await nextPending(true);
        return;
      }
      const emailNote =
        action !== "verified"
          ? ""
          : data.submission.receiptEmailConsent && data.submission.identity.email
            ? " Check receipt email status below."
            : " Receipt email: not requested.";
      setReviewNotice(`Submission updated: ${label}.${emailNote}`);
      requestAnimationFrame(() => reviewStatus.current?.focus());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update submission.");
      setReviewNotice("");
      setMatched(false);
      setStale(true);
    } finally {
      setBusy(false);
    }
  }
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${location.origin}/pay/${p.slug}`);
      setNotice("Payment link copied.");
    } catch {
      setNotice(`Copy this link: ${location.origin}/pay/${p.slug}`);
    }
  }
  const [inventory, setInventory] = useState<unknown>(null);
  async function inspectProofs() {
    if (busy) return;
    setBusy(true);
    try {
      const data = await paymentAction({ action: "proof_inventory" });
      setInventory(data.inventory);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not inspect proof inventory.");
    } finally {
      setBusy(false);
    }
  }
  const due = selected?.totalCents ?? 0;
  const reported = selected?.paidCents ?? 0;
  const reasonLabels = {
    verified: { title: "Verify payment", confirm: "Verify payment" },
    ready: { title: "Mark ready to claim", confirm: "Mark ready to claim" },
    claimed: { title: "Mark claimed", confirm: "Mark claimed" },
    rejected: { title: "Reject payment", confirm: "Confirm rejection" },
    cancelled: { title: "Cancel submission", confirm: "Confirm cancellation" },
    refunded: { title: "Record refund", confirm: "Confirm refund" },
  } as const;
  const hasPending = (summary?.pendingCount ?? 0) > 0;
  return (
    <div className="pay-admin-stack">
      <header className="pay-detail-heading">
        <StatusChip
          domain="payable"
          state={p.status}
          tone={p.status === "draft" ? "neutral" : undefined}
        >
          {PAYABLE_LABELS[p.status]}
        </StatusChip>
        <span className="pay-admin-hint">
          <OptionLabel list="payableCategories" value={p.category} />
        </span>
        {closed && <StatusChip tone="muted">Closed out</StatusChip>}
      </header>
      <PaymentsSeparationNote />
      {notice && <p role="status">{notice}</p>}
      {!selected && error && (
        <p role="alert" className="pay-error">
          {error}
        </p>
      )}
      {!selected && reviewNotice && <p role="status">{reviewNotice}</p>}
      {closed && (
        <p
          className="pay-admin-note pay-admin-note--locked"
          role="status"
          tabIndex={-1}
          ref={closedBanner}
        >
          Closed out on {formatManila(p.closedOutAt)}
          {p.closedOutBy ? ` by ${p.closedOutBy}` : ""}. This collection is read-only. Changes need
          a correction with a reason.
        </p>
      )}
      {!closed && (
        <div className="pay-admin-actions pay-detail-actions">
          <div className="pay-review-action">
            <Button
              variant="primary"
              disabled={busy || !hasPending}
              aria-describedby={hasPending ? undefined : "pay-review-pending-hint"}
              onClick={() => {
                visited.current.clear();
                void nextPending();
              }}
            >
              Review pending
            </Button>
            {!hasPending && (
              <span className="pay-pending-badge" id="pay-review-pending-hint">
                0 pending
              </span>
            )}
          </div>
          <Button onClick={() => setCash(true)}>Record cash</Button>
          <ClassCash payable={p} onRecorded={refreshPayments} />
          <ButtonLink href={`/admin/payments/${p.id}/edit`}>Edit payable</ButtonLink>
        </div>
      )}
      <StaleHolds
        payableId={p.id}
        onReleased={refreshPayments}
        open={holdsOpen}
        onOpenChange={setHoldsOpen}
      />
      <KeyFigures
        items={[
          { label: "Submitted (incl. pending)", value: money(summary?.submittedCents ?? 0) },
          { label: "Verified", value: money(summary?.verifiedCents ?? 0) },
          { label: "Pending", value: String(summary?.pendingCount ?? 0) },
          ...(p.goods
            ? [
                { label: "Awaiting claim", value: String(summary?.toClaimCount ?? 0) },
                { label: "Claimed", value: String(summary?.claimedCount ?? 0) },
              ]
            : []),
        ]}
      />
      <div className="pay-admin-tablist">
        <Tabs
          label="Collection views"
          activeId={view}
          onChange={switchView}
          items={[
            {
              id: "submissions",
              label: "Submissions",
              content: view === "submissions" && (
                <div className="pay-admin-stack">
                  <details className="pay-admin-explainer">
                    <summary>About totals, CSV and payment tools</summary>
                    <p>
                      Submitted includes pending and verified orders; Verified includes verified
                      orders only. These are order prices, not actual receipts or net cash received.
                      Reconcile recorded amounts, overpayments and refunds with account activity and
                      cash receipts. Refund and cancel actions record bookkeeping only. Pending
                      stock and student allowance stay reserved until an officer decides. Claim
                      figures count orders, not individual items.
                    </p>
                    <p>
                      The CSV is a best-effort snapshot of the current search and filters (
                      {totalRows} matching submissions). In Excel, import using Data → From Text/CSV
                      and set Student ID and Receipt / transaction to Text before loading.
                      Formatting after conversion cannot restore lost digits.
                    </p>
                    <p>
                      Search by name, student ID, PAY code or GCash reference.
                      {!closed &&
                        " Release stale holds to review old pending orders reserving stock."}
                      {
                        " Inspect retained proofs to review stored payment images and their retention status."
                      }
                    </p>
                  </details>
                  {inventory !== null && (
                    <Card title="Private proof inventory">
                      <p>
                        All payables and statuses are checked. At most 10,000 objects are scanned
                        and 100 unreferenced paths shown. Incomplete inventories authorize no
                        cleanup. Eligibility means ready for custodian review, not safe to delete.
                        Recheck references and approved retention/holds before any supervised
                        disposal. No proof is deleted here. Sandbox inventory cannot establish age
                        eligibility.
                      </p>
                      <pre>{JSON.stringify(inventory, null, 2)}</pre>
                    </Card>
                  )}
                  <div className="pay-submissions-toolbar">
                    <PageToolbar
                      resultCount={totalRows}
                      search={{
                        label: "Search submissions",
                        placeholder: "Name, ID or code",
                        value: query,
                        onChange: (value) => {
                          setQuery(value);
                          setPage(1);
                        },
                      }}
                      secondaryActions={[
                        { label: "Copy link", onSelect: copyLink },
                        { label: "Download CSV", href: `/api/admin/payments?${exportQuery}` },
                        ...(closed
                          ? []
                          : [{ label: "Release stale holds", onSelect: () => setHoldsOpen(true) }]),
                        { label: "Inspect retained proofs", onSelect: () => void inspectProofs() },
                      ]}
                      filter={
                        <FilterMenu
                          groups={[
                            {
                              id: "payment-status",
                              label: "Payment status",
                              type: "radio",
                              value: status,
                              options: [
                                { value: "", label: "All payment statuses" },
                                ...Object.entries(PAYMENT_LABELS).map(([value, label]) => ({
                                  value,
                                  label,
                                })),
                              ],
                              onChange: (value) => {
                                setStatus(String(value));
                                setPage(1);
                              },
                            },
                            ...(p.goods
                              ? [
                                  {
                                    id: "fulfilment-status",
                                    label: "Fulfilment status",
                                    type: "radio" as const,
                                    value: fulfilment,
                                    options: [
                                      { value: "", label: "All fulfilment statuses" },
                                      ...Object.entries(FULFILMENT_LABELS).map(
                                        ([value, label]) => ({
                                          value,
                                          label,
                                        }),
                                      ),
                                    ],
                                    onChange: (value: string | string[] | null) => {
                                      setFulfilment(String(value ?? ""));
                                      setPage(1);
                                    },
                                  },
                                ]
                              : []),
                            {
                              id: "receipt-email",
                              label: "Receipt email",
                              type: "radio" as const,
                              value: email,
                              options: [
                                { value: "", label: "Any" },
                                ...Object.entries(RECEIPT_EMAIL_FILTERS).map(([value, label]) => ({
                                  value,
                                  label,
                                })),
                              ],
                              onChange: (value: string | string[] | null) => {
                                setEmail(String(value ?? ""));
                                setPage(1);
                              },
                            },
                          ]}
                          onClear={() => {
                            setStatus("");
                            setFulfilment("");
                            setEmail("");
                            setPage(1);
                          }}
                        />
                      }
                      activeFilters={[
                        ...(status
                          ? [
                              {
                                key: "status",
                                label: PAYMENT_LABELS[status as PaymentSubmission["paymentStatus"]],
                                onRemove: () => {
                                  setStatus("");
                                  setPage(1);
                                },
                              },
                            ]
                          : []),
                        ...(fulfilment
                          ? [
                              {
                                key: "fulfilment",
                                label:
                                  FULFILMENT_LABELS[
                                    fulfilment as PaymentSubmission["fulfilmentStatus"]
                                  ],
                                onRemove: () => {
                                  setFulfilment("");
                                  setPage(1);
                                },
                              },
                            ]
                          : []),
                        ...(email
                          ? [
                              {
                                key: "email",
                                label: `Email: ${RECEIPT_EMAIL_FILTERS[email as keyof typeof RECEIPT_EMAIL_FILTERS]}`,
                                onRemove: () => {
                                  setEmail("");
                                  setPage(1);
                                },
                              },
                            ]
                          : []),
                      ]}
                      onClearAll={() => {
                        setQuery("");
                        setStatus("");
                        setFulfilment("");
                        setEmail("");
                        setPage(1);
                      }}
                    />
                  </div>
                  <Surface
                    label="Submissions"
                    variant="list"
                    header={{ title: `Submissions (${totalRows})` }}
                  >
                    <ScrollTable
                      caption="Payment submissions"
                      rows={rows}
                      rowKey={(s) => s.id}
                      rowLabel={(s) => `Review ${s.reference}`}
                      onRowOpen={openReview}
                      columns={[
                        {
                          key: "reference",
                          header: "Reference",
                          render: (s) => <span className="pay-list-reference">{s.reference}</span>,
                        },
                        {
                          key: "payer",
                          header: "Payer",
                          render: (s) => `${s.identity.name} · ${s.identity.studentId}`,
                        },
                        {
                          key: "total",
                          header: "Total",
                          align: "end",
                          render: (s) =>
                            s.paymentPlan === "half"
                              ? `${money(s.totalCents)} (50%)`
                              : money(s.totalCents),
                        },
                        { key: "method", header: "Method", render: (s) => s.method.label },
                        {
                          key: "status",
                          header: "Status",
                          render: (s) => (
                            <StatusChip domain="payment" state={s.paymentStatus}>
                              {PAYMENT_LABELS[s.paymentStatus]}
                            </StatusChip>
                          ),
                        },
                      ]}
                      mobile={{
                        primary: (s) => s.identity.name,
                        meta: (s) => (
                          <>
                            {s.reference} ·{" "}
                            <StatusChip domain="payment" state={s.paymentStatus}>
                              {PAYMENT_LABELS[s.paymentStatus]}
                            </StatusChip>
                            {s.receiptDelivery === "failed" && " · Email failed"}
                          </>
                        ),
                        trailing: (s) =>
                          s.paymentPlan === "half"
                            ? `${money(s.totalCents)} (50%)`
                            : money(s.totalCents),
                      }}
                      emptyState={
                        <div className="pay-submission-empty">
                          {totalRows > 0 ? (
                            <KitEmptyState
                              variant="true-empty"
                              embedded
                              title="No submissions on this page"
                              body="Return to the first page to see available submissions."
                              action={<Button onClick={() => setPage(1)}>Go to first page</Button>}
                            />
                          ) : hasFilters ? (
                            <KitEmptyState
                              variant="no-matches"
                              embedded
                              title="No matching submissions"
                              body="Try another search or clear the filters."
                            />
                          ) : (
                            <KitEmptyState
                              variant="true-empty"
                              embedded
                              title="No submissions yet"
                              body="Payments will appear here when a payer submits one or an officer records cash."
                            />
                          )}
                        </div>
                      }
                    />
                  </Surface>
                  {totalPages > 1 && (
                    <PaginationBar
                      page={filters.page}
                      pageCount={totalPages}
                      total={totalRows}
                      pageSize={SUBMISSIONS_PER_PAGE}
                      onPageChange={setPage}
                    />
                  )}
                </div>
              ),
            },
            {
              id: "report",
              label: "Program & year report",
              content: view === "report" && (
                <SectionReport
                  payableId={p.id}
                  refresh={refresh}
                  onReview={(id) => void openSubmission(id)}
                />
              ),
            },
            {
              id: "closeout",
              label: "Remittance and close-out",
              content: view === "closeout" && (
                <Closeout
                  payableId={p.id}
                  refresh={refresh}
                  title={p.title}
                  closedOut={closed}
                  onClosed={() => {
                    focusBanner.current = true;
                    router.refresh();
                  }}
                />
              ),
            },
          ]}
        />
      </div>
      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) close();
        }}
        title="Review payment"
        size="lg"
        history={
          selected && (
            <PermanentDeleteButton
              target={{
                kind: "payment_submission",
                id: selected.id,
                label: selected.reference,
                version: selected.version,
              }}
              disabled={busy || stale}
              onDeleted={close}
            />
          )
        }
        footer={
          selected &&
          (reasonFor ? (
            <div className="pay-admin-actions">
              <Button disabled={busy} onClick={() => setReasonFor("")}>
                Back
              </Button>
              <Button
                variant={PAYER_REASON.has(reasonFor) ? "danger" : "primary"}
                loading={busy}
                disabled={stale || (reasonFor === "verified" && needsHistoryCheck)}
                onClick={() => update(reasonFor)}
              >
                {reasonLabels[reasonFor].confirm}
                {suffix}
              </Button>
            </div>
          ) : (
            <div className="pay-admin-stack pay-review-foot">
              {closed && <CorrectionBanner />}
              {needsHistoryCheck && (
                <p id="pay-history-required" className="pay-admin-hint">
                  Confirm the payment in the account history before verifying.
                </p>
              )}
              <div className="pay-admin-actions">
                {selected.paymentStatus === "pending" && (
                  <>
                    <Button
                      ref={verifyButton}
                      loading={busy}
                      disabled={stale || needsHistoryCheck}
                      aria-describedby={needsHistoryCheck ? "pay-history-required" : undefined}
                      variant="primary"
                      onClick={() => decide("verified")}
                    >
                      {queueMode && !closed ? "Verify & next" : `Verify payment${suffix}`}
                    </Button>
                    <Button disabled={busy || stale} onClick={() => openReason("rejected")}>
                      {closed ? "Reject (correction)…" : "Reject…"}
                    </Button>
                  </>
                )}
                {selected.goods &&
                  selected.paymentStatus === "verified" &&
                  selected.fulfilmentStatus === "not_released" && (
                    <Button disabled={busy || stale} onClick={() => decide("ready")}>
                      Mark ready to claim{suffix}
                    </Button>
                  )}
                {selected.goods &&
                  selected.paymentStatus === "verified" &&
                  selected.fulfilmentStatus === "ready" && (
                    <Button disabled={busy || stale} onClick={() => decide("claimed")}>
                      Mark claimed{suffix}
                    </Button>
                  )}
                <Button disabled={busy} onClick={() => void nextPending()}>
                  Next pending
                </Button>
                <Popover
                  label="More actions"
                  role="menu"
                  align="end"
                  trigger={
                    <Button variant="ghost" disabled={busy}>
                      More
                    </Button>
                  }
                >
                  <ReviewMoreMenu
                    items={[
                      ...(["pending", "verified"].includes(selected.paymentStatus) &&
                      selected.fulfilmentStatus !== "claimed"
                        ? [
                            {
                              label: closed
                                ? "Cancel submission (correction)…"
                                : "Cancel submission…",
                              danger: true,
                              disabled: stale,
                              onSelect: () => openReason("cancelled"),
                            },
                          ]
                        : []),
                      ...(selected.paymentStatus === "verified" &&
                      selected.fulfilmentStatus !== "claimed"
                        ? [
                            {
                              label: closed ? "Record refund (correction)…" : "Record refund…",
                              danger: true,
                              disabled: stale,
                              onSelect: () => openReason("refunded"),
                            },
                          ]
                        : []),
                      ...(!stale
                        ? [{ label: "Reload submission", onSelect: () => void reload() }]
                        : []),
                    ]}
                  />
                </Popover>
              </div>
            </div>
          ))
        }
      >
        {selected && (
          <div className="pay-admin-stack pay-admin-detail">
            <ReviewShortcuts
              enabled={shortcuts}
              busy={busy || stale || !!reasonFor}
              targets={targets}
            />
            <p role="status" tabIndex={-1} ref={reviewStatus} className="pay-review-status">
              {reviewNotice}
            </p>
            {stale && (
              <Button loading={busy} onClick={() => void reload()}>
                Reload submission
              </Button>
            )}
            <div className="pay-review-head">
              <p className="pay-reference">{selected.reference}</p>
              <p className="pay-review-chips">
                <StatusChip domain="payment" state={selected.paymentStatus}>
                  {PAYMENT_LABELS[selected.paymentStatus]}
                </StatusChip>
                {selected.goods && (
                  <StatusChip domain="fulfilment" state={selected.fulfilmentStatus}>
                    {FULFILMENT_LABELS[selected.fulfilmentStatus]}
                  </StatusChip>
                )}
              </p>
            </div>
            {reasonFor ? (
              <div className="pay-admin-stack">
                {closed && <CorrectionBanner />}
                <h3>
                  {reasonLabels[reasonFor].title}
                  {suffix} {selected.reference}
                </h3>
                {PAYER_REASON.has(reasonFor) && (
                  <>
                    <p>
                      {reasonFor === "rejected"
                        ? "The payer sees that the payment was rejected and is asked to contact the council."
                        : "Cancelling or recording a refund changes this record only. It does not move money, and you can't undo it here."}
                    </p>
                    <TextareaField
                      id="pay-reason-field"
                      label="Reason (at least 5 characters)"
                      value={reason}
                      disabled={busy}
                      onChange={(e) => setReason(e.target.value)}
                      maxLength={1000}
                      hint="Say what's wrong and what the payer should do. Keep passwords and unrelated personal details out."
                    />
                  </>
                )}
                {closed && (
                  <TextareaField
                    id="pay-correction-reason"
                    disabled={busy}
                    label="Why are you changing a closed collection?"
                    hint={`At least ${CORRECTION_MIN} characters. Saved in the audit history.`}
                    required
                    maxLength={1000}
                    value={correctionReason}
                    error={correctionError}
                    onChange={(e) => {
                      setCorrectionReason(e.target.value);
                      setCorrectionError("");
                    }}
                  />
                )}
                {error && (
                  <p role="alert" className="pay-error">
                    {error}
                  </p>
                )}
              </div>
            ) : (
              <>
                <div className="pay-review-grid">
                  <Card title="Check this payment">
                    <p>
                      Amount due <strong>{money(due)}</strong> ·{" "}
                      {selected.method.kind === "cash" ? "Cash recorded" : "Payer says they sent"}{" "}
                      <strong>{money(reported)}</strong>
                    </p>
                    {selected.paymentPlan === "half" && (
                      <p>
                        <strong>
                          Half payment (50%
                          {selected.fullTotalCents ? ` of ${money(selected.fullTotalCents)}` : ""})
                        </strong>
                      </p>
                    )}
                    {reported !== due && (
                      <p className="pay-review-warning">
                        Amounts differ by {money(Math.abs(reported - due))}.
                      </p>
                    )}
                    <p>{selected.method.label}</p>
                    <div className="pay-account">
                      <span className="pay-review-ref">{selected.transactionReference}</span>
                      <Button
                        size="sm"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(selected.transactionReference);
                            announce("Reference copied.");
                          } catch {
                            announce("Couldn't copy. Select the reference instead.");
                          }
                        }}
                      >
                        Copy ref
                      </Button>
                    </div>
                    <p>
                      Submitted{" "}
                      {new Date(selected.createdAt).toLocaleString("en-PH", {
                        timeZone: "Asia/Manila",
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </p>
                    {selected.paymentStatus === "pending" && selected.method.kind !== "cash" && (
                      <CheckboxField
                        id="pay-history-checked"
                        label="I found this payment in the GCash / bank history"
                        checked={matched}
                        onChange={(e) => setMatched(e.target.checked)}
                      />
                    )}
                  </Card>
                  <div className="pay-review-proof">
                    {selected.proofPath ? (
                      <>
                        <ProofPreview key={selected.id} id={selected.id} auto />
                        <a
                          className="admin-ui-button admin-ui-button--secondary"
                          href={`/api/admin/payments/proof?id=${selected.id}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Download private proof
                        </a>
                      </>
                    ) : (
                      <p>No proof file. Check the cash receipt number and amount.</p>
                    )}
                  </div>
                </div>
                <Card title="Payer">
                  <p>
                    <strong>{selected.identity.name}</strong> · {selected.identity.studentId}
                  </p>
                  <details>
                    <summary>More details</summary>
                    <dl>
                      {Object.entries(selected.identity)
                        .filter(([key]) => Object.hasOwn(IDENTITY_FIELDS, key))
                        .map(([key, value]) => (
                          <div className="pay-admin-definition" key={key}>
                            <dt>{IDENTITY_FIELDS[key as keyof typeof IDENTITY_FIELDS]}</dt>
                            <dd>{value}</dd>
                          </div>
                        ))}
                      {Object.entries(selected.extras).map(([key, value]) => (
                        <div className="pay-admin-definition" key={key}>
                          <dt>{p.extraFields.find((f) => f.id === key)?.label ?? key}</dt>
                          <dd>{typeof value === "boolean" ? (value ? "Yes" : "No") : value}</dd>
                        </div>
                      ))}
                    </dl>
                  </details>
                </Card>
                <Card title="Order">
                  {selected.lines.map((line) => (
                    <p key={line.variantId}>
                      {line.label} ×{line.quantity} · {money(line.totalCents)}
                    </p>
                  ))}
                  {selected.paymentPlan === "half" && (
                    <p className="pay-admin-hint">
                      Half payment (50%
                      {selected.fullTotalCents ? ` of ${money(selected.fullTotalCents)}` : ""}) ·
                      Amount due: {money(selected.totalCents)}
                    </p>
                  )}
                </Card>
                {!stale && (
                  <ReceiptEmailCard
                    submission={selected}
                    reloadNonce={receiptReloadNonce}
                    interruptedReceipts={interruptedReceipts}
                  />
                )}
                {selected.paymentStatus !== "pending" && (
                  <ButtonLink
                    href={`/admin/payments/receipts/${selected.id}`}
                    target="_blank"
                    rel="noopener"
                    size="sm"
                  >
                    Open receipt
                  </ButtonLink>
                )}
                <p className="pay-admin-hint">
                  {selected.method.kind === "cash"
                    ? "Check the cash receipt number and the amount received before confirming this record."
                    : "A screenshot alone does not confirm receipt. Match the reference, recipient and amount in the council's account history before verifying."}
                </p>
                {error && (
                  <p role="alert" className="pay-error">
                    {error}
                  </p>
                )}
                <details>
                  <summary>History</summary>
                  <ol className="pay-admin-audit">
                    {selected.audit.map((event, i) => (
                      <li key={i}>
                        {PAYMENT_LABELS[event.action as PaymentSubmission["paymentStatus"]] ??
                          FULFILMENT_LABELS[
                            event.action as PaymentSubmission["fulfilmentStatus"]
                          ] ??
                          { cash_recorded: "Cash recorded", submitted: "Submitted" }[
                            event.action
                          ] ??
                          "Updated"}{" "}
                        · {event.actor} · {new Date(event.at).toLocaleString("en-PH")}
                        {event.reason && <p>{event.reason}</p>}
                      </li>
                    ))}
                  </ol>
                </details>
                <SwitchField
                  label="Keyboard shortcuts"
                  checked={shortcuts}
                  onChange={(e) => setShortcuts(e.target.checked)}
                  hint="V verify · R reject · N next · P proof · ? help. Off while typing."
                />
              </>
            )}
          </div>
        )}
      </Dialog>
      <Dialog open={cash} onOpenChange={setCash} title="Record cash payment" size="lg">
        {cash && (
          <PaymentForm
            payable={p}
            cash
            onSaved={(submission) => {
              setCash(false);
              setNotice(
                `Cash payment recorded as Verified. Council reference code: ${submission.reference}. Write this PAY code on the payer's receipt.`,
              );
              refreshPayments();
            }}
          />
        )}
      </Dialog>
    </div>
  );
}
