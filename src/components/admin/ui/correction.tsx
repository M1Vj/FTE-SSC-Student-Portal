"use client";

import { useEffect, useId, useRef, useState } from "react";
import { DEFAULT_REASON_MIN_LENGTH, REASON_MAX_LENGTH, isReasonValid } from "./reason-dialog";

export type CorrectionChange = { label: string; from: string; to: string };

export function CorrectionBanner({ onCancel }: { onCancel?: () => void }) {
  return (
    <div className="adm-correction-banner" role="status">
      <span className="adm-correction-banner__text">Correcting a locked item</span>
      {onCancel ? (
        <button type="button" className="adm-btn adm-btn--ghost" onClick={onCancel}>
          Cancel
        </button>
      ) : null}
    </div>
  );
}

export function ReviewCorrection({
  changes,
  reasonLabel = "Reason",
  onSave,
  pending = false,
  formId,
  onPendingChange,
}: {
  changes: readonly CorrectionChange[];
  reasonLabel?: string;
  onSave: (reason: string) => boolean | void | Promise<boolean | void>;
  pending?: boolean;
  formId?: string;
  onPendingChange?: (pending: boolean) => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Ids come from useId, not literals: a record list can mount one
  // ReviewCorrection per row, and literal ids bind every label, hint and
  // alert to the first instance.
  const fieldId = useId();
  const hintId = `${fieldId}-hint`;
  const errorId = `${fieldId}-error`;
  const reasonRef = useRef<HTMLTextAreaElement | null>(null);
  // Synchronous in-flight guard: the parent `pending` prop arrives over a
  // render round-trip, so two rapid clicks before it flips would otherwise
  // publish the same correction twice.
  const submittingRef = useRef(false);

  // An error the officer must act on leaves focus in the field they must fix.
  useEffect(() => {
    if (error !== null) reasonRef.current?.focus();
  }, [error]);

  const save = async () => {
    if (pending || submittingRef.current) return;
    const trimmed = reason.trim();
    // Code points, not UTF-16 units: isReasonValid counts code points, so an
    // emoji-only reason must not be reported as over the 500 limit.
    const length = Array.from(trimmed).length;
    if (!isReasonValid(trimmed)) {
      setError(
        length < DEFAULT_REASON_MIN_LENGTH
          ? `Write at least ${DEFAULT_REASON_MIN_LENGTH} characters.`
          : `Keep it under ${REASON_MAX_LENGTH} characters.`,
      );
      return;
    }
    setError(null);
    submittingRef.current = true;
    setSubmitting(true);
    onPendingChange?.(true);
    try {
      const saved = await onSave(trimmed);
      // Explicit refusals retain the draft; existing void-returning callers
      // still clear it after their save resolves.
      if (saved !== false) setReason("");
    } catch (failure) {
      setError(
        failure instanceof Error && failure.message
          ? failure.message
          : "That correction did not save. Try again, or reload and review.",
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
      onPendingChange?.(false);
    }
  };

  const Root = formId ? "form" : "div";
  return (
    <Root
      id={formId}
      className="adm-review-correction"
      onSubmit={
        formId
          ? (event) => {
              event.preventDefault();
              void save();
            }
          : undefined
      }
    >
      <ul className="adm-review-correction__list">
        {changes.map((change) => (
          <li key={change.label}>
            <span className="adm-review-correction__label">{change.label}: </span>
            <span className="adm-review-correction__from">{change.from}</span>
            <span aria-hidden="true"> → </span>
            <span className="adm-review-correction__to">{change.to}</span>
          </li>
        ))}
      </ul>
      <label className="adm-t-label" htmlFor={fieldId}>
        {reasonLabel}
      </label>
      <textarea
        ref={reasonRef}
        id={fieldId}
        data-testid="kit-correction-reason"
        className="admin-kit-field__control"
        rows={3}
        value={reason}
        onChange={(event) => {
          setReason(event.target.value);
          if (error && isReasonValid(event.target.value)) setError(null);
        }}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${hintId} ${errorId}` : hintId}
        placeholder="What was wrong, and why are you changing it?"
      />
      <p id={hintId} className="admin-kit-field__hint">
        Saved in the history with your name.
      </p>
      {error ? (
        <p id={errorId} role="alert" className="admin-kit-field__error">
          {error}
        </p>
      ) : null}
      {!formId ? (
        <div className="adm-review-correction__actions">
          <button
            type="button"
            data-testid="kit-correction-save"
            className="adm-btn adm-btn--primary"
            disabled={pending || submitting}
            onClick={save}
          >
            {pending ? "Saving…" : "Save correction"}
          </button>
        </div>
      ) : null}
    </Root>
  );
}
