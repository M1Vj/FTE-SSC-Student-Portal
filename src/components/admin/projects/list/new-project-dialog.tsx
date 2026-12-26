"use client";

import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createProjectAction } from "@/server/admin/actions/projects";
import type { AdminResult } from "@/server/admin/result";
import type { AdminProject } from "@/domain/admin-data";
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

type ProjectTerm = { id: string; label: string };

export function NewProjectDialog({
  open,
  onOpenChange,
  term,
}: {
  open: boolean;
  onOpenChange: (open: boolean, reset?: boolean) => void;
  term?: ProjectTerm;
}) {
  const router = useRouter();
  const notify = useToast();
  const [reviewedTerm] = useState(term);
  const creationKey = useRef<string | null>(null);
  // Keep only the pending UUID in this tab. Never persist project contents.
  const pendingKey = `admin:project-create:${reviewedTerm?.id}`;
  function forgetAttempt() {
    try {
      window.sessionStorage.removeItem(pendingKey);
    } catch {
      // The in-memory key still protects retries if storage is disabled.
    }
  }
  const [state, formAction, pending] = useActionState(
    async (
      previous: AdminResult<AdminProject> | null,
      data: FormData,
    ): Promise<AdminResult<AdminProject>> => {
      try {
        creationKey.current ??= window.sessionStorage.getItem(pendingKey) || crypto.randomUUID();
        window.sessionStorage.setItem(pendingKey, creationKey.current);
      } catch {
        creationKey.current ??= crypto.randomUUID();
      }
      data.set("creationKey", creationKey.current);
      try {
        const result = await createProjectAction(previous, data);
        if (result.ok || result.error.mutationApplied) forgetAttempt();
        return result;
      } catch (error) {
        if (
          error &&
          typeof error === "object" &&
          "digest" in error &&
          String(error.digest).startsWith("NEXT_REDIRECT")
        )
          throw error;
        return {
          ok: false,
          error: {
            code: "upstream_error",
            message:
              "We couldn’t confirm whether the project was created. Retry here with the same details to check before creating another draft.",
          },
        };
      }
    },
    null,
  );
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
  const saved = state?.ok === false && state.error.mutationApplied;
  const dirty = !saved && (name !== "" || status !== "" || summary !== "" || slugCustom);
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
    () => {
      if (state) forgetAttempt();
      onOpenChange(false, true);
    },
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
        saved ? (
          <Button
            type="button"
            variant="primary"
            onClick={() => {
              onOpenChange(false, true);
              router.refresh();
            }}
          >
            Reload Projects
          </Button>
        ) : discardOpen ? (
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
            if (busy || submitting.current || discardOpen || saved) {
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
          {reviewedTerm && (
            <>
              <p className="adm-t-body">{reviewedTerm.label}</p>
              <input type="hidden" name="expectedTermId" value={reviewedTerm.id} />
            </>
          )}
          <TextField
            id={FIELD_IDS.name}
            disabled={busy || saved}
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
                    disabled={busy || saved}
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
                  disabled={busy || saved}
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
            disabled={busy || saved}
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
            disabled={busy || saved}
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

export function NewProjectLauncher({ term }: { term: ProjectTerm }) {
  const [open, setOpen] = useState(false);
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
      {open && <NewProjectDialog open={open} term={term} onOpenChange={setOpen} />}
    </>
  );
}
