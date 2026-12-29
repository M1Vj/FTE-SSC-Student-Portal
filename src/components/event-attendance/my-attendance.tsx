"use client";
import { useEffect, useRef, useState } from "react";
import { focusAttendance } from "./attendance-ui";
import { formatManila as time } from "./format";

// Bound the whole exchange, including a stalled response body. A late result must
// never settle a newer attempt, even if the transport ignores cancellation.
export async function attendanceJson(url: string, init: RequestInit) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error("Attendance request timed out."));
      controller.abort();
    }, 15_000);
  });
  try {
    const response = await Promise.race([
      fetch(url, { ...init, signal: controller.signal }),
      timeout,
    ]);
    const body = await Promise.race([response.json().catch(() => null), timeout]);
    return { response, body };
  } finally {
    clearTimeout(timer);
  }
}

type Session = {
  id: string;
  title: string;
  opensAt: string;
  state: "recorded" | "not-scanned" | "not-started";
  checkedAt?: string;
};
function validTime(value: unknown) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isSnapshot(value: unknown): value is { checkedAt: string; sessions: Session[] } {
  if (!value || typeof value !== "object") return false;
  const { checkedAt, sessions } = value as { checkedAt?: unknown; sessions?: Session[] };
  return (
    validTime(checkedAt) &&
    Array.isArray(sessions) &&
    sessions.length > 0 &&
    sessions.every(
      (session) =>
        typeof session?.id === "string" &&
        session.id.trim() &&
        typeof session.title === "string" &&
        session.title.trim() &&
        validTime(session.opensAt) &&
        (session.state === "recorded"
          ? validTime(session.checkedAt)
          : session.state === "not-scanned" || session.state === "not-started"),
    ) &&
    new Set(sessions.map((session) => session.id)).size === sessions.length
  );
}
/** Lets the pass holder confirm which sessions officers have recorded for them. */
export function MyAttendance({ code, token }: { code: string; token: string }) {
  return <PassAttendance key={`${code}:${token}`} code={code} token={token} />;
}

function PassAttendance({ code, token }: { code: string; token: string }) {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [checkedAt, setCheckedAt] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [staleReason, setStaleReason] = useState<"offline" | "error" | "limit" | null>(null);
  const stale = staleReason !== null || (busy && sessions !== null);
  const status = useRef<HTMLParagraphElement>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  function cancel(timedOut: boolean) {
    if (!active.current) return;
    active.current.abort();
    active.current = null;
    setBusy(false);
    setStaleReason(sessions ? "error" : null);
    setMessage(timedOut ? "Check timed out. Try again." : "Check cancelled.");
    focusAttendance(status.current, "center");
  }
  function showOffline() {
    setMessage("You're offline. Connect to check your attendance.");
    setStaleReason(sessions ? "offline" : null);
  }
  async function check() {
    if (active.current) return;
    if (!navigator.onLine) {
      showOffline();
      requestAnimationFrame(() => focusAttendance(status.current, "center"));
      return;
    }
    setBusy(true);
    setMessage("");
    const controller = new AbortController();
    active.current = controller;
    const timer = setTimeout(() => cancel(true), 15_000);
    controller.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
    try {
      const response = await fetch(`/api/event-attendance/${code}/my-attendance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (response.status === 429) {
        setStaleReason(sessions ? "limit" : null);
        setMessage("Too many checks. Wait a minute and try again.");
        return;
      }
      const body = await response.json();
      if (controller.signal.aborted) return;
      if (
        response.status === 400 &&
        typeof body?.error === "string" &&
        body.error.startsWith("We couldn't find this pass.")
      ) {
        setSessions(null);
        setCheckedAt("");
        setStaleReason(null);
        setMessage(
          "We couldn't verify this pass. It may have been replaced. Ask an officer at the desk.",
        );
        return;
      }
      if (!response.ok || !isSnapshot(body)) throw new Error();
      setSessions(body.sessions);
      setCheckedAt(body.checkedAt);
      setStaleReason(null);
      const recorded = body.sessions.filter((s) => s.state === "recorded").length;
      setMessage(
        `${recorded} of ${body.sessions.length} ${body.sessions.length === 1 ? "session" : "sessions"} recorded.`,
      );
    } catch {
      if (controller.signal.aborted) return;
      if (!navigator.onLine) {
        showOffline();
      } else {
        setStaleReason(sessions ? "error" : null);
        setMessage(
          sessions
            ? "Couldn't refresh."
            : "Attendance can't be checked right now. Try again shortly.",
        );
      }
    } finally {
      clearTimeout(timer);
      if (!controller.signal.aborted) {
        active.current = null;
        setBusy(false);
        requestAnimationFrame(() => {
          if (!active.current) focusAttendance(status.current, "center");
        });
      }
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
      statusMessage = `${message} ${previousResults}`;
    }
  }
  return (
    <section className="ea-my-attendance" aria-labelledby="ea-my-attendance-title">
      <h3 id="ea-my-attendance-title">My attendance</h3>
      <button type="button" onClick={check} disabled={busy}>
        {busy ? "Checking…" : "Check my attendance"}
      </button>
      {busy && (
        <button type="button" onClick={() => cancel(false)}>
          Cancel check
        </button>
      )}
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
