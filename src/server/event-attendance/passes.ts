import "server-only";
import type { NoticeEvidence } from "@/domain/event-attendance-privacy";
import { submittedNoticeEvidence } from "./notice-submission";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import {
  object,
  parseStudent,
  sessionOpen,
  studentId,
  uuid,
  normalizedStudentName,
  maskedSubmittedStudent,
  type AttendanceRecord,
  type AttendanceEvent,
} from "@/domain/event-attendance";
import {
  ALREADY_REGISTERED,
  passPattern,
  type OfflineAttempt,
  type OfflineSnapshot,
  type PassReceipt,
  type Registration,
  type ScanResult,
  type SyncAck,
  type PreparedDevice,
} from "@/domain/event-pass";
import {
  database,
  getAttendanceEvent,
  listAttendanceRecords,
  memory,
  removeAttendance,
} from "./store";

async function registrationEvent(
  code: string,
): Promise<Omit<AttendanceEvent, "roster"> & { roster?: AttendanceEvent["roster"] }> {
  const db = database();
  if (!db) return eventFor(code);
  const event = await db<(AttendanceEvent & { error?: string }) | null>(
    "rpc/public_event_attendance",
    "POST",
    {
      p_code: code,
    },
  );
  if (!event) throw new Error("Event was not found.");
  return unwrap(event);
}

type StoredRegistration = Registration & { recoveryHash: string; noticeEvidence?: NoticeEvidence };
type AttemptReceipt = {
  binding: string;
  result: ScanResult;
  provisionalCapturedAt?: string;
  provisionalPreparedAt?: string;
  receivedAt: string;
};
const state = globalThis as typeof globalThis & {
  __ftePasses?: {
    registrations: Map<string, StoredRegistration>;
    attempts: Map<string, AttemptReceipt>;
  };
};
const local = (state.__ftePasses ??= { registrations: new Map(), attempts: new Map() });
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
function tokenFor(event: { id: string }, id: string, version: number, credential: string) {
  // The 256-bit device proof never enters the database; a database dump cannot derive passes.
  return `FTE1:${createHmac("sha256", credential).update(`event-pass:v1:${event.id}:${id}:${version}`).digest("base64url")}`;
}
function safeRegistration(r: StoredRegistration): Registration {
  const { recoveryHash: _private, noticeEvidence: _notice, ...safe } = r;
  void _private;
  void _notice;
  return structuredClone(safe);
}
function unwrap<T>(value: T & { error?: string }): T {
  if (value.error) throw new Error(value.error);
  return value;
}
async function eventFor(code: string) {
  const event = await getAttendanceEvent(code);
  if (!event || event.status === "draft") throw new Error("Event was not found.");
  return event;
}
export async function registerPass(
  code: string,
  value: unknown,
  credential: unknown,
  noticeInput?: Record<string, unknown>,
): Promise<PassReceipt> {
  const event = await registrationEvent(code);
  if (typeof credential !== "string" || !/^[A-Za-z0-9_-]{43,86}$/.test(credential))
    throw new Error(
      "This browser could not verify your pass request. If you already registered, open the link in the browser you used before. Otherwise, ask an officer at the attendance desk.",
    );
  const id = studentId(object(value).studentId);
  const roster = event.roster?.find((s) => s.studentId === id);
  if (event.roster?.length && !roster)
    throw new Error(
      "Registration could not be completed. Check your student ID and full name against your school or event records. If they are correct, bring your physical school ID to the attendance desk.",
    );
  const submitted = parseStudent(
    { ...object(value), studentId: id },
    event.roster?.length && !event.fields.includes("name")
      ? ["name", ...event.fields]
      : event.fields,
  );
  if (
    event.roster?.length &&
    (!roster?.name ||
      !submitted.name ||
      normalizedStudentName(submitted.name) !== normalizedStudentName(roster.name))
  )
    throw new Error(
      "Registration could not be completed. Check your student ID and full name against your school or event records. If they are correct, bring your physical school ID to the attendance desk.",
    );
  const student = roster ? parseStudent({ ...submitted, ...roster }, event.fields) : submitted;
  const recoveryHash = digest(credential);
  const registrationId = randomUUID();
  const candidate: StoredRegistration = {
    id: registrationId,
    eventId: event.id,
    student,
    recoveryHash,
    version: 1,
    passHash: digest(tokenFor(event, registrationId, 1, credential)),
    createdAt: new Date().toISOString(),
    ...(noticeInput
      ? { noticeEvidence: submittedNoticeEvidence(event.privacyNotice, noticeInput) }
      : {}),
  };
  const db = database();
  let registration: StoredRegistration;
  if (db) {
    registration = unwrap(
      await db<StoredRegistration & { error?: string }>("rpc/register_event_pass", "POST", {
        p_code: code,
        p_revision: event.revision,
        p_registration: candidate,
      }),
    );
  } else {
    // No await across uniqueness, credential binding, window check and insert.
    const current = memory.events.get(event.id);
    if (!current) throw new Error("Event was not found.");
    const previous = [...local.registrations.values()].find(
      (r) => r.eventId === event.id && r.student.studentId === id,
    );
    if (previous) {
      if (previous.recoveryHash !== recoveryHash) throw new Error(ALREADY_REGISTERED);
      registration = previous;
    } else {
      const now = Date.now();
      if (
        current.status !== "open" ||
        now >= Date.parse(current.registrationClosesAt ?? current.sessions[0]!.closesAt)
      )
        throw new Error("Registration is closed.");
      if (now < Date.parse(current.registrationOpensAt ?? current.sessions[0]!.opensAt))
        throw new Error(
          "Registration is not yet open. Check the registration dates shown above, or ask an officer at the attendance desk.",
        );
      local.registrations.set(candidate.id, candidate);
      registration = candidate;
    }
  }
  return {
    token: tokenFor(event, registration.id, registration.version, credential),
    student: maskedSubmittedStudent(submitted),
    registrationId: registration.id,
  };
}
export async function listRegistrations(eventId: string): Promise<Registration[]> {
  const db = database();
  if (!db)
    return [...local.registrations.values()]
      .filter((r) => r.eventId === eventId)
      .map(safeRegistration);
  const result: Registration[] = [];
  for (let offset = 0; ; offset += 500) {
    const page = await db<Registration[]>(
      `event_attendance_registrations?event_id=eq.${eventId}&select=id,eventId:event_id,student,passHash:pass_hash,version,createdAt:created_at&order=id&limit=500&offset=${offset}`,
    );
    result.push(...page);
    if (page.length < 500) return result;
  }
}
export async function reissuePass(
  code: string,
  registrationId: string,
  actor: string,
  reason: string,
): Promise<PassReceipt> {
  if (!actor || typeof reason !== "string" || reason.trim().length < 3)
    throw new Error("Give a reissue reason of at least 3 characters.");
  const event = await eventFor(code);
  const registration = (await listRegistrations(event.id)).find((r) => r.id === registrationId);
  if (!registration) throw new Error("Registration was not found.");
  const version = registration.version + 1;
  const token = `FTE1:${randomBytes(32).toString("base64url")}`;
  const db = database();
  if (db)
    unwrap(
      await db<{ error?: string }>("rpc/reissue_event_pass", "POST", {
        p_event_id: event.id,
        p_id: registrationId,
        p_version: registration.version,
        p_hash: digest(token),
        p_actor: actor,
        p_reason: reason,
      }),
    );
  else {
    const current = local.registrations.get(registrationId)!;
    if (current.version !== registration.version)
      throw new Error("Pass changed. Reload before reissuing.");
    current.version = version;
    current.passHash = digest(token);
    current.recoveryHash = digest(randomBytes(32).toString("base64url"));
    memory.audit.push({
      eventId: event.id,
      actor,
      reason,
      action: "reissue",
      record: {
        id: registration.id,
        eventId: event.id,
        sessionId: "",
        student: registration.student,
        checkedAt: new Date().toISOString(),
        source: "manual",
      },
    });
  }
  return { token, student: registration.student, registrationId };
}
export async function scanPass(
  code: string,
  sessionId: string,
  attemptId: string,
  actor: string,
  selection: { token?: unknown; registrationId?: string; offline?: OfflineAttempt },
): Promise<ScanResult> {
  uuid(sessionId);
  uuid(attemptId);
  if (!actor) throw new Error("Administrator access is required.");
  const token = selection.token;
  if (token !== undefined && (typeof token !== "string" || !passPattern.test(token)))
    throw new Error("Not registered / revoked / wrong event.");
  const passHash = typeof token === "string" ? digest(token) : selection.offline?.passHash;
  const db = database();
  if (db)
    return unwrap(
      await db<ScanResult & { error?: string }>("rpc/scan_event_pass", "POST", {
        p_code: code,
        p_session_id: sessionId,
        p_attempt_id: attemptId,
        p_actor: actor,
        p_hash: passHash ?? null,
        p_registration_id: selection.registrationId ?? selection.offline?.registrationId ?? null,
        p_offline: selection.offline ?? null,
      }),
    );
  const loaded = await eventFor(code);
  // Re-read after the last await: an edit may have replaced the session meanwhile.
  // Validation, attempt binding and insertion below form one synchronous block.
  const event = memory.events.get(loaded.id);
  if (!event) throw new Error("Event was not found.");
  const registration = [...local.registrations.values()].find((r) =>
    passHash ? r.passHash === passHash : r.id === selection.registrationId,
  );
  if (
    !registration ||
    registration.eventId !== event.id ||
    (selection.offline && registration.id !== selection.offline.registrationId)
  )
    throw new Error("Not registered / revoked / wrong event.");
  const binding = `${actor}:${event.id}:${sessionId}:${registration.id}`;
  const previousAttempt = local.attempts.get(attemptId);
  if (previousAttempt) {
    if (previousAttempt.binding !== binding)
      throw new Error("Attempt identifier was already used.");
    if (!memory.records.has(previousAttempt.result.record.id))
      throw new Error("Scan was undone. Rescan with a new attempt.");
    if (selection.offline && !previousAttempt.provisionalCapturedAt) {
      previousAttempt.provisionalCapturedAt = selection.offline.capturedAt;
      previousAttempt.provisionalPreparedAt = selection.offline.preparedAt;
    }
    return structuredClone(previousAttempt.result);
  }
  const session = event.sessions.find((s) => s.id === sessionId);
  const captured = selection.offline ? Date.parse(selection.offline.capturedAt) : Date.now();
  if (selection.offline && (!session || !sessionOpen(event, session, Date.now())))
    throw new Error("Offline capture time needs review: session is now closed.");
  if (!session || !sessionOpen(event, session, captured))
    throw new Error("Check-in is outside the session window or closed.");
  if (
    selection.offline &&
    (!Number.isFinite(captured) ||
      captured > Date.now() + 30_000 ||
      captured < Date.parse(selection.offline.preparedAt) - 30_000)
  )
    throw new Error("Offline capture time needs review.");
  const previous = [...memory.records.values()].find(
    (r) =>
      r.eventId === event.id &&
      r.sessionId === sessionId &&
      r.student.studentId === registration.student.studentId,
  );
  const record: AttendanceRecord = previous ?? {
    id: randomUUID(),
    eventId: event.id,
    sessionId,
    student: structuredClone(registration.student),
    checkedAt: new Date().toISOString(),
    source: selection.offline?.source ?? (selection.registrationId ? "typed" : "scan"),
    registrationId: registration.id,
    actor,
  };
  if (!previous) memory.records.set(record.id, record);
  const result = { record, duplicate: Boolean(previous) };
  local.attempts.set(attemptId, {
    binding,
    result: structuredClone(result),
    receivedAt: new Date().toISOString(),
    provisionalCapturedAt: selection.offline?.capturedAt,
    provisionalPreparedAt: selection.offline?.preparedAt,
  });
  return structuredClone(result);
}
export async function reconcileAttempt(
  code: string,
  attempt: OfflineAttempt,
  actor: string,
  reason: string,
) {
  if (!actor || reason.trim().length < 3)
    throw new Error("Give a reconciliation reason of at least 3 characters.");
  const event = await eventFor(code);
  if (
    attempt.eventId !== event.id ||
    !event.sessions.some((s) => s.id === attempt.sessionId) ||
    !Number.isFinite(Date.parse(attempt.capturedAt)) ||
    !Number.isFinite(Date.parse(attempt.preparedAt))
  )
    throw new Error("Invalid reconciliation evidence.");
  const db = database();
  if (db)
    return unwrap(
      await db<{ ok: boolean; error?: string }>("rpc/reconcile_event_attendance_attempt", "POST", {
        p_code: code,
        p_actor: actor,
        p_attempt: attempt,
        p_reason: reason,
      }),
    );
  const registration = local.registrations.get(attempt.registrationId);
  if (!registration || registration.eventId !== event.id)
    throw new Error("Registration was not found.");
  // Retry after a lost response cannot append a second decision for this actor/attempt.
  if (
    !memory.audit.some(
      (a) => a.action === "reconcile" && a.actor === actor && a.record.id === attempt.attemptId,
    )
  )
    memory.audit.push({
      eventId: event.id,
      actor,
      reason,
      action: "reconcile",
      evidence: structuredClone(attempt),
      record: {
        id: attempt.attemptId,
        eventId: event.id,
        sessionId: attempt.sessionId,
        student: registration.student,
        checkedAt: new Date().toISOString(),
        source: "manual",
      },
    });
  return { ok: true };
}
export async function undoScan(code: string, recordId: string, actor: string) {
  const db = database();
  if (db)
    return unwrap(
      await db<{ error?: string }>("rpc/undo_event_pass_scan", "POST", {
        p_code: code,
        p_record_id: recordId,
        p_actor: actor,
      }),
    );
  const event = await eventFor(code);
  const record = memory.records.get(recordId);
  if (
    !record ||
    record.eventId !== event.id ||
    record.actor !== actor ||
    Date.now() - Date.parse(record.checkedAt) > 10_000
  )
    throw new Error("Undo window has expired. Use a reasoned manual correction.");
  await removeAttendance(code, recordId, actor, "Officer undo within 10 seconds");
  return { ok: true };
}
export async function prepareOffline(
  code: string,
  actor: string,
  deviceId = digest(actor),
): Promise<OfflineSnapshot> {
  const loaded = await eventFor(code);
  await markPreparedDevice(loaded.id, actor, deviceId, true);
  // Mark first, then reload: a session edit may have won before device admission.
  // Once marked, removal is blocked until this device is reconciled and cleared.
  const event = await eventFor(code);
  return {
    deviceId,
    code,
    eventId: event.id,
    title: event.title,
    actor: digest(actor),
    revision: event.revision,
    expiresAt: new Date(
      Math.max(...event.sessions.map((s) => Date.parse(s.closesAt))) + 24 * 3600_000,
    ).toISOString(),
    preparedAt: new Date().toISOString(),
    sessions: event.sessions,
    registrations: await listRegistrations(event.id),
    recordedKeys: (await listAttendanceRecords(event.id)).map(
      (r) => `${r.sessionId}:${r.student.studentId}`,
    ),
  };
}
// A prepared device remains uncertain until explicitly reconciled and cleared.
// An offline device cannot report new queue items, so a zero heartbeat is insufficient.
const devices = globalThis as typeof globalThis & {
  __ftePreparedDevices?: Map<string, PreparedDevice>;
};
const preparedDevices = (devices.__ftePreparedDevices ??= new Map());
export function captureSandboxAttendancePasses(
  capture: import("@/server/admin/sandbox-trash").SandboxTrashCapture,
) {
  capture.map("event_attendance_registrations", local.registrations);
  capture.map("event_attendance_attempts", local.attempts);
  capture.map("event_attendance_prepared_devices", preparedDevices);
}

export function deleteSandboxAttendancePasses(eventId: string) {
  for (const [id, registration] of local.registrations)
    if (registration.eventId === eventId) local.registrations.delete(id);
  for (const [id, attempt] of local.attempts)
    if (attempt.result.record.eventId === eventId) local.attempts.delete(id);
  for (const [key, device] of preparedDevices)
    if (device.eventId === eventId) preparedDevices.delete(key);
}

export function hasPreparedDevices(eventId: string) {
  return [...preparedDevices.values()].some((d) => d.eventId === eventId);
}
export async function markPreparedDevice(
  eventId: string,
  actor: string,
  deviceId: string,
  prepared: boolean,
) {
  const db = database();
  if (db) {
    const path = "event_attendance_prepared_devices";
    if (prepared) {
      await db("rpc/prepare_event_attendance_device", "POST", {
        p_event_id: eventId,
        p_actor: actor,
        p_device_id: deviceId,
      });
    } else
      await db(
        `${path}?event_id=eq.${eventId}&actor=eq.${encodeURIComponent(actor)}&device_id=eq.${encodeURIComponent(deviceId)}`,
        "DELETE",
      );
    return;
  }
  const key = `${eventId}:${actor}:${deviceId}`;
  if (prepared) {
    if (!memory.events.has(eventId)) throw new Error("Event was not found.");
    preparedDevices.set(key, { eventId, actor, deviceId, preparedAt: new Date().toISOString() });
  } else preparedDevices.delete(key);
}
export async function preparedDeviceCount(eventId: string) {
  const db = database();
  if (db)
    return (
      await db<{ device_id: string }[]>(
        `event_attendance_prepared_devices?event_id=eq.${eventId}&select=device_id`,
      )
    ).length;
  return [...preparedDevices.values()].filter((d) => d.eventId === eventId).length;
}
export async function listPreparedDevices(eventId: string): Promise<PreparedDevice[]> {
  const db = database();
  if (db) {
    const devices: PreparedDevice[] = [];
    for (let offset = 0; ; offset += 500) {
      const page = await db<PreparedDevice[]>(
        `event_attendance_prepared_devices?event_id=eq.${eventId}&select=eventId:event_id,actor,deviceId:device_id,preparedAt:prepared_at&order=actor,device_id&limit=500&offset=${offset}`,
      );
      devices.push(...page);
      if (page.length < 500) return devices;
    }
  }
  return structuredClone([...preparedDevices.values()].filter((d) => d.eventId === eventId));
}
export async function releasePreparedDevice(
  code: string,
  deviceActor: string,
  deviceId: string,
  actor: string,
  reason: string,
) {
  if (!actor || reason.trim().length < 3)
    throw new Error("Give a device retirement reason of at least 3 characters.");
  const event = await getAttendanceEvent(code);
  if (!event) throw new Error("Event was not found.");
  const db = database();
  if (db)
    return unwrap(
      await db<{ ok: boolean; error?: string }>("rpc/release_event_attendance_device", "POST", {
        p_event_id: event.id,
        p_device_actor: deviceActor,
        p_device_id: deviceId,
        p_actor: actor,
        p_reason: reason,
      }),
    );
  const key = `${event.id}:${deviceActor}:${deviceId}`;
  const device = preparedDevices.get(key);
  if (!device) throw new Error("Prepared device was not found. Reload the device list.");
  memory.audit.push({
    eventId: event.id,
    actor,
    reason,
    action: "device-release",
    evidence: structuredClone(device),
  });
  preparedDevices.delete(key);
  return { ok: true };
}
export async function syncAttempts(
  code: string,
  attempts: OfflineAttempt[],
  actor: string,
): Promise<SyncAck[]> {
  if (attempts.length > 50) throw new Error("Sync at most 50 attempts at a time.");
  const acks: SyncAck[] = [];
  const event = await eventFor(code);
  const db = database();
  if (db) {
    const valid: OfflineAttempt[] = [];
    const invalid = new Map<string, SyncAck>();
    for (const a of attempts) {
      if (
        a.eventId !== event.id ||
        !/^[a-f0-9]{64}$/.test(a.passHash) ||
        !Number.isFinite(Date.parse(a.preparedAt)) ||
        !Number.isFinite(Date.parse(a.capturedAt))
      )
        invalid.set(a.attemptId, {
          attemptId: a.attemptId,
          status: "rejected",
          message: "Invalid offline attempt or wrong event.",
        });
      else valid.push(a);
    }
    const result = valid.length
      ? unwrap(
          await db<{ acks: SyncAck[]; error?: string }>(
            "rpc/sync_event_attendance_attempts",
            "POST",
            { p_code: code, p_actor: actor, p_attempts: valid },
          ),
        ).acks
      : [];
    const byId = new Map(result.map((a) => [a.attemptId, a]));
    return attempts.map(
      (a) =>
        invalid.get(a.attemptId) ??
        byId.get(a.attemptId) ?? {
          attemptId: a.attemptId,
          status: "needs review",
          message: "Sync acknowledgement missing. Evidence retained.",
        },
    );
  }
  for (const attempt of attempts) {
    try {
      if (
        !/^[a-f0-9]{64}$/.test(attempt.passHash) ||
        !Number.isFinite(Date.parse(attempt.preparedAt))
      )
        throw new Error("Invalid offline attempt.");
      if (event.id !== attempt.eventId) throw new Error("Wrong event.");
      const result = await scanPass(code, attempt.sessionId, attempt.attemptId, actor, {
        offline: attempt,
      });
      acks.push({
        attemptId: attempt.attemptId,
        status: result.duplicate ? "already recorded" : "accepted",
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Sync failed.";
      if (message === "Attendance storage is unavailable.") throw error;
      acks.push({
        attemptId: attempt.attemptId,
        status: /window|closed|review/.test(message) ? "needs review" : "rejected",
        message,
      });
    }
  }
  return acks;
}
export async function attendanceCounts(code: string) {
  const db = database();
  if (db)
    return unwrap(
      await db<{ counts: Record<string, number>; error?: string }>(
        "rpc/count_event_attendance",
        "POST",
        { p_code: code },
      ),
    );
  const event = await eventFor(code);
  const records = await listAttendanceRecords(event.id);
  return {
    counts: Object.fromEntries(
      event.sessions.map((s) => [s.id, records.filter((r) => r.sessionId === s.id).length]),
    ),
  };
}

export type MyAttendanceSession = {
  id: string;
  title: string;
  opensAt: string;
  closesAt: string;
  state: "recorded" | "not-scanned" | "not-started";
  checkedAt?: string;
};
const PASS_NOT_FOUND =
  "We couldn't find this pass. It may have been replaced. Ask an officer at the desk.";
/**
 * Student self-check of recorded sessions. The pass token is the bearer proof already held
 * in this browser; only this pass holder's own sessions are returned.
 */
export async function myAttendance(
  code: string,
  token: unknown,
): Promise<{ sessions: MyAttendanceSession[]; checkedAt: string }> {
  if (typeof token !== "string" || !passPattern.test(token)) throw new Error(PASS_NOT_FOUND);
  const event = await eventFor(code);
  const passHash = digest(token);
  const db = database();
  let student: string | undefined;
  let records: AttendanceRecord[] = [];
  if (db) {
    const rows = await db<{ student: { studentId: string } }[]>(
      `event_attendance_registrations?event_id=eq.${event.id}&pass_hash=eq.${passHash}&select=student&limit=1`,
    );
    student = rows[0]?.student.studentId;
    if (student)
      records = (
        await db<{ session_id: string; checked_at: string }[]>(
          `event_attendance_records?event_id=eq.${event.id}&student_id=eq.${encodeURIComponent(student)}&select=session_id,checked_at`,
        )
      ).map((r) => ({ sessionId: r.session_id, checkedAt: r.checked_at }) as AttendanceRecord);
  } else {
    const registration = [...local.registrations.values()].find(
      (r) => r.eventId === event.id && r.passHash === passHash,
    );
    student = registration?.student.studentId;
    records = [...memory.records.values()].filter(
      (r) => r.eventId === event.id && r.student.studentId === student,
    );
  }
  if (!student) throw new Error(PASS_NOT_FOUND);
  const now = Date.now();
  return {
    checkedAt: new Date(now).toISOString(),
    sessions: event.sessions.map((s) => {
      const record = records.find((r) => r.sessionId === s.id);
      return {
        id: s.id,
        title: s.title,
        opensAt: s.opensAt,
        closesAt: s.closesAt,
        state: record ? "recorded" : now < Date.parse(s.opensAt) ? "not-started" : "not-scanned",
        ...(record ? { checkedAt: record.checkedAt } : {}),
      };
    }),
  };
}
