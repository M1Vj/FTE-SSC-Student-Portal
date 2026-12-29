"use client";
import { useAdminIdentity } from "../ui/admin-identity";
import { useCreationAttempt } from "../creation-attempt";
import { useOptionSettings } from "@/components/admin/settings/lists-context";
import { optionList } from "@/domain/site-settings";

const uploadsSupported = false;

import {
  startTransition,
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
} from "react";
import type { AdminRecord } from "@/domain/admin-data";
import {
  checkRecordCreationAction,
  createRecordAction,
  updateRecordAction,
} from "@/server/admin/actions/records";
import type { AdminResult } from "@/server/admin/result";
import {
  Button,
  CheckboxField,
  DateField,
  DialogStack,
  ErrorSummary,
  FileField,
  SelectField,
  TextField,
  useToast,
  useDialogStack,
  useUnsavedChangesGuard,
} from "@/components/admin/ui";
import {
  recordFormErrorItems,
  runRecordWrite,
  validateRecordForm,
  validateRecordFile,
} from "./records-helpers";

type SaveResult = AdminResult<AdminRecord | null> & {
  checkRequired?: boolean;
  checked?: FormData;
  cleared?: boolean;
};

export function RecordFormDialog(props: ComponentProps<typeof RecordForm>) {
  // A change of officer must also reset any in-flight check and reviewed result.
  const { accountId } = useAdminIdentity();
  return <RecordForm key={accountId} {...props} />;
}

function RecordForm({
  open,
  onOpenChange,
  record,
  term,
  today,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  record: AdminRecord | null;
  term?: { id: string; label: string };
  types: readonly string[];
  today: string;
  onSaved: () => void;
}) {
  const optionSettings = useOptionSettings();
  const options = useMemo(
    () => optionList(optionSettings, "documentTypes", record?.type),
    [optionSettings, record?.type],
  );
  const types = options.map((option) => option.value);
  // A fresh dialog key starts each draft. A background refresh must not retarget it.
  const [openedTerm] = useState(term);
  const attempt = useCreationAttempt("record", open && !record);
  const restored = attempt.restored;
  const reviewedTerm =
    restored && restored.termId !== openedTerm?.id
      ? { id: restored.termId, label: `Original term ${restored.termId}` }
      : openedTerm;
  const termChanged = reviewedTerm?.id !== term?.id;
  // Freeze only a draft actually sent for creation. Restored checks are
  // editable guesses until the server verifies the original submission.
  const submitted = useRef<FormData | null>(null);
  const submitBusyRef = useRef(false);
  const reviewContext = useRef({ termId: term?.id, generation: 0 });
  if (reviewContext.current.termId !== term?.id) {
    reviewContext.current = {
      termId: term?.id,
      generation: reviewContext.current.generation + 1,
    };
  }
  const contextGeneration = reviewContext.current.generation;
  const [reviewed, setReviewed] = useState({ generation: contextGeneration, checked: false });
  const reviewedForContext = reviewed.generation === contextGeneration && reviewed.checked;
  const [dismissedResult, setDismissedResult] = useState<SaveResult | null>(null);
  // Switching to another term and back increments reviewContext as a new review,
  // while a same-term background prop refresh keeps the mounted review active.
  // Unmounting (including on an officer switch) invalidates pending replies via
  // lifecycle.current.active.
  const lifecycle = useRef({ active: true });
  useEffect(() => {
    const state = lifecycle.current;
    // Strict Mode runs setup again after its development-only cleanup.
    state.active = true;
    return () => {
      state.active = false;
    };
  }, []);
  const [result, formAction, pending] = useActionState(
    async (previous: SaveResult | null, formData: FormData | "clear"): Promise<SaveResult> => {
      const version = contextGeneration;
      function staleReply(): SaveResult {
        return {
          ok: false,
          checkRequired: Boolean(submitted.current),
          error: {
            code: "conflict",
            message:
              "Your save reply arrived after this form changed. Your draft is kept. Check the original save before trying again.",
          },
        };
      }
      if (formData === "clear") {
        // Recheck the reviewed snapshot, never a fresh form or a new creation key.
        const checked = previous?.checked;
        if (
          !restored ||
          !checked ||
          termChanged ||
          checked.get("creationKey") !== restored.key ||
          checked.get("expectedTermId") !== restored.termId
        )
          return {
            ok: false,
            error: { code: "conflict", message: "Review the original record and term again." },
          };
        const check = await runRecordWrite(() => checkRecordCreationAction(checked));
        if (!lifecycle.current.active || version !== reviewContext.current.generation)
          return staleReply();
        if (!check.ok) return check;
        attempt.resolve(restored.key);
        return { ...check, cleared: check.data === null };
      }
      if (record) return runRecordWrite(() => updateRecordAction(null, formData));
      const recovering = Boolean(submitted.current || restored);
      const checkOnly = Boolean(restored) || (recovering && (!previous?.ok || termChanged));
      const original = submitted.current ?? formData;
      const key = restored?.key ?? submitted.current?.get("creationKey") ?? crypto.randomUUID();
      if (typeof key !== "string" || !reviewedTerm || !attempt.ready)
        return {
          ok: false,
          error: { code: "invalid_input", message: "Reload Records and check the term." },
        };
      original.set("creationKey", key);
      original.set("expectedTermId", reviewedTerm.id);
      if (!checkOnly) {
        attempt.remember({ key, termId: reviewedTerm.id });
        submitted.current = original;
      }
      const outcome = await runRecordWrite(() =>
        checkOnly ? checkRecordCreationAction(original) : createRecordAction(null, original),
      );
      if (!lifecycle.current.active || version !== reviewContext.current.generation)
        return staleReply();
      if (!outcome.ok && (recovering || outcome.error.code === "upstream_error")) {
        return {
          ok: false,
          checkRequired: Boolean(submitted.current),
          error:
            outcome.error.code === "upstream_error"
              ? {
                  code: "upstream_error",
                  message:
                    "We could not confirm the save. Your draft is kept. Check the save before trying again.",
                }
              : !checkOnly
                ? {
                    code: outcome.error.code,
                    message:
                      "The retry did not confirm the original save. Check the save before trying again.",
                  }
                : outcome.error,
        };
      }
      if (restored && outcome.ok && outcome.data === null) return { ...outcome, checked: original };
      if (!outcome.ok || outcome.data) {
        attempt.resolve(key);
        submitted.current = null;
      }
      return outcome;
    },
    null,
  );
  const noMatch = result?.ok && result.data === null && !result.cleared;
  const retryReady = noMatch && !termChanged && !restored;
  const checkFrozenDraft = result?.checkRequired || (noMatch && termChanged && !restored);
  const saved = result?.ok && result.data !== null;
  const locked =
    !attempt.ready || pending || saved || result?.cleared || retryReady || checkFrozenDraft;
  const handledResultRef = useRef<SaveResult | null>(null);
  const reviewStatusRef = useRef<HTMLParagraphElement | null>(null);
  const notify = useToast();
  const initial = useMemo(
    () => ({
      title: record?.title ?? "",
      type:
        record?.type ??
        (options.some((option) => option.value === "Minutes")
          ? "Minutes"
          : (options[0]?.value ?? "")),
      docDate: record?.docDate ?? today,
    }),
    [record, today, options],
  );
  const [title, setTitle] = useState(initial.title);
  const [type, setType] = useState(initial.type);
  const [docDate, setDocDate] = useState(initial.docDate);
  const [attachmentName, setAttachmentName] = useState("");
  const [fileError, setFileError] = useState("");
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});
  const canReview = restored && !termChanged && result?.checked && result !== dismissedResult;
  const stack = useDialogStack({ id: "form", title: "Add record", body: null });
  const activeServerError =
    result && !result.ok && result !== dismissedResult && !pending ? result.error : null;
  const serverErrors = activeServerError?.fieldErrors;
  const fieldErrors: Record<string, string> = {
    ...serverErrors,
    ...clientErrors,
    ...(fileError ? { file: fileError } : {}),
  };
  const errorItems = useMemo(
    () =>
      recordFormErrorItems({
        clientErrors,
        serverError: activeServerError,
        fileError,
        formId: "record-form",
        fieldPrefix: "record",
      }),
    [activeServerError, clientErrors, fileError],
  );
  const dirty =
    !result?.cleared &&
    (Boolean(restored) ||
      title !== initial.title ||
      type !== initial.type ||
      docDate !== initial.docDate ||
      attachmentName !== "");
  useUnsavedChangesGuard(open && dirty && !pending);
  const actions = result?.cleared ? (
    <Button type="button" variant="primary" onClick={() => onOpenChange(false)}>
      Close
    </Button>
  ) : (
    <div className="rec-form-footer">
      {dirty && !locked ? <span role="status">Unsaved changes</span> : null}
      <Button
        type="button"
        variant="secondary"
        disabled={pending}
        onClick={() => requestClose(false)}
      >
        Cancel
      </Button>
      {checkFrozenDraft ? (
        <Button
          type="button"
          variant="primary"
          loading={pending}
          onClick={() => {
            if (pending || submitBusyRef.current || !submitted.current) return;
            submitBusyRef.current = true;
            startTransition(() => formAction(new FormData()));
          }}
        >
          Check save
        </Button>
      ) : (
        <Button
          type="submit"
          form="record-form"
          variant="primary"
          loading={pending}
          disabled={!attempt.ready || pending || saved}
        >
          {retryReady ? "Retry save" : restored ? "Check save" : "Save record"}
        </Button>
      )}
    </div>
  );

  useEffect(() => {
    if (!result || handledResultRef.current === result) return;
    handledResultRef.current = result;
    submitBusyRef.current = false;
    if (result.ok) {
      if (!result.data) {
        if (lifecycle.current.active && open && (canReview || result.cleared)) {
          const status = reviewStatusRef.current;
          const dialog = status?.closest<HTMLDialogElement>("dialog[open]");
          if (
            status?.isConnected &&
            dialog &&
            !status.closest("[hidden], [inert]") &&
            !dialog.closest("[hidden], [inert]")
          ) {
            status.focus({ preventScroll: true });
          }
        }
        return;
      }
      notify(
        termChanged && !record
          ? `Save confirmed for ${reviewedTerm?.label}`
          : result.mode === "sandbox"
            ? "Saved in test mode"
            : "Saved",
        { tone: "success" },
      );
      onSaved();
      return;
    }
    notify(result.error.message, { tone: "danger" });
    const firstId = recordFormErrorItems({
      clientErrors: {},
      serverError: result.error,
      formId: "record-form",
      fieldPrefix: "record",
    })[0]?.fieldId;
    if (firstId) requestAnimationFrame(() => document.getElementById(firstId)?.focus());
  }, [canReview, notify, onSaved, open, record, result, reviewedTerm?.label, termChanged]);

  function clearErrorsForEdit(field: string) {
    setClientErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
    if (result && (!result.ok || result.checked) && dismissedResult !== result) {
      setReviewed({ generation: contextGeneration, checked: false });
      setDismissedResult(result);
    }
  }

  function requestClose(nextOpen: boolean) {
    if (nextOpen) {
      onOpenChange(true);
      return;
    }
    if (!open || pending) return;
    if (dirty) {
      stack.push({ id: "discard", title: "Discard changes?", body: null });
      return;
    }
    onOpenChange(false);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (
      !attempt.ready ||
      pending ||
      submitBusyRef.current ||
      saved ||
      result?.cleared ||
      checkFrozenDraft
    ) {
      event.preventDefault();
      return;
    }
    setReviewed({ generation: contextGeneration, checked: false });
    if (retryReady) {
      submitBusyRef.current = true;
      return;
    }
    const validation = validateRecordForm({ title, type, docDate }, types);
    if (fileError) validation.file = fileError;
    setClientErrors(validation);
    if (Object.keys(validation).length > 0) {
      event.preventDefault();
      const firstField = Object.keys(validation)[0];
      const targetId = firstField === "file" ? "record-file" : `record-${firstField}`;
      requestAnimationFrame(() => document.getElementById(targetId)?.focus());
      return;
    }
    submitBusyRef.current = true;
  }

  const formBody = result?.cleared ? (
    <p role="status" tabIndex={-1} ref={reviewStatusRef}>
      Reminder cleared. The original save may still finish. Check Records before entering it again.
    </p>
  ) : (
    <form
      id="record-form"
      tabIndex={-1}
      className="rec-form"
      noValidate
      action={formAction}
      // A successful read must not reset the selected type before the next check.
      onReset={(event) => event.preventDefault()}
      onSubmit={handleSubmit}
    >
      {!attempt.ready ? <p role="status">Checking for a previous save…</p> : null}
      {record ? (
        <input type="hidden" name="id" value={record.id} />
      ) : reviewedTerm ? (
        <>
          <p className="adm-t-body">{reviewedTerm.label}</p>
          <input type="hidden" name="expectedTermId" value={reviewedTerm.id} />
        </>
      ) : null}
      {record?.updatedAt ? (
        <input type="hidden" name="expectedUpdatedAt" value={record.updatedAt} />
      ) : null}
      <ErrorSummary errors={errorItems} />
      {attempt.temporary ? (
        <p role="alert">Tab storage is unavailable. Check this save before reloading.</p>
      ) : null}
      {retryReady ? (
        <p role="status">No matching record was found. Retry save to send this same draft again.</p>
      ) : canReview ? (
        <>
          <p role="status" tabIndex={-1} ref={reviewStatusRef}>
            No matching save was found. It may still finish. Clearing removes only this reminder if
            a fresh check also finds no match.
          </p>
          <CheckboxField
            id="record-reviewed"
            label={`I reviewed Records for ${reviewedTerm?.label} and found no matching record.`}
            checked={reviewedForContext}
            disabled={pending}
            onChange={(event) =>
              setReviewed({ generation: contextGeneration, checked: event.currentTarget.checked })
            }
          />
          <Button
            type="button"
            disabled={pending || !reviewedForContext}
            onClick={() => {
              if (!reviewedForContext || pending || submitBusyRef.current) return;
              submitBusyRef.current = true;
              setReviewed({ generation: contextGeneration, checked: false });
              startTransition(() => formAction("clear"));
            }}
          >
            Recheck and clear reminder
          </Button>
        </>
      ) : noMatch && result !== dismissedResult ? (
        <p role="status">
          No matching save was found. Check the original details again before creating another
          record.
        </p>
      ) : restored && !saved ? (
        <p role="status">
          A previous save is unconfirmed. Enter or correct the original details to check it.
          Checking does not create a record.
        </p>
      ) : null}
      <TextField
        id="record-title"
        name="title"
        label="Title"
        helpId="records.title"
        value={title}
        onChange={(event) => {
          setTitle(event.currentTarget.value);
          clearErrorsForEdit("title");
        }}
        minLength={3}
        maxLength={160}
        required
        error={fieldErrors.title}
        disabled={locked}
      />
      <div className="rec-form-pair">
        <SelectField
          id="record-type"
          name="type"
          label="Type"
          helpId="records.type"
          value={type}
          onChange={(event) => {
            setType(event.currentTarget.value);
            clearErrorsForEdit("type");
          }}
          required
          error={fieldErrors.type}
          disabled={locked}
        >
          {options.map((option) => (
            <option value={option.value} key={option.value}>
              {option.label}
              {option.archived ? " (archived)" : ""}
            </option>
          ))}
        </SelectField>
        <DateField
          id="record-docDate"
          name="docDate"
          label="Document date"
          helpId="records.doc-date"
          value={docDate}
          onChange={(event) => {
            setDocDate(event.currentTarget.value);
            clearErrorsForEdit("docDate");
          }}
          required
          error={fieldErrors.docDate}
          disabled={locked}
        />
      </div>
      {uploadsSupported ? (
        <FileField
          id="record-file"
          label="Attach file (upload coming soon)"
          hint="Choose a PDF or image, up to 20 MB. The file is not uploaded yet."
          helpId="records.file"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            setAttachmentName(file?.name ?? "");
            setFileError(file ? (validateRecordFile(file) ?? "") : "");
            setClientErrors((current) => {
              const next = { ...current };
              delete next.file;
              return next;
            });
          }}
          error={fieldErrors.file}
          disabled={locked}
        />
      ) : null}
      {attachmentName ? (
        <p className="rec-attachment-name" role="status">
          Chosen file: {attachmentName}
        </p>
      ) : null}
      {record?.filePath ? (
        <p className="rec-current-file">
          A file is already attached. This form does not upload a replacement yet.
        </p>
      ) : null}
    </form>
  );
  const discard = {
    id: "discard",
    title: "Discard changes?",
    showBack: false,
    body: (
      <p>
        {result?.checkRequired || retryReady || restored
          ? "This record may already be saved. Discard clears the form. Reopen Add record to check the same save."
          : "Your changes will be lost. Choose Keep editing to stay here, or Discard to close the form."}
      </p>
    ),
    footer: (
      <div className="admin-kit-form-actions__buttons">
        <Button type="button" variant="secondary" data-dialog-cancel="" onClick={() => stack.pop()}>
          Keep editing
        </Button>
        <Button
          type="button"
          variant="danger"
          onClick={() => {
            stack.reset({ id: "form", title: "Add record", body: null });
            onOpenChange(false);
          }}
        >
          Discard
        </Button>
      </div>
    ),
  };
  const form = {
    id: "form",
    title: record ? "Edit record details" : "Add record",
    body: formBody,
    footer: actions,
  };
  const discarding = stack.current?.id === "discard";
  return (
    <DialogStack
      open={open}
      initialFocus={discarding ? "cancel" : "title"}
      onOpenChange={(next) => {
        if (pending || submitBusyRef.current) return;
        if (discarding) stack.pop();
        else requestClose(next);
      }}
      size="md"
      stack={{
        ...stack,
        current: discarding ? discard : form,
        stack: discarding ? [form, discard] : [form],
        pop: () => {
          if (!pending && !submitBusyRef.current) stack.pop();
        },
      }}
    />
  );
}
