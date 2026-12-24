"use client";

import { useCallback, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import type { DeletionApprovalTarget } from "@/domain/deletion-approvals";
import { restoreNotice } from "../trash/trash-helpers";
import { useAdminIdentity } from "./admin-identity";
import { Button } from "./buttons";
import { Dialog, useDialogSubview } from "./dialogs";
import { isReasonValid, REASON_MAX_LENGTH } from "./reason-dialog";
import { useToast } from "./toast";

const CONSEQUENCES: Record<DeletionApprovalTarget["kind"], string> = {
  event: "The event and its gallery will be removed. Unshared uploaded images will be deleted.",
  project:
    "The project and its unshared uploaded files will be removed. Its linked expenses will stay in the ledger.",
  expense:
    "The expense will be removed from the ledger and unlinked from projects. Their spending totals will recalculate.",
  record: "The record, links from projects, and its unshared uploaded files will be removed.",
  meeting: "The meeting, recorded officer attendance, and attached documents will be removed.",
  officer:
    "The officer, their recorded meeting attendance and unshared portrait will be removed. Any login stays active and is detached if it has no other profile to link to.",
  message: "The message, sender contact and internal notes will be removed.",
  term: "The term and all its published and draft projects, events, expenses, records, officers, meetings and unshared uploaded files will be removed.",
  payable:
    "The payable, its submissions, roster, remittances, receipts, proofs and unshared images will be removed.",
  payment_submission:
    "The payment submission, receipt and proof will be removed. Collection totals and available stock will recalculate.",
  attendance_event:
    "The attendance event, registrations, passes, check-ins, excuses, files, PINs and sessions will be removed.",
  attendance_excuse: "The excuse, its decisions and any uploaded file will be removed.",
  "legacy-document": "This removes the entry from the term’s document catalog.",
  "uploaded-document": "The document and its stored file will be removed.",
};

type Target = DeletionApprovalTarget & { impact?: string };
type DeleteDraft = { confirmation: string; reason: string };
type ErrorField = "confirmText" | "reason" | "summary";

function DeleteConfirmation({
  target,
  footerId,
  onCancel,
  onSuccess,
  requesting,
  onSubmittingChange,
  onDraftChange,
  draft,
}: {
  target: Target;
  footerId: string;
  onCancel: () => void;
  onSuccess: (storageCleanupIncomplete: boolean, trashId: string | null) => void;
  requesting: boolean;
  onSubmittingChange: (submitting: boolean) => void;
  onDraftChange: (patch: Partial<DeleteDraft>) => void;
  draft: DeleteDraft;
}) {
  const fieldId = useId();
  const inFlightRef = useRef(false);
  const confirmationRef = useRef<HTMLInputElement>(null);
  const reasonRef = useRef<HTMLInputElement>(null);
  const summaryRef = useRef<HTMLParagraphElement>(null);
  const [confirmation, setConfirmation] = useState(draft.confirmation);
  const [reason, setReason] = useState(draft.reason);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ field: ErrorField; message: string } | null>(null);
  const expected = target.label || "DELETE";
  const errorId = `${fieldId}-error`;
  const formId = `${fieldId}-form`;
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  const attachForm = useCallback(
    (form: HTMLFormElement | null) => {
      if (form) setFooter(document.getElementById(footerId));
    },
    [footerId],
  );
  const focusCancel = useCallback((button: HTMLButtonElement | null) => {
    button?.focus({ preventScroll: true });
  }, []);

  function showError(field: ErrorField, message: string) {
    setError({ field, message });
    requestAnimationFrame(() => {
      const ref =
        field === "confirmText" ? confirmationRef : field === "reason" ? reasonRef : summaryRef;
      ref.current?.focus();
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlightRef.current) return;
    if (confirmation !== expected) {
      showError("confirmText", "Type the name shown exactly.");
      return;
    }
    if (!isReasonValid(reason)) {
      showError("reason", "Write a reason of 10 to 500 characters.");
      return;
    }
    inFlightRef.current = true;
    onSubmittingChange(true);
    setPending(true);
    setError(null);
    try {
      const approvalTarget = { ...target, label: expected };
      delete approvalTarget.impact;
      const result = requesting
        ? await (
            await import("@/server/admin/actions/deletion-approvals")
          ).requestDeletionAction(approvalTarget, reason)
        : target.kind === "legacy-document"
          ? await (
              await import("@/server/admin/actions/legacy-documents")
            ).deleteLegacyDocumentAction(
              target.section,
              target.termId,
              target.id,
              confirmation,
              reason,
            )
          : target.kind !== "uploaded-document" &&
            (await (
              await import("@/server/admin/actions/hard-delete")
            ).hardDeleteAction(target.kind, target.id, confirmation, reason, target.version));
      if (!result) return;
      if (result.ok) {
        onSubmittingChange(false);
        onSuccess(
          "storageCleanupIncomplete" in result.data &&
            result.data.storageCleanupIncomplete === true,
          "trashId" in result.data && typeof result.data.trashId === "string"
            ? result.data.trashId
            : null,
        );
        return;
      }
      const fields = result.error.fieldErrors;
      if (fields?.confirmText) showError("confirmText", fields.confirmText);
      else if (fields?.reason) showError("reason", fields.reason);
      else showError("summary", result.error.message);
    } catch {
      showError(
        "summary",
        requesting
          ? "The deletion request could not be verified. Reload before trying again."
          : "The deletion could not be verified. Reload before trying again.",
      );
    } finally {
      inFlightRef.current = false;
      onSubmittingChange(false);
      setPending(false);
    }
  }

  return (
    <form
      ref={attachForm}
      id={formId}
      className="adm-permanent-delete-form"
      onSubmit={submit}
      noValidate
      aria-busy={pending}
    >
      <div className="adm-reason-summary">
        {requesting && <p>A super admin must approve this request before anything is deleted.</p>}
        <p>{CONSEQUENCES[target.kind]}</p>
        {target.impact && <p>{target.impact}</p>}
        <p>
          {requesting
            ? "Once approved, it moves to Trash, where a super admin can restore it for 7 days."
            : target.kind === "legacy-document"
              ? "It moves to Trash, where you can restore it for 7 days. The audit log keeps your reason."
              : "It moves to Trash, where you can restore it for 7 days. History keeps a one-line deletion note."}
        </p>
      </div>
      <div className="admin-kit-field">
        <label className="admin-ui-label admin-kit-field__label" htmlFor={fieldId}>
          {requesting
            ? target.label
              ? "Type the name to confirm"
              : "Type DELETE to confirm"
            : "Type the exact name to confirm"}
        </label>
        <code id={`${fieldId}-expected`} className="adm-permanent-delete-name">
          {expected}
        </code>
        <input
          id={fieldId}
          ref={confirmationRef}
          className="admin-kit-field__control"
          autoComplete="off"
          spellCheck={false}
          value={confirmation}
          onChange={(event) => {
            setConfirmation(event.target.value);
            onDraftChange({ confirmation: event.target.value });
          }}
          disabled={pending}
          required
          aria-invalid={error?.field === "confirmText" || undefined}
          aria-describedby={`${fieldId}-expected${error?.field === "confirmText" ? ` ${errorId}` : ""}`}
        />
      </div>
      <div className="admin-kit-field">
        <label className="admin-ui-label admin-kit-field__label" htmlFor={`${fieldId}-reason`}>
          {requesting ? "Reason for deletion (required)" : "Reason (at least 10 characters)"}
        </label>
        {requesting && (
          <p id={`${fieldId}-reason-hint`} className="admin-kit-field__hint">
            Write 10 to 500 characters.
          </p>
        )}
        <input
          id={`${fieldId}-reason`}
          ref={reasonRef}
          className="admin-kit-field__control"
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            onDraftChange({ reason: event.target.value });
          }}
          maxLength={REASON_MAX_LENGTH}
          disabled={pending}
          required
          aria-invalid={error?.field === "reason" || undefined}
          aria-describedby={
            error?.field === "reason" ? errorId : requesting ? `${fieldId}-reason-hint` : undefined
          }
        />
      </div>
      {error ? (
        <p
          className="admin-kit-field__error"
          id={errorId}
          ref={summaryRef}
          tabIndex={-1}
          role="alert"
        >
          {error.message}
        </p>
      ) : null}
      {footer &&
        createPortal(
          <div className="adm-permanent-delete-actions">
            <Button
              ref={focusCancel}
              type="button"
              variant="secondary"
              data-dialog-cancel
              disabled={pending}
              onClick={onCancel}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form={formId}
              variant="danger"
              loading={pending}
              disabled={pending || confirmation !== expected || !isReasonValid(reason)}
            >
              {requesting
                ? pending
                  ? "Submitting…"
                  : "Submit deletion request"
                : pending
                  ? "Moving to Trash…"
                  : "Move to Trash"}
            </Button>
          </div>,
          footer,
        )}
    </form>
  );
}

export function PermanentDeleteButton({
  target,
  disabled,
  onDeleted,
  returnHref,
  className,
}: {
  target: Target;
  disabled?: boolean;
  onDeleted?: () => void;
  returnHref?: string;
  className?: string;
}) {
  const { isSuperAdmin, accountId } = useAdminIdentity();
  const router = useRouter();
  const notify = useToast();
  const footerId = useId();
  const subview = useDialogSubview();
  const [dialog, setDialog] = useState<ReactNode>(null);
  const inFlight = useRef(false);
  const draft = useRef<{ key: string; value: DeleteDraft } | null>(null);
  const requesting = isSuperAdmin === false && !!accountId && target.kind !== "term";
  async function undoDelete(trashId: string) {
    try {
      const { restoreTrashAction } = await import("@/server/admin/actions/trash");
      const result = await restoreTrashAction(trashId);
      if (result.ok) {
        const notice = restoreNotice(target.label, result.data);
        notify(notice.message, { tone: notice.warn ? "warning" : "success" });
      } else notify(result.error.message, { tone: "danger" });
    } catch {
      notify("The restore could not be verified. Open Trash to check.", { tone: "danger" });
    }
    router.refresh();
  }
  if (target.kind === "uploaded-document" ? !requesting : !isSuperAdmin && !requesting) return null;

  const legacy = target.kind === "legacy-document";
  const uploaded = target.kind === "uploaded-document";
  const title = requesting
    ? "Request deletion"
    : legacy
      ? "Move entry to Trash?"
      : `Move “${target.label || "DELETE"}” to Trash?`;
  const footer = <div id={footerId} />;
  const close = () => {
    if (inFlight.current) return;
    if (subview) subview.back();
    else setDialog(null);
  };
  function openConfirmation() {
    const key = `${target.kind}:${target.id}`;
    if (draft.current?.key !== key)
      draft.current = { key, value: { confirmation: "", reason: "" } };
    const initial = draft.current.value;
    const confirmation = (
      <DeleteConfirmation
        target={target}
        footerId={footerId}
        draft={initial}
        onSubmittingChange={(pending) => {
          inFlight.current = pending;
        }}
        onDraftChange={(patch) => {
          if (draft.current?.key === key)
            draft.current.value = { ...draft.current.value, ...patch };
        }}
        onCancel={close}
        requesting={requesting}
        onSuccess={(storageCleanupIncomplete, trashId) => {
          draft.current = null;
          close();
          if (requesting) {
            notify("Deletion request submitted for super-admin approval.", { tone: "success" });
            return;
          }
          const name = target.label ? `“${target.label}”` : "The item";
          notify(
            storageCleanupIncomplete
              ? `${name} moved to Trash. Some files are still being moved.`
              : `${name} moved to Trash.`,
            {
              tone: storageCleanupIncomplete ? "warning" : "success",
              ...(trashId
                ? {
                    action: {
                      label: "Undo",
                      onAction: () => void undoDelete(trashId),
                    },
                  }
                : {}),
            },
          );
          onDeleted?.();
          if (returnHref) router.replace(returnHref);
          else router.refresh();
        }}
      />
    );
    if (subview)
      subview.show({
        title,
        truncateTitle: !legacy,
        body: confirmation,
        footer,
        canClose: () => !inFlight.current,
      });
    else setDialog(confirmation);
  }
  return (
    <>
      <button
        type="button"
        className={`adm-history-button adm-permanent-delete-trigger${className ? ` ${className}` : ""}`}
        aria-label={
          requesting
            ? uploaded
              ? `Request deletion of ${target.label}`
              : "Request deletion"
            : legacy
              ? `Delete entry for ${target.label}`
              : "Delete"
        }
        disabled={disabled}
        onClick={openConfirmation}
      >
        <svg
          viewBox="0 0 16 16"
          width="16"
          height="16"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M2.5 4.5h11m-7.5 0V2.75h4V4.5m2 0-.6 8.5H4.6L4 4.5M6.7 7v3.5M9.3 7v3.5" />
        </svg>
        <span>{requesting ? "Request deletion" : legacy ? "Delete entry" : "Delete"}</span>
      </button>
      {!subview && dialog ? (
        <Dialog
          open
          title={title}
          truncateTitle={!legacy}
          size="sm"
          initialFocus="cancel"
          onOpenChange={close}
          footer={footer}
        >
          {dialog}
        </Dialog>
      ) : null}
    </>
  );
}
