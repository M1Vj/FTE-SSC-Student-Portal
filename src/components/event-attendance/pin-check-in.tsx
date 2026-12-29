"use client";
import { attendanceJson } from "./my-attendance";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { sessionOpen, type PublicAttendanceEvent } from "@/domain/event-attendance";
import {
  validateStudentDetailsAgainstPlaceholders,
  type StudentDetailPlaceholders,
} from "@/domain/student-detail-placeholders";
import { AttendancePrivacyNotice } from "./privacy-notice";
import {
  AttendanceAlert,
  focusAttendance,
  formatErrorField,
  IdentityFields,
} from "./attendance-ui";
import { formatSessionWindow } from "./format";
type Confirmation = {
  duplicate: boolean;
  studentId: string;
  name?: string;
  checkedAt: string;
  sessionTitle: string;
};
const unconfirmed =
  "We couldn't confirm check-in. Your attendance may already be recorded. Ask an officer to check your record.";
export function PinCheckIn({
  event,
  now,
  studentPlaceholders,
}: {
  event: PublicAttendanceEvent;
  now: number;
  studentPlaceholders?: Partial<StudentDetailPlaceholders>;
}) {
  const [result, setResult] = useState<Confirmation | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [identity, setIdentity] = useState<Record<string, string>>();
  const heading = useRef<HTMLHeadingElement>(null);
  const returning = useRef(false);
  const sending = useRef(false);
  const fields = ["studentId" as const, ...event.fields];
  const eligible = event.selfCheckIn
    ? event.sessions.filter((s) => sessionOpen({ ...event, roster: [] }, s, now))
    : [];
  const [selected, setSelected] = useState(eligible[0]?.id ?? "");
  const sessionId = eligible.some((s) => s.id === selected) ? selected : "";
  const another = eligible.find((s) => s.id !== selected);
  const sessionError = /session window|session was not found/i.test(error);
  const pinError = /\bpin\b/i.test(error);
  const formatError = !!formatErrorField(error, fields);

  useEffect(() => {
    if (result || returning.current) focusAttendance(heading.current);
    returning.current = false;
  }, [result]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current || !sessionId) return;
    const data = new FormData(e.currentTarget);
    const student = Object.fromEntries(fields.map((key) => [key, String(data.get(key) ?? "")]));
    const placeholderError = validateStudentDetailsAgainstPlaceholders(
      student,
      studentPlaceholders,
    );
    if (placeholderError) {
      setError(placeholderError.message);
      focusAttendance(document.getElementById(`ea-field-${placeholderError.field}`), "center");
      return;
    }
    setError("");
    sending.current = true;
    setBusy(true);
    try {
      const { response, body } = await attendanceJson(`/api/event-attendance/${event.code}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "self",
          sessionId,
          student,
          pin: data.get("pin"),
          consent: data.get("consent") === "on",
          noticeVersion: event.privacyNotice?.version,
          noticeToken: event.noticeToken,
          website: data.get("website"),
        }),
      });
      if (
        !response.ok ||
        typeof body?.duplicate !== "boolean" ||
        typeof body.checkedAt !== "string" ||
        !Number.isFinite(Date.parse(body.checkedAt)) ||
        typeof body.studentId !== "string" ||
        !/^••••.{0,2}$/u.test(body.studentId) ||
        (body.name !== undefined && (typeof body.name !== "string" || !/^.•••$/u.test(body.name)))
      ) {
        setError(
          !response.ok &&
            response.status < 500 &&
            response.status !== 408 &&
            typeof body?.error === "string" &&
            body.error
            ? body.error
            : unconfirmed,
        );
        return;
      }
      setIdentity(student);
      setSelected(sessionId);
      setResult({
        ...body,
        sessionTitle: eligible.find((s) => s.id === sessionId)?.title ?? "selected session",
      });
    } catch {
      setError(unconfirmed);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return (
    <section>
      {result ? (
        <section className="ea-confirm" role="status">
          <h2 ref={heading} tabIndex={-1} data-ea-heading>
            {result.duplicate ? "Attendance was already recorded for " : "Attendance recorded for "}
            {result.sessionTitle}
          </h2>
          <p>{[result.name, result.studentId].filter(Boolean).join(" · ")}</p>
          <p>
            Recorded at{" "}
            {new Date(result.checkedAt).toLocaleString("en-PH", {
              timeZone: "Asia/Manila",
              weekday: "short",
              month: "short",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
            })}{" "}
            (Philippine time).
          </p>
          {another && (
            <button
              type="button"
              onClick={() => {
                setSelected(another.id);
                returning.current = true;
                setResult(null);
              }}
            >
              Check in to another session
            </button>
          )}
          <p>
            This confirms attendance for this session only. Complete the other required sessions
            separately.
          </p>
        </section>
      ) : !eligible.length ? (
        <section className="ea-confirm">
          <h2 ref={heading} tabIndex={-1} data-ea-heading>
            {busy ? "Checking in…" : "No PIN sessions are open"}
          </h2>
          {error && <AttendanceAlert id="ea-pin-error" message={error} />}
          <p>Ask an officer at the attendance desk for help.</p>
        </section>
      ) : (
        <form
          onSubmit={submit}
          onChange={() => {
            if (error) setError("");
          }}
          className="ea-form"
        >
          <h2 ref={heading} tabIndex={-1} data-ea-heading>
            PIN check-in
          </h2>
          <label>
            Session
            <select
              name="sessionId"
              required
              value={sessionId}
              disabled={busy}
              aria-invalid={sessionError || undefined}
              aria-describedby={sessionError ? "ea-pin-error" : undefined}
              onChange={(e) => setSelected(e.target.value)}
            >
              {!sessionId && <option value="">Choose an open session</option>}
              {event.sessions.map((s) => {
                const open = eligible.includes(s);
                return (
                  <option key={s.id} value={s.id} disabled={!open}>
                    {s.title} ·{" "}
                    {open
                      ? formatSessionWindow(s.opensAt, s.closesAt)
                      : now < Date.parse(s.opensAt)
                        ? "Not open yet"
                        : "Closed"}
                  </option>
                );
              })}
            </select>
          </label>
          {!sessionId && <p role="status">Choose an open session and enter its current PIN.</p>}
          <label>
            Session PIN
            <input
              key={sessionId}
              name="pin"
              inputMode="numeric"
              pattern="[0-9]{6}"
              minLength={6}
              maxLength={6}
              required
              autoComplete="off"
              aria-invalid={pinError || undefined}
              aria-describedby={pinError ? "ea-pin-hint ea-pin-error" : "ea-pin-hint"}
              onChange={() => {
                if (error) setError("");
              }}
            />
          </label>
          <p id="ea-pin-hint" className="ea-hint">
            Enter the six-digit PIN currently displayed by your officer. It changes every 45
            seconds.
          </p>
          {pinError && <AttendanceAlert id="ea-pin-error" message={error} />}
          <IdentityFields
            fields={fields}
            values={identity}
            invalid={!formatError && /student id/i.test(error) ? ["studentId"] : []}
            errorId="ea-pin-error"
            error={error}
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
            consentId="ea-pin-consent"
            errorId={/consent checkbox/i.test(error) ? "ea-pin-error" : undefined}
          />
          {!pinError && !formatError && <AttendanceAlert id="ea-pin-error" message={error} />}
          <button
            disabled={busy || !sessionId}
            type="submit"
            aria-describedby={error === unconfirmed ? "ea-pin-error" : undefined}
          >
            {busy ? "Checking in…" : "Check in"}
          </button>
          <p className="ea-hint">
            No phone or reliable connection? Ask an officer to scan or enter your student ID.
          </p>
        </form>
      )}
    </section>
  );
}
