import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { attendanceNotice } from "./fixtures/attendance-privacy";
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn }));
const mocks = vi.hoisted(() => ({ guard: vi.fn(), access: vi.fn() }));
vi.mock("@/server/admin/guard", () => ({ guardMutation: mocks.guard }));
vi.mock("@/server/admin/permissions", () => ({ requireAdminSection: mocks.access }));
import { GET, POST } from "../app/api/event-attendance/[code]/route";
import { POST as adminPost, GET as adminGet } from "../app/api/admin/event-attendance/route";
import {
  getAttendanceEvent,
  listAttendanceRecords,
  saveAttendanceEvent,
  memory,
  recordAttendance,
} from "@/server/event-attendance/store";
import { sessionPin } from "@/server/event-attendance/pin";
import type { PrivacyNotice } from "@/domain/event-attendance-privacy";
const request = (body: unknown) =>
  new Request("http://localhost:3002/api/event-attendance", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
async function fixture(
  status: "draft" | "open" | "closed" = "open",
  privacyNotice: PrivacyNotice = attendanceNotice,
) {
  const event = await saveAttendanceEvent(
    {
      title: "Synthetic event",
      date: "2026-10-23",
      venue: "Hall",
      description: "",
      status,
      privacyNotice,
      selfCheckIn: true,
      fields: ["name"],
      sessions: [
        {
          id: randomUUID(),
          title: "AM In",
          opensAt: new Date(Date.now() - 60000).toISOString(),
          closesAt: new Date(Date.now() + 60000).toISOString(),
        },
      ],
      roster: [{ studentId: "S-01", name: "Private Roster Name" }],
    },
    "admin",
  );
  const privateEvent = (await getAttendanceEvent(event.code))!;
  return {
    event,
    context: { params: Promise.resolve({ code: event.code }) },
    body: {
      action: "self",
      student: { studentId: "S-01", name: "Private Student Name" },
      sessionId: event.sessions[0]!.id,
      pin: sessionPin(privateEvent.pinSecret, event.sessions[0]!.id),
      website: "",
      consent: true,
      noticeVersion: privacyNotice.version,
    },
  };
}
describe("attendance HTTP boundaries", () => {
  it("returns bounded live attendee/absentee/summary pages without sending the event roster", async () => {
    const f = await fixture();
    memory.events.get(f.event.id)!.roster = Array.from({ length: 205 }, (_, i) => ({
      studentId: `PAGE-${String(i).padStart(3, "0")}`,
      name: `Synthetic ${i}`,
      program: "BSEd",
    }));
    const read = async (extra = "") => {
      const r = await adminGet(
        new Request(
          `http://localhost:3002/api/admin/event-attendance?code=${f.event.code}&rows=1&sessionId=${f.event.sessions[0]!.id}${extra}`,
        ),
      );
      expect(r.status).toBe(200);
      return r.json();
    };
    const first = await read();
    expect(first.rows).toHaveLength(100);
    expect(first.total).toBe(205);
    expect(first).not.toHaveProperty("event");
    expect(first).not.toHaveProperty("records");
    expect((await read("&page=2")).rows).toHaveLength(5);
    await recordAttendance(
      f.event.code,
      f.event.sessions[0]!.id,
      { studentId: "PAGE-000", name: "Synthetic 0", program: "BSEd" },
      "manual",
      { actor: "synthetic-admin", reason: "Verified physical ID" },
    );
    const updated = await read();
    expect(updated.present).toBe(1);
    expect(updated.missing).toBe(204);
    expect(updated.rows[0].sessions[0].record.student.studentId).toBe("PAGE-000");
    const absent = await read("&view=absentees&q=PAGE-000");
    expect(absent.rows).toEqual([]);
    expect(absent.total).toBe(0);
    expect((await read("&view=summary&q=PAGE-000")).rows[0].sessions[0].record).toBeDefined();
  });
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "test");
    mocks.guard.mockResolvedValue({
      ok: false,
      error: { code: "unauthorized", message: "Administrator session required." },
    });
    mocks.access.mockResolvedValue({});
  });
  afterEach(() => vi.unstubAllEnvs());
  it("saves a 3,000-row multibyte roster and rejects admin bodies over 1.5 MB", async () => {
    mocks.guard.mockResolvedValue({
      ok: true,
      mode: "sandbox",
      data: { actor: "synthetic-admin" },
    });
    const { event } = await fixture("draft");
    const roster = Array.from({ length: 3000 }, (_, i) => ({
      studentId: `MULTIBYTE-${i}`,
      name: "山".repeat(120),
    }));
    const body = JSON.stringify({
      action: "save",
      code: event.code,
      revision: event.revision,
      event: { ...event, roster },
    });
    expect(Buffer.byteLength(body)).toBeGreaterThan(600_000);
    expect(Buffer.byteLength(body)).toBeLessThan(1_500_000);
    const post = (value: string) =>
      adminPost(
        new Request("http://localhost:3002/api/admin/event-attendance", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: value,
        }),
      );
    const saved = await post(body);
    expect(saved.status).toBe(200);
    const result = await saved.json();
    expect(result.event.roster).toEqual(roster);
    const oversized = await post(body + " ".repeat(1_500_001 - Buffer.byteLength(body)));
    expect(oversized.status).toBe(400);
    expect(await oversized.json()).toEqual({ error: "Invalid input." });
  });
  it("self check-in without login returns only masked data; duplicate original time", async () => {
    const f = await fixture();
    const result = await POST(request(f.body), f.context);
    expect(result.status).toBe(200);
    const body = await result.json();
    expect(JSON.stringify(body)).not.toMatch(/Private|S-01|pinSecret|roster/);
    expect(body.duplicate).toBe(false);
    const duplicate = await POST(request(f.body), f.context);
    expect(await duplicate.json()).toMatchObject({ duplicate: true, checkedAt: body.checkedAt });
    expect(await listAttendanceRecords(f.event.id)).toHaveLength(1);
  });
  it("rejects bots, absent consent and oversized or malformed payloads", async () => {
    const f = await fixture();
    for (const patch of [{ website: "bot" }, { consent: false }, { pin: "0000000" }])
      expect((await POST(request({ ...f.body, ...patch }), f.context)).status).toBe(400);
    expect((await POST(request({ huge: "a".repeat(9000) }), f.context)).status).toBe(400);
    expect(await listAttendanceRecords(f.event.id)).toHaveLength(0);
  });
  it("non-consent processing records notice delivery without forcing agreement; stale notices are rejected", async () => {
    const f = await fixture();
    const e = memory.events.get(f.event.id)!;
    e.privacyNotice = { ...attendanceNotice, basis: "approved-authority" };
    const result = await POST(request({ ...f.body, consent: false }), f.context);
    expect(result.status).toBe(200);
    expect((await listAttendanceRecords(e.id))[0]?.noticeEvidence).toMatchObject({
      action: "notice-delivered",
      noticeVersion: attendanceNotice.version,
      notice: e.privacyNotice,
    });
    expect((await POST(request({ ...f.body, noticeVersion: "outdated" }), f.context)).status).toBe(
      400,
    );
    expect(await listAttendanceRecords(e.id)).toHaveLength(1);
  });
  it("draft returns 404, closed exposes status, no private roster or PIN", async () => {
    const draft = await fixture("draft");
    expect((await GET(new Request("http://localhost:3002"), draft.context)).status).toBe(404);
    const closed = await fixture("closed");
    const response = await GET(new Request("http://localhost:3002"), closed.context);
    const body = await response.json();
    expect(body.status).toBe("closed");
    expect(body).not.toHaveProperty("roster");
    expect(body).not.toHaveProperty("pinSecret");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
  it("admin write refuses unauthenticated or ungranted callers before parsing", async () => {
    expect((await adminPost(request({ action: "save" }))).status).toBe(401);
    mocks.guard.mockResolvedValue({
      ok: false,
      error: { code: "forbidden", message: "No section access." },
    });
    expect((await adminPost(request({ action: "kiosk" }))).status).toBe(403);
    expect(mocks.guard).toHaveBeenCalledWith("admin-event-attendance");
  });
  it("opens a draft with an empty notice and records empty evidence on student check-in", async () => {
    const f = await fixture("draft", {});
    mocks.guard.mockResolvedValue({ ok: true, data: { actor: "admin" } });
    const opened = await adminPost(
      request({
        action: "save",
        code: f.event.code,
        revision: f.event.revision,
        event: { ...f.event, status: "open" },
      }),
    );
    expect(opened.status).toBe(200);
    expect((await opened.json()).event).toMatchObject({ status: "open", privacyNotice: {} });
    const publicEvent = await (await GET(request({}), f.context)).json();
    const checked = await POST(
      request({ ...f.body, noticeToken: publicEvent.noticeToken, consent: false }),
      f.context,
    );
    expect(checked.status).toBe(200);
    const evidence = (await listAttendanceRecords(f.event.id))[0]?.noticeEvidence;
    expect(evidence).toEqual({
      notice: {},
      action: "notice-delivered",
      recordedAt: expect.any(String),
    });
  });
  it("rejects a stale unversioned student notice and records only the current shown fields", async () => {
    const shown = { purposes: "Record attendance" };
    const f = await fixture("open", shown);
    const previous = await (await GET(request({}), f.context)).json();
    await saveAttendanceEvent(
      { ...f.event, privacyNotice: { controller: "Synthetic council" } },
      "admin",
      {
        code: f.event.code,
        revision: f.event.revision,
      },
    );
    const rejected = await POST(
      request({ ...f.body, noticeToken: previous.noticeToken }),
      f.context,
    );
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toMatchObject({
      error: expect.stringContaining("Privacy notice changed"),
    });
    const current = await (await GET(request({}), f.context)).json();
    expect(current.privacyNotice).toEqual({ controller: "Synthetic council" });
    const checked = await POST(
      request({ ...f.body, noticeToken: current.noticeToken, consent: false }),
      f.context,
    );
    expect(checked.status).toBe(200);
    expect((await listAttendanceRecords(f.event.id))[0]?.noticeEvidence).toEqual({
      notice: current.privacyNotice,
      action: "notice-delivered",
      recordedAt: expect.any(String),
    });
  });
  it("admin read enforces the attendance section and export is private", async () => {
    const f = await fixture();
    const response = await adminGet(
      new Request(
        `http://localhost:3002/api/admin/event-attendance?code=${f.event.code}&export=csv`,
      ),
    );
    expect(mocks.access).toHaveBeenCalledWith("event-attendance");
    expect(response.headers.get("content-type")).toContain("text/csv");
    expect(await response.text()).toContain("Not recorded (provisional)");
    mocks.access.mockRejectedValueOnce(new Error("Denied"));
    await expect(
      adminGet(new Request("http://localhost:3002/api/admin/event-attendance")),
    ).rejects.toThrow("Denied");
  });
  it("admin manual change requires a reason and cannot select arbitrary action", async () => {
    mocks.guard.mockResolvedValue({ ok: true, data: { actor: "admin" } });
    const f = await fixture();
    expect(
      (
        await adminPost(
          request({
            action: "manual",
            code: f.event.code,
            sessionId: f.body.sessionId,
            student: f.body.student,
          }),
        )
      ).status,
    ).toBe(400);
    expect((await adminPost(request({ action: "anything", code: f.event.code }))).status).toBe(400);
  });
});
