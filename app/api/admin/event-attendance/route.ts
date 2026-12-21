import { readBoundedJson } from "@/lib/auth/api-input";
import { revalidateAfterAttendanceChange } from "@/server/admin/revalidate";
import {
  attendanceCsv,
  attendanceSummary,
  matchesAbsence,
  sessionCounts,
  object,
  parseAttendanceEvent,
  text,
  uuid,
} from "@/domain/event-attendance";
import {
  finesCsv,
  finesReport,
  indexApprovedExcuses,
  sessionAbsentees,
} from "@/domain/event-excuses";
import { listEventExcuses } from "@/server/event-attendance/excuses";
import { requireAdminSection } from "@/server/admin/permissions";
import { guardMutation } from "@/server/admin/guard";
import {
  adminEvent,
  getAttendanceEvent,
  listAttendanceEvents,
  listAttendanceRecords,
  recordAttendance,
  removeAttendance,
  saveAttendanceEvent,
} from "@/server/event-attendance/store";
import { sessionPin, PIN_INTERVAL } from "@/server/event-attendance/pin";
import { listPreparedDevices, releasePreparedDevice } from "@/server/event-attendance/passes";
import { preparedDeviceDisplay } from "@/server/event-attendance/prepared-device-display";
const headers = { "Cache-Control": "no-store" };
export async function GET(request: Request) {
  const access = await requireAdminSection("event-attendance");
  try {
    const url = new URL(request.url);
    const code = url.searchParams.get("code");
    if (!code) return Response.json({ events: await listAttendanceEvents() }, { headers });
    const event = await getAttendanceEvent(code);
    if (!event) return Response.json({ error: "Event was not found." }, { status: 404, headers });
    if (url.searchParams.has("pins")) {
      const now = Date.now();
      return Response.json(
        {
          serverNow: now,
          pins: event.selfCheckIn
            ? event.sessions.map((s) => ({
                sessionId: s.id,
                pin: sessionPin(event.pinSecret, s.id, now),
                expiresAt: (Math.floor(now / PIN_INTERVAL) + 1) * PIN_INTERVAL,
              }))
            : [],
        },
        { headers },
      );
    }
    const records = await listAttendanceRecords(event.id);
    const preparedDeviceList = await listPreparedDevices(event.id);
    const preparedDevices = preparedDeviceList.length;
    const excuses = await listEventExcuses(event.id);
    if (url.searchParams.get("export") === "fines")
      return new Response(finesCsv(finesReport(event, records, excuses, preparedDevices)), {
        headers: {
          ...headers,
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="event-attendance-fines.csv"',
        },
      });
    if (url.searchParams.has("rows")) {
      const sessionId = url.searchParams.get("sessionId");
      if (!event.sessions.some((s) => s.id === sessionId))
        return Response.json({ error: "Select a current session." }, { status: 400, headers });
      const summary = attendanceSummary(event, records, excuses);
      const query = (url.searchParams.get("q") ?? "").toLowerCase().slice(0, 120);
      const program = (url.searchParams.get("program") ?? "").slice(0, 120);
      const page = Math.max(0, Math.floor(Number(url.searchParams.get("page")) || 0));
      const absence = url.searchParams.get("absence") ?? "";
      const counts = sessionCounts(event, summary, records, sessionId!);
      const rows = summary.filter(
        (row) =>
          (url.searchParams.get("view") !== "absentees" ||
            matchesAbsence(
              row.sessions.find((s) => s.sessionId === sessionId)?.status ?? "",
              absence,
            )) &&
          (!program || row.student.program === program) &&
          Object.values(row.student).join(" ").toLowerCase().includes(query),
      );
      return Response.json(
        {
          rows: rows.slice(page * 100, page * 100 + 100),
          total: rows.length,
          ...counts,
          missing: counts.absent,
          preparedDevices,
          serverNow: Date.now(),
        },
        { headers },
      );
    }
    if (url.searchParams.get("export") === "csv")
      return new Response(attendanceCsv(event, records, preparedDevices, excuses), {
        headers: {
          ...headers,
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="event-attendance.csv"',
        },
      });
    const now = Date.now();
    const approved = indexApprovedExcuses(excuses);
    return Response.json(
      {
        event: adminEvent(event),
        records,
        preparedDevices,
        preparedDeviceList: await preparedDeviceDisplay(preparedDeviceList, access),
        excuses,
        summary: attendanceSummary(event, records, excuses, approved),
        absentees: Object.fromEntries(
          event.sessions.map((s) => [
            s.id,
            sessionAbsentees(event, records, excuses, s.id, approved),
          ]),
        ),
        fines: finesReport(event, records, excuses, preparedDevices),
        pins: event.sessions.map((s) => ({
          sessionId: s.id,
          pin: sessionPin(event.pinSecret, s.id, now),
          expiresAt: (Math.floor(now / PIN_INTERVAL) + 1) * PIN_INTERVAL,
        })),
        serverNow: now,
      },
      { headers },
    );
  } catch {
    return Response.json(
      { error: "Attendance data is unavailable. Retry shortly." },
      { status: 503, headers },
    );
  }
}
export async function POST(request: Request) {
  const guard = await guardMutation("admin-event-attendance");
  if (!guard.ok)
    return Response.json(
      { error: guard.error.message },
      { status: guard.error.code === "unauthorized" ? 401 : 403, headers },
    );
  try {
    const input = object(await readBoundedJson(request, 1_500_000));
    const actor = guard.data.actor;
    if (input.action === "save") {
      let previous: { code: string; revision: number } | undefined;
      if (input.code !== undefined) {
        if (!Number.isSafeInteger(input.revision) || Number(input.revision) < 1)
          throw new Error("Invalid revision.");
        previous = { code: text(input.code, "Event code", 32), revision: Number(input.revision) };
      }
      const event = await saveAttendanceEvent(parseAttendanceEvent(input.event), actor, previous);
      revalidateAfterAttendanceChange();
      return Response.json({ event }, { headers });
    }
    const code = text(input.code, "Event code", 32);
    if (input.action === "release-device") {
      await releasePreparedDevice(
        code,
        text(input.deviceActor, "Device officer", 320),
        text(input.deviceId, "Device ID", 128),
        actor,
        text(input.reason, "Reason", 500),
      );
      return Response.json({ ok: true }, { headers });
    }
    if (input.action === "remove") {
      await removeAttendance(code, uuid(input.recordId), actor, text(input.reason, "Reason", 500));
      return Response.json({ ok: true }, { headers });
    }
    if (input.action !== "kiosk" && input.action !== "manual") throw new Error("Unknown action.");
    const reason = input.action === "manual" ? text(input.reason, "Reason", 500) : undefined;
    if (reason && reason.length < 3)
      throw new Error("Give a correction reason of at least 3 characters.");
    const result = await recordAttendance(
      code,
      uuid(input.sessionId),
      input.student,
      input.action,
      { actor, reason },
    );
    return Response.json(result, { headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Attendance change failed.";
    return Response.json(
      { error: message === "invalid_payload" ? "Invalid input." : message },
      { status: message === "Attendance storage is unavailable." ? 503 : 400, headers },
    );
  }
}
