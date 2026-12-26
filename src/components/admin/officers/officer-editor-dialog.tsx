"use client";

import { useState } from "react";
import type { AdminOfficer } from "@/domain/admin-data";
import {
  Button,
  DialogStack,
  useDialogStack,
  useUnsavedChangesGuard,
  type DialogStackView,
} from "@/components/admin/ui";
import { OfficerEditorForm, OfficerFormActions } from "./officer-editor-form";

export function OfficerEditorDialog({
  officer = null,
  committees,
  positions,
  expectedTermId = "",
}: {
  officer?: AdminOfficer | null;
  committees: readonly string[];
  positions: readonly string[];
  expectedTermId?: string;
}) {
  const stack = useDialogStack();
  const [open, setOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);
  const [needsReview, setNeedsReview] = useState(false);
  useUnsavedChangesGuard(open && dirty);
  const title = officer ? "Edit " + officer.name : "Add officer";

  function close() {
    if (pending) return;
    setDirty(false);
    setOpen(false);
    stack.reset();
  }
  function requestClose() {
    if (pending) return;
    if (stack.current?.id === "discard") {
      stack.pop();
      return;
    }
    if (dirty)
      stack.push({
        id: "discard",
        title: "Discard unsaved changes?",
        body: null,
      });
    else close();
  }
  function view(id: string): DialogStackView {
    return id === "discard"
      ? {
          id,
          title: "Discard unsaved changes?",
          body: "The officer details you changed will be lost.",
          footer: (
            <div className="admin-kit-form-actions__buttons">
              <Button
                type="button"
                variant="secondary"
                data-dialog-cancel=""
                onClick={() => stack.pop()}
              >
                Keep editing
              </Button>
              <Button type="button" variant="danger" onClick={close}>
                Discard changes
              </Button>
            </div>
          ),
        }
      : {
          id: "create",
          title,
          help: "officers.editor",
          body: (
            <OfficerEditorForm
              officer={officer}
              committees={committees}
              positions={positions}
              expectedTermId={expectedTermId}
              onDirtyChange={setDirty}
              onPendingChange={setPending}
              onReviewChange={setNeedsReview}
              onClose={() => {
                setDirty(false);
                setPending(false);
                setOpen(false);
                stack.reset();
              }}
            />
          ),
          footer: (
            <OfficerFormActions
              dirty={dirty}
              saving={pending}
              secondary={
                <Button
                  type="button"
                  variant="secondary"
                  data-dialog-cancel=""
                  disabled={pending}
                  onClick={requestClose}
                >
                  Cancel
                </Button>
              }
            >
              <Button
                type="submit"
                form="officer-editor-form"
                variant="primary"
                loading={pending}
                disabled={needsReview}
                aria-label={title}
              >
                {officer ? "Save changes" : "Add officer"}
              </Button>
            </OfficerFormActions>
          ),
        };
  }
  const views = stack.stack.map((item) => view(item.id));
  return (
    <div className="admin-officers-editor-dialog">
      <Button
        type="button"
        variant={officer ? "secondary" : "primary"}
        onClick={() => {
          setDirty(false);
          setPending(false);
          setNeedsReview(false);
          stack.reset({ id: "create", title, body: null });
          setOpen(true);
        }}
      >
        {officer ? "Edit" : "Add officer"}
      </Button>
      <DialogStack
        open={open}
        onOpenChange={(next) => {
          if (!next) requestClose();
        }}
        stack={{
          ...stack,
          stack: views,
          current: views.at(-1) ?? null,
          pop: () => {
            if (!pending) stack.pop();
          },
        }}
        size="md"
        initialFocus={stack.current?.id === "discard" ? "cancel" : "title"}
      />
    </div>
  );
}
