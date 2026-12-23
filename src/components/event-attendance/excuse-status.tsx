"use client";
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

const RESULT: Record<ExcuseStatus, { heading: string; body: string }> = {
  Submitted: {
    heading: "Waiting for a decision",
    body: "An officer will review your excuse. Check back later.",
  },
  Approved: { heading: "Excuse approved", body: "The sessions below are marked Excused." },
  Rejected: { heading: "Excuse rejected", body: "You can appeal once." },
  Appealed: { heading: "Appeal sent", body: "Another officer will review your appeal." },
  "Appeal approved": {
    heading: "Appeal approved",
    body: "The sessions below are marked Excused. This decision is final.",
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
        {RESULT[receipt.status].body}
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
  let response: Response;
  try {
    response = await fetch(`/api/event-attendance/${code}/excuses`, {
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
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const message = String(result?.error ?? "");
    if (body.action === "appeal" && !(typeof result?.error === "string" && message.trim())) {
      throw new Error(APPEAL_UNCONFIRMED);
    }
    if (/too many/i.test(message))
      throw new Error("Too many tries. Wait a minute, then try again.");
    if (/not found|invalid/i.test(message)) throw new Error(LOOKUP_FAILED);
    throw new Error(message || "Something went wrong. Try again.");
  }
  if (!isDisplayableReceipt(result)) {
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
  const [studentId, setStudentId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [appealOpen, setAppealOpen] = useState(false);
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
    held.current = null;
    eligible.current = null;
    reentry.current = false;
    setDraft("");
    setAppealOpen(false);
    setCanOpenAppeal(false);
  }

  async function lookup(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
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
    setBusy(true);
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
      setStudentId(id);
      const studentIdInput = studentIdRef.current;
      const unchanged =
        studentIdEdits.current === submittedEdit &&
        referenceEdits.current === submittedReferenceEdit;
      const canOpen =
        unchanged &&
        result.reference === reference &&
        result.status === "Rejected" &&
        result.canAppeal;
      if (!canOpen) discardDraft();
      if (canOpen) {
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
      setBusy(false);
    }
  }

  async function appeal(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !receipt || !appealOpen || !eligible.current) return;
    setBusy(true);
    setAppealError("");
    try {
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
      if (/only one appeal/i.test(message)) {
        discardDraft();
        setReceipt({ ...receipt, canAppeal: false });
        setError("You already appealed this excuse. The decision is final.");
      } else {
        setAppealError(
          /appeal.*passed/i.test(message) ? "The time to appeal has passed." : message,
        );
        requestAnimationFrame(() => appealAlertRef.current?.focus());
      }
    } finally {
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
          <p>Enter your excuse code and student ID. Personal details stay masked.</p>
        </div>
        <label>
          Excuse code
          <input
            ref={codeRef}
            name="reference"
            onInput={(e) => {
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
            onInput={(e) => {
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
                  requestAnimationFrame(() => statementRef.current?.focus());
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
                    Add anything the officer didn&apos;t know. You can only appeal once.
                  </span>
                </label>
                <div className="ea-excuse-actions">
                  <button type="submit" disabled={busy}>
                    {busy ? "Sending…" : "Send appeal"}
                  </button>
                  <button
                    type="button"
                    className="ea-excuse-secondary"
                    onClick={() => {
                      setAppealOpen(false);
                      setDraft("");
                      requestAnimationFrame(() => appealButtonRef.current?.focus());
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
      <p className="ea-hint">
        <a className="ea-excuse-link" href={`/attend/${event.code}?mode=excuse`}>
          Back to the excuse form
        </a>
      </p>
    </section>
  );
}
