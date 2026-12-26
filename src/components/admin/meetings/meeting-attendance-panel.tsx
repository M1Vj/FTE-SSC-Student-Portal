"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type {
  AdminAttendanceOption,
  AdminAttendanceStatus,
  AdminMeeting,
} from "@/domain/admin-data";
import {
  Button,
  CorrectionBanner,
  ErrorSummary,
  ReviewCorrection,
  StatusChip,
  useToast,
  useUnsavedChangesGuard,
  type ErrorSummaryItem,
} from "@/components/admin/ui";
import { setAttendanceAction, setAttendanceBulkAction } from "@/server/admin/actions/meetings";
import type { AdminError } from "@/server/admin/result";
import { runAttendanceBatches, type AttendanceChange } from "./attendance-saves";
import {
  attendanceStatusLabel,
  buildAttendanceChanges,
  calculateAttendance,
  focusMeetingError,
  getUnrecordedOfficerIds,
} from "./meeting-helpers";

export const ATTENDANCE_OPTIONS: readonly {
  value: AdminAttendanceStatus;
  label: string;
}[] = [
  { value: "Present", label: "Present" },
  { value: "Late", label: "Late" },
  { value: "Excused", label: "Excused" },
  {
    value: "Unexcused",
    label: "Unexcused",
  },
];

/** Race an action call against a timeout. The call itself cannot be aborted,
 * so a late success still lands server-side (attendance writes are idempotent
 * sets); the timeout only unblocks the UI with an honest message. */
/** Identifies this bundle instance: a hot reload creates a new one, which
 * invalidates pending flags whose continuation no longer exists. */
const HOT_RELOAD_EPOCH = Symbol("meet-attendance-epoch");

function withSaveTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("save-timeout")), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

function timeoutFailure(): AdminError {
  return {
    code: "upstream_error",
    message:
      "Saving is taking longer than expected. Your change may have gone through — wait a moment, then reopen the meeting to check before retrying.",
  };
}

/** Recorded roster, skipping "Not recorded" placeholders. */
function recordedStatuses(meeting: AdminMeeting): Map<string, AdminAttendanceStatus> {
  const map = new Map<string, AdminAttendanceStatus>();
  for (const entry of meeting.attendance ?? []) {
    if (entry.status !== "Not recorded") map.set(entry.officerId, entry.status);
  }
  return map;
}

function errorItems(
  error: AdminError | null,
  targetId: string,
  officerName: (officerId: string) => string | null,
): ErrorSummaryItem[] {
  if (!error) return [];
  const entries = Object.entries(error.fieldErrors ?? {});
  const items: ErrorSummaryItem[] = entries
    .filter(([, message]) => Boolean(message))
    .map(([field, message]) => {
      const name = officerName(field);
      if (name) {
        return {
          fieldId: `meeting-attendance-${field}-Present`,
          label: name,
          message,
        };
      }
      return {
        fieldId: field === "version" || field === "corrections" ? targetId : field,
        label: field,
        message,
      };
    });
  if (items.length === 0) items.push({ id: targetId, message: error.message });
  return items;
}

/** Internal marker so a server refusal is not reported as a transport timeout. */
class CorrectionRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CorrectionRefused";
  }
}

export function MeetingAttendancePanel({
  meeting,
  officers,
  version,
  correctionAllowed = false,
  onSaved,
  onDirtyChange,
}: {
  meeting: AdminMeeting;
  officers: readonly AdminAttendanceOption[];
  /** Loaded meeting version, sent back with every reasoned write (F3). */
  version: string;
  /** Held meeting + corrections on: offer the staged correction session. */
  correctionAllowed?: boolean;
  /** Server-returned meeting after any successful save (dialog lifts the version). */
  onSaved: (updated: AdminMeeting) => void;
  onDirtyChange?: (dirty: boolean, pending: boolean) => void;
}) {
  const router = useRouter();
  // Post-await updates join the server-action transition, which also waits on
  // the route refetch: under a stalled refetch that can take minutes, leaving
  // optimistic UI stuck. Two guarantees keep the roster usable:
  //   1. SAVE_TIMEOUT_MS bounds any settlement; a timed-out request can still
  //      land, so its message asks the officer to reload before retrying;
  //   2. HOT_RELOAD_EPOCH invalidates pending state that belongs to a previous
  //      bundle instance. A dev hot reload keeps component state but drops the
  //      in-flight continuation, which would otherwise leave every radio
  //      disabled forever.
  const SAVE_TIMEOUT_MS = 30000;
  const [pendingEpoch, setPendingEpoch] = useState(HOT_RELOAD_EPOCH);
  const epochCurrent = pendingEpoch === HOT_RELOAD_EPOCH;
  const [officerBusy, setOfficerBusy] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const officerPending = officerBusy && epochCurrent;
  const bulkPending = bulkBusy && epochCurrent;
  // Any interaction under a new epoch is allowed, and clears the stale flags.
  function startBusy(setOfficer: (value: boolean) => void) {
    setPendingEpoch(HOT_RELOAD_EPOCH);
    setOfficer(true);
  }
  const [failure, setFailure] = useState<AdminError | null>(null);
  const notify = useToast();
  const [correcting, setCorrecting] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // Staged draft: only officers the user changed. Never sent until review save.
  const [draft, setDraft] = useState<ReadonlyMap<string, AdminAttendanceStatus>>(new Map());
  const [hasReason, setHasReason] = useState(false);
  const dirty = draft.size > 0 || hasReason;
  const saving = officerPending || bulkPending;
  useUnsavedChangesGuard(dirty || saving);
  useEffect(() => {
    onDirtyChange?.(dirty, saving);
    return () => onDirtyChange?.(false, false);
  }, [dirty, saving, onDirtyChange]);
  // Immediate-mode optimistic overlay for ordinary entries.
  const [requested, setRequested] = useState<ReadonlyMap<string, AdminAttendanceStatus>>(new Map());
  const lastFailure = useRef<AdminError | null>(null);
  // Focus management only (no setState): move focus to the inline errors
  // whenever a new failure lands.
  useEffect(() => {
    if (!failure || failure === lastFailure.current) return;
    lastFailure.current = failure;
    focusMeetingError("meeting-attendance-error");
  }, [failure]);

  const recorded = useMemo(() => recordedStatuses(meeting), [meeting]);
  const savedFocus = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!savedFocus.current) return;
    document.getElementById(savedFocus.current)?.focus({ preventScroll: true });
    savedFocus.current = null;
  }, [meeting]);
  // The dialog keys this panel by meeting id, so a different meeting always
  // remounts with a fresh session and empty draft.

  const visible = useMemo(() => {
    const next = new Map(recorded);
    if (correcting) {
      for (const [id, status] of draft) next.set(id, status);
    } else {
      for (const [id, status] of requested) next.set(id, status);
    }
    return next;
  }, [correcting, draft, recorded, requested]);

  const summary = useMemo(
    () =>
      calculateAttendance(
        officers.map((officer) => ({
          status: visible.get(officer.id) ?? "Not recorded",
        })),
      ),
    [officers, visible],
  );
  const changes = useMemo(
    () => buildAttendanceChanges(officers, recorded, visible),
    [officers, recorded, visible],
  );
  const unrecordedIds = useMemo(
    () =>
      getUnrecordedOfficerIds(
        officers.map((officer) => ({
          id: officer.id,
          status: attendanceStatusLabel(visible.get(officer.id) ?? null),
        })),
      ),
    [officers, visible],
  );

  const officerNames = useMemo(() => {
    const map = new Map(officers.map((officer) => [officer.id, officer.name] as const));
    return (officerId: string): string | null => map.get(officerId) ?? null;
  }, [officers]);
  const failureItems = useMemo(
    () => errorItems(failure, "meeting-attendance-error", officerNames),
    [failure, officerNames],
  );
  // I4: entries the server rejected stay staged. A partial save advances the
  // server version, which the failure does not carry back, so the remaining
  // staged entries cannot be retried from this session: the hint below sends
  // the user to reload and correct the rest.
  const partiallyApplied = failure?.mutationApplied === true;

  async function submitStatus(officerId: string, status: AdminAttendanceStatus) {
    if (correcting) {
      setDraft((current) => {
        if (recorded.get(officerId) === status) {
          if (!current.has(officerId)) return current;
          const next = new Map(current);
          next.delete(officerId);
          return next;
        }
        const next = new Map(current);
        next.set(officerId, status);
        return next;
      });
      return;
    }
    if (officerPending || bulkPending) return;
    startBusy(setOfficerBusy);
    setFailure(null);
    setRequested((current) => new Map(current).set(officerId, status));
    const data = new FormData();
    data.set("meetingId", meeting.id);
    data.set("officerId", officerId);
    data.set("status", status);
    data.set("version", version);
    try {
      const result = await withSaveTimeout(setAttendanceAction(null, data), SAVE_TIMEOUT_MS);
      if (result.ok) {
        notify(result.mode === "sandbox" ? "Saved in test mode" : "Attendance saved", {
          tone: "success",
        });
        // ADV-C9: the optimistic overlay has served its purpose — the server
        // roster (lifted via onSaved) is authoritative from here on.
        setRequested((current) => {
          const next = new Map(current);
          next.delete(officerId);
          return next;
        });
        if (meeting.status === "Held") {
          savedFocus.current = `meeting-attendance-recorded-${officerId}`;
        }
        onSaved(result.data);
      } else {
        // Drop the optimistic overlay so the authoritative roster shows again (F4).
        setRequested((current) => {
          const next = new Map(current);
          next.delete(officerId);
          return next;
        });
        setFailure(result.error);
        if (result.error.code === "conflict") router.refresh();
      }
      setOfficerBusy(false);
    } catch {
      // The request may still land server-side; drop the optimistic overlay
      // and say so honestly instead of leaving the control stuck disabled.
      setRequested((current) => {
        const next = new Map(current);
        next.delete(officerId);
        return next;
      });
      setFailure(timeoutFailure());
      setOfficerBusy(false);
    }
  }

  async function markEveryonePresent() {
    const ids = getUnrecordedOfficerIds(
      officers.map((officer) => ({
        id: officer.id,
        status: attendanceStatusLabel(visible.get(officer.id) ?? null),
      })),
    );
    if (ids.length === 0) return;
    if (correcting) {
      setDraft((current) => {
        const next = new Map(current);
        for (const id of ids) next.set(id, "Present");
        return next;
      });
      return;
    }
    // ONE batched write, never N concurrent submissions (F4). Chunked at
    // the 100-entry server cap like the correction save (ADV-C13).
    if (officerPending || bulkPending) return;
    startBusy(setBulkBusy);
    setFailure(null);
    try {
      const outcome = await postAttendanceChunks(
        ids.map((officerId) => ({
          officerId,
          status: "Present" as AdminAttendanceStatus,
        })),
        null,
        version,
      );
      if (!outcome.ok) {
        setFailure(outcome.error);
        if (outcome.error.code === "conflict") router.refresh();
      } else {
        notify(outcome.mode === "sandbox" ? "Saved in test mode" : "Attendance saved", {
          tone: "success",
        });
        if (meeting.status === "Held") {
          savedFocus.current = "meeting-attendance-summary";
        }
        onSaved(outcome.data);
      }
      setBulkBusy(false);
    } catch {
      setFailure(timeoutFailure());
      setBulkBusy(false);
    }
  }

  // ADV-C4: the correction session moves focus with it. Entry lands on the
  // first officer's current option; a full exit returns focus to the trigger
  // that opened the session, so keyboard users never lose their place.
  const correctTriggerRef = useRef<HTMLButtonElement | null>(null);
  const keepEditingRef = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (confirmDiscard) keepEditingRef.current?.focus();
  }, [confirmDiscard]);

  function focusFirstOption() {
    const first = officers[0];
    if (!first) return;
    const current = draft.get(first.id) ?? recorded.get(first.id) ?? ATTENDANCE_OPTIONS[0].value;
    // The roster re-renders with the session, so wait a frame for the node.
    requestAnimationFrame(() => {
      document.getElementById(`meeting-attendance-${first.id}-${current}`)?.focus();
    });
  }

  function startCorrecting() {
    setDraft(new Map());
    setReviewing(false);
    setConfirmDiscard(false);
    setCorrecting(true);
    focusFirstOption();
  }

  function exitCorrecting() {
    setHasReason(false);
    setDraft(new Map());
    setReviewing(false);
    setConfirmDiscard(false);
    setCorrecting(false);
    requestAnimationFrame(() => correctTriggerRef.current?.focus());
  }

  function cancelCorrecting() {
    if (saving) return;
    if (dirty) {
      setConfirmDiscard(true);
      return;
    }
    exitCorrecting();
  }

  // ADV-C13: the server caps one bulk call at 100 entries. Chunk larger
  // drafts sequentially, chaining the returned version forward like the
  // server does per row, and aggregate per-officer errors across chunks.
  async function postAttendanceChunks(
    entries: readonly AttendanceChange[],
    reason: string | null,
    baseVersion: string,
  ) {
    return runAttendanceBatches(entries, baseVersion, async (chunk, stamp) => {
      const form = new FormData();
      form.set("meetingId", meeting.id);
      form.set("version", stamp);
      if (reason !== null) form.set("reason", reason);
      form.set("entries", JSON.stringify(chunk));
      return withSaveTimeout(setAttendanceBulkAction(null, form), SAVE_TIMEOUT_MS);
    });
  }

  // ONE reasoned save: the staged draft plus the reason and the rendered
  // version go to the server in a single call (visual #1, F1, F2).
  async function saveCorrection(reason: string) {
    if (bulkPending || confirmDiscard || !reviewing) return false;
    startBusy(setBulkBusy);
    setFailure(null);
    // M1: send status VALUES from the staged draft, never display labels.
    const entries = changes.map((change) => ({
      officerId: change.officerId,
      status: (visible.get(change.officerId) ?? "Present") as AdminAttendanceStatus,
    }));
    try {
      const outcome = await postAttendanceChunks(entries, reason, version);
      if (outcome.ok) {
        notify(outcome.mode === "sandbox" ? "Correction saved in test mode" : "Correction saved", {
          tone: "success",
        });
        exitCorrecting();
        onSaved(outcome.data);
        setBulkBusy(false);
        return;
      }
      // A refusal keeps every character the officer typed: the kit
      // ReviewCorrection clears its textarea only when onSave RESOLVES, so
      // record the real failure, release the busy state, then re-throw. The
      // re-thrown marker must not be mistaken for a transport timeout.
      setFailure(outcome.error);
      setBulkBusy(false);
      throw new CorrectionRefused(outcome.error.message);
    } catch (thrown) {
      if (!(thrown instanceof CorrectionRefused)) {
        // Keep the draft; the timed-out request may still land server-side.
        setFailure(timeoutFailure());
        setBulkBusy(false);
      }
      if (thrown instanceof CorrectionRefused) throw thrown;
      throw new Error("Check the meeting before retrying. Your correction may have been saved.");
    }
  }

  // M3: roving tabindex follows keyboard FOCUS (not the checked value), so
  // arrows never strand the tab stop. Focus + arrows wrap around the options.
  const [focusedOption, setFocusedOption] = useState<ReadonlyMap<string, AdminAttendanceStatus>>(
    new Map(),
  );

  function focusOption(officerId: string, value: AdminAttendanceStatus) {
    setFocusedOption((current) => new Map(current).set(officerId, value));
    document.getElementById(`meeting-attendance-${officerId}-${value}`)?.focus();
  }

  function moveOption(officerId: string, optionIndex: number, direction: 1 | -1) {
    const next = (optionIndex + direction + ATTENDANCE_OPTIONS.length) % ATTENDANCE_OPTIONS.length;
    focusOption(officerId, ATTENDANCE_OPTIONS[next].value);
  }

  function renderOfficerRow(officer: AdminAttendanceOption) {
    const current = visible.get(officer.id) ?? null;
    const recordedStatus = recorded.get(officer.id) ?? null;
    const staged = correcting && draft.has(officer.id);
    const locked = past && !correcting && recordedStatus !== null;
    return (
      <li key={officer.id} className="meetings-attendance-row">
        <div className="meetings-attendance-person">
          <strong title={officer.name}>{officer.name}</strong>
          <span title={officer.position}>{officer.position}</span>
        </div>
        {!locked ? (
          <div
            role="radiogroup"
            aria-label={`Attendance for ${officer.name}`}
            className="meetings-segmented"
          >
            {ATTENDANCE_OPTIONS.map((option, optionIndex) => {
              const checked = current === option.value;
              const focused = focusedOption.get(officer.id) ?? current;
              return (
                <button
                  key={option.value}
                  id={`meeting-attendance-${officer.id}-${option.value}`}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  tabIndex={
                    (focused ?? null) === option.value || (!focused && optionIndex === 0) ? 0 : -1
                  }
                  disabled={officerPending || bulkPending}
                  onClick={() => submitStatus(officer.id, option.value)}
                  onFocus={() => {
                    if (focusedOption.get(officer.id) !== option.value) {
                      setFocusedOption((currentMap) =>
                        new Map(currentMap).set(officer.id, option.value),
                      );
                    }
                  }}
                  onKeyDown={(event) => {
                    // Roving tabindex (F10): arrows move focus only and never
                    // commit; Space/Enter activate the focused option natively.
                    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                      event.preventDefault();
                      moveOption(officer.id, optionIndex, 1);
                    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                      event.preventDefault();
                      moveOption(officer.id, optionIndex, -1);
                    } else if (event.key === "Home") {
                      event.preventDefault();
                      focusOption(officer.id, ATTENDANCE_OPTIONS[0].value);
                    } else if (event.key === "End") {
                      event.preventDefault();
                      focusOption(
                        officer.id,
                        ATTENDANCE_OPTIONS[ATTENDANCE_OPTIONS.length - 1].value,
                      );
                    }
                  }}
                  className="meetings-segmented__option"
                  // F9: a staged value must not read as merely recorded. Colour
                  // alone would fail anyone who cannot separate the two blues, so
                  // the staged pill also carries a visible marker and a tick.
                  {...(staged && checked ? { "data-staged": "true" } : {})}
                  aria-describedby={`meeting-attendance-help-${officer.id}`}
                >
                  {option.label}
                  {staged && checked ? (
                    <span className="meetings-segmented__staged" aria-hidden="true">
                      {" "}
                      · staged
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ) : null}
        {/* M5: no per-control live region (one panel summary is live instead);
            the text below is read on focus/browse without interrupting.
            VIS-3: the line names WHICH value it is, so it never reads as a
            stray duplicate of the selected button. */}
        <p
          className="meetings-attendance-feedback"
          id={`meeting-attendance-recorded-${officer.id}`}
          tabIndex={locked ? -1 : undefined}
        >
          {locked ? (
            <span>{attendanceStatusLabel(recordedStatus)}</span>
          ) : current ? (
            <span>
              {staged ? "Staged" : "Recorded"}: {attendanceStatusLabel(current)}
              {staged && recordedStatus && recordedStatus !== current
                ? ` (was ${attendanceStatusLabel(recordedStatus)})`
                : null}
            </span>
          ) : (
            <StatusChip>Not recorded</StatusChip>
          )}
        </p>
        {/* AUD-F7: describedby must be perceivable: the kit visually-hidden
            class keeps it in the accessibility tree (a hidden attribute would
            remove it from AT as well as sight). */}
        {!locked ? (
          <span id={`meeting-attendance-help-${officer.id}`} className="meetings-visually-hidden">
            Use the arrow keys to review options. Press Space to record the focused option.
          </span>
        ) : null}
      </li>
    );
  }

  const total = officers.length;
  const summaryText =
    total === 0 ? "No officers to record." : `${summary.recorded} of ${total} recorded`;
  const past = meeting.status === "Held";
  const hasLockedAttendance =
    past && !correcting && officers.some((officer) => recorded.has(officer.id));

  // Only the explicit discard action can clear a staged correction.
  const discardConfirm =
    confirmDiscard && (correcting || reviewing) ? (
      <div className="meetings-form-error" role="status">
        Discard this correction draft?{" "}
        <Button
          ref={keepEditingRef}
          type="button"
          variant="secondary"
          onClick={() => setConfirmDiscard(false)}
        >
          Keep editing
        </Button>{" "}
        <Button type="button" variant="danger-ghost" disabled={saving} onClick={exitCorrecting}>
          Discard draft
        </Button>
      </div>
    ) : null;

  // The kit owns the reason field. Keep it mounted across Back and Review,
  // then unmount it on successful save or explicit discard.
  const review = correcting ? (
    <div
      className="meetings-attendance-review"
      hidden={!reviewing}
      inert={confirmDiscard || bulkPending}
      onChangeCapture={(event) => {
        if (event.target instanceof HTMLTextAreaElement) setHasReason(!!event.target.value.trim());
      }}
    >
      {/* A nested scroller would squeeze the Save button on narrow screens. */}
      <ReviewCorrection
        changes={changes.map((change) => ({
          label: change.officerName,
          from: change.from,
          to: change.to,
        }))}
        reasonLabel="Reason for this correction"
        onSave={saveCorrection}
        pending={bulkPending}
      />
      <div className="meetings-review-actions">
        <Button
          type="button"
          variant="secondary"
          disabled={bulkPending}
          onClick={() => {
            // I5: leaving review clears the shown failure; the draft itself
            // is untouched, so nothing the user staged is lost.
            setFailure(null);
            setReviewing(false);
          }}
        >
          Back to editing
        </Button>
      </div>
      {reviewing && failureItems.length > 0 ? (
        <div id="meeting-attendance-error" tabIndex={-1}>
          <ErrorSummary errors={failureItems} />
        </div>
      ) : null}
      {failure?.code === "conflict" && !bulkPending ? (
        <p className="meetings-form-error" role="alert">
          This meeting changed while you were correcting. Close and reopen it to reload, then
          correct again.
        </p>
      ) : null}
      {partiallyApplied && failure?.code !== "conflict" && !bulkPending ? (
        <p className="meetings-form-error" role="status">
          Some changes were saved and some were not. Close and reopen the meeting to reload, then
          correct the rest.
        </p>
      ) : null}
    </div>
  ) : null;

  return (
    <section
      aria-label={reviewing ? "Review attendance correction" : "Attendance"}
      className="meetings-attendance-panel"
    >
      {correcting ? (
        <CorrectionBanner onCancel={saving || confirmDiscard ? undefined : cancelCorrecting} />
      ) : null}
      {discardConfirm}
      {review}
      {!reviewing ? (
        <div inert={confirmDiscard} className="meetings-attendance-roster">
          <div className="meetings-attendance-toolbar">
            <p
              id="meeting-attendance-summary"
              tabIndex={-1}
              className="meetings-attendance-summary"
              aria-live="polite"
            >
              <StatusChip>{summaryText}</StatusChip>
            </p>
            {unrecordedIds.length > 0 ? (
              <Button
                type="button"
                variant="secondary"
                disabled={officerPending || bulkPending}
                onClick={markEveryonePresent}
              >
                {correcting ? "Stage everyone as present" : "Mark everyone present"}
              </Button>
            ) : null}
          </div>
          {hasLockedAttendance ? (
            <div className="meetings-attendance-lock">
              <p>
                {correctionAllowed
                  ? "Recorded attendance is locked. Correcting stages attendance as a draft; details and the agenda stay locked. Nothing is saved until you review and save with a reason."
                  : "Recorded attendance is locked. Turn on corrections in Settings to change it."}
              </p>
              {correctionAllowed ? (
                <Button
                  type="button"
                  variant="primary"
                  onClick={startCorrecting}
                  ref={correctTriggerRef}
                  disabled={officerPending || bulkPending}
                >
                  Correct attendance…
                </Button>
              ) : null}
            </div>
          ) : null}
          {failureItems.length > 0 && !correcting ? (
            <div id="meeting-attendance-error" tabIndex={-1}>
              <ErrorSummary errors={failureItems} />
            </div>
          ) : null}
          {partiallyApplied && !correcting ? (
            <p className="meetings-form-error" role="status">
              Some changes were saved. Close and reopen the meeting to reload before retrying.
            </p>
          ) : null}
          {correcting ? (
            // The staged stage keeps its primary action ABOVE the roster: the roster
            // scrolls in its own 360px box, so a button below it would sit outside
            // the dialog on a phone.
            <div className="meetings-review-actions">
              <span className="meetings-attendance-summary" aria-live="polite">
                {changes.length === 0
                  ? "No changes staged yet."
                  : `${changes.length} change${changes.length === 1 ? "" : "s"} staged.`}
              </span>
              <Button
                type="button"
                variant="primary"
                disabled={changes.length === 0 || officerPending || bulkPending}
                onClick={() => {
                  setReviewing(true);
                }}
              >
                Review correction
              </Button>
            </div>
          ) : null}
          <div className="meet-attendance-scroll">
            <ul className="meetings-attendance-list">{officers.map(renderOfficerRow)}</ul>
          </div>
        </div>
      ) : null}
    </section>
  );
}
