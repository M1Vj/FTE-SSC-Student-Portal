"use client";

import { useId, useRef, useState } from "react";
import type {
  DeletionApproval,
  DeletionReconciliationDisposition,
} from "@/domain/deletion-approvals";
import {
  decideDeletionAction,
  listDeletionApprovals,
  reconcileDeletionAction,
} from "@/server/admin/actions/deletion-approvals";
import { Button, LoadError, RefreshingIndicator, SelectField, Surface, TextField } from "../ui";
import {
  ApprovalCard,
  approvalHeadingId,
  capturedTermId,
  targetKind,
  type ApprovalOperation,
} from "./approval-card";
import { ApprovalDecisionDialog } from "./approval-decision-dialog";
import { ApprovalReconciliationDialog } from "./approval-reconciliation-dialog";
import styles from "./approvals.module.css";

type Selection = { request: DeletionApproval; decision: ApprovalOperation; instance: number };
type Feedback = { tone: "success" | "warning" | "error"; message: string };

function matchesQuery(request: DeletionApproval, query: string) {
  if (!query) return true;
  const { target } = request;
  return [
    request.id,
    target.label,
    targetKind(target),
    target.id,
    capturedTermId(request),
    target.kind === "uploaded-document" ? target.parent.id : undefined,
    request.requestedBy,
    request.reason,
    request.reviewedBy,
    request.reviewNote,
    request.reconciliation?.by,
    request.reconciliation?.note,
  ].some((field) => field?.toLowerCase().includes(query));
}

async function readCurrentRequests() {
  try {
    const result = await listDeletionApprovals();
    return result.ok ? result.data : null;
  } catch {
    return null;
  }
}

export function ApprovalsClient({
  initialRequests,
}: {
  initialRequests: DeletionApproval[] | null;
}) {
  const [requests, setRequests] = useState(initialRequests);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [operation, setOperation] = useState<"refresh" | "decide" | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const feedbackPanel = useRef<HTMLDivElement>(null);
  const focusOnClose = useRef<{ requestId: string; tone: Feedback["tone"] } | null>(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const searchId = useId();
  const query = search.trim().toLowerCase();
  const filtering = Boolean(query || statusFilter || typeFilter);
  const types = new Set(requests?.map(({ target }) => targetKind(target)));
  if (typeFilter) types.add(typeFilter);
  const visible = requests?.filter(
    (request) =>
      (!statusFilter || request.status === statusFilter) &&
      (!typeFilter || targetKind(request.target) === typeFilter) &&
      matchesQuery(request, query),
  );
  const waiting = visible?.filter(({ status }) => status === "pending" || status === "processing");
  const processing = waiting?.filter(({ status }) => status === "processing").length ?? 0;
  const reviewed = visible?.filter(({ status }) => status !== "pending" && status !== "processing");

  async function refresh() {
    if (inFlight.current) return;
    inFlight.current = true;
    setOperation("refresh");
    const refreshed = await readCurrentRequests();
    setRequests(refreshed);
    if (refreshed) setFeedback(null);
    setOperation(null);
    inFlight.current = false;
  }

  function openDecision(request: DeletionApproval, decision: ApprovalOperation) {
    if (inFlight.current) return;
    if (
      decision === "reconcile"
        ? request.status !== "processing" || !request.canReconcile
        : request.status !== "pending"
    )
      return;
    focusOnClose.current = null;
    setDialogError(null);
    setSelection((current) => ({ request, decision, instance: (current?.instance ?? 0) + 1 }));
    setDialogOpen(true);
  }

  function closeDecision() {
    if (!inFlight.current) setDialogOpen(false);
  }

  function restoreDecisionFocus() {
    const completed = focusOnClose.current;
    if (!completed) return null;
    const target =
      completed.tone !== "success"
        ? feedbackPanel.current
        : document.getElementById(approvalHeadingId(completed.requestId));
    const focusTarget = target ?? feedbackPanel.current ?? refreshButton.current;
    focusTarget?.scrollIntoView({ block: "nearest" });
    return focusTarget;
  }

  async function saveDecision(
    confirmation: string,
    note?: string,
    disposition?: DeletionReconciliationDisposition,
  ) {
    if (!selection || !dialogOpen || inFlight.current) return;
    inFlight.current = true;
    setOperation("decide");
    setFeedback(null);
    setDialogError(null);
    let nextFeedback: Feedback;
    try {
      const { request, decision } = selection;
      const result =
        decision === "reconcile"
          ? await reconcileDeletionAction(request.id, confirmation, disposition, note)
          : await decideDeletionAction(request.id, decision, confirmation, note);
      // These notes are validated before a write. Approval itself can
      // return invalid_input after claiming the request, so always reread it.
      if (!result.ok && result.error.code === "invalid_input" && decision !== "approve") {
        setDialogError(result.error.message);
        setOperation(null);
        inFlight.current = false;
        return;
      }
      const successMessage = {
        approve: "Deletion approved. You can restore the item from Trash for up to 7 days.",
        decline: "Request declined.",
        reconcile: "Reconciliation saved.",
      }[decision];
      if (!result.ok) nextFeedback = { tone: "error", message: result.error.message };
      else if (
        "storageCleanupIncomplete" in result.data &&
        result.data.storageCleanupIncomplete === true
      ) {
        nextFeedback = {
          tone: "warning",
          message:
            "Deletion approved. The item moved to Trash, but some files are still being moved.",
        };
      } else nextFeedback = { tone: "success", message: successMessage };
    } catch {
      nextFeedback = {
        tone: "error",
        message: "The decision could not be confirmed. Check the current request status.",
      };
    }

    // A write can finish even when its response fails. Use the current server
    // state before making any decision buttons available again.
    const refreshed = await readCurrentRequests();
    setRequests(refreshed);
    if (!refreshed) {
      nextFeedback = {
        tone: nextFeedback.tone === "success" ? "warning" : nextFeedback.tone,
        message: `${nextFeedback.message} Refresh requests to reload the list.`,
      };
    }
    setFeedback(nextFeedback);
    focusOnClose.current = { requestId: selection.request.id, tone: nextFeedback.tone };
    setDialogOpen(false);
    setOperation(null);
    inFlight.current = false;
  }

  return (
    <div className={styles.page}>
      <div className={styles.toolbar}>
        <p>
          Review officers’ requests to delete items. Approved items move to Trash, where super
          admins can restore them for up to 7 days.
        </p>
        <Button
          ref={refreshButton}
          variant="secondary"
          aria-disabled={operation !== null}
          onClick={refresh}
        >
          Refresh requests
        </Button>
      </div>
      {operation === "refresh" ? <RefreshingIndicator label="Refreshing requests…" /> : null}
      <div
        ref={feedbackPanel}
        className={feedback ? styles.feedback : "admin-kit-sr-only"}
        data-tone={feedback?.tone}
        role={feedback?.tone === "error" ? "alert" : "status"}
        tabIndex={-1}
      >
        {feedback?.message}
      </div>
      {requests && waiting && reviewed ? (
        <>
          <div className={styles.filters} role="search" aria-label="Approval requests">
            <TextField
              id={searchId}
              label="Search requests"
              type="search"
              autoComplete="off"
              placeholder="Title, ID, term, person or note"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <SelectField
              label="Request status"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              <option value="">All statuses</option>
              <option value="pending">Pending</option>
              <option value="processing">Processing</option>
              <option value="approved">Approved</option>
              <option value="declined">Declined</option>
              <option value="failed">Failed</option>
              <option value="reconciled">Reconciled</option>
            </SelectField>
            <SelectField
              label="Item type"
              value={typeFilter}
              onChange={(event) => setTypeFilter(event.target.value)}
            >
              <option value="">All types</option>
              {[...types].sort().map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </SelectField>
            <Button
              variant="secondary"
              disabled={!filtering && !search}
              onClick={() => {
                setSearch("");
                setStatusFilter("");
                setTypeFilter("");
                document.getElementById(searchId)?.focus();
              }}
            >
              Clear filters
            </Button>
          </div>
          <p className={styles.processing} role="status" aria-atomic="true">
            Showing {waiting.length + reviewed.length} of {requests.length} requests ·{" "}
            {waiting.length - processing} pending · {processing} processing · {reviewed.length}{" "}
            reviewed
          </p>
          <Surface header={{ title: "Pending requests" }}>
            {waiting.length === 0 ? (
              <p className={styles.empty}>
                {filtering ? "No pending requests match these filters." : "No pending requests"}
              </p>
            ) : (
              <ul className={styles.list} role="list">
                {waiting.map((request) => (
                  <li key={request.id}>
                    <ApprovalCard
                      request={request}
                      busy={operation !== null}
                      onDecision={openDecision}
                    />
                  </li>
                ))}
              </ul>
            )}
          </Surface>
          <Surface header={{ title: "Reviewed requests" }}>
            {reviewed.length === 0 ? (
              <p className={styles.empty}>
                {filtering ? "No reviewed requests match these filters." : "No reviewed requests"}
              </p>
            ) : (
              <ul className={styles.list} role="list">
                {reviewed.map((request) => (
                  <li key={request.id}>
                    <ApprovalCard
                      request={request}
                      busy={operation !== null}
                      onDecision={openDecision}
                    />
                  </li>
                ))}
              </ul>
            )}
          </Surface>
        </>
      ) : feedback ? (
        <p className={styles.empty}>The current request list is unavailable.</p>
      ) : (
        <LoadError what="approval requests" />
      )}
      {selection?.decision === "reconcile" ? (
        <ApprovalReconciliationDialog
          key={selection.instance}
          error={dialogError}
          request={selection.request}
          open={dialogOpen}
          pending={operation === "decide"}
          onClose={closeDecision}
          onConfirm={saveDecision}
          returnFocus={restoreDecisionFocus}
        />
      ) : selection ? (
        <ApprovalDecisionDialog
          key={selection.instance}
          error={dialogError}
          request={selection.request}
          decision={selection.decision}
          open={dialogOpen}
          pending={operation === "decide"}
          onClose={closeDecision}
          onConfirm={saveDecision}
          returnFocus={restoreDecisionFocus}
        />
      ) : null}
    </div>
  );
}
