"use client";

import { PermanentDeleteButton } from "../ui/permanent-delete-button";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { PassReceipt, Registration } from "@/domain/event-pass";
import type { EventExcuse } from "@/domain/event-excuses";
import type { PrivacyNotice } from "@/domain/event-attendance-privacy";
import { attendanceJson } from "@/components/event-attendance/my-attendance";
import { PassCard } from "@/components/event-attendance/pass-card";
import { formatAdminDate } from "../shared/format-date";
import { formatAdminSessionWindow, formatManila } from "@/components/event-attendance/format";
import { RosterCsvFallback } from "../shared/roster-csv-fallback";
import { keepRosterDetails } from "@/domain/settings-roster-reuse";
import { SettingsRosterChoice } from "../shared/settings-roster-choice";
import {
  loadSettingsRoster,
  loadSettingsRosterSummary,
} from "@/server/admin/actions/attendance-settings-roster";
import { EVENT_STATUS_LABELS } from "./event-status-labels";
import { PrivacyEditor } from "./privacy-editor";
import {
  absenteeCaption,
  attendanceSummary,
  absenteeWarnings,
  matchesAbsence,
  sessionCounts,
  studentId,
  FIELD_LABELS,
  IDENTITY_FIELDS,
  MAX_ATTENDANCE_ROSTER_ROWS,
  parseRosterCsv,
  type AttendanceEvent,
  type AttendanceEventInput,
  type AttendanceRecord,
  type AttendanceSession,
  type StudentIdentity,
} from "@/domain/event-attendance";
import {
  Button,
  ButtonLink,
  Card,
  TextField,
  TextareaField,
  SelectField,
  StatusChip,
  Tabs,
  KeyFigures,
  KitEmptyState,
  PageToolbar,
  FilterMenu,
  FileField,
  CheckboxField,
  Dialog,
  LoadingRegion,
  usePageTitle,
  useUnsavedChangesGuard,
} from "../ui";
const endpoint = "/api/admin/event-attendance";
const unknownSaveOutcome = "Could not confirm the save. Check the event list before retrying.";
class AttendanceRequestError extends Error {}
type Correction = { code: string; reason: FormDataEntryValue | null } & (
  | { action: "manual"; sessionId: string; student: StudentIdentity }
  | { action: "remove"; recordId: string }
);
type CorrectionTarget = { code: string } & (
  | { action: "manual"; sessionId: string; studentId: string }
  | { action: "remove"; recordId: string }
);
type Detail = {
  event: AttendanceEvent;
  records: AttendanceRecord[];
  pins: { sessionId: string; pin: string; expiresAt: number }[];
  serverNow: number;
  preparedDevices: number;
  excuses?: EventExcuse[];
};
type RowPage = {
  rows: ReturnType<typeof attendanceSummary>;
  total: number;
  present: number;
  absent: number;
  excused: number;
  notRequired: number;
  missing: number;
  preparedDevices: number;
  serverNow: number;
};
const localTime = (iso: string) =>
  new Date(Date.parse(iso) + 8 * 3_600_000).toISOString().slice(0, 16);
function newSession(title = "AM In"): AttendanceSession {
  return {
    id: crypto.randomUUID(),
    title,
    opensAt: new Date(Date.now() - 15 * 60_000).toISOString(),
    closesAt: new Date(Date.now() + 60 * 60_000).toISOString(),
  };
}
function newEvent(defaultPrivacyNotice: PrivacyNotice): AttendanceEventInput {
  return {
    title: "",
    date: localTime(new Date().toISOString()).slice(0, 10),
    venue: "",
    description: "",
    status: "draft",
    fields: ["name", "program", "year"],
    sessions: [newSession()],
    roster: [],
    registrationOpensAt: new Date(Date.now() - 3600_000).toISOString(),
    registrationClosesAt: new Date(Date.now() + 3600_000).toISOString(),
    selfCheckIn: false,
    privacyNotice: { ...defaultPrivacyNotice },
  };
}
async function request<T>(url: string, body?: unknown): Promise<T> {
  const { response, body: payload } = await attendanceJson(
    url,
    body === undefined
      ? { cache: "no-store" }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const isJson = response.headers.get("content-type")?.includes("application/json");
  if (response.redirected || (!isJson && response.status === 401))
    throw new AttendanceRequestError("Sign in again to continue.");
  const result = isJson ? payload : null;
  const action = body && typeof body === "object" && "action" in body ? body.action : undefined;
  const correction = action === "remove" || action === "manual";
  const rejection = typeof result?.error === "string" && result.error.trim();
  if (
    (action && action !== "save" && response.status >= 500) ||
    (correction && (response.status === 408 || (!response.ok && !rejection)))
  )
    throw new Error("Unconfirmed change.");
  if (!response.ok) {
    if (rejection) throw new AttendanceRequestError(result.error);
    throw new AttendanceRequestError(
      response.status === 503
        ? "Attendance service is unavailable. Try again shortly."
        : "Attendance request failed. Try again.",
    );
  }
  if (result === null) throw new Error("Unexpected attendance response.");
  return result;
}
export function EventAttendanceAdmin({
  publicEvents = [],
  defaultPrivacyNotice,
}: {
  publicEvents?: readonly { id: string; title: string }[];
  defaultPrivacyNotice: PrivacyNotice;
}) {
  usePageTitle({ title: "Event attendance" });
  const [events, setEvents] = useState<AttendanceEvent[] | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [editor, setEditor] = useState<AttendanceEventInput | null>(null);
  const [editorBaseline, setEditorBaseline] = useState("");
  useUnsavedChangesGuard(editor !== null && JSON.stringify(editor) !== editorBaseline);
  const [editing, setEditing] = useState<AttendanceEvent | null>(null);
  const [view, setView] = useState("attendees");
  const [sessionId, setSessionId] = useState("");
  const [query, setQuery] = useState("");
  const [program, setProgram] = useState("");
  const [absence, setAbsence] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState<{ message: string; fieldId?: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0);
  const [rosterText, setRosterText] = useState("");
  const [removeId, setRemoveId] = useState("");
  const [removeError, setRemoveError] = useState("");
  const [unchecked, setUnchecked] = useState<CorrectionTarget>();
  const manualForm = useRef<HTMLFormElement>(null);
  const correctionAlert = useRef<HTMLParagraphElement>(null);
  const removalAlert = useRef<HTMLParagraphElement>(null);
  const [liveRows, setLiveRows] = useState<{ key: string; data: RowPage } | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [registrations, setRegistrations] = useState<Registration[] | null>(null);
  const [replacement, setReplacement] = useState<PassReceipt>();
  const [page, setPage] = useState(0);
  const selectedCode = detail?.event.code;
  const pending = unchecked?.code === selectedCode ? unchecked : undefined;
  const draft = detail?.event.status === "draft";
  const activeCode = useRef<string | undefined>(undefined);
  const serverOffset = useRef(0);
  const saveInFlight = useRef(false);
  const changeInFlight = useRef(false);
  const registrationRequest = useRef(0);
  const saveAlertRef = useRef<HTMLParagraphElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const correctionFocus = useRef<"status" | "alert" | null>(null);
  // The native dialog restores its opener as it closes. Wait for React to
  // commit both the dialog change and the replacement message before focusing.
  useEffect(() => {
    if (busy || !correctionFocus.current) return;
    if (correctionFocus.current === "status") {
      if (removeId || !message) return;
      statusRef.current?.focus();
    } else {
      (removalAlert.current ?? correctionAlert.current)?.focus();
    }
    correctionFocus.current = null;
  }, [busy, error, message, removeError, removeId]);
  useEffect(() => {
    if (saveError) saveAlertRef.current?.focus();
  }, [saveError]);
  useEffect(() => {
    if (message === "Event saved.") statusRef.current?.focus();
  }, [message]);
  async function loadList() {
    const data = await request<{ events: AttendanceEvent[] }>(endpoint);
    setListFailed(false);
    setEvents(data.events);
  }
  async function loadDetail(code: string) {
    const data = await request<Detail>(`${endpoint}?code=${code}`);
    if (activeCode.current !== code) return;
    if (
      data.event?.code !== code ||
      !Array.isArray(data.records) ||
      !data.records.every(
        (r) =>
          typeof r?.id === "string" &&
          r.id &&
          r.eventId === data.event.id &&
          typeof r.sessionId === "string" &&
          r.sessionId &&
          typeof r.student?.studentId === "string" &&
          r.student.studentId,
      ) ||
      !Array.isArray(data.event.sessions) ||
      !data.event.sessions.length ||
      !Array.isArray(data.pins) ||
      !Number.isFinite(data.serverNow)
    )
      throw new Error("Could not read the attendee table.");
    // Runs only after an explicit network response, never during rendering.
    // eslint-disable-next-line react-hooks/purity
    serverOffset.current = data.serverNow - Date.now();
    setDetail(data);
    setLiveRows(null);
    setNow(data.serverNow);
    setSessionId((old) =>
      data.event.sessions.some((s) => s.id === old) ? old : data.event.sessions[0]!.id,
    );
    return data;
  }
  useEffect(() => {
    let live = true;
    request<{ events: AttendanceEvent[] }>(endpoint)
      .then((data) => {
        if (live) setEvents(data.events);
      })
      .catch((e) => {
        if (!live) return;
        setListFailed(true);
        setError(e.message);
      });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    // Drafts have no scanner counts (the API answers 503); use detail records instead.
    if (!selectedCode || editor || draft) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        if (navigator.onLine && !document.hidden) {
          const data = await request<{ counts: Record<string, number> }>(
            `/api/admin/event-attendance/scanner?code=${selectedCode}&counts=1`,
          );
          if (live) setCounts(data.counts);
        }
      } catch (e) {
        if (live) setError((e as Error).message);
      } finally {
        if (live) timer = setTimeout(poll, 6000 + Math.random() * 1000);
      }
    }
    void poll();
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // loadDetail reads no render-scoped state; code/ref gate discards stale responses.
  }, [selectedCode, editor, draft]);
  const rowUrl =
    selectedCode && sessionId && ["attendees", "absentees", "summary"].includes(view)
      ? `${endpoint}?${new URLSearchParams({ code: selectedCode, rows: "1", sessionId, view, q: query, program, absence, page: String(page) })}`
      : "";
  useEffect(() => {
    if (!rowUrl || editor) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    async function pollRows() {
      try {
        if (navigator.onLine && !document.hidden) {
          const data = await request<RowPage>(rowUrl);
          if (live) setLiveRows({ key: rowUrl, data });
        }
      } catch (e) {
        if (live) setError((e as Error).message);
      } finally {
        if (live) timer = setTimeout(pollRows, 6000);
      }
    }
    void pollRows();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [rowUrl, editor, detail]);
  useEffect(() => {
    if (view !== "pin" || !selectedCode) return;
    const clock = setInterval(() => setNow(Date.now() + serverOffset.current), 1000);
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        if (navigator.onLine && !document.hidden) {
          const data = await request<Pick<Detail, "pins" | "serverNow">>(
            `${endpoint}?code=${selectedCode}&pins=1`,
          );
          if (live) {
            serverOffset.current = data.serverNow - Date.now();
            setDetail((old) => (old ? { ...old, ...data } : old));
          }
        }
      } catch (e) {
        if (live) setError((e as Error).message);
      } finally {
        if (live) timer = setTimeout(refresh, 5000);
      }
    }
    void refresh();
    return () => {
      live = false;
      clearInterval(clock);
      clearTimeout(timer);
    };
  }, [view, selectedCode]);
  async function open(code: string) {
    setError("");
    setSaveError(null);
    setMessage("");
    activeCode.current = code;
    try {
      await loadDetail(code);
      if (activeCode.current !== code) return;
      setEditor(null);
      setView("attendees");
      setQuery("");
      setProgram("");
      setAbsence("");
      setPage(0);
      setRegistrations(null);
      setReplacement(undefined);
    } catch (e) {
      if (activeCode.current === code) setError((e as Error).message);
    }
  }
  async function loadRegistrations(code: string, query = "") {
    const seq = ++registrationRequest.current;
    const current = () => seq === registrationRequest.current && activeCode.current === code;
    setRegistrations(null);
    setError("");
    try {
      const data = await request<{ registrations: Registration[] }>(
        `/api/admin/event-attendance/scanner?code=${code}${query ? `&q=${encodeURIComponent(query)}` : ""}`,
      );
      if (current()) setRegistrations(data.registrations);
    } catch (e) {
      if (current()) setError((e as Error).message);
    }
  }
  function searchRegistrations(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selectedCode) return;
    const q = new FormData(e.currentTarget).get("q");
    void loadRegistrations(selectedCode, String(q ?? ""));
  }
  async function reissue(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const registrationId = e.currentTarget.dataset.registrationId;
    if (!registrationId || !selectedCode || changeInFlight.current) return;
    changeInFlight.current = true;
    setBusy(true);
    setReplacement(undefined);
    setMessage("");
    setError("");
    try {
      const receipt = await request<PassReceipt>("/api/admin/event-attendance/scanner", {
        action: "reissue",
        code: selectedCode,
        registrationId,
        reason: new FormData(e.currentTarget).get("reason"),
      });
      if (activeCode.current !== selectedCode) return;
      if (receipt.registrationId !== registrationId || !receipt.token || !receipt.student)
        throw new Error("Missing replacement pass.");
      setReplacement(receipt);
      setMessage(
        "Old pass and device recovery revoked. Download or print this replacement at the desk.",
      );
    } catch (e) {
      if (activeCode.current === selectedCode)
        setError(
          e instanceof AttendanceRequestError
            ? e.message
            : "Could not confirm the replacement. The old pass may have been revoked. Check with the event lead before retrying.",
        );
    } finally {
      changeInFlight.current = false;
      setBusy(false);
    }
  }
  // Read the full event, never a filtered page. Another officer may have made
  // the change, so report only the state we can verify.
  async function checkCorrection(change: CorrectionTarget) {
    let warning: string;
    try {
      const fresh = await loadDetail(change.code);
      if (!fresh) return;
      const recorded =
        change.action === "remove"
          ? fresh.records.some((r) => r.id === change.recordId)
          : fresh.records.some(
              (r) => r.sessionId === change.sessionId && r.student.studentId === change.studentId,
            );
      setUnchecked(undefined);
      if (change.action === "remove" ? !recorded : recorded) {
        setError("");
        setRemoveError("");
        if (change.action === "remove") setRemoveId("");
        else manualForm.current?.reset();
        setMessage(
          change.action === "remove"
            ? "The selected record is no longer in the attendee table."
            : "Attendance is recorded for this student and session.",
        );
        correctionFocus.current = "status";
        return;
      }
      warning =
        change.action === "remove"
          ? "The record is still in the attendee table. Review the reason before confirming removal again."
          : "Could not confirm the correction. No matching attendance was found. Review the details before trying again.";
    } catch {
      if (activeCode.current !== change.code) return;
      setUnchecked(change);
      warning = "Could not confirm the correction. Check attendance before making another change.";
    }
    setError(warning);
    if (change.action === "remove") setRemoveError(warning);
    correctionFocus.current = "alert";
  }

  async function recheck() {
    if (!pending || changeInFlight.current) return;
    changeInFlight.current = true;
    setBusy(true);
    try {
      await checkCorrection(pending);
    } finally {
      changeInFlight.current = false;
      setBusy(false);
    }
  }

  async function act(body: Correction, success: string, onError?: (message: string) => void) {
    if (changeInFlight.current || !selectedCode || pending) return false;
    changeInFlight.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await request<{
        ok?: boolean;
        record?: AttendanceRecord;
        duplicate?: boolean;
      }>(endpoint, body);
      if (activeCode.current !== selectedCode) return false;
      if (
        body.action === "remove"
          ? result.ok !== true
          : !result.record?.id || typeof result.duplicate !== "boolean"
      )
        throw new Error("Unconfirmed attendance change.");
      correctionFocus.current = "status";
      setMessage(
        result.duplicate
          ? `Already checked in · ${formatManila(result.record!.checkedAt)}`
          : success,
      );
      try {
        await loadDetail(selectedCode);
      } catch {
        if (activeCode.current === selectedCode)
          setError(
            "The table could not reload. Choose Refresh attendee table before making another correction.",
          );
      }
      return true;
    } catch (e) {
      if (activeCode.current !== selectedCode) return false;
      if (e instanceof AttendanceRequestError) {
        correctionFocus.current = "alert";
        setError(e.message);
        onError?.(e.message);
      } else {
        await checkCorrection(
          body.action === "remove"
            ? { action: body.action, code: body.code, recordId: body.recordId }
            : {
                action: body.action,
                code: body.code,
                sessionId: body.sessionId,
                studentId: body.student.studentId,
              },
        );
      }
      return false;
    } finally {
      changeInFlight.current = false;
      setBusy(false);
    }
  }
  async function removeSelected(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!detail || pending || changeInFlight.current) return;
    const reason = new FormData(e.currentTarget).get("reason");
    setRemoveError("");
    if (
      await act(
        { action: "remove", code: detail.event.code, recordId: removeId, reason },
        "Attendance removed; correction recorded.",
        setRemoveError,
      )
    )
      setRemoveId("");
  }
  async function addManual(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!detail || pending || changeInFlight.current) return;
    const form = e.currentTarget;
    const data = new FormData(form);
    let student: StudentIdentity;
    try {
      student = { studentId: studentId(data.get("studentId")) };
    } catch {
      setError("Check the student ID before adding attendance.");
      correctionFocus.current = "alert";
      return;
    }
    for (const f of detail.event.fields) student[f] = String(data.get(f));
    if (
      await act(
        {
          action: "manual",
          code: detail.event.code,
          sessionId,
          student,
          reason: data.get("reason"),
        },
        "Attendance added; correction recorded.",
      )
    )
      form.reset();
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editor || saveInFlight.current) return;
    setError("");
    setMessage("");
    const invalid = e.currentTarget.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      "input:invalid, textarea:invalid",
    );
    if (invalid) {
      const label = invalid.labels?.[0]?.textContent?.replace(/\s*\*$/, "").trim() || "This field";
      setSaveError({
        message: invalid.validity.valueMissing
          ? `${label} is required.`
          : `${label}: ${invalid.validationMessage}`,
        fieldId: invalid.id,
      });
      return;
    }
    saveInFlight.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await request<{ event: AttendanceEvent }>(endpoint, {
        action: "save",
        event: editor,
        ...(editing ? { code: editing.code, revision: editing.revision } : {}),
      });
      const saved = result.event;
      if (!saved?.code) throw new Error("Missing saved attendance event.");
      activeCode.current = saved.code;
      const [listResult, detailResult] = await Promise.allSettled([
        loadList(),
        loadDetail(saved.code),
      ]);
      if (listResult.status === "rejected") {
        setListFailed(false);
        setEvents((current) => [
          saved,
          ...(current ?? []).filter((event) => event.id !== saved.id),
        ]);
      }
      setEditor(null);
      if (detailResult.status === "fulfilled") {
        setView("attendees");
        setMessage("Event saved.");
      } else {
        activeCode.current = undefined;
        setDetail(null);
        setSaveError({
          message: "Event saved, but its details could not load. Select the event to try again.",
        });
      }
    } catch (e) {
      setSaveError({
        message: e instanceof AttendanceRequestError ? e.message : unknownSaveOutcome,
      });
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  }
  function openEditor(next: AttendanceEventInput, source: AttendanceEvent | null) {
    activeCode.current = selectedCode;
    setEditor(next);
    setEditorBaseline(JSON.stringify(next));
    setEditing(source);
    setRosterText("");
    setError("");
    setSaveError(null);
    setMessage("");
  }
  function updateRoster(roster: StudentIdentity[]) {
    setEditor((e) => (e ? { ...e, roster } : e));
    setError("");
    setMessage(`${roster.length} roster students ready. Save the event to apply.`);
  }
  function importRoster(source: string) {
    try {
      updateRoster(parseRosterCsv(source));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function updateSession(index: number, patch: Partial<AttendanceSession>) {
    setEditor((e) =>
      e ? { ...e, sessions: e.sessions.map((s, i) => (i === index ? { ...s, ...patch } : s)) } : e,
    );
  }
  const event = detail?.event;
  const current = detail?.pins.find((p) => p.sessionId === sessionId);
  const session = event?.sessions.find((s) => s.id === sessionId);
  const summary = useMemo(
    () => (event && detail ? attendanceSummary(event, detail.records, detail.excuses) : []),
    [event, detail],
  );
  const rows = summary.filter(
    (row) =>
      (view !== "absentees" ||
        matchesAbsence(
          row.sessions.find((s) => s.sessionId === sessionId)?.status ?? "",
          absence,
        )) &&
      (!program || row.student.program === program) &&
      Object.values(row.student).join(" ").toLowerCase().includes(query.toLowerCase()),
  );
  const pageData = liveRows?.key === rowUrl ? liveRows.data : null;
  const visibleRows = pageData?.rows ?? rows.slice(page * 100, page * 100 + 100);
  const totalRows = pageData?.total ?? rows.length;
  const warnings =
    event && detail
      ? absenteeWarnings(
          event,
          pageData?.preparedDevices ?? detail.preparedDevices,
          pageData?.serverNow ?? now,
        )
      : [];
  const saveAlert = saveError && (
    <p ref={saveAlertRef} role="alert" tabIndex={-1} className="ea-error-banner">
      {saveError.message}
    </p>
  );
  const waitingExcuses = (detail?.excuses ?? []).filter(
    (e) => e.status === "Submitted" || e.status === "Appealed",
  ).length;
  return (
    <div className="ea-admin">
      <div className="ea-admin-toolbar">
        <p className="ea-admin-subtitle">
          Student event check-ins · separate from officer meeting attendance.
        </p>
        {!editor && (
          <Button
            variant={event ? "secondary" : "primary"}
            onClick={() => openEditor(newEvent(defaultPrivacyNotice), null)}
          >
            New attendance event
          </Button>
        )}
      </div>
      {error && (
        <p ref={correctionAlert} tabIndex={-1} role="alert" className="ea-error-banner">
          {error}
        </p>
      )}
      {!editor && saveAlert}
      {message && (
        <p ref={statusRef} role="status" tabIndex={-1} className="ea-status-banner">
          {message}
        </p>
      )}
      {editor ? (
        <Card title={editing ? "Edit attendance event" : "New attendance event"}>
          <form onSubmit={save} className="ea-admin-form" noValidate>
            <TextField
              label="Title"
              required
              maxLength={160}
              value={editor.title}
              onChange={(e) => setEditor({ ...editor, title: e.target.value })}
            />
            <SelectField
              label="Public event page (optional)"
              value={editor.publicEventId ?? ""}
              onChange={(event) =>
                setEditor({ ...editor, publicEventId: event.target.value || null })
              }
            >
              <option value="">Do not show on a public event page</option>
              {publicEvents.map((event) => (
                <option key={event.id} value={event.id}>
                  {event.title}
                </option>
              ))}
            </SelectField>
            <div className="ea-admin-grid">
              <TextField
                label="Event date"
                type="date"
                required
                value={editor.date}
                onChange={(e) => setEditor({ ...editor, date: e.target.value })}
              />
              <TextField
                label="Venue"
                maxLength={200}
                value={editor.venue}
                onChange={(e) => setEditor({ ...editor, venue: e.target.value })}
              />
            </div>
            <TextareaField
              label="Description"
              maxLength={2000}
              value={editor.description}
              onChange={(e) => setEditor({ ...editor, description: e.target.value })}
            />
            <SelectField
              label="Event status"
              value={editor.status}
              onChange={(e) =>
                setEditor({ ...editor, status: e.target.value as AttendanceEventInput["status"] })
              }
            >
              {Object.entries(EVENT_STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
            <PrivacyEditor
              value={editor.privacyNotice}
              onChange={(privacyNotice) => setEditor({ ...editor, privacyNotice })}
            />
            <fieldset className="ea-form-section">
              <legend>Registration window · Manila time</legend>
              <div className="ea-form-section-body">
                <div className="ea-admin-grid">
                  <TextField
                    label="Registration opens"
                    type="datetime-local"
                    required
                    value={localTime(editor.registrationOpensAt ?? editor.sessions[0]!.opensAt)}
                    onChange={(e) => {
                      if (e.target.value)
                        setEditor({
                          ...editor,
                          registrationOpensAt: new Date(`${e.target.value}+08:00`).toISOString(),
                        });
                    }}
                  />
                  <TextField
                    label="Registration closes"
                    type="datetime-local"
                    required
                    value={localTime(editor.registrationClosesAt ?? editor.sessions[0]!.closesAt)}
                    onChange={(e) => {
                      if (e.target.value)
                        setEditor({
                          ...editor,
                          registrationClosesAt: new Date(`${e.target.value}+08:00`).toISOString(),
                        });
                    }}
                  />
                </div>
                <CheckboxField
                  className="ea-inline-check"
                  label="Lower assurance: no officer check (optional PIN mode)"
                  checked={editor.selfCheckIn === true}
                  onChange={(e) => setEditor({ ...editor, selfCheckIn: e.target.checked })}
                />
              </div>
            </fieldset>
            <fieldset className="ea-form-section">
              <legend>Required identity fields</legend>
              <div className="ea-form-section-body">
                <p className="ea-section-hint">
                  Student ID is always required. Select only what this event needs.
                </p>
                <div className="ea-admin-checks">
                  {IDENTITY_FIELDS.map((field) => (
                    <CheckboxField
                      key={field}
                      className="ea-check-pill"
                      label={FIELD_LABELS[field]}
                      checked={editor.fields.includes(field)}
                      onChange={(e) =>
                        setEditor({
                          ...editor,
                          fields: e.target.checked
                            ? [...editor.fields, field]
                            : editor.fields.filter((f) => f !== field),
                        })
                      }
                    />
                  ))}
                </div>
              </div>
            </fieldset>
            <fieldset className="ea-form-section">
              <legend>Sessions · Manila time (UTC+08:00)</legend>
              <div className="ea-form-section-body">
                <div className="ea-session-list">
                  {editor.sessions.map((s, i) => (
                    <div key={s.id} className="ea-session-editor">
                      <div className="ea-session-editor__head">
                        <span className="ea-session-editor__title">Session {i + 1}</span>
                        <Button
                          type="button"
                          variant="danger-ghost"
                          size="sm"
                          disabled={editor.sessions.length === 1}
                          onClick={() =>
                            setEditor({
                              ...editor,
                              sessions: editor.sessions.filter((_, at) => at !== i),
                            })
                          }
                        >
                          Remove session {i + 1}
                        </Button>
                      </div>
                      <TextField
                        label={`Session ${i + 1} title`}
                        required
                        maxLength={80}
                        value={s.title}
                        onChange={(e) => updateSession(i, { title: e.target.value })}
                      />
                      <div className="ea-admin-grid">
                        <TextField
                          label={`Session ${i + 1} opens`}
                          type="datetime-local"
                          required
                          value={localTime(s.opensAt)}
                          onChange={(e) => {
                            if (e.target.value)
                              updateSession(i, {
                                opensAt: new Date(`${e.target.value}+08:00`).toISOString(),
                              });
                          }}
                        />
                        <TextField
                          label={`Session ${i + 1} closes`}
                          type="datetime-local"
                          required
                          value={localTime(s.closesAt)}
                          onChange={(e) => {
                            if (e.target.value)
                              updateSession(i, {
                                closesAt: new Date(`${e.target.value}+08:00`).toISOString(),
                              });
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="ea-admin-actions">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={editor.sessions.length >= 16}
                    onClick={() =>
                      setEditor({
                        ...editor,
                        sessions: [
                          ...editor.sessions,
                          newSession(
                            ["AM In", "AM Out", "PM In", "PM Out"][editor.sessions.length] ??
                              "Session",
                          ),
                        ],
                      })
                    }
                  >
                    Add session
                  </Button>
                </div>
              </div>
            </fieldset>
            <fieldset className="ea-form-section">
              <legend>Expected roster (optional)</legend>
              <div className="ea-form-section-body">
                <SettingsRosterChoice
                  current={editor.roster}
                  loadSummary={loadSettingsRosterSummary}
                  loadRoster={loadSettingsRoster}
                  onApply={({ rows }) => {
                    updateRoster(keepRosterDetails(editor.roster, rows).rows);
                    return null;
                  }}
                />
                <RosterCsvFallback
                  filename="attendance-roster-template.csv"
                  instructions={`Start with the header below. Student ID is required. Name, program, and year are optional roster columns. Up to ${MAX_ATTENDANCE_ROSTER_ROWS.toLocaleString("en-US")} students.`}
                >
                  <TextareaField
                    label="Paste roster CSV or TSV"
                    value={rosterText}
                    onChange={(e) => setRosterText(e.target.value)}
                  />
                  <FileField
                    label="Import CSV file"
                    accept=".csv,text/csv"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      if (file.size > 500_000 || !file.name.toLowerCase().endsWith(".csv")) {
                        setError("Choose a CSV file smaller than 500 KB.");
                        return;
                      }
                      try {
                        const content = await file.text();
                        setRosterText(content);
                        importRoster(content);
                      } catch {
                        setError("Could not read the CSV file.");
                      }
                    }}
                  />
                  <div className="ea-admin-actions">
                    <Button type="button" onClick={() => importRoster(rosterText)}>
                      Parse pasted roster
                    </Button>
                  </div>
                </RosterCsvFallback>
                <p className="ea-section-hint">
                  {editor.roster.length} students. Import replaces the roster after saving.
                </p>
                <div className="ea-admin-actions">
                  <Button
                    type="button"
                    disabled={!editor.roster.length}
                    onClick={() => setEditor({ ...editor, roster: [] })}
                  >
                    Clear roster
                  </Button>
                </div>
              </div>
            </fieldset>
            {saveAlert && (
              <div className="ea-save-error">
                {saveAlert}
                {saveError?.fieldId && (
                  <Button onClick={() => document.getElementById(saveError.fieldId!)?.focus()}>
                    Go to field
                  </Button>
                )}
              </div>
            )}
            <div className="ea-admin-actions ea-form-footer">
              <Button type="submit" variant="primary" loading={saving}>
                {saving ? "Saving…" : "Save event"}
              </Button>
              <Button
                type="button"
                disabled={saving}
                onClick={() => {
                  setEditor(null);
                  setError("");
                  setSaveError(null);
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      ) : !event ? (
        <Card
          title="Attendance events"
          description="Draft links stay hidden. Open an event to manage check-ins."
        >
          {listFailed && events === null ? (
            <Button
              onClick={() => {
                setError("");
                setListFailed(false);
                void loadList().catch((e) => {
                  setListFailed(true);
                  setError(e.message);
                });
              }}
            >
              Retry loading attendance events
            </Button>
          ) : events === null ? (
            <LoadingRegion label="Loading attendance events" />
          ) : events.length ? (
            <ul className="ea-event-list">
              {events.map((e) => (
                <li key={e.id} className="ea-event-list-row">
                  <button type="button" className="ea-event-open" onClick={() => open(e.code)}>
                    {e.title}
                  </button>
                  <StatusChip tone={e.status === "open" ? "success" : "neutral"}>
                    {EVENT_STATUS_LABELS[e.status]}
                  </StatusChip>
                  <time className="ea-event-list-date" dateTime={e.date}>
                    {formatAdminDate(e.date)}
                  </time>
                </li>
              ))}
            </ul>
          ) : (
            <KitEmptyState
              variant="true-empty"
              embedded
              title="No attendance events yet."
              body="Create an attendance event to open registration, manage check-in sessions, and track student records."
            />
          )}
        </Card>
      ) : (
        <>
          <ButtonLink
            variant="ghost"
            size="sm"
            href="/admin/event-attendance"
            className="ea-back-link"
            onClick={(e) => {
              if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              activeCode.current = undefined;
              registrationRequest.current += 1;
              setReplacement(undefined);
              setRemoveId("");
              setDetail(null);
              setEditor(null);
              setMessage("");
              setError("");
              void loadList().catch(() => {});
            }}
          >
            ← All attendance events
          </ButtonLink>
          <Card
            title={
              <span className="ea-event-title">
                {event.title}{" "}
                <StatusChip tone={event.status === "open" ? "success" : "neutral"}>
                  {EVENT_STATUS_LABELS[event.status]}
                </StatusChip>
              </span>
            }
            description={[formatAdminDate(event.date), event.venue.trim()]
              .filter(Boolean)
              .join(" · ")}
            actions={
              <PermanentDeleteButton
                target={{
                  kind: "attendance_event",
                  id: event.id,
                  label: event.title,
                  version: event.revision,
                }}
                disabled={busy}
                onDeleted={() => {
                  activeCode.current = undefined;
                  setDetail(null);
                  setEvents((rows) => (rows ?? []).filter((row) => row.id !== event.id));
                  setMessage("Attendance event deleted.");
                }}
              />
            }
          >
            {draft && (
              <p className="ea-section-hint ea-draft-note">
                To scan attendance or share the student link, choose Edit event. Set Event status to
                Open and save.
              </p>
            )}
            <div className="ea-admin-actions ea-detail-actions">
              {!draft && (
                <ButtonLink variant="primary" href={`/admin/event-attendance/${event.code}/scan`}>
                  Open officer scanner
                </ButtonLink>
              )}
              <Button
                onClick={() => {
                  const cloned = structuredClone(event);
                  openEditor(
                    {
                      ...cloned,
                      fields: cloned.fields.filter((f) => IDENTITY_FIELDS.includes(f)),
                    },
                    event,
                  );
                }}
              >
                Edit event
              </Button>
              <ButtonLink href={`${endpoint}?code=${event.code}&export=csv`}>
                Download CSV
              </ButtonLink>
              {pending ? (
                !removeId && (
                  <Button disabled={busy} onClick={recheck}>
                    {busy ? "Checking attendance…" : "Check attendance"}
                  </Button>
                )
              ) : (
                <Button
                  disabled={busy}
                  onClick={() => {
                    setError("");
                    void loadDetail(event.code).catch((e) => setError(e.message));
                  }}
                >
                  Refresh attendee table
                </Button>
              )}
              {!draft && (
                <Button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(
                        `${window.location.origin}/attend/${event.code}`,
                      );
                      setMessage("Student link copied.");
                    } catch {
                      setError("Could not copy the student link. Check clipboard permission.");
                    }
                  }}
                >
                  Copy student link
                </Button>
              )}
              <ButtonLink
                href={`/admin/event-attendance/${event.code}/upgrade`}
                aria-label={`Excuses, rules and fines (${waitingExcuses} waiting)`}
              >
                Excuses &amp; fines
                {waitingExcuses > 0 && (
                  <span className="ea-waiting-badge">{waitingExcuses} waiting</span>
                )}
              </ButtonLink>
            </div>
            <div className="ea-session-picker">
              <SelectField
                label="Active session"
                value={sessionId}
                disabled={busy || !!pending}
                onChange={(e) => setSessionId(e.target.value)}
                hint={
                  session ? formatAdminSessionWindow(session.opensAt, session.closesAt) : undefined
                }
              >
                {event.sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </SelectField>
            </div>
          </Card>
          <KeyFigures
            items={event.sessions.map((s) => ({
              label: `${s.title} recorded`,
              value: String(
                (draft ? undefined : counts[s.id]) ??
                  detail.records.filter((r) => r.sessionId === s.id).length,
              ),
            }))}
          />
          <Tabs
            label="Attendance views"
            activeId={view}
            onChange={(v) => {
              setView(v);
              setMessage("");
              setError("");
              setPage(0);
              if (v === "registrations") void loadRegistrations(event.code);
              else registrationRequest.current += 1;
              if (v === "pin") void loadDetail(event.code).catch((e) => setError(e.message));
            }}
            items={[
              { id: "attendees", label: "Attendees" },
              { id: "registrations", label: "Registrations" },
              { id: "absentees", label: "Absentees" },
              { id: "summary", label: "Student summary" },
              { id: "manual", label: "Manual correction" },
              ...(event.selfCheckIn ? [{ id: "pin", label: "PIN" }] : []),
            ].map((item) => ({
              ...item,
              content:
                item.id === view ? (
                  <>
                    {view === "registrations" && (
                      <Card title="Registered students">
                        <form className="ea-admin-form" onSubmit={searchRegistrations}>
                          <TextField label="Search registrations" name="q" maxLength={120} />
                          <div className="ea-admin-actions">
                            <Button type="submit">Search</Button>
                          </div>
                        </form>
                        <p className="ea-section-hint ea-registrations-hint">
                          Showing up to 100 matches. Narrow the search for larger lists.
                        </p>
                        <div className="ea-registration-list">
                          {registrations === null && !error && (
                            <LoadingRegion label="Loading registrations" />
                          )}
                          {registrations?.length === 0 && (
                            <KitEmptyState
                              variant="no-matches"
                              embedded
                              title="No registrations found"
                              body="Students appear here after they register for this event."
                            />
                          )}
                          {registrations?.map((r) => (
                            <form
                              key={r.id}
                              className="ea-admin-form ea-registration-item"
                              data-registration-id={r.id}
                              onSubmit={reissue}
                            >
                              <p className="ea-registration-student">
                                {r.student.studentId} · {r.student.name} · {r.student.program}
                              </p>
                              <TextField
                                label="Reissue reason"
                                aria-label={`Reissue reason for ${r.student.studentId}`}
                                name="reason"
                                required
                                minLength={3}
                                maxLength={500}
                              />
                              <div className="ea-admin-actions">
                                <Button
                                  type="submit"
                                  disabled={busy}
                                  aria-label={`Reissue ${r.student.studentId}`}
                                >
                                  Reissue
                                </Button>
                              </div>
                            </form>
                          ))}
                        </div>
                        {replacement && (
                          <PassCard
                            receipt={replacement}
                            renderActions={(image, print) => (
                              <>
                                {image && (
                                  <ButtonLink download="event-pass.png" href={image}>
                                    Download image
                                  </ButtonLink>
                                )}
                                <Button onClick={print}>Print</Button>
                              </>
                            )}
                          />
                        )}
                      </Card>
                    )}
                    {view === "pin" && (
                      <Dialog
                        open
                        onOpenChange={(open) => {
                          if (!open) setView("attendees");
                        }}
                        title="Session PIN display"
                        closeLabel="Close PIN display"
                        initialFocus="close"
                        size="lg"
                      >
                        <section className="ea-projector" aria-label="Session PIN display">
                          <h1>{event.title}</h1>
                          {session?.title ? <h2>{session.title}</h2> : null}
                          {event.status === "open" &&
                          session &&
                          now >= Date.parse(session.opensAt) &&
                          now < Date.parse(session.closesAt) &&
                          current?.pin &&
                          current.expiresAt > now ? (
                            <>
                              <output className="ea-pin" aria-label="Current PIN">
                                {current.pin}
                              </output>
                              <p>
                                Changes in{" "}
                                {Math.max(0, Math.ceil((current.expiresAt - now) / 1000))} seconds
                              </p>
                            </>
                          ) : (
                            <p>Session is closed or PIN is refreshing.</p>
                          )}
                          <p>Share only with students at the venue.</p>
                        </section>
                      </Dialog>
                    )}
                    {(view === "attendees" || view === "absentees") && (
                      <Card
                        title={view === "absentees" ? "Session absentees" : "Session attendance"}
                        description="Headcounts and the visible table page refresh every 6–7 seconds."
                      >
                        {warnings.map((warning) => (
                          <p key={warning} role="alert" className="ea-provisional">
                            {warning}
                          </p>
                        ))}
                        <PageToolbar
                          label="Students"
                          resultCount={totalRows}
                          search={{
                            label: "Search students",
                            placeholder: "Student ID or name",
                            value: query,
                            onChange: (value) => {
                              setQuery(value);
                              setPage(0);
                            },
                          }}
                          activeFilters={[
                            ...(view === "absentees" && absence
                              ? [
                                  {
                                    key: "absence",
                                    label: `Absence: ${absence === "excused" ? "Excused only" : "Unexcused only"}`,
                                    onRemove: () => {
                                      setAbsence("");
                                      setPage(0);
                                    },
                                  },
                                ]
                              : []),
                          ]}
                          filter={
                            <FilterMenu
                              groups={[
                                ...(view === "absentees"
                                  ? [
                                      {
                                        id: "absence",
                                        label: "Absence",
                                        type: "radio" as const,
                                        value: absence,
                                        options: [
                                          { value: "", label: "All" },
                                          { value: "unexcused", label: "Unexcused only" },
                                          { value: "excused", label: "Excused only" },
                                        ],
                                        onChange: (value: unknown) => {
                                          setAbsence(String(value));
                                          setPage(0);
                                        },
                                      },
                                    ]
                                  : []),
                                {
                                  id: "program",
                                  label: "Program",
                                  type: "radio",
                                  value: program,
                                  options: [
                                    { value: "", label: "All programs" },
                                    ...[
                                      ...new Set(
                                        summary.map((r) => r.student.program).filter(Boolean),
                                      ),
                                    ].map((p) => ({ value: p!, label: p! })),
                                  ],
                                  onChange: (value) => {
                                    setProgram(String(value));
                                    setPage(0);
                                  },
                                },
                              ]}
                              onClear={() => {
                                setProgram("");
                                setAbsence("");
                                setPage(0);
                              }}
                            />
                          }
                        />
                        <p className="ea-session-summary" id="attendance-session-summary">
                          {event.roster.length
                            ? absenteeCaption(
                                session?.title ?? "",
                                pageData ??
                                  sessionCounts(event, summary, detail.records, sessionId),
                                warnings.length > 0,
                              )
                            : `${session?.title}: ${pageData?.present ?? detail.records.filter((r) => r.sessionId === sessionId).length} present · no expected roster`}
                        </p>
                        {totalRows > 0 && (
                          <div className="ea-admin-table">
                            <table aria-describedby="attendance-session-summary">
                              <thead>
                                <tr>
                                  <th>Student ID</th>
                                  <th>Name</th>
                                  <th>Program</th>
                                  <th>Status / time (Manila)</th>
                                  <th>Source</th>
                                  <th>Correction</th>
                                </tr>
                              </thead>
                              <tbody>
                                {visibleRows.map((row) => {
                                  const cell = row.sessions.find((s) => s.sessionId === sessionId);
                                  const r = cell?.record;
                                  return (
                                    <tr key={row.student.studentId}>
                                      <td>{row.student.studentId}</td>
                                      <td>{row.student.name ?? "—"}</td>
                                      <td>{row.student.program ?? "—"}</td>
                                      <td>
                                        {cell?.status === "Excused" ? (
                                          <>
                                            <StatusChip tone="info">Excused</StatusChip>
                                            {cell.excuseRef && (
                                              <span className="ea-hint ea-excuse-ref">
                                                {" "}
                                                Excuse {cell.excuseRef}
                                              </span>
                                            )}
                                          </>
                                        ) : r ? (
                                          formatManila(r.checkedAt)
                                        ) : cell?.status === "Absent" && warnings.length ? (
                                          "Not recorded (provisional)"
                                        ) : (
                                          cell?.status
                                        )}
                                        {!row.required && (
                                          <>
                                            {" "}
                                            <StatusChip tone="muted">Not required</StatusChip>
                                          </>
                                        )}
                                      </td>
                                      <td>{r?.source ?? "—"}</td>
                                      <td>
                                        {r && (
                                          <Button
                                            size="sm"
                                            variant="danger-ghost"
                                            disabled={busy || !!pending}
                                            aria-label={`Remove ${row.student.studentId}`}
                                            onClick={() => {
                                              setRemoveError("");
                                              setRemoveId(r.id);
                                            }}
                                          >
                                            Remove
                                          </Button>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                        {!totalRows && (
                          <KitEmptyState
                            variant={query || program || absence ? "no-matches" : "true-empty"}
                            embedded
                            title="No matching students."
                            body={
                              query || program || absence
                                ? "Try clearing or widening your search and filters."
                                : "Check-in records and expected roster entries appear here."
                            }
                          />
                        )}
                        {removeId && (
                          <Dialog
                            open
                            title={`Remove attendance for ${visibleRows.find((r) => r.sessions.some((s) => s.record?.id === removeId))?.student.studentId ?? "selected student"} · ${session?.title ?? "selected session"}`}
                            onOpenChange={(open) => {
                              if (!open) setRemoveId("");
                            }}
                          >
                            <form className="ea-admin-form" onSubmit={removeSelected}>
                              {removeError && (
                                <p ref={removalAlert} tabIndex={-1} role="alert">
                                  {removeError}
                                </p>
                              )}
                              <TextField
                                label="Removal reason"
                                name="reason"
                                disabled={busy}
                                minLength={3}
                                maxLength={500}
                                required
                              />
                              <div className="ea-admin-actions">
                                {pending ? (
                                  <Button type="button" disabled={busy} onClick={recheck}>
                                    {busy ? "Checking attendance…" : "Check attendance"}
                                  </Button>
                                ) : (
                                  <Button type="submit" variant="danger" disabled={busy}>
                                    Confirm removal
                                  </Button>
                                )}
                                <Button type="button" onClick={() => setRemoveId("")}>
                                  Cancel removal
                                </Button>
                              </div>
                            </form>
                          </Dialog>
                        )}
                      </Card>
                    )}
                    {view === "summary" && (
                      <Card title="Per-student summary">
                        {visibleRows.length === 0 ? (
                          <KitEmptyState
                            variant={query || program ? "no-matches" : "true-empty"}
                            embedded
                            title={query || program ? "No students match" : "No students yet"}
                            body={
                              query || program
                                ? "Clear the search and filters in Attendees to see everyone."
                                : "Check-in records and expected roster entries appear here."
                            }
                          />
                        ) : (
                          <div className="ea-admin-table">
                            <table>
                              <thead>
                                <tr>
                                  <th>Student ID</th>
                                  <th>Name</th>
                                  {event.sessions.map((s) => (
                                    <th key={s.id}>{s.title}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {visibleRows.map((row) => (
                                  <tr key={row.student.studentId}>
                                    <td>{row.student.studentId}</td>
                                    <td>{row.student.name ?? "—"}</td>
                                    {row.sessions.map((s) => (
                                      <td key={s.sessionId}>
                                        {s.status === "Excused" ? (
                                          <StatusChip tone="info">Excused</StatusChip>
                                        ) : s.status === "Not required" ? (
                                          <StatusChip tone="muted">Not required</StatusChip>
                                        ) : s.record ? (
                                          formatManila(s.record.checkedAt)
                                        ) : s.status === "Absent" && warnings.length ? (
                                          "Not recorded (provisional)"
                                        ) : (
                                          s.status
                                        )}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </Card>
                    )}
                    {view === "manual" && (
                      <Card
                        title="Manual attendance correction"
                        description="Use for verified attendance or paper reconciliation. A reason is required, including outside a session’s window."
                      >
                        <form ref={manualForm} className="ea-admin-form" onSubmit={addManual}>
                          {["studentId" as const, ...event.fields].map((f) => (
                            <TextField
                              key={f}
                              label={FIELD_LABELS[f]}
                              name={f}
                              disabled={busy || !!pending}
                              required
                              maxLength={f === "studentId" ? 64 : 120}
                            />
                          ))}
                          <TextField
                            label="Correction reason"
                            name="reason"
                            disabled={busy || !!pending}
                            minLength={3}
                            required
                            maxLength={500}
                          />
                          <div className="ea-admin-actions">
                            <Button type="submit" variant="primary" disabled={busy || !!pending}>
                              Add attendance
                            </Button>
                          </div>
                        </form>
                      </Card>
                    )}
                    {["attendees", "absentees", "summary"].includes(view) &&
                      (page > 0 || totalRows > 100) && (
                        <div className="ea-admin-actions ea-pagination">
                          <Button
                            aria-label="Previous page"
                            disabled={page === 0}
                            onClick={() => setPage((p) => p - 1)}
                          >
                            Previous
                          </Button>
                          <span className="ea-pagination__page">Page {page + 1}</span>
                          <Button
                            aria-label="Next page"
                            disabled={(page + 1) * 100 >= totalRows}
                            onClick={() => setPage((p) => p + 1)}
                          >
                            Next
                          </Button>
                        </div>
                      )}
                  </>
                ) : null,
            }))}
          />
        </>
      )}
    </div>
  );
}
