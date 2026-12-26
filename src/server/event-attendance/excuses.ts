import "server-only";
import { submittedNoticeEvidence } from "./notice-submission";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import {
  maskedSubmittedStudent,
  normalizedStudentName,
  parseStudent,
  studentId,
  uuid,
  type AttendanceEvent,
} from "@/domain/event-attendance";
import {
  attachmentExpired,
  canAppealExcuse,
  excuseDeadline,
  excuseHistory,
  excusePrivacyNotice,
  publicExcuseDecisions,
  type EventExcuse,
} from "@/domain/event-excuses";
import type { AdminTerm } from "@/domain/terms";
import { database, getAttendanceEvent, memory } from "./store";
import {
  compressExcuseFile,
  deleteExcuseFile,
  getExcuseFile,
  parseExcuseFile,
  purgeExcuseFile,
  putExcuseFile,
  removeSandboxExcuseFile,
  resumeExcuseFilePurge,
} from "./excuse-attachments";

export const EXCUSE_DESK = "Excuse could not be completed. Ask an officer at the desk.";
export const EXCUSE_LOOKUP =
  "Excuse was not found. Check the reference and student ID or ask an officer.";
type ExcuseAudit = {
  eventId: string;
  actor: string;
  action: string;
  reason: string;
  snapshot: EventExcuse;
  at: string;
};
const state = globalThis as typeof globalThis & {
  __fteExcuses?: { entries: Map<string, EventExcuse>; audit: ExcuseAudit[] };
};
export const excuseMemory: { entries: Map<string, EventExcuse>; audit: ExcuseAudit[] } =
  (state.__fteExcuses ??= { entries: new Map<string, EventExcuse>(), audit: [] });
function unwrap<T>(result: T & { error?: string }): T {
  if (result.error) throw new Error(result.error);
  return result;
}
function reference(value: unknown) {
  if (typeof value !== "string" || !/^FTEEX1:[A-Za-z0-9_-]{43}$/.test(value))
    throw new Error(EXCUSE_LOOKUP);
  return value;
}
// The browser retains only random proof. No receipt can be recovered from a
// student ID, a duplicate session or another event's proof alone.
function attemptReference(proof: unknown, eventId: string, student: string) {
  if (typeof proof !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(proof))
    throw new Error(EXCUSE_LOOKUP);
  const digest = createHmac("sha256", proof)
    .update(`excuse-attempt:v1:${eventId}:${student}`)
    .digest("base64url");
  return `FTEEX1:${digest}`;
}
function explanation(value: unknown, label: string): string {
  if (
    typeof value !== "string" ||
    value.length > 4000 ||
    Array.from(value).some((c) => c.charCodeAt(0) < 32 && c !== "\r" && c !== "\n")
  )
    throw new Error(`${label} is invalid.`);
  const result = value.trim();
  if (!result) throw new Error(`${label} is required.`);
  return result;
}
async function eventFor(code: string, publicAccess = false) {
  const event = await getAttendanceEvent(code);
  if (!event || (publicAccess && event.status === "draft")) throw new Error("Event was not found.");
  return event;
}
function validateSubmission(event: AttendanceEvent, input: Record<string, unknown>, now: number) {
  if (now > Date.parse(excuseDeadline(event)))
    throw new Error("The excuse submission deadline has passed. Ask an officer at the desk.");
  const student = parseStudent(input.student, ["name"]);
  const roster = event.roster.find((s) => s.studentId === student.studentId);
  if (
    event.roster.length &&
    (!roster?.name || normalizedStudentName(roster.name) !== normalizedStudentName(student.name!))
  )
    throw new Error(EXCUSE_DESK);
  if (!Array.isArray(input.sessionIds) || !input.sessionIds.length || input.sessionIds.length > 16)
    throw new Error("Choose one or more event sessions.");
  const sessionIds = input.sessionIds.map(uuid);
  if (
    new Set(sessionIds).size !== sessionIds.length ||
    sessionIds.some((id) => !event.sessions.some((s) => s.id === id))
  )
    throw new Error("Choose valid event sessions.");
  const reason = explanation(input.reason, "Excuse reason");
  if (input.attachmentRetentionDays !== (event.attachmentRetentionDays ?? 30))
    throw new Error("The excuse notice changed. Reload before submitting.");
  const evidence = {
    ...submittedNoticeEvidence(event.privacyNotice, input),
    excuseNotice: excusePrivacyNotice(event.attachmentRetentionDays),
    attachmentRetentionDays: event.attachmentRetentionDays ?? 30,
  };
  return { student: roster ?? student, sessionIds, reason, noticeEvidence: evidence };
}
function publicReceipt(excuse: EventExcuse) {
  return {
    reference: excuse.reference,
    status: excuse.status,
    student: maskedSubmittedStudent({ studentId: excuse.student.studentId }),
    sessionIds: excuse.sessionIds,
    canAppeal: canAppealExcuse(excuse),
    decisions: publicExcuseDecisions(excuse),
  };
}
function confirmedSubmission(candidate: EventExcuse, stored: EventExcuse) {
  if (
    stored.id !== candidate.id ||
    stored.eventId !== candidate.eventId ||
    stored.reference !== candidate.reference ||
    stored.student.studentId !== candidate.student.studentId
  )
    throw new Error(EXCUSE_LOOKUP);
  return publicReceipt(stored);
}
export async function submitExcuse(code: string, input: Record<string, unknown>) {
  const loaded = await eventFor(code, true);
  const validated = validateSubmission(loaded, input, Date.now());
  const parsed = parseExcuseFile(input.attachment);
  const file = parsed ? await compressExcuseFile(parsed) : undefined;
  const id = randomUUID();
  const candidate: EventExcuse = {
    ...validated,
    id,
    eventId: loaded.id,
    reference:
      input.attempt === undefined
        ? `FTEEX1:${randomBytes(32).toString("base64url")}`
        : attemptReference(input.attempt, loaded.id, validated.student.studentId),
    status: "Submitted",
    createdAt: new Date().toISOString(),
    revision: 1,
    ...(file
      ? {
          attachment: {
            key: `${loaded.id}/${id}`,
            contentType: file.contentType,
            size: file.bytes.length,
          },
        }
      : {}),
  };
  if (file) await putExcuseFile(candidate.attachment!, file.bytes);
  let refused = false;
  try {
    const db = database();
    if (db) {
      const result = await db<EventExcuse & { error?: string }>("rpc/mutate_event_excuse", "POST", {
        p_code: code,
        p_action: "submit",
        p_payload: candidate,
        p_actor: null,
      });
      refused = !!result.error;
      return confirmedSubmission(candidate, unwrap(result));
    }
    // Validate again after storage awaits; the check and insert are synchronous.
    const current = memory.events.get(loaded.id)!;
    if (!current || current.status === "draft") throw new Error("Event was not found.");
    Object.assign(candidate, validateSubmission(current, input, Date.now()));
    if (
      [...excuseMemory.entries.values()].some(
        (e) =>
          e.eventId === current.id &&
          e.student.studentId === candidate.student.studentId &&
          (e.reference === candidate.reference ||
            e.sessionIds.some((s) => candidate.sessionIds.includes(s))),
      )
    )
      throw new Error(
        "An excuse already covers a selected session. Use its reference or ask an officer.",
      );
    excuseMemory.entries.set(candidate.id, structuredClone(candidate));
    return publicReceipt(candidate);
  } catch (error) {
    const db = database();
    if (db) {
      // A lost RPC response may have committed, with or without evidence.
      // Recover only this candidate; never adopt another submission's reference.
      try {
        const saved = await db<{ data: EventExcuse }[]>(
          `event_attendance_excuses?id=eq.${candidate.id}&select=data`,
        );
        if (saved[0]) return confirmedSubmission(candidate, saved[0].data);
        // A transport failure can race a still-running transaction. Absence
        // alone is insufficient to delete an upload that may be committed.
        if (!refused && (candidate.attachment || input.attempt !== undefined))
          throw new Error(EXCUSE_LOOKUP);
      } catch {
        throw new Error(
          candidate.attachment
            ? "Attendance storage is unavailable. Submission and attachment require officer review before retrying."
            : "Attendance storage is unavailable. Submission requires officer review before retrying.",
        );
      }
    }
    if (candidate.attachment) {
      // A failed cleanup must be visible to operations, without source identities.
      try {
        await deleteExcuseFile(candidate.attachment);
      } catch {
        throw new Error(
          "Attendance storage is unavailable. Attachment cleanup requires officer review.",
        );
      }
    }
    throw error;
  }
}
export async function lookupExcuse(code: string, ref: unknown, id: unknown) {
  const student = studentId(id);
  const event = await eventFor(code, true);
  const prefix = "FTEATTEMPT1:";
  const recovering = typeof ref === "string" && ref.startsWith(prefix);
  const key = recovering
    ? attemptReference(ref.slice(prefix.length), event.id, student)
    : reference(ref);
  const db = database();
  function project(receipt: ReturnType<typeof publicReceipt>) {
    if (
      receipt.reference !== key ||
      receipt.student?.studentId !== maskedSubmittedStudent({ studentId: student }).studentId
    )
      throw new Error(EXCUSE_LOOKUP);
    if (!recovering) return receipt;
    // Decision reasons belong on the separate status screen.
    return {
      reference: key,
      student: { studentId: receipt.student.studentId },
      sessionIds: receipt.sessionIds,
      status: receipt.status,
      canAppeal: receipt.canAppeal,
      decisions: [],
    };
  }
  if (db) {
    const receipt = unwrap(
      await db<ReturnType<typeof publicReceipt> & { error?: string }>(
        "rpc/mutate_event_excuse",
        "POST",
        {
          p_code: code,
          p_action: "status",
          p_payload: { reference: key, studentId: student },
          p_actor: null,
        },
      ),
    );
    return project(receipt);
  }
  const e = [...excuseMemory.entries.values()].find(
    (e) =>
      e.reference === key &&
      e.student.studentId === student &&
      memory.events.get(e.eventId)?.code === code,
  );
  if (!e) throw new Error(EXCUSE_LOOKUP);
  return project(publicReceipt(e));
}
export async function appealExcuse(code: string, input: Record<string, unknown>) {
  const ref = reference(input.reference);
  const id = studentId(input.studentId);
  const statement = explanation(input.statement, "Appeal statement");
  const loaded = await eventFor(code, true);
  const db = database();
  if (db)
    return unwrap(
      await db<ReturnType<typeof publicReceipt> & { error?: string }>(
        "rpc/mutate_event_excuse",
        "POST",
        {
          p_code: code,
          p_action: "appeal",
          p_payload: { reference: ref, studentId: id, statement },
          p_actor: null,
        },
      ),
    );
  const e = [...excuseMemory.entries.values()].find(
    (e) => e.eventId === loaded.id && e.reference === ref && e.student.studentId === id,
  );
  if (!e) throw new Error(EXCUSE_LOOKUP);
  if (!canAppealExcuse(e)) throw new Error("Only one appeal of a rejected excuse is allowed.");
  e.status = "Appealed";
  e.appeal = { statement, at: new Date().toISOString() };
  e.revision++;
  excuseMemory.audit.push({
    eventId: e.eventId,
    actor: "student-reference",
    action: "excuse-appeal",
    reason: statement,
    snapshot: structuredClone(e),
    at: e.appeal.at,
  });
  return publicReceipt(e);
}
/** Behind the Event attendance grant. Only the event code leaves the store. */
export async function pendingExcuseEventCode(term: Pick<AdminTerm, "startsOn" | "endsOn">) {
  const db = database();
  let code: string;
  if (db) {
    const rows = await db<{ code: string }[]>(
      "event_attendance_events?select=code,event_attendance_excuses!inner()" +
        `&data->>date=gte.${term.startsOn}&data->>date=lte.${term.endsOn}` +
        "&event_attendance_excuses.data->>status=in.(Submitted,Appealed)" +
        "&order=data->>date.asc,id.asc&limit=1",
    );
    if (!Array.isArray(rows)) throw new Error("Attendance unavailable.");
    if (!rows.length) return null;
    code = rows[0].code;
  } else {
    const pending = new Set<string>();
    for (const entry of excuseMemory.entries.values()) {
      if (entry.status === "Submitted" || entry.status === "Appealed") pending.add(entry.eventId);
    }
    const event = [...memory.events.values()]
      .filter((e) => pending.has(e.id) && term.startsOn <= e.date && e.date <= term.endsOn)
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))[0];
    if (!event) return null;
    code = event.code;
  }
  if (typeof code !== "string" || !/^[A-Za-z0-9_-]{32}$/.test(code))
    throw new Error("Invalid attendance event code.");
  return code;
}

export async function listEventExcuses(eventId: string): Promise<EventExcuse[]> {
  const db = database();
  if (!db)
    return structuredClone([...excuseMemory.entries.values()].filter((e) => e.eventId === eventId));
  const result: EventExcuse[] = [];
  for (let offset = 0; ; offset += 500) {
    const rows = await db<{ data: EventExcuse }[]>(
      `event_attendance_excuses?event_id=eq.${uuid(eventId)}&select=data&order=id&limit=500&offset=${offset}`,
    );
    result.push(...rows.map((r) => r.data));
    if (rows.length < 500) return result;
  }
}
export async function decideExcuse(code: string, input: Record<string, unknown>, actor: string) {
  if (!actor) throw new Error("Administrator access is required.");
  const event = await eventFor(code);
  const id = uuid(input.excuseId);
  if (
    typeof input.approved !== "boolean" ||
    !Number.isSafeInteger(input.revision) ||
    Number(input.revision) < 1
  )
    throw new Error("Choose a decision and current revision.");
  const reason = explanation(input.reason, "Decision reason");
  const db = database();
  if (db)
    return unwrap(
      await db<{ excuse: EventExcuse; warning?: string; error?: string }>(
        "rpc/mutate_event_excuse",
        "POST",
        {
          p_code: code,
          p_action: "decide",
          p_payload: { id, approved: input.approved, revision: input.revision, reason },
          p_actor: actor,
        },
      ),
    );
  const e = excuseMemory.entries.get(id);
  if (!e || e.eventId !== event.id) throw new Error("Excuse was not found.");
  if (e.revision !== input.revision) throw new Error("Excuse changed. Reload before deciding.");
  const correcting = e.status !== "Submitted" && e.status !== "Appealed";
  if (correcting) {
    const { getAdminStore } = await import("@/server/admin/get-store");
    const settings = await getAdminStore().getAdminSettings();
    if (excuseMemory.entries.get(id) !== e || e.revision !== input.revision)
      throw new Error("Excuse changed. Reload before deciding.");
    if (!settings.allowCorrections) throw new Error("Corrections are turned off in Settings.");
    const length = Array.from(reason).length;
    if (length < 10 || length > 500) throw new Error("Give a reason of 10 to 500 characters.");
  }
  const appeal = e.status === "Appealed" || !!e.appealDecision;
  const decision = { actor, reason, approved: input.approved, at: new Date().toISOString() };
  const warning =
    !correcting && appeal && e.decision?.actor === actor
      ? "The original decider is resolving this appeal. Prefer another officer."
      : undefined;
  if (appeal) e.appealDecision = decision;
  else e.decision = decision;
  e.status = appeal
    ? input.approved
      ? "Appeal approved"
      : "Appeal rejected"
    : input.approved
      ? "Approved"
      : "Rejected";
  e.revision++;
  excuseMemory.audit.push({
    eventId: e.eventId,
    actor,
    action: correcting
      ? "excuse-correction"
      : appeal
        ? "excuse-appeal-decision"
        : "excuse-decision",
    reason,
    snapshot: structuredClone(e),
    at: decision.at,
  });
  return { excuse: structuredClone(e), ...(warning ? { warning } : {}) };
}
export async function readExcuseAttachment(code: string, id: string) {
  const event = await eventFor(code);
  const excuse = (await listEventExcuses(event.id)).find((e) => e.id === uuid(id));
  if (!excuse?.attachment || attachmentExpired(event, excuse))
    throw new Error("Attachment is unavailable or its retention period has ended.");
  return {
    bytes: await getExcuseFile(excuse.attachment),
    contentType: excuse.attachment.contentType,
  };
}
export async function purgeExpiredExcuseAttachments(
  code: string,
  actor: string,
  resumeOnly = false,
) {
  if (!actor.trim()) throw new Error("Administrator access is required.");
  const event = await eventFor(code);
  const db = database();
  let removed = 0;
  const excuses = await listEventExcuses(event.id);
  // The RPC detaches metadata and records its authorization atomically. A
  // later run can finish that exact deletion even if the worker died first.
  const detached = new Set(
    excuses.filter((e) => e.eventId === event.id && !e.attachment).map((e) => e.id),
  );
  if (db && detached.size) {
    for (let offset = 0; ; offset += 500) {
      const rows = await db<{ excuseId: string; eventId: string }[]>(
        `event_attendance_audit?event_id=eq.${uuid(event.id)}&action=eq.excuse-attachment-purge&select=excuseId:snapshot->>id,eventId:snapshot->>eventId&order=id&limit=500&offset=${offset}`,
      );
      for (const row of rows) {
        if (row.eventId !== event.id || !detached.delete(row.excuseId)) continue;
        if (await resumeExcuseFilePurge(`${event.id}/${uuid(row.excuseId)}`)) removed++;
      }
      if (rows.length < 500 || !detached.size) break;
    }
  }
  if (resumeOnly) return { removed };
  for (const excuse of excuses) {
    if (!excuse.attachment || !attachmentExpired(event, excuse)) continue;
    const key = `${event.id}/${uuid(excuse.id)}`;
    if (excuse.eventId !== event.id || excuse.attachment.key !== key)
      throw new Error("Attachment does not match this excuse. Ask an officer to review it.");
    if (db) {
      const result = await db<{ ok?: boolean; error?: string }>("rpc/mutate_event_excuse", "POST", {
        p_code: code,
        p_action: "purge-attachment",
        p_payload: { id: excuse.id },
        p_actor: actor,
      }).catch(() => null);
      if (result?.error) throw new Error(result.error);
      if (result?.ok !== true)
        throw new Error("Attachment removal was not confirmed. Ask an officer to review it.");
      await purgeExcuseFile(key);
    } else {
      // Recheck live state after listing. An appeal or correction may have intervened.
      const current = excuseMemory.entries.get(excuse.id);
      const currentEvent = memory.events.get(event.id);
      if (
        !currentEvent ||
        current?.eventId !== event.id ||
        current.attachment?.key !== key ||
        !attachmentExpired(currentEvent, current)
      )
        continue;
      delete current.attachment;
      current.revision++;
      excuseMemory.audit.push({
        eventId: event.id,
        actor,
        action: "excuse-attachment-purge",
        reason: "Configured attachment retention expired",
        snapshot: structuredClone(current),
        at: new Date().toISOString(),
      });
      removeSandboxExcuseFile(key);
    }
    removed++;
  }
  return { removed };
}
export async function listExcuseHistory(code: string, id: string) {
  const event = await eventFor(code);
  const excuseId = uuid(id);
  const excuse = (await listEventExcuses(event.id)).find((e) => e.id === excuseId);
  if (!excuse) throw new Error("Excuse was not found.");
  const db = database();
  const audit = db
    ? (
        await db<
          {
            actor: string;
            action: string;
            reason: string | null;
            occurred_at: string;
            status: string | null;
          }[]
        >(
          `event_attendance_audit?event_id=eq.${event.id}&snapshot->>id=eq.${excuseId}&action=like.excuse-*&select=actor,action,reason,occurred_at,status:snapshot->>status&order=occurred_at.desc&limit=200`,
        )
      ).map((row) => ({ ...row, at: row.occurred_at }))
    : excuseMemory.audit
        .filter((a) => a.eventId === event.id && a.snapshot.id === excuseId)
        .map((entry) => ({ ...entry, status: entry.snapshot.status }));
  return excuseHistory(excuse, audit);
}
