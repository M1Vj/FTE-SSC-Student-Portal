import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { attendanceNotice } from "./fixtures/attendance-privacy";
import { absenteeWarnings, parseAttendanceEvent } from "@/domain/event-attendance";
import { attachmentExpired, type EventExcuse } from "@/domain/event-excuses";
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));
vi.mock("@/server/admin/permissions", () => ({ requireAdminSection: vi.fn() }));
vi.mock("@/server/admin/guard", () => ({
  guardMutation: vi.fn(async () => ({ ok: true, data: { actor: "synthetic-officer" } })),
}));
import { GET, POST } from "../app/api/admin/event-attendance/route";
import { saveAttendanceEvent, memory } from "@/server/event-attendance/store";
import {
  markPreparedDevice,
  prepareOffline,
  registerPass,
  syncAttempts,
  reconcileAttempt,
} from "@/server/event-attendance/passes";
import {
  submitExcuse,
  listEventExcuses,
  excuseMemory,
  readExcuseAttachment,
  purgeExpiredExcuseAttachments,
} from "@/server/event-attendance/excuses";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
async function fixture() {
  const now = Date.now();
  return saveAttendanceEvent(
    parseAttendanceEvent({
      title: "Synthetic R3 event",
      date: "2026-10-24",
      venue: "",
      description: "",
      status: "open",
      fields: ["name"],
      privacyNotice: attendanceNotice,
      registrationOpensAt: new Date(now - 7200000).toISOString(),
      registrationClosesAt: new Date(now + 7200000).toISOString(),
      roster: [{ studentId: "S-01", name: "Synthetic Student" }],
      sessions: [0, 1].map((i) => ({
        id: randomUUID(),
        title: `Session ${i}`,
        opensAt: new Date(now - 3600000).toISOString(),
        closesAt: new Date(now + 3600000).toISOString(),
      })),
    }),
    "synthetic-officer",
  );
}
const post = (body: unknown) =>
  POST(
    new Request("http://localhost:3002/api/admin/event-attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

it.each([1, 365])(
  "Given a recorded 30-day notice, current retention %i cannot change access or purge",
  async (retention) => {
    const event = await fixture();
    await submitExcuse(event.code, {
      student: event.roster[0],
      sessionIds: [event.sessions[0]!.id],
      reason: "Synthetic evidence",
      noticeVersion: attendanceNotice.version,
      consent: true,
      attachmentRetentionDays: 30,
      attachment: {
        contentType: "application/pdf",
        base64: Buffer.from("%PDF-1.7\nsynthetic\n%%EOF").toString("base64"),
      },
    });
    const excuse = (await listEventExcuses(event.id))[0]!;
    await saveAttendanceEvent(
      { ...event, attachmentRetentionDays: retention },
      "synthetic-officer",
      event,
    );
    const stored = excuseMemory.entries.get(excuse.id)!;
    stored.status = "Approved";
    stored.decision = { actor: "synthetic-officer", reason: "Approved.", approved: true, at: "" };
    stored.decision.at = new Date(Date.now() - 2 * 86400000).toISOString();
    expect((await readExcuseAttachment(event.code, excuse.id)).bytes.length).toBeGreaterThan(0);
    expect(await purgeExpiredExcuseAttachments(event.code, "synthetic-officer")).toEqual({
      removed: 0,
    });
    stored.decision.at = new Date(Date.now() - 40 * 86400000).toISOString();
    await expect(readExcuseAttachment(event.code, excuse.id)).rejects.toThrow(/retention/);
    expect(await purgeExpiredExcuseAttachments(event.code, "synthetic-officer")).toEqual({
      removed: 1,
    });
    expect(stored.attachment).toBeUndefined();
  },
);

it("Given snapshot/legacy retention, expires at the exact boundary with the documented fallback", async () => {
  const event = await fixture();
  const decidedAt = "2026-01-01T00:00:00Z";
  const excuse = {
    createdAt: "2025-01-01T00:00:00Z",
    status: "Rejected",
    decision: { actor: "synthetic-officer", reason: "Rejected.", approved: false, at: decidedAt },
    noticeEvidence: { attachmentRetentionDays: 30 },
  } as EventExcuse;
  const boundary = Date.parse(decidedAt) + 30 * 86400000;
  expect(attachmentExpired({ ...event, attachmentRetentionDays: 365 }, excuse, boundary - 1)).toBe(
    false,
  );
  expect(attachmentExpired({ ...event, attachmentRetentionDays: 365 }, excuse, boundary)).toBe(
    true,
  );
  delete excuse.noticeEvidence;
  expect(attachmentExpired({ ...event, attachmentRetentionDays: 31 }, excuse, boundary)).toBe(
    false,
  );
  expect(attachmentExpired(event, excuse, boundary)).toBe(true);
});

it.each(["active", "future"])(
  "Given an early-closed event with an %s session, exports stay provisional",
  async (kind) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-24T03:00:00Z"));
    const event = await fixture();
    event.sessions = [
      {
        ...event.sessions[0]!,
        opensAt: `2026-10-24T0${kind === "active" ? 2 : 4}:00:00Z`,
        closesAt: "2026-10-24T05:00:00Z",
      },
    ];
    const saved = await post({ action: "save", code: event.code, revision: event.revision, event });
    const current = (await saved.json()).event;
    const url = `http://localhost:3002/api/admin/event-attendance?code=${event.code}`;
    expect(await (await GET(new Request(url + "&export=csv"))).text()).toContain(
      "Not recorded (provisional)",
    );
    const closed = await post({
      action: "save",
      code: event.code,
      revision: current.revision,
      event: { ...current, status: "closed" },
    });
    expect(closed.status).toBe(200);
    const closedEvent = (await closed.json()).event;
    expect(absenteeWarnings(closedEvent)).toEqual([expect.stringContaining("still open")]);
    expect(await (await GET(new Request(url + "&export=csv"))).text()).toContain(
      "Not recorded (provisional)",
    );
    expect(await (await GET(new Request(url + "&export=fines"))).text()).toContain("PROVISIONAL");
    vi.setSystemTime(new Date("2026-10-24T05:00:00Z"));
    expect(absenteeWarnings(closedEvent)).toEqual([]);
    expect(absenteeWarnings(closedEvent, 1)).toEqual([expect.stringContaining("unsynced")]);
  },
);

it("Given unsynced prepared evidence, session removal is refused until audited resolution and clear", async () => {
  const event = await fixture();
  const actor = "synthetic-officer";
  const device = randomUUID();
  await registerPass(event.code, event.roster[0], "a".repeat(43), {
    noticeVersion: attendanceNotice.version,
    consent: true,
  });
  const snapshot = await prepareOffline(event.code, actor, device);
  const registration = snapshot.registrations[0]!;
  const attempt = {
    attemptId: randomUUID(),
    eventId: event.id,
    sessionId: event.sessions[0]!.id,
    registrationId: registration.id,
    passHash: registration.passHash,
    capturedAt: new Date().toISOString(),
    preparedAt: snapshot.preparedAt,
    source: "scan" as const,
  };
  const input = { ...event, sessions: event.sessions.slice(1) };
  await expect(saveAttendanceEvent(input, actor, event)).rejects.toThrow(
    /Reconcile and clear.*prepared/i,
  );
  expect(memory.events.get(event.id)!.revision).toBe(1);
  const closed = await saveAttendanceEvent({ ...event, status: "closed" }, actor, event);
  expect((await syncAttempts(event.code, [attempt], actor))[0]!.status).toBe("needs review");
  await expect(
    reconcileAttempt(event.code, { ...attempt, sessionId: randomUUID() }, actor, "Unknown session"),
  ).rejects.toThrow("Invalid reconciliation evidence.");
  await expect(
    reconcileAttempt(event.code, { ...attempt, eventId: randomUUID() }, actor, "Wrong event"),
  ).rejects.toThrow("Invalid reconciliation evidence.");
  await reconcileAttempt(event.code, attempt, actor, "Dismissed with synthetic reason");
  await reconcileAttempt(event.code, attempt, actor, "Dismissed with synthetic reason");
  expect(
    memory.audit.filter((a) => a.action === "reconcile" && a.record.id === attempt.attemptId),
  ).toHaveLength(1);
  expect([...memory.records.values()].filter((r) => r.eventId === event.id)).toEqual([]);
  await markPreparedDevice(event.id, actor, device, false);
  expect(
    (await saveAttendanceEvent({ ...input, status: "closed" }, actor, closed)).sessions,
  ).toHaveLength(1);
});

it("Given concurrent preparation and session removal, a successful snapshot never contains a removed session", async () => {
  for (const prepareFirst of [true, false]) {
    const event = await fixture();
    const prepare = () => prepareOffline(event.code, "synthetic-officer", randomUUID());
    const remove = () =>
      saveAttendanceEvent(
        { ...event, sessions: event.sessions.slice(1) },
        "synthetic-officer",
        event,
      );
    const results = await Promise.allSettled(
      prepareFirst ? [prepare(), remove()] : [remove(), prepare()],
    );
    const prepared = results[prepareFirst ? 0 : 1];
    expect(prepared!.status).toBe("fulfilled");
    if (prepared!.status === "fulfilled")
      expect(prepared!.value.sessions.map((s) => s.id)).toEqual(
        memory.events.get(event.id)!.sessions.map((s) => s.id),
      );
  }
});

it("attendance IF conditions group CASE expressions before their THEN tokens", () => {
  for (const file of readdirSync("supabase/migrations").filter((f) =>
    /^2026102400020[1-5]_/.test(f),
  )) {
    const sql = readFileSync(`supabase/migrations/${file}`, "utf8");
    expect(sql, file).not.toMatch(/\b(?:if|or|and)\b[^;\n]*?\bdistinct\s+from\s+case\b/i);
  }
});

it("SQL purge prefers the submission snapshot and session edits serialize with preparation", () => {
  const excuses = readFileSync(
    "supabase/migrations/20261024000205_event_attendance_excuses.sql",
    "utf8",
  );
  expect(excuses).toContain(
    "coalesce((d->'noticeEvidence'->>'attachmentRetentionDays')::integer,(e.data->>'attachmentRetentionDays')::integer,30)",
  );
  const devices = readFileSync(
    "supabase/migrations/20261024000203_event_attendance_retention_provenance.sql",
    "utf8",
  );
  expect(devices).toContain("where id=p_event_id for share");
  expect(devices).toContain("Reconcile and clear every prepared device before removing sessions.");
});
