import {
  DELETION_RECONCILIATION_WAIT_MINUTES,
  type DeletionApproval,
  type DeletionApprovalTarget,
} from "@/domain/deletion-approvals";
import { formatAdminDate } from "../shared/format-date";
import { Button, StatusChip, type StatusChipTone } from "../ui";
import styles from "./approvals.module.css";

export type ApprovalDecision = "approve" | "decline";
export type ApprovalOperation = ApprovalDecision | "reconcile";

export function approvalHeadingId(id: string) {
  return `approval-${id}`;
}

const TARGET_NAMES = {
  event: "Event",
  project: "Project",
  expense: "Expense",
  record: "Record",
  meeting: "Meeting",
  officer: "Officer",
  message: "Message",
  term: "Term",
  payable: "Payable",
  payment_submission: "Payment submission",
  attendance_event: "Attendance event",
  attendance_excuse: "Attendance excuse",
} satisfies Record<
  Exclude<DeletionApprovalTarget["kind"], "legacy-document" | "uploaded-document">,
  string
>;

const SECTIONS = {
  finances: "Finances",
  meetings: "Meetings",
  projects: "Projects",
  records: "Records",
};

const STATUS: Record<DeletionApproval["status"], { label: string; tone: StatusChipTone }> = {
  pending: { label: "Pending", tone: "warning" },
  processing: { label: "Processing", tone: "info" },
  approved: { label: "Approved", tone: "success" },
  declined: { label: "Declined", tone: "muted" },
  failed: { label: "Failed", tone: "danger" },
  reconciled: { label: "Closed · outcome unresolved", tone: "warning" },
};

function targetKind(target: DeletionApprovalTarget) {
  if (target.kind === "legacy-document") return `${SECTIONS[target.section]} document`;
  if (target.kind === "uploaded-document") return `${SECTIONS[target.parent.section]} upload`;
  return TARGET_NAMES[target.kind];
}

function capturedTermId({ target, termId }: DeletionApproval) {
  return termId ?? (target.kind === "legacy-document" ? target.termId : undefined);
}

function sourceHref(target: DeletionApprovalTarget, termId?: string) {
  // These routes resolve IDs in the current term. An older request may
  // refer to a different record with the very same ID.
  if (termId) {
    switch (target.kind) {
      case "officer":
        return "/admin/officers?former=1";
      case "meeting":
        return "/admin/meetings?when=all";
      case "project":
        return "/admin/projects";
      case "expense":
        return "/admin/finances";
      case "record":
        return "/admin/records";
      case "uploaded-document":
        return `/admin/${target.parent.section}`;
    }
  }
  const id = encodeURIComponent(target.id);
  switch (target.kind) {
    case "legacy-document":
      return `/admin/${target.section}`;
    case "uploaded-document": {
      const parent = encodeURIComponent(target.parent.id);
      if (target.parent.section === "projects") return `/admin/projects/${parent}/edit`;
      if (target.parent.section === "meetings") return `/admin/meetings?when=all&meeting=${parent}`;
      return "/admin/finances";
    }
    case "event":
      return `/admin/events/${id}/edit`;
    case "project":
      return `/admin/projects?q=${encodeURIComponent(target.label)}`;
    case "expense":
      return `/admin/finances?receipt=${id}`;
    case "record":
      return `/admin/records?id=${id}`;
    case "meeting":
      return `/admin/meetings?when=all&meeting=${id}`;
    case "officer":
      return `/admin/officers?former=1&id=${id}`;
    case "message":
      return `/admin/messages?id=${id}`;
    case "payable":
      return `/admin/payments/${id}`;
    case "payment_submission":
      return "/admin/payments";
    case "attendance_event":
    case "attendance_excuse":
      return "/admin/event-attendance";
    case "term":
      return "/admin/settings?tab=terms";
  }
}

export function ApprovalTargetIdentity({ request }: { request: DeletionApproval }) {
  const { target } = request;
  const termId = capturedTermId(request);
  return (
    <dl className={styles.identity}>
      <div>
        <dt>{targetKind(target)} ID</dt>
        <dd>{target.id}</dd>
      </div>
      {termId ? (
        <div>
          <dt>Term ID</dt>
          <dd>{termId}</dd>
        </div>
      ) : null}
      {target.kind === "uploaded-document" ? (
        <div>
          <dt>Linked item ID</dt>
          <dd>{target.parent.id}</dd>
        </div>
      ) : null}
    </dl>
  );
}

export function ApprovalCard({
  request,
  busy,
  onDecision,
}: {
  request: DeletionApproval;
  busy: boolean;
  onDecision: (request: DeletionApproval, decision: ApprovalOperation) => void;
}) {
  const {
    id,
    target,
    reason,
    requestedBy,
    requestedAt,
    status,
    reviewedBy,
    reviewedAt,
    reviewNote,
    canReconcile,
    reconciliation,
  } = request;
  const headingId = approvalHeadingId(id);
  const capturedTerm = capturedTermId(request);
  const statusChip =
    reconciliation?.disposition === "observed_deleted"
      ? { label: "Closed · deletion observed", tone: "info" as const }
      : STATUS[status];

  return (
    <article className={styles.card} aria-labelledby={headingId}>
      <div className={styles.cardHeader}>
        <div>
          <p className={styles.kind}>{targetKind(target)}</p>
          <h3 id={headingId} tabIndex={-1}>
            {target.label}
          </h3>
        </div>
        <StatusChip tone={statusChip.tone}>{statusChip.label}</StatusChip>
      </div>
      <dl className={styles.details}>
        <div className={styles.note}>
          <dt>Reason for deletion</dt>
          <dd>{reason}</dd>
        </div>
        <div>
          <dt>Requested by</dt>
          <dd>{requestedBy}</dd>
        </div>
        <div>
          <dt>Requested on</dt>
          <dd>
            <time dateTime={requestedAt}>{formatAdminDate(requestedAt, { time: true })}</time>
          </dd>
        </div>
        {reviewedBy ? (
          <div>
            <dt>{status === "processing" || reconciliation ? "Processing by" : "Reviewed by"}</dt>
            <dd>{reviewedBy}</dd>
          </div>
        ) : null}
        {reviewedAt ? (
          <div>
            <dt>
              {status === "processing" || reconciliation ? "Processing since" : "Reviewed on"}
            </dt>
            <dd>
              <time dateTime={reviewedAt}>{formatAdminDate(reviewedAt, { time: true })}</time>
            </dd>
          </div>
        ) : null}
        {reviewNote ? (
          <div className={styles.note}>
            <dt>
              {status === "processing" || status === "failed" || reconciliation
                ? "Status details"
                : "Review note"}
            </dt>
            <dd>{reviewNote}</dd>
          </div>
        ) : null}
        {reconciliation ? (
          <>
            <div>
              <dt>Reconciled by</dt>
              <dd>{reconciliation.by}</dd>
            </div>
            <div>
              <dt>Reconciled on</dt>
              <dd>
                <time dateTime={reconciliation.at}>
                  {formatAdminDate(reconciliation.at, { time: true })}
                </time>
              </dd>
            </div>
            <div className={styles.note}>
              <dt>Operator note</dt>
              <dd>{reconciliation.note}</dd>
            </div>
          </>
        ) : null}
      </dl>
      <details className={styles.itemDetails}>
        <summary>Item details</summary>
        <ApprovalTargetIdentity request={request} />
      </details>
      {status === "pending" ? (
        <div className={styles.actions}>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => onDecision(request, "decline")}
          >
            Decline
          </Button>
          <Button
            variant="danger-ghost"
            disabled={busy}
            onClick={() => onDecision(request, "approve")}
          >
            Approve
          </Button>
        </div>
      ) : null}
      {status === "processing" ? (
        <p className={styles.processing}>
          {canReconcile
            ? capturedTerm
              ? `The source list shows the current term. Verify term ${capturedTerm} and item ID ${target.id} in History. A missing item or a matching ID in another term does not prove deletion.`
              : "Match the item ID at the source. Check its History before closing this request."
            : `Refresh requests to check for updates. You can reconcile after ${DELETION_RECONCILIATION_WAIT_MINUTES} minutes in Processing.`}
        </p>
      ) : null}
      {canReconcile ? (
        <div className={styles.actions}>
          <a
            className={styles.sourceLink}
            href={sourceHref(target, capturedTerm)}
            target="_blank"
            rel="noopener noreferrer"
          >
            {capturedTerm ? "Open current-term list in a new tab" : "Open source in a new tab"}
          </a>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => onDecision(request, "reconcile")}
          >
            Reconcile request
          </Button>
        </div>
      ) : null}
      {reconciliation ? (
        <p className={styles.processing}>New deletion requests remain blocked for this item.</p>
      ) : null}
    </article>
  );
}
