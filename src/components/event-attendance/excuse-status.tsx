"use client";
import { attendanceJson } from "./my-attendance";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { PublicAttendanceEvent } from "@/domain/event-attendance";
import type { ExcuseStatus, PublicExcuseDecision } from "@/domain/event-excuses";
import { formatManila } from "./format";
import { AttendanceAlert, AttendanceHeader } from "./attendance-ui";
import { takeExcuseReference } from "./excuse-status-handoff";

type Receipt = {
  reference: string;
  status: ExcuseStatus;
  student: { studentId: string };
  sessionIds: string[];
  canAppeal: boolean;
  decisions?: PublicExcuseDecision[];
};

const approval =
  "If you missed a required session listed below, it counts as Excused. Sessions marked Present or Not required keep that status.";
const RESULT: Record<ExcuseStatus, { heading: string; body: string }> = {
  Submitted: {
    heading: "Waiting for a decision",
    body: "An officer will review your excuse. Check back later.",
  },
  Approved: { heading: "Excuse approved", body: approval },
  Rejected: { heading: "Excuse rejected", body: "You can appeal once." },
  Appealed: {
    heading: "Appeal sent",
    body: "Your appeal is waiting for review. Check back here for the final decision.",
  },
  "Appeal approved": {
    heading: "Appeal approved",
    body: `${approval} This decision is final.`,
  },
  "Appeal rejected": { heading: "Appeal rejected", body: "This decision is final." },
};

export function ExcuseResultBody({
  receipt,
  contact,
  eventTitle,
  sessions,
}: {
  receipt: Receipt;
  contact?: string;
  eventTitle?: string;
  sessions?: string;
}) {
  const decisions = receipt.decisions ?? [];
  const latest = decisions.at(-1);
  const help =
    receipt.status === "Appeal rejected"
      ? contact
        ? ` For questions, contact ${contact}.`
        : " For questions, ask an officer at the council office."
      : "";
  return (
    <>
      {latest?.reason && <p>Reason from the council: {latest.reason}</p>}
      <p>
        {receipt.status === "Rejected" && !receipt.canAppeal
          ? "An appeal is unavailable. Check your status again or ask an officer at the council office."
          : RESULT[receipt.status].body}
        {help}
      </p>
      <dl className="ea-excuse-summary">
        <dt>Student ID</dt>
        <dd>{receipt.student.studentId}</dd>
        {eventTitle && (
          <>
            <dt>Event</dt>
            <dd>{eventTitle}</dd>
          </>
        )}
        {sessions !== undefined && (
          <>
            <dt>Sessions</dt>
            <dd>{sessions}</dd>
          </>
        )}
        {decisions.length === 1 && (
          <>
            <dt>Decided</dt>
            <dd>{formatManila(decisions[0]!.at)}</dd>
          </>
        )}
        {decisions.length > 1 && (
          <>
            <dt>First decision</dt>
            <dd>
              {formatManila(decisions[0]!.at)}. Reason: {decisions[0]!.reason}
            </dd>
            <dt>Final decision</dt>
            <dd>{formatManila(decisions.at(-1)!.at)}</dd>
          </>
        )}
        <dt>Code</dt>
        <dd className="ea-excuse-code">{receipt.reference}</dd>
      </dl>
    </>
  );
}

const LOOKUP_FAILED =
  "We couldn't find an excuse with that code and student ID. Check both and try again.";

function isDisplayableReceipt(value: unknown): value is Receipt {
  if (!value || typeof value !== "object") return false;
  const receipt = value as Partial<Receipt>;
  return (
    typeof receipt.reference === "string" &&
    receipt.reference.trim().length > 0 &&
    typeof receipt.status === "string" &&
    Object.hasOwn(RESULT, receipt.status) &&
    typeof receipt.student?.studentId === "string" &&
    receipt.student.studentId.trim().length > 0 &&
    Array.isArray(receipt.sessionIds) &&
    receipt.sessionIds.every((id) => typeof id === "string") &&
    typeof receipt.canAppeal === "boolean" &&
    (receipt.decisions === undefined ||
      (Array.isArray(receipt.decisions) &&
        receipt.decisions.every(
          (decision) =>
            decision &&
            typeof decision.reason === "string" &&
            typeof decision.at === "string" &&
            Number.isFinite(Date.parse(decision.at)) &&
            typeof decision.final === "boolean",
        )))
  );
}

const APPEAL_UNCONFIRMED =
  "We couldn't confirm your appeal. Check your excuse status before trying again.";

async function post(code: string, body: Record<string, unknown>) {
  let exchange: Awaited<ReturnType<typeof attendanceJson>>;
  try {
    exchange = await attendanceJson(`/api/event-attendance/${code}/excuses`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ website: "", ...body }),
    });
  } catch {
    throw new Error(
      body.action === "appeal"
        ? APPEAL_UNCONFIRMED
        : "We couldn't reach the server. Check your connection and try again.",
    );
  }
  const { response, body: result } = exchange;
  if (!response.ok) {
    const message = String(result?.error ?? "");
    if (
      body.action === "appeal" &&
      (response.status >= 500 ||
        response.status === 408 ||
        !(typeof result?.error === "string" && message.trim()))
    ) {
      throw new Error(APPEAL_UNCONFIRMED);
    }
    if (/too many/i.test(message))
      throw new Error("Too many tries. Wait a minute, then try again.");
    if (/not found|invalid/i.test(message)) throw new Error(LOOKUP_FAILED);
    throw new Error(message || "Something went wrong. Try again.");
  }
  if (
    !isDisplayableReceipt(result) ||
    result.reference !== body.reference ||
    (body.action === "appeal" && result.status !== "Appealed")
  ) {
    throw new Error(
      body.action === "appeal"
        ? APPEAL_UNCONFIRMED
        : "We couldn't read the status response. Try again.",
    );
  }
  return result;
}

type AppealDraftKey = { reference: string; id: string };

function canonicalDraftId(value: string) {
  return value.trim().toUpperCase();
}

function sameDraftKey(a: AppealDraftKey, b: AppealDraftKey) {
  return a.reference === b.reference && a.id === b.id;
}

export function ExcuseStatusLookup({ event }: { event: PublicAttendanceEvent }) {
  return <EventExcuseStatusLookup key={event.code} event={event} />;
}

function EventExcuseStatusLookup({ event }: { event: PublicAttendanceEvent }) {
  const [receipt, setReceipt] = useState<Receipt>();
  const [previousPending, setPreviousPending] = useState(false);
  const [studentId, setStudentId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [appealOpen, setAppealOpen] = useState(false);
  const [needsCheck, setNeedsCheck] = useState(false);
  const [appealError, setAppealError] = useState("");
  const [draft, setDraft] = useState("");
  const codeRef = useRef<HTMLInputElement>(null);
  const studentIdRef = useRef<HTMLInputElement>(null);
  const studentIdEdits = useRef(0);
  const referenceEdits = useRef(0);
  const reentry = useRef(false);
  const eligible = useRef<AppealDraftKey | null>(null);
  const held = useRef<{ key: AppealDraftKey; text: string } | null>(null);
  const [canOpenAppeal, setCanOpenAppeal] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const lookupFocus = useRef<{
    receipt: Receipt;
    origin: Element | null;
    moved: boolean;
  } | null>(null);
  const appealButtonRef = useRef<HTMLButtonElement>(null);
  const statementRef = useRef<HTMLTextAreaElement>(null);
  const appealAlertRef = useRef<HTMLParagraphElement>(null);
  const appealFocus = useRef<"button" | "statement" | "alert" | null>(null);

  useEffect(() => {
    if (busy || !appealFocus.current) return;
    const target =
      appealFocus.current === "button"
        ? appealButtonRef
        : appealFocus.current === "statement"
          ? statementRef
          : appealAlertRef;
    appealFocus.current = null;
    target.current?.focus();
  }, [appealOpen, appealError, busy]);

  useEffect(() => {
    if (!receipt) return;
    const lookup = lookupFocus.current;
    if (lookup?.receipt === receipt) {
      if (lookup.moved || document.activeElement !== lookup.origin) return;
    }
    headingRef.current?.focus();
  }, [receipt]);

  useEffect(() => {
    const reference = takeExcuseReference(event.code);
    if (reference && codeRef.current && !codeRef.current.value) codeRef.current.value = reference;
  }, [event.code]);

  const sessionNames = (ids: string[]) =>
    ids.map((id) => event.sessions.find((s) => s.id === id)?.title ?? "Removed session").join(", ");

  function discardDraft() {
    setNeedsCheck(false);
    held.current = null;
    eligible.current = null;
    reentry.current = false;
    setStudentId("");
    setDraft("");
    setAppealOpen(false);
    setCanOpenAppeal(false);
  }

  function clearDetails() {
    if (sending.current) return;
    discardDraft();
    lookupFocus.current = null;
    setPreviousPending(false);
    setReceipt(undefined);
    setError("");
    setAppealError("");
    if (studentIdRef.current) studentIdRef.current.value = "";
    if (codeRef.current) codeRef.current.value = "";
    codeRef.current?.focus();
  }

  async function lookup(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current) return;
    const form = new FormData(e.currentTarget);
    if (String(form.get("website") ?? "")) return;
    const enteredId = String(form.get("studentId") ?? "");
    const id = enteredId.trim();
    const submittedEdit = studentIdEdits.current;
    const submittedReferenceEdit = referenceEdits.current;
    const reference = String(form.get("reference") ?? "").trim();
    const submitted = { reference, id: canonicalDraftId(id) };
    if (held.current && !sameDraftKey(held.current.key, submitted)) held.current = null;
    eligible.current = null;
    reentry.current = false;
    setCanOpenAppeal(false);
    const startedWithFocus = document.activeElement;
    let movedFocus = false;
    const rememberFocusMove = () => {
      movedFocus = true;
    };
    startedWithFocus?.addEventListener("blur", rememberFocusMove, { once: true });
    sending.current = true;
    setBusy(true);
    setPreviousPending(false);
    setError("");
    setReceipt(undefined);
    setAppealOpen(false);
    setAppealError("");
    setDraft("");
    try {
      const result = await post(event.code, {
        action: "status",
        reference,
        studentId: id,
      });
      const studentIdInput = studentIdRef.current;
      if (
        codeRef.current?.value.trim() !== reference ||
        canonicalDraftId(studentIdInput?.value ?? "") !== submitted.id
      ) {
        discardDraft();
        // A pending acknowledgement has no decision. Never show its code,
        // student, sessions or council notes next to a different lookup.
        if (result.status === "Submitted") setPreviousPending(true);
        else
          setError("Your lookup details changed. Check status again to see the matching decision.");
        return;
      }
      setNeedsCheck(false);
      const unchanged =
        studentIdEdits.current === submittedEdit &&
        referenceEdits.current === submittedReferenceEdit;
      const canOpen = unchanged && result.status === "Rejected" && result.canAppeal;
      if (!canOpen) discardDraft();
      if (canOpen) {
        setStudentId(id);
        eligible.current = submitted;
        setCanOpenAppeal(true);
      }
      if (studentIdInput?.value === enteredId && studentIdEdits.current === submittedEdit) {
        studentIdInput.value = "";
        reentry.current = canOpen;
      }
      lookupFocus.current = {
        receipt: result,
        origin: startedWithFocus,
        moved: movedFocus || document.activeElement !== startedWithFocus,
      };
      setReceipt(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : LOOKUP_FAILED);
    } finally {
      startedWithFocus?.removeEventListener("blur", rememberFocusMove);
      sending.current = false;
      setBusy(false);
    }
  }

  async function appeal(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current || !receipt || !appealOpen || !eligible.current) return;
    sending.current = true;
    setBusy(true);
    setAppealError("");
    try {
      if (needsCheck) {
        const current = await post(event.code, {
          action: "status",
          reference: receipt.reference,
          studentId,
        }).catch(() => null);
        if (
          !current ||
          current.student.studentId !== receipt.student.studentId ||
          current.sessionIds.length !== receipt.sessionIds.length ||
          !receipt.sessionIds.every((id) => current.sessionIds.includes(id))
        )
          throw new Error(APPEAL_UNCONFIRMED);
        if (current.status !== "Rejected" || !current.canAppeal) {
          discardDraft();
          setReceipt(current);
          return;
        }
        if (!statementRef.current) return;
        setNeedsCheck(false);
      }
      const result = await post(event.code, {
        action: "appeal",
        reference: receipt.reference,
        studentId,
        statement: draft,
      });
      discardDraft();
      setReceipt(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      if (message === APPEAL_UNCONFIRMED) setNeedsCheck(true);
      if (/only one appeal/i.test(message)) {
        discardDraft();
        setReceipt({ ...receipt, canAppeal: false });
        setError("Only one appeal is allowed. Check your status again for the latest decision.");
      } else {
        setAppealError(
          /appeal.*passed/i.test(message) ? "The time to appeal has passed." : message,
        );
        appealFocus.current = "alert";
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const result = receipt ? RESULT[receipt.status] : undefined;
  return (
    <section className="ea-public ea-excuse">
      <AttendanceHeader event={event} />
      <form
        className="ea-form ea-panel"
        aria-label="Check excuse status"
        onSubmit={(e) => void lookup(e)}
      >
        <div>
          <h2 className="ea-excuse-title">Check your excuse</h2>
          <p>
            Enter your excuse code and student ID. Your result may include a private message from
            the council. Clear your details before returning a shared device.
          </p>
        </div>
        <label>
          Excuse code
          <input
            ref={codeRef}
            name="reference"
            readOnly={busy && appealOpen}
            autoCapitalize="none"
            onInput={(e) => {
              setReceipt(undefined);
              setPreviousPending(false);
              setError("");
              referenceEdits.current += 1;
              const key = eligible.current ?? held.current?.key;
              if (key && e.currentTarget.value.trim() !== key.reference) discardDraft();
            }}
            required
            maxLength={64}
            placeholder="FTEEX1:…"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={error === LOOKUP_FAILED || undefined}
            aria-describedby={error === LOOKUP_FAILED ? "ea-lookup-error" : undefined}
          />
        </label>
        <label>
          Student ID
          <input
            ref={studentIdRef}
            name="studentId"
            readOnly={busy && appealOpen}
            onInput={(e) => {
              setReceipt(undefined);
              setPreviousPending(false);
              setError("");
              studentIdEdits.current += 1;
              const key = eligible.current ?? held.current?.key;
              const id = canonicalDraftId(e.currentTarget.value);
              if (reentry.current) {
                // An automatically cleared input is not an authenticated identity.
                eligible.current = null;
                setCanOpenAppeal(false);
                setAppealOpen(false);
                setDraft("");
                if (key && id === key.id) reentry.current = false;
                return;
              }
              if (key && id !== key.id) discardDraft();
            }}
            required
            maxLength={64}
            autoComplete="off"
            aria-invalid={error === LOOKUP_FAILED || undefined}
            aria-describedby={error === LOOKUP_FAILED ? "ea-lookup-error" : undefined}
          />
        </label>
        <div className="ea-honeypot" aria-hidden="true">
          <label>
            Website
            <input name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
          </label>
        </div>
        <AttendanceAlert id="ea-lookup-error" message={error} focusOnMessage={false} />
        <button type="submit" className="ea-excuse-status-submit" aria-disabled={busy || undefined}>
          {busy && !appealOpen ? "Checking…" : "Check status"}
        </button>
      </form>
      {previousPending && (
        <section className="ea-confirm ea-panel" role="status">
          <p>Previous lookup</p>
          <h2>{RESULT.Submitted.heading}</h2>
          <p>Your details changed. Check status again for the details now in the form.</p>
        </section>
      )}
      {receipt && result && (
        <section className="ea-confirm ea-panel" aria-label="Excuse status">
          <p className="ea-excuse-state">
            Status: <strong>{receipt.status}</strong>
          </p>
          <h2 ref={headingRef} tabIndex={-1}>
            {result.heading}
          </h2>
          <ExcuseResultBody
            receipt={receipt}
            contact={event.privacyNotice?.contact}
            eventTitle={event.title}
            sessions={sessionNames(receipt.sessionIds)}
          />
          {canOpenAppeal && receipt.canAppeal && (
            <>
              <button
                ref={appealButtonRef}
                type="button"
                className="ea-excuse-secondary"
                aria-expanded={appealOpen}
                aria-controls="ea-excuse-appeal"
                onClick={() => {
                  const key = eligible.current;
                  if (!key) return;
                  setDraft(
                    held.current && sameDraftKey(held.current.key, key) ? held.current.text : "",
                  );
                  setAppealOpen(true);
                  appealFocus.current = "statement";
                }}
                hidden={appealOpen}
              >
                Appeal this decision
              </button>
              <form
                id="ea-excuse-appeal"
                className="ea-form"
                aria-label="Appeal this decision"
                hidden={!appealOpen}
                onSubmit={(e) => void appeal(e)}
              >
                {appealError && (
                  <p role="alert" tabIndex={-1} ref={appealAlertRef} className="ea-alert">
                    {appealError}
                  </p>
                )}
                <label>
                  Why should the council reconsider?
                  <textarea
                    ref={statementRef}
                    name="statement"
                    autoComplete="off"
                    readOnly={busy}
                    required
                    minLength={20}
                    maxLength={1000}
                    rows={5}
                    value={draft}
                    onChange={(e) => {
                      const key = eligible.current;
                      if (!key) return;
                      const text = e.target.value;
                      held.current = text ? { key, text } : null;
                      setDraft(text);
                    }}
                    aria-describedby="ea-excuse-appeal-hint"
                  />
                  <span className="ea-hint" id="ea-excuse-appeal-hint">
                    Add anything the officer didn&apos;t know. Use 20–1,000 characters. You can only
                    appeal once.
                  </span>
                </label>
                {needsCheck && (
                  <p className="ea-hint" id="ea-appeal-check">
                    If you select Send appeal again, we’ll check your status first. We’ll only send
                    if you can still appeal.
                  </p>
                )}
                <div className="ea-excuse-actions">
                  <button
                    type="submit"
                    disabled={busy}
                    aria-describedby={needsCheck ? "ea-appeal-check" : undefined}
                  >
                    {busy ? (needsCheck ? "Checking status…" : "Sending…") : "Send appeal"}
                  </button>
                  <button
                    type="button"
                    className="ea-excuse-secondary"
                    disabled={busy}
                    onClick={() => {
                      setAppealOpen(false);
                      setDraft("");
                      appealFocus.current = "button";
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      )}
      <button className="ea-link-button" type="button" disabled={busy} onClick={clearDetails}>
        Clear details
      </button>
      <p className="ea-hint">
        <a className="ea-excuse-link" href={`/attend/${event.code}?mode=excuse`}>
          Back to the excuse form
        </a>
      </p>
    </section>
  );
}
