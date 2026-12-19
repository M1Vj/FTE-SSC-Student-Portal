"use client";

import { PermanentDeleteButton } from "../ui/permanent-delete-button";
import { useEffect, useRef, useState } from "react";
import type { AttendanceEvent, AttendanceRecord } from "@/domain/event-attendance";
import {
  attachmentExpired,
  EXCUSE_STATUSES,
  excuseRetentionDays,
  isRequiredStudent,
  type EventExcuse,
} from "@/domain/event-excuses";
import {
  Button,
  ButtonLink,
  ConflictNotice,
  CorrectionBanner,
  Dialog,
  HistoryButton,
  HistoryView,
  PendingButton,
  RefreshingIndicator,
  StatusChip,
  TextareaField,
} from "../ui";
import { EXCUSE_STATUS, formatManila, needsDecision } from "@/components/event-attendance/format";

const endpoint = "/api/admin/event-attendance/excuses";

export function readOfficerExcuse(value: unknown, expected: EventExcuse): EventExcuse | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Partial<EventExcuse>;
  const validDecision = (decision: EventExcuse["decision"]) =>
    !!decision &&
    typeof decision.approved === "boolean" &&
    typeof decision.reason === "string" &&
    typeof decision.actor === "string" &&
    decision.actor.trim().length > 0 &&
    typeof decision.at === "string" &&
    Number.isFinite(Date.parse(decision.at));
  const decisionMatchesStatus =
    record.status === "Submitted"
      ? !record.decision && !record.appealDecision
      : record.status === "Approved"
        ? record.decision?.approved === true && !record.appealDecision
        : record.status === "Rejected" || record.status === "Appealed"
          ? record.decision?.approved === false && !record.appealDecision
          : record.decision?.approved === false &&
            record.appealDecision?.approved === (record.status === "Appeal approved");
  const file = record.attachment;
  const validFile =
    file === undefined ||
    (!!file &&
      typeof file.key === "string" &&
      typeof file.contentType === "string" &&
      ["application/pdf", "image/png", "image/jpeg", "image/webp"].includes(file.contentType) &&
      Number.isSafeInteger(file.size) &&
      file.size > 0);
  if (
    !decisionMatchesStatus ||
    !validFile ||
    record.id !== expected.id ||
    record.eventId !== expected.eventId ||
    !Number.isInteger(record.revision) ||
    (record.revision ?? -1) < expected.revision ||
    !record.status ||
    !EXCUSE_STATUSES.includes(record.status) ||
    record.reference !== expected.reference ||
    record.createdAt !== expected.createdAt ||
    record.reason !== expected.reason ||
    record.student?.studentId !== expected.student.studentId ||
    !Array.isArray(record.sessionIds) ||
    record.sessionIds.length !== expected.sessionIds.length ||
    !expected.sessionIds.every((id) => record.sessionIds?.includes(id)) ||
    (record.revision === expected.revision &&
      (record.status !== expected.status ||
        record.decision?.at !== expected.decision?.at ||
        record.decision?.approved !== expected.decision?.approved ||
        record.appealDecision?.at !== expected.appealDecision?.at ||
        record.appealDecision?.approved !== expected.appealDecision?.approved)) ||
    (record.status !== "Submitted" && !validDecision(record.decision)) ||
    ((record.status === "Appeal approved" || record.status === "Appeal rejected") &&
      !validDecision(record.appealDecision))
  ) {
    return null;
  }
  return record as EventExcuse;
}

export function ExcuseAttachment({
  code,
  excuse,
  expiredAfterDays,
}: {
  code: string;
  excuse: EventExcuse;
  /** Set when retention has ended: the file is no longer served, so don't fetch it. */
  expiredAfterDays?: number;
}) {
  const [state, setState] = useState<
    { kind: "loading" } | { kind: "ready"; url: string } | { kind: "error" }
  >({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const file = excuse.attachment;
  const src = `${endpoint}?code=${encodeURIComponent(code)}&attachment=${excuse.id}`;
  const isImage = file?.contentType.startsWith("image/");
  const expired = expiredAfterDays !== undefined;

  useEffect(() => {
    if (!file || !isImage || expired) return;
    const controller = new AbortController();
    fetch(src, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("unavailable");
        const blob = await response.blob();
        const url = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("unreadable"));
          reader.readAsDataURL(blob);
        });
        if (!controller.signal.aborted) setState({ kind: "ready", url });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ kind: "error" });
      });
    return () => controller.abort();
  }, [src, file, isImage, expired, attempt]);

  if (!file) return <p className="ea-excuse-file-empty">No file attached.</p>;
  if (expired)
    return (
      <p className="ea-excuse-file-empty">
        This file was removed after the {expiredAfterDays}-day retention period.
      </p>
    );
  if (!isImage)
    return (
      <div className="ea-excuse-file-empty">
        <p>PDF file</p>
        <ButtonLink href={src} target="_blank" rel="noreferrer">
          Open PDF
        </ButtonLink>
      </div>
    );
  if (state.kind === "loading") return <RefreshingIndicator label="Loading file…" />;
  if (state.kind === "error")
    return (
      <div className="ea-excuse-file-empty" role="alert">
        <p>Couldn&apos;t load the file.</p>
        <Button
          size="sm"
          onClick={() => {
            setState({ kind: "loading" });
            setAttempt((n) => n + 1);
          }}
        >
          Retry
        </Button>
      </div>
    );
  return (
    <figure className="ea-excuse-image">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={state.url} alt={`Excuse file from ${excuse.student.studentId}`} />
      <figcaption>
        <a href={src} target="_blank" rel="noreferrer">
          Open full size
        </a>
      </figcaption>
    </figure>
  );
}

function sessionLine(event: AttendanceEvent, records: readonly AttendanceRecord[], e: EventExcuse) {
  return e.sessionIds.map((id) => {
    const session = event.sessions.find((s) => s.id === id);
    const record = records.find(
      (r) => r.sessionId === id && r.student.studentId === e.student.studentId,
    );
    const title = session?.title ?? "Removed session";
    return record
      ? `${title}: Present at ${formatManila(record.checkedAt)}. Approving changes nothing for this session.`
      : `${title}: Not recorded`;
  });
}

function decisionLine(label: string, d: NonNullable<EventExcuse["decision"]>) {
  return `${label} by ${d.actor} on ${formatManila(d.at)}. Reason: ${d.reason}`;
}

export type QueueInfo = {
  active: boolean;
  skipped: number;
  onSkip: () => void;
  onNext: () => void;
};

export function ExcuseDetail({
  event,
  allowCorrections,
  records,
  excuse,
  actor,
  statusLine,
  queue,
  onClose,
  onDecided,
  onDeleted,
  onReload,
  unconfirmed,
  onUnconfirmedChange,
}: {
  event: AttendanceEvent;
  allowCorrections: boolean;
  records: readonly AttendanceRecord[];
  excuse: EventExcuse;
  actor: string;
  statusLine: string;
  queue: QueueInfo;
  onClose: () => void;
  onDecided: (excuse: EventExcuse, message: string) => void;
  onDeleted: () => void;
  onReload: (id: string) => Promise<EventExcuse>;
  unconfirmed: boolean;
  onUnconfirmedChange: (id: string, pending: boolean) => void;
}) {
  const [decisionForm, setDecisionForm] = useState<"reject" | "correct" | null>(null);
  const [draft, setDraft] = useState("");
  const reasonEdit = useRef(0);
  const [reasonError, setReasonError] = useState("");
  const [pending, setPending] = useState<"" | "approve" | "reject">("");
  const [conflict, setConflict] = useState(false);
  const [checkedNote, setCheckedNote] = useState<{ message: string; revision: number } | null>(
    null,
  );
  const checkButtonRef = useRef<HTMLButtonElement>(null);
  const decisionBusy = useRef(false);
  const checkBusy = useRef(false);
  const needsCheck = conflict || unconfirmed;
  const [reloading, setReloading] = useState(false);
  const [error, setError] = useState("");
  const [leave, setLeave] = useState<null | (() => void)>(null);
  const [showHistory, setShowHistory] = useState(false);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const reasonRef = useRef<HTMLDivElement>(null);
  const appeal = excuse.status === "Appealed";
  const open = needsDecision(excuse.status);
  const correcting = decisionForm === "correct";
  const rosterEntry = event.roster.find((s) => s.studentId === excuse.student.studentId);
  const required = rosterEntry ? isRequiredStudent(event, excuse.student) : false;
  const sameOfficer = appeal && !!actor && excuse.decision?.actor === actor;
  const meta = EXCUSE_STATUS[excuse.status];

  const [shownId, setShownId] = useState(excuse.id);
  const [shownRevision, setShownRevision] = useState(excuse.revision);
  if (shownId !== excuse.id) {
    setShownId(excuse.id);
    setShownRevision(excuse.revision);
    setDecisionForm(null);
    setDraft("");
    setReasonError("");
    setConflict(false);
    setCheckedNote(null);
    setError("");
    setLeave(null);
    setShowHistory(false);
  } else if (shownRevision !== excuse.revision) {
    setShownRevision(excuse.revision);
    // A background read can bring in a newer decision after the status check.
    // Never send a form opened on an older revision as a correction.
    setDecisionForm(null);
    if (!needsDecision(excuse.status)) setDraft("");
    setReasonError("");
    setLeave(null);
  }
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const target = (unconfirmed && checkButtonRef.current) || statusRef.current;
      target?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [excuse.id, excuse.revision, statusLine, unconfirmed]);

  async function checkCurrentStatus() {
    if (checkBusy.current) return;
    checkBusy.current = true;
    setReloading(true);
    setError("");
    try {
      const fresh = await onReload(excuse.id);
      // A newer record may reflect another officer's work. Show it, but do not
      // claim this screen saved a decision or advance its queue.
      if (conflict || fresh.revision !== excuse.revision) {
        setDecisionForm(null);
        if (!needsDecision(fresh.status)) setDraft("");
        setReasonError("");
      }
      const currentStatus = `Current status: ${EXCUSE_STATUS[fresh.status].label}.`;
      setCheckedNote({
        message: needsDecision(fresh.status)
          ? `${currentStatus} Review the details before trying again.`
          : currentStatus,
        revision: fresh.revision,
      });
      onUnconfirmedChange(excuse.id, false);
      setConflict(false);
      requestAnimationFrame(() => statusRef.current?.focus());
    } catch {
      setError(
        conflict
          ? "Couldn’t reload this excuse. Try Reload again."
          : "Couldn’t check the current status. Try again.",
      );
      if (unconfirmed) requestAnimationFrame(() => checkButtonRef.current?.focus());
    } finally {
      checkBusy.current = false;
      setReloading(false);
    }
  }

  const guard = (action: () => void) => () => {
    if (pending || decisionBusy.current || checkBusy.current) return;
    if (decisionForm && draft.trim()) setLeave(() => action);
    else action();
  };

  async function decide(approved: boolean) {
    if (pending || decisionBusy.current || needsCheck || checkBusy.current) return;
    const length = Array.from(draft.trim()).length;
    if ((correcting || !approved) && (length < 10 || length > 500)) {
      setReasonError("Give a reason of 10 to 500 characters.");
      requestAnimationFrame(() => reasonRef.current?.querySelector("textarea")?.focus());
      return;
    }
    decisionBusy.current = true;
    const submittedEdit = reasonEdit.current;
    const submittedReason =
      approved && !correcting ? "Approved by the reviewing officer." : draft.trim();
    setPending(approved ? "approve" : "reject");
    setError("");
    setCheckedNote(null);
    let reply: Response | undefined;
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "decide",
          code: event.code,
          excuseId: excuse.id,
          revision: excuse.revision,
          approved,
          reason: submittedReason,
        }),
      });
      reply = response;
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        const message = String(result?.error ?? "Decision failed.");
        if (
          response.status === 400 &&
          (correcting || !approved) &&
          reasonEdit.current === submittedEdit &&
          message === "Decision reason is invalid."
        ) {
          setReasonError("Use plain text for the reason. Replace tabs with spaces.");
        }
        if (/changed|already been decided/i.test(message)) {
          onUnconfirmedChange(excuse.id, true);
          setConflict(true);
        } else throw new Error(message);
        return;
      }
      const updated = readOfficerExcuse(result?.excuse, excuse);
      const isAppealDecision = appeal || (correcting && Boolean(excuse.appealDecision));
      const expectedStatus = isAppealDecision
        ? approved
          ? "Appeal approved"
          : "Appeal rejected"
        : approved
          ? "Approved"
          : "Rejected";
      const savedDecision = isAppealDecision ? updated?.appealDecision : updated?.decision;
      if (
        !updated ||
        updated.revision !== excuse.revision + 1 ||
        updated.status !== expectedStatus ||
        savedDecision?.approved !== approved ||
        savedDecision.reason !== submittedReason ||
        (!!actor && savedDecision.actor.toLowerCase() !== actor.toLowerCase())
      ) {
        throw new Error("Unconfirmed decision.");
      }
      const names = excuse.sessionIds
        .map((id) => event.sessions.find((s) => s.id === id)?.title)
        .filter(Boolean)
        .join(" and ");
      const message = correcting
        ? `Correction saved. Decision: ${EXCUSE_STATUS[updated.status].label}.`
        : approved
          ? `${appeal ? "Appeal approved" : "Approved"}. ${names} ${excuse.sessionIds.length === 1 ? "is" : "are"} now Excused.`
          : appeal
            ? "Appeal rejected. This decision is final."
            : "Rejected. The student can appeal once.";
      setDecisionForm(null);
      setDraft("");
      onDecided(updated, message);
    } catch (err) {
      if (!reply || (reply.status !== 401 && reply.status !== 403)) {
        onUnconfirmedChange(excuse.id, true);
        return;
      }
      const message = err instanceof Error ? err.message : "Decision failed.";
      if (approved && !correcting) setError(message);
      else {
        setReasonError(message);
        requestAnimationFrame(() => reasonRef.current?.querySelector("textarea")?.focus());
      }
    } finally {
      decisionBusy.current = false;
      setPending("");
    }
  }

  const loadHistory = async () => {
    const response = await fetch(
      `${endpoint}?code=${encodeURIComponent(event.code)}&history=${excuse.id}`,
      { cache: "no-store" },
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error ?? "History is unavailable.");
    return result.events;
  };
  const footer = showHistory ? (
    <Button
      onClick={() => {
        setShowHistory(false);
        requestAnimationFrame(() => statusRef.current?.focus());
      }}
    >
      Back
    </Button>
  ) : leave ? (
    <>
      <Button onClick={() => setLeave(null)}>Stay</Button>
      <Button
        variant="danger"
        onClick={() => {
          const action = leave;
          setLeave(null);
          setDecisionForm(null);
          setDraft("");
          action();
        }}
      >
        Discard
      </Button>
    </>
  ) : decisionForm ? (
    <>
      <Button disabled={!!pending || reloading} onClick={() => setDecisionForm(null)}>
        Back
      </Button>
      <PendingButton
        tone="danger"
        pending={pending === "reject"}
        pendingLabel="Saving the decision"
        disabled={needsCheck || reloading || pending === "approve"}
        onClick={() => void decide(false)}
      >
        {correcting ? "Save as rejected" : appeal ? "Reject appeal" : "Reject excuse"}
      </PendingButton>
      {correcting && (
        <PendingButton
          pending={pending === "approve"}
          pendingLabel="Saving the decision"
          disabled={needsCheck || reloading || pending === "reject"}
          onClick={() => void decide(true)}
        >
          Save as approved
        </PendingButton>
      )}
    </>
  ) : (
    <>
      {queue.active && open && (
        <Button variant="ghost" disabled={reloading} onClick={guard(queue.onSkip)}>
          Skip
        </Button>
      )}
      {queue.active && !open && (
        <Button disabled={reloading} onClick={guard(queue.onNext)}>
          Next
        </Button>
      )}
      {!queue.active && (
        <Button disabled={reloading} onClick={guard(onClose)}>
          Close
        </Button>
      )}
      {!open && !queue.active && allowCorrections && (
        <Button
          onClick={() => {
            setDecisionForm("correct");
            requestAnimationFrame(() => reasonRef.current?.querySelector("textarea")?.focus());
          }}
        >
          Correct…
        </Button>
      )}
      {open && (
        <>
          <Button
            disabled={needsCheck || reloading || !!pending}
            onClick={() => {
              setDecisionForm("reject");
              requestAnimationFrame(() => reasonRef.current?.querySelector("textarea")?.focus());
            }}
          >
            {appeal ? "Reject appeal…" : "Reject…"}
          </Button>
          <PendingButton
            pending={pending === "approve"}
            pendingLabel="Saving the decision"
            disabled={needsCheck || reloading}
            onClick={() => void decide(true)}
          >
            {appeal ? "Approve appeal" : "Approve excuse"}
          </PendingButton>
        </>
      )}
    </>
  );

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) guard(onClose)();
      }}
      size="lg"
      title={`Excuse from ${excuse.student.name ?? excuse.student.studentId}`}
      history={
        <>
          {!(decisionForm || leave || showHistory) && (
            <HistoryButton
              entityKind="event-excuse"
              entityId={excuse.id}
              load={loadHistory}
              onOpenHistory={() => {
                setShowHistory(true);
                requestAnimationFrame(() => statusRef.current?.focus());
              }}
            />
          )}
          <PermanentDeleteButton
            target={{
              kind: "attendance_excuse",
              id: excuse.id,
              label: excuse.student.name ?? excuse.student.studentId,
              version: excuse.revision,
            }}
            disabled={!!pending || reloading || needsCheck || !!decisionForm || !!leave}
            onDeleted={onDeleted}
          />
        </>
      }
      description={queue.skipped ? `Skipped this session: ${queue.skipped}` : undefined}
      footer={footer}
    >
      <p ref={statusRef} role="status" tabIndex={-1} className="ea-excuse-statusline">
        {(checkedNote
          ? checkedNote.revision === excuse.revision && checkedNote.message
          : statusLine) || `${meta.label} · ${excuse.student.name ?? excuse.student.studentId}`}
      </p>
      {conflict && <ConflictNotice onReload={() => void checkCurrentStatus()} />}
      {unconfirmed && !conflict && (
        <div className="ea-provisional">
          <p id="excuse-save-unconfirmed" role="alert">
            We couldn’t confirm that your decision saved. Check the current status before trying
            again.
          </p>
          <Button
            ref={checkButtonRef}
            aria-describedby="excuse-save-unconfirmed"
            disabled={reloading}
            onClick={() => void checkCurrentStatus()}
          >
            {reloading ? "Checking status…" : "Check current status"}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="ea-provisional">
          {error}
        </p>
      )}
      {showHistory ? (
        <HistoryView entityKind="event-excuse" entityId={excuse.id} load={loadHistory} />
      ) : leave ? (
        <div className="ea-excuse-discard">
          <h3>Discard your reason?</h3>
          <p>
            {unconfirmed
              ? "We couldn’t confirm the save. Closing clears the reason from this screen."
              : "The reason you typed hasn’t been saved."}
          </p>
        </div>
      ) : decisionForm ? (
        <div ref={reasonRef} className="ea-excuse-reject">
          <h3>{correcting ? "Correct decision" : appeal ? "Reject appeal" : "Reject excuse"}</h3>
          {correcting && <CorrectionBanner />}
          <TextareaField
            label="Reason (the student will see this)"
            value={draft}
            onChange={(e) => {
              reasonEdit.current += 1;
              setDraft(e.target.value);
              setReasonError("");
            }}
            required
            rows={4}
            maxLength={500}
            error={reasonError}
            hint={
              correcting
                ? "Use 10 to 500 characters. The previous decision stays in history."
                : "Be specific and kind. Example: The file doesn't show the date of the absence."
            }
          />
        </div>
      ) : (
        <div className="ea-excuse-review">
          <dl className="ea-excuse-facts">
            <dt>Status</dt>
            <dd>
              <StatusChip tone={meta.tone}>{meta.label}</StatusChip>
            </dd>
            <dt>Student</dt>
            <dd>
              {excuse.student.name ?? "No name"} · {excuse.student.studentId}
            </dd>
            <dt>Roster</dt>
            <dd>
              {!rosterEntry
                ? "Not on roster"
                : required
                  ? ["On roster", rosterEntry.program, rosterEntry.year, "Must attend"]
                      .filter(Boolean)
                      .join(" · ")
                  : "On roster · Not required for this event"}
              {rosterEntry && !required && (
                <p className="ea-provisional">
                  This student doesn&apos;t have to attend. Approving changes nothing.
                </p>
              )}
            </dd>
            <dt>Sessions</dt>
            <dd>
              <ul className="ea-excuse-lines">
                {sessionLine(event, records, excuse).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </dd>
            <dt>Submitted</dt>
            <dd>{formatManila(excuse.createdAt)}</dd>
            <dt>Code</dt>
            <dd className="ea-excuse-ref">{excuse.reference}</dd>
            <dt>Reason</dt>
            <dd className="ea-excuse-text">{excuse.reason}</dd>
            {excuse.appeal && (
              <>
                <dt>Appeal</dt>
                <dd className="ea-excuse-text">
                  {excuse.appeal.statement}
                  <span className="ea-hint"> · {formatManila(excuse.appeal.at)}</span>
                </dd>
              </>
            )}
            {(excuse.decision || excuse.appealDecision) && (
              <>
                <dt>Decisions</dt>
                <dd>
                  <ul className="ea-excuse-lines">
                    {excuse.decision && (
                      <li>
                        {decisionLine(
                          excuse.decision.approved ? "Approved" : "Rejected",
                          excuse.decision,
                        )}
                      </li>
                    )}
                    {excuse.appealDecision && (
                      <li>
                        {decisionLine(
                          excuse.appealDecision.approved ? "Appeal approved" : "Appeal rejected",
                          excuse.appealDecision,
                        )}
                      </li>
                    )}
                  </ul>
                </dd>
              </>
            )}
          </dl>
          <div className="ea-excuse-file" aria-label="Attached file" role="group">
            <ExcuseAttachment
              key={excuse.id}
              code={event.code}
              excuse={excuse}
              expiredAfterDays={
                attachmentExpired(event, excuse) ? excuseRetentionDays(event, excuse) : undefined
              }
            />
          </div>
        </div>
      )}
      {sameOfficer && !leave && (
        <p className="ea-provisional" role="note">
          You made the first decision on this excuse. Another officer should decide the appeal. You
          can still continue.
        </p>
      )}
    </Dialog>
  );
}
