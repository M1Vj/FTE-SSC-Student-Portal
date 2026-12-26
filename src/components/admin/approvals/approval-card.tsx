import {
  DELETION_RECONCILIATION_WAIT_MINUTES,
  type DeletionApproval,
  type DeletionApprovalTarget,
} from "@/domain/deletion-approvals";
import { DOCUMENT_ID } from "@/domain/document-uploads";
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

export function targetKind(target: DeletionApprovalTarget) {
  if (target.kind === "legacy-document") return `${SECTIONS[target.section]} document`;
  if (target.kind === "uploaded-document") return `${SECTIONS[target.parent.section]} upload`;
  return TARGET_NAMES[target.kind];
}

export function capturedTermId({ target, termId }: DeletionApproval) {
  return termId ?? (target.kind === "legacy-document" ? target.termId : undefined);
}

// Current-term routes cannot resolve a captured term, even when an ID matches.
// Never infer global scope from a missing term on an older request.
function termList(target: DeletionApprovalTarget) {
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
    case "legacy-document":
      return `/admin/${target.section}`;
    case "uploaded-document":
      return `/admin/${target.parent.section}`;
  }
}

function sourceHref(target: DeletionApprovalTarget) {
  const id = encodeURIComponent(target.id);
  switch (target.kind) {
    case "event":
      return id === "." || id === ".." ? "/admin/events" : `/admin/events/${id}/edit`;
    case "message":
      return `/admin/messages?id=${id}`;
    case "payable":
      return DOCUMENT_ID.test(id) ? `/admin/payments/${id}` : "/admin/payments";
    case "payment_submission":
      return "/admin/payments";
    case "attendance_event":
    case "attendance_excuse":
      return "/admin/event-attendance";
    case "term":
      return "/admin/settings?tab=terms";
    default:
      return termList(target);
  }
}

export function ApprovalTermNotice({ request }: { request: DeletionApproval }) {
  if (!termList(request.target)) return null;
  const term = capturedTermId(request);
  const mismatch = request.target.kind === "legacy-document" && request.target.termId !== term;
  return (
    <p className={styles.processing}>
      {!term || mismatch
        ? `${mismatch ? "Term IDs disagree" : "Term ID unavailable"}. Verify the original term before deciding.`
        : "The source list shows the current term. Match both the term and item ID before deciding. Other terms can reuse the same ID."}
      {request.status === "processing" && request.canReconcile
        ? " If you can’t verify both, choose Outcome unresolved."
        : null}
    </p>
  );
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
      {"version" in target && target.version !== undefined ? (
        <div>
          <dt>Captured version</dt>
          <dd>{target.version}</dd>
        </div>
      ) : null}
      <div>
        <dt>Request ID</dt>
        <dd>{request.id}</dd>
      </div>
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
  const context = `${target.label}, ${targetKind(target)} ${target.id}${capturedTerm ? `, term ${capturedTerm}` : ""}`;
  const sourceLabel = termList(target)
    ? "Open current-term list in a new tab"
    : target.kind === "payment_submission" ||
        target.kind === "attendance_event" ||
        target.kind === "attendance_excuse"
      ? "Open source list in a new tab"
      : "Open source in a new tab";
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
      {status === "pending" || status === "processing" ? (
        <div className={styles.preview}>
          <strong>Request snapshot</strong>
          <ApprovalTargetIdentity request={request} />
          <ApprovalTermNotice request={request} />
          <a
            className={styles.sourceLink}
            href={sourceHref(target)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${sourceLabel} for ${context}`}
          >
            {sourceLabel}
          </a>
        </div>
      ) : (
        <details className={styles.itemDetails}>
          <summary aria-label={`Item details for ${context}, request ${id}`}>Item details</summary>
          <ApprovalTargetIdentity request={request} />
        </details>
      )}
      {status === "pending" ? (
        <div className={styles.actions}>
          <Button
            variant="secondary"
            aria-label={`Decline ${context}`}
            disabled={busy}
            onClick={() => onDecision(request, "decline")}
          >
            Decline
          </Button>
          <Button
            variant="danger-ghost"
            aria-label={`Approve ${context}`}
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
            ? "Check the item’s History before closing this request. A missing item does not prove deletion."
            : `Refresh requests to check for updates. You can reconcile after ${DELETION_RECONCILIATION_WAIT_MINUTES} minutes in Processing.`}
        </p>
      ) : null}
      {status === "processing" && canReconcile ? (
        <div className={styles.actions}>
          <Button
            variant="secondary"
            aria-label={`Reconcile request for ${context}`}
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
