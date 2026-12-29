"use client";

import { PermanentDeleteButton } from "@/components/admin/ui/permanent-delete-button";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { unstable_rethrow, useRouter } from "next/navigation";
import {
  Button,
  Card,
  DateField,
  Dialog,
  DialogStack,
  ErrorSummary,
  resolveStatus,
  FormActions,
  HistoryView,
  SelectField,
  StatusChip,
  TextareaField,
  TextField,
  useDialogStack,
  useToast,
  useUnsavedChangesGuard,
} from "@/components/admin/ui";
import { readTermsForReviewAction } from "./read-terms-for-review";
import { currentReviewVersion, olderVersion, useReviewVersion } from "./review-version";
import {
  TERM_SEMESTERS,
  isConsecutiveAcademicYear,
  isIsoDate,
  termId,
  termLabel,
  type AdminTerm,
  type TermSemester,
} from "@/domain/terms";
import type { AuditEntry } from "@/server/admin/store";
import type { AdminResult } from "@/server/admin/result";
import { loadEntityHistoryPageAction } from "@/server/admin/actions/history";
import { formatAdminDate } from "@/components/admin/shared/format-date";

export function termPickerLabel(term: AdminTerm) {
  return `${term.semester} · AY ${term.academicYear.replace(/(\d{4})-(\d{4})/, "$1–$2")}`;
}

export function termStatus(term: AdminTerm) {
  return term.publicationStatus ?? (term.isPublished ? "published" : "archived");
}

export function termMetaLine(
  term: Pick<AdminTerm, "academicYear" | "startsOn" | "endsOn">,
): string {
  const year = `AY ${term.academicYear.replace(/(\d{4})-(\d{4})/, "$1–$2")}`;
  return `${year} · ${formatAdminDate(term.startsOn)} – ${formatAdminDate(term.endsOn)}`;
}

export function TermPicker({
  terms,
  selected,
  onChange,
}: {
  terms: readonly AdminTerm[];
  selected: AdminTerm;
  onChange: (id: string) => void;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const search = useRef({ text: "", time: 0 });

  function close(restore = false) {
    setOpen(false);
    if (restore) trigger.current?.focus({ preventScroll: true });
  }

  function show() {
    setActive(
      Math.max(
        0,
        terms.findIndex((term) => term.id === selected.id),
      ),
    );
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    list.current?.focus({ preventScroll: true });
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  useEffect(() => {
    if (open)
      document
        .getElementById(`${id}-option-${active}`)
        ?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, [active, id, open]);

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    let next = active;
    if (event.key === "ArrowDown") next = Math.min(terms.length - 1, active + 1);
    else if (event.key === "ArrowUp") next = Math.max(0, active - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = terms.length - 1;
    else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const term = terms[active];
      if (term) onChange(term.id);
      close(true);
      return;
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now();
      search.current = {
        text:
          (now - search.current.time < 500 ? search.current.text : "") + event.key.toLowerCase(),
        time: now,
      };
      const match = terms.findIndex((term) =>
        termPickerLabel(term).toLowerCase().startsWith(search.current.text),
      );
      if (match >= 0) next = match;
    } else return;
    event.preventDefault();
    setActive(next);
  }

  return (
    <div
      ref={root}
      className="admin-kit-field admin-term-picker"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
    >
      <label id={`${id}-label`} htmlFor={`${id}-trigger`} className="admin-kit-field__label">
        Term
      </label>
      <button
        ref={trigger}
        id={`${id}-trigger`}
        type="button"
        className="admin-kit-field__control admin-term-picker-trigger"
        aria-labelledby={`${id}-label ${id}-value`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        onClick={() => (open ? close() : show())}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            show();
          }
        }}
      >
        <span id={`${id}-value`}>{termPickerLabel(selected)}</span>
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          aria-hidden="true"
        >
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>
      {open ? (
        <div
          ref={list}
          id={`${id}-list`}
          role="listbox"
          tabIndex={0}
          aria-labelledby={`${id}-label`}
          aria-activedescendant={`${id}-option-${active}`}
          className="admin-term-picker-list"
          onKeyDown={keyDown}
        >
          {terms.map((term, index) => (
            <div
              key={term.id}
              id={`${id}-option-${index}`}
              role="option"
              aria-selected={term.id === selected.id}
              data-active={active === index}
              data-term-option={term.id}
              className="admin-term-picker-option"
              onClick={() => {
                onChange(term.id);
                close(true);
              }}
            >
              <span>{termPickerLabel(term)}</span>
              <StatusChip
                tone={term.isCurrent ? "info" : resolveStatus("term", termStatus(term)).tone}
              >
                {term.isCurrent ? "Current" : resolveStatus("term", termStatus(term)).label}
              </StatusChip>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export type TermOperation = "create" | "update" | "publish" | "current" | "archive" | "restore";
type TermView = AdminTerm & {
  label?: string;
  updatedAt?: string;
  publicationStatus?: "draft" | "published" | "archived";
};
type Draft = {
  label: string;
  semester: string;
  academicYear: string;
  startsOn: string;
  endsOn: string;
  reason: string;
};
const blank: Draft = {
  label: "",
  semester: "First Semester",
  academicYear: "",
  startsOn: "",
  endsOn: "",
  reason: "",
};
const correctionFields = [
  { key: "label", label: "Term name / label" },
  { key: "semester", label: "Semester" },
  { key: "academicYear", label: "School year" },
  { key: "startsOn", label: "Start date", format: formatAdminDate },
  { key: "endsOn", label: "End date", format: formatAdminDate },
] as const;
export function TermCorrectionChanges({ before, after }: { before: Draft; after: Draft }) {
  const changed = correctionFields.filter(({ key }) => before[key] !== after[key]);
  if (changed.length === 0) return <p>No term fields changed.</p>;
  return (
    <ul aria-label="Changed term fields">
      {changed.map((field) => {
        const { key, label } = field;
        const format = (value: string) =>
          value.trim() === "" ? "Not set" : "format" in field ? field.format(value) : value;
        return (
          <li key={key}>
            <strong>{label}:</strong> <span className="admin-kit-sr-only">Before: </span>
            <del>{format(before[key])}</del> <span aria-hidden="true">→</span>{" "}
            <span className="admin-kit-sr-only">After: </span>
            <ins>{format(after[key])}</ins>
          </li>
        );
      })}
    </ul>
  );
}
type Unmatched = {
  kind: "missing" | "collision";
  rows: readonly AdminTerm[];
  floor: string | undefined;
};
type Recovery =
  "required" | "conflict" | "loading" | "failed" | { term: AdminTerm | null } | Unmatched;

function consistentVersion(row: AdminTerm, previous?: AdminTerm) {
  if (!row.updatedAt || !Number.isFinite(Date.parse(row.updatedAt))) return false;
  if (!previous?.updatedAt) return true;
  if (row.updatedAt !== previous.updatedAt) return !olderVersion(row.updatedAt, previous.updatedAt);
  return (
    correctionFields.every(({ key }) => previous[key] === row[key]) &&
    termStatus(previous) === termStatus(row) &&
    previous.isCurrent === row.isCurrent &&
    previous.openingCents === row.openingCents
  );
}

// Only a coherent list can establish that the original term is absent.
function consistentTerms(rows: readonly AdminTerm[], known: readonly AdminTerm[]) {
  const byId = new Map(known.map((term) => [term.id, term]));
  const ids = new Set<string>();
  const slots = new Set<string>();
  for (const row of rows) {
    const slot = termId(row.academicYear, row.semester);
    if (
      !row.id?.trim() ||
      ids.has(row.id) ||
      slots.has(slot) ||
      !TERM_SEMESTERS.includes(row.semester) ||
      !isConsecutiveAcademicYear(row.academicYear) ||
      !isIsoDate(row.startsOn) ||
      !isIsoDate(row.endsOn) ||
      row.startsOn > row.endsOn ||
      !consistentVersion(row, byId.get(row.id))
    )
      return false;
    ids.add(row.id);
    slots.add(slot);
  }
  return true;
}

function matchesDraft(term: AdminTerm, draft: Draft) {
  return correctionFields.every(({ key }) => term[key] === draft[key].trim());
}

const subscribe = () => () => {};
function TermAction({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <span className="admin-terms-action">
      <Button type="button" variant="secondary" onClick={onClick}>
        {label}
      </Button>
    </span>
  );
}

export function TermsSection({
  initial,
  unavailable,
  allowCorrections,
  action,
}: {
  initial: readonly TermView[];
  audit: readonly AuditEntry[];
  unavailable: boolean;
  allowCorrections: boolean;
  action: (operation: TermOperation, form: FormData) => Promise<AdminResult<AdminTerm>>;
}) {
  const router = useRouter();
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const toast = useToast();
  const dialogHost = mounted ? document.querySelector(".admin-shell") : null;
  const stack = useDialogStack();
  const [selected, setSelected] = useState<TermView | null>(null);
  const [pickedId, setPickedId] = useState(
    () => initial.find((term) => term.isCurrent)?.id ?? initial[0]?.id,
  );
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const [verified, setVerified] = useState<AdminTerm | null>(null);
  // Use the guarded list immediately on local dismissal, even while the page
  // still includes a term that has since been removed.
  const [reviewedList, setReviewedList] = useState<{
    pageVersion: string;
    rows: readonly AdminTerm[];
  } | null>(null);
  const pageVersion = JSON.stringify(initial.map(({ id, updatedAt }) => [id, updatedAt]));
  const page = reviewedList?.pageVersion === pageVersion ? reviewedList.rows : initial;
  // Keep the reviewed CAS stamp while the page refresh catches up.
  const pageTerm = page.find((term) => term.id === verified?.id);
  const terms =
    verified?.updatedAt &&
    pageTerm?.updatedAt &&
    olderVersion(pageTerm.updatedAt, verified.updatedAt)
      ? page.map((term) => (term.id === verified.id ? verified : term))
      : page;
  const picked =
    recovery || unavailable
      ? undefined
      : (terms.find((term) => term.id === pickedId) ??
        terms.find((term) => term.isCurrent) ??
        terms[0]);
  const [operation, setOperation] = useState<TermOperation>("create");
  const [draft, setDraft] = useState<Draft>(blank);
  const [baseline, setBaseline] = useState<Draft>(blank);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();
  const [paused, setPaused] = useState(false);
  const saving = useRef(false);
  const reading = useRef(false);
  const recoveryPanel = useRef<HTMLDivElement>(null);
  const subject =
    selected?.id ??
    (pending || recovery ? termId(draft.academicYear.trim(), draft.semester as TermSemester) : "");
  const incoming = terms.find((term) => term.id === subject);
  const floor = useReviewVersion(subject, selected?.updatedAt, incoming?.updatedAt);
  const result = recovery && typeof recovery === "object" ? recovery : null;
  const readback = result && "term" in result ? result : null;
  const unmatched = result && "kind" in result ? result : null;
  const saved = readback?.term;
  const sameSlot = (term: AdminTerm) =>
    term.semester === draft.semester && term.academicYear === draft.academicYear.trim();
  // On creation the existing occupant may have a different, permanent ID.
  const occupant = !selected && subject ? terms.find(sameSlot) : undefined;
  const collision = unmatched?.kind === "collision" ? unmatched.rows.find(sameSlot) : undefined;
  const occupantId = collision?.id ?? occupant?.id;
  const occupantFloor = useReviewVersion(
    occupantId ?? "",
    occupant?.id === occupantId ? occupant?.updatedAt : undefined,
    collision?.updatedAt,
  );
  // No row version can prove absence. Require another guarded read if
  // a newer version arrived while this one was pending or under review.
  const stale = unmatched
    ? unmatched.floor !== floor ||
      (!!collision && !currentReviewVersion(collision.updatedAt, occupantFloor)) ||
      !consistentTerms(unmatched.rows, terms)
    : !!readback &&
      ((!!floor && !currentReviewVersion(saved?.updatedAt, floor)) ||
        (!!saved && !consistentVersion(saved, incoming)));
  const [confirmation, setConfirmation] = useState<Unmatched | null>(null);
  const confirming = !!unmatched && confirmation === unmatched && !stale;
  const keepReviewing = useRef<HTMLButtonElement>(null);
  const discardLocal = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<"picker" | "discard" | null>(null);
  const controls = useRef<HTMLDivElement>(null);
  const addTerm = useRef<HTMLButtonElement>(null);
  const retryList = useRef<HTMLButtonElement>(null);
  const unchanged = !!saved && !!selected && saved.updatedAt === selected.updatedAt;
  const canContinue = unchanged || (!selected && !saved);
  const resume = useRef<HTMLButtonElement>(null);
  const resumeEditing = useRef(false);
  const submitButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (returnFocus.current === "picker") {
      returnFocus.current = null;
      (
        controls.current?.querySelector<HTMLButtonElement>('button[aria-haspopup="listbox"]') ??
        addTerm.current ??
        retryList.current
      )?.focus();
    } else if (paused) resume.current?.focus();
    else if (confirming) keepReviewing.current?.focus();
    else if (returnFocus.current === "discard" && discardLocal.current) {
      returnFocus.current = null;
      discardLocal.current.focus();
    } else if (recovery && recovery !== "loading") recoveryPanel.current?.focus();
    else if (resumeEditing.current) {
      resumeEditing.current = false;
      const form = submitButton.current?.form;
      (form?.querySelector<HTMLElement>("input, textarea") ?? submitButton.current)?.focus();
    }
  }, [recovery, paused, stale, confirming]);

  async function reloadTerms() {
    if (reading.current) return;
    reading.current = true;
    setRecovery("loading");
    try {
      const rows = await readTermsForReviewAction();
      const found = rows.find((term) => term.id === subject);
      if (
        !consistentTerms(rows, terms) ||
        (found && selected && !consistentVersion(found, selected))
      ) {
        setRecovery("failed");
      } else if (selected && !found) {
        setRecovery({ kind: "missing", rows, floor });
      } else if (!selected && (found ? !sameSlot(found) : rows.some(sameSlot))) {
        // Editing can move a term without changing its ID. Never adopt a
        // different identity as the result of this create.
        setRecovery({ kind: "collision", rows, floor });
      } else {
        setRecovery({ term: found ?? null });
      }
    } catch (error) {
      unstable_rethrow(error);
      setRecovery("failed");
    } finally {
      reading.current = false;
    }
  }

  function cancelDiscard() {
    returnFocus.current = "discard";
    setConfirmation(null);
  }

  function discardLocalDraft() {
    if (!unmatched || !confirming || reading.current) return;
    returnFocus.current = "picker";
    saving.current = false;
    const { rows } = unmatched;
    setReviewedList({ pageVersion, rows });
    if (!rows.some((term) => term.id === pickedId))
      setPickedId(rows.find((term) => term.isCurrent)?.id ?? rows[0]?.id ?? "");
    setVerified(null);
    setSelected(null);
    setDraft(blank);
    setBaseline(blank);
    setConfirmation(null);
    setRecovery(null);
    stack.reset();
  }

  function finishReview(keep: boolean) {
    if (!readback || stale || (keep && !canContinue)) return;
    setRecovery(null);
    saving.current = false;
    if (keep) {
      resumeEditing.current = true;
    } else {
      if (saved) {
        setVerified(saved);
        setPickedId(saved.id);
      }
      stack.reset();
      router.refresh();
    }
  }

  const editing = operation === "create" || operation === "update";
  const correction = operation === "update" && selected && termStatus(selected) !== "draft";
  const review = stack.current?.id === "review";
  const dirty = stack.depth > 0 && JSON.stringify(draft) !== JSON.stringify(baseline);
  useUnsavedChangesGuard(dirty || !!recovery);
  const status = termStatus;
  const close = () => {
    if (pending) return;
    if (confirming) {
      cancelDiscard();
      return;
    }
    if (recovery) {
      setPaused(true);
      return;
    }
    if (stack.current?.id === "discard") {
      stack.pop();
      return;
    }
    if (dirty) stack.push({ id: "discard", title: "Discard unsaved term changes?", body: null });
    else stack.reset();
  };
  const open = (op: TermOperation, term: TermView | null = null) => {
    if (recovery || saving.current) return;
    setSelected(term);
    setOperation(op);
    setError(null);
    setFields({});
    const next = term
      ? {
          label: term.label || termLabel(term),
          semester: term.semester,
          academicYear: term.academicYear,
          startsOn: term.startsOn,
          endsOn: term.endsOn,
          reason: "",
        }
      : { ...blank };
    setDraft(next);
    setBaseline(next);
    const titles = {
      create: "Add term",
      update: term && status(term) === "draft" ? "Edit term" : "Correct term",
      publish: "Publish term?",
      current: "Set as current term?",
      archive: "Archive term?",
      restore: "Restore term?",
    };
    stack.reset({ id: op, title: titles[op], body: null });
  };
  const change = (key: keyof Draft, value: string) => {
    if (recovery || saving.current) return;
    setDraft((d) => ({ ...d, [key]: value }));
    if (fields[key] && !Object.entries(fields).some(([name, message]) => name !== key && message)) {
      setError(null);
    }
    setFields((f) => ({ ...f, [key]: "" }));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    // Portals keep React ancestry: isolate the term form from the Settings save form.
    event.stopPropagation();
    if (pending || recovery || saving.current) return;
    if (correction && !review) {
      setError(null);
      setFields({});
      stack.push({ id: "review", title: "Review term correction", body: null });
      return;
    }
    setError(null);
    setFields({});
    const form = new FormData();
    if (selected) {
      form.set("id", selected.id);
      form.set("expectedUpdatedAt", selected.updatedAt ?? "");
    }
    if (operation === "create" || operation === "update") {
      for (const key of ["label", "semester", "academicYear", "startsOn", "endsOn"] as const)
        form.set(key, draft[key]);
    }
    if (
      operation === "archive" ||
      (operation === "update" && selected && status(selected) !== "draft")
    )
      form.set("reason", draft.reason);
    saving.current = true;
    startTransition(async () => {
      let result: AdminResult<AdminTerm>;
      try {
        result = await action(operation, form);
      } catch (error) {
        unstable_rethrow(error);
        setRecovery("required");
        return;
      }
      if (
        !result.ok &&
        (result.error.code === "upstream_error" ||
          result.error.mutationApplied ||
          result.error.code === "conflict")
      ) {
        setRecovery(selected && result.error.code === "conflict" ? "conflict" : "required");
        return;
      }
      saving.current = false;
      if (!result.ok) {
        if (review && correctionFields.some(({ key }) => result.error.fieldErrors?.[key])) {
          stack.pop();
        }
        setError(result.error.message);
        setFields(result.error.fieldErrors ?? {});
        return;
      }
      stack.reset();
      setPickedId(result.data.id);
      setError(null);
      toast(result.mode === "sandbox" ? "Saved in test mode" : "Term saved");
      router.refresh();
    });
  };
  const discarding = stack.current?.id === "discard";
  const reasonNeeded = operation === "archive" || (correction && review);
  const fieldErrors = Object.entries(fields).filter(
    ([key, message]) =>
      message &&
      (key === "reason"
        ? reasonNeeded
        : editing && !review && correctionFields.some((field) => field.key === key)),
  );
  const titles = {
    create: "Add term",
    update: "Save changes",
    publish: "Publish",
    current: "Set as current",
    archive: "Archive",
    restore: "Restore",
  };
  const view = stack.current
    ? {
        ...stack.current,
        title: confirming ? "Discard this local term draft?" : stack.current.title,
        showBack: false,
        body: discarding ? (
          <p>Keep editing, or discard these unsaved term changes and close the form.</p>
        ) : (
          <form
            id="term-management-form"
            onSubmit={submit}
            className="admin-settings-fields"
            inert={pending}
            aria-busy={pending}
          >
            {recovery ? (
              <div
                ref={recoveryPanel}
                tabIndex={-1}
                className="admin-settings-fields"
                style={{ overflowWrap: "anywhere" }}
              >
                <p role="alert">
                  {recovery === "conflict"
                    ? "This term changed. Reload and review before saving."
                    : "Could not confirm the save."}{" "}
                  Copy any edits you need from this form before closing.
                </p>
                {unmatched && !stale ? (
                  <>
                    <p role="status">
                      {unmatched.kind === "missing"
                        ? "Could not read the original term. It is missing from the refreshed list and may have been moved to Trash."
                        : "A different term uses this school year and semester or term ID. We could not confirm that your term was created."}
                    </p>
                    {confirming ? (
                      <p>
                        This discards only the local term draft. It cannot undo a save that may have
                        completed. Your other Settings edits will stay here.
                      </p>
                    ) : (
                      <div className="admin-settings-dialog-actions">
                        <Button type="button" onClick={reloadTerms}>
                          Reload term list
                        </Button>
                        <Button
                          type="button"
                          ref={discardLocal}
                          variant="danger-ghost"
                          onClick={() => setConfirmation(unmatched)}
                        >
                          Discard local draft
                        </Button>
                      </div>
                    )}
                  </>
                ) : readback && !stale ? (
                  <>
                    <p role="status">
                      {saved ? (
                        <>
                          Saved term: {saved.label} · {termPickerLabel(saved)} ·{" "}
                          {formatAdminDate(saved.startsOn)} – {formatAdminDate(saved.endsOn)} ·{" "}
                          {saved.isCurrent ? "Current" : termStatus(saved)}.{" "}
                          {unchanged
                            ? "The saved version is unchanged."
                            : editing && matchesDraft(saved, draft)
                              ? "The saved details match your form. Do not submit them again."
                              : "Compare this version with your form. Copy any edits you need before using it."}
                        </>
                      ) : (
                        "No term with this school year and semester was found. Review your draft before trying again."
                      )}
                    </p>
                    <div className="admin-settings-dialog-actions">
                      {canContinue && (
                        <Button onClick={() => finishReview(true)}>Continue editing</Button>
                      )}
                      <Button onClick={() => finishReview(false)}>
                        {saved ? "Use saved term" : "Discard draft"}
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <p role="status">
                      {recovery === "failed" || stale
                        ? "Could not read the latest version of this term. Reload again when the list is available."
                        : "Reload the term list to compare it with your form."}
                    </p>
                    <div className="admin-settings-dialog-actions">
                      <Button loading={recovery === "loading"} onClick={reloadTerms}>
                        Reload term list
                      </Button>
                    </div>
                  </>
                )}
              </div>
            ) : error ? (
              fieldErrors.length ? (
                <ErrorSummary
                  title={error}
                  errors={fieldErrors.map(([key, message]) => ({
                    id: `term-management-${key}`,
                    message,
                  }))}
                />
              ) : (
                <p role="alert">{error}</p>
              )
            ) : null}
            {editing && !review ? (
              <>
                <TextField
                  id="term-management-label"
                  readOnly={!!recovery}
                  label="Term name / label"
                  required
                  maxLength={draft.label.length >= 96 ? 120 : undefined}
                  value={draft.label}
                  error={fields.label}
                  onChange={(e) => change("label", e.target.value.slice(0, 120))}
                />
                <SelectField
                  id="term-management-semester"
                  disabled={!!recovery}
                  label="Semester"
                  required
                  value={draft.semester}
                  error={fields.semester}
                  onChange={(e) => change("semester", e.target.value)}
                >
                  {TERM_SEMESTERS.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </SelectField>
                <TextField
                  id="term-management-academicYear"
                  readOnly={!!recovery}
                  label="School year"
                  required
                  placeholder="2027-2028"
                  pattern="[0-9]{4}-[0-9]{4}"
                  hint="Use consecutive years, such as 2027-2028."
                  value={draft.academicYear}
                  error={fields.academicYear}
                  onChange={(e) => change("academicYear", e.target.value)}
                />
                <DateField
                  id="term-management-startsOn"
                  readOnly={!!recovery}
                  label="Start date"
                  required
                  value={draft.startsOn}
                  error={fields.startsOn}
                  onChange={(e) => change("startsOn", e.target.value)}
                />
                <DateField
                  id="term-management-endsOn"
                  readOnly={!!recovery}
                  label="End date"
                  required
                  min={draft.startsOn}
                  value={draft.endsOn}
                  error={fields.endsOn}
                  onChange={(e) => change("endsOn", e.target.value)}
                />
                {operation === "create" ? (
                  <p className="admin-settings-hint">New terms stay hidden until published.</p>
                ) : null}
              </>
            ) : (
              <>
                {review ? (
                  <TermCorrectionChanges
                    before={{ ...baseline, label: selected?.label ?? "" }}
                    after={{
                      ...draft,
                      label: draft.label.trim(),
                      academicYear: draft.academicYear.trim(),
                    }}
                  />
                ) : (
                  selected && (
                    <p>
                      {selected.label ? `${selected.label} · ` : ""}
                      {termPickerLabel(selected)}
                    </p>
                  )
                )}
                <p>
                  {operation === "current"
                    ? "The public site will default to this term. The previous term stays published."
                    : operation === "archive"
                      ? selected && status(selected) === "draft"
                        ? "This draft will stay hidden. Restoring it later will publish it. Records and history are kept."
                        : "This hides the term and its content. Records and history are kept."
                      : operation === "restore"
                        ? "Restoring publishes this term, even if it was archived as a draft. Its published content becomes public."
                        : review
                          ? "Review these changes before saving the correction."
                          : "This term and its published content become public. Use Set as current to make it the default."}
                </p>
              </>
            )}
            {reasonNeeded ? (
              <TextareaField
                id="term-management-reason"
                readOnly={!!recovery}
                label={correction ? "Correction reason" : "Archive reason"}
                required
                minLength={10}
                maxLength={draft.reason.length >= 400 ? 500 : undefined}
                value={draft.reason}
                error={fields.reason}
                hint="Use 10–500 characters. Your reason is saved in history."
                onChange={(e) => change("reason", e.target.value.slice(0, 500))}
              />
            ) : null}
          </form>
        ),
        footer: confirming ? (
          <div className="admin-settings-dialog-actions admin-terms-discard-actions">
            <Button type="button" data-dialog-cancel="" ref={keepReviewing} onClick={cancelDiscard}>
              Keep reviewing
            </Button>
            <Button type="button" variant="danger-ghost" onClick={discardLocalDraft}>
              Discard draft and close
            </Button>
          </div>
        ) : discarding ? (
          <div className="admin-settings-dialog-actions admin-terms-discard-actions">
            <Button
              type="button"
              variant="secondary"
              data-dialog-cancel=""
              onClick={() => stack.pop()}
            >
              Keep editing
            </Button>
            <Button type="button" variant="danger-ghost" onClick={() => stack.reset()}>
              Discard changes
            </Button>
          </div>
        ) : (
          <FormActions
            dirty={dirty}
            saving={pending}
            secondary={
              <>
                {review && !recovery ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={pending}
                    onClick={() => {
                      setError(null);
                      setFields({});
                      stack.pop();
                    }}
                  >
                    Back to editing
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  data-dialog-cancel=""
                  disabled={pending}
                  onClick={close}
                >
                  {recovery ? "Review later" : "Cancel"}
                </Button>
              </>
            }
          >
            {correction && !review ? (
              <Button
                disabled={!!recovery}
                form="term-management-form"
                type="submit"
                variant="primary"
              >
                Review correction
              </Button>
            ) : (
              <Button
                form="term-management-form"
                type="submit"
                ref={submitButton}
                variant={operation === "archive" ? "danger-ghost" : "primary"}
                disabled={!!recovery}
                loading={pending}
              >
                {review ? "Save correction" : titles[operation]}
              </Button>
            )}
          </FormActions>
        ),
      }
    : null;
  const rendered = view
    ? { ...stack, current: view, stack: stack.stack.map((v) => (v.id === view.id ? view : v)) }
    : stack;
  return (
    <>
      <Card
        id="terms"
        title="Terms"
        actions={
          !unavailable &&
          !recovery && (
            <Button
              type="button"
              variant="primary"
              ref={addTerm}
              icon={<span>+</span>}
              onClick={() => open("create")}
            >
              Add term
            </Button>
          )
        }
      >
        {unavailable ? (
          <>
            <p role="alert">The term list could not be loaded.</p>
            <Button
              type="button"
              ref={retryList}
              variant="secondary"
              onClick={() => router.refresh()}
            >
              Retry
            </Button>
          </>
        ) : null}
        <div ref={controls} className="admin-settings-fields">
          {recovery ? (
            <Button ref={resume} onClick={() => setPaused(false)}>
              Review term save
            </Button>
          ) : null}
          {picked ? <TermPicker terms={terms} selected={picked} onChange={setPickedId} /> : null}
          {picked ? (
            <section
              data-term-id={picked.id}
              className="admin-terms-row"
              aria-label={picked.label || termLabel(picked)}
            >
              <h3>
                {picked.label || picked.semester}{" "}
                <StatusChip
                  tone={picked.isCurrent ? "info" : resolveStatus("term", status(picked)).tone}
                >
                  {picked.isCurrent ? "Current" : resolveStatus("term", status(picked)).label}
                </StatusChip>
              </h3>
              <p>{termMetaLine(picked)}</p>
              <div className="admin-terms-actions">
                {!picked.isCurrent ? (
                  <PermanentDeleteButton
                    target={{
                      kind: "term",
                      id: picked.id,
                      label: picked.label || termLabel(picked),
                      version: picked.updatedAt,
                    }}
                    onDeleted={() => setPickedId("")}
                  />
                ) : null}
                {picked.updatedAt ? (
                  <>
                    {status(picked) === "draft" || allowCorrections ? (
                      <TermAction
                        label={status(picked) === "draft" ? "Edit" : "Correct"}
                        onClick={() => open("update", picked)}
                      />
                    ) : null}
                    {status(picked) === "draft" ? (
                      <TermAction label="Publish" onClick={() => open("publish", picked)} />
                    ) : null}
                    {status(picked) === "published" && !picked.isCurrent ? (
                      <TermAction label="Set as current" onClick={() => open("current", picked)} />
                    ) : null}
                    {status(picked) === "archived" ? (
                      <TermAction label="Restore" onClick={() => open("restore", picked)} />
                    ) : picked.isCurrent ? null : (
                      <TermAction label="Archive" onClick={() => open("archive", picked)} />
                    )}
                  </>
                ) : (
                  <p>Reload before editing this term.</p>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setSelected(picked);
                    setDraft(blank);
                    setBaseline(blank);
                    setError(null);
                    stack.reset({ id: "history", title: "Term audit history", body: null });
                  }}
                >
                  Term history
                </Button>
              </div>
            </section>
          ) : null}
          {terms.length === 0 && !unavailable && !recovery ? (
            <p>No terms yet. Add a draft to get started.</p>
          ) : null}
        </div>
      </Card>
      {dialogHost
        ? createPortal(
            <div className="admin-settings-term-dialog">
              {stack.current?.id === "history" && selected ? (
                <Dialog
                  open
                  onOpenChange={(open) => {
                    if (!open) close();
                  }}
                  title="Term history"
                >
                  <HistoryView
                    entityKind="term"
                    entityId={selected.id}
                    load={async (cursor) => {
                      const result = await loadEntityHistoryPageAction(
                        "term",
                        selected.id,
                        10,
                        cursor ?? undefined,
                      );
                      if (!result.ok) throw new Error(result.error.message);
                      return { events: [...result.data.events], nextCursor: result.data.cursor };
                    }}
                  />
                </Dialog>
              ) : (
                <DialogStack
                  open={stack.depth > 0 && !paused}
                  initialFocus={discarding ? "cancel" : "title"}
                  onOpenChange={(open) => {
                    if (!open) close();
                  }}
                  stack={rendered}
                />
              )}
            </div>,
            dialogHost,
          )
        : null}
    </>
  );
}
