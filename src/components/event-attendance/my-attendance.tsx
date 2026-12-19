"use client";
import { useRef, useState } from "react";
import { focusAttendance } from "./attendance-ui";

type Session = {
  id: string;
  title: string;
  opensAt: string;
  state: "recorded" | "not-scanned" | "not-started";
  checkedAt?: string;
};
const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-PH", {
    timeZone: "Asia/Manila",
    hour: "numeric",
    minute: "2-digit",
  });

/** Lets the pass holder confirm which sessions officers have recorded for them. */
export function MyAttendance({ code, token }: { code: string; token: string }) {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [checkedAt, setCheckedAt] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [staleReason, setStaleReason] = useState<"offline" | "error" | null>(null);
  const stale = staleReason !== null;
  const status = useRef<HTMLParagraphElement>(null);
  function showOffline() {
    setMessage("You're offline. Connect to check your attendance.");
    setStaleReason(sessions ? "offline" : null);
  }
  async function check() {
    if (busy) return;
    if (!navigator.onLine) {
      showOffline();
      requestAnimationFrame(() => focusAttendance(status.current, "center"));
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/event-attendance/${code}/my-attendance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Attendance can't be checked right now.");
      setSessions(body.sessions);
      setCheckedAt(body.checkedAt);
      setStaleReason(null);
      const recorded = (body.sessions as Session[]).filter((s) => s.state === "recorded").length;
      setMessage(
        `${recorded} of ${body.sessions.length} ${body.sessions.length === 1 ? "session" : "sessions"} recorded.`,
      );
    } catch {
      if (!navigator.onLine) {
        showOffline();
      } else {
        setStaleReason(sessions ? "error" : null);
        setMessage("Attendance can't be checked right now. Try again shortly.");
      }
    } finally {
      setBusy(false);
      requestAnimationFrame(() => focusAttendance(status.current, "center"));
    }
  }
  let statusMessage = message;
  if (stale) {
    const previousResults = `Showing results from ${time(checkedAt)}.`;
    if (busy) {
      statusMessage = `Checking again. ${previousResults}`;
    } else if (staleReason === "offline") {
      statusMessage = `You're offline. ${previousResults} Reconnect and check again.`;
    } else {
      statusMessage = `Couldn't refresh. ${previousResults}`;
    }
  }
  return (
    <section className="ea-my-attendance" aria-labelledby="ea-my-attendance-title">
      <h3 id="ea-my-attendance-title">My attendance</h3>
      <button type="button" onClick={check} disabled={busy}>
        {busy ? "Checking…" : "Check my attendance"}
      </button>
      <p role="status" tabIndex={-1} ref={status}>
        {statusMessage}
      </p>
      {sessions && (
        <>
          <ul
            data-stale={stale || undefined}
            aria-label={stale ? "Previous attendance results" : undefined}
          >
            {sessions.map((s) => (
              <li key={s.id}>
                <strong>{s.title}:</strong>{" "}
                {s.state === "recorded"
                  ? `Recorded ${s.checkedAt ? time(s.checkedAt) : ""} ✓`
                  : s.state === "not-started"
                    ? `Starts ${time(s.opensAt)}`
                    : "Not scanned yet"}
              </li>
            ))}
          </ul>
          <p className="ea-hint">
            Last checked {time(checkedAt)}. Scans made offline can take a few minutes to appear.
          </p>
        </>
      )}
    </section>
  );
}
