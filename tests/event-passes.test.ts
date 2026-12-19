import { randomBytes, randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  saveAttendanceEvent,
  listAttendanceRecords,
  memory,
} from "@/server/event-attendance/store";
import {
  registerPass,
  reissuePass,
  scanPass,
  undoScan,
  prepareOffline,
  syncAttempts,
  preparedDeviceCount,
  markPreparedDevice,
  reconcileAttempt,
} from "@/server/event-attendance/passes";
import { hashPass } from "@/domain/event-pass";
import { attendanceNotice } from "./fixtures/attendance-privacy";
const actor = "synthetic-officer";
const credential = () => randomBytes(32).toString("base64url");
async function fixture() {
  const now = Date.now();
  return saveAttendanceEvent(
    {
      title: "Synthetic passes",
      date: "2026-10-23",
      venue: "Hall",
      description: "",
      status: "open",
      fields: ["name", "program"],
      roster: [],
      registrationOpensAt: new Date(now - 60_000).toISOString(),
      registrationClosesAt: new Date(now + 3600_000).toISOString(),
      sessions: [
        {
          id: randomUUID(),
          title: "AM In",
          opensAt: new Date(now - 60_000).toISOString(),
          closesAt: new Date(now + 3600_000).toISOString(),
        },
      ],
    },
    actor,
  );
}
const student = (i = 1) => ({ studentId: `S-${i}`, name: `Synthetic ${i}`, program: "BSEd" });
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
describe("event pass acceptance and recovery", () => {
  it("never orphans a scan racing a session replacement", async () => {
    const e = await fixture();
    const p = await registerPass(e.code, student(), credential());
    const results = await Promise.allSettled([
      scanPass(e.code, e.sessions[0]!.id, randomUUID(), actor, { token: p.token }),
      saveAttendanceEvent({ ...e, sessions: [{ ...e.sessions[0]!, id: randomUUID() }] }, actor, e),
    ]);
    const current = memory.events.get(e.id)!;
    const records = await listAttendanceRecords(e.id);
    expect(records.every((r) => current.sessions.some((s) => s.id === r.sessionId))).toBe(true);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
  });
  it("audits each successful event edit atomically without the PIN secret", async () => {
    const e = await fixture();
    const before = structuredClone(memory.events.get(e.id)!);
    const start = memory.audit.length;
    const next = await saveAttendanceEvent({ ...e, title: "Edited title" }, actor, e);
    const edits = memory.audit.slice(start);
    expect(edits).toHaveLength(1);
    const { id: _id, code: _code, revision: _revision, pinSecret, ...data } = before;
    void _id;
    void _code;
    void _revision;
    expect(edits[0]).toMatchObject({
      eventId: e.id,
      actor,
      action: "edit",
      snapshot: { before: data, after: { ...data, title: next.title } },
    });
    expect(JSON.stringify(edits)).not.toContain(pinSecret);
    await expect(saveAttendanceEvent({ ...e, title: "Stale" }, actor, e)).rejects.toThrow(
      /changed/,
    );
    expect(memory.audit.slice(start)).toEqual(edits);
    expect(memory.events.get(e.id)?.title).toBe(next.title);
  });
  it("preserves the registration notice snapshot across later event edits without exposing it offline", async () => {
    const e = await fixture();
    const current = memory.events.get(e.id)!;
    current.privacyNotice = structuredClone(attendanceNotice);
    const receipt = await registerPass(e.code, student(), credential(), {
      noticeVersion: attendanceNotice.version,
      consent: true,
    });
    const state = globalThis as typeof globalThis & {
      __ftePasses?: { registrations: Map<string, { noticeEvidence?: unknown }> };
    };
    const evidence = structuredClone(
      state.__ftePasses!.registrations.get(receipt.registrationId)!.noticeEvidence,
    );
    expect(evidence).toMatchObject({
      notice: attendanceNotice,
      noticeVersion: attendanceNotice.version,
      action: "consent",
    });
    await expect(
      saveAttendanceEvent(
        { ...e, privacyNotice: { ...attendanceNotice, retention: "Changed retention" } },
        actor,
        { code: e.code, revision: e.revision },
      ),
    ).rejects.toThrow(/version/);
    await saveAttendanceEvent(
      {
        ...e,
        privacyNotice: {
          ...attendanceNotice,
          version: "synthetic-next",
          retention: "Changed retention",
        },
      },
      actor,
      { code: e.code, revision: e.revision },
    );
    expect(state.__ftePasses!.registrations.get(receipt.registrationId)!.noticeEvidence).toEqual(
      evidence,
    );
    expect((await prepareOffline(e.code, actor)).registrations[0]).not.toHaveProperty(
      "noticeEvidence",
    );
    expect(receipt).not.toHaveProperty("noticeEvidence");
  });
  it("blocks roster harvesting and placeholder-name squatting, masks only submitted fields", async () => {
    const e = await fixture();
    const current = memory.events.get(e.id)!;
    current.roster = [
      {
        studentId: "S-1",
        name: "Canonical Student",
        program: "PRIVATE-PROGRAM",
        year: "PRIVATE-YEAR",
      },
    ];
    for (const name of ["Placeholder", "Different person"]) {
      await expect(
        registerPass(
          e.code,
          { studentId: "S-1", name, program: "Submitted Program" },
          credential(),
        ),
      ).rejects.toThrow(/attendance desk/);
    }
    expect((await prepareOffline(e.code, actor)).registrations).toHaveLength(0);
    const proof = credential();
    const submitted = {
      studentId: "S-1",
      name: "  CANONICAL   student  ",
      program: "Submitted Program",
    };
    const pass = await registerPass(e.code, submitted, proof);
    expect(JSON.stringify(pass)).not.toMatch(/PRIVATE|Canonical Student|Submitted Program/);
    expect(pass.student).toEqual({ studentId: "••••-1", name: "C•••", program: "S•••" });
    expect(await registerPass(e.code, submitted, proof)).toEqual(pass);
    const result = await scanPass(e.code, e.sessions[0]!.id, randomUUID(), actor, {
      token: pass.token,
    });
    expect(result.record.student.program).toBe("PRIVATE-PROGRAM");
  });
  it("registers without attendance, recovers only with device proof, and revokes that proof on reissue", async () => {
    const e = await fixture();
    const proof = credential();
    const pass = await registerPass(e.code, student(), proof);
    expect(pass.token).toMatch(/^FTE1:[A-Za-z0-9_-]{43}$/);
    expect(pass.token).not.toContain("Synthetic");
    expect(await listAttendanceRecords(e.id)).toHaveLength(0);
    expect(await registerPass(e.code, student(), proof)).toEqual(pass);
    await expect(registerPass(e.code, student(), credential())).rejects.toThrow(
      /Already registered/,
    );
    const replacement = await reissuePass(e.code, pass.registrationId, actor, "Lost device");
    expect(replacement.token).not.toBe(pass.token);
    await expect(registerPass(e.code, student(), proof)).rejects.toThrow(/Already registered/);
    await expect(
      scanPass(e.code, e.sessions[0]!.id, randomUUID(), actor, { token: pass.token }),
    ).rejects.toThrow(/revoked/);
  });
  it("rejects NULL revisions and NULL reissue reasons without mutation", async () => {
    const e = await fixture();
    const p = await registerPass(e.code, student(), credential());
    const before = structuredClone(memory.events.get(e.id));
    const audits = memory.audit.length;
    await expect(
      saveAttendanceEvent({ ...e, title: "Unversioned overwrite" }, actor, {
        code: e.code,
        revision: null as unknown as number,
      }),
    ).rejects.toThrow(/changed/);
    await expect(
      reissuePass(e.code, p.registrationId, actor, null as unknown as string),
    ).rejects.toThrow(/reason/);
    expect(memory.events.get(e.id)).toEqual(before);
    expect(memory.audit).toHaveLength(audits);
    await expect(
      scanPass(e.code, e.sessions[0]!.id, randomUUID(), actor, { token: p.token }),
    ).resolves.toHaveProperty("duplicate", false);
  });
  it("retains provisional capture/preparation independently of server receipt and audits reconciliation once", async () => {
    const e = await fixture();
    const p = await registerPass(e.code, student(), credential());
    const attempt = {
      attemptId: randomUUID(),
      eventId: e.id,
      sessionId: e.sessions[0]!.id,
      registrationId: p.registrationId,
      passHash: await hashPass(p.token),
      capturedAt: new Date(Date.now() - 20_000).toISOString(),
      preparedAt: new Date(Date.now() - 30_000).toISOString(),
    };
    expect((await syncAttempts(e.code, [attempt], actor))[0]!.status).toBe("accepted");
    const state = globalThis as typeof globalThis & {
      __ftePasses?: {
        attempts: Map<
          string,
          { provisionalCapturedAt?: string; provisionalPreparedAt?: string; receivedAt: string }
        >;
      };
    };
    expect(state.__ftePasses!.attempts.get(attempt.attemptId)).toMatchObject({
      provisionalCapturedAt: attempt.capturedAt,
      provisionalPreparedAt: attempt.preparedAt,
      receivedAt: expect.any(String),
    });
    const record = (await listAttendanceRecords(e.id))[0]!;
    expect(Date.parse(record.checkedAt)).toBeGreaterThan(Date.parse(attempt.capturedAt));
    await expect(reconcileAttempt(e.code, attempt, actor, "")).rejects.toThrow(/reason/);
    await reconcileAttempt(e.code, attempt, actor, "Correction reference PAPER-01 reviewed");
    await reconcileAttempt(e.code, attempt, actor, "Retry after lost acknowledgement");
    expect(
      memory.audit.filter((a) => a.action === "reconcile" && a.record.id === attempt.attemptId),
    ).toHaveLength(1);
    expect(memory.audit.at(-1)?.evidence).toEqual(attempt);
  });
  it("collapses concurrent scans and attempt retries, prevents rebinding and audited undo resurrection", async () => {
    const e = await fixture();
    const p = await registerPass(e.code, student(), credential());
    const sid = e.sessions[0]!.id;
    const attemptId = randomUUID();
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        scanPass(e.code, sid, randomUUID(), actor, { token: p.token }),
      ),
    );
    expect(results.filter((r) => !r.duplicate)).toHaveLength(1);
    expect(new Set(results.map((r) => r.record.id)).size).toBe(1);
    const r = await scanPass(e.code, sid, attemptId, actor, { token: p.token });
    expect(await scanPass(e.code, sid, attemptId, actor, { token: p.token })).toEqual(r);
    await expect(
      scanPass(e.code, sid, attemptId, "another-officer", { token: p.token }),
    ).rejects.toThrow(/already used/);
    await undoScan(e.code, results[0]!.record.id, actor);
    expect(memory.audit.at(-1)?.action).toBe("remove");
    await expect(scanPass(e.code, sid, attemptId, actor, { token: p.token })).rejects.toThrow(
      /undone/,
    );
  });
  it("rejects wrong event and unknown passes, supports typed fallback, and keeps registration window separate", async () => {
    const e = await fixture();
    const other = await fixture();
    const p = await registerPass(e.code, student(), credential());
    await expect(
      scanPass(other.code, other.sessions[0]!.id, randomUUID(), actor, { token: p.token }),
    ).rejects.toThrow(/wrong event/);
    await expect(
      scanPass(e.code, e.sessions[0]!.id, randomUUID(), actor, { token: `FTE1:${credential()}` }),
    ).rejects.toThrow(/Not registered/);
    const r = await scanPass(e.code, e.sessions[0]!.id, randomUUID(), actor, {
      registrationId: p.registrationId,
    });
    expect(r.record.student).toEqual(student());
    expect(r.record.source).toBe("typed");
    memory.events.get(e.id)!.sessions[0]!.opensAt = new Date(Date.now() + 600_000).toISOString();
    await registerPass(e.code, student(2), credential());
    await expect(
      scanPass(e.code, e.sessions[0]!.id, randomUUID(), actor, { token: p.token }),
    ).rejects.toThrow(/window/);
  });
  it("syncs mixed offline attempts once, and backdated closed-session input needs review", async () => {
    const e = await fixture();
    const sid = e.sessions[0]!.id;
    const passes = await Promise.all(
      [1, 2, 3].map((i) => registerPass(e.code, student(i), credential())),
    );
    const snap = await prepareOffline(e.code, actor);
    expect(JSON.stringify(snap)).not.toContain("FTE1:");
    expect(JSON.stringify(snap)).not.toContain("recoveryHash");
    await scanPass(e.code, sid, randomUUID(), "other-device", { token: passes[0]!.token });
    const attempts = await Promise.all(
      passes.map(async (p) => ({
        attemptId: randomUUID(),
        eventId: e.id,
        sessionId: sid,
        registrationId: p.registrationId,
        passHash: await hashPass(p.token),
        capturedAt: new Date().toISOString(),
        preparedAt: snap.preparedAt,
      })),
    );
    expect((await syncAttempts(e.code, attempts, actor)).map((a) => a.status)).toEqual([
      "already recorded",
      "accepted",
      "accepted",
    ]);
    expect(await listAttendanceRecords(e.id)).toHaveLength(3);
    expect((await listAttendanceRecords(e.id)).every((r) => r.source === "scan")).toBe(true);
    memory.events.get(e.id)!.sessions[0]!.closesAt = new Date(Date.now() + 1000).toISOString();
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 2000);
    const backdated = { ...attempts[1]!, attemptId: randomUUID() };
    expect((await syncAttempts(e.code, [backdated], actor))[0]!.status).toBe("needs review");
  });
  it("expires prepared identity data 24 hours after the last session and tracks all prepared devices until cleared", async () => {
    const e = await fixture();
    const lastEnd = Date.now() + 7 * 3600_000;
    memory.events.get(e.id)!.sessions.push({
      ...e.sessions[0]!,
      id: randomUUID(),
      title: "PM Out",
      closesAt: new Date(lastEnd).toISOString(),
    });
    const first = await prepareOffline(e.code, actor, randomUUID());
    const second = await prepareOffline(e.code, actor, randomUUID());
    expect(Date.parse(first.expiresAt)).toBe(lastEnd + 24 * 3600_000);
    expect(await preparedDeviceCount(e.id)).toBe(2);
    await markPreparedDevice(e.id, "different-actor", first.deviceId!, false);
    expect(await preparedDeviceCount(e.id)).toBe(2);
    await markPreparedDevice(e.id, actor, first.deviceId!, false);
    expect(await preparedDeviceCount(e.id)).toBe(1);
    await markPreparedDevice(e.id, actor, second.deviceId!, false);
    expect(await preparedDeviceCount(e.id)).toBe(0);
  });
  it("keeps typed provenance when the exception desk queues offline and retries", async () => {
    const e = await fixture();
    const p = await registerPass(e.code, student(), credential());
    const snapshot = await prepareOffline(e.code, actor);
    const attempt = {
      attemptId: randomUUID(),
      eventId: e.id,
      sessionId: e.sessions[0]!.id,
      registrationId: p.registrationId,
      passHash: await hashPass(p.token),
      capturedAt: new Date().toISOString(),
      preparedAt: snapshot.preparedAt,
      source: "typed" as const,
    };
    expect((await syncAttempts(e.code, [attempt], actor))[0]!.status).toBe("accepted");
    expect((await syncAttempts(e.code, [attempt], actor))[0]!.status).toBe("accepted");
    expect((await listAttendanceRecords(e.id))[0]!.source).toBe("typed");
  });
});
