"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { AdminOfficer } from "@/domain/admin-data";
import { ErrorSummary, SelectField, TextField, useToast } from "@/components/admin/ui";
import { createOfficerAction, updateOfficerAction } from "@/server/admin/actions/officers";
import type { AdminResult } from "@/server/admin/result";

type OfficerAction = typeof createOfficerAction;

/** Stack owns discard confirmation; keep its footer free of a second Dialog. */
export function OfficerFormActions({
  dirty,
  saving,
  secondary,
  children,
}: {
  dirty: boolean;
  saving: boolean;
  secondary: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className={`admin-kit-form-actions${dirty ? " is-dirty" : ""}`}
      data-dirty={dirty ? "true" : undefined}
      aria-busy={saving || undefined}
    >
      {dirty ? (
        <p className="admin-kit-form-actions__status" role="status">
          Unsaved changes
        </p>
      ) : null}
      <div className="admin-kit-form-actions__buttons">
        {secondary}
        <fieldset
          className="admin-kit-form-actions__submit-contents"
          aria-label="Form submit actions"
          disabled={saving}
        >
          {children}
        </fieldset>
      </div>
    </div>
  );
}
const FIELD_LABELS: Record<string, string> = {
  name: "Full name",
  position: "Position",
  committee: "Committee",
  email: "Email",
  officeHours: "Office hours",
};

function fieldId(field: string, committeeIsNew: boolean): string | undefined {
  if (field === "name") return "officer-name";
  if (field === "position") return "officer-position";
  if (field === "committee") return committeeIsNew ? "officer-new-committee" : "officer-committee";
  if (field === "email") return "officer-email";
  if (field === "officeHours") return "officer-office-hours";
  return undefined;
}

export function OfficerEditorForm({
  officer,
  committees,
  positions,
  onDirtyChange,
  onPendingChange,
  onClose,
  onSaved,
}: {
  officer: AdminOfficer | null;
  committees: readonly string[];
  positions: readonly string[];
  onDirtyChange: (dirty: boolean) => void;
  onPendingChange: (pending: boolean) => void;
  onClose: () => void;
  onSaved?: (officer: AdminOfficer) => void;
}) {
  const action: OfficerAction = officer ? updateOfficerAction : createOfficerAction;
  const [state, formAction, pending] = useActionState<AdminResult<AdminOfficer> | null, FormData>(
    action,
    null,
  );
  const submitQueuedRef = useRef(false);
  const handledStateRef = useRef<AdminResult<AdminOfficer> | null>(null);
  const focusFrameRef = useRef<number | null>(null);
  const [name, setName] = useState(officer?.name ?? "");
  const [position, setPosition] = useState(officer?.position ?? "");
  const [committeeChoice, setCommitteeChoice] = useState(officer?.committee ?? "");
  const [newCommittee, setNewCommittee] = useState("");
  const [email, setEmail] = useState(officer?.email ?? "");
  const [officeHours, setOfficeHours] = useState(officer?.officeHours ?? "");
  const toast = useToast();
  const committeeIsNew = committeeChoice === "__new__";
  const fieldErrors = state?.ok === false ? (state.error.fieldErrors ?? {}) : {};
  const errors = Object.entries(fieldErrors).map(([field, message]) => {
    const id = fieldId(field, committeeIsNew);
    return id
      ? {
          fieldId: id,
          label: FIELD_LABELS[field] ?? "Officer details",
          message,
        }
      : { id: "officer-form-summary", message };
  });

  useEffect(() => {
    if (committeeIsNew) document.getElementById("officer-new-committee")?.focus();
  }, [committeeIsNew]);

  useEffect(() => {
    if (!pending) submitQueuedRef.current = false;
    onPendingChange(pending);
  }, [onPendingChange, pending]);

  useEffect(() => {
    if (!state || handledStateRef.current === state) return;
    handledStateRef.current = state;
    if (state.ok) {
      toast(state.mode === "sandbox" ? "Saved in test mode" : "Saved", {
        tone: "success",
      });
      onDirtyChange(false);
      onSaved?.(state.data);
      onClose();
      return;
    }
    const hasFieldErrors = Object.keys(state.error.fieldErrors ?? {}).length > 0;
    if (!hasFieldErrors) toast(state.error.message, { tone: "danger" });
  }, [committeeIsNew, onClose, onDirtyChange, onSaved, state, toast]);

  useEffect(() => {
    if (!state || state.ok) return;
    const firstField = Object.keys(state.error.fieldErrors ?? {})[0];
    const id = firstField ? fieldId(firstField, committeeIsNew) : "officer-form-summary";
    if (id)
      focusFrameRef.current = requestAnimationFrame(() => {
        focusFrameRef.current = null;
        document.getElementById(id)?.focus({ preventScroll: true });
        if (firstField)
          document.getElementById("officer-form-summary")?.scrollIntoView({ block: "start" });
      });
    return () => {
      if (focusFrameRef.current !== null) cancelAnimationFrame(focusFrameRef.current);
      focusFrameRef.current = null;
    };
  }, [committeeIsNew, state]);

  function preventDuplicateSubmit(event: FormEvent<HTMLFormElement>) {
    if (pending || submitQueuedRef.current) {
      event.preventDefault();
      return;
    }
    submitQueuedRef.current = true;
    onPendingChange(true);
  }

  return (
    <form
      id="officer-editor-form"
      action={formAction}
      noValidate
      onSubmit={preventDuplicateSubmit}
      onChange={() => onDirtyChange(true)}
      aria-busy={pending || undefined}
    >
      {officer ? <input type="hidden" name="id" value={officer.id} /> : null}
      <div id="officer-form-summary" tabIndex={-1}>
        <ErrorSummary
          title={state?.ok === false ? state.error.message : undefined}
          errors={
            errors.length > 0
              ? errors
              : state?.ok === false
                ? [{ id: "officer-form-summary", message: state.error.message }]
                : []
          }
        />
      </div>
      <div className="admin-officers-form-grid">
        <TextField
          id="officer-name"
          label="Full name"
          helpId="officers.name"
          name="name"
          value={name}
          onChange={(event) => setName(event.currentTarget.value)}
          required
          maxLength={80}
          minLength={2}
          autoComplete="name"
          error={fieldErrors.name}
          disabled={pending}
        />
        <TextField
          id="officer-position"
          label="Position"
          helpId="officers.position"
          name="position"
          value={position}
          onChange={(event) => setPosition(event.currentTarget.value)}
          required
          maxLength={80}
          minLength={2}
          list="officer-position-options"
          error={fieldErrors.position}
          disabled={pending}
        />
        <datalist className="admin-officers-datalist" id="officer-position-options">
          {positions.map((position) => (
            <option key={position} value={position} />
          ))}
        </datalist>
        <SelectField
          id="officer-committee"
          label="Committee (optional)"
          helpId="officers.committee"
          value={committeeChoice}
          error={committeeIsNew ? undefined : fieldErrors.committee}
          onChange={(event) => setCommitteeChoice(event.currentTarget.value)}
          disabled={pending}
        >
          <option value="">No committee</option>
          {committees.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
          <option value="__new__">New committee…</option>
        </SelectField>
        {committeeIsNew ? (
          <TextField
            id="officer-new-committee"
            label="New committee name"
            helpId="officers.committee"
            value={newCommittee}
            required
            minLength={2}
            maxLength={120}
            onChange={(event) => setNewCommittee(event.currentTarget.value)}
            error={fieldErrors.committee}
            disabled={pending}
          />
        ) : null}
        <input
          type="hidden"
          name="committee"
          value={committeeIsNew ? newCommittee : committeeChoice}
        />
        <TextField
          id="officer-email"
          label="Email"
          helpId="officers.email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          maxLength={254}
          value={email}
          onChange={(event) => setEmail(event.currentTarget.value)}
          error={fieldErrors.email}
          disabled={pending}
        />
        <TextField
          id="officer-office-hours"
          label="Office hours"
          helpId="officers.hours"
          name="officeHours"
          maxLength={80}
          value={officeHours}
          onChange={(event) => setOfficeHours(event.currentTarget.value)}
          error={fieldErrors.officeHours}
          disabled={pending}
        />
      </div>
    </form>
  );
}
