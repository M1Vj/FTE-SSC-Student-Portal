"use client";

import { useAdminIdentity } from "../ui/admin-identity";
import { useCreationAttempt } from "../creation-attempt";
import { PermanentDeleteButton } from "@/components/admin/ui/permanent-delete-button";
import { useOptionSettings, OptionLabel } from "@/components/admin/settings/lists-context";
import { optionList } from "@/domain/site-settings";

import { startTransition, useActionState, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  checkExpenseReceiptAction,
  checkExpenseCreationAction,
  createExpenseAction,
  publishExpenseAction,
  updateExpenseAction,
  voidExpenseAction,
} from "@/server/admin/actions/expenses";
import { correctEntityAction } from "@/server/admin/actions/corrections";
import { loadEntityHistoryPageAction } from "@/server/admin/actions/history";
import {
  Button,
  CheckboxField,
  CorrectionBanner,
  DateField,
  Dialog,
  ErrorSummary,
  FormActions,
  FormGrid,
  HistoryButton,
  HistoryView,
  MoneyField,
  ReasonDialog,
  ReviewCorrection,
  SelectField,
  StatusChip,
  TextField,
  useToast,
  type ErrorSummaryItem,
} from "@/components/admin/ui";
import { useUnsavedChangesGuard } from "@/components/admin/ui/guarded-link";
import type { ChangeEvent, ComponentProps, FormEvent, ReactNode } from "react";
import { formatMoney } from "@/domain/fixture";
import type { AdminExpense } from "@/domain/admin-data";
import {
  STATUS_LABEL,
  STATUS_TONE,
  buildCorrectionFormData,
  buildCorrectionPayload,
  buildExpenseSaveFormData,
  buildPublishFormData,
  buildVoidFormData,
  changedExpenseFields,
  formatAuditDate,
  formatExpenseDate,
  formatMoneyInput,
  isMoneyDraftChanged,
  isReceiptConflictError,
  isValidIsoDate,
  isVersionConflictError,
  parseMoneyCents,
  validateExpenseForm,
} from "./finances-lib";

export type ExpenseFormMode = { kind: "log" } | { kind: "edit"; receipt: string };

const FORM_IDS = {
  receipt: "fin-expense-receipt",
  description: "fin-expense-description",
  category: "fin-expense-category",
  date: "fin-expense-date",
  amount: "fin-expense-amount",
  file: "fin-expense-file",
  publish: "fin-expense-publish",
  box: "fin-expense-summary-box",
} as const;

function serverFieldId(field: string): string {
  if (field === "receipt") return FORM_IDS.receipt;
  if (field === "description") return FORM_IDS.description;
  if (field === "category") return FORM_IDS.category;
  if (field === "transactedOn") return FORM_IDS.date;
  if (field === "amount" || field === "amountCents") return FORM_IDS.amount;
  return FORM_IDS.box;
}

function serverFieldLabel(field: string): string | undefined {
  if (field === "receipt") return "Receipt number";
  if (field === "description") return "Description";
  if (field === "category") return "Category";
  if (field === "transactedOn") return "Date of purchase";
  if (field === "amount" || field === "amountCents") return "Amount";
  return undefined;
}

function errorItems(errors: Record<string, string>): {
  items: ErrorSummaryItem[];
  firstField: string;
} {
  const items: ErrorSummaryItem[] = Object.entries(errors).map(([field, message]) => {
    const label = field === "form" ? undefined : serverFieldLabel(field);
    return label === undefined
      ? { fieldId: field === "form" ? FORM_IDS.box : serverFieldId(field), message }
      : { fieldId: serverFieldId(field), message, label };
  });
  const keys = Object.keys(errors);
  const firstField =
    keys.length === 0 || keys[0] === "form" ? FORM_IDS.box : serverFieldId(keys[0] as string);
  return { items, firstField };
}

function testModeSuffix(mode: string): string {
  return mode === "sandbox" ? " in test mode" : "";
}

type DraftFields = {
  receipt: string;
  description: string;
  category: string;
  date: string;
  amountCents: number | null;
};

// Only keep fields the officer edited. Copying the entire old draft onto a
// newer stamp would undo unrelated changes made by another officer.
function reviewExpenseDraft(
  base: AdminExpense,
  draft: DraftFields,
  latest: AdminExpense,
): DraftFields {
  return {
    receipt: draft.receipt,
    description: draft.description === base.description ? latest.description : draft.description,
    category: draft.category === base.category ? latest.category : draft.category,
    date: draft.date === base.transactedOn ? latest.transactedOn : draft.date,
    amountCents: draft.amountCents === base.amountCents ? latest.amountCents : draft.amountCents,
  };
}

function ReviewLatestExpense({
  expense,
  previousVersion,
  onReview,
}: {
  expense: AdminExpense;
  previousVersion?: string;
  onReview: () => void;
}) {
  const router = useRouter();
  const ready = Boolean(expense.updatedAt && expense.updatedAt !== previousVersion);
  return (
    <div className="fin-detail-note">
      <p>
        {ready
          ? "Review the saved expense below. Your edits will be kept and unchanged fields will use the saved values."
          : "Your draft is kept. Reload to check for a newer version."}
      </p>
      {ready ? (
        <dl className="admin-detail-list">
          <DescriptionRow term="Description">{expense.description}</DescriptionRow>
          <DescriptionRow term="Category">
            <OptionLabel list="financeCategories" value={expense.category} />
          </DescriptionRow>
          <DescriptionRow term="Date of purchase">
            {formatExpenseDate(expense.transactedOn)}
          </DescriptionRow>
          <DescriptionRow term="Amount">{formatMoney(expense.amountCents)}</DescriptionRow>
        </dl>
      ) : null}
      <div className="fin-version-actions">
        <Button variant="secondary" type="button" onClick={() => router.refresh()}>
          Reload
        </Button>
        <Button variant="secondary" type="button" disabled={!ready} onClick={onReview}>
          Use reviewed version
        </Button>
      </div>
    </div>
  );
}

export function ExpenseFormDialog(props: ComponentProps<typeof ExpenseForm>) {
  // A change of officer must also reset any in-flight check and reviewed result.
  const { accountId } = useAdminIdentity();
  return <ExpenseForm key={accountId} {...props} />;
}

function ExpenseForm({
  open,
  onOpenChange,
  mode,
  expense,
  term,
  suggestedReceipt,
  today,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: ExpenseFormMode;
  expense: AdminExpense | null;
  term?: { id: string; label: string };
  categories: readonly string[];
  suggestedReceipt: string | null;
  today: string;
}) {
  const optionSettings = useOptionSettings();
  const options = optionList(optionSettings, "financeCategories", expense?.category);
  const categories = options.map((option) => option.value);
  const router = useRouter();
  const notify = useToast();
  const isEdit = mode.kind === "edit";
  // Pin the displayed term across background refreshes until a new draft opens.
  const [reviewedTerm] = useState(term);
  const attempt = useCreationAttempt("expense", open && !isEdit);
  const restored = attempt.restored;
  const creationKey = useRef<string | null>(null);
  const [confirmed, setConfirmed] = useState<string | null>(null);
  // A background refresh must never advance the CAS stamp for an unreviewed draft.
  const [openedSnapshot, setOpenedSnapshot] = useState(expense);
  const [receipt, setReceipt] = useState(() =>
    isEdit && expense ? expense.receipt : (suggestedReceipt ?? ""),
  );
  const [receiptTouched, setReceiptTouched] = useState(false);
  // Security S6: the suggestion resyncs only while the officer never
  // touched the field - derived in render (no effect setState), so a
  // mid-typing reseed can never overwrite their input.
  const termChanged = reviewedTerm?.id !== term?.id;
  const receiptShown =
    !isEdit && !receiptTouched && !termChanged ? (suggestedReceipt ?? receipt) : receipt;
  const [description, setDescription] = useState(() =>
    isEdit && expense ? expense.description : "",
  );
  const [category, setCategory] = useState(() => (isEdit && expense ? expense.category : ""));
  const [date, setDate] = useState(() => (isEdit && expense ? expense.transactedOn : today));
  const [amountCents, setAmountCents] = useState<number | null>(() =>
    isEdit && expense ? expense.amountCents : null,
  );
  const [amountDraft, setAmountDraft] = useState(() =>
    isEdit && expense ? formatMoneyInput(expense.amountCents) : "",
  );
  const [amountDraftChanged, setAmountDraftChanged] = useState(false);
  const [publishNow, setPublishNow] = useState(false);
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});
  const saveInflightRef = useRef(false);
  const handledSaveRef = useRef<unknown>(null);
  const handledCompletionRef = useRef<unknown>(null);
  const publishIntentRef = useRef(false);
  const publishFiredRef = useRef(false);

  type SaveState =
    | (NonNullable<Parameters<typeof createExpenseAction>[0]> & {
        needsReceiptCheck?: boolean;
      })
    | null;
  const [receiptCheck, setReceiptCheck] = useState<Awaited<
    ReturnType<typeof checkExpenseReceiptAction>
  > | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [cleared, setCleared] = useState(false);
  const [checking, setChecking] = useState(false);
  const checkInflight = useRef(false);
  useEffect(
    () => () => {
      // Leave the reminder for the original officer if the result cannot be shown.
      checkInflight.current = false;
    },
    [],
  );
  const recoveryNote = useRef<HTMLDivElement>(null);
  const [saveState, saveAction, savePending] = useActionState(
    async (previous: SaveState, formData: FormData): Promise<SaveState> => {
      try {
        if (isEdit) return await updateExpenseAction(previous, formData);
        const result = await createExpenseAction(previous, formData);
        // A late conflict after an empty check can be our original insert.
        if (!result.ok && (previous?.needsReceiptCheck || result.error.code === "upstream_error"))
          return { ...result, needsReceiptCheck: true };
        if (creationKey.current) attempt.resolve(creationKey.current);
        creationKey.current = null;
        return result;
      } catch {
        return {
          ok: false,
          needsReceiptCheck: !isEdit,
          error: {
            code: "upstream_error",
            message:
              "The save could not be confirmed. Your draft is kept. Reload to check whether it saved before trying again.",
          },
        };
      }
    },
    null,
  );
  const [publishState, publishAction, publishPending] = useActionState(
    async (previous: SaveState, formData: FormData): Promise<SaveState> => {
      try {
        return await publishExpenseAction(previous, formData);
      } catch {
        return {
          ok: false,
          error: {
            code: "upstream_error",
            message: "The connection was interrupted.",
          },
        };
      }
    },
    null,
  );
  // Once create succeeds this form must never create a second expense,
  // even between the two actions or if the publish response is lost.
  const logged = !isEdit && saveState?.ok && publishNow ? saveState.data : null;
  const publishFailed = logged && publishState?.ok === false ? publishState.error : null;
  const busy =
    !attempt.ready || checking || savePending || publishPending || Boolean(logged && !publishState);
  const reconciling = Boolean(restored || saveState?.needsReceiptCheck);
  const found = receiptCheck?.ok ? receiptCheck.data : null;
  const retryReady =
    !termChanged && !restored && !confirmed && receiptCheck?.ok && receiptCheck.data === null;
  const locked = busy || reconciling;
  const [reviewedResult, setReviewedResult] = useState<SaveState>(null);

  const canReview =
    restored && !cleared && !confirmed && receiptCheck?.ok && receiptCheck.data === null;
  async function checkReceipt(clearReminder = false) {
    if (cleared || (clearReminder && (!canReview || !reviewed))) return;
    const key = restored?.key ?? creationKey.current;
    const termId = restored?.termId ?? reviewedTerm?.id;
    if (!key || !termId || busy || checkInflight.current || !reconciling || found || confirmed)
      return;
    checkInflight.current = true;
    setChecking(true);
    setReviewed(false);
    try {
      const match = await checkExpenseCreationAction(key, termId);
      if (!checkInflight.current) return;
      if (!match.ok) setReceiptCheck(match);
      else if (match.data && (restored || match.data.receipt === receipt)) {
        attempt.resolve(key);
        setConfirmed(match.data.receipt);
        router.refresh();
      } else if (restored && match.data === null) {
        // A missing audit entry cannot rule out a late commit. Never replay a
        // restored expense: its original receipt and draft are not stored.
        if (clearReminder) {
          attempt.resolve(key);
          setCleared(true);
          router.refresh();
        } else setReceiptCheck({ ok: true, mode: match.mode, data: null });
      } else if (match.data || termChanged) {
        setReceiptCheck({
          ok: false,
          error: {
            code: "conflict",
            message:
              "No matching save could be confirmed in the original term. Check again or ask an administrator to review Finances.",
          },
        });
      } else {
        // Only an in-memory draft in the current term may compare a
        // collision or retry after both the audit and receipt are absent.
        setReceiptCheck(await checkExpenseReceiptAction(receipt, termId));
      }
    } catch {
      setReceiptCheck({
        ok: false,
        error: { code: "upstream_error", message: "Connection lost. Check the receipt again." },
      });
    } finally {
      setChecking(false);
      checkInflight.current = false;
    }
  }

  const serverErrors: Record<string, string> =
    !reconciling && !savePending && saveState && saveState !== reviewedResult && !saveState.ok
      ? (() => {
          const fieldErrors = saveState.error.fieldErrors ?? {};
          return Object.keys(fieldErrors).length > 0
            ? fieldErrors
            : { form: saveState.error.message };
        })()
      : {};
  const errors = { ...serverErrors, ...clientErrors };
  const versionConflict =
    isEdit &&
    !savePending &&
    saveState &&
    saveState !== reviewedResult &&
    !saveState.ok &&
    isVersionConflictError(saveState.error)
      ? saveState.error.message
      : null;

  // Refresh the ledger after a known collision, never renumber a submitted draft.
  const receiptConflict =
    !reconciling &&
    !savePending &&
    saveState &&
    !saveState.ok &&
    isReceiptConflictError(saveState.error)
      ? saveState.error.message
      : null;
  const refreshedReceipt = useRef<SaveState>(null);
  useEffect(() => {
    if (!receiptConflict || refreshedReceipt.current === saveState) return;
    refreshedReceipt.current = saveState;
    router.refresh();
  }, [receiptConflict, saveState, router]);

  // Fix round 1: the edit form does NOT auto-resubmit on a version conflict
  // (that could overwrite another officer's just-saved values sight unseen).
  // It refreshes the comparison data and keeps every draft field. The stamp
  // stays pinned until the officer explicitly accepts the reviewed version.
  const refreshedConflict = useRef<SaveState>(null);
  const conflictChanged =
    versionConflict && isEdit && expense && openedSnapshot
      ? changedExpenseFields(openedSnapshot, expense)
      : [];
  const conflictDetail =
    conflictChanged.length > 0 ? `Changed on the server: ${conflictChanged.join(", ")}.` : null;
  useEffect(() => {
    if (!versionConflict || refreshedConflict.current === saveState) return;
    refreshedConflict.current = saveState;
    router.refresh();
  }, [versionConflict, saveState, router]);
  // FIN-D1: fold the detail into a derived map here — after versionConflict
  // and conflictDetail both exist — so the summary renders it.
  const summaryErrors =
    versionConflict && conflictDetail && errors.form
      ? { ...errors, form: `${errors.form} ${conflictDetail}` }
      : errors;
  const { items, firstField } = errorItems(summaryErrors);
  const errorKey = items
    .map((item) => `${"fieldId" in item ? item.fieldId : ""}:${item.message}`)
    .join("|");

  useEffect(() => {
    if (reconciling && !busy) recoveryNote.current?.focus();
    else if (firstField) document.getElementById(firstField)?.focus();
  }, [errorKey, firstField, reconciling, busy, receiptCheck, confirmed]);

  useEffect(() => {
    // The in-flight guard resets on every settled outcome (ok or not) so a
    // failed save never wedges the form; validation failures reset inline.
    if (!saveState || savePending || handledSaveRef.current === saveState) return;
    handledSaveRef.current = saveState;
    saveInflightRef.current = false;
    if (!saveState.ok) return;
    if (!isEdit && publishIntentRef.current && !publishFiredRef.current) {
      publishFiredRef.current = true;
      const formData = new FormData();
      formData.set("receipt", saveState.data.receipt);
      if (reviewedTerm) formData.set("expectedTermId", reviewedTerm.id);
      // Lesson 3: the just-saved expense carries its fresh stamp — forward
      // it so the immediate publish does not fail the version check.
      if (saveState.data.updatedAt) formData.set("expectedUpdatedAt", saveState.data.updatedAt);
      startTransition(() => publishAction(formData));
    }
  }, [saveState, savePending, isEdit, publishAction, reviewedTerm]);

  const publishIntent = !isEdit && publishNow;
  const successfulState =
    publishIntent && publishState?.ok === true
      ? publishState
      : !publishIntent && saveState?.ok === true
        ? saveState
        : null;
  const completed = successfulState !== null;
  useEffect(() => {
    if (!successfulState || handledCompletionRef.current === successfulState) return;
    handledCompletionRef.current = successfulState;
    const verb = isEdit
      ? "Expense updated"
      : publishIntent
        ? "Expense published"
        : "Expense logged";
    notify(`${verb}${testModeSuffix(successfulState.mode)}`, { tone: "success" });
    router.refresh();
    onOpenChange(false);
  }, [successfulState, isEdit, publishIntent, notify, router, onOpenChange]);

  const dirty =
    !completed &&
    !confirmed &&
    !restored &&
    !logged &&
    (isEdit && openedSnapshot
      ? receipt !== openedSnapshot.receipt ||
        description !== openedSnapshot.description ||
        category !== openedSnapshot.category ||
        date !== openedSnapshot.transactedOn ||
        amountCents !== openedSnapshot.amountCents ||
        amountDraftChanged
      : receiptShown !== (suggestedReceipt ?? "") ||
        description !== "" ||
        category !== "" ||
        date !== today ||
        amountCents !== null ||
        amountDraftChanged);

  const [confirmLeave, setConfirmLeave] = useState(false);
  useUnsavedChangesGuard(dirty);

  function requestClose(next: boolean) {
    if (next) {
      onOpenChange(true);
      return;
    }
    if (busy) return;
    if (publishFailed) router.refresh();
    // The X button, Escape and the backdrop arrive here. A dirty form asks
    // first; the kit confirm inside FormActions already guards its Cancel.
    if (dirty) {
      setConfirmLeave(true);
      return;
    }
    onOpenChange(false);
  }

  function discardDraft() {
    if (reconciling) router.refresh();
    setConfirmLeave(false);
    onOpenChange(false);
  }

  function handleAmountDraft(event: ChangeEvent<HTMLInputElement>) {
    const next = event.currentTarget.value;
    setAmountDraft(next);
    setAmountDraftChanged(isMoneyDraftChanged(next, openedSnapshot?.amountCents ?? null));
    setAmountCents(next.trim() === "" ? null : parseMoneyCents(next));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Adversary FIN-C1: synchronous in-flight guard for the primary save
    // path (same-tick double submits share one ref check, not state).
    if (busy || saveInflightRef.current || saveState?.ok || (reconciling && !retryReady)) return;
    saveInflightRef.current = true;
    const problems = validateExpenseForm({
      receipt: receiptShown,
      description,
      category,
      date,
      amountCents,
      categories,
      today,
    });
    setClientErrors(problems);
    if (Object.keys(problems).length > 0) {
      saveInflightRef.current = false;
      return;
    }
    publishIntentRef.current = publishIntent;
    // Optimistic concurrency (lesson 3): every compare-and-swap write sends
    // the version stamp from the authorized reader data via the unit-tested
    // builder. Publish rides the post-save publishAction below; the expense
    // endpoints accept no "publish" field and reject it as unsupported.
    const formData = buildExpenseSaveFormData({
      receipt: receiptShown.trim(),
      originalReceipt: mode.kind === "edit" ? mode.receipt : undefined,
      description: description.trim(),
      category,
      transactedOn: date,
      amount: amountDraft.trim() === "" ? "" : formatMoneyInput(amountCents),
      stamp: isEdit ? openedSnapshot?.updatedAt : undefined,
    });
    if (!isEdit) {
      // Pin before dispatch: a refresh can arrive before the response does.
      setReceipt(receiptShown.trim());
      setReceiptTouched(true);
      setReceiptCheck(null);
      if (reviewedTerm) {
        creationKey.current ??= crypto.randomUUID();
        attempt.remember({ key: creationKey.current, termId: reviewedTerm.id });
        formData.set("creationKey", creationKey.current);
        formData.set("expectedTermId", reviewedTerm.id);
      }
    }
    startTransition(() => saveAction(formData));
  }

  const submitLabel = isEdit ? "Save changes" : publishNow ? "Log and publish" : "Log expense";

  return (
    <Dialog
      open={open}
      onOpenChange={confirmLeave ? () => setConfirmLeave(false) : requestClose}
      title={confirmLeave ? "Discard unsaved changes?" : isEdit ? "Edit expense" : "Log expense"}
      size="md"
      help={isEdit ? "finances.edit" : "finances.log"}
      footer={
        confirmLeave ? (
          <>
            <Button type="button" variant="secondary" onClick={() => setConfirmLeave(false)}>
              Stay
            </Button>
            <Button type="button" variant="danger" onClick={discardDraft}>
              Discard
            </Button>
          </>
        ) : publishFailed || found || confirmed || cleared ? (
          <Button type="button" variant="primary" onClick={() => requestClose(false)}>
            Close
          </Button>
        ) : (
          <FormActions onCancel={() => requestClose(false)} busy={busy}>
            {reconciling && !retryReady ? (
              <Button
                type="button"
                variant="primary"
                loading={checking}
                disabled={busy || (!restored && !reviewedTerm)}
                onClick={() => checkReceipt()}
              >
                Check receipt
              </Button>
            ) : (
              <Button
                type="submit"
                form="fin-expense-form"
                variant="primary"
                loading={busy}
                disabled={busy || completed}
              >
                {retryReady
                  ? publishIntent
                    ? "Retry and publish"
                    : `Retry ${receipt}`
                  : submitLabel}
              </Button>
            )}
          </FormActions>
        )
      }
    >
      {confirmLeave ? (
        <p>
          {reconciling
            ? "Discard clears the draft. Reopen Log expense to check the original save."
            : "Choose Stay to keep editing, or Discard to close this form."}
        </p>
      ) : cleared ? (
        <div role="status" tabIndex={-1} ref={recoveryNote}>
          Reminder cleared. The original save may still finish. Check Finances for the original
          receipt before entering it again.
        </div>
      ) : confirmed ? (
        <div role="status" tabIndex={-1} ref={recoveryNote}>
          Receipt <strong>{confirmed}</strong> was logged for{" "}
          {restored?.termId ?? reviewedTerm?.label}. Do not log it again. This check did not publish
          it.
        </div>
      ) : restored ? (
        <div role="alert" tabIndex={-1} ref={recoveryNote}>
          <p>
            An expense save is unconfirmed for the original term <strong>{restored.termId}</strong>.
            Check the original receipt before logging another expense. This check cannot log or
            publish an expense.
          </p>
          {receiptCheck && !receiptCheck.ok ? <p>{receiptCheck.error.message}</p> : null}
          {canReview ? (
            <>
              <p>
                No matching save was found. It may still finish. Review the original receipt in
                Finances. Clearing removes only this reminder if a fresh check also finds no match.
              </p>
              <CheckboxField
                id="fin-expense-reviewed"
                label={`I reviewed Finances for ${restored.termId} and found no matching receipt.`}
                checked={reviewed}
                disabled={busy}
                onChange={(event) => setReviewed(event.currentTarget.checked)}
              />
              <Button type="button" disabled={busy || !reviewed} onClick={() => checkReceipt(true)}>
                Recheck and clear reminder
              </Button>
            </>
          ) : null}
        </div>
      ) : completed ? (
        <p role="status">Saved. You can close this dialog.</p>
      ) : publishFailed && logged ? (
        <div role="alert">
          <p>
            Expense <strong>{logged.receipt}</strong> was logged
            {reviewedTerm ? ` for ${reviewedTerm.label}` : ""}. Publishing could not be confirmed.
          </p>
          <p>Check this receipt in Finances before publishing again. Do not log it again.</p>
          <p>{publishFailed.message}</p>
        </div>
      ) : (
        <form
          id="fin-expense-form"
          onSubmit={submit}
          noValidate
          aria-label={isEdit ? "Edit expense" : "Log expense"}
        >
          {!attempt.ready ? <p role="status">Checking for a previous save…</p> : null}
          {!isEdit && reviewedTerm ? (
            <p className="adm-t-body">
              This expense is for <strong>{reviewedTerm.label}</strong>.
              {termChanged
                ? " The current term has changed. This draft stays with its original term."
                : null}
            </p>
          ) : null}
          {attempt.temporary ? (
            <p role="alert">Tab storage is unavailable. Check this receipt before reloading.</p>
          ) : null}
          {reconciling && !savePending ? (
            <div className="fin-detail-note" role="alert" tabIndex={-1} ref={recoveryNote}>
              {found ? (
                <>
                  <p>
                    Receipt <strong>{receipt}</strong> is already in this term. Do not log it again.
                  </p>
                  <p>
                    {found.description} ·{" "}
                    <OptionLabel list="financeCategories" value={found.category} /> ·{" "}
                    {formatExpenseDate(found.transactedOn)} · {formatMoney(found.amountCents)} ·{" "}
                    {STATUS_LABEL[found.status]}
                  </p>
                  <p>
                    Compare this entry with your draft below. Review any differences in Finances
                    before making changes.
                  </p>
                </>
              ) : retryReady ? (
                <p>
                  No entry was found for <strong>{receipt}</strong> in this term. You can retry the
                  same draft with this receipt.
                </p>
              ) : (
                <>
                  <p>
                    We could not confirm whether <strong>{receipt}</strong> was logged. Your draft
                    is kept. Check this receipt before trying again.
                  </p>
                  {receiptCheck && !receiptCheck.ok ? <p>{receiptCheck.error.message}</p> : null}
                </>
              )}
            </div>
          ) : null}
          {items.length > 0 ? (
            <>
              {/* Security S3: a focusable anchor for form-level error links
                  (the kit summary links to #ids that must exist). */}
              <div id={FORM_IDS.box} tabIndex={-1} />
              <ErrorSummary errors={items} />
              {versionConflict && expense && openedSnapshot ? (
                <ReviewLatestExpense
                  expense={expense}
                  previousVersion={openedSnapshot.updatedAt}
                  onReview={() => {
                    const next = reviewExpenseDraft(
                      openedSnapshot,
                      { receipt, description, category, date, amountCents },
                      expense,
                    );
                    setDescription(next.description);
                    setCategory(next.category);
                    setDate(next.date);
                    if (next.amountCents !== amountCents) {
                      setAmountCents(next.amountCents);
                      setAmountDraft(formatMoneyInput(next.amountCents));
                    }
                    setAmountDraftChanged(next.amountCents !== expense.amountCents);
                    setOpenedSnapshot(expense);
                    setReviewedResult(saveState);
                  }}
                />
              ) : null}
            </>
          ) : null}
          <FormGrid pairs>
            <TextField
              id={FORM_IDS.description}
              name="description"
              label="Description"
              helpId="finances.description"
              required
              value={description}
              onChange={(event) => setDescription(event.currentTarget.value)}
              error={errors.description}
              disabled={locked}
              maxLength={160}
            />
            <TextField
              id={FORM_IDS.receipt}
              name="receipt"
              label="Receipt number"
              helpId="finances.receipt-number"
              required
              value={receiptShown}
              onChange={(event) => {
                // Security S6: resync the suggestion only while the officer
                // never touched the field — a mid-typing reseed would
                // overwrite their input with another row's number.
                setReceiptTouched(true);
                setReceipt(event.currentTarget.value);
              }}
              error={errors.receipt}
              disabled={
                locked || (isEdit && (expense?.status !== "Approved" || !!expense.postedOn))
              }
              autoComplete="off"
            />
            <MoneyField
              id={FORM_IDS.amount}
              label="Amount"
              helpId="finances.amount"
              required
              valueCents={amountCents}
              onCentsChange={(cents) => {
                setAmountCents(cents);
                setAmountDraft(cents === null ? "" : formatMoneyInput(cents));
                setAmountDraftChanged(
                  isMoneyDraftChanged(
                    cents === null ? "" : formatMoneyInput(cents),
                    openedSnapshot?.amountCents ?? null,
                  ),
                );
              }}
              onBlur={handleAmountDraft}
              error={errors.amount ?? errors.amountCents}
              disabled={locked}
            />
            <DateField
              id={FORM_IDS.date}
              name="transactedOn"
              label="Date of purchase"
              helpId="finances.date"
              required
              value={date}
              onChange={(event) => setDate(event.currentTarget.value)}
              error={errors.transactedOn}
              disabled={locked}
            />
            <SelectField
              id={FORM_IDS.category}
              name="category"
              label="Category"
              helpId="finances.category"
              required
              value={category}
              onChange={(event) => setCategory(event.currentTarget.value)}
              error={errors.category}
              disabled={locked}
            >
              <option value="">Choose a category</option>
              {options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                  {option.archived ? " (archived)" : ""}
                </option>
              ))}
            </SelectField>
          </FormGrid>
          {!isEdit ? (
            <CheckboxField
              id={FORM_IDS.publish}
              label="Publish to the public ledger now"
              hint="Otherwise the expense stays visible to officers only."
              helpId="finances.publish"
              checked={publishNow}
              onChange={(event) => setPublishNow(event.currentTarget.checked)}
              disabled={locked}
            />
          ) : null}
        </form>
      )}
    </Dialog>
  );
}

type DetailView =
  | { name: "detail" }
  | { name: "history" }
  | { name: "publish"; receipt: string; termId: string; stamp: string }
  | { name: "correct" }
  | { name: "correct-review" };

function DescriptionRow({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div>
      <dt>{term}</dt>
      <dd className="fin-facts__detail">{children}</dd>
    </div>
  );
}

export function ExpenseDetailDialog({
  expense,
  termId,
  projectTitle,
  allowCorrections,
  onClose,
  onEdit,
  onVoidRequest,
}: {
  expense: AdminExpense;
  termId?: string;
  projectTitle: string | null;
  categories: readonly string[];
  allowCorrections: boolean;
  onClose: () => void;
  onEdit: (receipt: string) => void;
  onVoidRequest: (expense: AdminExpense) => void;
}) {
  const optionSettings = useOptionSettings();
  const options = optionList(optionSettings, "financeCategories", expense?.category);
  const router = useRouter();
  const notify = useToast();
  const [view, setView] = useState<DetailView>({ name: "detail" });
  const [publishPending, setPublishPending] = useState(false);
  const [publication, setPublication] = useState<{
    next: "publish" | "check" | "close";
    message: string;
  } | null>(null);
  const publishChanged =
    view.name === "publish" &&
    (view.termId !== termId ||
      view.receipt !== expense.receipt ||
      view.stamp !== expense.updatedAt ||
      expense.status !== "Approved");
  const [correctDraft, setCorrectDraft] = useState<DraftFields | null>(null);
  const [correctBase, setCorrectBase] = useState<AdminExpense | null>(null);
  const [correctPending, setCorrectPending] = useState(false);
  const correctInflightRef = useRef(false);
  const [correctError, setCorrectError] = useState<string | null>(null);
  const [correctVersionConflict, setCorrectVersionConflict] = useState(false);
  const publishInflightRef = useRef(false);
  const [discardCorrect, setDiscardCorrect] = useState(false);
  const correctionDirty =
    correctDraft !== null && (view.name === "correct" || view.name === "correct-review");
  useUnsavedChangesGuard(correctionDirty);

  // Security S6: only the app's own upload roots become links; the reader
  // value is never trusted verbatim as an href.
  const safeReceiptPath = (() => {
    const path = expense.filePath ?? "";
    return /^\/(documents|images)\//.test(path) ? path : null;
  })();
  const hasVersion = Boolean(expense.updatedAt?.trim());
  const canCorrect = allowCorrections && expense.status === "Published" && hasVersion;

  // Lesson 6: Detail -> History/Reason/Correct keeps the scroll position of
  // the view the officer left, so Back lands where they were reading. The kit
  // Dialog owns the offsets through its focusView/scrollOffsets pair (the same
  // contract useDialogStack uses); this tree keeps its own view state because
  // the correction draft has to outlive a view swap, and passes the kit's ids.
  // The map is created once and kept outside render state: the kit reads and
  // writes it in its own layout effect, so its identity must never change.
  const [scrollOffsets] = useState(() => new Map<string, number>());
  const viewProps = { focusView: view.name, scrollOffsets } as const;

  function showView(next: DetailView) {
    // The kit Dialog only records the outgoing view's offset from the second
    // swap onward, so the first view the officer leaves would come back at the
    // top. Writing the outgoing offset into the same map here covers that
    // first swap; later swaps are recorded by the kit itself.
    const body = document.querySelector<HTMLDivElement>(".adm-dialog__body");
    if (body && body.scrollTop > 0) scrollOffsets.set(view.name, body.scrollTop);
    setView(next);
  }

  function backToDetail() {
    setPublication(null);
    setCorrectError(null);
    showView({ name: "detail" });
  }

  // A missing response can follow a committed PATCH. Read the pinned receipt
  // before offering another publish, and never advance the reviewed version.
  async function checkPublication(target: Extract<DetailView, { name: "publish" }>) {
    const result = await checkExpenseReceiptAction(target.receipt, target.termId).catch(() => null);
    if (result && !result.ok && result.error.code !== "upstream_error") {
      setPublication({
        next: "close",
        message: `Publishing could not be confirmed. ${result.error.message}`,
      });
      return;
    }
    if (!result?.ok) {
      setPublication({
        next: "check",
        message:
          "Publishing could not be confirmed. Check this receipt in Finances before publishing again.",
      });
      return;
    }
    const current = result.data;
    if (
      current?.receipt === target.receipt &&
      current.status === "Approved" &&
      current.updatedAt === target.stamp
    ) {
      setPublication({
        next: "publish",
        message:
          "Confirmation could not be completed. We checked this receipt and it is still not public. Review it before publishing again.",
      });
      return;
    }
    setPublication({
      next: "close",
      message:
        current?.receipt === target.receipt && current.status === "Published"
          ? "This receipt is already published. Close to reload Finances."
          : "The receipt changed or could not be found. Close and review Finances.",
    });
  }

  function leavePublication() {
    if (publishInflightRef.current) return;
    if (publication || publishChanged) {
      router.refresh();
      onClose();
    } else backToDetail();
  }

  async function confirmPublish() {
    if (
      view.name !== "publish" ||
      publishChanged ||
      publication?.next === "close" ||
      publishInflightRef.current
    )
      return;
    publishInflightRef.current = true;
    setPublishPending(true);
    try {
      if (publication?.next === "check") {
        await checkPublication(view);
        return;
      }
      const formData = buildPublishFormData(view.receipt, view.stamp);
      formData.set("expectedTermId", view.termId);
      const result = await publishExpenseAction(null, formData).catch(() => null);
      if (
        !result ||
        (!result.ok && result.error.code === "upstream_error") ||
        (result.ok && (result.data.receipt !== view.receipt || result.data.status !== "Published"))
      ) {
        await checkPublication(view);
        return;
      }
      if (!result.ok) {
        setPublication({ next: "close", message: result.error.message });
        return;
      }
      notify(`Expense published${testModeSuffix(result.mode)}`, { tone: "success" });
      router.refresh();
      onClose();
    } finally {
      setPublishPending(false);
      publishInflightRef.current = false;
    }
  }

  function startCorrect() {
    setCorrectBase(expense);
    setCorrectVersionConflict(false);
    setCorrectDraft({
      receipt: expense.receipt,
      description: expense.description,
      category: expense.category,
      date: expense.transactedOn,
      amountCents: expense.amountCents,
    });
    setCorrectError(null);
    showView({ name: "correct" });
  }

  const historyLoader = useCallback(
    async (cursor?: string | null) => {
      const result = await loadEntityHistoryPageAction(
        "expense",
        expense.receipt,
        10,
        cursor ?? undefined,
      );
      if (!result.ok) throw new Error(result.error.message);
      return {
        events: [...result.data.events],
        nextCursor: result.data.hasOlder ? result.data.cursor : null,
      };
    },
    [expense.receipt],
  );

  const title = `Expense ${expense.receipt}`;
  const historyNode = (
    <HistoryButton
      entityKind="expense"
      entityId={expense.receipt}
      load={historyLoader}
      onOpenHistory={() => showView({ name: "history" })}
    />
  );

  if (view.name === "history") {
    return (
      <Dialog
        open
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
        title={title}
        {...viewProps}
        size="md"
        history={
          <Button variant="secondary" type="button" onClick={backToDetail}>
            Back
          </Button>
        }
      >
        <HistoryView entityKind="expense" entityId={expense.receipt} load={historyLoader} />
      </Dialog>
    );
  }

  if (view.name === "publish") {
    const closeOnly = publishChanged || publication?.next === "close";
    const message = publishChanged
      ? "The term or expense changed. Close and review Finances."
      : publication?.message;
    return (
      <Dialog
        open
        onOpenChange={(next) => {
          if (!next) leavePublication();
        }}
        title={`Publish ${view.receipt}?`}
        {...viewProps}
        size="md"
        initialFocus="cancel"
        footer={
          <>
            <Button
              variant="secondary"
              type="button"
              onClick={leavePublication}
              disabled={publishPending}
            >
              {publication || publishChanged ? "Close and reload" : "Cancel"}
            </Button>
            {!closeOnly ? (
              <Button
                variant="primary"
                type="button"
                onClick={confirmPublish}
                loading={publishPending}
              >
                {publication?.next === "check" ? "Check receipt" : "Publish"}
              </Button>
            ) : null}
          </>
        }
      >
        <p>
          Students will see the description, amount, date, category and receipt number in the public
          Finances table, and the balance will move. This cannot be undone except by voiding.
        </p>
        {message ? <p role="alert">{message}</p> : null}
      </Dialog>
    );
  }

  if (view.name === "correct" || view.name === "correct-review") {
    if (discardCorrect)
      return (
        <Dialog
          open
          title="Discard unsaved changes?"
          onOpenChange={() => setDiscardCorrect(false)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setDiscardCorrect(false)}>
                Stay
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  setDiscardCorrect(false);
                  setCorrectDraft(null);
                  backToDetail();
                }}
              >
                Discard
              </Button>
            </>
          }
          {...viewProps}
        >
          <p>Your correction draft will be lost.</p>
        </Dialog>
      );
    const draft = correctDraft ?? {
      receipt: expense.receipt,
      description: expense.description,
      category: expense.category,
      date: expense.transactedOn,
      amountCents: expense.amountCents,
    };
    // Review entry is gated on a valid amount above; the fallback only satisfies the type.
    const reviewAmount = draft.amountCents ?? expense.amountCents;
    const base = correctBase ?? expense;
    function reviewCorrection() {
      setCorrectDraft(reviewExpenseDraft(base, draft, expense));
      setCorrectBase(expense);
      setCorrectVersionConflict(false);
      setCorrectError(null);
      showView({ name: "correct" });
    }
    const { changes } = buildCorrectionPayload(
      {
        description: base.description,
        category: base.category,
        transactedOn: base.transactedOn,
        amountCents: base.amountCents,
      },
      {
        description: draft.description,
        category: draft.category,
        transactedOn: draft.date,
        amountCents: reviewAmount,
      },
    );
    return (
      <Dialog
        open
        onOpenChange={(next) => {
          if (!next && !correctPending) setDiscardCorrect(true);
        }}
        title={`Correct ${expense.receipt}`}
        {...viewProps}
        size="md"
        help="finances.correct"
        footer={
          <>
            <Button
              variant="secondary"
              type="button"
              onClick={() =>
                view.name === "correct-review"
                  ? showView({ name: "correct" })
                  : setDiscardCorrect(true)
              }
              disabled={correctPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form={
                view.name === "correct-review"
                  ? "finance-correction-review"
                  : "finance-correction-edit"
              }
              variant="primary"
              loading={correctPending}
              data-testid={view.name === "correct-review" ? "kit-correction-save" : undefined}
            >
              {view.name === "correct-review"
                ? "Save correction"
                : changes.length === 0
                  ? "Review correction"
                  : `Review ${changes.length} change${changes.length === 1 ? "" : "s"}`}
            </Button>
          </>
        }
      >
        <CorrectionBanner />
        {view.name === "correct" ? (
          <form
            id="finance-correction-edit"
            onSubmit={(event) => {
              event.preventDefault();
              if (draft.amountCents === null || draft.amountCents <= 0) {
                setCorrectError("Enter an amount greater than zero.");
                return;
              }
              if (!isValidIsoDate(draft.date)) {
                setCorrectError("Enter a valid date in YYYY-MM-DD format.");
                return;
              }
              if (changes.length === 0) {
                setCorrectError("Change at least one field before continuing.");
                return;
              }
              setCorrectError(null);
              showView({ name: "correct-review" });
            }}
          >
            <FormGrid pairs>
              <TextField
                id="fin-correct-description"
                label="Description"
                helpId="finances.description"
                required
                value={draft.description}
                onChange={(event) =>
                  setCorrectDraft({ ...draft, description: event.currentTarget.value })
                }
                disabled={correctPending}
                maxLength={160}
              />
              <MoneyField
                id="fin-correct-amount"
                label="Amount"
                helpId="finances.amount"
                required
                valueCents={draft.amountCents}
                onCentsChange={(cents) => setCorrectDraft({ ...draft, amountCents: cents })}
                disabled={correctPending}
              />
              <DateField
                id="fin-correct-date"
                label="Date of purchase"
                helpId="finances.date"
                required
                value={draft.date}
                onChange={(event) => setCorrectDraft({ ...draft, date: event.currentTarget.value })}
                disabled={correctPending}
              />
              <SelectField
                id="fin-correct-category"
                label="Category"
                helpId="finances.category"
                required
                value={draft.category}
                onChange={(event) =>
                  setCorrectDraft({ ...draft, category: event.currentTarget.value })
                }
                disabled={correctPending}
              >
                {options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                    {option.archived ? " (archived)" : ""}
                  </option>
                ))}
              </SelectField>
              <TextField
                id="fin-correct-receipt"
                label="Receipt number"
                value={draft.receipt}
                disabled
              />
            </FormGrid>
            {correctError ? (
              <>
                <div id="fin-correct-error" tabIndex={-1} />
                <ErrorSummary errors={[{ fieldId: "fin-correct-error", message: correctError }]} />
                {correctVersionConflict ? (
                  <ReviewLatestExpense
                    expense={expense}
                    previousVersion={base.updatedAt}
                    onReview={reviewCorrection}
                  />
                ) : null}
              </>
            ) : null}
          </form>
        ) : (
          <>
            <ReviewCorrection
              formId="finance-correction-review"
              changes={changes.map((change) => ({
                label: change.label,
                from: change.from,
                to: change.to,
              }))}
              onSave={saveCorrectionWithReason}
              pending={correctPending}
            />
            {correctError ? (
              <>
                <div id="fin-correct-error" tabIndex={-1} />
                <ErrorSummary errors={[{ fieldId: "fin-correct-error", message: correctError }]} />
                {correctVersionConflict ? (
                  <ReviewLatestExpense
                    expense={expense}
                    previousVersion={base.updatedAt}
                    onReview={reviewCorrection}
                  />
                ) : null}
              </>
            ) : null}
          </>
        )}
      </Dialog>
    );
  }

  async function saveCorrectionWithReason(reason: string) {
    // Adversary FIN-C: synchronous in-flight guard — the pending flag alone
    // cannot stop two same-tick submits from double-firing the action.
    if (correctInflightRef.current) return false;
    if (!correctDraft) return false;
    if (correctDraft.amountCents === null || correctDraft.amountCents <= 0) {
      setCorrectError("Enter an amount greater than zero.");
      return false;
    }
    const base = correctBase ?? expense;
    const { patch: correctionPatch, changes: correctionChanges } = buildCorrectionPayload(
      {
        description: base.description,
        category: base.category,
        transactedOn: base.transactedOn,
        amountCents: base.amountCents,
      },
      {
        description: correctDraft.description,
        category: correctDraft.category,
        transactedOn: correctDraft.date,
        amountCents: correctDraft.amountCents,
      },
    );
    if (correctionChanges.length === 0) {
      setCorrectError("Change at least one field before saving.");
      return false;
    }
    setCorrectPending(true);
    correctInflightRef.current = true;
    setCorrectError(null);
    setCorrectVersionConflict(false);
    // Lesson 3: corrections carry the rendered version stamp (never "" or
    // made up); a stale stamp conflicts instead of overwriting.
    const formData = buildCorrectionFormData({
      receipt: expense.receipt,
      reason,
      patchJson: JSON.stringify(correctionPatch),
      stamp: base.updatedAt,
    });
    let result: Awaited<ReturnType<typeof correctEntityAction>>;
    try {
      result = await correctEntityAction(null, formData);
    } catch {
      // Adversary FIN-B: a thrown action must not wedge the dialog on
      // "Saving…" — keep the reason and let the officer retry.
      setCorrectError("The correction could not be saved. Your reason is kept. Try again.");
      return false;
    } finally {
      setCorrectPending(false);
      correctInflightRef.current = false;
    }
    if (!result.ok) {
      // No auto-retry for corrections: the patch must be reviewed against the
      // fresh values first. Refresh so the next review carries the live stamp;
      // the draft is kept.
      if (isVersionConflictError(result.error)) {
        setCorrectVersionConflict(true);
        router.refresh();
      }
      setCorrectError(result.error.message);
      return false;
    }
    notify(`Correction saved${testModeSuffix(result.mode)}`, { tone: "success" });
    router.refresh();
    onClose();
    return true;
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={title}
      {...viewProps}
      size="md"
      history={
        <>
          {historyNode}
          <PermanentDeleteButton
            target={{
              kind: "expense",
              id: expense.receipt,
              label: expense.receipt,
              version: expense.updatedAt,
            }}
            onDeleted={onClose}
          />
        </>
      }
      destructive={
        // Visual F2: void-with-reason is offered for BOTH Approved and
        // Published. Voiding an unpublished expense is harmless (the server
        // allows void from any non-voided status). Locked by the
        // "void an Approved expense" e2e.
        hasVersion && (expense.status === "Approved" || expense.status === "Published") ? (
          <Button variant="secondary" type="button" onClick={() => onVoidRequest(expense)}>
            Void…
          </Button>
        ) : undefined
      }
      footer={
        expense.status === "Approved" && hasVersion ? (
          <>
            <Button variant="secondary" type="button" onClick={() => onEdit(expense.receipt)}>
              Edit
            </Button>
            <Button
              variant="primary"
              type="button"
              disabled={!termId}
              onClick={() => {
                if (termId && expense.updatedAt)
                  showView({
                    name: "publish",
                    receipt: expense.receipt,
                    termId,
                    stamp: expense.updatedAt,
                  });
              }}
            >
              Publish
            </Button>
          </>
        ) : canCorrect ? (
          <Button variant="secondary" type="button" onClick={startCorrect}>
            Correct…
          </Button>
        ) : undefined
      }
    >
      <dl className="admin-detail-list">
        <DescriptionRow term="Description">{expense.description}</DescriptionRow>
        <DescriptionRow term="Receipt number">{expense.receipt}</DescriptionRow>
        <DescriptionRow term="Category">
          <OptionLabel list="financeCategories" value={expense.category} />
        </DescriptionRow>
        <DescriptionRow term="Project">
          {projectTitle ?? (
            // Visual F8: absence reads muted so it never competes with values.
            <span className="fin-desc__receipt">No linked project</span>
          )}
        </DescriptionRow>
        <DescriptionRow term="Date of purchase">
          {formatExpenseDate(expense.transactedOn)}
        </DescriptionRow>
        <DescriptionRow term="Amount">{formatMoney(expense.amountCents)}</DescriptionRow>
        <DescriptionRow term="Status">
          <StatusChip tone={STATUS_TONE[expense.status]}>{STATUS_LABEL[expense.status]}</StatusChip>
        </DescriptionRow>
        {expense.postedOn && expense.status !== "Approved" ? (
          // Council F7: fixture seeds postedOn on never-published Approved
          // rows, which then reads "Not yet public / Published on …" — a
          // direct contradiction. Publish date shows only once public
          // (Published, or Voided-after-publish via history).
          <DescriptionRow term="Published on">{formatExpenseDate(expense.postedOn)}</DescriptionRow>
        ) : null}
        <DescriptionRow term="Receipt file">
          {safeReceiptPath ? (
            // Security S6: the path arrives from the reader data, so it is
            // rendered only when it points at one of the upload roots this app
            // serves. Anything else is dropped rather than becoming an
            // arbitrary outbound link.
            <a href={safeReceiptPath} target="_blank" rel="noreferrer">
              {/* Visual F4: announce the new-tab behavior to AT + sighted
                  users; the hover-only underline contract is unchanged. */}
              Open receipt file<span className="admin-kit-sr-only"> (opens in new tab)</span>
              <span aria-hidden="true"> ↗</span>
            </a>
          ) : (
            // Visual F8: absence reads muted so it never competes with values.
            <span className="fin-desc__receipt">No file attached</span>
          )}
        </DescriptionRow>
        {expense.status === "Voided" ? (
          <>
            <DescriptionRow term="Void reason">
              {expense.voidReason ?? <span className="fin-desc__receipt">No reason recorded</span>}
            </DescriptionRow>
            {expense.voidedAt ? (
              <DescriptionRow term="Voided on">
                {/* Adversary FIN-J1: never slice the UTC day; use the Manila date. */}
                {formatAuditDate(expense.voidedAt)}
              </DescriptionRow>
            ) : null}
          </>
        ) : null}
      </dl>
      {!hasVersion ? (
        <div className="fin-detail-note">
          <p>Reload this expense before making changes.</p>
          <Button variant="secondary" onClick={() => router.refresh()}>
            Reload
          </Button>
        </div>
      ) : null}
      {expense.status === "Published" ? (
        <p className="fin-detail-note">
          Public expenses can&rsquo;t be edited.{" "}
          {canCorrect
            ? "Use Correct to review and save a correction with a reason, or void it and log a corrected one."
            : "Void it and log a corrected one."}
        </p>
      ) : null}
      {expense.status === "Voided" ? (
        <p className="fin-detail-note">
          Voided expenses can&rsquo;t be corrected. Log a corrected expense instead.
        </p>
      ) : null}
    </Dialog>
  );
}

export function ExpenseVoidDialog({
  expense,
  open,
  onOpenChange,
  onVoided,
}: {
  expense: AdminExpense;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onVoided: () => void;
}) {
  const router = useRouter();
  const notify = useToast();
  const [pending, setPending] = useState(false);
  const inflight = useRef(false);
  const [voidError, setVoidError] = useState<string | null>(null);

  async function confirm(reason: string) {
    if (Array.from(reason.trim()).length > 200) {
      setVoidError("Use no more than 200 characters.");
      return { ok: false as const, error: "Use no more than 200 characters." };
    }
    if (inflight.current) return { ok: false as const, error: "A void is already pending." };
    inflight.current = true;
    setPending(true);
    setVoidError(null);
    try {
      const result = await voidExpenseAction(
        null,
        buildVoidFormData(expense.receipt, reason, expense.updatedAt),
      );
      if (!result.ok) {
        const error = result.error.fieldErrors?.reason ?? result.error.message;
        setVoidError(error);
        return { ok: false as const, error };
      }
      notify(`Expense voided${testModeSuffix(result.mode)}`, { tone: "success" });
      router.refresh();
      onVoided();
      return { ok: true as const };
    } catch {
      const error =
        "The void could not be confirmed. Your reason is kept. Reload to check its status before trying again.";
      setVoidError(error);
      return { ok: false as const, error };
    } finally {
      setPending(false);
      inflight.current = false;
    }
  }

  return (
    <ReasonDialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
      title={`Void ${expense.receipt}?`}
      summary={
        <>
          <p>
            {expense.description} ({formatMoney(expense.amountCents)}) will leave the public ledger
            and the balance will move. Students will no longer see it. A reason is required and
            stays in history.
          </p>
          {/* Visual F9 + adversary FIN-F: disclose the 10-char minimum and
              the server-side 200-char cap up front instead of only via the
              submit error. */}
          <p className="fin-detail-note">Voiding accepts 10 to 200 characters.</p>
          {voidError ? (
            <>
              <div id="fin-void-error" tabIndex={-1} />
              <ErrorSummary errors={[{ fieldId: "fin-void-error", message: voidError }]} />
              <Button variant="secondary" type="button" onClick={() => router.refresh()}>
                Reload
              </Button>
            </>
          ) : null}
        </>
      }
      confirmLabel="Void expense"
      tone="danger"
      maxLength={200}
      pending={pending}
      onConfirm={confirm}
    />
  );
}
