"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type QrScanner from "qr-scanner";
import type { PublicAttendanceEvent, AttendanceRecord } from "@/domain/event-attendance";
import {
  hashPass,
  passPattern,
  type OfflineSnapshot,
  type Registration,
  type ScanResult,
  type SyncAck,
} from "@/domain/event-pass";
import {
  OfflineReleaseQueueFullError,
  OfflineStorageUnavailable,
  PendingOfflineEvidenceError,
  StaleOfflineScopeError,
  acknowledge,
  acknowledgeRetiredDevices,
  clearOffline,
  compensateRetiredScope,
  createScannerSession,
  enqueueAttempt,
  queuedAttempts,
  readOfflineScope,
  readSnapshot,
  confirmAttendance,
  reserveOfflinePreparation,
  resolveAttempt,
  saveSnapshot,
  type OfflineScopeState,
  type PendingDeviceRelease,
  type QueuedAttempt,
} from "./offline-store";
import {
  Button,
  ButtonLink,
  Card,
  Dialog,
  type DialogProps,
  Sheet,
  SelectField,
  TextField,
  usePageTitle,
  ConfirmDialog,
  RadioGroupField,
  CheckboxField,
  PendingButton,
  ReasonDialog,
} from "../ui";
import {
  giveFeedback,
  plainResult,
  readFeedbackPreference,
  recentScanAck,
  saveFeedbackPreference,
  scannerSyncStatus,
  SCAN_RETRY_HOLD_MS,
  unlockAudio,
  type FeedbackKind,
  type ScanAck,
} from "./scanner-feedback";
import { createScannerPause } from "./scanner-pause";
import { formatManila } from "@/components/event-attendance/format";
import { FIELD_LABELS, sessionOpen, WALKIN_REASONS } from "@/domain/event-attendance";
const endpoint = "/api/admin/event-attendance/scanner";
const clearReadError =
  "Offline data was cleared, but current local status could not be re-checked. Reopen or check pending scans before leaving this device.";
type Result = {
  kind: "recorded" | "duplicate" | "pending" | "error";
  message: string;
  hint?: string;
  student?: Registration["student"];
  record?: AttendanceRecord;
  undoUntil?: number;
};
type ScannerAck = ScanAck<Registration["student"]> & {
  registrationId?: string;
  expiresAt?: number;
  scopeDeviceId?: string;
  preparedAt?: string;
};
type DrainReleasesResult = {
  attempted: number;
  confirmed: number;
  remaining: PendingDeviceRelease[];
  authError: RequestError | null;
  error: unknown;
};
function isExpiredAt(expiresAt: string, now = Date.now()): boolean {
  const expiresAtMs = Date.parse(expiresAt);
  return Number.isNaN(expiresAtMs) || now >= expiresAtMs;
}
function sameSnapshot(a: OfflineSnapshot | undefined, b: OfflineSnapshot | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.actor === b.actor &&
    a.code === b.code &&
    a.deviceId === b.deviceId &&
    a.preparedAt === b.preparedAt &&
    a.expiresAt === b.expiresAt &&
    a.revision === b.revision
  );
}
class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
function isAuthDenial(error: unknown): error is RequestError {
  return error instanceof RequestError && (error.status === 401 || error.status === 403);
}
const AUTH_SIGNIN_MESSAGE = "Sign in again before syncing. Your pending evidence is retained.";
const AUTH_DENIED_MESSAGE =
  "Scanner access was denied. Sign in again and reopen the scanner; your pending evidence is retained.";
const SAFE_AUTH_MESSAGES = new Set([
  AUTH_SIGNIN_MESSAGE,
  "Authorized officer session and same-origin request required.",
  "Officer access revoked.",
  "Session revoked.",
]);
function isJsonContentType(response: Response): boolean {
  return Boolean(
    response.headers?.get?.("content-type")?.toLowerCase().includes("application/json"),
  );
}
function extractErrorString(data: unknown): string {
  if (!data || typeof data !== "object" || Array.isArray(data)) return "";
  try {
    const error = (data as { error?: unknown }).error;
    return typeof error === "string" ? error.trim() : "";
  } catch {
    return "";
  }
}
function authErrorMessage(status: number, data: unknown): string {
  const candidate = extractErrorString(data);
  if (SAFE_AUTH_MESSAGES.has(candidate)) return candidate;
  return status === 403 ? AUTH_DENIED_MESSAGE : AUTH_SIGNIN_MESSAGE;
}
function syncAuthNotice(message: string): string {
  return /pending evidence is retained/i.test(message)
    ? message
    : `${message} Reopen the scanner after signing in; pending evidence is retained.`;
}
function summarizeQueue(attempts: readonly QueuedAttempt[]) {
  const pending = attempts.filter((attempt) => !attempt.ack).length;
  return { pending, review: attempts.length - pending };
}
// Do not settle any part of a batch until every submitted attempt has one known outcome.
function matchesBatch(acks: unknown, batch: readonly QueuedAttempt[]): acks is SyncAck[] {
  if (!Array.isArray(acks) || acks.length !== batch.length) return false;
  const remaining = new Set(batch.map((attempt) => attempt.attemptId));
  return acks.every(
    (ack) =>
      ack &&
      remaining.delete(ack.attemptId) &&
      ["accepted", "already recorded", "rejected", "needs review"].includes(ack.status) &&
      (ack.message === undefined || typeof ack.message === "string"),
  );
}
const maxAdmissionIdLength = 256;
function boundAdmissionHeader(value: unknown): string | undefined {
  return typeof value === "string" &&
    value.length > 0 &&
    value.length <= maxAdmissionIdLength &&
    value.trim() === value &&
    !/[\r\n]/.test(value)
    ? value
    : undefined;
}
class TransportError extends Error {}
async function scannerRequest<T>(url: string, body?: unknown, admissionId?: string): Promise<T> {
  const admissionHeader = boundAdmissionHeader(admissionId);
  let response: Response;
  try {
    response = await fetch(
      url,
      body === undefined
        ? {
            cache: "no-store",
            ...(admissionHeader ? { headers: { "X-Admin-Admission": admissionHeader } } : {}),
            signal: AbortSignal.timeout(5000),
          }
        : {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(admissionHeader ? { "X-Admin-Admission": admissionHeader } : {}),
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(5000),
          },
    );
  } catch {
    throw new TransportError(
      "Connection unavailable. Your prepared queue will be used when possible.",
    );
  }
  const isJson = isJsonContentType(response);
  if (response.status === 401 || response.status === 403) {
    let data: unknown = null;
    if (!response.redirected && isJson) {
      try {
        data = await response.json();
      } catch {
        data = null;
      }
    }
    throw new RequestError(authErrorMessage(response.status, data), response.status);
  }
  if (!response.redirected && response.status === 429 && !isJson) {
    throw new RequestError("Too many scans. Wait a moment.", 429);
  }
  if (!response.redirected && response.status >= 500 && !isJson) {
    throw new RequestError("Attendance request failed.", response.status);
  }
  if (response.redirected || !isJson) {
    throw new RequestError(AUTH_SIGNIN_MESSAGE, 401);
  }
  const data = await response.json().catch(() => {
    // A truncated rejection is still a rejection, even if the error message was lost.
    if (!response.ok)
      throw new RequestError(
        response.status === 429 ? "Too many scans. Wait a moment." : "Attendance request failed.",
        response.status,
      );
    throw new TransportError(
      "Response interrupted. Your prepared queue will be used when possible.",
    );
  });
  if (!response.ok) {
    throw new RequestError(
      extractErrorString(data) || "Attendance request failed.",
      response.status,
    );
  }
  return data as T;
}
function FindHost({
  desk,
  open,
  onOpenChange,
  switchDialog,
  children,
}: {
  desk: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  switchDialog: Omit<DialogProps, "children">;
  children: React.ReactNode;
}) {
  const description = "Check the physical school ID before recording.";
  // Reuse the lookup dialog for confirmation. Keep the search and any walk-in
  // fields mounted without opening a second modal over the first.
  const switching = switchDialog.open;
  return (
    <>
      {desk && (
        <section className="ea-desk-panel" aria-label="Help desk">
          <h2 className="ea-desk-panel__title">Help desk</h2>
          <p className="ea-hint">{description}</p>
          {children}
        </section>
      )}
      <Dialog
        {...(switching || desk
          ? switchDialog
          : { open, onOpenChange, title: "Find student", description })}
        focusView={switching ? "switch" : "find"}
      >
        {!desk && <div hidden={switching}>{children}</div>}
      </Dialog>
    </>
  );
}
async function deviceHasCamera(): Promise<boolean> {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.some((device) => device.kind === "videoinput");
  } catch {
    // The browser would not say, so keep the advice to allow the camera.
    return true;
  }
}
function isDomErrorName(error: unknown, name: string): boolean {
  return typeof error === "object" && error !== null && (error as { name?: unknown }).name === name;
}
function isPotentiallyAdmittedPrepareFailure(error: unknown): boolean {
  return error instanceof TransportError || (error instanceof RequestError && error.status >= 500);
}
function attemptLabel(a: QueuedAttempt, snapshot: OfflineSnapshot | undefined) {
  const registration = snapshot?.registrations.find((r) => r.id === a.registrationId);
  return {
    name: registration
      ? `${registration.student.name ?? "Student"} · ${registration.student.studentId}`
      : "Student not in this phone's list",
    time: new Date(a.capturedAt).toLocaleTimeString("en-PH", {
      timeZone: "Asia/Manila",
      hour: "numeric",
      minute: "2-digit",
    }),
  };
}
// The device clock suggests a line. Only the server and the existing offline
// capture checks decide whether an attempt can count.
function scheduledSessions(event: PublicAttendanceEvent, now: number) {
  const full = { ...event, roster: [] };
  return event.sessions.filter((s) => sessionOpen(full, s, now));
}

function sessionAdvice(event: PublicAttendanceEvent, sessionId: string, now: number | null) {
  if (now === null) return "";
  const open = scheduledSessions(event, now);
  if (open.some((s) => s.id === sessionId)) return "";
  const selected = event.sessions.find((s) => s.id === sessionId);
  const status = selected
    ? event.status === "open" && Date.parse(selected.opensAt) > now
      ? `${selected.title} opens ${formatManila(selected.opensAt)}.`
      : `${selected.title} appears closed.`
    : "";
  if (selected && open.length === 1)
    return `${status} ${open[0]!.title} appears open. Only continue here if the device clock is wrong.`;
  const action = open.length
    ? `Choose and confirm ${open.length === 1 ? open[0]!.title : "your line"} under Scanner session.`
    : "No session appears open. Check the schedule or ask the event lead for a correction.";
  return [status, action].filter(Boolean).join(" ");
}

export function EventScanner({
  event: initialEvent,
  actor,
  admissionId,
}: {
  event: PublicAttendanceEvent & { revision: number };
  actor: string;
  admissionId?: string | null;
}) {
  usePageTitle({ title: "Event scanner" });
  const [event, setEvent] = useState(initialEvent);
  // Camera callbacks outlive renders; keep their revision check current too.
  const eventRevision = useRef(event.revision);
  const [sessionId, setSessionId] = useState(
    event.sessions.length === 1 ? event.sessions[0]!.id : "",
  );
  const [scheduleTime, setScheduleTime] = useState<number | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const resultPanel = useRef<HTMLElement>(null);
  const [camera, setCamera] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [cameraError, setCameraError] = useState<"" | "blocked" | "missing">("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<QueuedAttempt[]>([]);
  const [queueCounts, setQueueCounts] = useState<ReturnType<typeof summarizeQueue> | null>(null);
  const [pendingReleaseCount, setPendingReleaseCount] = useState(0);
  const [sessionClosed, setSessionClosed] = useState(false);
  const [snapshot, setSnapshot] = useState<OfflineSnapshot>();
  const [snapshotExpiresAt, setSnapshotExpiresAt] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Registration[]>([]);
  const [lookupStatus, setLookupStatus] = useState("");
  const searching = lookupStatus === "Searching…";
  const [notice, setNotice] = useState<string | Error>("");
  const [counts, setCounts] = useState<Record<string, number>>({});
  const countRevision = useRef(0);
  const [countsStale, setCountsStale] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [online, setOnline] = useState(true);
  const [feedbackOn, setFeedbackOn] = useState(true);
  const feedbackRef = useRef(true);
  const [mode, setMode] = useState<"door" | "desk">("door");
  const [pendingSession, setPendingSession] = useState("");
  const [resumeRequired, setResumeRequired] = useState(false);
  const sessionSummary = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    // Start and Resume disappear on success. Preserve focus if the operator
    // moved elsewhere while waiting for camera permission.
    if (camera && !resumeRequired && document.activeElement === document.body)
      sessionSummary.current?.focus();
  }, [camera, resumeRequired]);
  const [discardPrompt, setDiscardPrompt] = useState<{
    error: PendingOfflineEvidenceError;
    renewed: boolean;
  } | null>(null);
  const [clearingBusy, setClearingBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const prepareInFlight = useRef(false);
  const undoInFlight = useRef(false);
  const [undoBusy, setUndoBusy] = useState(false);
  const walkinInFlight = useRef(false);
  const [resolving, setResolving] = useState<QueuedAttempt | null>(null);
  const [walkin, setWalkin] = useState(false);
  const [walkinBusy, setWalkinBusy] = useState(false);
  const [walkinError, setWalkinError] = useState("");
  const cameraPaused = Boolean(
    !sessionId ||
    resumeRequired ||
    findOpen ||
    pendingSession ||
    walkin ||
    walkinBusy ||
    resolving ||
    discardPrompt ||
    clearingBusy ||
    undoBusy ||
    mode === "desk",
  );
  // A running decoder keeps its original callback. Dispatch only to the latest
  // committed session so both the submission and its feedback use that session.
  const scanFrame = useRef<((token: string) => Promise<void>) | null>(null);
  useLayoutEffect(() => {
    scanFrame.current = cameraPaused ? null : scan;
  });
  const [lastUndo, setLastUndo] = useState<{
    attendance: Parameters<typeof confirmAttendance>[2];
    recordId: string;
    until: number;
    name: string;
  } | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      feedbackRef.current = readFeedbackPreference();
      setFeedbackOn(feedbackRef.current);
    }, 0);
    return () => clearTimeout(timer);
  }, []);
  // A wrapped session name can push the short-lived ID check below the camera viewport.
  useLayoutEffect(() => {
    if (camera && result && !cameraPaused)
      resultPanel.current?.scrollIntoView?.({ block: "nearest" });
  }, [camera, cameraPaused, result]);
  // Successful results fade back to "Ready for next pass" so the next student never
  // mistakes the previous name for their own. Errors stay until the next scan.
  useEffect(() => {
    if (!result || result.kind === "error") return;
    const timer = setTimeout(() => setResult(null), 2500);
    return () => clearTimeout(timer);
  }, [result]);
  useEffect(() => {
    if (!lastUndo) return;
    const timer = setTimeout(() => setLastUndo(null), Math.max(0, lastUndo.until - Date.now()));
    return () => clearTimeout(timer);
  }, [lastUndo]);
  const selectedSession = event.sessions.find((s) => s.id === sessionId);
  const sessionTitle = selectedSession?.title ?? "No session selected";
  const video = useRef<HTMLVideoElement>(null);
  const scanner = useRef<QrScanner | null>(null);
  const cameraEpoch = useRef(0);
  const starting = useRef(false);
  const live = useRef(true);
  const boundAdmissionId = boundAdmissionHeader(admissionId);
  const request = useCallback(
    async <T,>(url: string, body?: unknown) => {
      const data = await scannerRequest<T>(url, body, boundAdmissionId);
      if (live.current) setNotice((current) => (current instanceof TransportError ? "" : current));
      return data;
    },
    [boundAdmissionId],
  );
  const inFlight = useRef(false);
  const syncing = useRef(false);
  const clearing = useRef(false);
  const [pause] = useState(createScannerPause);
  const [session] = useState(() => createScannerSession(admissionId));
  const signingOut = useRef(false);
  const [rosterWriteGuard] = useState(() => session.writeGuard(() => !pause.isBlocked()));
  const [expiryGuard] = useState(() => {
    let blocked = false;
    return {
      setBlocked: (value: boolean) => {
        blocked = value;
      },
      guard: session.writeGuard(() => !blocked),
    };
  });
  const expiryWriteGuard = expiryGuard.guard;
  const [settlementWriteGuard] = useState(() => session.writeGuard());
  const offlineFailure = useRef(0);
  const offlineWarning = "Saved online. Stay online and prepare again before scanning offline.";
  async function mirrorAttendance(
    attendance: Parameters<typeof confirmAttendance>[2],
    state: "recorded" | "undone",
  ) {
    try {
      await confirmAttendance(actor, event.code, attendance, state, settlementWriteGuard);
    } catch {
      // The server has already confirmed this action. A local write failure
      // must never enqueue it again or let a stale roster take over.
      if (session.isCurrent()) offlineFailure.current++;
    }
  }
  const denied = useRef(false);
  const canUseRoster = () => live.current && rosterWriteGuard.canWrite();
  const verifySession = () => session.verify().then((current) => current && canUseRoster());
  const scanAck = useRef<ScannerAck | undefined>(undefined);
  const failedScan = useRef<ScanAck | undefined>(undefined);
  const selection = useRef(sessionId);
  const snap = useRef<OfflineSnapshot | undefined>(undefined);
  const snapshotExpiresAtRef = useRef<number | null>(null);
  const searchSeq = useRef(0);
  const pendingReleasesRef = useRef<PendingDeviceRelease[]>([]);
  const drainingReleases = useRef<Promise<DrainReleasesResult> | null>(null);
  const scopeEpoch = useRef(0);
  const scopeReadSeq = useRef(0);
  const scopeAppliedSeq = useRef(0);
  const bumpScopeEpoch = useCallback(() => {
    scopeEpoch.current += 1;
    scopeAppliedSeq.current = ++scopeReadSeq.current;
  }, []);
  const setTrackedSnapshotExpiry = useCallback((expiresAt?: string) => {
    const parsed = expiresAt ? Date.parse(expiresAt) : Number.NaN;
    const next = Number.isNaN(parsed) ? null : parsed;
    snapshotExpiresAtRef.current = next;
    setSnapshotExpiresAt(next);
  }, []);
  const pendingSnapshotExpiry = useRef(false);
  const flushingSnapshotExpiry = useRef(false);
  const redactExpiredSnapshot = useCallback(() => {
    bumpScopeEpoch();
    setTrackedSnapshotExpiry();
    snap.current = undefined;
    scanAck.current = undefined;
    failedScan.current = undefined;
    setSnapshot(undefined);
    setMatches([]);
    setLookupStatus((current) => (current === "complete" ? "" : current));
    setResult((current) =>
      current && (current.student || current.hint?.startsWith("Already counted:"))
        ? {
            ...current,
            student: undefined,
            hint: current.hint?.startsWith("Already counted:") ? undefined : current.hint,
          }
        : current,
    );
  }, [bumpScopeEpoch, setTrackedSnapshotExpiry]);
  const flushExpiredSnapshot = useCallback(async () => {
    if (
      flushingSnapshotExpiry.current ||
      !pendingSnapshotExpiry.current ||
      !live.current ||
      signingOut.current ||
      !session.isCurrent()
    )
      return;
    flushingSnapshotExpiry.current = true;
    try {
      const restored = await readSnapshot(actor, event.code, expiryWriteGuard);
      if (!live.current || !session.isCurrent()) return;
      if (restored) {
        if (isExpiredAt(restored.expiresAt)) return;
        setTrackedSnapshotExpiry(restored.expiresAt);
        pendingSnapshotExpiry.current = false;
        return;
      }
      setTrackedSnapshotExpiry();
      pendingSnapshotExpiry.current = false;
      if (!denied.current && !signingOut.current && !snap.current) {
        setNotice(
          "Offline list expired and removed. Prepare again while online; pending evidence is retained.",
        );
      }
    } catch {
      if (live.current && session.isCurrent() && !denied.current && !snap.current) {
        setNotice(
          "Offline list expired. Prepare again while online; pending evidence is retained.",
        );
      }
    } finally {
      flushingSnapshotExpiry.current = false;
    }
  }, [actor, event.code, expiryWriteGuard, session, setTrackedSnapshotExpiry]);
  const handleSnapshotExpiry = useCallback(() => {
    if (!live.current || !session.isCurrent()) return;
    const current = snap.current;
    const trackedExpiresAt = snapshotExpiresAtRef.current;
    const currentExpired = Boolean(current && isExpiredAt(current.expiresAt));
    const trackedExpired = trackedExpiresAt !== null && Date.now() >= trackedExpiresAt;
    if (currentExpired || trackedExpired) {
      setTrackedSnapshotExpiry();
      if (current) redactExpiredSnapshot();
      pendingSnapshotExpiry.current = true;
      if (signingOut.current && !denied.current) {
        setNotice(
          "Offline list expired. Prepare again while online; pending evidence is retained.",
        );
      }
    }
    if (pendingSnapshotExpiry.current && !signingOut.current) {
      void flushExpiredSnapshot();
    }
  }, [flushExpiredSnapshot, redactExpiredSnapshot, session, setTrackedSnapshotExpiry]);
  const applyScopeState = useCallback(
    (scope: OfflineScopeState) => {
      pendingReleasesRef.current = scope.pendingReleases;
      setPendingReleaseCount(scope.pendingReleases.length);
      setQueueCounts(summarizeQueue(scope.attempts));
      setPending(denied.current ? [] : scope.attempts);

      const liveSnapshot =
        scope.snapshot && !isExpiredAt(scope.snapshot.expiresAt) ? scope.snapshot : undefined;
      const expired = scope.snapshotExpired || Boolean(scope.snapshot && !liveSnapshot);

      if (expired) {
        setTrackedSnapshotExpiry();
        const hadSnapshot = Boolean(snap.current);
        if (hadSnapshot) redactExpiredSnapshot();
        else {
          snap.current = undefined;
          setSnapshot(undefined);
        }
        pendingSnapshotExpiry.current = true;
        if (signingOut.current) {
          if (hadSnapshot && !denied.current) {
            setNotice(
              "Offline list expired. Prepare again while online; pending evidence is retained.",
            );
          }
        } else {
          void flushExpiredSnapshot();
        }
        return;
      }

      if (liveSnapshot) {
        pendingSnapshotExpiry.current = false;
        setTrackedSnapshotExpiry(liveSnapshot.expiresAt);
        if (denied.current) {
          snap.current = undefined;
          setSnapshot(undefined);
          return;
        }
        const previous = snap.current;
        if (!sameSnapshot(previous, liveSnapshot)) {
          snap.current = liveSnapshot;
          setSnapshot(liveSnapshot);
          if (liveSnapshot.revision > eventRevision.current) {
            eventRevision.current = liveSnapshot.revision;
            setEvent((current) => ({
              ...current,
              title: liveSnapshot.title,
              revision: liveSnapshot.revision,
              sessions: liveSnapshot.sessions,
            }));
            if (!liveSnapshot.sessions.some((item) => item.id === selection.current)) {
              selection.current = "";
              setSessionId("");
            }
          }
          if (previous) {
            scanAck.current = undefined;
            failedScan.current = undefined;
            setMatches([]);
            setLookupStatus((current) => (current === "complete" ? "" : current));
          }
        }
        return;
      }

      setTrackedSnapshotExpiry();
      if (snap.current) {
        redactExpiredSnapshot();
      } else {
        if (scanAck.current?.scopeDeviceId) scanAck.current = undefined;
        setSnapshot(undefined);
      }
      pendingSnapshotExpiry.current = false;
    },
    [flushExpiredSnapshot, redactExpiredSnapshot, setTrackedSnapshotExpiry],
  );
  const reconcileScope = useCallback(async (): Promise<OfflineScopeState | null> => {
    if (!live.current || !session.isCurrent()) return null;
    const epoch = scopeEpoch.current;
    const seq = ++scopeReadSeq.current;
    try {
      const scope = await readOfflineScope(actor, event.code, settlementWriteGuard);
      if (!live.current || !(await session.verify())) return null;
      if (scopeEpoch.current !== epoch || seq <= scopeAppliedSeq.current) return null;
      scopeAppliedSeq.current = seq;
      applyScopeState(scope);
      return scope;
    } catch {
      if (
        live.current &&
        session.isCurrent() &&
        scopeEpoch.current === epoch &&
        seq > scopeAppliedSeq.current
      )
        setQueueCounts(null);
      return null;
    }
  }, [actor, applyScopeState, event.code, session, settlementWriteGuard]);
  useEffect(() => {
    if (snapshotExpiresAt === null) return;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const remaining = snapshotExpiresAt - Date.now();
      if (remaining <= 0) {
        handleSnapshotExpiry();
        return;
      }
      timer = setTimeout(schedule, Math.min(remaining, 2_147_483_647));
    };
    timer = setTimeout(
      schedule,
      Math.max(0, Math.min(snapshotExpiresAt - Date.now(), 2_147_483_647)),
    );
    return () => clearTimeout(timer);
  }, [snapshotExpiresAt, handleSnapshotExpiry]);
  const retry = useRef(0);
  const retryAt = useRef(0);
  async function refreshPending() {
    const list = await queuedAttempts(actor, event.code, settlementWriteGuard);
    if (live.current && (await session.verify())) {
      setQueueCounts(summarizeQueue(list));
      setPending(denied.current ? [] : list);
    }
    return list;
  }
  const stopCamera = useCallback(() => {
    cameraEpoch.current += 1;
    scanner.current?.destroy();
    scanner.current = null;
    const stream = video.current?.srcObject;
    if (stream instanceof MediaStream) stream.getTracks().forEach((t) => t.stop());
    if (video.current) video.current.srcObject = null;
    setCamera(false);
    setResumeRequired(false);
  }, []);
  const denyAccess = useCallback(() => {
    const wasDenied = denied.current;
    denied.current = true;
    pause.denyAccess();
    searchSeq.current += 1;
    setAccessDenied(true);
    stopCamera();
    setCameraError("");
    snap.current = undefined;
    scanAck.current = undefined;
    failedScan.current = undefined;
    setSnapshot(undefined);
    setPending([]);
    setQuery("");
    setMatches([]);
    setLookupStatus("");
    setResult(null);
    setLastUndo(null);
    setDiscardPrompt(null);
    setResolving(null);
    setWalkin(false);
    setWalkinError("");
    setPendingSession("");
    setMoreOpen(false);
    setFindOpen(false);
    if (!wasDenied) setNotice("");
  }, [pause, stopCamera]);
  async function drainPendingReleases(options?: {
    waitIfBusy?: boolean;
  }): Promise<DrainReleasesResult | null> {
    while (drainingReleases.current) {
      if (!options?.waitIfBusy) return null;
      await drainingReleases.current.catch(() => {});
      if (!navigator.onLine || !canUseRoster()) return null;
    }
    if (!navigator.onLine || !canUseRoster()) return null;

    const run = (async (): Promise<DrainReleasesResult> => {
      let attempted = 0;
      let confirmed = 0;
      let authError: RequestError | null = null;
      let firstError: unknown = null;

      if (!(await verifySession())) {
        return {
          attempted,
          confirmed,
          remaining: pendingReleasesRef.current,
          authError,
          error: firstError,
        };
      }
      let scope: OfflineScopeState;
      try {
        scope = await readOfflineScope(actor, event.code, settlementWriteGuard);
      } catch (e) {
        if (!live.current || !session.isCurrent()) {
          return {
            attempted,
            confirmed,
            remaining: pendingReleasesRef.current,
            authError,
            error: firstError,
          };
        }
        throw e;
      }
      if (!live.current || !(await session.verify())) {
        return {
          attempted,
          confirmed,
          remaining: pendingReleasesRef.current,
          authError,
          error: firstError,
        };
      }
      const toRelease = scope.pendingReleases;
      pendingReleasesRef.current = toRelease;
      setPendingReleaseCount(toRelease.length);
      if (!toRelease.length) {
        return { attempted, confirmed, remaining: [], authError, error: firstError };
      }

      for (const release of toRelease) {
        if (!navigator.onLine || !canUseRoster() || !(await verifySession())) break;
        attempted += 1;
        try {
          const result = await request<{ ok: boolean }>(endpoint, {
            action: "clear-device",
            code: event.code,
            deviceId: release.deviceId,
          });
          if (result?.ok !== true) throw new Error("Device release was not confirmed.");
        } catch (e) {
          if (isAuthDenial(e)) {
            if (live.current && (await session.verify())) {
              denyAccess();
              authError = e;
            }
            break;
          }
          firstError ??= e;
          if (e instanceof TransportError) break;
          continue;
        }
        if (!session.isCurrent()) break;
        try {
          const afterAck = await acknowledgeRetiredDevices(
            actor,
            event.code,
            [release],
            settlementWriteGuard,
          );
          if (
            !afterAck.some(
              (item) => item.deviceId === release.deviceId && item.releaseId === release.releaseId,
            )
          ) {
            confirmed += 1;
          }
        } catch (e) {
          firstError ??= e;
          break;
        }
      }

      if (live.current && (await session.verify())) {
        const afterScope = await readOfflineScope(actor, event.code, settlementWriteGuard).catch(
          () => null,
        );
        if (afterScope && live.current && session.isCurrent()) {
          pendingReleasesRef.current = afterScope.pendingReleases;
          setPendingReleaseCount(afterScope.pendingReleases.length);
          return {
            attempted,
            confirmed,
            remaining: afterScope.pendingReleases,
            authError,
            error: firstError,
          };
        }
      }
      return {
        attempted,
        confirmed,
        remaining: pendingReleasesRef.current,
        authError,
        error: firstError,
      };
    })();

    drainingReleases.current = run;
    try {
      return await run;
    } finally {
      if (drainingReleases.current === run) drainingReleases.current = null;
    }
  }
  async function sync(options?: { manual?: boolean }) {
    if (!canUseRoster()) return;
    if (syncing.current) {
      if (options?.manual) setNotice("Sync is already in progress.");
      return;
    }
    if (!navigator.onLine) {
      const scope = await reconcileScope();
      if (options?.manual && canUseRoster())
        setNotice(
          scope
            ? "Reconnect to sync. Keep this scanner open."
            : "Could not check saved scans. Reopen this scanner before clearing data.",
        );
      return;
    }
    if (!options?.manual && Date.now() < retryAt.current) {
      await reconcileScope();
      return;
    }
    syncing.current = true;
    try {
      if (!(await verifySession())) return;
      const scope = await reconcileScope();
      if (!canUseRoster()) return;

      let drainError: unknown = null;
      const hadPendingReleases =
        (scope?.pendingReleases.length ?? pendingReleasesRef.current.length) > 0;
      if (hadPendingReleases) {
        const drain = await drainPendingReleases({ waitIfBusy: Boolean(options?.manual) });
        if (!live.current || !session.isCurrent()) return;
        if (drain?.authError) {
          setNotice(syncAuthNotice(drain.authError.message));
          return;
        }
        if (drain?.error) drainError = drain.error;
        if (drain && drain.confirmed > 0) {
          await reconcileScope();
          if (!live.current || !session.isCurrent()) return;
        }
      }

      if (!canUseRoster()) return;
      const all = await queuedAttempts(actor, event.code, settlementWriteGuard);
      if (!canUseRoster()) return;
      const batch = all.filter((a) => !a.ack).slice(0, 50);
      if (!batch.length) {
        if (
          (drainError || (hadPendingReleases && pendingReleasesRef.current.length > 0)) &&
          canUseRoster()
        ) {
          retry.current = Math.min(retry.current + 1, 6);
          retryAt.current =
            Date.now() + Math.min(60000, 1000 * 2 ** retry.current) + Math.random() * 1000;
          if (options?.manual) {
            setNotice(
              "Could not finish releasing a cleared offline list on the server. We’ll try again when online.",
            );
          }
        } else if (hadPendingReleases && pendingReleasesRef.current.length === 0) {
          retry.current = 0;
          retryAt.current = 0;
          if (options?.manual && live.current && session.isCurrent() && !denied.current) {
            setNotice("Cleared offline list released on the server.");
          }
        } else if (options?.manual && canUseRoster()) {
          setNotice((current) =>
            typeof current === "string" && current.startsWith("Synced:")
              ? current
              : all.length
                ? "No scans waiting to upload. Check the scans marked for review."
                : "No scans waiting to upload.",
          );
        }
        return;
      }
      const data = await request<{ acks: unknown }>(endpoint, {
        action: "sync",
        code: event.code,
        attempts: batch.map(({ actor: _actor, code: _code, ack: _ack, ...attempt }) => {
          void _actor;
          void _code;
          void _ack;
          return attempt;
        }),
      });
      if (!session.isCurrent()) return;
      if (!matchesBatch(data?.acks, batch)) throw new Error("Incomplete sync response.");
      await acknowledge(actor, event.code, data.acks, settlementWriteGuard);
      retry.current = 0;
      retryAt.current = 0;
      if (!live.current || !session.isCurrent()) return;
      await reconcileScope();
      if (live.current && session.isCurrent() && !denied.current) {
        if (data.acks.some((ack) => ack.status === "accepted")) {
          countRevision.current++;
          setCountsStale(true);
        }
        setNotice(scannerSyncStatus(data.acks));
      }
    } catch (e) {
      if (isAuthDenial(e)) {
        if (!live.current || !(await session.verify())) return;
        denyAccess();
        setNotice(syncAuthNotice(e.message));
      } else if (canUseRoster()) {
        retry.current = Math.min(retry.current + 1, 6);
        retryAt.current =
          Date.now() + Math.min(60000, 1000 * 2 ** retry.current) + Math.random() * 1000;
        setNotice(
          e instanceof OfflineStorageUnavailable
            ? "Offline storage is unavailable. Stay online and prepare again before relying on offline scans."
            : "Sync paused. Scans are saved on this phone. We’ll try again.",
        );
      }
    } finally {
      syncing.current = false;
    }
  }
  useEffect(() => {
    live.current = true;
    let active = true;
    const invalidate = () => {
      bumpScopeEpoch();
      searchSeq.current += 1;
      setTrackedSnapshotExpiry();
      denied.current = true;
      pause.denyAccess();
      stopCamera();
      setCameraError("");
      pendingSnapshotExpiry.current = false;
      pendingReleasesRef.current = [];
      snap.current = undefined;
      scanAck.current = undefined;
      failedScan.current = undefined;
      setSnapshot(undefined);
      setPending([]);
      setQueueCounts({ pending: 0, review: 0 });
      setPendingReleaseCount(0);
      setMatches([]);
      setQuery("");
      setLookupStatus("");
      setResult(null);
      setLastUndo(null);
      setDiscardPrompt(null);
      setResolving(null);
      setWalkin(false);
      setWalkinError("");
      setPendingSession("");
      setMoreOpen(false);
      setFindOpen(false);
      setNotice("");
      setSessionClosed(true);
    };
    const checkGeneration = () => {
      void session.verify().then((current) => {
        if (active && !current) invalidate();
      });
    };
    const unsubscribeSession = session.subscribe(invalidate);
    const syncOnline = () => setOnline(navigator.onLine);
    syncOnline();
    session
      .initialize()
      .then(async (current) => {
        if (!active || !current) {
          if (active && !current) invalidate();
          return;
        }
        // Choose once after hydration. Neither a later clock tick nor a revision
        // that removes the selection may silently move a running scanner.
        const mountedAt = Date.now();
        setScheduleTime(mountedAt);
        const open = scheduledSessions(event, mountedAt);
        if (!selection.current && eventRevision.current === event.revision && open.length === 1) {
          selection.current = open[0]!.id;
          setSessionId(selection.current);
        }
        const epoch = scopeEpoch.current;
        const seq = ++scopeReadSeq.current;
        const scope = await readOfflineScope(actor, event.code, settlementWriteGuard);
        if (!active) return;
        if (!(await session.verify())) {
          if (active) invalidate();
          return;
        }
        if (scopeEpoch.current === epoch && seq > scopeAppliedSeq.current) {
          scopeAppliedSeq.current = seq;
          applyScopeState(scope);
        }
        setOnline(navigator.onLine);
        if (navigator.onLine && scope.pendingReleases.length > 0 && canUseRoster()) {
          void drainPendingReleases()
            .then((drain) => {
              if (drain?.authError && active && session.isCurrent()) {
                setNotice(drain.authError.message);
              }
            })
            .catch(() => {});
        }
      })
      .catch(() => {
        if (active && canUseRoster())
          setNotice(
            "Offline storage is unavailable. Stay online and prepare again before relying on offline scans.",
          );
      });
    const online = () => {
      setOnline(true);
      retryAt.current = 0;
      if (!signingOut.current) {
        if (denied.current) void reconcileScope();
        else void sync();
      }
    };
    const offline = () => {
      setOnline(false);
      if (!signingOut.current) void reconcileScope();
    };
    const visibility = () => {
      if (document.hidden) stopCamera();
      else {
        setScheduleTime(Date.now());
        checkGeneration();
        handleSnapshotExpiry();
        if (!signingOut.current) void reconcileScope();
      }
    };
    const onSigningOut = () => {
      signingOut.current = true;
      expiryGuard.setBlocked(true);
      pause.setSigningOut(true);
      searchSeq.current += 1;
      setLookupStatus((current) => (current === "Searching…" ? "" : current));
      stopCamera();
    };
    const cancelledSignOut = () => {
      signingOut.current = false;
      expiryGuard.setBlocked(false);
      pause.setSigningOut(false);
      handleSnapshotExpiry();
      void reconcileScope();
    };
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("fte-attendance-signout-start", onSigningOut);
    window.addEventListener("fte-attendance-signout-cancel", cancelledSignOut);
    const timer = setInterval(() => {
      setScheduleTime(Date.now());
      checkGeneration();
      handleSnapshotExpiry();
      if (!signingOut.current) {
        if (navigator.onLine && !denied.current) void sync();
        else void reconcileScope();
      }
    }, 3000);
    return () => {
      active = false;
      live.current = false;
      unsubscribeSession();
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("fte-attendance-signout-start", onSigningOut);
      window.removeEventListener("fte-attendance-signout-cancel", cancelledSignOut);
      clearInterval(timer);
      scanner.current?.destroy();
      scanner.current = null;
    };
    // Account and event are immutable for the lifetime of this scanner route.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actor, event.code]);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        if (navigator.onLine && !document.hidden && rosterWriteGuard.canWrite()) {
          // A poll started before a batch was accepted cannot confirm the new total.
          const revision = countRevision.current;
          const data = await request<{ counts: Record<string, number> }>(
            `${endpoint}?code=${event.code}&counts=1`,
          );
          if (
            active &&
            rosterWriteGuard.canWrite() &&
            revision === countRevision.current &&
            data?.counts &&
            typeof data.counts === "object" &&
            !Array.isArray(data.counts) &&
            Object.values(data.counts).every((n) => Number.isSafeInteger(n) && n >= 0)
          ) {
            setCounts(data.counts);
            setCountsStale(false);
          }
        }
      } catch (e) {
        if (isAuthDenial(e)) {
          if (!active || !(await session.verify()) || !active) return;
          denyAccess();
          setNotice(e.message);
        }
      } finally {
        if (active) timer = setTimeout(poll, 6000 + Math.random() * 1000);
      }
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [denyAccess, event.code, request, rosterWriteGuard, session]);
  async function offline(
    attemptId: string,
    capturedAt: string,
    attemptSessionId: string,
    token?: string,
    registrationId?: string,
  ) {
    if (!canUseRoster() || !(await verifySession())) return;
    if (offlineFailure.current) throw new Error(offlineWarning);
    const s = snap.current;
    const expiresAtMs = s ? Date.parse(s.expiresAt) : Number.NaN;
    if (
      !s ||
      s.actor !== actor ||
      s.revision !== eventRevision.current ||
      !s.deviceId ||
      Number.isNaN(expiresAtMs) ||
      Date.now() >= expiresAtMs
    ) {
      if (s && (Number.isNaN(expiresAtMs) || Date.now() >= expiresAtMs)) handleSnapshotExpiry();
      throw new Error(
        "Prepare offline while online first; this snapshot is missing, expired or changed.",
      );
    }
    const scopeToken = s.deviceId;
    const snapshotStillValid = () =>
      snap.current === s &&
      s.actor === actor &&
      s.revision === eventRevision.current &&
      s.deviceId === scopeToken &&
      Date.now() < expiresAtMs;
    const hash = token ? await hashPass(token) : undefined;
    if (!canUseRoster() || !(await verifySession())) return;
    if (!snapshotStillValid()) {
      if (Date.now() >= expiresAtMs) handleSnapshotExpiry();
      throw new Error(
        "Prepare offline while online first; this snapshot is missing, expired or changed.",
      );
    }
    const registration = s.registrations.find((r) =>
      hash ? r.passHash === hash : r.id === registrationId,
    );
    if (!registration) throw new Error("Not registered / revoked / wrong event in prepared list.");
    const session = s.sessions.find((s) => s.id === attemptSessionId);
    // A gateway timeout may have crossed the close boundary after the pass was scanned.
    const captured = Date.parse(capturedAt);
    if (
      !session ||
      !(captured >= Date.parse(session.opensAt) && captured < Date.parse(session.closesAt))
    )
      throw new Error("Session is closed. Use a reasoned manual correction.");
    if (!snapshotStillValid()) {
      if (Date.now() >= expiresAtMs) handleSnapshotExpiry();
      throw new Error(
        "Prepare offline while online first; this snapshot is missing, expired or changed.",
      );
    }
    const attempt: QueuedAttempt = {
      actor,
      code: event.code,
      eventId: s.eventId,
      attemptId,
      sessionId: attemptSessionId,
      registrationId: registration.id,
      passHash: registration.passHash,
      capturedAt,
      preparedAt: s.preparedAt,
      source: registrationId ? "typed" : "scan",
    };
    let saved: "saved" | "queued" | "recorded";
    try {
      saved = await enqueueAttempt(attempt, rosterWriteGuard, scopeToken);
    } catch (error) {
      if (error instanceof StaleOfflineScopeError) {
        const synced = await reconcileScope().catch(() => null);
        if (!synced && snap.current === s) {
          redactExpiredSnapshot();
        }
      }
      throw error;
    }
    if (!canUseRoster() || !(await verifySession())) {
      if (live.current && denied.current) {
        void refreshPending().catch(() => {});
      }
      return;
    }
    const offlineResult = (student?: Registration["student"]): Result => ({
      kind: saved === "recorded" ? "duplicate" : "pending",
      message:
        saved === "saved"
          ? "Saved on this phone"
          : saved === "recorded"
            ? "Already recorded"
            : "Already saved on this phone",
      hint:
        saved === "recorded"
          ? "This student is in the last synced list."
          : navigator.onLine
            ? "Waiting for sync. Attendance is not confirmed yet."
            : "Reconnect to sync this scan.",
      ...(student ? { student } : {}),
    });
    const validBeforePending = snapshotStillValid();
    if (!validBeforePending && Date.now() >= expiresAtMs) handleSnapshotExpiry();
    setResult(offlineResult(validBeforePending ? registration.student : undefined));
    const refreshed = await refreshPending().catch(() => null);
    if (!refreshed && canUseRoster()) setQueueCounts(null);
    if (!validBeforePending || !canUseRoster() || !(await verifySession())) return undefined;
    if (
      saved === "queued" &&
      refreshed?.some(
        (row) =>
          row.sessionId === attemptSessionId && row.registrationId === registration.id && row.ack,
      )
    ) {
      setResult({
        kind: "error",
        message: "This scan needs review.",
        hint: "Ask the event lead to check this scan before recording a correction.",
      });
      return;
    }
    if (!snapshotStillValid()) {
      if (Date.now() >= expiresAtMs) handleSnapshotExpiry();
      setResult((current) =>
        current && (current.student || current.hint?.startsWith("Already counted:"))
          ? {
              ...current,
              student: undefined,
              hint: current.hint?.startsWith("Already counted:") ? undefined : current.hint,
            }
          : current,
      );
      return undefined;
    }
    return registration;
  }
  async function scan(token?: string, registrationId?: string) {
    if (inFlight.current || !canUseRoster()) return;
    const capturedAt = new Date().toISOString();
    inFlight.current = true;
    let busyActive = false;
    let outcome: FeedbackKind | null = null;
    try {
      if (!(await verifySession())) return;
      if (!selection.current) {
        setResult({
          kind: "error",
          message: "Choose and confirm a current session before scanning.",
        });
        return;
      }
      if (token) {
        if (!passPattern.test(token)) {
          setResult({ kind: "error", ...plainResult("Not registered", sessionTitle) });
          outcome = "error";
          return;
        }
        const now = Date.now();
        const activeSnap = snap.current;
        const activeSnapExpired = Boolean(
          activeSnap &&
          (Number.isNaN(Date.parse(activeSnap.expiresAt)) ||
            now >= Date.parse(activeSnap.expiresAt)),
        );
        if (activeSnapExpired) {
          scanAck.current = undefined;
          handleSnapshotExpiry();
        }
        if (
          scanAck.current &&
          ((scanAck.current.expiresAt !== undefined && now >= scanAck.current.expiresAt) ||
            (scanAck.current.scopeDeviceId !== undefined &&
              (!activeSnap ||
                activeSnapExpired ||
                activeSnap.deviceId !== scanAck.current.scopeDeviceId ||
                (scanAck.current.preparedAt !== undefined &&
                  activeSnap.preparedAt !== scanAck.current.preparedAt))))
        ) {
          scanAck.current = undefined;
        }
        let ack = recentScanAck(scanAck.current, token, selection.current, now);
        if (ack && ack.scopeDeviceId) {
          const replay = ack.registrationId
            ? { sessionId: ack.sessionId, registrationId: ack.registrationId }
            : undefined;
          const durable = await readOfflineScope(
            actor,
            event.code,
            typeof session.writeGuard === "function" ? session.writeGuard() : undefined,
            replay,
          ).catch(() => null);
          if (!canUseRoster() || !(await verifySession())) return;
          const postNow = Date.now();
          if (
            !durable ||
            durable.activeDeviceId !== ack.scopeDeviceId ||
            !durable.snapshot ||
            durable.snapshotExpired ||
            durable.snapshot.deviceId !== ack.scopeDeviceId ||
            (ack.preparedAt !== undefined && durable.snapshot.preparedAt !== ack.preparedAt) ||
            Number.isNaN(Date.parse(durable.snapshot.expiresAt)) ||
            postNow >= Date.parse(durable.snapshot.expiresAt) ||
            (ack.expiresAt !== undefined && postNow >= ack.expiresAt)
          ) {
            scanAck.current = undefined;
            if (durable) applyScopeState(durable);
            ack = undefined;
          } else {
            ack = recentScanAck(scanAck.current, token, selection.current, postNow);
            const queued = durable.attempts.find(
              (a) =>
                a.sessionId === selection.current && a.registrationId === replay?.registrationId,
            );
            if (ack && queued) {
              setResult({
                kind: queued.ack ? "error" : "pending",
                message: queued.ack ? "This scan needs review." : "Already scanned just now",
                hint: queued.ack
                  ? "Ask the event lead to check this scan before recording a correction."
                  : "Waiting for sync. Attendance is not confirmed yet.",
                student: ack.student,
              });
              return;
            }
            if (ack && (!replay || !durable.replayRecorded)) {
              applyScopeState(durable);
              setResult({
                kind: "error",
                message: "Attendance is not confirmed.",
                hint: "Ask the event lead to check attendance before scanning again.",
              });
              return;
            }
          }
        }
        if (ack) {
          // A re-presented pass gets visible feedback instead of silence.
          setResult({
            kind: "duplicate",
            message: "Already scanned just now",
            hint: ack.student?.name ? `Already counted: ${ack.student.name}` : undefined,
            student: ack.student,
          });
          return;
        }
        // A failed pass keeps its error on screen; camera frames of it wait briefly.
        if (recentScanAck(failedScan.current, token, selection.current, now, SCAN_RETRY_HOLD_MS))
          return;
      }
      busyActive = true;
      setBusy(true);
      setFindOpen(false);
      const attemptId = crypto.randomUUID();
      outcome = "error";
      const attemptSessionId = selection.current;
      const acknowledge = (
        student?: Registration["student"],
        offlineScope?: {
          registrationId: string;
          expiresAt: number;
          scopeDeviceId?: string;
          preparedAt?: string;
        },
      ) => {
        if (!canUseRoster()) return;
        if (offlineScope) {
          const currentSnap = snap.current;
          if (
            Number.isNaN(offlineScope.expiresAt) ||
            Date.now() >= offlineScope.expiresAt ||
            !currentSnap ||
            Date.now() >= Date.parse(currentSnap.expiresAt) ||
            (offlineScope.scopeDeviceId && currentSnap.deviceId !== offlineScope.scopeDeviceId) ||
            (offlineScope.preparedAt && currentSnap.preparedAt !== offlineScope.preparedAt)
          ) {
            scanAck.current = undefined;
            return;
          }
        }
        failedScan.current = undefined;
        if (token)
          scanAck.current = {
            token,
            sessionId: attemptSessionId,
            at: Date.now(),
            student,
            ...(offlineScope
              ? {
                  registrationId: offlineScope.registrationId,
                  expiresAt: offlineScope.expiresAt,
                  scopeDeviceId: offlineScope.scopeDeviceId,
                  preparedAt: offlineScope.preparedAt,
                }
              : {}),
          };
      };
      const runOffline = async () => {
        const beforeSnap = snap.current;
        const registration = await offline(
          attemptId,
          capturedAt,
          attemptSessionId,
          token,
          registrationId,
        );
        if (!canUseRoster()) return;
        if (registration) {
          const afterSnap = snap.current;
          if (
            beforeSnap &&
            afterSnap === beforeSnap &&
            Date.now() < Date.parse(afterSnap.expiresAt)
          ) {
            acknowledge(registration.student, {
              registrationId: registration.id,
              expiresAt: Date.parse(afterSnap.expiresAt),
              scopeDeviceId: afterSnap.deviceId,
              preparedAt: afterSnap.preparedAt,
            });
          } else {
            scanAck.current = undefined;
          }
        }
        outcome = registration ? "pending" : null;
      };
      try {
        if (!navigator.onLine) {
          await runOffline();
          return;
        }
        const deviceId = snap.current?.deviceId;
        const data = await request<ScanResult>(endpoint, {
          action: "scan",
          code: event.code,
          sessionId: attemptSessionId,
          attemptId,
          ...(token ? { token } : { registrationId }),
        });
        const until = Date.now() + 10000;
        const attendance = {
          eventId: data.record.eventId,
          sessionId: data.record.sessionId,
          studentId: data.record.student.studentId,
          deviceId,
        };
        await mirrorAttendance(attendance, "recorded");
        if (!canUseRoster() || !(await verifySession())) return;
        if (offlineFailure.current) setNotice(offlineWarning);
        acknowledge(data.record.student);
        outcome = data.duplicate ? "duplicate" : "recorded";
        setResult({
          kind: data.duplicate ? "duplicate" : "recorded",
          message: data.duplicate
            ? `Already recorded at ${new Date(data.record.checkedAt).toLocaleTimeString("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" })}`
            : "Recorded",
          hint: data.duplicate ? "No need to scan again." : undefined,
          student: data.record.student,
          record: data.record,
        });
        if (!data.duplicate)
          setLastUndo({
            recordId: data.record.id,
            attendance,
            until,
            name: data.record.student.name ?? data.record.student.studentId,
          });
        if (!data.duplicate)
          setCounts((old) => ({
            ...old,
            [data.record.sessionId]: (old[data.record.sessionId] ?? 0) + 1,
          }));
      } catch (e) {
        if (isAuthDenial(e)) {
          if (live.current && (await session.verify())) {
            denyAccess();
            setResult({
              kind: "error",
              message: e.message,
            });
          }
          return;
        }
        if (!canUseRoster() || !(await verifySession())) return;
        let failure = e;
        if (
          e instanceof TransportError ||
          (e instanceof RequestError && [502, 503, 504].includes(e.status))
        ) {
          try {
            await runOffline();
            return;
          } catch (queueError) {
            failure = queueError;
          }
        }
        if (!canUseRoster()) return;
        if (token) {
          if (scanAck.current?.token === token) scanAck.current = undefined;
          failedScan.current = { token, sessionId: attemptSessionId, at: Date.now() };
        }
        setResult({
          kind: "error",
          ...plainResult(
            failure instanceof Error
              ? failure.message
              : "Scan failed. Check the connection and scan again.",
            sessionTitle,
          ),
        });
      }
    } finally {
      inFlight.current = false;
      if (busyActive) setBusy(false);
      if (outcome && canUseRoster()) giveFeedback(outcome, feedbackRef.current);
    }
  }
  async function startCamera() {
    if (mode !== "door") return;
    if (!selection.current || starting.current || scanner.current || !canUseRoster()) return;
    const epoch = cameraEpoch.current;
    const isCurrent = () => canUseRoster() && cameraEpoch.current === epoch;
    starting.current = true;
    setCameraError("");
    unlockAudio();
    try {
      if (!(await verifySession())) return;
      const { default: Scanner } = await import("qr-scanner");
      if (!isCurrent() || !(await verifySession()) || !video.current) return;
      const instance = new Scanner(
        video.current,
        (r) => {
          if (isCurrent()) return scanFrame.current?.(r.data);
        },
        {
          preferredCamera: "environment",
          maxScansPerSecond: 10,
          returnDetailedScanResult: true,
          highlightScanRegion: true,
        },
      );
      scanner.current = instance;
      await instance.start();
      if (!isCurrent() || !(await verifySession()) || scanner.current !== instance) {
        if (scanner.current === instance) stopCamera();
        return;
      }
      setCamera(true);
    } catch {
      if (!isCurrent()) return;
      stopCamera();
      setCameraError("blocked");
      // The scanner library reports every failure alike, so ask the browser whether one exists.
      const failedEpoch = cameraEpoch.current;
      if (!(await deviceHasCamera()) && canUseRoster() && cameraEpoch.current === failedEpoch)
        setCameraError("missing");
    } finally {
      starting.current = false;
    }
  }
  async function clearDevice(confirmedDiscard?: PendingOfflineEvidenceError) {
    if (clearing.current) return;
    clearing.current = true;
    setClearingBusy(true);
    let cleared = false;
    try {
      if (!canUseRoster() || !(await verifySession())) {
        if (live.current) setDiscardPrompt(null);
        return;
      }
      await clearOffline(actor, event.code, confirmedDiscard, rosterWriteGuard);
      cleared = true;
      if (!canUseRoster()) {
        if (live.current) setDiscardPrompt(null);
        return;
      }
      bumpScopeEpoch();
      setTrackedSnapshotExpiry();
      setDiscardPrompt(null);
      setQueueCounts(null);
      setPending([]);
      setResolving(null);
      pendingSnapshotExpiry.current = false;
      snap.current = undefined;
      scanAck.current = undefined;
      failedScan.current = undefined;
      setSnapshot(undefined);
      setMatches([]);
      setLookupStatus((current) => (current === "complete" ? "" : current));
      setResult(null);

      let finalScope: OfflineScopeState | null = await readOfflineScope(
        actor,
        event.code,
        settlementWriteGuard,
      );
      if (!live.current || !(await session.verify())) return;
      applyScopeState(finalScope);
      let remaining: PendingDeviceRelease[] = finalScope.pendingReleases;
      let attemptedOnlineDrain = false;

      if (navigator.onLine && remaining.length > 0 && canUseRoster()) {
        attemptedOnlineDrain = true;
        retryAt.current = 0;
        const drain = await drainPendingReleases({ waitIfBusy: true });
        if (!live.current || !(await session.verify())) return;
        if (drain?.authError) {
          setNotice(
            drain.authError.message +
              " Local offline data was cleared; sign in again to finish releasing this device.",
          );
          return;
        }
        finalScope = await readOfflineScope(actor, event.code, settlementWriteGuard).catch(
          () => null,
        );
        if (!live.current || !(await session.verify())) return;
        if (finalScope) {
          applyScopeState(finalScope);
          remaining = finalScope.pendingReleases;
        } else if (drain) {
          remaining = drain.remaining;
        }
      }

      if (!canUseRoster()) return;
      const hasLocalEvidence = Boolean(
        finalScope && finalScope.pendingCount + finalScope.reviewCount > 0,
      );
      const hasActiveScope = Boolean(
        finalScope &&
        (finalScope.activeDeviceId || finalScope.snapshot || finalScope.snapshotExpired),
      );
      if (hasLocalEvidence) {
        setNotice(
          remaining.length === 0
            ? "Previous offline data was cleared, but newer scans remain on this phone. Sync or clear again to remove them."
            : "Previous offline data was cleared, but newer scans remain on this phone and the server could not release a retired device yet. Keep this page online or clear again later.",
        );
      } else if (hasActiveScope) {
        setNotice(
          remaining.length === 0
            ? "Previous offline list was released on the server, but a newer offline list is active on this phone."
            : "A newer offline list is active on this phone, and a retired device is still waiting for server release.",
        );
      } else if (remaining.length > 0) {
        setNotice(
          attemptedOnlineDrain
            ? "Offline data cleared locally. Keep this page online or use Sync now to finish releasing the device."
            : "Offline data cleared. Use Sync now when online to finish releasing the device. Reconnect and clear again only if you also want to remove newer data.",
        );
      } else if (attemptedOnlineDrain && !finalScope) {
        setNotice(clearReadError);
      } else {
        setNotice("Offline data cleared from this phone.");
      }
    } catch (e) {
      if (cleared) {
        if (canUseRoster()) setNotice(clearReadError);
        return;
      }
      if (e instanceof PendingOfflineEvidenceError && canUseRoster()) {
        await reconcileScope().catch(() => {});
        if (canUseRoster()) {
          setDiscardPrompt({ error: e, renewed: confirmedDiscard !== undefined });
          return;
        }
      }
      if (live.current) setDiscardPrompt(null);
      if (canUseRoster())
        setNotice(e instanceof Error ? e : new Error("Offline data could not be cleared."));
    } finally {
      clearing.current = false;
      if (live.current) setClearingBusy(false);
    }
  }
  async function search(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (searching || walkinBusy || !canUseRoster()) return;
    const seq = ++searchSeq.current;
    setMatches([]);
    setLookupStatus("Searching…");
    setWalkin(false);
    try {
      if (!(await verifySession())) {
        if (live.current && session.isCurrent() && searchSeq.current === seq) {
          setLookupStatus("");
        }
        return;
      }
      if (searchSeq.current !== seq) return;
      if (!navigator.onLine) {
        const epoch = scopeEpoch.current;
        const scopeSeq = ++scopeReadSeq.current;
        const scope = await readOfflineScope(actor, event.code, settlementWriteGuard);
        if (searchSeq.current !== seq) return;
        if (!canUseRoster() || !(await verifySession())) {
          if (live.current && session.isCurrent() && searchSeq.current === seq) {
            setLookupStatus("");
          }
          return;
        }
        if (searchSeq.current !== seq) return;
        if (scopeEpoch.current !== epoch || scopeSeq <= scopeAppliedSeq.current) {
          if (live.current && session.isCurrent() && searchSeq.current === seq) {
            setLookupStatus("");
          }
          return;
        }
        scopeAppliedSeq.current = scopeSeq;
        applyScopeState(scope);
        const s = scope.snapshot;
        if (
          !s ||
          s.actor !== actor ||
          s.revision !== eventRevision.current ||
          !s.deviceId ||
          isExpiredAt(s.expiresAt)
        ) {
          throw new Error("Prepare offline first; the list is missing, expired or changed.");
        }
        setMatches(
          s.registrations
            .filter((r) =>
              Object.values(r.student).join(" ").toLowerCase().includes(query.toLowerCase()),
            )
            .slice(0, 100),
        );
      } else {
        const data = await request<{ registrations: Registration[] }>(
          `${endpoint}?code=${event.code}&q=${encodeURIComponent(query)}`,
        );
        if (searchSeq.current !== seq) return;
        if (!canUseRoster() || !(await verifySession())) {
          if (live.current && session.isCurrent() && searchSeq.current === seq) {
            setLookupStatus("");
          }
          return;
        }
        if (searchSeq.current !== seq) return;
        setMatches(data.registrations);
      }
      setLookupStatus("complete");
    } catch (error) {
      if (isAuthDenial(error)) {
        if (live.current && (await session.verify())) {
          denyAccess();
          setNotice(error.message);
        }
        return;
      }
      if (searchSeq.current !== seq) return;
      if (!canUseRoster() || !(await verifySession())) {
        if (live.current && session.isCurrent() && searchSeq.current === seq) {
          setLookupStatus("");
        }
        return;
      }
      if (searchSeq.current !== seq) return;
      setLookupStatus("Search failed. Check your connection and try again.");
      setNotice(error as Error);
    }
  }
  async function prepareOffline() {
    if (prepareInFlight.current || !canUseRoster()) return;
    const failureAtStart = offlineFailure.current;
    setMoreOpen(false);
    prepareInFlight.current = true;
    setPreparing(true);
    const drainStalePrepare = async (): Promise<boolean> => {
      await reconcileScope();
      if (navigator.onLine && canUseRoster()) {
        const drained = await drainPendingReleases({ waitIfBusy: true });
        if (!live.current || !(await session.verify())) return true;
        if (drained?.authError) {
          setNotice(drained.authError.message);
          return true;
        }
        await reconcileScope();
      }
      return false;
    };
    const recoverRetiredPrepare = async (
      scopeToken: string,
      options: { allowDrain: boolean },
    ): Promise<{ authHandled: boolean; capacityFull: boolean; compensated: boolean }> => {
      if (!(await session.verify())) {
        return { authHandled: true, capacityFull: false, compensated: false };
      }
      let result = await compensateRetiredScope(
        actor,
        event.code,
        scopeToken,
        settlementWriteGuard,
      ).catch((err: unknown) => {
        if (isDomErrorName(err, "AbortError")) return null;
        throw err;
      });
      if (!result) {
        return { authHandled: true, capacityFull: false, compensated: false };
      }
      if (result.status === "active") {
        return { authHandled: false, capacityFull: false, compensated: false };
      }
      if (result.status === "capacity-full") {
        if (live.current && session.isCurrent()) {
          await reconcileScope();
        }
        if (options.allowDrain && navigator.onLine && canUseRoster()) {
          const drained = await drainPendingReleases({ waitIfBusy: true });
          if (!(await session.verify())) {
            return { authHandled: true, capacityFull: false, compensated: false };
          }
          if (drained?.authError) {
            if (live.current) setNotice(drained.authError.message);
            return { authHandled: true, capacityFull: false, compensated: false };
          }
          if (drained && drained.confirmed > 0) {
            const retried = await compensateRetiredScope(
              actor,
              event.code,
              scopeToken,
              settlementWriteGuard,
            ).catch((err: unknown) => {
              if (isDomErrorName(err, "AbortError")) return null;
              throw err;
            });
            if (!retried) {
              return { authHandled: true, capacityFull: false, compensated: false };
            }
            if (retried.status === "active") {
              return { authHandled: false, capacityFull: false, compensated: false };
            }
            result = retried;
          }
        }
        if (result.status === "capacity-full") {
          if (live.current && session.isCurrent()) {
            await reconcileScope();
          }
          return { authHandled: false, capacityFull: true, compensated: false };
        }
      }
      if (options.allowDrain) {
        if (await drainStalePrepare()) {
          return { authHandled: true, capacityFull: false, compensated: true };
        }
      } else if (live.current && session.isCurrent()) {
        await reconcileScope();
      }
      return { authHandled: false, capacityFull: false, compensated: true };
    };
    try {
      if (!(await verifySession())) return;
      if (navigator.onLine && pendingReleasesRef.current.length > 0) {
        const preDrain = await drainPendingReleases({ waitIfBusy: true });
        if (!live.current || !(await session.verify())) return;
        if (preDrain?.authError) {
          setNotice(preDrain.authError.message);
          return;
        }
        if (!canUseRoster()) return;
      }
      let preparation: Awaited<ReturnType<typeof reserveOfflinePreparation>>;
      try {
        preparation = await reserveOfflinePreparation(actor, event.code, rosterWriteGuard);
      } catch (reserveError) {
        if (reserveError instanceof OfflineReleaseQueueFullError && navigator.onLine) {
          const drained = await drainPendingReleases({ waitIfBusy: true });
          if (!live.current || !(await session.verify())) return;
          if (drained?.authError) {
            setNotice(drained.authError.message);
            return;
          }
          if (!canUseRoster()) return;
          if (drained && drained.confirmed > 0) {
            preparation = await reserveOfflinePreparation(actor, event.code, rosterWriteGuard);
          } else {
            throw reserveError;
          }
        } else {
          throw reserveError;
        }
      }
      if (!canUseRoster() || !(await verifySession())) return;
      const scopeToken = preparation.deviceId;
      let s: OfflineSnapshot;
      try {
        s = await request<OfflineSnapshot>(endpoint, {
          action: "prepare",
          code: event.code,
          deviceId: scopeToken,
        });
      } catch (reqError) {
        if (isAuthDenial(reqError)) throw reqError;
        if (isPotentiallyAdmittedPrepareFailure(reqError)) {
          const recovered = await recoverRetiredPrepare(scopeToken, {
            allowDrain: canUseRoster(),
          });
          if (recovered.authHandled) return;
          if (recovered.capacityFull) throw new OfflineReleaseQueueFullError();
        }
        throw reqError;
      }
      if (!s || typeof s !== "object" || s.actor !== actor) {
        if (!canUseRoster() || !(await verifySession())) return;
        throw new Error("Account changed. Reopen this scanner.");
      }
      if (!(await session.verify())) return;
      if (!canUseRoster()) {
        await recoverRetiredPrepare(scopeToken, { allowDrain: false });
        return;
      }
      try {
        await saveSnapshot(s, rosterWriteGuard, preparation);
      } catch (saveError) {
        if (saveError instanceof StaleOfflineScopeError) {
          if (await drainStalePrepare()) return;
          throw saveError;
        }
        if (saveError instanceof OfflineReleaseQueueFullError) {
          const recovered = await recoverRetiredPrepare(scopeToken, {
            allowDrain: canUseRoster(),
          });
          if (recovered.authHandled) return;
          if (recovered.capacityFull) throw saveError;
          if (recovered.compensated) throw new StaleOfflineScopeError();
          throw saveError;
        }
        if (isDomErrorName(saveError, "AbortError")) {
          await recoverRetiredPrepare(scopeToken, { allowDrain: false });
          return;
        }
        throw saveError;
      }
      if (!canUseRoster() || !(await verifySession())) return;
      const scope = await readOfflineScope(actor, event.code, settlementWriteGuard);
      if (!canUseRoster() || !(await verifySession())) return;
      if (scope.activeDeviceId !== scopeToken) {
        applyScopeState(scope);
        if (await drainStalePrepare()) return;
        throw new StaleOfflineScopeError();
      }
      const restored = scope.snapshot;
      if (
        !restored ||
        restored.preparedAt !== s.preparedAt ||
        restored.deviceId !== scopeToken ||
        isExpiredAt(restored.expiresAt)
      ) {
        if (scope.snapshotExpired || (restored && isExpiredAt(restored.expiresAt))) {
          applyScopeState(scope);
        }
        throw new Error(
          "Offline list could not be read back. Stay online or use the protected paper fallback.",
        );
      }
      bumpScopeEpoch();
      pendingSnapshotExpiry.current = false;
      setTrackedSnapshotExpiry(restored.expiresAt);
      pendingReleasesRef.current = scope.pendingReleases;
      setPendingReleaseCount(scope.pendingReleases.length);
      setQueueCounts(summarizeQueue(scope.attempts));
      setPending(scope.attempts);
      setSnapshot(restored);
      snap.current = restored;
      eventRevision.current = restored.revision;
      setEvent((current) => ({
        ...current,
        title: restored.title,
        revision: restored.revision,
        sessions: restored.sessions,
      }));
      const selectionRemoved = !restored.sessions.some((item) => item.id === selection.current);
      if (selectionRemoved) {
        selection.current = "";
        setSessionId("");
      }
      setMatches([]);
      setResult(null);
      scanAck.current = undefined;
      failedScan.current = undefined;
      const persistent = await navigator.storage?.persist?.().catch(() => false);
      if (!canUseRoster() || !(await verifySession())) return;
      if (snap.current !== restored || isExpiredAt(restored.expiresAt)) {
        if (isExpiredAt(restored.expiresAt)) handleSnapshotExpiry();
        return;
      }
      if (failureAtStart !== offlineFailure.current) {
        setNotice(offlineWarning);
        return;
      }
      offlineFailure.current = 0;
      setNotice(
        "Offline list saved until " +
          new Date(restored.expiresAt).toLocaleString("en-PH") +
          ". Keep this scanner open; re-prepare after edits or reissues." +
          (selectionRemoved ? " Choose and confirm a current session before scanning." : "") +
          (persistent
            ? ""
            : " Browser storage is best effort and may be cleared. Sync before handover; use a protected paper backup if storage is unreliable."),
      );
    } catch (e) {
      if (isAuthDenial(e)) {
        if (live.current && (await session.verify())) {
          denyAccess();
          setNotice(e.message);
        }
        return;
      }
      if (canUseRoster()) setNotice(e as Error);
    } finally {
      prepareInFlight.current = false;
      if (live.current) setPreparing(false);
    }
  }
  async function recordWalkin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (walkinInFlight.current || !canUseRoster()) return;
    const data = new FormData(e.currentTarget);
    if (data.get("idChecked") !== "on") {
      setWalkinError("Check the student's physical school ID first.");
      return;
    }
    walkinInFlight.current = true;
    setWalkinBusy(true);
    setWalkinError("");
    try {
      if (!(await verifySession()) || !selection.current || selection.current !== sessionId) return;
      const result = await request<ScanResult>(endpoint, {
        action: "walkin",
        code: event.code,
        sessionId: selection.current,
        student: Object.fromEntries(
          ["studentId", ...event.fields].map((f) => [f, String(data.get(`walkin-${f}`) ?? "")]),
        ),
        reasonKind: data.get("walkinReason"),
        reasonDetail: data.get("walkinDetail"),
        idChecked: true,
      });
      if (!canUseRoster() || !(await verifySession())) return;
      setResult({
        kind: result.duplicate ? "duplicate" : "recorded",
        message: result.duplicate ? "Already recorded" : "Walk-in recorded",
        hint: result.duplicate
          ? "This student already counts for this session."
          : "Saved as a walk-in. You confirmed their school ID.",
        student: result.record.student,
        record: result.record,
      });
      giveFeedback(result.duplicate ? "duplicate" : "recorded", feedbackRef.current);
      if (!result.duplicate) setCounts((c) => ({ ...c, [sessionId]: (c[sessionId] ?? 0) + 1 }));
      setWalkin(false);
      setFindOpen(false);
      setQuery("");
      setMatches([]);
      setLookupStatus("");
    } catch (error) {
      if (isAuthDenial(error)) {
        if (live.current && (await session.verify())) {
          denyAccess();
          setNotice(error.message);
        }
        return;
      }
      if (!canUseRoster() || !(await verifySession())) return;
      const message = (error as Error).message;
      setWalkinError(
        /roster/i.test(message)
          ? "Not on this event's list. Check the ID or ask the event lead."
          : /outside the session window|session is closed|session is now closed/i.test(message)
            ? `${sessionTitle} is closed. Switch session or ask the event lead for a correction.`
            : message,
      );
      giveFeedback("error", feedbackRef.current);
    } finally {
      walkinInFlight.current = false;
      if (live.current) setWalkinBusy(false);
    }
  }
  function findStudent() {
    if (!canUseRoster()) return;
    if (mode === "desk") document.getElementById("ea-student-search")?.focus();
    else setFindOpen(true);
  }
  if (sessionClosed)
    return (
      <div className="ea-admin ea-scanner">
        <p role="status">
          Scanner session ended or could not be verified. If you were signing out, confirm sign-out
          from the account menu before leaving this device; otherwise reload or reopen the scanner
          after signing in.
        </p>
        <div className="ea-admin-actions">
          <Button variant="primary" onClick={() => window.location.reload()}>
            Reload scanner
          </Button>
          <ButtonLink variant="secondary" href="/admin/event-attendance">
            Back to event attendance
          </ButtonLink>
        </div>
      </div>
    );

  const advice = sessionAdvice(event, sessionId, scheduleTime);
  const nextSessionTitle = event.sessions.find((s) => s.id === pendingSession)?.title;
  const switchAdvice = pendingSession ? sessionAdvice(event, pendingSession, scheduleTime) : "";
  const openSessions = scheduleTime === null ? [] : scheduledSessions(event, scheduleTime);
  const alternative =
    selectedSession && advice && openSessions.length === 1 ? openSessions[0] : undefined;
  const reviewSwitch = alternative && (
    <Button
      className="ea-review-switch"
      disabled={busy || walkinBusy || undoBusy || accessDenied}
      aria-haspopup="dialog"
      onClick={() => {
        if (inFlight.current || walkinInFlight.current || denied.current) return;
        setPendingSession(alternative.id);
      }}
    >
      Review switch to {alternative.title}
    </Button>
  );
  const switchDialog: Omit<DialogProps, "children"> = {
    open: !!pendingSession,
    onOpenChange: (open) => {
      if (!open) setPendingSession("");
    },
    title: `Switch to ${nextSessionTitle ?? "this session"}?`,
    description: `${switchAdvice || `Scans after this count for ${nextSessionTitle ?? "the new session"}.`} ${camera ? "Remove the current pass before you resume scanning." : "Check that your line is for that session."}`,
    initialFocus: "cancel",
    footer: (
      <>
        <Button data-dialog-cancel="" onClick={() => setPendingSession("")}>
          Cancel
        </Button>
        <Button
          variant="primary"
          disabled={!nextSessionTitle || busy || walkinBusy}
          onClick={() => {
            if (inFlight.current || walkinInFlight.current || !nextSessionTitle) return;
            setResumeRequired(Boolean(scanner.current || starting.current));
            selection.current = pendingSession;
            setSessionId(pendingSession);
            setWalkinError("");
            setResult(null);
            setLastUndo(null);
            scanAck.current = undefined;
            failedScan.current = undefined;
            setPendingSession("");
          }}
        >
          Switch to {nextSessionTitle ?? "session"}
        </Button>
      </>
    ),
  };
  const pendingCount = queueCounts?.pending;
  const reviewCount = queueCounts?.review;
  const offlineReady = Boolean(
    snapshot &&
    snapshot.actor === actor &&
    snapshot.revision === event.revision &&
    snapshot.deviceId &&
    !isExpiredAt(snapshot.expiresAt),
  );
  const offlineNote = offlineReady
    ? "Scans save on this phone now and sync automatically when you reconnect."
    : "Note waiting students’ IDs on paper. When this phone reconnects, open More → Prepare offline.";
  const queueStatus = (
    <div className="ea-scanner-queue" aria-live="polite">
      <p className="ea-scanner-pending">
        {queueCounts
          ? `Saved on this phone: ${pendingCount} · Needs review: ${reviewCount}`
          : "Saved scan counts unavailable. Check again before clearing data."}
      </p>
      {preparing && <p>Preparing offline list…</p>}
      {!online && camera && <p className="ea-scanner-offline">{offlineNote}</p>}
      {!!reviewCount && <p>Ask the event lead to review flagged scans.</p>}
      {pendingReleaseCount > 0 && (
        <p className="ea-scanner-release-pending">
          {online
            ? "Cleared offline list is still waiting for server release. Stay online or use Sync now."
            : "Cleared offline list will finish releasing on the server when you reconnect."}
        </p>
      )}
    </div>
  );

  return (
    <div className="ea-admin ea-scanner">
      <header className="ea-scanner-top">
        <ButtonLink className="ea-scanner-back" variant="ghost" href="/admin/event-attendance">
          Back to event attendance
        </ButtonLink>
        <strong className="ea-scanner-title">{event.title}</strong>
        <span className={`ea-connectivity ${online ? "is-online" : "is-offline"}`}>
          {online ? "Online" : "Offline"}
        </span>
        <SelectField
          label="Scanner session"
          aria-describedby="ea-session-summary"
          value={sessionId}
          disabled={scheduleTime === null || busy || walkinBusy || accessDenied}
          onChange={(e) => {
            if (inFlight.current || denied.current) return;
            setPendingSession(e.target.value);
          }}
        >
          {!sessionId && <option value="">Choose a session</option>}
          {event.sessions.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </SelectField>
        <p
          id="ea-session-summary"
          className="ea-scanner-session"
          ref={sessionSummary}
          tabIndex={-1}
        >
          {camera ? (cameraPaused ? "Scanning paused ·" : "Scanning") : "Session:"}{" "}
          <strong>{sessionTitle}</strong>
          {selectedSession && (
            <>
              {!advice &&
                scheduleTime !== null &&
                ` · closes ${formatManila(selectedSession.closesAt)}`}
              {" · "}
              {countsStale ? (
                <span role="status">Count may be out of date</span>
              ) : (
                `${counts[sessionId] ?? 0} recorded`
              )}
            </>
          )}
          {advice && <span aria-live="polite"> · {advice}</span>}
        </p>
        {mode === "door" && !findOpen && reviewSwitch}
        {camera && <span className="ea-camera-on">Camera on</span>}
        <RadioGroupField
          id="ea-scanner-station"
          name="scanner-mode"
          label="This station is for"
          variant="segmented"
          value={mode}
          options={[
            { value: "door", label: "Door scanning" },
            { value: "desk", label: "Help desk" },
          ]}
          onChange={(e) => {
            const next = e.target.value as "door" | "desk";
            if (next === "desk") {
              scanFrame.current = null;
              stopCamera();
              setCameraError("");
            }
            setMode(next);
            setWalkin(false);
            setWalkinError("");
          }}
        />
        {camera && queueStatus}
      </header>
      <div className={`ea-scanner-camera${camera ? " is-active" : ""}`}>
        <video
          ref={video}
          muted
          playsInline
          aria-label="QR scanner camera"
          aria-hidden={!camera}
          className="ea-scanner-video"
        />
        {!camera && (
          <div className={`ea-camera-start${cameraError ? " ea-camera-error" : ""}`}>
            {cameraError && (
              <div role="alert">
                <p>
                  {cameraError === "missing"
                    ? "No camera found on this device."
                    : "Camera is blocked. Allow camera access in your browser to scan QR codes."}
                </p>
                <p>
                  {cameraError === "missing"
                    ? "Use Find student, or open the scanner on a device with a camera."
                    : "Use Find student, or allow Camera in the site controls and retry."}
                </p>
              </div>
            )}
            <div className="ea-admin-actions">
              {mode === "door" && (
                <Button
                  variant={cameraError || (!online && !offlineReady) ? "secondary" : "primary"}
                  onClick={startCamera}
                  disabled={!sessionId || busy || accessDenied}
                >
                  {cameraError ? "Retry camera" : "Start camera"}
                </Button>
              )}
              <Button
                variant={cameraError ? "primary" : "secondary"}
                onClick={findStudent}
                disabled={accessDenied}
                aria-haspopup={mode === "door" ? "dialog" : undefined}
              >
                Find student
              </Button>
            </div>
            {!online && !accessDenied && (
              <p className="ea-scanner-offline" role="status">
                {offlineNote}
              </p>
            )}
          </div>
        )}
        {!result && camera && (
          <p className="ea-scan-ready" aria-hidden="true">
            {cameraPaused ? "Scanning paused" : advice || "Ready for next pass"}
          </p>
        )}
        {result && (
          <section
            ref={resultPanel}
            className={`ea-scan-result ea-scan-${result.kind}`}
            role={result.kind === "error" ? "alert" : "status"}
          >
            <h2>{result.message}</h2>
            {result.kind === "recorded" && result.record?.source !== "walkin" && (
              <p className="ea-scan-id-check">Check the school ID</p>
            )}
            {result.hint && <p className="ea-scan-hint">{result.hint}</p>}
            {result.student && (
              <p className="ea-scanner-identity">
                {result.student.name && (
                  <>
                    <strong>{result.student.name}</strong>
                    <br />
                  </>
                )}
                {result.student.studentId}
                <br />
                {[result.student.program, result.student.year].filter(Boolean).join(" · ")}
              </p>
            )}
          </section>
        )}
      </div>
      {!camera && queueStatus}
      {camera && resumeRequired && (
        <p id="ea-resume-frame-check" className="ea-hint">
          Remove the previous pass from the camera view. Choose Resume scanning to confirm the frame
          is clear, then present the next pass.
        </p>
      )}
      <div className="ea-admin-actions ea-scanner-quick">
        {camera && resumeRequired && (
          <Button
            variant="primary"
            aria-describedby="ea-resume-frame-check"
            onClick={() => setResumeRequired(false)}
          >
            Resume scanning
          </Button>
        )}
        <Button onClick={() => setMoreOpen(true)} aria-haspopup="dialog">
          More
        </Button>
        {lastUndo && (
          <Button
            className="ea-scanner-undo"
            disabled={undoBusy || busy || walkinBusy}
            onClick={async () => {
              if (
                undoInFlight.current ||
                inFlight.current ||
                !canUseRoster() ||
                Date.now() >= lastUndo.until
              )
                return;
              undoInFlight.current = true;
              setUndoBusy(true);
              const target = lastUndo;
              try {
                if (!(await verifySession())) return;
                const reply = await request<{ ok: boolean }>(endpoint, {
                  action: "undo",
                  code: event.code,
                  recordId: target.recordId,
                });
                if (reply?.ok !== true)
                  throw new Error("Undo was not confirmed. Check attendance before retrying.");
                await mirrorAttendance(target.attendance, "undone");
                if (!canUseRoster() || !(await verifySession())) return;
                setCounts((c) => ({ ...c, [sessionId]: Math.max(0, (c[sessionId] ?? 1) - 1) }));
                if (selection.current !== sessionId) return;
                scanAck.current = undefined;
                failedScan.current = undefined;
                setNotice(offlineFailure.current ? offlineWarning : "");
                setLastUndo((latest) => (latest === target ? null : latest));
                setResult({
                  kind: "pending",
                  message: `Undone: ${target.name}`,
                  hint: "The undo is saved in the history.",
                });
              } catch (e) {
                if (isAuthDenial(e)) {
                  if (live.current && (await session.verify())) {
                    denyAccess();
                    setNotice(e.message);
                  }
                  return;
                }
                if (canUseRoster())
                  setNotice(
                    e instanceof TransportError
                      ? "Undo was not confirmed. Check attendance before retrying."
                      : (e as Error),
                  );
              } finally {
                undoInFlight.current = false;
                if (live.current) setUndoBusy(false);
              }
            }}
          >
            Undo last scan
          </Button>
        )}
        {camera && mode === "door" && (
          <Button
            onClick={() => {
              if (canUseRoster()) setFindOpen(true);
            }}
            disabled={accessDenied}
            aria-haspopup="dialog"
          >
            Find student
          </Button>
        )}
        <Button
          className="ea-feedback-toggle"
          aria-pressed={feedbackOn}
          onClick={() => {
            unlockAudio();
            const next = !feedbackRef.current;
            feedbackRef.current = next;
            saveFeedbackPreference(next);
            setFeedbackOn(next);
          }}
        >
          {`Sound and vibration: ${feedbackOn ? "On" : "Off"}`}
        </Button>
      </div>
      <p className="ea-scanner-hint">Compare every result with the physical school ID.</p>
      <details className="ea-scanner-help">
        <summary>How offline works</summary>
        <p>
          Before the event, while online, open More → Prepare offline, then start the camera. Keep
          this page open. Scans saved offline upload when you reconnect; until then they count as
          not final. After the event, sync each phone and clear it before using the absentee list.
          The offline list deletes itself 24 hours after the last session.
        </p>
      </details>
      {notice && (
        <p role="status" className="ea-scanner-notice">
          {notice instanceof Error ? notice.message : notice}
        </p>
      )}
      <Sheet open={moreOpen} onOpenChange={setMoreOpen} title="Scanner actions" variant="menu">
        <div className="ea-admin-form">
          <Button
            onClick={() => {
              stopCamera();
              setMoreOpen(false);
            }}
            disabled={!camera}
          >
            Stop camera
          </Button>
          <Button disabled={preparing || accessDenied} onClick={() => void prepareOffline()}>
            Prepare offline
          </Button>
          <Button
            onClick={() => {
              setMoreOpen(false);
              retryAt.current = 0;
              void sync({ manual: true });
            }}
          >
            Sync now
          </Button>
          <Button
            disabled={clearingBusy}
            onClick={() => {
              setMoreOpen(false);
              void clearDevice();
            }}
          >
            Clear offline data
          </Button>
          <ButtonLink href="/admin/event-attendance">Back to event</ButtonLink>
        </div>
      </Sheet>
      <FindHost
        switchDialog={switchDialog}
        desk={mode === "desk"}
        open={findOpen}
        onOpenChange={(open) => {
          if (open && denied.current) return;
          setFindOpen(open);
          if (!open) setWalkin(false);
        }}
      >
        <div className="ea-find">
          <p id="ea-lookup-session" aria-live="polite">
            Session: <strong>{sessionTitle}</strong>
            {advice &&
              ` · ${advice}${mode === "door" && !alternative ? " Close Find student to change sessions." : ""}`}
          </p>
          {reviewSwitch}
          <form className="ea-admin-form" onSubmit={search}>
            <TextField
              id="ea-student-search"
              label="Student ID or name"
              value={query}
              disabled={searching || walkinBusy || accessDenied}
              required
              maxLength={120}
              onChange={(e) => {
                if (denied.current) return;
                searchSeq.current += 1;
                setQuery(e.target.value);
                setMatches([]);
                setLookupStatus("");
                setWalkin(false);
                setWalkinError("");
              }}
            />
            <Button type="submit" disabled={searching || walkinBusy || accessDenied}>
              Search registrations
            </Button>
            {mode === "desk" && (
              <p className="ea-hint">
                To scan a QR pass, switch to Door scanning and start the camera.
              </p>
            )}
          </form>
          <p role="status">
            {lookupStatus === "complete"
              ? matches.length
                ? `${matches.length} matching ${matches.length === 1 ? "registration" : "registrations"}`
                : `No registration found for ${query}.`
              : lookupStatus}
          </p>
          {lookupStatus === "complete" &&
            matches.map((r) => (
              <div key={r.id} className="ea-find-match">
                <span>
                  {r.student.studentId} · {r.student.name} · {r.student.program}
                </span>
                <Button
                  aria-describedby="ea-lookup-session"
                  disabled={!sessionId || busy || undoBusy || walkinBusy || accessDenied}
                  onClick={() => void scan(undefined, r.id)}
                >
                  Record {r.student.studentId}
                </Button>
              </div>
            ))}
          {lookupStatus === "complete" && !walkin && (
            <Button
              onClick={() => {
                setWalkin(true);
                setWalkinError("");
              }}
              aria-describedby="ea-lookup-session"
              disabled={!sessionId || !online || accessDenied}
            >
              {matches.length ? "Not in this list? Record a walk-in" : "Record walk-in"}
            </Button>
          )}
          {lookupStatus === "complete" && !online && (
            <p className="ea-hint">Walk-ins need a connection.</p>
          )}
          {walkin && (
            <form className="ea-admin-form ea-walkin" onSubmit={recordWalkin}>
              <h3>Record a walk-in for {sessionTitle}</h3>
              {advice && <p>{advice}</p>}
              <p>
                For students with no pass, for example no phone or a dead battery. Walk-ins are
                marked as lower assurance in reports.
              </p>
              {["studentId" as const, ...event.fields].map((field) => (
                <TextField
                  key={field}
                  name={`walkin-${field}`}
                  label={FIELD_LABELS[field]}
                  required
                  maxLength={field === "studentId" ? 64 : 120}
                  defaultValue={field === "studentId" && /\d/.test(query) ? query : undefined}
                />
              ))}
              <RadioGroupField
                name="walkinReason"
                label="Why is this a walk-in?"
                defaultValue="no-phone"
                options={Object.entries(WALKIN_REASONS).map(([value, label]) => ({ value, label }))}
              />
              <TextField name="walkinDetail" label="Details (needed for Other)" maxLength={300} />
              <CheckboxField name="idChecked" label="I checked the student's physical school ID" />
              {walkinError && (
                <p role="alert" className="ea-walkin-error">
                  {walkinError}
                </p>
              )}
              <PendingButton
                type="submit"
                disabled={!sessionId || !online || accessDenied || busy || undoBusy}
                pending={walkinBusy}
                pendingLabel="Recording"
              >
                Record walk-in for {sessionTitle}
              </PendingButton>
            </form>
          )}
        </div>
      </FindHost>
      {!accessDenied && (
        <ConfirmDialog
          open={!!discardPrompt}
          onOpenChange={(open) => {
            if (!open && discardPrompt && !denied.current) {
              setNotice(discardPrompt.error.message);
              setDiscardPrompt(null);
            }
          }}
          title="Discard scans that aren't uploaded?"
          description={
            discardPrompt?.renewed
              ? "New unsynced or needs-review scans were saved on this phone before clearing finished. Cancel to sync first, or discard all remaining scans from this phone for good."
              : `${queueCounts ? `${queueCounts.pending} waiting to upload · ${queueCounts.review} needing review. ` : ""}${discardPrompt?.error.message ?? ""} Discarding removes them from this phone for good.`
          }
          confirmLabel="Discard and clear"
          busy={clearingBusy}
          danger
          onConfirm={async () => {
            if (discardPrompt) await clearDevice(discardPrompt.error);
          }}
        />
      )}
      {!accessDenied && (
        <ReasonDialog
          open={!!resolving}
          onOpenChange={(open) => {
            if (!open) setResolving(null);
          }}
          title={
            resolving
              ? `Resolve scan for ${attemptLabel(resolving, snapshot).name}`
              : "Resolve scan"
          }
          summary={
            resolving ? (
              <p>
                {attemptLabel(resolving, snapshot).name} · scanned{" "}
                {attemptLabel(resolving, snapshot).time} · {resolving.ack?.message}. If you recorded
                attendance as a correction, give its reference; otherwise say why this scan is
                dismissed.
              </p>
            ) : null
          }
          confirmLabel="Resolve"
          tone="primary"
          minLength={3}
          onConfirm={async (reason) => {
            const target = resolving;
            if (!target || !live.current || !(await session.verify())) return;
            if (!canUseRoster()) {
              return {
                ok: false,
                error: denied.current
                  ? "Sign in again and reopen the scanner before resolving."
                  : "Sign-out is in progress. Cancel sign-out to finish resolving.",
              };
            }
            try {
              const reply = await request<{ ok: boolean }>(endpoint, {
                action: "reconcile",
                code: event.code,
                attempt: target,
                reason,
              });
              if (!session.isCurrent()) return;
              if (reply?.ok !== true)
                throw new Error(
                  "Resolution was not confirmed. The scan is still saved for review.",
                );
              await resolveAttempt(actor, event.code, target.attemptId, settlementWriteGuard);
              scanAck.current = undefined;
              if (!live.current || !session.isCurrent()) return;
              await reconcileScope();
              if (!live.current || !session.isCurrent()) return;
              setResolving(null);
              if (!denied.current) setNotice("Scan resolved and saved in the history.");
              return { ok: true };
            } catch (e) {
              if (!live.current || !(await session.verify())) return;
              if (isAuthDenial(e)) {
                denyAccess();
                setNotice(e.message);
                return;
              }
              return { ok: false, error: (e as Error).message };
            }
          }}
        />
      )}
      {!accessDenied && pending.some((a) => a.ack) && (
        <Card title="Scans to check">
          <p>
            These scans were saved on this phone but the server couldn&apos;t accept them. They
            never count on their own. Check each one, record a correction if needed, then resolve
            it.
          </p>
          <ul className="ea-reconcile-list">
            {pending
              .filter((a) => a.ack)
              .map((a) => (
                <li key={a.attemptId}>
                  <p>
                    <strong>{attemptLabel(a, snapshot).name}</strong> · scanned{" "}
                    {attemptLabel(a, snapshot).time} · {a.ack?.message}
                  </p>
                  <Button disabled={accessDenied} onClick={() => setResolving(a)}>
                    Resolve…
                  </Button>
                  <details>
                    <summary>Technical details</summary>
                    <p>
                      Attempt {a.attemptId} · registration {a.registrationId} · {a.ack?.status}
                    </p>
                  </details>
                </li>
              ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
