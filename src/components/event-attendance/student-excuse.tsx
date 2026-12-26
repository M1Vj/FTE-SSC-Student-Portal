"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { studentId, type PublicAttendanceEvent } from "@/domain/event-attendance";
import {
  EXCUSE_STATUSES,
  excusePrivacyNotice,
  MAX_EXCUSE_FILE_BYTES,
} from "@/domain/event-excuses";
import { MAX_COMPRESSED_IMAGE_BYTES, isCompressibleImageFile } from "@/lib/images/compress-image";
import { MAX_RAW_UPLOAD_BYTES, compressUploadFile } from "@/lib/files/compress-upload";
import {
  validateStudentDetailsAgainstPlaceholders,
  type StudentDetailPlaceholders,
} from "@/domain/student-detail-placeholders";
import { formatManila, formatSessionWindow } from "./format";
import { AttendancePrivacyNotice } from "./privacy-notice";
import {
  AttendanceAlert,
  focusAttendance,
  formatErrorField,
  IdentityFields,
  type IdentityInput,
} from "./attendance-ui";
import { handOffExcuseReference, referencePattern } from "./excuse-status-handoff";

const FILE_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
const REASON_MIN = 20;
const REASON_MAX = 1000;
const EXCUSE_FIELDS: IdentityInput[] = ["studentId", "name"];

type Receipt = { reference: string; sessionIds: string[]; recovered?: boolean };
const unconfirmed =
  "We couldn't confirm your submission. Check the original attempt below or ask an officer before sending it again.";

// Persist only random proof for a short same-tab recovery window. The student
// must supply their ID again. Never store the receipt, form or attachment.
type Attempt = { proof: string; expires: number };
function rememberAttempt(key: string, attempt?: Attempt) {
  try {
    if (attempt) sessionStorage.setItem(key, JSON.stringify(attempt));
    else sessionStorage.removeItem(key);
  } catch {
    // In-memory recovery still works with tab storage disabled.
  }
}

function attemptStorageKey(code: string) {
  return `fte-excuse-attempt:${code}`;
}

export function hasPendingExcuse(code: string) {
  return !!savedAttempt(attemptStorageKey(code));
}

function savedAttempt(key: string): Attempt | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (
      typeof saved?.proof === "string" &&
      /^[A-Za-z0-9_-]{43}$/.test(saved.proof) &&
      Number.isFinite(saved.expires) &&
      saved.expires > Date.now()
    )
      return saved;
  } catch {
    // Ignore unreadable storage.
  }
  rememberAttempt(key);
}

export function excuseFileError(file: File | null | undefined, allowCompression = false) {
  if (!file || !file.size) return "";
  const mime = file.type.trim().toLowerCase();
  const isPdf =
    mime === "application/pdf" ||
    ((!mime || mime === "application/octet-stream") && /\.pdf$/i.test(file.name.trim()));
  if (allowCompression) {
    if (!isPdf && !isCompressibleImageFile(file)) {
      return "Choose a PDF or image file (SVG files are not allowed).";
    }
    if (file.size > MAX_RAW_UPLOAD_BYTES) {
      return "This file is over 25 MB. Choose a smaller PDF or image.";
    }
    return "";
  }
  if (!FILE_TYPES.includes(file.type)) return "Choose a PDF, JPG, PNG or WebP file.";
  if (file.type.startsWith("image/") && file.size > MAX_COMPRESSED_IMAGE_BYTES) {
    return "This image is still over 1 MB after compression. Choose a smaller image.";
  }
  if (file.size > MAX_EXCUSE_FILE_BYTES) {
    return "This file is over 3 MB. Choose a smaller PDF, JPG, PNG or WebP.";
  }
  return "";
}

export function excuseSubmitBody(fields: {
  attempt?: string;
  noticeVersion: unknown;
  noticeToken?: string;
  attachmentRetentionDays: number;
  consent: boolean;
  website: string;
  studentId: unknown;
  name: unknown;
  sessionIds: string[];
  reason: unknown;
  attachment?: { base64: string; contentType: string };
}) {
  const { studentId, name, attachment, ...rest } = fields;
  return JSON.stringify({
    action: "submit",
    ...rest,
    student: { studentId, name },
    ...(attachment ? { attachment } : {}),
  });
}

/** Platform limits answer before the app, often without a JSON body. */
export function excuseSubmitError(status: number, result: { error?: unknown }) {
  if (status === 413)
    return "This file is too large to send. Choose a PDF, JPG, PNG or WebP under 3 MB, or submit without a file.";
  return typeof result.error === "string" && result.error
    ? result.error
    : "We couldn't send your excuse. Try again.";
}

function friendlyError(message: string) {
  if (
    /could not be completed|ask an officer at the desk/i.test(message) &&
    !/deadline/i.test(message)
  )
    return "We couldn't accept this excuse. Check your student ID and full name, or ask an officer at the council office.";
  if (/deadline has passed/i.test(message)) return "The deadline for excuses has passed.";
  if (/too many/i.test(message)) return "Too many tries. Wait a minute, then try again.";
  if (/notice changed/i.test(message))
    return "The privacy notice was updated. Reload the page, read it, then submit again.";
  return message;
}

function readBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("We couldn't read that file. Choose it again."));
    reader.readAsDataURL(file);
  });
}

type Props = {
  event: PublicAttendanceEvent;
  deadline: string;
  closed: boolean;
  focusOnLoad?: boolean;
  studentPlaceholders?: Partial<StudentDetailPlaceholders>;
};

export function StudentExcuse(props: Props) {
  return <EventExcuseForm key={props.event.code} {...props} />;
}

function EventExcuseForm({
  event,
  deadline,
  closed,
  focusOnLoad = false,
  studentPlaceholders,
}: Props) {
  const [receipt, setReceipt] = useState<Receipt>();
  const attemptKey = attemptStorageKey(event.code);
  // Only null means the storage check finished and a new submission is safe.
  const [pending, setPending] = useState<Attempt | null>();
  const entryHeading = useRef<HTMLHeadingElement>(null);
  const recoveryHeading = useRef<HTMLHeadingElement>(null);
  const focusEntry = useRef(focusOnLoad);
  const request = useRef<AbortController | null>(null);
  const sending = useRef(false);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const saved = savedAttempt(attemptKey);
      if (saved) focusEntry.current = true;
      setPending(saved ?? null);
    });
    return () => {
      active = false;
      request.current?.abort();
    };
  }, [attemptKey]);
  useEffect(() => {
    if (pending === undefined || !focusEntry.current) return;
    focusEntry.current = false;
    // Don't interrupt someone who already started typing or moved elsewhere.
    const focusEntryHeading = () => {
      const current = document.activeElement;
      const heading = pending ? recoveryHeading.current : entryHeading.current;
      if (
        current === document.body ||
        current === heading ||
        current?.matches('[data-public-main], .ea-choice-links a[aria-current="page"]')
      ) {
        focusAttendance(heading);
        if (pending && heading?.getClientRects().length) {
          const header = document.querySelector<HTMLElement>(".public-site-header");
          const headerBottom = header?.getBoundingClientRect().bottom ?? 0;
          const top = window.scrollY + heading.getBoundingClientRect().top - headerBottom - 16;
          if (top > window.scrollY) window.scrollTo({ top, behavior: "auto" });
        }
      }
    };
    focusEntryHeading();
    // The public shell restores scroll to the top on a reload's pageshow. A
    // short second pass keeps the recovery action below the sticky header.
    const retry = setTimeout(focusEntryHeading, 100);
    const onPageShow = () => {
      setTimeout(focusEntryHeading, 0);
    };
    window.addEventListener("pageshow", onPageShow, { once: true });
    return () => {
      clearTimeout(retry);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [pending]);
  const [error, setError] = useState("");
  const [fileError, setFileError] = useState("");
  const [hasFile, setHasFile] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [sessionError, setSessionError] = useState("");
  const [reasonLength, setReasonLength] = useState(0);
  const [busy, setBusy] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [copied, setCopied] = useState("");
  const doneRef = useRef<HTMLHeadingElement>(null);
  const retention = event.attachmentRetentionDays ?? 30;
  const status = `/attend/${event.code}/excuse/status`;
  const submissionError = pending ? "" : error;
  const formatError = !!formatErrorField(submissionError, EXCUSE_FIELDS);

  useEffect(() => {
    if (receipt) focusAttendance(doneRef.current);
  }, [receipt]);

  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(
      () => {
        request.current?.abort();
        rememberAttempt(attemptKey);
        setPending(null);
        setError(
          "The recovery window ended. Ask an officer to check before sending another excuse.",
        );
      },
      Math.max(0, pending.expires - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [attemptKey, pending]);

  function forgetAttempt() {
    rememberAttempt(attemptKey);
    setPending(null);
    setError("");
  }

  async function recover(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!pending || pending.expires <= Date.now() || sending.current) return;
    const id = new FormData(e.currentTarget).get("recoveryId");
    sending.current = true;
    setBusy(true);
    setError("");
    const controller = new AbortController();
    request.current = controller;
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const student = studentId(id);
      const response = await fetch(`/api/event-attendance/${event.code}/excuses`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          action: "status",
          reference: `FTEATTEMPT1:${pending.proof}`,
          studentId: student,
          website: "",
        }),
      });
      if (controller.signal.aborted) throw new Error();
      if (response.status === 429) {
        setError("Too many checks. Wait a minute and try again.");
        return;
      }
      const result = await response.json();
      if (
        !response.ok ||
        controller.signal.aborted ||
        pending.expires <= Date.now() ||
        typeof result?.reference !== "string" ||
        !referencePattern.test(result.reference) ||
        !EXCUSE_STATUSES.includes(result.status) ||
        result.student?.studentId !== `••••${student.slice(-2)}` ||
        !Array.isArray(result.sessionIds) ||
        !result.sessionIds.length ||
        new Set(result.sessionIds).size !== result.sessionIds.length ||
        !result.sessionIds.every((id: unknown) => event.sessions.some((s) => s.id === id))
      )
        throw new Error();
      forgetAttempt();
      setReceipt({ reference: result.reference, sessionIds: result.sessionIds, recovered: true });
    } catch {
      if (pending.expires <= Date.now()) return;
      if (controller.signal.aborted) {
        setError("The check timed out. Try checking again before sending another excuse.");
        return;
      }
      setError(
        "We couldn't verify that attempt. Check your student ID and try again, or ask an officer before resubmitting.",
      );
    } finally {
      clearTimeout(timer);
      request.current = null;
      sending.current = false;
      setBusy(false);
    }
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current || pending !== null || closed) return;
    const form = new FormData(e.currentTarget);
    const sessionIds = form.getAll("sessionIds").map(String);
    const file = form.get("attachment");
    let chosen = file instanceof File && file.size ? file : null;
    const placeholderError = validateStudentDetailsAgainstPlaceholders(
      {
        studentId: String(form.get("studentId") ?? ""),
        name: String(form.get("name") ?? ""),
      },
      studentPlaceholders,
    );
    if (placeholderError) {
      setSessionError("");
      setError(placeholderError.message);
      focusAttendance(document.getElementById(`ea-field-${placeholderError.field}`), "center");
      return;
    }
    if (!sessionIds.length) {
      setError("");
      setSessionError("Choose at least one session.");
      // A repeated message does not re-run the alert's own focus effect.
      focusAttendance(document.getElementById("ea-excuse-sessions-error"), "center");
      return;
    }
    const badFile = excuseFileError(chosen, true);
    setFileError(badFile);
    if (badFile) {
      setSessionError("");
      focusAttendance(document.getElementById("ea-excuse-file-error"), "center");
      return;
    }
    setSessionError("");
    setError("");
    sending.current = true;
    setBusy(true);
    const controller = new AbortController();
    request.current = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt: Attempt | undefined;
    try {
      if (chosen) {
        setCompressing(true);
        const { file: processed, kind } = await compressUploadFile(chosen, {
          maxImageBytes: MAX_COMPRESSED_IMAGE_BYTES,
          maxOutputBytes: MAX_EXCUSE_FILE_BYTES,
        });
        // An unchanged PDF keeps the original browser MIME, which can be empty.
        // Verify the same markers as the upload endpoint before assigning a type.
        if (kind === "pdf" && processed.type !== "application/pdf") {
          if (
            (await processed.slice(0, 5).text()) !== "%PDF-" ||
            !(await processed.slice(-1024).text()).includes("%%EOF")
          ) {
            setFileError("Choose a valid PDF file.");
            return;
          }
          chosen = new File([processed], processed.name, { type: "application/pdf" });
        } else {
          chosen = processed;
        }
        setCompressing(false);
        const outputError = excuseFileError(chosen);
        if (outputError) {
          setFileError(outputError);
          return;
        }
      }
      const proof = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replaceAll("=", "");
      const body = excuseSubmitBody({
        attempt: proof,
        noticeVersion: event.privacyNotice?.version,
        noticeToken: event.noticeToken,
        attachmentRetentionDays: retention,
        consent: form.get("consent") === "on",
        website: String(form.get("website") ?? ""),
        studentId: form.get("studentId"),
        name: form.get("name"),
        sessionIds,
        reason: form.get("reason"),
        ...(chosen
          ? { attachment: { base64: await readBase64(chosen), contentType: chosen.type } }
          : {}),
      });
      if (controller.signal.aborted) return;
      attempt = { proof, expires: Date.now() + 300_000 };
      rememberAttempt(attemptKey, attempt);
      timer = setTimeout(() => controller.abort(), 90_000);
      let response: Response;
      try {
        response = await fetch(`/api/event-attendance/${event.code}/excuses`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body,
        });
      } catch {
        throw new Error(unconfirmed);
      }
      const result = await response.json().catch(() => null);
      if (controller.signal.aborted) throw new Error(unconfirmed);
      if (!response.ok) {
        if (
          response.status >= 500 ||
          response.status === 408 ||
          (response.status !== 413 && !result?.error)
        )
          throw new Error(unconfirmed);
        attempt = undefined;
        forgetAttempt();
        throw new Error(excuseSubmitError(response.status, result ?? {}));
      }
      if (
        result?.status !== "Submitted" ||
        typeof result.student?.studentId !== "string" ||
        result.student.studentId !== `••••${studentId(form.get("studentId")).slice(-2)}` ||
        typeof result.reference !== "string" ||
        !referencePattern.test(result.reference) ||
        !Array.isArray(result.sessionIds) ||
        result.sessionIds.length !== sessionIds.length ||
        !sessionIds.every((id) => result.sessionIds.includes(id))
      )
        throw new Error(unconfirmed);
      forgetAttempt();
      setReceipt({ reference: result.reference, sessionIds });
    } catch (err) {
      if (attempt) setPending(attempt);
      setError(friendlyError(err instanceof Error ? err.message : "We couldn't send your excuse."));
    } finally {
      clearTimeout(timer);
      request.current = null;
      sending.current = false;
      setBusy(false);
      setCompressing(false);
    }
  }

  async function copy() {
    if (!receipt) return;
    try {
      await navigator.clipboard.writeText(receipt.reference);
      setCopied("Code copied.");
    } catch {
      setCopied("Select and copy the code above, or take a private screenshot.");
    }
  }

  const recovery = pending && (
    <form className="ea-form" aria-label="Recover excuse code" onSubmit={recover}>
      <h2 ref={recoveryHeading} tabIndex={-1} data-ea-heading>
        Check your original attempt
      </h2>
      <AttendanceAlert id="ea-excuse-recovery-error" message={error} />
      <p>
        Enter your student ID within five minutes of submitting. This checks the original attempt
        without sending another excuse.
      </p>
      <label>
        Student ID used for the original attempt
        <input name="recoveryId" required maxLength={64} autoComplete="off" readOnly={busy} />
      </label>
      <button type="submit" disabled={busy}>
        {busy ? "Checking…" : "Recover excuse code"}
      </button>
      <button
        type="button"
        className="ea-link-button"
        disabled={busy}
        onClick={() => {
          focusEntry.current = true;
          forgetAttempt();
        }}
      >
        Forget the recovery key in this tab
      </button>
    </form>
  );

  if (closed && !receipt && (!busy || pending))
    return (
      <section className="ea-excuse">
        {recovery}
        <section className="ea-confirm" aria-labelledby="ea-excuse-closed">
          <h2 id="ea-excuse-closed" ref={entryHeading} tabIndex={-1} data-ea-heading>
            Excuse submissions are closed
          </h2>
          {!pending && error && <AttendanceAlert id="ea-excuse-submit-error" message={error} />}
          <p>
            The deadline was {formatManila(deadline)}. For help, ask an officer at the council
            office.
          </p>
          <p>
            <a className="ea-excuse-link" href={status}>
              Check an excuse you already sent
            </a>
          </p>
        </section>
      </section>
    );

  if (receipt)
    return (
      <section className="ea-excuse">
        <section className="ea-confirm" aria-labelledby="ea-excuse-done">
          <h2 id="ea-excuse-done" ref={doneRef} tabIndex={-1} data-ea-heading>
            {receipt.recovered ? "Excuse code recovered" : "Excuse submitted"}
          </h2>
          <p>
            {receipt.recovered ? "Submitted for " : "Awaiting review for "}
            {event.sessions
              .filter((session) => receipt.sessionIds.includes(session.id))
              .map((session) => session.title)
              .join(", ")}
            .
          </p>
          <output className="ea-excuse-code" aria-label="Excuse code">
            {receipt.reference}
          </output>
          <p>
            Save this code. You&apos;ll need it and your student ID to check the decision. Keep it
            private.
          </p>
          <div className="ea-excuse-actions">
            <button type="button" onClick={() => void copy()}>
              Copy code
            </button>
            <Link
              className="ea-excuse-link"
              href={status}
              prefetch={false}
              onNavigate={() => handOffExcuseReference(event.code, receipt.reference)}
            >
              Check status
            </Link>
          </div>
          <p role="status" className="ea-hint">
            {copied}
          </p>
        </section>
      </section>
    );

  return (
    <section className="ea-excuse">
      {recovery}
      <form
        className="ea-form"
        aria-label="Submit excuse"
        onSubmit={(e) => void submit(e)}
        onChange={() => {
          if (!pending && error) setError("");
        }}
      >
        <h2 ref={entryHeading} tabIndex={-1} data-ea-heading>
          Submit an excuse
        </h2>
        <IdentityFields
          fields={EXCUSE_FIELDS}
          invalid={
            formatError
              ? []
              : [
                  ...(/student id/i.test(submissionError) ? ["studentId" as const] : []),
                  ...(/full name/i.test(submissionError) ? ["name" as const] : []),
                ]
          }
          errorId="ea-excuse-submit-error"
          error={submissionError}
          nameHint="ea-excuse-name-hint"
          placeholders={studentPlaceholders}
        />
        <fieldset
          className="ea-excuse-sessions"
          disabled={busy}
          aria-invalid={!!sessionError || /valid event sessions/i.test(error) || undefined}
          aria-describedby={
            sessionError
              ? "ea-excuse-sessions-error"
              : /valid event sessions/i.test(error)
                ? "ea-excuse-submit-error"
                : undefined
          }
        >
          <legend>Which sessions?</legend>
          {event.sessions.map((s) => (
            <label key={s.id} className="ea-consent">
              <input
                type="checkbox"
                name="sessionIds"
                value={s.id}
                aria-invalid={!!sessionError || undefined}
                aria-describedby={sessionError ? "ea-excuse-sessions-error" : undefined}
                onChange={() => setSessionError("")}
              />
              <span>
                {s.title} · {formatSessionWindow(s.opensAt, s.closesAt)}
              </span>
            </label>
          ))}
          <AttendanceAlert id="ea-excuse-sessions-error" message={sessionError} />
        </fieldset>
        <label>
          Reason
          <textarea
            name="reason"
            autoComplete="off"
            readOnly={busy}
            required
            minLength={REASON_MIN}
            maxLength={REASON_MAX}
            rows={5}
            aria-invalid={/excuse reason/i.test(error) || undefined}
            aria-describedby={
              /excuse reason/i.test(error)
                ? "ea-excuse-reason-hint ea-excuse-submit-error"
                : "ea-excuse-reason-hint"
            }
            onChange={(e) => setReasonLength(e.target.value.length)}
          />
          <span className="ea-hint" id="ea-excuse-reason-hint">
            Say what happened and when. Use {REASON_MIN}–{REASON_MAX} characters. Leave out
            unrelated personal or medical details.
          </span>
          {reasonLength >= 800 && (
            <span className="ea-hint">
              {reasonLength}/{REASON_MAX}
            </span>
          )}
        </label>
        <div className="ea-input-field">
          <label htmlFor="ea-excuse-attachment">Supporting file (optional)</label>
          <input
            ref={fileRef}
            id="ea-excuse-attachment"
            name="attachment"
            type="file"
            disabled={busy}
            accept="application/pdf,image/*"
            aria-invalid={!!fileError || /\bfile\b/i.test(error) || undefined}
            aria-describedby={`ea-excuse-file-hint${fileError ? " ea-excuse-file-error" : ""}${/\bfile\b/i.test(error) ? " ea-excuse-submit-error" : ""}`}
            onChange={(e) => {
              setHasFile(!!e.target.files?.length);
              const next = excuseFileError(e.target.files?.[0], true);
              setFileError(next);
              if (/\bfile\b/i.test(error)) setError("");
            }}
          />
          <span className="ea-hint" id="ea-excuse-file-hint">
            PDF (up to 3 MB, auto-compressed) or any image (auto-compressed under 1 MB WebP).
            Examples include a medical certificate or a letter from your parent or guardian.
            Don&apos;t upload unrelated medical details.
          </span>
          <AttendanceAlert id="ea-excuse-file-error" message={fileError} />
          {hasFile && (
            <button
              type="button"
              className="ea-link-button"
              disabled={busy}
              onClick={() => {
                if (!fileRef.current) return;
                fileRef.current.value = "";
                setHasFile(false);
                setFileError("");
                if (/\bfile\b/i.test(error)) setError("");
                fileRef.current.focus();
              }}
            >
              Remove file
            </button>
          )}
        </div>
        <div className="ea-honeypot" aria-hidden="true">
          <label>
            Website
            <input name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
          </label>
        </div>
        <AttendancePrivacyNotice
          event={event}
          consentId="ea-excuse-consent"
          excuseNotice={excusePrivacyNotice(retention)}
          errorId={/consent checkbox/i.test(error) ? "ea-excuse-submit-error" : undefined}
        />
        {compressing && <p role="status">Compressing file…</p>}
        <AttendanceAlert
          id="ea-excuse-submit-error"
          message={pending || formatError ? "" : error}
        />
        <p className="ea-hint" id="ea-excuse-review-hint">
          An attendance officer reviews your excuse. Save your excuse code after you submit. Use it
          with your student ID to check the decision on the status page.
        </p>
        <button
          type="submit"
          disabled={busy || compressing || pending !== null}
          aria-describedby="ea-excuse-review-hint"
        >
          {busy && !pending ? "Submitting…" : "Submit excuse"}
        </button>
      </form>
      <p className="ea-hint">Deadline: {formatManila(deadline)}.</p>
      <p className="ea-hint">
        <a className="ea-excuse-link" href={status}>
          Already sent one? Check your excuse status
        </a>
      </p>
    </section>
  );
}
