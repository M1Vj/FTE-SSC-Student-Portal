"use client";
import { useOptionSettings } from "@/components/admin/settings/lists-context";
import { optionList } from "@/domain/site-settings";

const uploadsSupported = false;

import { useActionState, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { AdminRecord } from "@/domain/admin-data";
import { createRecordAction, updateRecordAction } from "@/server/admin/actions/records";
import type { AdminResult } from "@/server/admin/result";
import {
  Button,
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

export function RecordFormDialog({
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
  const action = record ? updateRecordAction : createRecordAction;
  // A fresh dialog key starts each draft. A background refresh must not retarget it.
  const [reviewedTerm] = useState(term);
  // A thrown action (network loss) would leave submitBusyRef stuck true and the
  // form permanently dead, so every write is wrapped in runRecordWrite.
  const [result, formAction, pending] = useActionState(
    (previous: AdminResult<AdminRecord> | null, formData: FormData) =>
      runRecordWrite(() => action(previous, formData)),
    null,
  );
  const submitBusyRef = useRef(false);
  const handledResultRef = useRef<AdminResult<AdminRecord> | null>(null);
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
  const [dismissedResult, setDismissedResult] = useState<AdminResult<AdminRecord> | null>(null);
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
    title !== initial.title ||
    type !== initial.type ||
    docDate !== initial.docDate ||
    attachmentName !== "";
  useUnsavedChangesGuard(open && dirty && !pending);
  const actions = (
    <div className="rec-form-footer">
      {dirty ? <span role="status">Unsaved changes</span> : null}
      <Button
        type="button"
        variant="secondary"
        disabled={pending}
        onClick={() => requestClose(false)}
      >
        Cancel
      </Button>
      <Button
        type="submit"
        form="record-form"
        variant="primary"
        loading={pending}
        disabled={pending}
      >
        Save record
      </Button>
    </div>
  );

  useEffect(() => {
    if (!result || handledResultRef.current === result) return;
    handledResultRef.current = result;
    submitBusyRef.current = false;
    if (result.ok) {
      notify(result.mode === "sandbox" ? "Saved in test mode" : "Saved", { tone: "success" });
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
  }, [notify, onSaved, result]);

  function clearErrorsForEdit(field: string) {
    setClientErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
    if (result && !result.ok && dismissedResult !== result) setDismissedResult(result);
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
    if (pending || submitBusyRef.current) {
      event.preventDefault();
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

  const formBody = (
    <form
      id="record-form"
      tabIndex={-1}
      className="rec-form"
      noValidate
      action={formAction}
      onSubmit={handleSubmit}
    >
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
        disabled={pending}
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
          disabled={pending}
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
          disabled={pending}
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
          disabled={pending}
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
        Your changes will be lost. Choose Keep editing to stay here, or Discard to close the form.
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
