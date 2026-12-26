"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import type { AdminOfficer } from "@/domain/admin-data";
import { Button, ErrorSummary, TextareaField, useToast } from "@/components/admin/ui";
import {
  DEFAULT_REASON_MIN_LENGTH,
  REASON_MAX_LENGTH,
  isReasonValid,
} from "@/components/admin/ui/reason-dialog";
import { setOfficerActiveAction } from "@/server/admin/actions/officers";
import type { AdminResult } from "@/server/admin/result";

export type OfficerStatusChange = {
  officerId: string;
  active: boolean;
  canUndo: boolean;
};

function reasonLengthError(reason: string): string {
  const length = Array.from(reason.trim()).length;
  return length < DEFAULT_REASON_MIN_LENGTH
    ? `Write at least ${DEFAULT_REASON_MIN_LENGTH} characters.`
    : `Use no more than ${REASON_MAX_LENGTH} characters.`;
}

function useStatusMachine(
  undoingRef: { current: boolean },
  focusScopeId: string,
  onOk: (updated: AdminOfficer, undone: boolean) => void,
  onReasonError?: (message: string) => void,
) {
  const toast = useToast();
  const submitQueuedRef = useRef(false);

  async function submitStatusChange(
    previous: AdminResult<AdminOfficer> | null,
    data: FormData,
  ): Promise<AdminResult<AdminOfficer>> {
    let result: AdminResult<AdminOfficer>;
    try {
      result = await setOfficerActiveAction(previous, data);
    } catch {
      result = {
        ok: false,
        error: {
          code: "upstream_error",
          message: "The status change could not be confirmed. Check the roster before retrying.",
        },
      };
    }
    if (result.ok) {
      toast(result.mode === "sandbox" ? "Saved in test mode" : "Saved", {
        tone: "success",
      });
      const undone = undoingRef.current;
      undoingRef.current = false;
      onOk(result.data, undone);
      return result;
    }
    undoingRef.current = false;
    toast(result.error.message, { tone: "danger" });
    if (result.error.fieldErrors?.reason && onReasonError) {
      onReasonError(result.error.fieldErrors.reason);
      requestAnimationFrame(() => document.getElementById(`${focusScopeId}-reason`)?.focus());
    }
    if (!result.error.fieldErrors?.reason) {
      requestAnimationFrame(() =>
        document.getElementById(`${focusScopeId}-error-summary`)?.focus(),
      );
    }
    return result;
  }

  const [state, formAction, pending] = useActionState<AdminResult<AdminOfficer> | null, FormData>(
    submitStatusChange,
    null,
  );

  // Keep the trigger usable after React commits the completed action.
  useEffect(() => {
    if (!pending) submitQueuedRef.current = false;
  }, [pending]);

  return { state, formAction, pending, submitQueuedRef };
}

function StatusErrors({
  state,
  anchorId,
  hasReasonField = false,
}: {
  state: AdminResult<AdminOfficer> | null;
  anchorId: string;
  hasReasonField?: boolean;
}) {
  if (state?.ok !== false) return null;
  // The summary link and the field message must not share one id: a duplicate id
  // makes getElementById ambiguous and the link can target itself.
  const summaryId = `${anchorId}-error-summary`;
  const fieldErrors = Object.entries(state.error.fieldErrors ?? {});
  return (
    <div id={summaryId} tabIndex={-1}>
      {fieldErrors.length > 0 ? (
        <ErrorSummary
          errors={fieldErrors.map(([field, message], index) =>
            field === "reason" && hasReasonField
              ? { fieldId: `${anchorId}-reason`, label: "Reason", message }
              : { id: `${anchorId}-error-${index}`, label: field, message },
          )}
        />
      ) : (
        <p className="admin-kit-field__error" role="alert">
          {state.error.message}
        </p>
      )}
      {fieldErrors.map(([field, message], index) =>
        field === "reason" && hasReasonField ? null : (
          <span
            key={field}
            id={`${anchorId}-error-${index}`}
            tabIndex={-1}
            className="admin-kit-sr-only"
          >
            {message}
          </span>
        ),
      )}
    </div>
  );
}

/**
 * Detail-footer status controls. Undo and Restore submit immediately; marking
 * an active officer as former pushes the reason view (no second modal).
 */
export function OfficerStatusButtons({
  officer,
  lastChange,
  onStatusChange,
  onMarkFormer,
  onPendingChange,
}: {
  officer: AdminOfficer;
  lastChange: OfficerStatusChange | null;
  onStatusChange: (change: OfficerStatusChange | null, updated?: AdminOfficer) => void;
  onMarkFormer: () => void;
  onPendingChange?: (pending: boolean) => void;
}) {
  const undoingRef = useRef(false);
  const formId = `officer-status-${officer.id}-quick`;
  const undoAvailable =
    lastChange?.canUndo === true &&
    lastChange.officerId === officer.id &&
    officer.active === lastChange.active;
  const targetActive = undoAvailable ? !lastChange.active : !officer.active;

  const { state, formAction, pending, submitQueuedRef } = useStatusMachine(
    undoingRef,
    formId,
    (updated, undone) => {
      onStatusChange(
        undone ? null : { officerId: updated.id, active: updated.active, canUndo: true },
        updated,
      );
    },
  );

  useEffect(() => {
    onPendingChange?.(pending);
  }, [onPendingChange, pending]);

  function preventDuplicateSubmit(event: FormEvent<HTMLFormElement>) {
    if (pending || submitQueuedRef.current) {
      event.preventDefault();
      return;
    }
    submitQueuedRef.current = true;
  }

  if (undoAvailable) {
    // Undoing can go either way. A restore to active is harmless, but a quick
    // undo that marks an officer former would hide someone with a canned reason
    // the officer never wrote, so that direction always asks for the reason.
    if (targetActive) {
      return (
        <>
          <StatusErrors state={state} anchorId={formId} />
          <form id={formId} action={formAction} onSubmit={preventDuplicateSubmit} noValidate>
            <input type="hidden" name="id" value={officer.id} />
            <input type="hidden" name="expectedUpdatedAt" value={officer.updatedAt ?? ""} />
            <input type="hidden" name="active" value={String(targetActive)} />
            <input type="hidden" name="reason" value="" />
            <Button
              type="submit"
              variant="secondary"
              loading={pending}
              data-status-action="undo"
              onClick={() => {
                undoingRef.current = true;
              }}
            >
              Undo
            </Button>
          </form>
        </>
      );
    }
    return (
      <>
        <StatusErrors state={state} anchorId={formId} />
        <Button
          type="button"
          variant="secondary"
          data-status-action="mark-former"
          onClick={onMarkFormer}
          disabled={pending}
        >
          Mark as former officer
        </Button>
      </>
    );
  }

  if (!officer.active) {
    return (
      <>
        <StatusErrors state={state} anchorId={formId} />
        <form id={formId} action={formAction} onSubmit={preventDuplicateSubmit} noValidate>
          <input type="hidden" name="id" value={officer.id} />
          <input type="hidden" name="expectedUpdatedAt" value={officer.updatedAt ?? ""} />
          <input type="hidden" name="active" value="true" />
          <input type="hidden" name="reason" value="" />
          <Button type="submit" variant="secondary" loading={pending} data-status-action="restore">
            Restore as active
          </Button>
        </form>
      </>
    );
  }

  return (
    <>
      <StatusErrors state={state} anchorId={formId} />
      <Button
        type="button"
        variant="secondary"
        data-status-action="mark-former"
        onClick={onMarkFormer}
        disabled={pending}
      >
        Mark as former officer
      </Button>
    </>
  );
}

/**
 * The "Mark as former officer?" view body. Rendered inside the single detail
 * DialogStack view; the view footer carries Cancel/confirm. The reason draft
 * is lifted so Back keeps what was typed.
 */
export function OfficerStatusReasonForm({
  officer,
  reason,
  onReasonChange,
  onSubmitted,
  onPendingChange,
  formId,
}: {
  officer: AdminOfficer;
  reason: string;
  onReasonChange: (reason: string) => void;
  onSubmitted: (updated: AdminOfficer) => void;
  onPendingChange?: (pending: boolean) => void;
  formId: string;
}) {
  const undoingRef = useRef(false);
  const reasonId = `${formId}-reason`;
  const [localError, setLocalError] = useState<string | undefined>();
  const { state, formAction, pending, submitQueuedRef } = useStatusMachine(
    undoingRef,
    formId,
    (updated) => {
      setLocalError(undefined);
      onSubmitted(updated);
    },
    setLocalError,
  );
  useEffect(() => {
    onPendingChange?.(pending);
  }, [onPendingChange, pending]);

  function preventDuplicateSubmit(event: FormEvent<HTMLFormElement>) {
    if (pending || submitQueuedRef.current) {
      event.preventDefault();
      return;
    }
    if (!isReasonValid(reason)) {
      event.preventDefault();
      setLocalError(reasonLengthError(reason));
      requestAnimationFrame(() => document.getElementById(reasonId)?.focus());
      return;
    }
    submitQueuedRef.current = true;
  }

  const fieldError =
    localError ??
    (state?.ok === false && state.error.fieldErrors?.reason
      ? state.error.fieldErrors.reason
      : undefined);

  return (
    <>
      <p className="admin-officers-status-lede">
        {officer.name} will be marked as a former officer. They’ll be hidden from new attendance
        lists. Their history stays. You can restore this profile as active later.
      </p>
      <StatusErrors state={state} anchorId={formId} hasReasonField />
      <form id={formId} action={formAction} onSubmit={preventDuplicateSubmit} noValidate>
        <input type="hidden" name="id" value={officer.id} />
        <input type="hidden" name="expectedUpdatedAt" value={officer.updatedAt ?? ""} />
        <input type="hidden" name="active" value="false" />
        <input type="hidden" name="reason" value={reason} />
        <TextareaField
          id={reasonId}
          label="Reason"
          helpId="officers.former"
          hint="Saved in history with your name."
          value={reason}
          onChange={(event) => {
            setLocalError(undefined);
            onReasonChange(event.currentTarget.value);
          }}
          required
          disabled={pending}
          error={fieldError}
          rows={3}
        />
      </form>
    </>
  );
}
