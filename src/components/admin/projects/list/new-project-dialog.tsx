"use client";

import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createProjectAction } from "@/server/admin/actions/projects";
import {
  Button,
  Dialog,
  ErrorSummary,
  RadioGroupField,
  TextareaField,
  TextField,
  useUnsavedChangesGuard,
  useToast,
  type ErrorSummaryItem,
} from "@/components/admin/ui";
import { previewSlug, validateNewProject } from "./projects-helpers";
import { discardConfirmationView } from "@/components/admin/ui/form-actions";

const FIELD_IDS = {
  name: "new-project-name",
  slug: "new-project-slug",
  status: "new-project-status",
  summary: "new-project-summary",
  summaryBox: "new-project-summary-box",
} as const;

function serverFieldId(field: string): string {
  if (field === "name") return FIELD_IDS.name;
  if (field === "slug") return FIELD_IDS.slug;
  if (field === "status") return FIELD_IDS.status;
  if (field === "summary") return FIELD_IDS.summary;
  return FIELD_IDS.summaryBox;
}

export function NewProjectDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean, reset?: boolean) => void;
}) {
  const router = useRouter();
  const notify = useToast();
  const [state, formAction, pending] = useActionState(createProjectAction, null);
  const submitting = useRef(false);
  useEffect(() => {
    if (!pending && !state?.ok) submitting.current = false;
  }, [pending, state]);
  const [name, setName] = useState("");
  const [status, setStatus] = useState("");
  const [summary, setSummary] = useState("");
  const [slugCustom, setSlugCustom] = useState(false);
  const [customSlug, setCustomSlug] = useState("");
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});
  const [validationAttempt, setValidationAttempt] = useState(0);
  const editingField = useRef<HTMLElement | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const dirty = name !== "" || status !== "" || summary !== "" || slugCustom;
  useUnsavedChangesGuard(open && dirty && !state?.ok);
  const busy = pending || state?.ok === true;

  const slug = slugCustom ? customSlug.trim() : previewSlug(name);

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen && busy) return;
      if (!nextOpen && discardOpen) {
        setDiscardOpen(false);
        return;
      }
      if (!nextOpen && dirty) {
        setDiscardOpen(true);
        return;
      }
      onOpenChange(nextOpen);
    },
    [onOpenChange, busy, discardOpen, dirty],
  );
  const discard = discardConfirmationView(
    () => setDiscardOpen(false),
    () => onOpenChange(false, true),
  );

  function revalidateField(field: keyof ReturnType<typeof validateNewProject>, value: string) {
    if (!clientErrors[field]) return;
    editingField.current = document.activeElement as HTMLElement | null;
    const nextErrors = validateNewProject({
      name,
      status,
      summary,
      slug: customSlug,
      slugCustom,
      [field]: value,
    });
    setClientErrors((current) => {
      const next = { ...current };
      if (nextErrors[field]) next[field] = nextErrors[field];
      else delete next[field];
      return next;
    });
  }

  useEffect(() => {
    // The shared summary focuses when its error count changes. Keep corrections in the field.
    editingField.current?.focus({ preventScroll: true });
    editingField.current = null;
  }, [clientErrors]);

  const serverErrors: Record<string, string> =
    !pending && state && !state.ok
      ? (() => {
          const fieldErrors = state.error.fieldErrors ?? {};
          return Object.keys(fieldErrors).length > 0 ? fieldErrors : { form: state.error.message };
        })()
      : {};
  const errors = { ...serverErrors, ...clientErrors };
  // A form-level failure (for example the write throttle) belongs to the
  // dialog, not to the summary box: blaming a field the officer never touched
  // sends them looking in the wrong place.
  const items: ErrorSummaryItem[] = Object.entries(errors).map(([field, message]) => ({
    fieldId:
      field === "slug" && (!slugCustom || !name.trim()) ? FIELD_IDS.name : serverFieldId(field),
    message,
  }));
  const errorKey = `${validationAttempt}:${JSON.stringify(serverErrors)}`;

  useEffect(() => {
    if (!state || !state.ok) return;
    notify(state.mode === "sandbox" ? "Project created in test mode" : "Project created", {
      tone: "success",
    });
    onOpenChange(false, true);
    router.push(`/admin/projects/${encodeURIComponent(state.data.slug)}/edit`);
  }, [state, notify, router, onOpenChange]);

  const focusSummary = useCallback((node: HTMLDivElement | null) => {
    node?.focus();
  }, []);

  return (
    <Dialog
      open={open}
      onOpenChange={handleOpenChange}
      title={discardOpen ? discard.title : "New project"}
      initialFocus={discardOpen ? "cancel" : "title"}
      focusView={discardOpen ? "discard" : "form"}
      size="md"
      footer={
        discardOpen ? (
          discard.footer
        ) : (
          <>
            <Button
              variant="secondary"
              type="button"
              disabled={busy}
              onClick={() => handleOpenChange(false)}
            >
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="new-project-form" loading={busy}>
              Create project
            </Button>
          </>
        )
      }
    >
      {discardOpen ? discard.body : null}
      <div hidden={discardOpen}>
        {items.length > 0 ? (
          <div
            key={errorKey}
            id={FIELD_IDS.summaryBox}
            ref={focusSummary}
            tabIndex={-1}
            className="admin-projects-error-anchor"
          >
            <ErrorSummary errors={items} title="There is a problem" />
          </div>
        ) : null}
        <form
          id="new-project-form"
          className="admin-projects-new-form"
          action={formAction}
          aria-busy={busy || undefined}
          noValidate
          onSubmit={(event) => {
            if (busy || submitting.current || discardOpen) {
              event.preventDefault();
              return;
            }
            const failures = validateNewProject({
              name,
              status,
              summary,
              slug: customSlug,
              slugCustom,
            });
            if (Object.keys(failures).length > 0) {
              event.preventDefault();
              if (failures.slug && !slugCustom) setSlugCustom(true);
              setClientErrors(failures);
              setValidationAttempt((current) => current + 1);
            } else {
              submitting.current = true;
              setClientErrors({});
            }
          }}
        >
          <TextField
            id={FIELD_IDS.name}
            disabled={busy}
            name="name"
            label="Project name"
            helpId="projects.new-name"
            required
            maxLength={120}
            value={name}
            onChange={(event) => {
              setName(event.currentTarget.value);
              revalidateField("name", event.currentTarget.value);
            }}
            error={errors.name}
          />
          {name.trim() ? (
            <div className="admin-projects-slug">
              <div className="admin-projects-slug__row">
                <p className="admin-projects-slug__preview" aria-live="polite">
                  Web address: <span>/projects/{slug}</span>
                </p>
                {!slugCustom ? (
                  <Button
                    variant="ghost"
                    type="button"
                    className="admin-projects-slug__change"
                    disabled={busy}
                    onClick={() => {
                      setCustomSlug(previewSlug(name));
                      setSlugCustom(true);
                    }}
                  >
                    Change
                  </Button>
                ) : null}
              </div>
              {slugCustom ? (
                <TextField
                  id={FIELD_IDS.slug}
                  disabled={busy}
                  name="slug"
                  label="Web address"
                  helpId="projects.new-slug"
                  required
                  maxLength={60}
                  value={customSlug}
                  onChange={(event) => {
                    setCustomSlug(event.currentTarget.value);
                    revalidateField("slug", event.currentTarget.value);
                  }}
                  error={errors.slug}
                />
              ) : null}
            </div>
          ) : null}
          <RadioGroupField
            id={FIELD_IDS.status}
            disabled={busy}
            name="status"
            label="Status"
            helpId="projects.new-status"
            required
            value={status}
            onChange={(event) => {
              setStatus(event.currentTarget.value);
              revalidateField("status", event.currentTarget.value);
            }}
            error={errors.status}
            options={[
              { value: "Proposed", label: "Proposed" },
              { value: "Ongoing", label: "Ongoing" },
              { value: "Completed", label: "Completed" },
            ]}
          />
          <TextareaField
            id={FIELD_IDS.summary}
            disabled={busy}
            name="summary"
            label="Short summary"
            helpId="projects.new-summary"
            maxLength={280}
            value={summary}
            onChange={(event) => {
              setSummary(event.currentTarget.value);
              revalidateField("summary", event.currentTarget.value);
            }}
            error={errors.summary}
          />
          {/* New projects always start unpublished: visibility is earned in the
            editor, never granted by accident at creation. */}
          <input type="hidden" name="published" value="false" />
        </form>
      </div>
    </Dialog>
  );
}

export function NewProjectLauncher() {
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState(0);
  const handleOpenChange = useCallback((nextOpen: boolean, reset = false) => {
    if (reset) setSession((current) => current + 1);
    setOpen(nextOpen);
  }, []);
  return (
    <>
      <Button
        variant="primary"
        type="button"
        onClick={() => setOpen(true)}
        data-tour="projects-new"
      >
        New project
      </Button>
      <NewProjectDialog key={session} open={open} onOpenChange={handleOpenChange} />
    </>
  );
}
