"use client";
import { attendanceJson } from "./my-attendance";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { FIELD_LABELS, type PublicAttendanceEvent } from "@/domain/event-attendance";
import { passPattern, type PassReceipt } from "@/domain/event-pass";
import { excuseDeadline } from "@/domain/event-excuses";
import { attendanceActions } from "@/domain/student-services";
import {
  validateStudentDetailsAgainstPlaceholders,
  type StudentDetailPlaceholders,
} from "@/domain/student-detail-placeholders";
import { PassCard } from "./pass-card";
import { PinCheckIn } from "./pin-check-in";
import { hasPendingExcuse, StudentExcuse } from "./student-excuse";
import { AttendancePrivacyNotice } from "./privacy-notice";
import {
  AttendanceAlert,
  AttendanceBreadcrumb,
  AttendanceHeader,
  focusAttendance,
  formatErrorField,
  IdentityFields,
  type IdentityInput,
} from "./attendance-ui";

type Props = {
  event: PublicAttendanceEvent;
  initialTime: number;
  requestedMode?: string;
  /** Standalone routes skip initial heading focus so the event header stays in view. */
  focusOnLoad?: boolean;
  studentPlaceholders?: Partial<StudentDetailPlaceholders>;
};

export function StudentCheckIn(props: Props) {
  return <StudentCheckInForm key={props.event.code} {...props} />;
}
const recoveryProofPattern = /^[A-Za-z0-9_-]{43,86}$/;
const unconfirmedPass =
  "We couldn't confirm your registration. Use this same browser and your original details to recover your pass, or ask an officer at the attendance desk.";

function isPass(value: unknown): value is PassReceipt {
  if (!value || typeof value !== "object") return false;
  const { token, registrationId, student } = value as Partial<PassReceipt>;
  return (
    typeof token === "string" &&
    passPattern.test(token) &&
    typeof registrationId === "string" &&
    !!registrationId.trim() &&
    typeof student?.studentId === "string" &&
    /^••••.{1,2}$/u.test(student.studentId) &&
    [student.name, student.program, student.year].every(
      (field) => field === undefined || (typeof field === "string" && /^.?•••$/u.test(field)),
    )
  );
}
const passStorageHelp =
  "This browser saves your private pass, masked details and a recovery key. Anyone using this browser may reopen your pass. Remove it before returning a shared device. Keep track of downloaded and printed copies.";
const choices = [
  { id: "registration", label: "Get my pass", breadcrumb: "Registration" },
  {
    id: "pin",
    label: "Check in with a PIN",
    breadcrumb: "PIN check-in",
    description: "An officer gave you a PIN",
  },
  { id: "excuse", label: "Submit an excuse", breadcrumb: "Submit an excuse" },
] as const;

function registrationFields(message: string, fields: IdentityInput[]) {
  if (/check your student id and full name/i.test(message))
    return fields.filter((field) => field === "studentId" || field === "name");
  return fields.filter((field) => message.startsWith(`${FIELD_LABELS[field]} is `));
}

function StudentCheckInForm({
  event,
  initialTime,
  requestedMode,
  focusOnLoad = true,
  studentPlaceholders,
}: Props) {
  const [receipt, setReceipt] = useState<PassReceipt | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [recoveryKey, setRecoveryKey] = useState<string>();
  const [rejection, setRejection] = useState("");
  const [now, setNow] = useState(initialTime);
  const [canRecover, setCanRecover] = useState(false);
  // A clock boundary must not switch tasks underneath a student or hide a receipt.
  const [startedMode, setStartedMode] = useState<(typeof choices)[number]["id"]>();
  const sending = useRef(false);
  const formArea = useRef<HTMLDivElement>(null);
  const key = `fte-event-pass:${event.code}`;
  const deadline = excuseDeadline({ ...event, roster: [] });
  const { registration, pin, excuse, records } = attendanceActions(event, now);
  const recovering = !registration || !!recoveryKey;
  const passAvailable = registration || !!receipt || canRecover;
  const available = { registration: passAvailable, pin, excuse };
  const fallback =
    !ready || passAvailable ? "registration" : pin ? "pin" : excuse ? "excuse" : "registration";
  const explicitMode =
    requestedMode === "excuse" || requestedMode === "pin" || requestedMode === "registration"
      ? requestedMode
      : undefined;
  const mode = explicitMode ?? startedMode ?? fallback;
  function rememberMode() {
    if (!explicitMode) setStartedMode(mode);
  }
  const choice = choices.find(({ id }) => id === mode)!;
  const previousMode = useRef(mode);
  const fields: IdentityInput[] = [
    "studentId",
    ...event.fields.filter((field) => field === "name"),
    ...event.fields.filter((field) => field !== "name"),
  ];

  useEffect(() => {
    const first = event.sessions[0];
    const boundaries = [
      event.registrationOpensAt ?? first?.opensAt,
      event.registrationClosesAt ?? first?.closesAt,
      ...event.sessions.flatMap((s) => [s.opensAt, s.closesAt]),
    ].map((iso) => Date.parse(iso ?? ""));
    boundaries.push(Date.parse(deadline) + 1);
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      const time = Date.now();
      setNow(time);
      const next = Math.min(...boundaries.filter((boundary) => boundary > time));
      if (Number.isFinite(next)) timer = setTimeout(update, Math.min(next - time, 2 ** 31 - 1));
    };
    timer = setTimeout(update, 0);
    return () => clearTimeout(timer);
  }, [deadline, event.registrationClosesAt, event.registrationOpensAt, event.sessions]);

  useEffect(() => {
    if (
      // The excuse form chooses its heading after reading the tab's recovery key.
      mode !== "excuse" &&
      ((focusOnLoad && requestedMode === mode) || previousMode.current !== mode) &&
      (ready || mode !== "registration")
    ) {
      focusAttendance(formArea.current?.querySelector("[data-ea-heading]") ?? null);
    }
    previousMode.current = mode;
  }, [focusOnLoad, mode, ready, requestedMode]);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        setCanRecover(recoveryProofPattern.test(localStorage.getItem(`${key}:device`) ?? ""));
        const saved = localStorage.getItem(key);
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (isPass(parsed)) setReceipt(parsed);
          else throw new SyntaxError();
        }
      } catch (err) {
        setError(
          err instanceof SyntaxError
            ? "We couldn't read the saved pass. Enter your original details to try recovery, or ask an officer at the desk."
            : "Browser storage is unavailable. Enable it before registering, or ask an officer at the desk.",
        );
      }
      // A default excuse flow can outlive its deadline. Explicit links still win.
      if (hasPendingExcuse(event.code)) setStartedMode("excuse");
      setReady(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [event.code, key]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current) return;
    const data = new FormData(e.currentTarget);
    const studentValues = Object.fromEntries(fields.map((f) => [f, String(data.get(f) ?? "")]));
    const placeholderError = validateStudentDetailsAgainstPlaceholders(
      studentValues,
      studentPlaceholders,
    );
    if (placeholderError) {
      setRejection(placeholderError.message);
      focusAttendance(document.getElementById(`ea-field-${placeholderError.field}`), "center");
      return;
    }
    setRejection("");
    setError("");
    let credential: string;
    try {
      credential = localStorage.getItem(`${key}:device`) ?? "";
      if (
        recovering &&
        (!recoveryProofPattern.test(credential) || (recoveryKey && recoveryKey !== credential))
      ) {
        setCanRecover(false);
        setError("The recovery key is unavailable. Ask an officer at the attendance desk.");
        return;
      }
      if (!recoveryProofPattern.test(credential)) {
        credential = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
          .replaceAll("+", "-")
          .replaceAll("/", "_")
          .replaceAll("=", "");
        // Persist recovery proof before sending: retries after a lost response are safe.
        localStorage.setItem(`${key}:device`, credential);
      }
      setCanRecover(true);
    } catch {
      setRejection(
        "This browser couldn't save a recovery key. Enable site storage or ask an officer at the desk.",
      );
      return;
    }
    sending.current = true;
    setBusy(true);
    try {
      const { response, body } = await attendanceJson(`/api/event-attendance/${event.code}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          student: Object.fromEntries(["studentId", ...event.fields].map((f) => [f, data.get(f)])),
          credential,
          consent: data.get("consent") === "on",
          noticeVersion: event.privacyNotice?.version,
          noticeToken: event.noticeToken,
          website: data.get("website"),
        }),
      });
      if (!formArea.current) return;
      if (!response.ok || !isPass(body)) {
        if (
          !response.ok &&
          response.status < 500 &&
          response.status !== 408 &&
          typeof body?.error === "string" &&
          body.error.trim()
        ) {
          setRejection(body.error);
        } else {
          setRecoveryKey(credential);
          setRejection(unconfirmedPass);
        }
        return;
      }
      const {
        token,
        registrationId,
        student: { studentId, name, program, year },
      } = body;
      const pass = { token, registrationId, student: { studentId, name, program, year } };
      setRecoveryKey(undefined);
      setReceipt(pass);
      try {
        localStorage.setItem(key, JSON.stringify(pass));
      } catch {
        setError(
          "Your pass was issued, but this browser could not save it. Download the QR image or print a copy now so you can show it at the venue.",
        );
      }
    } catch {
      setRecoveryKey(credential);
      setRejection(`We couldn't reach the server. ${unconfirmedPass}`);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <AttendanceBreadcrumb
        detail={
          mode === "registration" && !registration && records
            ? "Attendance records"
            : choice.breadcrumb
        }
      />
      <section className="ea-public ea-flow">
        <AttendanceHeader event={event} />
        {choices.some(({ id }) => available[id]) && (
          <nav className="ea-mode-choices" aria-labelledby="ea-choice-label">
            <p id="ea-choice-label">What do you need to do?</p>
            <div className="ea-choice-links">
              {choices
                .filter(({ id }) => available[id])
                .map((option) => (
                  <Link
                    key={option.id}
                    href={`/attend/${event.code}?mode=${option.id}`}
                    scroll={false}
                    aria-current={mode === option.id ? "page" : undefined}
                    aria-label={option.label}
                    aria-describedby={
                      "description" in option ? "ea-choice-pin-description" : undefined
                    }
                  >
                    <span>{option.label}</span>
                    {"description" in option && (
                      <small id="ea-choice-pin-description">{option.description}</small>
                    )}
                  </Link>
                ))}
            </div>
          </nav>
        )}
        <div
          ref={formArea}
          className="ea-mode-content"
          key={mode}
          onChangeCapture={rememberMode}
          onSubmitCapture={rememberMode}
        >
          {mode === "pin" ? (
            <PinCheckIn event={event} now={now} studentPlaceholders={studentPlaceholders} />
          ) : mode === "excuse" ? (
            <StudentExcuse
              event={event}
              deadline={deadline}
              closed={!excuse}
              focusOnLoad={focusOnLoad}
              studentPlaceholders={studentPlaceholders}
            />
          ) : (
            <>
              {error && <AttendanceAlert id="ea-pass-message" message={error} />}
              {!ready ? (
                <p role="status">Loading saved pass…</p>
              ) : receipt ? (
                <>
                  <PassCard receipt={receipt} code={event.code} sessions={event.sessions} />
                  <AttendancePrivacyNotice event={event} />
                  <p className="ea-hint">{passStorageHelp}</p>
                  <button
                    className="ea-link-button"
                    type="button"
                    onClick={() => {
                      if (
                        !window.confirm(
                          "Remove this event’s saved pass and recovery key from this browser? Download or print your pass first. This does not delete your council registration, withdraw consent, revoke the pass or remove downloaded and printed copies.",
                        )
                      )
                        return;
                      try {
                        localStorage.removeItem(key);
                        localStorage.removeItem(`${key}:device`);
                        setReceipt(null);
                        setCanRecover(false);
                        setError(
                          "Saved pass and recovery key removed from this browser. Your registration and attendance records are unchanged.",
                        );
                      } catch {
                        setError(
                          "This browser could not remove the saved pass. Clear this event’s site data before returning a shared device.",
                        );
                      }
                    }}
                  >
                    Remove saved pass from this browser
                  </button>
                </>
              ) : !passAvailable ? (
                <section>
                  <h2 tabIndex={-1} data-ea-heading>
                    {event.status === "open" &&
                    now < Date.parse(event.registrationOpensAt ?? event.sessions[0]?.opensAt ?? "")
                      ? "Registration is not open yet"
                      : "Registration is closed"}
                  </h2>
                  {records && !pin && !excuse ? (
                    <p>
                      To check your attendance, reopen this link in the browser where you saved your
                      pass. Without the pass, ask an officer at the council office to check your
                      record. Bring your school ID.
                    </p>
                  ) : (
                    <p>
                      Already have a pass? Open this link in the browser you used to register. No
                      pass? Go to the help desk at the venue with your school ID. An officer can
                      look you up or record you as a walk-in.
                    </p>
                  )}
                </section>
              ) : (
                <form
                  className="ea-form"
                  onSubmit={submit}
                  onChange={() => {
                    if (rejection) setRejection("");
                  }}
                >
                  <h2 tabIndex={-1} data-ea-heading>
                    {!recovering ? "Registration" : "Recover saved registration"}
                  </h2>
                  <IdentityFields
                    fields={fields}
                    invalid={registrationFields(rejection, fields)}
                    errorId="ea-registration-error"
                    error={rejection}
                    nameHint="ea-registration-name-hint"
                    placeholders={studentPlaceholders}
                  />
                  <div className="ea-honeypot" aria-hidden="true">
                    <label>
                      Website
                      <input name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
                    </label>
                  </div>
                  <AttendancePrivacyNotice
                    event={event}
                    consentId="ea-registration-consent"
                    errorId={
                      /consent checkbox/i.test(rejection) ? "ea-registration-error" : undefined
                    }
                  />
                  <AttendanceAlert
                    id="ea-registration-error"
                    message={formatErrorField(rejection, fields) ? "" : rejection}
                  />
                  <button disabled={busy} type="submit">
                    {busy
                      ? !recovering
                        ? "Registering…"
                        : "Recovering pass…"
                      : recovering
                        ? "Recover saved registration"
                        : "Register and get my pass"}
                  </button>
                  <p className="ea-hint">
                    {!recovering
                      ? "Registration does not record attendance. "
                      : "Use this browser’s saved key and your original registration details. "}
                    Already registered on another device? Ask an officer at the desk. Student ID
                    alone cannot recover a pass. No mobile data on the day? Save or print your pass
                    now.
                  </p>
                  <p className="ea-hint">{passStorageHelp}</p>
                </form>
              )}
            </>
          )}
        </div>
        {mode !== "excuse" && (
          <p className="ea-hint">
            <Link className="ea-excuse-link" href={`/attend/${event.code}/excuse/status`}>
              Already sent an excuse? Check its status
            </Link>
          </p>
        )}
      </section>
    </>
  );
}
