import { randomBytes, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  actor: vi.fn(),
  actualScannerActor: undefined as ((request: Request) => Promise<string>) | undefined,
}));
vi.mock("@/server/admin/permissions", () => ({ requireAdminSection: mocks.access }));
vi.mock("@/server/event-attendance/scanner-guard", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/event-attendance/scanner-guard")>();
  mocks.actualScannerActor = actual.scannerActor;
  return {
    ...actual,
    scannerActor: mocks.actor,
  };
});
import { GET, POST } from "../app/api/admin/event-attendance/scanner/route";
import { listPreparedDevices, registerPass } from "@/server/event-attendance/passes";
import { saveAttendanceEvent } from "@/server/event-attendance/store";
const body = (data: unknown, mediaType = "application/json") =>
  new Request("http://localhost:3002/api/admin/event-attendance/scanner", {
    method: "POST",
    headers: { Origin: "http://localhost:3002", "Content-Type": mediaType },
    body: JSON.stringify(data),
  });
beforeEach(() => {
  mocks.access.mockResolvedValue({ accountId: "test-officer" });
  mocks.actor.mockResolvedValue("test-officer");
});
afterEach(() => vi.restoreAllMocks());
describe("officer scanner HTTP boundaries", () => {
  it("guards every private read and mutation; distinguishes actor throttling", async () => {
    mocks.access.mockRejectedValueOnce(new Error("No Events grant"));
    await expect(
      GET(
        new Request(
          "http://localhost:3002/api/admin/event-attendance/scanner?code=" +
            "a".repeat(32) +
            "&prepare=1",
        ),
      ),
    ).rejects.toThrow("No Events grant");
    mocks.actor.mockRejectedValueOnce(new Error("Origin denied"));
    expect((await POST(body({}))).status).toBe(403);
    mocks.actor.mockRejectedValueOnce(new Error("Too many scans. Wait a moment."));
    expect((await POST(body({}))).status).toBe(429);
  });
  it("rejects ambiguous selections, oversized/malformed batches and unaudited reissues", async () => {
    const code = "a".repeat(32);
    const sessionId = randomUUID();
    const attemptId = randomUUID();
    for (const data of [
      { action: "scan", code, sessionId, attemptId },
      {
        action: "scan",
        code,
        sessionId,
        attemptId,
        token: "invalid",
        registrationId: randomUUID(),
      },
      { action: "sync", code, attempts: Array(51).fill({}) },
      { action: "sync", code, attempts: [{}] },
      { action: "reissue", code, registrationId: randomUUID(), reason: "" },
    ])
      expect((await POST(body(data))).status).toBe(400);
    expect((await POST(body({ huge: "x".repeat(129000) }))).status).toBe(400);
  });
  it("returns aggregate-only counts, bounded searches and hash-only prepared snapshots", async () => {
    const now = Date.now();
    const event = await saveAttendanceEvent(
      {
        title: "Synthetic scanner",
        date: "2026-10-23",
        venue: "",
        description: "",
        status: "open",
        fields: ["name"],
        sessions: [
          {
            id: randomUUID(),
            title: "AM In",
            opensAt: new Date(now - 60000).toISOString(),
            closesAt: new Date(now + 60000).toISOString(),
          },
        ],
        roster: [],
      },
      "test-officer",
    );
    const pass = await registerPass(
      event.code,
      { studentId: "S-01", name: "Synthetic" },
      randomBytes(32).toString("base64url"),
    );
    const url = `http://localhost:3002/api/admin/event-attendance/scanner?code=${event.code}`;
    const counts = await GET(new Request(url + "&counts=1"));
    expect(await counts.json()).toEqual({ counts: { [event.sessions[0]!.id]: 0 } });
    const deviceId = randomUUID();
    const preparation = { action: "prepare", code: event.code, deviceId };
    const legacy = await GET(new Request(url + `&prepare=1&device=${deviceId}`));
    expect(legacy.status).toBe(400);
    expect((await POST(body(preparation, "text/plain"))).status).toBe(415);
    expect(await listPreparedDevices(event.id)).toEqual([]);

    const prepared = await POST(body(preparation));
    expect(prepared.status).toBe(200);
    expect(await listPreparedDevices(event.id)).toEqual([
      expect.objectContaining({ actor: "test-officer", deviceId }),
    ]);
    const snapshot = await prepared.json();
    expect(snapshot.registrations).toHaveLength(1);
    expect(JSON.stringify(snapshot)).not.toContain(pass.token);
    expect(JSON.stringify(snapshot)).not.toContain("recoveryHash");
    expect(prepared.headers.get("cache-control")).toBe("private, no-store");
    const search = await GET(new Request(url + "&q=not-present"));
    expect((await search.json()).registrations).toHaveLength(0);
  });

  it("returns 403 with no-store on mismatched, malformed, or missing-current X-Admin-Admission across GET and POST while allowing matching admissionId", async () => {
    const admA = "a".repeat(64);
    const admB = "b".repeat(64);
    const now = Date.now();
    const event = await saveAttendanceEvent(
      {
        title: "Admission Continuity Event",
        date: "2026-10-23",
        venue: "",
        description: "",
        status: "open",
        fields: ["name"],
        sessions: [
          {
            id: randomUUID(),
            title: "AM In",
            opensAt: new Date(now - 60000).toISOString(),
            closesAt: new Date(now + 60000).toISOString(),
          },
        ],
        roster: [],
      },
      "officer:b",
    );
    const pass = await registerPass(
      event.code,
      { studentId: "S-02", name: "Continuity Student" },
      randomBytes(32).toString("base64url"),
    );

    mocks.access.mockResolvedValue({
      accountId: "officer:b",
      admissionId: admB,
      isSuperAdmin: false,
      sections: ["dashboard", "event-attendance"],
      email: "b@synthetic.invalid",
      displayName: "Officer B",
    });
    mocks.actor.mockImplementation((req: Request) => mocks.actualScannerActor!(req));

    const baseUrl = `http://localhost:3002/api/admin/event-attendance/scanner?code=${event.code}`;
    const deviceId = randomUUID();

    // GET mismatch/malformed returns 403 (NOT 503) with private, no-store.
    for (const suffix of ["&counts=1", `&prepare=1&device=${deviceId}`, "&q=Continuity"]) {
      for (const bad of [admA, "malformed", ""]) {
        const res = await GET(
          new Request(baseUrl + suffix, { headers: { "X-Admin-Admission": bad } }),
        );
        expect(res.status).toBe(403);
        expect(res.headers.get("cache-control")).toBe("private, no-store");
        expect(await res.json()).toEqual({ error: "Session revoked." });
      }
    }

    // GET positive control with matching admissionId succeeds (and legacy GET prepare=1 returns 400).
    const countsOk = await GET(
      new Request(baseUrl + "&counts=1", { headers: { "X-Admin-Admission": admB } }),
    );
    expect(countsOk.status).toBe(200);
    const legacyPrep = await GET(
      new Request(baseUrl + `&prepare=1&device=${deviceId}`, {
        headers: { "X-Admin-Admission": admB },
      }),
    );
    expect(legacyPrep.status).toBe(400);
    const searchOk = await GET(
      new Request(baseUrl + "&q=Continuity", { headers: { "X-Admin-Admission": admB } }),
    );
    expect(searchOk.status).toBe(200);
    expect((await searchOk.json()).registrations).toHaveLength(1);

    // POST mismatch rejects BEFORE mutating across prepare, scan, sync, and clear-device.
    const postWithAdmission = (data: unknown, adm: string) =>
      POST(
        new Request("http://localhost:3002/api/admin/event-attendance/scanner", {
          method: "POST",
          headers: {
            Origin: "http://localhost:3002",
            Host: "localhost:3002",
            "Content-Type": "application/json",
            "X-Admin-Admission": adm,
          },
          body: JSON.stringify(data),
        }),
      );

    for (const payload of [
      {
        action: "prepare",
        code: event.code,
        deviceId,
      },
      {
        action: "scan",
        code: event.code,
        sessionId: event.sessions[0]!.id,
        attemptId: randomUUID(),
        token: pass.token,
      },
      {
        action: "sync",
        code: event.code,
        attempts: [],
      },
      {
        action: "clear-device",
        code: event.code,
        deviceId,
      },
    ]) {
      const denied = await postWithAdmission(payload, admA);
      expect(denied.status).toBe(403);
      expect(denied.headers.get("cache-control")).toBe("private, no-store");
      expect(await denied.json()).toEqual({ error: "Session revoked." });
    }

    // Mismatched prepare and scan did not mutate server state.
    expect(await listPreparedDevices(event.id)).toEqual([]);
    const countsAfterDenied = await GET(
      new Request(baseUrl + "&counts=1", { headers: { "X-Admin-Admission": admB } }),
    );
    expect(await countsAfterDenied.json()).toEqual({ counts: { [event.sessions[0]!.id]: 0 } });

    // Positive control: matching admissionId succeeds on prepare, scan, and clear-device.
    const prepOk = await postWithAdmission({ action: "prepare", code: event.code, deviceId }, admB);
    expect(prepOk.status).toBe(200);
    const scanOk = await postWithAdmission(
      {
        action: "scan",
        code: event.code,
        sessionId: event.sessions[0]!.id,
        attemptId: randomUUID(),
        token: pass.token,
      },
      admB,
    );
    expect(scanOk.status).toBe(200);
    const clearOk = await postWithAdmission(
      { action: "clear-device", code: event.code, deviceId },
      admB,
    );
    expect(clearOk.status).toBe(200);

    // Missing current admissionId fails closed on both GET and POST when header is sent.
    mocks.access.mockResolvedValue({ accountId: "officer:b", admissionId: null });
    expect(
      (await GET(new Request(baseUrl + "&counts=1", { headers: { "X-Admin-Admission": admB } })))
        .status,
    ).toBe(403);
    expect(
      (await postWithAdmission({ action: "clear-device", code: event.code, deviceId }, admB))
        .status,
    ).toBe(403);
  });
});
