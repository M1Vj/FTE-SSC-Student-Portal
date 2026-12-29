import { useId, useState, type FormEvent } from "react";
import type { DeletionApproval, DeletionApprovalTarget } from "@/domain/deletion-approvals";
import { Button, Dialog, TextField } from "../ui";
import { ApprovalTargetIdentity, ApprovalTermNotice, type ApprovalDecision } from "./approval-card";
import styles from "./approvals.module.css";

function deletionDescription(kind: DeletionApprovalTarget["kind"]) {
  const trash = "Super admins can restore it from Trash for up to 7 days.";
  switch (kind) {
    case "legacy-document":
      return `This removes the catalog entry and any project links that identify it. The existing file URL stays the same. ${trash}`;
    case "uploaded-document":
      return `This removes the uploaded file and its entry in the portal. ${trash}`;
    case "meeting":
      return `This removes the meeting, recorded officer attendance, and attached documents. ${trash}`;
    case "officer":
      return `This removes the officer profile, recorded meeting attendance and any unshared portrait. The login stays active. For council turnover, decline and mark the officer as former to keep their history. ${trash}`;
    case "project":
      return `This removes the project and its unshared uploaded files. Linked expenses stay in the ledger. ${trash}`;
    default:
      return `This moves the item to Trash. ${trash}`;
  }
}

// Declined requests no longer reserve the item, so officers can request again.
const DECLINE_DESCRIPTION =
  "The item stays. Your note is saved under Reviewed requests, and officers can request deletion again.";

export function ApprovalDecisionDialog({
  request,
  decision,
  open,
  pending,
  error,
  onClose,
  onConfirm,
  returnFocus,
}: {
  request: DeletionApproval;
  decision: ApprovalDecision;
  open: boolean;
  pending: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (confirmation: string, note?: string) => void;
  returnFocus: () => HTMLElement | null;
}) {
  const formId = useId();
  const targetId = `${formId}-title`;
  const [input, setInput] = useState("");
  const approving = decision === "approve";
  const targetTitle = request.target.label;
  const canSubmit = approving ? input === targetTitle : input.trim().length > 0;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!open || pending || !canSubmit) return;
    if (approving) onConfirm(input);
    else onConfirm("", input.trim());
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={approving ? "Approve and move to Trash" : "Decline deletion request"}
      description={approving ? deletionDescription(request.target.kind) : DECLINE_DESCRIPTION}
      size="sm"
      initialFocus="cancel"
      returnFocus={returnFocus}
      footer={
        <>
          <Button variant="secondary" data-dialog-cancel disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant={approving ? "danger" : "primary"}
            disabled={pending || !canSubmit}
          >
            {pending ? "Saving decision…" : approving ? "Move to Trash" : "Decline request"}
          </Button>
        </>
      }
    >
      <form id={formId} className={styles.decisionForm} onSubmit={submit} aria-busy={pending}>
        <p className={styles.targetTitle} id={targetId}>
          {targetTitle}
        </p>
        <dl className={styles.identity}>
          <div>
            <dt>Requested by</dt>
            <dd>{request.requestedBy}</dd>
          </div>
          <div>
            <dt>Reason for deletion</dt>
            <dd>{request.reason}</dd>
          </div>
        </dl>
        <ApprovalTargetIdentity request={request} />
        <ApprovalTermNotice request={request} />
        {approving ? (
          <TextField
            label="Type the exact title to confirm"
            aria-describedby={targetId}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            readOnly={pending}
            required
          />
        ) : (
          <TextField
            label="Decline note"
            hint="Explain your decision in one line, up to 500 characters."
            maxLength={500}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            readOnly={pending}
            required
          />
        )}
        {error ? (
          <p className={styles.feedback} data-tone="error" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
