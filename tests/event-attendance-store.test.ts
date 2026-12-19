import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { attendanceNotice } from "./fixtures/attendance-privacy";
import type { AttendanceEventInput } from "@/domain/event-attendance";
import { parseAttendanceEvent } from "@/domain/event-attendance";
import { excuseDeadline, finesReport, requiredRoster } from "@/domain/event-excuses";
vi.mock("server-only", () => ({}));
import { sessionPin } from "@/server/event-attendance/pin";
import {
  getAttendanceEvent,
  listAttendanceEvents,
  listAttendanceRecords,
  recordAttendance,
  removeAttendance,
  saveAttendanceEvent,
} from "@/server/event-attendance/store";
const input = (): AttendanceEventInput => ({
  title: "Synthetic attendance",
  date: "2026-10-23",
  venue: "Hall",
  description: "",
  status: "open",
  selfCheckIn: true,
  fields: ["name"],
  sessions: [
    {
      id: randomUUID(),
      title: "AM In",
      opensAt: new Date(Date.now() - 10000).toISOString(),
      closesAt: new Date(Date.now() + 60000).toISOString(),
    },
  ],
  roster: [],
});
describe("attendance persistence invariants", () => {
  it("Given SQL transport, requests the same date and ID ordering as sandbox", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://synthetic.invalid");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "synthetic-anon");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service");
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("[]"));
    expect(await listAttendanceEvents()).toEqual([]);
    expect(
      String(fetch.mock.calls[0]![0]).endsWith(
        "event_attendance_events?select=*&order=data->>date.desc,id.desc",
      ),
    ).toBe(true);
  });
  it("Given events inserted out of date order, lists newest event dates first with deterministic ID ties", async () => {
    const events = [];
    for (const date of ["2026-10-28", "2026-10-26", "2026-10-27", "2026-10-27"])
      events.push(await saveAttendanceEvent({ ...input(), date }, "admin"));
    const ids = new Set(events.map((e) => e.id));
    const listed = (await listAttendanceEvents()).filter((e) => ids.has(e.id));
    expect(listed.map((e) => e.date)).toEqual([
      "2026-10-28",
      "2026-10-27",
      "2026-10-27",
      "2026-10-26",
    ]);
    expect(listed[1]!.id > listed[2]!.id).toBe(true);
  });
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "test");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  it("concurrent self/kiosk duplicate attempts store exactly one record with original time", async () => {
    const event = await saveAttendanceEvent(input(), "synthetic-admin");
    const privateEvent = (await getAttendanceEvent(event.code))!;
    const sessionId = event.sessions[0]!.id;
    const student = { studentId: "s-01", name: "Synthetic Student" };
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        recordAttendance(event.code, sessionId, student, i % 2 ? "self" : "kiosk", {
          actor: "synthetic-admin",
          pin: sessionPin(privateEvent.pinSecret, sessionId),
        }),
      ),
    );
    expect(results.filter((r) => !r.duplicate)).toHaveLength(1);
    expect(new Set(results.map((r) => r.record.checkedAt)).size).toBe(1);
    expect(await listAttendanceRecords(event.id)).toHaveLength(1);
    expect(JSON.stringify(await listAttendanceEvents())).not.toContain(privateEvent.pinSecret);
  });
  it("wrong PIN and closed/future windows store nothing", async () => {
    const event = await saveAttendanceEvent(input(), "admin");
    const sid = event.sessions[0]!.id;
    await expect(
      recordAttendance(event.code, sid, { studentId: "s-01", name: "Synthetic" }, "self", {
        pin: "bad",
      }),
    ).rejects.toThrow(/current PIN/);
    await saveAttendanceEvent({ ...event, status: "closed" }, "admin", event);
    await expect(
      recordAttendance(event.code, sid, { studentId: "s-01" }, "kiosk", { actor: "admin" }),
    ).rejects.toThrow(/closed/);
    expect(await listAttendanceRecords(event.id)).toHaveLength(0);
  });
  it("stale config save fails, referenced sessions cannot disappear", async () => {
    const event = await saveAttendanceEvent(input(), "admin");
    await recordAttendance(event.code, event.sessions[0]!.id, { studentId: "s-01" }, "kiosk", {
      actor: "admin",
    });
    const revised = await saveAttendanceEvent({ ...event, title: "Revised" }, "admin", event);
    await expect(saveAttendanceEvent({ ...event, title: "Stale" }, "admin", event)).rejects.toThrow(
      /Reload/,
    );
    await expect(
      saveAttendanceEvent({ ...event, sessions: input().sessions }, "admin", revised),
    ).rejects.toThrow(/cannot be removed/);
  });
  it("manual add/remove requires reasons and removal is scoped to the event", async () => {
    const event = await saveAttendanceEvent(input(), "admin");
    const other = await saveAttendanceEvent(input(), "admin");
    const sid = event.sessions[0]!.id;
    await expect(
      recordAttendance(event.code, sid, { studentId: "s-01", name: "Synthetic" }, "manual", {
        actor: "admin",
      }),
    ).rejects.toThrow(/reason/);
    const result = await recordAttendance(
      event.code,
      sid,
      { studentId: "s-01", name: "Synthetic" },
      "manual",
      { actor: "admin", reason: "Paper reconciliation" },
    );
    await expect(
      removeAttendance(other.code, result.record.id, "admin", "Wrong scope"),
    ).rejects.toThrow(/not found/);
    await expect(removeAttendance(event.code, result.record.id, "admin", "")).rejects.toThrow(
      /reason/,
    );
    await removeAttendance(event.code, result.record.id, "admin", "Paper correction");
    expect(await listAttendanceRecords(event.id)).toHaveLength(0);
  });
  it("production without complete persistence fails closed", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(saveAttendanceEvent(input(), "admin")).rejects.toThrow(/unavailable/);
    await expect(listAttendanceEvents()).rejects.toThrow(/unavailable/);
  });
  it("Given omitted policy settings on update, replaces them with the same defaults as the SQL payload", async () => {
    const config = parseAttendanceEvent({
      ...input(),
      selfCheckIn: false,
      privacyNotice: attendanceNotice,
      roster: [{ studentId: "S-01", name: "Synthetic Student" }],
    });
    const event = await saveAttendanceEvent(
      {
        ...config,
        requiredAttendees: { mode: "filter", program: ["BSEd"] },
        authorityReference: "Synthetic policy",
        finePerAbsenceCentavos: 2500,
        fineCapCentavos: 1000,
        attachmentRetentionDays: 1,
        excuseDeadline: new Date(Date.now() + 86400_000).toISOString(),
      },
      "admin",
    );
    const original = (await getAttendanceEvent(event.code))!;
    const saved = await saveAttendanceEvent(config, "admin", event);
    const reloaded = (await getAttendanceEvent(event.code))!;
    expect(reloaded).toEqual({
      ...config,
      id: event.id,
      code: event.code,
      revision: 2,
      pinSecret: original.pinSecret,
    });
    expect(requiredRoster(saved)).toHaveLength(1);
    expect(finesReport(saved, [], []).rows[0]!.amountCentavos).toBe(0);
    expect(excuseDeadline(saved)).toBe(
      new Date(Date.parse(config.sessions[0]!.closesAt) + 7 * 86400_000).toISOString(),
    );

    vi.stubEnv("SUPABASE_URL", "https://synthetic.supabase.co");
    vi.stubEnv("SUPABASE_ANON_KEY", "synthetic-anon");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service");
    const row = {
      id: event.id,
      code: event.code,
      revision: 1,
      data: { ...original, pinSecret: original.pinSecret },
    };
    let payload: Record<string, unknown> | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url, options) => {
        if (options?.method === "POST") {
          payload = JSON.parse(options.body);
          return Response.json({ ...row, revision: 2, data: payload!.p_data });
        }
        return Response.json([row]);
      }),
    );
    try {
      const production = await saveAttendanceEvent(config, "admin", event);
      expect(payload).toMatchObject({ p_data: { ...config, pinSecret: original.pinSecret } });
      expect(production).toEqual(saved);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("live REST path is service-only and uses transactional RPC; no real network", async () => {
    vi.stubEnv("SUPABASE_URL", "https://synthetic.supabase.co");
    vi.stubEnv("SUPABASE_ANON_KEY", "synthetic-anon");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service");
    const config = input();
    const row = {
      id: randomUUID(),
      code: "a".repeat(32),
      revision: 1,
      data: { ...config, pinSecret: "synthetic-secret" },
    };
    const record = {
      id: randomUUID(),
      event_id: row.id,
      session_id: config.sessions[0]!.id,
      student: { studentId: "S-01" },
      checked_at: new Date().toISOString(),
      source: "kiosk",
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json([row]))
      .mockResolvedValueOnce(Response.json({ record, duplicate: false }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      await recordAttendance(row.code, config.sessions[0]!.id, { studentId: "S-01" }, "kiosk", {
        actor: "admin",
      });
      expect(fetchMock.mock.calls[1]![0]).toContain("rpc/record_event_attendance");
      expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toMatchObject({ p_revision: 1 });
      expect(fetchMock.mock.calls[1]![1]).toMatchObject({
        headers: { Authorization: "Bearer synthetic-service" },
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
