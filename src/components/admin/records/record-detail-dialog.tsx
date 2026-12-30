"use client";

import { PermanentDeleteButton } from "@/components/admin/ui/permanent-delete-button";
import { useOptionSettings } from "@/components/admin/settings/lists-context";
import { optionList, optionLabel } from "@/domain/site-settings";

const uploadsSupported = false;

import {
  startTransition,
  useActionState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { AdminRecord } from "@/domain/admin-data";
import { setRecordStatusAction, updateRecordAction } from "@/server/admin/actions/records";
import { correctEntityAction } from "@/server/admin/actions/corrections";
import { loadEntityHistoryPageAction } from "@/server/admin/actions/history";
import {
  Button,
  DateField,
  DialogStack,
  ErrorSummary,
  FileField,
  HistoryButton,
  HistoryView,
  SelectField,
  StatusChip,
  TextareaField,
  TextField,
  useDialogStack,
  useToast,
  useUnsavedChangesGuard,
  type DialogStackView,
} from "@/components/admin/ui";
import {
  canEditRecordDetails,
  correctionVisibility,
  diffRecordFields,
  findRecordFieldConflicts,
  formatRecordDate,
  isRecordEditReloadError,
  isVersionConflictError,
  recordFormErrorItems,
  recordReasonHelp,
  recordSnapshotKey,
  recordStatusLabel,
  recordTransitions,
  resolveRecordDraftWithLatest,
  runRecordWrite,
  safeRecordFileHref,
  transitionVariant,
  validateRecordForm,
  validateRecordFile,
  validateStatusReason,
  statusTone,
  type RecordFieldConflict,
  type RecordTransition,
} from "./records-helpers";
import { CorrectionSettingsNotice } from "./records-load-error";
import { isReasonValid } from "@/components/admin/ui/reason-dialog";
import type { AdminResult } from "@/server/admin/result";

function displayLabel(transition: RecordTransition): string {
  if (transition.status === "Published") return "Make public";
  if (transition.status === "Draft" && transition.label === "Move back to draft")
    return "Back to draft";
  return transition.label;
}

type CorrectDraft = { title: string; type: string; docDate: string };

type ReloadState =
  | { status: "idle" }
  | { status: "requested"; baselineKey: string }
  | { status: "loaded"; baselineKey: string; arrivedKey: string }
  | { status: "unchanged"; baselineKey: string }
  | { status: "failed"; baselineKey: string; message: string };

const DETAIL_VIEW_STUB = {
  id: "detail",
  title: "Record details",
  help: "records.detail",
  body: null,
};

export function RecordDetailDialog({
  termId,
  record,
  open,
  onOpenChange,
  onChanged,
  allowCorrections = false,
}: {
  termId?: string;
  record: AdminRecord | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void | Promise<void>;
  allowCorrections?: boolean | null;
  types?: readonly string[];
}) {
  const optionSettings = useOptionSettings();
  const options = optionList(optionSettings, "documentTypes", record?.type);
  const types = options.map((option) => option.value);
  const [result, dispatch, pending] = useActionState(submitRecordStatus, null);
  const [confirmTransition, setConfirmTransition] = useState<RecordTransition | null>(null);
  const [confirmVersion, setConfirmVersion] = useState<string | null>(null);
  const [discardMode, setDiscardMode] = useState<"close" | "draft">("close");
  const [submittedFor, setSubmittedFor] = useState<{
    id: string;
    transition: RecordTransition;
  } | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | undefined>();
  const [submitQueued, setSubmitQueued] = useState(false);
  // Synchronous double-submit guard: state lags rapid clicks, refs do not.
  const submitBusyRef = useRef(false);
  const detailActionsRef = useRef<HTMLDivElement | null>(null);
  const reasonFocusKey = useRef<RecordTransition["confirm"]>(undefined);
  const restoreReasonFocus = useRef(false);
  const detailReturnFocus = useRef<"edit" | "correct" | null>(null);
  const editBusyRef = useRef(false);
  // Synchronous double-submit guards: state lags rapid clicks, refs do not.
  const correctBusyRef = useRef(false);
  const [correctDraft, setCorrectDraft] = useState<CorrectDraft | null>(null);
  const [correctBase, setCorrectBase] = useState<CorrectDraft | null>(null);
  const [correctVersion, setCorrectVersion] = useState<string | null>(null);
  const [correctStage, setCorrectStage] = useState<"edit" | "review">("edit");
  const [correctReason, setCorrectReason] = useState("");
  const [correctReasonError, setCorrectReasonError] = useState<string>();
  const [correctPending, setCorrectPending] = useState(false);
  const [correctError, setCorrectError] = useState<string | undefined>();
  const [correctConflict, setCorrectConflict] = useState(false);
  const [correctFieldErrors, setCorrectFieldErrors] = useState<Record<string, string>>({});
  const [editDraft, setEditDraft] = useState<CorrectDraft | null>(null);
  const [editBase, setEditBase] = useState<CorrectDraft | null>(null);
  const [editVersion, setEditVersion] = useState<string | null>(null);
  const [editClientErrors, setEditClientErrors] = useState<Record<string, string>>({});
  const [editAttachment, setEditAttachment] = useState("");
  const [editFileError, setEditFileError] = useState("");
  const [editResult, editDispatch, editPending] = useActionState(submitRecordEdit, null);
  const [dismissedEditResult, setDismissedEditResult] = useState<AdminResult<AdminRecord> | null>(
    null,
  );
  const [dismissedStatusResult, setDismissedStatusResult] =
    useState<AdminResult<AdminRecord> | null>(null);
  const [reloadState, setReloadState] = useState<ReloadState>({ status: "idle" });
  const notify = useToast();
  // Seeded with the detail view so the kit Back appears for every pushed
  // step (depth 2+) and pop() always lands back on detail (depth 1).
  const stack = useDialogStack(DETAIL_VIEW_STUB);
  const { current } = stack;
  const activeId = current?.id ?? null;
  const statusPending = pending || submitQueued;
  const anyPending = statusPending || correctPending || editPending;
  const pendingRef = useRef(anyPending);
  useEffect(() => {
    pendingRef.current = anyPending;
  }, [anyPending]);

  // R-NEXT (lesson 17): AdminRecord.updatedAt carries the authorized
  // reader version, so every write sends it back as expectedUpdatedAt.
  // A missing stamp fails closed; a stale one conflicts. Refreshing never
  // auto-adopts a newer stamp or overwrites competing edits on changed fields.
  const recordVersion = record?.updatedAt ?? null;
  const currentRecordKey = recordSnapshotKey(record);
  const latestRecordKeyRef = useRef(currentRecordKey);
  const reloadRequestSeqRef = useRef(0);
  const notifiedReloadKeyRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    latestRecordKeyRef.current = currentRecordKey;
    reloadRequestSeqRef.current += 1;
  }, [currentRecordKey]);

  const [seenRecordKey, setSeenRecordKey] = useState<string>(currentRecordKey);
  if (seenRecordKey !== currentRecordKey) {
    setSeenRecordKey(currentRecordKey);
    if (reloadState.status === "requested" && reloadState.baselineKey !== currentRecordKey) {
      setReloadState({
        status: "loaded",
        baselineKey: reloadState.baselineKey,
        arrivedKey: currentRecordKey,
      });
      if (activeId === "detail" && result && !result.ok) {
        setDismissedStatusResult(result);
      }
    } else if (reloadState.status !== "idle") {
      setReloadState({ status: "idle" });
    }
  }
  useEffect(() => {
    if (
      reloadState.status === "loaded" &&
      notifiedReloadKeyRef.current !== reloadState.arrivedKey
    ) {
      notifiedReloadKeyRef.current = reloadState.arrivedKey;
      notify("Loaded the latest saved version. Review it before saving.", { tone: "warning" });
    }
  }, [notify, reloadState]);

  const showCorrections = correctionVisibility({ allowCorrections, updatedAt: recordVersion });
  // Lesson 17: a conflict (or a version-gate rejection) keeps every draft and
  // offers Reload, which requests a fresh read without writing or claiming
  // success before a changed record actually arrives.
  const reloadRecord = useCallback(async () => {
    const baselineKey = currentRecordKey;
    const requestId = reloadRequestSeqRef.current + 1;
    reloadRequestSeqRef.current = requestId;
    setReloadState({ status: "requested", baselineKey });
    const isCurrent = () =>
      mountedRef.current &&
      reloadRequestSeqRef.current === requestId &&
      latestRecordKeyRef.current === baselineKey;
    try {
      // router.refresh() returns void. Only changed props can confirm a new snapshot.
      const outcome = onChanged();
      if (!outcome) return;
      await outcome;
      if (isCurrent()) setReloadState({ status: "unchanged", baselineKey });
    } catch {
      if (!isCurrent()) return;
      const message = "Could not reload this record. Your changes are kept. Try again.";
      setReloadState({ status: "failed", baselineKey, message });
      notify(message, { tone: "danger" });
    }
  }, [currentRecordKey, notify, onChanged]);

  const actionResult =
    submittedFor &&
    submittedFor.id === record?.id &&
    result &&
    result !== dismissedStatusResult &&
    !pending
      ? result
      : null;
  const undoStatus =
    actionResult?.ok && submittedFor && record?.status === submittedFor.transition.status
      ? (submittedFor.transition.undoTo ?? null)
      : null;
  const undoMessage = actionResult?.ok
    ? actionResult.mode === "sandbox"
      ? "Saved in test mode"
      : "Saved"
    : "Saved";
  const fieldErrors =
    actionResult && !actionResult.ok ? (actionResult.error.fieldErrors ?? {}) : {};
  const statusError = actionResult && !actionResult.ok ? actionResult.error.message : "";
  const versionConflict =
    !!actionResult && !actionResult.ok && isVersionConflictError(actionResult.error);
  const summaryErrors = [
    ...(statusError ? [{ id: "record-status-confirmation", message: statusError }] : []),
    ...Object.entries(fieldErrors).map(([field, message]) => ({
      id:
        field === "reason" && activeId === "reason"
          ? "record-status-reason"
          : "record-status-confirmation",
      message,
      label:
        field === "id"
          ? "Record"
          : field === "reason"
            ? "Reason"
            : field === "version"
              ? "Version"
              : "Status",
    })),
  ];

  async function submitRecordStatus(previous: AdminResult<AdminRecord> | null, data: FormData) {
    const next = await runRecordWrite(() => setRecordStatusAction(previous, data));
    submitBusyRef.current = false;
    setSubmitQueued(false);
    setReloadState({ status: "idle" });
    if (next.ok) {
      const savedMessage = next.mode === "sandbox" ? "Saved in test mode" : "Saved";
      notify(savedMessage, { tone: "success" });
      setConfirmTransition(null);
      setConfirmVersion(null);
      setReason("");
      setReasonError(undefined);
      stack.reset(DETAIL_VIEW_STUB);
      onChanged();
    } else {
      notify(next.error.message, { tone: "danger" });
      if (next.error.fieldErrors?.reason) {
        setReasonError(next.error.fieldErrors.reason);
        requestAnimationFrame(() => document.getElementById("record-status-reason")?.focus());
      } else {
        requestAnimationFrame(() => document.getElementById("record-status-confirmation")?.focus());
      }
    }
    return next;
  }

  async function submitRecordEdit(previous: AdminResult<AdminRecord> | null, data: FormData) {
    const next = await runRecordWrite(() => updateRecordAction(previous, data));
    if (next.ok) {
      // Leave editBusyRef set: the view pops, so a trailing second click
      // must not submit again. pushEdit resets it for the next edit flow.
      const savedMessage = next.mode === "sandbox" ? "Saved in test mode" : "Saved";
      notify(savedMessage, { tone: "success" });
      setEditDraft(null);
      setEditBase(null);
      setEditVersion(null);
      setReloadState({ status: "idle" });
      setEditClientErrors({});
      setEditAttachment("");
      setEditFileError("");
      setDismissedEditResult(null);
      stack.pop();
      onChanged();
    } else {
      editBusyRef.current = false;
      notify(next.error.message, { tone: "danger" });
      const targetId =
        recordFormErrorItems({
          clientErrors: {},
          serverError: next.error,
          formId: "record-edit-form",
          fieldPrefix: "record-edit",
        })[0]?.fieldId ?? "record-edit-form";
      requestAnimationFrame(() => document.getElementById(targetId)?.focus());
    }
    return next;
  }

  function submitStatus(
    transition: RecordTransition,
    auditReason?: string,
    expectedVersion?: string | null,
  ) {
    if (!record || pending || submitBusyRef.current || hasUnsavedWork) return;
    const stamp = expectedVersion !== undefined ? expectedVersion : recordVersion;
    if (!stamp) return;
    submitBusyRef.current = true;
    setSubmitQueued(true);
    setSubmittedFor({ id: record.id, transition });
    const data = new FormData();
    data.set("id", record.id);
    data.set("status", transition.status);
    if (transition.status === "Published" && termId) data.set("expectedTermId", termId);
    if (auditReason) data.set("reason", auditReason.trim());
    // Lesson 17: every compare-and-swap write carries the snapshotted version.
    data.set("expectedUpdatedAt", stamp);
    startTransition(() => dispatch(data));
  }

  function submitConfirmation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !confirmTransition ||
      pending ||
      submitBusyRef.current ||
      hasUnsavedWork ||
      confirmHasNewerVersion ||
      !confirmVersion ||
      !confirmTransitionStillAllowed
    )
      return;
    const problem = validateStatusReason(reason, confirmTransition.confirm ?? "publish");
    if (problem) {
      setReasonError(problem);
      requestAnimationFrame(() => document.getElementById("record-status-reason")?.focus());
      return;
    }
    setReasonError(undefined);
    submitStatus(confirmTransition, reason, confirmVersion);
  }

  function pushReason(transition: RecordTransition) {
    if (hasUnsavedWork) return;
    reasonFocusKey.current = transition.confirm;
    restoreReasonFocus.current = false;
    setSubmittedFor(null);
    if (confirmTransition?.confirm !== transition.confirm) {
      setReason("");
      setReasonError(undefined);
    }
    setConfirmTransition(transition);
    setConfirmVersion(record?.updatedAt ?? null);
    setReloadState({ status: "idle" });
    // Lesson 1: action help lives inside the confirmation view, not beside the
    // footer buttons. Archive/unpublish already carry field-level helpId on the
    // reason field; publish needs the view header entry instead.
    stack.push({
      id: "reason",
      title: transitionLabel(transition),
      help: transition.confirm === "publish" ? recordReasonHelp(transition.confirm) : undefined,
      body: null,
    });
  }

  function pushHistory() {
    if (!record) return;
    stack.push({ id: "history", title: "History", body: null });
  }

  function pushCorrect() {
    if (!record) return;
    // Re-arm the double-submit guard per entry; the explorer key remount is
    // the backstop, this is the local invariant.
    correctBusyRef.current = false;
    if (!correctDraft) {
      const baseline = { title: record.title, type: record.type, docDate: record.docDate };
      setCorrectDraft(baseline);
      setCorrectBase(baseline);
      setCorrectVersion(record.updatedAt ?? null);
      setCorrectStage("edit");
      setCorrectError(undefined);
      setCorrectConflict(false);
      setCorrectFieldErrors({});
      setCorrectPending(false);
      setReloadState({ status: "idle" });
    }
    stack.push({
      id: "correct",
      title: "Correct record",
      help: "records.action-correct",
      body: null,
    });
  }

  function pushEdit() {
    if (!record) return;
    // Back preserves the draft: only seed fields when there is no draft yet.
    // Resetting the submit guard here re-arms Save for each fresh edit flow.
    editBusyRef.current = false;
    if (!editDraft) {
      const baseline = { title: record.title, type: record.type, docDate: record.docDate };
      setEditDraft(baseline);
      setEditBase(baseline);
      setEditVersion(record.updatedAt ?? null);
      setDismissedEditResult(editResult);
      setEditClientErrors({});
      setEditAttachment("");
      setEditFileError("");
      setReloadState({ status: "idle" });
    }
    stack.push({ id: "edit", title: "Edit record details", body: null });
  }

  function transitionLabel(transition: RecordTransition) {
    if (transition.confirm === "publish") return `Publish '${record?.title ?? "record"}'?`;
    if (transition.confirm === "unpublish") return `Unpublish '${record?.title ?? "record"}'?`;
    return `Archive '${record?.title ?? "record"}'?`;
  }
  // HistoryView keeps prior pages and retries the same cursor on failure.
  const historyRecordId = record?.id;
  const historyLoad = useCallback(
    async (cursor?: string | null) => {
      if (!historyRecordId) throw new Error("No record is open.");
      const result = await loadEntityHistoryPageAction(
        "record",
        historyRecordId,
        10,
        cursor ?? undefined,
      );
      if (!result.ok) throw new Error(result.error.message);
      return {
        events: [...result.data.events],
        nextCursor: result.data.hasOlder ? result.data.cursor : null,
      };
    },
    [historyRecordId],
  );

  async function queueCorrection(patch: Record<string, unknown>, correctionReason: string) {
    if (!record || allowCorrections !== true || correctBusyRef.current) return null;
    if (!correctVersion) {
      const message = "This record is missing a version stamp. Reload and review before saving.";
      setCorrectError(message);
      setCorrectConflict(true);
      notify(message, { tone: "danger" });
      return null;
    }
    if (recordVersion && correctVersion !== recordVersion) {
      const message =
        "A newer version of this record was saved. Review and resolve it before saving.";
      setCorrectError(message);
      setCorrectConflict(true);
      notify(message, { tone: "danger" });
      return null;
    }
    correctBusyRef.current = true;
    const data = new FormData();
    data.set("kind", "record");
    data.set("id", record.id);
    data.set("reason", correctionReason);
    data.set("patch", JSON.stringify(patch));
    // Lesson 17: corrections carry ONLY the snapshotted draft version (fail
    // closed when absent so a refresh can never silently advance the stamp).
    data.set("expectedUpdatedAt", correctVersion);
    const next = await runRecordWrite(() => correctEntityAction(null, data));
    if (next.ok) {
      notify(next.mode === "sandbox" ? "Saved in test mode" : "Saved", { tone: "success" });
      setCorrectDraft(null);
      setCorrectBase(null);
      setCorrectVersion(null);
      setCorrectStage("edit");
      setCorrectError(undefined);
      setCorrectConflict(false);
      setCorrectFieldErrors({});
      setCorrectReason("");
      setCorrectReasonError(undefined);
      setReloadState({ status: "idle" });
      stack.reset(DETAIL_VIEW_STUB);
      onOpenChange(false);
      onChanged();
    } else {
      correctBusyRef.current = false;
      setCorrectError(next.error.message);
      setCorrectConflict(isVersionConflictError(next.error));
      setCorrectFieldErrors(next.error.fieldErrors ?? {});
      if (next.error.fieldErrors?.reason) {
        setCorrectReasonError(next.error.fieldErrors.reason);
        requestAnimationFrame(() => document.getElementById("record-correct-reason")?.focus());
      }
      notify(next.error.message, { tone: "danger" });
    }
    return next;
  }

  async function saveCorrection(correctionReason: string) {
    if (!record || !correctDraft || correctPending || correctBusyRef.current) return;
    if (!isReasonValid(correctionReason)) {
      setCorrectReasonError("Write a reason between 10 and 500 characters.");
      requestAnimationFrame(() => document.getElementById("record-correct-reason")?.focus());
      return;
    }
    setCorrectReasonError(undefined);
    // Client validation first: never send a correction the server must reject
    // for field reasons, and surface each problem on its own field.
    const clientErrors = validateRecordForm(correctDraft, types);
    if (Object.keys(clientErrors).length > 0) {
      setCorrectFieldErrors(clientErrors);
      setCorrectError("Fix the highlighted fields before reviewing.");
      setCorrectStage("edit");
      const first = ["title", "type", "docDate"].find((field) => clientErrors[field]);
      requestAnimationFrame(() =>
        document.getElementById(`record-correct-${first === "docDate" ? "date" : first}`)?.focus(),
      );
      return;
    }
    const changes = diffRecordFields(correctBase ?? record, correctDraft);
    if (changes.length === 0) {
      setCorrectError("Nothing to correct: change the title, type or document date first.");
      return;
    }
    setCorrectPending(true);
    try {
      const patch: Record<string, unknown> = {};
      for (const change of changes) {
        if (change.label === "Title") patch.title = correctDraft.title;
        if (change.label === "Type") patch.type = correctDraft.type;
        if (change.label === "Document date") patch.docDate = correctDraft.docDate;
      }
      await queueCorrection(patch, correctionReason);
    } catch {
      correctBusyRef.current = false;
      setCorrectError(
        "The correction could not be saved. Your changes and reason are kept. Try again.",
      );
    } finally {
      setCorrectPending(false);
    }
  }

  // Review entry validates first: the review stage has no editable fields,
  // so invalid values must stay on the edit stage with anchored errors.
  function enterCorrectionReview(): void {
    if (!correctDraft || correctPending) return;
    const problems = validateRecordForm(correctDraft, types);
    if (Object.keys(problems).length > 0) {
      setCorrectFieldErrors(problems);
      setCorrectError("Fix the highlighted fields before reviewing.");
      const first = problems.title
        ? "record-correct-title"
        : problems.type
          ? "record-correct-type"
          : "record-correct-date";
      requestAnimationFrame(() => document.getElementById(first)?.focus());
      return;
    }
    if (!correctConflict) setCorrectError(undefined);
    setCorrectFieldErrors({});
    setCorrectStage("review");
  }

  const currentTransitions = record ? recordTransitions(record.status) : [];
  const fileHref = record ? safeRecordFileHref(record.filePath) : null;
  const correctBaseline = correctBase ?? record;
  const correctionChanges =
    correctBaseline && correctDraft ? diffRecordFields(correctBaseline, correctDraft) : null;
  const correctDirty =
    !!correctBaseline &&
    !!correctDraft &&
    (correctDraft.title !== correctBaseline.title ||
      correctDraft.type !== correctBaseline.type ||
      correctDraft.docDate !== correctBaseline.docDate);
  const canEdit = record ? canEditRecordDetails(record.status) : false;
  const editBaseline = editBase ?? record;
  const editDirty =
    !!editBaseline &&
    !!editDraft &&
    (editDraft.title !== editBaseline.title ||
      editDraft.type !== editBaseline.type ||
      editDraft.docDate !== editBaseline.docDate ||
      editAttachment !== "");
  const hasUnsavedCorrection = correctDirty || correctReason.trim() !== "";
  const hasUnsavedWork = editDirty || hasUnsavedCorrection;
  // Lesson 7: the edit and correction stages register dirty-state protection so
  // navigation away from unsaved work warns instead of discarding it.
  useUnsavedChangesGuard(open && hasUnsavedWork && !anyPending);
  const activeEditResult =
    editResult && !editPending && editResult !== dismissedEditResult ? editResult : null;
  const activeEditServerError =
    activeEditResult && !activeEditResult.ok ? activeEditResult.error : null;
  const editFieldErrors: Record<string, string> = {
    ...(activeEditServerError?.fieldErrors ?? {}),
    ...editClientErrors,
    ...(editFileError ? { file: editFileError } : {}),
  };
  const editErrorItems = recordFormErrorItems({
    clientErrors: editClientErrors,
    serverError: activeEditServerError,
    fileError: editFileError,
    formId: "record-edit-form",
    fieldPrefix: "record-edit",
  });
  const editHasNewerVersion = Boolean(
    recordVersion && editVersion && recordVersion !== editVersion,
  );
  const editMissingVersion = Boolean(editDraft && !editVersion);
  const editCanAdoptDisplayed = Boolean(
    canEdit && recordVersion && (editHasNewerVersion || editMissingVersion),
  );
  const editConflicts =
    record && editDraft && editBase ? findRecordFieldConflicts(editBase, editDraft, record) : [];
  const editConflict =
    isRecordEditReloadError(activeEditServerError) ||
    Boolean(editDraft && !canEdit) ||
    editHasNewerVersion ||
    editMissingVersion;
  const correctHasNewerVersion = Boolean(
    recordVersion && correctVersion && recordVersion !== correctVersion,
  );
  const correctMissingVersion = Boolean(correctDraft && !correctVersion);
  const correctCanAdoptDisplayed = Boolean(
    recordVersion && (correctHasNewerVersion || correctMissingVersion),
  );
  const correctConflicts =
    record && correctDraft && correctBase
      ? findRecordFieldConflicts(correctBase, correctDraft, record)
      : [];
  const showCorrectConflictPanel =
    correctConflict || correctHasNewerVersion || correctMissingVersion;
  const confirmHasNewerVersion = Boolean(
    activeId === "reason" && recordVersion && confirmVersion && recordVersion !== confirmVersion,
  );
  const confirmTransitionStillAllowed =
    !confirmTransition ||
    currentTransitions.some(
      (candidate) =>
        candidate.status === confirmTransition.status &&
        candidate.confirm === confirmTransition.confirm,
    );

  function formatDraftValue(field: RecordFieldConflict["field"], value: string): string {
    if (field === "type") return optionLabel(optionSettings, "documentTypes", value);
    if (field === "docDate") return formatRecordDate(value);
    return value;
  }

  function isWritePending() {
    return (
      pendingRef.current ||
      submitBusyRef.current ||
      (activeId === "edit" && editBusyRef.current) ||
      (activeId === "correct" && correctBusyRef.current)
    );
  }

  function clearUntouchedDraft(viewId: string) {
    if (viewId === "edit" && !editDirty) {
      setEditDraft(null);
      setEditBase(null);
      setEditVersion(null);
      setEditClientErrors({});
      setEditAttachment("");
      setEditFileError("");
      setReloadState({ status: "idle" });
    } else if (viewId === "correct" && !correctDirty && correctReason.trim() === "") {
      setCorrectDraft(null);
      setCorrectBase(null);
      setCorrectVersion(null);
      setCorrectStage("edit");
      setCorrectError(undefined);
      setCorrectConflict(false);
      setCorrectFieldErrors({});
      setReloadState({ status: "idle" });
    }
  }

  function clearEditDraftOnly() {
    setEditDraft(null);
    setEditBase(null);
    setEditVersion(null);
    setEditClientErrors({});
    setEditAttachment("");
    setEditFileError("");
    setDismissedEditResult(editResult);
    setReloadState({ status: "idle" });
  }

  function clearCorrectDraftOnly() {
    setCorrectDraft(null);
    setCorrectBase(null);
    setCorrectVersion(null);
    setCorrectStage("edit");
    setCorrectReason("");
    setCorrectReasonError(undefined);
    setCorrectError(undefined);
    setCorrectConflict(false);
    setCorrectFieldErrors({});
    setReloadState({ status: "idle" });
  }

  function adoptLatestEditVersion(
    displayed: AdminRecord,
    strategy: "use-latest-on-conflicts" | "keep-draft-on-conflicts" = "use-latest-on-conflicts",
  ) {
    if (!editDraft || !displayed.updatedAt) return;
    const baseline = editBase ?? displayed;
    setEditDraft(resolveRecordDraftWithLatest(baseline, editDraft, displayed, strategy));
    setEditBase({ title: displayed.title, type: displayed.type, docDate: displayed.docDate });
    setEditVersion(displayed.updatedAt);
    setEditClientErrors((currentErrors) => {
      if (!("version" in currentErrors)) return currentErrors;
      const next = { ...currentErrors };
      delete next.version;
      return next;
    });
    setDismissedEditResult(editResult);
    setReloadState({ status: "idle" });
  }

  function adoptLatestCorrectVersion(
    displayed: AdminRecord,
    strategy: "use-latest-on-conflicts" | "keep-draft-on-conflicts" = "use-latest-on-conflicts",
  ) {
    if (!correctDraft || !displayed.updatedAt) return;
    const baseline = correctBase ?? displayed;
    setCorrectDraft(resolveRecordDraftWithLatest(baseline, correctDraft, displayed, strategy));
    setCorrectBase({ title: displayed.title, type: displayed.type, docDate: displayed.docDate });
    setCorrectVersion(displayed.updatedAt);
    setCorrectStage("edit");
    setCorrectError(undefined);
    setCorrectConflict(false);
    setCorrectFieldErrors({});
    setReloadState({ status: "idle" });
  }

  function continueEditAsCorrection() {
    if (!record || !editDraft) return;
    const baseline = editBase ?? {
      title: record.title,
      type: record.type,
      docDate: record.docDate,
    };
    const needsReview = Boolean(
      !editVersion || (recordVersion && editVersion !== recordVersion) || editConflicts.length > 0,
    );
    correctBusyRef.current = false;
    setCorrectDraft(
      needsReview
        ? { ...editDraft }
        : resolveRecordDraftWithLatest(baseline, editDraft, record, "use-latest-on-conflicts"),
    );
    setCorrectBase(
      needsReview
        ? { ...baseline }
        : { title: record.title, type: record.type, docDate: record.docDate },
    );
    setCorrectVersion(needsReview ? editVersion : recordVersion);
    setCorrectStage("edit");
    setCorrectError(undefined);
    setCorrectConflict(needsReview);
    setCorrectFieldErrors({});
    clearEditDraftOnly();
    const view = {
      id: "correct",
      title: "Correct record",
      help: "records.action-correct",
      body: null,
    };
    if (activeId === "detail") stack.push(view);
    else stack.replace(view);
  }

  function discardDraftsAndStay() {
    clearEditDraftOnly();
    clearCorrectDraftOnly();
    setDiscardMode("close");
    stack.pop();
  }

  function discardAllAndClose() {
    clearEditDraftOnly();
    clearCorrectDraftOnly();
    setConfirmTransition(null);
    setConfirmVersion(null);
    setDiscardMode("close");
    setSubmittedFor(null);
    setReason("");
    setReasonError(undefined);
    stack.reset(DETAIL_VIEW_STUB);
    onOpenChange(false);
  }

  function clearEditFieldError(field: string) {
    setEditClientErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
    if (editResult && !editResult.ok && !isRecordEditReloadError(editResult.error)) {
      setDismissedEditResult(editResult);
    }
  }

  function handleStackOpenChange(next: boolean) {
    if (!next && isWritePending()) return;
    if (!next) {
      const top = stack.current?.id ?? "detail";
      if (top !== "detail") {
        if (top === "reason") restoreReasonFocus.current = true;
        if (top === "edit" || top === "correct") {
          detailReturnFocus.current = top;
          clearUntouchedDraft(top);
        }
        if (top === "discard") setDiscardMode("close");
        stack.pop();
        return;
      }
      if (hasUnsavedWork) {
        setDiscardMode("close");
        stack.push({ id: "discard", title: "Discard changes?", body: null });
        return;
      }
      discardAllAndClose();
    }
  }

  useEffect(() => {
    if (activeId === "reason") {
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>("dialog[open] [data-dialog-cancel]")?.focus(),
      );
    } else if (activeId === "detail" && restoreReasonFocus.current) {
      restoreReasonFocus.current = false;
      const action = reasonFocusKey.current;
      reasonFocusKey.current = undefined;
      if (action) {
        const target = Array.from(
          detailActionsRef.current?.querySelectorAll<HTMLButtonElement>(
            "[data-record-status-action]",
          ) ?? [],
        ).find((button) => button.dataset.recordStatusAction === action);
        target?.focus({ preventScroll: true });
      }
    } else if (activeId === "detail" && detailReturnFocus.current) {
      const action = detailReturnFocus.current;
      detailReturnFocus.current = null;
      const target = Array.from(
        detailActionsRef.current?.querySelectorAll<HTMLButtonElement>(
          "[data-record-detail-action]",
        ) ?? [],
      ).find((button) => button.dataset.recordDetailAction === action);
      target?.focus({ preventScroll: true });
    }
  }, [activeId]);

  useEffect(() => {
    if (undoStatus && !pending) {
      requestAnimationFrame(() =>
        document.getElementById("record-status-undo")?.focus({ preventScroll: true }),
      );
    }
  }, [undoStatus, pending, record?.status]);

  function handleEditSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!record || !editDraft || editPending || editBusyRef.current) return;
    const validation = validateRecordForm(editDraft, types);
    if (editFileError) validation.file = editFileError;
    if (!editVersion) {
      validation.version =
        "This record is missing a version stamp. Reload and review before saving.";
    }
    setEditClientErrors(validation);
    if (Object.keys(validation).length > 0 || !editVersion) {
      const firstField = Object.keys(validation)[0];
      const targetId =
        firstField === "file"
          ? "record-edit-file"
          : firstField === "version"
            ? "record-edit-form"
            : `record-edit-${firstField}`;
      requestAnimationFrame(() => document.getElementById(targetId)?.focus());
      return;
    }
    editBusyRef.current = true;
    const data = new FormData();
    data.set("id", record.id);
    data.set("title", editDraft.title);
    data.set("type", editDraft.type);
    data.set("docDate", editDraft.docDate);
    // The token belongs to this draft, even when refreshed props arrive.
    data.set("expectedUpdatedAt", editVersion);
    startTransition(() => editDispatch(data));
  }

  if (!record) return null;

  const reloadFeedbackText =
    reloadState.status === "requested"
      ? "Reload requested. Your changes are kept. If nothing changes, try again."
      : reloadState.status === "unchanged"
        ? "No newer version arrived. Your changes are kept. Try reloading the record again."
        : reloadState.status === "failed"
          ? reloadState.message
          : null;

  const renderLatestSnapshot = (displayed: AdminRecord) => (
    <dl className="admin-detail-list">
      <div>
        <dt>Title</dt>
        <dd>{displayed.title}</dd>
      </div>
      <div>
        <dt>Type</dt>
        <dd>{optionLabel(optionSettings, "documentTypes", displayed.type)}</dd>
      </div>
      <div>
        <dt>Document date</dt>
        <dd>{formatRecordDate(displayed.docDate)}</dd>
      </div>
      <div>
        <dt>Status</dt>
        <dd>{recordStatusLabel(displayed.status)}</dd>
      </div>
    </dl>
  );

  const renderCompetingFields = (conflicts: readonly RecordFieldConflict[]) =>
    conflicts.length > 0 ? (
      <div className="rec-competing-changes">
        <p className="rec-reason-lede">
          Another officer changed the same {conflicts.length === 1 ? "field" : "fields"}. Review
          both values and choose how to continue before saving.
        </p>
        <ul className="adm-review-correction__list" aria-label="Competing changes">
          {conflicts.map((conflict) => (
            <li key={conflict.field}>
              <span className="adm-review-correction__label">{conflict.label}: </span>
              <span>Saved version: {formatDraftValue(conflict.field, conflict.latest)}</span>
              {" · "}
              <span>Your draft: {formatDraftValue(conflict.field, conflict.draft)}</span>
            </li>
          ))}
        </ul>
      </div>
    ) : null;

  const settingsNotice =
    allowCorrections === null ? (
      <CorrectionSettingsNotice onRetry={onChanged} />
    ) : activeId === "correct" && !allowCorrections ? (
      <p role="status">Corrections are turned off. Your draft is still here.</p>
    ) : null;
  const detailBody = (
    <dl className="admin-detail-list">
      <div>
        <dt>Title</dt>
        <dd>{record.title}</dd>
      </div>
      <div>
        <dt>Record number</dt>
        <dd>{record.id}</dd>
      </div>
      <div>
        <dt>Type</dt>
        <dd>{optionLabel(optionSettings, "documentTypes", record.type)}</dd>
      </div>
      <div>
        <dt>Document date</dt>
        <dd>{formatRecordDate(record.docDate)}</dd>
      </div>
      <div>
        <dt>Status</dt>
        <dd>
          <StatusChip tone={statusTone(record.status)}>
            {recordStatusLabel(record.status)}
          </StatusChip>
        </dd>
      </div>
      <div>
        <dt>File</dt>
        <dd>
          {fileHref ? (
            <a
              href={fileHref}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open file ${record.title}`}
            >
              Open file
            </a>
          ) : (
            <>
              <span className="rec-no-file" aria-hidden="true">
                —
              </span>
              <span className="admin-kit-sr-only">No file attached</span>
            </>
          )}
        </dd>
      </div>
    </dl>
  );

  const detailFooter = (
    <div className="rec-detail-footer">
      <div
        id="record-status-actions"
        ref={detailActionsRef}
        tabIndex={-1}
        role="group"
        aria-label="Record status actions"
        className="rec-detail-footer__actions"
      >
        <ErrorSummary
          errors={activeId === "detail" && actionResult && !actionResult.ok ? summaryErrors : []}
        />
        {activeId === "detail" && versionConflict ? (
          <div className="rec-version-conflict" role="group" aria-label="Newer version available">
            {reloadFeedbackText ? (
              <p role={reloadState.status === "failed" ? "alert" : "status"}>
                {reloadFeedbackText}
              </p>
            ) : null}
            <Button type="button" variant="secondary" onClick={reloadRecord}>
              Reload record
            </Button>
          </div>
        ) : null}
        {undoStatus && actionResult?.ok ? (
          <div role="group" aria-label="Saved record action" className="rec-detail-footer__undo">
            <span className="rec-detail-footer__saved">{undoMessage}</span>
            <Button
              id="record-status-undo"
              type="button"
              variant="secondary"
              onClick={() =>
                submitStatus({
                  status: undoStatus,
                  label: `Undo ${submittedFor?.transition.label.toLowerCase() ?? "change"}`,
                })
              }
              disabled={anyPending || hasUnsavedWork}
            >
              Undo {submittedFor?.transition.label.toLowerCase() ?? "change"}
            </Button>
          </div>
        ) : null}
        {hasUnsavedWork ? (
          <div
            id="record-kept-draft-notice"
            className="rec-version-conflict"
            role="status"
            data-record-kept-draft="true"
          >
            <span>
              {!canEdit && editDirty
                ? `Your unsaved edit draft can no longer be saved directly because this record is ${recordStatusLabel(record.status).toLowerCase()}. Status actions are paused until you resolve or discard it.`
                : editDirty && hasUnsavedCorrection
                  ? "You have unsaved edits and a correction draft. Save or discard them before changing status."
                  : editDirty
                    ? "You have unsaved edits for this record. Resume editing to save them, or discard the draft before changing status."
                    : showCorrections
                      ? "You have an unsaved correction draft for this record. Resume correction to save it, or discard the draft before changing status."
                      : "Your correction draft is kept. Status actions are paused until you save or discard it."}
            </span>{" "}
            {canEdit && editDirty ? (
              <Button
                type="button"
                variant="secondary"
                disabled={anyPending}
                onClick={() => {
                  if (record) pushEdit();
                }}
              >
                Resume editing
              </Button>
            ) : null}
            {!canEdit && editDirty && showCorrections ? (
              <Button
                type="button"
                variant="secondary"
                disabled={anyPending}
                onClick={continueEditAsCorrection}
              >
                Continue as correction
              </Button>
            ) : null}
            {hasUnsavedCorrection && showCorrections ? (
              <Button type="button" variant="secondary" disabled={anyPending} onClick={pushCorrect}>
                Resume correction
              </Button>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              disabled={anyPending}
              onClick={() => {
                setDiscardMode("draft");
                stack.push({ id: "discard", title: "Discard unsaved draft?", body: null });
              }}
            >
              Discard draft
            </Button>
          </div>
        ) : null}
        {canEdit ? (
          <Button
            type="button"
            variant="secondary"
            data-record-detail-action="edit"
            disabled={anyPending}
            onClick={() => {
              if (record) pushEdit();
            }}
          >
            Edit details
          </Button>
        ) : null}
        {showCorrections ? (
          <Button
            type="button"
            variant="secondary"
            data-record-detail-action="correct"
            disabled={anyPending}
            onClick={pushCorrect}
          >
            Correct…
          </Button>
        ) : null}
        {[...currentTransitions]
          .sort(
            (a, b) =>
              Number(transitionVariant(record.status, a) === "primary") -
              Number(transitionVariant(record.status, b) === "primary"),
          )
          .map((transition) => (
            <span key={`${transition.status}-${transition.label}`} className="rec-action">
              <Button
                type="button"
                variant={transitionVariant(record.status, transition)}
                disabled={anyPending || hasUnsavedWork}
                aria-describedby={hasUnsavedWork ? "record-kept-draft-notice" : undefined}
                data-record-status-action={transition.confirm}
                onClick={() => {
                  if (hasUnsavedWork) return;
                  if (transition.confirm) pushReason(transition);
                  else submitStatus(transition);
                }}
              >
                {displayLabel(transition)}
              </Button>
            </span>
          ))}
      </div>
    </div>
  );

  const reasonTransition = activeId === "reason" ? confirmTransition : null;
  const reasonDescription =
    reasonTransition?.confirm === "publish"
      ? "This marks the record Public. It can appear in Documents when the term’s publication is visible and Documents is enabled."
      : reasonTransition?.confirm === "unpublish"
        ? "This returns the record to Draft, so it won’t be listed in Documents. Your reason stays in the record history. This doesn’t delete attached files or copies already downloaded."
        : record?.status === "Published"
          ? "Students will no longer see this record in Documents. You can restore it as a draft."
          : "This draft is already hidden from students. You can restore it as a draft later.";
  const reasonBody = reasonTransition ? (
    <form
      id="record-status-confirmation"
      tabIndex={-1}
      onSubmit={submitConfirmation}
      noValidate
      aria-busy={statusPending || undefined}
    >
      <ErrorSummary errors={activeId === "reason" ? summaryErrors : []} />
      {(versionConflict || confirmHasNewerVersion || !confirmVersion) && activeId === "reason" ? (
        <div className="rec-version-conflict" role="group" aria-label="Newer version available">
          {reloadFeedbackText ? (
            <p role={reloadState.status === "failed" ? "alert" : "status"}>{reloadFeedbackText}</p>
          ) : null}
          {confirmHasNewerVersion || (!confirmVersion && recordVersion) ? (
            <>
              <p className="rec-reason-lede">
                {confirmTransitionStillAllowed
                  ? "A newer version of this record was saved. Review the latest saved record below before confirming."
                  : `This record is now ${recordStatusLabel(record.status)}, so this change is no longer available.`}
              </p>
              {renderLatestSnapshot(record)}
            </>
          ) : !confirmVersion ? (
            <p className="rec-reason-lede">
              This record is missing a version stamp. Reload and review before confirming.
            </p>
          ) : null}
          <div className="rec-confirm-footer">
            <Button type="button" variant="secondary" onClick={reloadRecord}>
              Reload record
            </Button>
            {(confirmHasNewerVersion || !confirmVersion) &&
            confirmTransitionStillAllowed &&
            record.updatedAt ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  if (!record.updatedAt) return;
                  setConfirmVersion(record.updatedAt);
                  if (result && !result.ok) setDismissedStatusResult(result);
                  setReloadState({ status: "idle" });
                }}
              >
                Use latest version
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
      {reasonTransition.confirm === "archive" || reasonTransition.confirm === "unpublish" ? (
        <TextareaField
          id="record-status-reason"
          label="Reason"
          hint="Saved in the record history."
          helpId={
            reasonTransition.confirm === "unpublish"
              ? "records.action-unpublish"
              : "records.action-archive"
          }
          required
          rows={3}
          value={reason}
          disabled={statusPending}
          error={reasonError}
          onChange={(event) => {
            setReason(event.currentTarget.value);
            setReasonError(undefined);
          }}
        />
      ) : null}
    </form>
  ) : null;
  const reasonFooter = reasonTransition ? (
    <div className="rec-confirm-footer">
      <Button
        type="button"
        variant="secondary"
        data-dialog-cancel=""
        disabled={statusPending}
        onClick={() => handleStackOpenChange(false)}
      >
        Cancel
      </Button>
      <Button
        type="submit"
        form="record-status-confirmation"
        variant={reasonTransition.status === "Archived" ? "danger" : "primary"}
        loading={statusPending}
        disabled={
          statusPending ||
          hasUnsavedWork ||
          confirmHasNewerVersion ||
          !confirmVersion ||
          !confirmTransitionStillAllowed
        }
      >
        {`Confirm ${reasonTransition.confirm === "archive" ? "archive" : reasonTransition.confirm === "unpublish" ? "unpublish" : "publish"}`}
      </Button>
    </div>
  ) : undefined;

  const historyBody =
    activeId === "history" ? (
      <HistoryView key={record.id} entityKind="record" entityId={record.id} load={historyLoad} />
    ) : null;

  const correctBody =
    activeId === "correct" && correctDraft && correctionChanges ? (
      correctStage === "edit" ? (
        <div className="rec-correct-form">
          <p className="rec-reason-lede">
            Change the title, type or document date, then review the correction.
          </p>
          {correctError || Object.keys(correctFieldErrors).length > 0 ? (
            <ErrorSummary
              errors={[
                ...(correctError ? [{ id: "record-correct-form", message: correctError }] : []),
                ...Object.entries(correctFieldErrors).map(([field, message]) => ({
                  id:
                    field === "title" || field === "type" || field === "docDate"
                      ? `record-correct-${field === "docDate" ? "date" : field}`
                      : "record-correct-form",
                  message,
                })),
              ]}
            />
          ) : null}
          {showCorrectConflictPanel ? (
            <div className="rec-version-conflict" role="group" aria-label="Newer version available">
              {reloadFeedbackText ? (
                <p role={reloadState.status === "failed" ? "alert" : "status"}>
                  {reloadFeedbackText}
                </p>
              ) : null}
              {correctHasNewerVersion || (correctMissingVersion && recordVersion) ? (
                <>
                  <p className="rec-reason-lede">
                    A newer version of this record was saved. Review the latest saved record below
                    before saving. Your draft is kept.
                  </p>
                  {renderLatestSnapshot(record)}
                  {renderCompetingFields(correctConflicts)}
                </>
              ) : correctMissingVersion ? (
                <p className="rec-reason-lede">
                  This record is missing a version stamp. Reload and review before saving.
                </p>
              ) : null}
              <div className="rec-confirm-footer">
                <Button type="button" variant="secondary" onClick={reloadRecord}>
                  Reload record
                </Button>
                {correctCanAdoptDisplayed ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => adoptLatestCorrectVersion(record, "use-latest-on-conflicts")}
                  >
                    Use latest version
                  </Button>
                ) : null}
                {correctCanAdoptDisplayed && correctConflicts.length > 0 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => adoptLatestCorrectVersion(record, "keep-draft-on-conflicts")}
                  >
                    Keep my draft on latest version
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
          <form
            id="record-correct-form"
            tabIndex={-1}
            onSubmit={(event) => {
              event.preventDefault();
              if (correctionChanges.length === 0 || correctPending) return;
              enterCorrectionReview();
            }}
            noValidate
          >
            <TextField
              id="record-correct-title"
              label="Title"
              helpId="records.title"
              value={correctDraft.title}
              error={correctFieldErrors.title}
              onChange={(event) => {
                setCorrectDraft({ ...correctDraft, title: event.target.value });
                setCorrectFieldErrors({});
              }}
            />
            <SelectField
              id="record-correct-type"
              label="Type"
              helpId="records.type"
              value={correctDraft.type}
              error={correctFieldErrors.type}
              onChange={(event) => {
                setCorrectDraft({ ...correctDraft, type: event.target.value });
                setCorrectFieldErrors({});
              }}
            >
              {options.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                  {type.archived ? " (archived)" : ""}
                </option>
              ))}
            </SelectField>
            <DateField
              id="record-correct-date"
              label="Document date"
              helpId="records.doc-date"
              value={correctDraft.docDate}
              error={correctFieldErrors.docDate}
              onChange={(event) => {
                setCorrectDraft({ ...correctDraft, docDate: event.target.value });
                setCorrectFieldErrors({});
              }}
            />
          </form>
        </div>
      ) : (
        <div id="record-correct-review" tabIndex={-1} className="rec-correct-form">
          <ErrorSummary
            errors={[
              ...(correctError ? [{ id: "record-correct-review", message: correctError }] : []),
              ...Object.entries(correctFieldErrors).map(([field, message]) => ({
                id: field === "reason" ? "record-correct-reason" : "record-correct-review",
                message,
              })),
            ]}
          />
          {showCorrectConflictPanel ? (
            <div className="rec-version-conflict" role="group" aria-label="Newer version available">
              {reloadFeedbackText ? (
                <p role={reloadState.status === "failed" ? "alert" : "status"}>
                  {reloadFeedbackText}
                </p>
              ) : null}
              {correctHasNewerVersion || (correctMissingVersion && recordVersion) ? (
                <>
                  <p className="rec-reason-lede">
                    A newer version of this record was saved. Review the latest saved record below
                    before saving. Your draft is kept.
                  </p>
                  {renderLatestSnapshot(record)}
                  {renderCompetingFields(correctConflicts)}
                </>
              ) : correctMissingVersion ? (
                <p className="rec-reason-lede">
                  This record is missing a version stamp. Reload and review before saving.
                </p>
              ) : null}
              <div className="rec-confirm-footer">
                <Button type="button" variant="secondary" onClick={reloadRecord}>
                  Reload record
                </Button>
                {correctCanAdoptDisplayed ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => adoptLatestCorrectVersion(record, "use-latest-on-conflicts")}
                  >
                    Use latest version
                  </Button>
                ) : null}
                {correctCanAdoptDisplayed && correctConflicts.length > 0 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => adoptLatestCorrectVersion(record, "keep-draft-on-conflicts")}
                  >
                    Keep my draft on latest version
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
          <ul className="adm-review-correction__list" aria-label="Correction changes">
            {correctionChanges.map((change) => (
              <li key={change.label}>
                <span className="adm-review-correction__label">{change.label}: </span>
                <span className="adm-review-correction__from">{change.from}</span>
                <span aria-hidden="true"> → </span>
                <span className="admin-kit-sr-only">changed to </span>
                <span className="adm-review-correction__to">{change.to}</span>
              </li>
            ))}
          </ul>
          <TextareaField
            id="record-correct-reason"
            label="Reason"
            hint="Saved in the record history."
            required
            rows={3}
            value={correctReason}
            error={correctReasonError}
            disabled={correctPending}
            onChange={(event) => {
              setCorrectReason(event.currentTarget.value);
              setCorrectReasonError(undefined);
            }}
          />
        </div>
      )
    ) : null;
  const correctFooter =
    activeId === "correct" && correctDraft && correctionChanges ? (
      <div className="rec-confirm-footer">
        <Button
          type="button"
          variant="secondary"
          data-dialog-cancel=""
          disabled={correctPending}
          onClick={() => {
            if (correctPending) return;
            if (correctStage === "review") setCorrectStage("edit");
            else handleStackOpenChange(false);
          }}
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="primary"
          loading={correctPending}
          disabled={
            correctPending ||
            allowCorrections !== true ||
            (correctStage === "edit" && correctionChanges.length === 0) ||
            (correctStage === "review" && (correctHasNewerVersion || correctMissingVersion))
          }
          onClick={() => {
            if (correctStage === "review") void saveCorrection(correctReason);
            else enterCorrectionReview();
          }}
        >
          {correctStage === "review" ? "Save correction" : "Review correction"}
        </Button>
      </div>
    ) : undefined;

  const editBody =
    activeId === "edit" && editDraft ? (
      <form
        id="record-edit-form"
        tabIndex={-1}
        className="rec-form"
        noValidate
        onSubmit={(event) => {
          if (!canEdit || editHasNewerVersion || editMissingVersion) {
            event.preventDefault();
            return;
          }
          handleEditSubmit(event);
        }}
      >
        <input type="hidden" name="id" value={record.id} />
        <ErrorSummary errors={editErrorItems} />
        {editConflict ? (
          <div className="rec-version-conflict" role="group" aria-label="Newer version available">
            {reloadFeedbackText ? (
              <p role={reloadState.status === "failed" ? "alert" : "status"}>
                {reloadFeedbackText}
              </p>
            ) : null}
            {editHasNewerVersion || (editMissingVersion && recordVersion) || !canEdit ? (
              <>
                <p className="rec-reason-lede">
                  {canEdit
                    ? "A newer version of this record was saved. Review the latest saved record below before saving. Your draft is kept."
                    : `This record is now ${recordStatusLabel(record.status)} and can no longer be edited directly. Your draft is kept.`}
                </p>
                {renderLatestSnapshot(record)}
                {renderCompetingFields(editConflicts)}
              </>
            ) : editMissingVersion ? (
              <p className="rec-reason-lede">
                This record is missing a version stamp. Reload and review before saving.
              </p>
            ) : null}
            <div className="rec-confirm-footer">
              <Button type="button" variant="secondary" onClick={reloadRecord}>
                Reload record
              </Button>
              {editCanAdoptDisplayed ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => adoptLatestEditVersion(record, "use-latest-on-conflicts")}
                >
                  Use latest version
                </Button>
              ) : null}
              {editCanAdoptDisplayed && editConflicts.length > 0 ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => adoptLatestEditVersion(record, "keep-draft-on-conflicts")}
                >
                  Keep my draft on latest version
                </Button>
              ) : null}
              {!canEdit && showCorrections ? (
                <Button type="button" variant="secondary" onClick={continueEditAsCorrection}>
                  Continue as correction
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
        <TextField
          id="record-edit-title"
          name="title"
          label="Title"
          helpId="records.title"
          value={editDraft.title}
          onChange={(event) => {
            setEditDraft({ ...editDraft, title: event.currentTarget.value });
            clearEditFieldError("title");
          }}
          minLength={3}
          maxLength={160}
          required
          error={editFieldErrors.title}
          disabled={editPending || !canEdit}
        />
        <div className="rec-form-pair">
          <SelectField
            id="record-edit-type"
            name="type"
            label="Type"
            helpId="records.type"
            value={editDraft.type}
            onChange={(event) => {
              setEditDraft({ ...editDraft, type: event.currentTarget.value });
              clearEditFieldError("type");
            }}
            required
            error={editFieldErrors.type}
            disabled={editPending || !canEdit}
          >
            {options.map((option) => (
              <option value={option.value} key={option.value}>
                {option.label}
                {option.archived ? " (archived)" : ""}
              </option>
            ))}
          </SelectField>
          <DateField
            id="record-edit-docDate"
            name="docDate"
            label="Document date"
            helpId="records.doc-date"
            value={editDraft.docDate}
            onChange={(event) => {
              setEditDraft({ ...editDraft, docDate: event.currentTarget.value });
              clearEditFieldError("docDate");
            }}
            required
            error={editFieldErrors.docDate}
            disabled={editPending || !canEdit}
          />
        </div>
        {uploadsSupported ? (
          <FileField
            id="record-edit-file"
            label="Attach file (upload coming soon)"
            hint="Choose a PDF or image, up to 20 MB. The file is not uploaded yet."
            helpId="records.file"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              setEditAttachment(file?.name ?? "");
              setEditFileError(file ? (validateRecordFile(file) ?? "") : "");
              setEditClientErrors((current) => {
                const next = { ...current };
                delete next.file;
                return next;
              });
            }}
            error={editFieldErrors.file}
            disabled={editPending || !canEdit}
          />
        ) : null}
        {editAttachment ? (
          <p className="rec-attachment-name" role="status">
            Chosen file: {editAttachment}
          </p>
        ) : null}
        {fileHref ? (
          <p className="rec-current-file">
            A file is already attached. This form does not upload a replacement yet.
          </p>
        ) : null}
      </form>
    ) : null;
  const editFooter =
    activeId === "edit" && editDraft ? (
      <div className="rec-confirm-footer">
        <Button
          type="button"
          variant="secondary"
          data-dialog-cancel=""
          disabled={editPending}
          onClick={() => handleStackOpenChange(false)}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          form="record-edit-form"
          variant="primary"
          loading={editPending}
          disabled={editPending || !canEdit || editHasNewerVersion || editMissingVersion}
        >
          Save record
        </Button>
      </div>
    ) : undefined;

  const views: Record<string, DialogStackView> = {
    detail: {
      id: "detail",
      title: "Record details",
      help: "records.detail",
      body: (
        <>
          {activeId === "detail" ? settingsNotice : null}
          {detailBody}
        </>
      ),
      footer: detailFooter,
      history: (
        <>
          <HistoryButton
            entityKind="record"
            entityId={record.id}
            load={historyLoad}
            onOpenHistory={pushHistory}
          />
          <PermanentDeleteButton
            target={{
              kind: "record",
              id: record.id,
              label: record.title,
              version: record.updatedAt,
            }}
            disabled={anyPending || hasUnsavedWork}
            onDeleted={() => {
              onOpenChange(false);
              onChanged();
            }}
          />
        </>
      ),
    },
    discard: {
      id: "discard",
      title: discardMode === "draft" ? "Discard unsaved draft?" : "Discard changes?",
      showBack: false,
      body: (
        <p>
          {discardMode === "draft"
            ? editDirty && hasUnsavedCorrection
              ? "Your unsaved edits and correction draft will be removed. Keep editing to review them, or discard them to stay on the saved record."
              : editDirty
                ? "Your unsaved edits will be removed. Keep editing to review them, or discard them to stay on the saved record."
                : "Your unsaved correction draft will be removed. Keep editing to review it, or discard it to stay on the saved record."
            : editDirty && hasUnsavedCorrection
              ? "Your edits and correction reason are still here. Keep editing to review them, or discard them to close this record."
              : editDirty
                ? "Your edits are still here. Keep editing to review them, or discard them to close this record."
                : "Your correction draft is still here. Keep editing to review it, or discard it to close this record."}
        </p>
      ),
      footer: (
        <div className="rec-confirm-footer">
          <Button
            type="button"
            variant="secondary"
            data-dialog-cancel=""
            onClick={() => {
              setDiscardMode("close");
              stack.pop();
            }}
          >
            Keep editing
          </Button>
          <Button
            type="button"
            variant="danger"
            onClick={discardMode === "draft" ? discardDraftsAndStay : discardAllAndClose}
          >
            {discardMode === "draft" ? "Discard draft" : "Discard"}
          </Button>
        </div>
      ),
    },
    ...(reasonTransition
      ? {
          reason: {
            id: "reason",
            title: transitionLabel(reasonTransition),
            description: reasonDescription,
            body: reasonBody,
            footer: reasonFooter,
          },
        }
      : {}),
    ...(activeId === "history"
      ? { history: { id: "history", title: "History", body: historyBody } }
      : {}),
    ...(activeId === "correct" && correctDraft
      ? {
          correct: {
            id: "correct",
            title: "Correct record",
            help: "records.action-correct",
            body: (
              <>
                {settingsNotice}
                {correctBody}
              </>
            ),
            footer: correctFooter,
          },
        }
      : {}),
    ...(activeId === "edit" && editDraft
      ? { edit: { id: "edit", title: "Edit record details", body: editBody, footer: editFooter } }
      : {}),
  };
  const liveStack = {
    ...stack,
    pop: () => {
      if (!isWritePending()) stack.pop();
    },
    current: activeId && views[activeId] ? views[activeId] : views.detail,
    stack:
      activeId && activeId !== "detail" && views[activeId]
        ? [views.detail, views[activeId]]
        : [views.detail],
  };

  return (
    <DialogStack
      open={open}
      onOpenChange={handleStackOpenChange}
      stack={liveStack}
      size="md"
      initialFocus={activeId === "discard" ? "cancel" : "title"}
      onBack={() => {
        if (isWritePending()) return;
        if (activeId === "reason") restoreReasonFocus.current = true;
        if (activeId === "edit" || activeId === "correct") {
          detailReturnFocus.current = activeId;
          clearUntouchedDraft(activeId);
        }
      }}
      onRequestClose={(reason) => {
        if (reason === "escape" && isWritePending()) return;
      }}
    />
  );
}
