import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { attendanceNotice } from "./fixtures/attendance-privacy";
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));
const auth = vi.hoisted(() => ({
  guard: vi.fn(async () => ({ ok: true, data: { actor: "admin-reviewer" } })),
  access: vi.fn(async () => ({ accountId: "officer:synthetic" })),
}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: auth.guard }));
vi.mock("@/server/admin/permissions", () => ({ requireAdminSection: auth.access }));
import { GET, POST } from "../app/api/admin/event-attendance/route";
import { POST as scannerPost } from "../app/api/admin/event-attendance/scanner/route";
import { memory, saveAttendanceEvent } from "@/server/event-attendance/store";
import { listPreparedDevices, markPreparedDevice } from "@/server/event-attendance/passes";

afterEach(() => {
  vi.restoreAllMocks();
});
async function fixture() {
  return saveAttendanceEvent(
    {
      title: "Synthetic R6",
      date: "2026-10-25",
      venue: "",
      description: "",
      status: "closed",
      fields: ["name"],
      roster: [{ studentId: "S-01", name: "Synthetic Student" }],
      privacyNotice: attendanceNotice,
      sessions: [0, 1].map(() => ({
        id: randomUUID(),
        title: "Session",
        opensAt: "2026-10-20T00:00:00Z",
        closesAt: "2026-10-20T01:00:00Z",
      })),
    },
    "admin-reviewer",
  );
}
const request = (body: unknown) =>
  new Request("http://localhost:3002/api/admin/event-attendance", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

it("Given a lost prepared device, an admin can identify and audit its retirement, restoring FINAL and session edits", async () => {
  const event = await fixture();
  const deviceId = randomUUID();
  await markPreparedDevice(event.id, "officer:departed", deviceId, true);
  const read = () =>
    GET(new Request(`http://localhost:3002/api/admin/event-attendance?code=${event.code}`)).then(
      (r) => r.json(),
    );
  const before = await read();
  expect(before.fines.status).toBe("PROVISIONAL");
  expect(before.preparedDeviceList).toEqual([
    expect.objectContaining({
      actor: "officer:departed",
      deviceId,
      preparedAt: expect.any(String),
    }),
  ]);
  const body = {
    action: "release-device",
    code: event.code,
    deviceActor: "officer:departed",
    deviceId,
    reason: "Lost phone; evidence unavailable",
  };
  expect((await POST(request({ ...body, reason: "x" }))).status).toBe(400);
  expect((await POST(request(body))).status).toBe(200);
  const after = await read();
  expect(after.preparedDeviceList).toEqual([]);
  expect(after.fines.status).toBe("FINAL");
  expect(memory.audit).toContainEqual(
    expect.objectContaining({
      eventId: event.id,
      action: "device-release",
      actor: "admin-reviewer",
      reason: body.reason,
      evidence: expect.objectContaining({ actor: body.deviceActor, deviceId }),
    }),
  );
  await expect(
    saveAttendanceEvent({ ...event, sessions: event.sessions.slice(1) }, "admin-reviewer", event),
  ).resolves.toMatchObject({ revision: 2 });
});

it("Given prepare without a device ID, no unreleaseable server device is admitted", async () => {
  const event = await fixture();
  expect(
    (
      await scannerPost(
        new Request("http://localhost:3002/api/admin/event-attendance/scanner", {
          method: "POST",
          headers: {
            Origin: "http://localhost:3002",
            Host: "localhost:3002",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ action: "prepare", code: event.code }),
        }),
      )
    ).status,
  ).toBe(400);
  expect(await listPreparedDevices(event.id)).toEqual([]);
});

it("Given a prepared event moved back to draft, an admin can still retire the device", async () => {
  const event = await fixture();
  const deviceId = randomUUID();
  await markPreparedDevice(event.id, "officer:departed", deviceId, true);
  await saveAttendanceEvent({ ...event, status: "draft" }, "admin-reviewer", event);
  expect(
    (
      await POST(
        request({
          action: "release-device",
          code: event.code,
          deviceActor: "officer:departed",
          deviceId,
          reason: "Lost device",
        }),
      )
    ).status,
  ).toBe(200);
});
