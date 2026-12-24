import { useId, useState, type FormEvent } from "react";
import type {
  DeletionApproval,
  DeletionReconciliationDisposition,
} from "@/domain/deletion-approvals";
import { Button, Dialog, SelectField, TextareaField, TextField } from "../ui";
import { ApprovalTargetIdentity } from "./approval-card";
import styles from "./approvals.module.css";

export function ApprovalReconciliationDialog({
  request,
  open,
  pending,
  error,
  onClose,
  onConfirm,
  returnFocus,
}: {
  request: DeletionApproval;
  open: boolean;
  pending: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (
    confirmation: string,
    note: string,
    disposition: DeletionReconciliationDisposition,
  ) => void;
  returnFocus: () => HTMLElement | null;
}) {
  const formId = useId();
  const targetId = `${formId}-title`;
  const [confirmation, setConfirmation] = useState("");
  const [note, setNote] = useState("");
  const [disposition, setDisposition] = useState("");
  const canSubmit =
    confirmation === request.target.label &&
    note.trim().length > 0 &&
    (disposition === "unresolved" || disposition === "observed_deleted");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!open || pending || !canSubmit) return;
    onConfirm(confirmation, note.trim(), disposition);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Reconcile deletion request"
      description="Check the item and audit history first. Saving keeps new requests blocked. The original deletion may still be running."
      size="sm"
      initialFocus="cancel"
      returnFocus={returnFocus}
      footer={
        <>
          <Button variant="secondary" data-dialog-cancel disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={pending || !canSubmit}>
            {pending ? "Saving reconciliation…" : "Save reconciliation"}
          </Button>
        </>
      }
    >
      <form id={formId} className={styles.decisionForm} onSubmit={submit} aria-busy={pending}>
        <p className={styles.targetTitle} id={targetId}>
          {request.target.label}
        </p>
        <ApprovalTargetIdentity request={request} />
        {request.termId ? (
          <p className={styles.processing}>
            Verify the original term and item ID together. If you can’t verify both, choose Outcome
            unresolved.
          </p>
        ) : null}
        {request.target.kind === "uploaded-document" ? (
          <p className={styles.processing}>
            Check the stored file too. An upload can disappear from the portal while file removal is
            still unconfirmed.
          </p>
        ) : null}
        <SelectField
          label="Disposition"
          hint="Choose unresolved if you cannot verify deletion."
          value={disposition}
          onChange={(event) => setDisposition(event.target.value)}
          disabled={pending}
          required
        >
          <option value="">Choose a disposition</option>
          <option value="unresolved">Outcome unresolved</option>
          <option value="observed_deleted">Item deletion observed</option>
        </SelectField>
        <TextField
          label="Type the exact title to confirm"
          aria-describedby={targetId}
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          readOnly={pending}
          required
        />
        <TextareaField
          label="Operator note"
          hint="Summarize your findings in up to 500 characters."
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={500}
          rows={3}
          readOnly={pending}
          required
        />
        {error ? (
          <p className={styles.feedback} data-tone="error" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
