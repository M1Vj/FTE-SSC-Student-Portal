"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Dialog } from "./dialogs";
import { PendingButton } from "./states";

export const DEFAULT_REASON_MIN_LENGTH = 10;
export const REASON_MAX_LENGTH = 500;

export function isReasonLongEnough(reason: string, minLength: number = DEFAULT_REASON_MIN_LENGTH) {
  return Array.from(reason.trim()).length >= minLength;
}

export function isReasonValid(
  reason: string,
  minLength: number = DEFAULT_REASON_MIN_LENGTH,
  maxLength: number = REASON_MAX_LENGTH,
) {
  const length = Array.from(reason.trim()).length;
  return length >= minLength && length <= maxLength;
}

export type ReasonConfirmationResult = void | { ok: true } | { ok: false; error: string };

export type ReasonDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  summary: ReactNode;
  confirmLabel: string;
  tone: "primary" | "danger";
  minLength?: number;
  maxLength?: number;
  pending?: boolean;
  onConfirm: (reason: string) => ReasonConfirmationResult | Promise<ReasonConfirmationResult>;
  /** Called for Escape, backdrop, close-button and route-change closes sharing the leave decision. */
  onRequestClose?: (reason: "escape" | "backdrop" | "close" | "route") => void;
};

export function ReasonDialog({
  open,
  onOpenChange,
  title,
  summary,
  confirmLabel,
  tone,
  minLength = 10,
  maxLength = REASON_MAX_LENGTH,
  pending = false,
  onConfirm,
  onRequestClose,
}: ReasonDialogProps) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const fieldId = useId();
  const errorId = `${fieldId}-error`;
  const hintId = `${fieldId}-hint`;
  // Synchronous in-flight guard: the parent `pending` prop arrives over a
  // render round-trip, so two rapid clicks before it flips would otherwise
  // invoke the destructive onConfirm twice.
  const submittingRef = useRef(false);
  const reasonRef = useRef<HTMLTextAreaElement | null>(null);

  /** An error the user must act on leaves focus in the field they must fix. */
  useEffect(() => {
    if (error !== null) reasonRef.current?.focus();
  }, [error]);

  const showError = useCallback((message: string) => {
    setError(message);
  }, []);

  const submit = async () => {
    if (pending || submittingRef.current) return;
    const trimmed = reason.trim();
    const length = Array.from(trimmed).length;
    if (length < minLength) {
      showError(`Write at least ${minLength} characters.`);
      return;
    }
    if (length > maxLength) {
      showError(`Keep it under ${maxLength} characters.`);
      return;
    }
    setError(null);
    submittingRef.current = true;
    try {
      const result = await onConfirm(trimmed);
      if (result && !result.ok) throw new Error(result.error);
      // Only a confirmed save clears the draft. A rejected save keeps every
      // character so the officer can correct it and try again.
      setReason("");
      setError(null);
    } catch (failure) {
      showError(
        failure instanceof Error && failure.message
          ? failure.message
          : "That did not save. Try again, or reload and review.",
      );
    } finally {
      submittingRef.current = false;
    }
  };

  // Closing clears the error only. The draft is discarded by a fresh
  // successful save, so a dismissed dialog never destroys what was written.
  const handleOpenChange = (next: boolean) => {
    if (!next && (pending || submittingRef.current)) return;
    if (!next) setError(null);
    onOpenChange(next);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={handleOpenChange}
      onRequestClose={(reason) => {
        if (!pending && !submittingRef.current) onRequestClose?.(reason);
      }}
      title={title}
      size="sm"
      initialFocus={tone === "danger" ? "cancel" : "title"}
      footer={
        <>
          <button
            type="button"
            data-dialog-cancel
            className="admin-kit-button admin-kit-button--secondary"
            onClick={() => handleOpenChange(false)}
          >
            Cancel
          </button>
          {/* One pending pattern: the label stays as the accessible name,
              the spinner carries the state, no dimming, no label swap. */}
          <PendingButton
            pending={pending}
            pendingLabel="Saving"
            tone={tone === "danger" ? "danger" : "primary"}
            onClick={submit}
          >
            {confirmLabel}
          </PendingButton>
        </>
      }
    >
      <div className="adm-reason-summary">{summary}</div>
      <div className="admin-kit-field">
        <label className="admin-ui-label admin-kit-field__label" htmlFor={fieldId}>
          Reason<span aria-hidden="true"> *</span>
        </label>
        <textarea
          id={fieldId}
          ref={reasonRef}
          className="admin-kit-field__control"
          rows={3}
          required
          aria-required="true"
          maxLength={maxLength}
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            if (error && isReasonValid(event.target.value, minLength, maxLength)) setError(null);
          }}
          aria-describedby={`${hintId}${error ? ` ${errorId}` : ""}`}
          aria-invalid={error ? true : undefined}
        />
        <p id={hintId} className="admin-kit-field__hint">
          Saved in history with your name.
        </p>
        {Array.from(reason).length >= maxLength * 0.8 ? (
          <p className="admin-kit-field__counter">
            {Array.from(reason).length}/{maxLength}
          </p>
        ) : null}
        {error ? (
          <p id={errorId} role="alert" className="admin-kit-field__error">
            <span aria-hidden="true">⚠ </span>
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
