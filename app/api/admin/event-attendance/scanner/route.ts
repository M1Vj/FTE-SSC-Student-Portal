import { readBoundedJson } from "@/lib/auth/api-input";
import { object, text, uuid, walkinReason } from "@/domain/event-attendance";
import type { OfflineAttempt } from "@/domain/event-pass";
import { requireAdminSection } from "@/server/admin/permissions";
import {
  assertMatchingScannerAdmission,
  scannerActor,
} from "@/server/event-attendance/scanner-guard";
import {
  attendanceCounts,
  listRegistrations,
  prepareOffline,
  reissuePass,
  scanPass,
  syncAttempts,
  undoScan,
  markPreparedDevice,
  reconcileAttempt,
} from "@/server/event-attendance/passes";
import { getAttendanceEvent, recordAttendance } from "@/server/event-attendance/store";
const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: Request) {
  const access = await requireAdminSection("event-attendance");
  if (request.headers.get("x-admin-admission") !== null) {
    try {
      assertMatchingScannerAdmission(request, access);
    } catch {
      return Response.json({ error: "Session revoked." }, { status: 403, headers });
    }
  }
  try {
    const url = new URL(request.url);
    if (url.searchParams.has("prepare"))
      return Response.json(
        { error: "Reload the scanner to prepare offline." },
        { status: 400, headers },
      );
    const code = text(url.searchParams.get("code"), "Event code", 32);
    if (url.searchParams.has("counts"))
      return Response.json(await attendanceCounts(code), { headers });
    const event = await getAttendanceEvent(code);
    if (!event) throw new Error("Event was not found.");
    const registrations = await listRegistrations(event.id);
    const query = (url.searchParams.get("q") ?? "").toLowerCase().slice(0, 120);
    const page = Math.max(0, Number(url.searchParams.get("page")) || 0);
    const matches = registrations.filter((r) =>
      Object.values(r.student).join(" ").toLowerCase().includes(query),
    );
    return Response.json(
      { registrations: matches.slice(page * 100, page * 100 + 100), total: matches.length },
      { headers },
    );
  } catch {
    return Response.json({ error: "Attendance data is unavailable." }, { status: 503, headers });
  }
}
export async function POST(request: Request) {
  let actor: string;
  try {
    actor = await scannerActor(request);
  } catch (error) {
    const limited = error instanceof Error && error.message.startsWith("Too many scans");
    const revoked = error instanceof Error && error.message === "Session revoked.";
    return Response.json(
      {
        error: limited
          ? "Too many scans. Wait a moment."
          : revoked
            ? "Session revoked."
            : "Authorized officer session and same-origin request required.",
      },
      { status: limited ? 429 : 403, headers },
    );
  }
  try {
    const input = object(await readBoundedJson(request, 128_000));
    const code = text(input.code, "Event code", 32);
    if (input.action === "prepare") {
      // HTML forms cannot send application/json. The mutation guard also requires the serving origin.
      const mediaType = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
      if (mediaType !== "application/json")
        return Response.json({ error: "JSON content type required." }, { status: 415, headers });
      if (input.deviceId == null) throw new Error("A device ID is required to prepare offline.");
      const deviceId = uuid(input.deviceId);
      try {
        return Response.json(await prepareOffline(code, actor, deviceId), { headers });
      } catch {
        // prepareOffline can fail after markPreparedDevice admits the device (or on storage,
        // fetch, or parse errors). Return 503 with a sanitized message so the scanner runs
        // retired-device compensation without leaking raw error text.
        return Response.json(
          { error: "Attendance data is unavailable." },
          { status: 503, headers },
        );
      }
    }
    if (input.action === "reconcile") {
      const a = object(input.attempt);
      const attempt: OfflineAttempt = {
        attemptId: uuid(a.attemptId),
        eventId: uuid(a.eventId),
        sessionId: uuid(a.sessionId),
        registrationId: uuid(a.registrationId),
        passHash: text(a.passHash, "Pass hash", 64),
        capturedAt: text(a.capturedAt, "Capture time", 35),
        preparedAt: text(a.preparedAt, "Preparation time", 35),
        source: a.source === "typed" ? "typed" : "scan",
      };
      return Response.json(
        await reconcileAttempt(code, attempt, actor, text(input.reason, "Reason", 500)),
        { headers },
      );
    }
    if (input.action === "clear-device") {
      const event = await getAttendanceEvent(code);
      if (!event) throw new Error("Event was not found.");
      await markPreparedDevice(event.id, actor, uuid(input.deviceId), false);
      return Response.json({ ok: true }, { headers });
    }
    if (input.action === "undo")
      return Response.json(await undoScan(code, uuid(input.recordId), actor), { headers });
    if (input.action === "reissue")
      return Response.json(
        await reissuePass(
          code,
          uuid(input.registrationId),
          actor,
          text(input.reason, "Reason", 500),
        ),
        { headers },
      );
    if (input.action === "sync") {
      if (!Array.isArray(input.attempts) || input.attempts.length > 50)
        throw new Error("Sync at most 50 attempts at a time.");
      const attempts = input.attempts.map((raw) => {
        const a = object(raw);
        return {
          attemptId: uuid(a.attemptId),
          eventId: uuid(a.eventId),
          sessionId: uuid(a.sessionId),
          registrationId: uuid(a.registrationId),
          passHash: text(a.passHash, "Pass hash", 64),
          capturedAt: text(a.capturedAt, "Capture time", 35),
          preparedAt: text(a.preparedAt, "Preparation time", 35),
          source: a.source === "typed" ? "typed" : "scan",
        } satisfies OfflineAttempt;
      });
      return Response.json({ acks: await syncAttempts(code, attempts, actor) }, { headers });
    }
    if (input.action === "walkin") {
      // Help-desk walk-in: the session must be open, the roster still applies, and the
      // officer confirms the physical school ID. Stored as source "walkin" (lower assurance).
      const reason = walkinReason(input.reasonKind, input.reasonDetail, input.idChecked);
      const result = await recordAttendance(code, uuid(input.sessionId), input.student, "walkin", {
        actor,
        reason,
      });
      return Response.json(result, { headers });
    }
    if (input.action !== "scan") throw new Error("Unknown scanner action.");
    if ((input.token === undefined) === (input.registrationId === undefined))
      throw new Error("Choose one pass or registration.");
    return Response.json(
      await scanPass(code, uuid(input.sessionId), uuid(input.attemptId), actor, {
        ...(input.token === undefined
          ? { registrationId: uuid(input.registrationId) }
          : { token: input.token }),
      }),
      { headers },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Scan failed.";
    return Response.json(
      { error: message === "invalid_payload" ? "Invalid input." : message },
      { status: message === "Attendance storage is unavailable." ? 503 : 400, headers },
    );
  }
}
