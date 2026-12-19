import "server-only";
import { clearanceStudentId } from "../../domain/clearance";
import type { AttendanceEvent, AttendanceRecord } from "../../domain/event-attendance";
import type { EventExcuse } from "../../domain/event-excuses";
import type { ClearanceSourceReaders } from "./evidence-loader";

/** Transport must be an uncached, authenticated server-only GET. Count is exact. */
export type ClearanceReadPage = { rows: unknown; total: number };
export type ClearanceReadTransport = (path: string) => Promise<ClearanceReadPage>;
type Row = Record<string, unknown>;
const unavailable = () =>
  new Error("These clearance records are unavailable. Refresh before reviewing them.");
function object(value: unknown): Row {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw unavailable();
  return value as Row;
}
function uuid(value: string) {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value))
    throw unavailable();
  return value;
}
// Match upper(btrim(text)) for ASCII only; non-ASCII needs a SQL-scoped reader.
function sqlId(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (
    typeof value !== "string" ||
    Array.from(value).some((character) => character.charCodeAt(0) > 127)
  )
    throw unavailable();
  return value.replace(/^ +| +$/g, "").toUpperCase() || null;
}
// JSONB ->> returns text for numeric/boolean/object values too. Their type is
// validated only if SQL would include that row for this student (or unknown).
function jsonId(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return sqlId(typeof value === "string" ? value : JSON.stringify(value));
}
async function allRows(read: ClearanceReadTransport, path: string, key: (r: Row) => string) {
  const result: Row[] = [],
    seen = new Set<string>();
  let expected: number | undefined;
  while (true) {
    const page = await read(`${path}&limit=500&offset=${result.length}`);
    if (
      !Array.isArray(page.rows) ||
      !Number.isSafeInteger(page.total) ||
      page.total < 0 ||
      page.total > 100000 ||
      page.rows.length > 500
    )
      throw unavailable();
    if (expected !== undefined && page.total !== expected) throw unavailable();
    expected = page.total;
    if (
      result.length + page.rows.length > expected ||
      (!page.rows.length && result.length < expected)
    )
      throw unavailable();
    for (const value of page.rows) {
      const row = object(value),
        id = key(row);
      if (!id || seen.has(id)) throw unavailable();
      seen.add(id);
      result.push(row);
    }
    if (result.length === expected) return result;
  }
}
const rowId = (row: Row) => (typeof row.id === "string" ? row.id : "");
/** Not mounted. Caller supplies a per-read authorizer bound to authenticated subject,
 * term, case and immutable mapping, before any service-role data access. */
export function createClearanceDatabaseReaders(
  read: ClearanceReadTransport,
  authorize: (kind: "payment" | "attendance", sourceId: string, studentId: string) => Promise<void>,
  /** Internal scoped-RPC aggregate, never a browser-provided count. */
  scoped?: { preparedCount?: () => Promise<number>; sqlSelected: true },
): ClearanceSourceReaders {
  return {
    async payment(sourceId, target) {
      uuid(sourceId);
      target = clearanceStudentId(target);
      await authorize("payment", sourceId, target);
      const payables = await allRows(
        read,
        `council_payables?select=id,version,config&id=eq.${sourceId}&order=id.asc`,
        rowId,
      );
      if (!payables.length) return null;
      if (payables.length !== 1 || payables[0].id !== sourceId) throw unavailable();
      const payable = payables[0],
        config = object(payable.config);
      if (
        config.id !== sourceId ||
        config.version !== payable.version ||
        !Number.isSafeInteger(payable.version) ||
        (payable.version as number) < 1
      )
        throw unavailable();
      const rows = await allRows(
        read,
        `council_payment_submissions?select=id,payable_id,student_id,payment_status,total_cents,data&payable_id=eq.${sourceId}&order=id.asc`,
        rowId,
      );
      const submissions = [];
      for (const row of rows) {
        if (row.payable_id !== sourceId) throw unavailable();
        const raw = row.data as Row | null;
        const rawIdentity = raw?.identity as Row | null;
        const flat = sqlId(row.student_id),
          embedded = jsonId(rawIdentity?.studentId);
        if (flat !== target && flat !== null && embedded !== target) {
          if (scoped) throw unavailable();
          continue;
        }
        const data = object(row.data),
          identity = object(data.identity);
        if (
          flat !== embedded ||
          data.id !== row.id ||
          data.payableId !== sourceId ||
          data.paymentStatus !== row.payment_status ||
          data.totalCents !== row.total_cents
        )
          throw unavailable();
        submissions.push({
          id: data.id as string,
          payableId: sourceId,
          identity: { studentId: identity.studentId as string },
          paymentStatus: data.paymentStatus as "verified",
          totalCents: data.totalCents as number,
          paidCents: data.paidCents as number,
        });
      }
      return { sourceId, revision: payable.version as number, complete: true, submissions };
    },
    async attendance(sourceId, target) {
      uuid(sourceId);
      target = clearanceStudentId(target);
      await authorize("attendance", sourceId, target);
      const events = await allRows(
        read,
        `event_attendance_events?select=id,code,revision,data&id=eq.${sourceId}&order=id.asc`,
        rowId,
      );
      if (!events.length) return null;
      if (events.length !== 1 || events[0].id !== sourceId) throw unavailable();
      const row = events[0],
        data = object(row.data);
      const safe = Object.fromEntries(
        [
          "title",
          "date",
          "venue",
          "description",
          "status",
          "fields",
          "requiredAttendees",
          "authorityReference",
          "excuseDeadline",
          "attachmentRetentionDays",
          "finePerAbsenceCentavos",
          "fineCapCentavos",
        ].map((key) => [key, data[key]]),
      );
      if (!Array.isArray(data.roster) || !Array.isArray(data.sessions)) throw unavailable();
      safe.roster = data.roster.map((value) => {
        const student = object(value);
        return Object.fromEntries(
          ["studentId", "program", "year"]
            .filter((key) => student[key] !== undefined)
            .map((key) => [key, student[key]]),
        );
      });
      safe.sessions = data.sessions.map((value) => {
        const session = object(value);
        return Object.fromEntries(
          ["id", "title", "opensAt", "closesAt"].map((key) => [key, session[key]]),
        );
      });
      const event = {
        ...safe,
        id: sourceId,
        code: row.code,
        revision: row.revision,
      } as AttendanceEvent;
      const rawRecords = await allRows(
        read,
        `event_attendance_records?select=id,event_id,session_id,student,checked_at,source&event_id=eq.${sourceId}&order=id.asc`,
        rowId,
      );
      const records: AttendanceRecord[] = [];
      for (const item of rawRecords) {
        if (item.event_id !== sourceId) throw unavailable();
        const student = object(item.student),
          id = jsonId(student.studentId);
        if (id !== null && id !== target) {
          if (scoped) throw unavailable();
          continue;
        }
        records.push({
          id: item.id,
          eventId: sourceId,
          sessionId: item.session_id,
          student: { studentId: student.studentId as string },
          checkedAt: item.checked_at,
          source: item.source,
        } as AttendanceRecord);
      }
      const rawExcuses = await allRows(
        read,
        `event_attendance_excuses?select=id,event_id,student_id,data&event_id=eq.${sourceId}&order=id.asc`,
        rowId,
      );
      const excuses: EventExcuse[] = [];
      for (const item of rawExcuses) {
        if (item.event_id !== sourceId) throw unavailable();
        const flat = sqlId(item.student_id);
        if (flat !== null && flat !== target) {
          if (scoped) throw unavailable();
          continue;
        }
        const excuse = object(item.data),
          student = object(excuse.student);
        if (
          sqlId(student.studentId) !== flat ||
          excuse.id !== item.id ||
          excuse.eventId !== sourceId
        )
          throw unavailable();
        // Project only fields used by attendance finality; no attachments/reasons.
        excuses.push({
          id: item.id,
          eventId: sourceId,
          student: { studentId: student.studentId as string },
          sessionIds: excuse.sessionIds,
          status: excuse.status,
        } as EventExcuse);
      }
      if (scoped?.preparedCount) {
        const count = await scoped.preparedCount();
        if (!Number.isSafeInteger(count) || count < 0 || count > 10000) throw unavailable();
        return { event, complete: true, records, excuses, preparedDevices: count };
      }
      const devices = await allRows(
        read,
        `event_attendance_prepared_devices?select=event_id,actor,device_id&event_id=eq.${sourceId}&order=actor.asc,device_id.asc`,
        (item) => {
          if (
            item.event_id !== sourceId ||
            typeof item.actor !== "string" ||
            typeof item.device_id !== "string"
          )
            throw unavailable();
          return JSON.stringify([item.actor, item.device_id]);
        },
      );
      return { event, complete: true, records, excuses, preparedDevices: devices.length };
    },
  };
}

/** Existing application credentials only; invocation is not connected to any route.
 * Never invoke before authenticating and binding the authorizer to a case/term. */
export function createLiveClearanceDatabaseReaders(
  authorize: Parameters<typeof createClearanceDatabaseReaders>[1],
): ClearanceSourceReaders {
  return createClearanceDatabaseReaders(async (path) => {
    const { getSupabaseEnv } = await import("../../lib/supabase/env");
    const { readServiceRoleKey } = await import("../../lib/supabase/service-role");
    const env = getSupabaseEnv(),
      key = readServiceRoleKey();
    if (!env || !key) throw unavailable();
    const response = await fetch(`${env.url.replace(/\/+$/, "")}/rest/v1/${path}`, {
      method: "GET",
      cache: "no-store",
      redirect: "error",
      headers: { apikey: key, Authorization: `Bearer ${key}`, Prefer: "count=exact" },
    });
    if (!response.ok) throw unavailable();
    const match = /^(?:\d+-\d+|\*)\/(\d+)$/.exec(response.headers.get("content-range") ?? "");
    if (!match) throw unavailable();
    return { rows: await response.json(), total: Number(match[1]) };
  }, authorize);
}
