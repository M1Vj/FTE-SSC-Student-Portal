"use client";

import { useState, type ReactNode } from "react";
import { Button } from "./buttons";
import { useUnsavedChangesGuard } from "./guarded-link";
import { Dialog, useDialogSubview } from "./dialogs";

export type FormActionsProps = {
  dirty?: boolean;
  isDirty?: boolean;
  saving?: boolean;
  busy?: boolean;
  disabled?: boolean;
  cancelLabel?: string;
  primaryLabel?: string;
  submitLabel?: string;
  secondary?: ReactNode;
  onCancel?: () => void;
  children?: ReactNode;
};

export function discardConfirmationView(onStay: () => void, onDiscard: () => void) {
  return {
    title: "Discard unsaved changes?",
    body: <p>Choose Stay to keep editing, or Discard to close this form.</p>,
    footer: (
      <>
        <Button type="button" variant="secondary" data-dialog-cancel="" onClick={onStay}>
          Stay
        </Button>
        <Button type="button" variant="danger" onClick={onDiscard}>
          Discard
        </Button>
      </>
    ),
  };
}

export function FormActions({
  dirty,
  isDirty,
  saving,
  busy,
  disabled = false,
  cancelLabel = "Cancel",
  primaryLabel,
  submitLabel,
  secondary,
  onCancel,
  children,
}: FormActionsProps) {
  const hasUnsavedChanges = dirty ?? isDirty ?? false;
  const isSaving = saving ?? busy ?? false;
  const resolvedPrimaryLabel = primaryLabel ?? submitLabel ?? "Save changes";
  useUnsavedChangesGuard(hasUnsavedChanges);
  const [discardOpen, setDiscardOpen] = useState(false);
  const dialogView = useDialogSubview();
  const cancel = () => {
    if (!onCancel) return;
    if (hasUnsavedChanges && dialogView)
      dialogView.show(
        discardConfirmationView(dialogView.back, () => {
          dialogView.back();
          onCancel();
        }),
      );
    else if (hasUnsavedChanges) setDiscardOpen(true);
    else onCancel();
  };

  return (
    <>
      <div
        className={`admin-kit-form-actions${hasUnsavedChanges ? " is-dirty" : ""}`}
        data-dirty={hasUnsavedChanges ? "true" : undefined}
        aria-busy={isSaving ? "true" : undefined}
      >
        {hasUnsavedChanges ? (
          <p className="admin-kit-form-actions__status" role="status">
            Unsaved changes
          </p>
        ) : null}
        <div className="admin-kit-form-actions__buttons">
          {secondary}
          {onCancel ? (
            <Button
              type="button"
              variant="secondary"
              data-dialog-cancel=""
              onClick={cancel}
              disabled={isSaving}
            >
              {cancelLabel}
            </Button>
          ) : null}
          {children != null ? (
            <div
              className="admin-kit-form-actions__submit-contents"
              role="group"
              aria-label="Form submit actions"
              inert={isSaving || disabled || undefined}
            >
              {children}
            </div>
          ) : (
            <Button type="submit" variant="primary" loading={isSaving} disabled={disabled}>
              {resolvedPrimaryLabel}
            </Button>
          )}
        </div>
      </div>
      <Dialog
        open={discardOpen}
        onOpenChange={setDiscardOpen}
        title="Discard unsaved changes?"
        initialFocus="cancel"
        description="Your changes will be lost if you discard them."
        footer={
          <div className="admin-kit-form-actions__buttons">
            <Button
              type="button"
              variant="secondary"
              data-dialog-cancel=""
              onClick={() => setDiscardOpen(false)}
            >
              Stay
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => {
                setDiscardOpen(false);
                onCancel?.();
              }}
            >
              Discard
            </Button>
          </div>
        }
      >
        <p>Choose Stay to keep editing, or Discard to close this form.</p>
      </Dialog>
    </>
  );
}
