import "server-only";
import { parsePrivacyNotice, type NoticeEvidence } from "@/domain/event-attendance-privacy";
import { randomBytes, randomUUID } from "node:crypto";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { readServiceRoleKey } from "@/lib/supabase/service-role";
import {
  checkStudent,
  type AttendanceEvent,
  type AttendanceEventInput,
  type AttendanceRecord,
} from "@/domain/event-attendance";
import { validPin } from "./pin";
import { hasPreparedDevices } from "./passes";
import { submittedNoticeEvidence } from "./notice-submission";
import type { ServiceAttendanceLink } from "@/domain/student-services";

export type PrivateEvent = AttendanceEvent & { pinSecret: string };
type Audit =
  | {
      eventId: string;
      actor: string;
      reason: string;
      action: "device-release";
      evidence: import("@/domain/event-pass").PreparedDevice;
    }
  | {
      eventId: string;
      actor: string;
      reason: string;
      action: "add" | "remove" | "reconcile" | "reissue";
      record: AttendanceRecord;
      evidence?: unknown;
    }
  | {
      eventId: string;
      actor: string;
      action: "edit";
      snapshot: { before: AttendanceEventInput; after: AttendanceEventInput };
      evidence?: unknown;
    }
  | {
      eventId: string;
      actor: string;
      action: "create";
      snapshot: { after: AttendanceEventInput };
      evidence?: unknown;
    };
type Memory = {
  events: Map<string, PrivateEvent>;
  records: Map<string, AttendanceRecord>;
  audit: Audit[];
};
const globalStore = globalThis as typeof globalThis & { __fteEventAttendance?: Memory };
export const memory: Memory = (globalStore.__fteEventAttendance ??= {
  events: new Map(),
  records: new Map(),
  audit: [],
});
type DbEvent = {
  id: string;
  code: string;
  revision: number;
  public_event_id?: string | null;
  data: AttendanceEventInput & { pinSecret: string };
};
type DbRecord = {
  id: string;
  event_id: string;
  session_id: string;
  student: AttendanceRecord["student"];
  checked_at: string;
  source: AttendanceRecord["source"];
  notice_evidence?: NoticeEvidence;
};
function fromEvent(row: DbEvent): PrivateEvent {
  return {
    ...row.data,
    id: row.id,
    code: row.code,
    revision: row.revision,
    ...(row.public_event_id !== undefined ? { publicEventId: row.public_event_id } : {}),
  };
}
export async function listPublicAttendanceLinks(): Promise<ServiceAttendanceLink[]> {
  const db = database();
  if (db) {
    const rows = await db<
      (Omit<ServiceAttendanceLink, "publicEventId"> & { public_event_id: string | null })[]
    >(
      "event_attendance_events?public_event_id=not.is.null&select=code,public_event_id,status:data->>status,registrationOpensAt:data->>registrationOpensAt,registrationClosesAt:data->>registrationClosesAt,sessionOpensAt:data->sessions->0->>opensAt,sessionClosesAt:data->sessions->0->>closesAt&order=code.asc",
    );
    return rows.map(({ public_event_id, ...row }) => ({ ...row, publicEventId: public_event_id }));
  }
  return [...memory.events.values()]
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((event) => ({
      code: event.code,
      publicEventId: event.publicEventId ?? null,
      status: event.status,
      registrationOpensAt: event.registrationOpensAt,
      registrationClosesAt: event.registrationClosesAt,
      sessionOpensAt: event.sessions[0]?.opensAt,
      sessionClosesAt: event.sessions[0]?.closesAt,
    }));
}
export function unlinkPublicAttendanceEvent(publicEventId: string) {
  for (const event of memory.events.values())
    if (event.publicEventId === publicEventId) event.publicEventId = null;
}
function fromRecord(row: DbRecord): AttendanceRecord {
  return {
    id: row.id,
    eventId: row.event_id,
    sessionId: row.session_id,
    student: row.student,
    checkedAt: row.checked_at,
    source: row.source,
    ...(row.notice_evidence ? { noticeEvidence: row.notice_evidence } : {}),
  };
}
export function database() {
  const env = getSupabaseEnv();
  const key = readServiceRoleKey();
  if (!env && !key && process.env.NODE_ENV !== "production") return null;
  if (!env || !key) throw new Error("Attendance storage is unavailable.");
  return async <T>(path: string, method = "GET", body?: unknown): Promise<T> => {
    const response = await fetch(`${env.url.replace(/\/+$/, "")}/rest/v1/${path}`, {
      method,
      cache: "no-store",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      const error: unknown = await response.json().catch(() => null);
      const message =
        error && typeof error === "object" && "message" in error ? String(error.message) : "";
      // Only application-owned errors may cross this boundary.
      const known = [
        "Event changed. Reload before saving.",
        "Event changed. Reload and try again.",
        "Sessions with attendance cannot be removed.",
        "Check-in is outside the session window or closed.",
        "Event was not found.",
        "Student ID is not on the event roster. Ask an officer for help.",
        "Record was not found.",
        "Sessions with excuses cannot be removed.",
        "Reconcile and clear every prepared device before removing sessions.",
        "Change the privacy notice version when its wording changes.",
        "Privacy notice changed. Reload and read it before submitting.",
      ];
      throw new Error(known.includes(message) ? message : "Attendance storage is unavailable.");
    }
    return (await response.json()) as T;
  };
}
export async function listAttendanceEvents(): Promise<AttendanceEvent[]> {
  const db = database();
  const events = db
    ? (await db<DbEvent[]>("event_attendance_events?select=*&order=data->>date.desc,id.desc")).map(
        fromEvent,
      )
    : [...memory.events.values()].sort((a, b) =>
        a.date === b.date ? (a.id < b.id ? 1 : a.id > b.id ? -1 : 0) : a.date < b.date ? 1 : -1,
      );
  return events.map(adminEvent);
}
export function adminEvent(event: PrivateEvent): AttendanceEvent {
  const { pinSecret: _secret, ...safe } = event;
  void _secret;
  return structuredClone(safe);
}
export async function getAttendanceEvent(code: string): Promise<PrivateEvent | null> {
  if (!/^[A-Za-z0-9_-]{32}$/.test(code)) return null;
  const db = database();
  if (db) {
    const rows = await db<DbEvent[]>(
      `event_attendance_events?code=eq.${encodeURIComponent(code)}&select=*`,
    );
    return rows[0] ? fromEvent(rows[0]) : null;
  }
  const event = [...memory.events.values()].find((e) => e.code === code);
  return event ? structuredClone(event) : null;
}
export async function saveAttendanceEvent(
  input: AttendanceEventInput,
  actor: string,
  previous?: { code: string; revision: number },
): Promise<AttendanceEvent> {
  const db = database();
  const nextNotice = parsePrivacyNotice(input.privacyNotice);
  input = { ...input, privacyNotice: nextNotice };
  if (input.publicEventId) {
    const { getAdminStore } = await import("@/server/admin/get-store");
    if (!(await getAdminStore().getAdminEvent(input.publicEventId)))
      throw new Error("Choose an existing public event page.");
  }
  if (previous) {
    const event = await getAttendanceEvent(previous.code);
    if (!event) throw new Error("Event was not found.");
    const oldNotice = parsePrivacyNotice(event.privacyNotice ?? undefined);
    if (
      oldNotice.version &&
      oldNotice.version === nextNotice.version &&
      JSON.stringify(oldNotice) !== JSON.stringify(nextNotice)
    )
      throw new Error("Change the privacy notice version when its wording changes.");
    if (db) {
      const row = await db<DbEvent>("rpc/save_event_attendance", "POST", {
        p_id: event.id,
        p_revision: previous.revision,
        p_data: { ...input, pinSecret: event.pinSecret },
        p_actor: actor,
      });
      return adminEvent(fromEvent(row));
    }
    const { excuseMemory } = await import("./excuses");
    // No await between the revision test, referenced-session check and write.
    const current = memory.events.get(event.id)!;
    if (current.revision !== previous.revision)
      throw new Error("Event changed. Reload before saving.");
    const used = [...memory.records.values()].filter((r) => r.eventId === event.id);
    if (used.some((r) => !input.sessions.some((s) => s.id === r.sessionId)))
      throw new Error("Sessions with attendance cannot be removed.");
    const excuses = [...excuseMemory.entries.values()].filter((e) => e.eventId === event.id);
    if (excuses.some((e) => e.sessionIds.some((id) => !input.sessions.some((s) => s.id === id))))
      throw new Error("Sessions with excuses cannot be removed.");
    if (
      current.sessions.some((s) => !input.sessions.some((next) => next.id === s.id)) &&
      hasPreparedDevices(event.id)
    )
      throw new Error("Reconcile and clear every prepared device before removing sessions.");
    const next = {
      ...structuredClone(input),
      id: current.id,
      code: current.code,
      pinSecret: current.pinSecret,
      revision: current.revision + 1,
    };
    memory.events.set(event.id, next);
    const eventData = (value: PrivateEvent) => {
      const { id: _id, code: _code, revision: _revision, pinSecret: _secret, ...data } = value;
      void _id;
      void _code;
      void _revision;
      void _secret;
      return structuredClone(data);
    };
    memory.audit.push({
      eventId: event.id,
      actor,
      action: "edit",
      snapshot: { before: eventData(current), after: eventData(next) },
    });
    return adminEvent(next);
  }
  const event: PrivateEvent = {
    ...structuredClone(input),
    id: randomUUID(),
    code: randomBytes(24).toString("base64url"),
    revision: 1,
    pinSecret: randomBytes(32).toString("hex"),
  };
  if (db) {
    const { id, code, revision: _revision, ...data } = event;
    void _revision;
    const row = await db<DbEvent>("rpc/create_event_attendance", "POST", {
      p_id: id,
      p_code: code,
      p_data: data,
      p_actor: actor,
    });
    return adminEvent(fromEvent(row));
  }
  memory.events.set(event.id, event);
  memory.audit.push({
    eventId: event.id,
    actor,
    action: "create",
    snapshot: { after: structuredClone(input) },
  });
  return adminEvent(event);
}
export async function listAttendanceRecords(eventId: string): Promise<AttendanceRecord[]> {
  const db = database();
  // Explicit range avoids PostgREST's default 1,000-row truncation. Fetch pages.
  if (db) {
    const records: AttendanceRecord[] = [];
    for (let offset = 0; ; offset += 500) {
      const page = await db<DbRecord[]>(
        `event_attendance_records?event_id=eq.${encodeURIComponent(eventId)}&select=*&order=id&limit=500&offset=${offset}`,
      );
      records.push(...page.map(fromRecord));
      if (page.length < 500) return records;
    }
  }
  return structuredClone([...memory.records.values()].filter((r) => r.eventId === eventId));
}
export async function recordAttendance(
  code: string,
  sessionId: string,
  student: unknown,
  source: AttendanceRecord["source"],
  options: {
    pin?: unknown;
    actor?: string;
    reason?: string;
    noticeInput?: Record<string, unknown>;
  } = {},
) {
  const loaded = await getAttendanceEvent(code);
  if (!loaded || loaded.status === "draft") throw new Error("Event was not found.");
  const db = database();
  const event = db ? loaded : memory.events.get(loaded.id);
  if (!event) throw new Error("Event was not found.");
  const now = Date.now();
  if (source === "self" && event.selfCheckIn !== true)
    throw new Error("Self check-in is disabled for this event.");
  if (source === "self" && !validPin(event.pinSecret, sessionId, options.pin, now))
    throw new Error("Ask an officer for the current PIN and try again.");
  if (source !== "self" && !options.actor) throw new Error("Administrator access is required.");
  if ((source === "manual" || source === "walkin") && !options.reason?.trim())
    throw new Error("Give a correction reason.");
  const identity = checkStudent(event, sessionId, student, source, now);
  const evidence =
    source === "self" && options.noticeInput
      ? submittedNoticeEvidence(event.privacyNotice, options.noticeInput)
      : undefined;
  if (db) {
    const result = await db<{ record: DbRecord; duplicate: boolean }>(
      "rpc/record_event_attendance",
      "POST",
      {
        p_event_id: event.id,
        p_revision: event.revision,
        p_session_id: sessionId,
        p_student: identity,
        p_source: source,
        p_actor: options.actor ?? "self",
        p_reason: options.reason ?? null,
        p_remove_id: null,
        p_notice: evidence ?? null,
      },
    );
    return { record: fromRecord(result.record), duplicate: result.duplicate };
  }
  // Synchronous uniqueness check and insert matches the DB unique constraint.
  const previous = [...memory.records.values()].find(
    (r) =>
      r.eventId === event.id &&
      r.sessionId === sessionId &&
      r.student.studentId === identity.studentId,
  );
  if (previous) return { record: structuredClone(previous), duplicate: true };
  const record: AttendanceRecord = {
    id: randomUUID(),
    eventId: event.id,
    sessionId,
    student: identity,
    checkedAt: new Date(now).toISOString(),
    source,
    ...(source === "walkin" && options.actor ? { actor: options.actor } : {}),
    ...(evidence ? { noticeEvidence: evidence } : {}),
  };
  memory.records.set(record.id, record);
  if (source === "manual" || source === "walkin")
    memory.audit.push({
      eventId: event.id,
      actor: options.actor!,
      reason: options.reason!,
      action: "add",
      record,
    });
  return { record: structuredClone(record), duplicate: false };
}
export async function removeAttendance(
  code: string,
  recordId: string,
  actor: string,
  reason: string,
) {
  const event = await getAttendanceEvent(code);
  if (!event) throw new Error("Event was not found.");
  if (!actor || reason.trim().length < 3) throw new Error("Give a correction reason.");
  const db = database();
  if (db)
    return await db("rpc/record_event_attendance", "POST", {
      p_event_id: event.id,
      p_revision: event.revision,
      p_session_id: null,
      p_student: null,
      p_source: "manual",
      p_actor: actor,
      p_reason: reason,
      p_remove_id: recordId,
    });
  const record = memory.records.get(recordId);
  if (!record || record.eventId !== event.id) throw new Error("Record was not found.");
  memory.audit.push({ eventId: event.id, actor, reason, action: "remove", record });
  memory.records.delete(recordId);
}
