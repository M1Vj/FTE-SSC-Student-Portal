import { afterEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { attendanceNotice } from "./fixtures/attendance-privacy";
import type { AttendanceEvent } from "@/domain/event-attendance";
import type { EventExcuse } from "@/domain/event-excuses";
vi.mock("server-only", () => ({}));
const mock = vi.hoisted(() => ({ db: vi.fn(), event: vi.fn() }));
vi.mock("@/server/event-attendance/store", () => ({
  database: () => mock.db,
  getAttendanceEvent: mock.event,
  memory: { events: new Map() },
}));
vi.mock("@/lib/supabase/env", () => ({
  getSupabaseEnv: () => ({ url: "https://synthetic-storage.invalid" }),
}));
vi.mock("@/lib/supabase/service-role", () => ({ readServiceRoleKey: () => "synthetic-local-key" }));
import {
  listEventExcuses,
  lookupExcuse,
  submitExcuse,
  purgeExpiredExcuseAttachments,
} from "@/server/event-attendance/excuses";
function fixture() {
  const now = Date.now();
  const event: AttendanceEvent = {
    id: randomUUID(),
    code: "b".repeat(32),
    revision: 1,
    title: "Synthetic",
    date: "2026-10-23",
    venue: "",
    description: "",
    status: "closed",
    fields: ["name"],
    roster: [{ studentId: "DB-01", name: "Synthetic Person" }],
    privacyNotice: attendanceNotice,
    sessions: [
      {
        id: randomUUID(),
        title: "AM In",
        opensAt: new Date(now - 7200000).toISOString(),
        closesAt: new Date(now - 3600000).toISOString(),
      },
    ],
  };
  mock.event.mockResolvedValue(event);
  const input = {
    student: { studentId: "DB-01", name: "Synthetic Person" },
    sessionIds: [event.sessions[0]!.id],
    reason: "Synthetic reason",
    noticeVersion: attendanceNotice.version,
    attachmentRetentionDays: 30,
    consent: true,
    attachment: {
      contentType: "application/pdf",
      base64: Buffer.from("%PDF-1.7\nsynthetic\n%%EOF").toString("base64"),
    },
  };
  return { event, input };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
function expiredAttachment() {
  const { event } = fixture();
  const id = randomUUID();
  const excuse = {
    id,
    eventId: event.id,
    createdAt: "2020-01-01T00:00:00Z",
    status: "Approved",
    decision: {
      actor: "officer",
      reason: "Approved.",
      approved: true,
      at: "2020-01-02T00:00:00Z",
    },
    attachment: { key: `${event.id}/${id}`, contentType: "application/pdf", size: 10 },
  };
  return { event, excuse };
}
describe("excuse Supabase transport boundaries with fake transport only", () => {
  it("recovers only an exact masked receipt by status RPC and strips private fields", async () => {
    const { event, input } = fixture();
    const attempt = "y".repeat(43);
    mock.db.mockImplementationOnce(async (_path, _method, body) => body.p_payload);
    const receipt = await submitExcuse(event.code, { ...input, attempt, attachment: undefined });
    expect(JSON.stringify(mock.db.mock.calls)).not.toContain(attempt);
    const lookup = () =>
      lookupExcuse(event.code, "FTEATTEMPT1:" + attempt, input.student.studentId);
    mock.db.mockResolvedValueOnce({
      ...receipt,
      reason: "private",
      decisions: [{ reason: "private" }],
    });
    expect(await lookup()).toEqual(receipt);
    expect(mock.db).toHaveBeenLastCalledWith("rpc/mutate_event_excuse", "POST", {
      p_action: "status",
      p_actor: null,
      p_code: event.code,
      p_payload: { reference: receipt.reference, studentId: input.student.studentId },
    });
    mock.db.mockResolvedValueOnce({ ...receipt, reference: "FTEEX1:" + "x".repeat(43) });
    await expect(lookup()).rejects.toThrow(/not found/);
  });

  it("keeps evidence when the lost submission might still be committing", async () => {
    const { event, input } = fixture();
    const fetch = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    mock.db.mockRejectedValueOnce(new Error("Lost")).mockResolvedValueOnce([]);
    await expect(submitExcuse(event.code, input)).rejects.toThrow(/officer review/);
    expect(fetch.mock.calls.map((c) => c[1].method)).toEqual(["POST"]);
  });

  it("keeps recovery available when a file-free attempt may still be committing", async () => {
    const { event, input } = fixture();
    mock.db.mockRejectedValueOnce(new Error("Lost")).mockResolvedValueOnce([]);
    await expect(
      submitExcuse(event.code, { ...input, attachment: undefined, attempt: "z".repeat(43) }),
    ).rejects.toThrow(/Attendance storage is unavailable. Submission requires officer review/);
  });
  it("does not start a new removal when an attachment expires after the officer chose resume", async () => {
    const { event, excuse } = expiredAttachment();
    mock.db.mockResolvedValueOnce([{ data: excuse }]);
    await expect(purgeExpiredExcuseAttachments(event.code, "officer", true)).resolves.toEqual({
      removed: 0,
    });
    expect(mock.db).toHaveBeenCalledTimes(1);
  });
  it("resumes only audited, detached files without replaying a purge or recounting absence", async () => {
    const { event, excuse } = expiredAttachment();
    const detached = { ...excuse, attachment: undefined };
    const other = randomUUID();
    mock.db.mockImplementation(async (path: string) => {
      if (path.startsWith("event_attendance_excuses?"))
        return [{ data: detached }, { data: { ...detached, id: other } }];
      expect(path).toContain(
        `event_attendance_audit?event_id=eq.${event.id}&action=eq.excuse-attachment-purge`,
      );
      return [
        { excuseId: excuse.id, eventId: event.id },
        { excuseId: other, eventId: randomUUID() },
      ];
    });
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("{}"))
      .mockResolvedValueOnce(new Response("{}"))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetch);
    await expect(purgeExpiredExcuseAttachments(event.code, "officer")).resolves.toEqual({
      removed: 1,
    });
    await expect(purgeExpiredExcuseAttachments(event.code, "officer")).resolves.toEqual({
      removed: 0,
    });
    expect(
      fetch.mock.calls.map(([url, init]) => [init.method, url.endsWith(excuse.attachment.key)]),
    ).toEqual([
      ["GET", true],
      ["DELETE", true],
      ["GET", true],
    ]);
  });
  it.each([false, true])(
    "purges metadata before private file deletion (RPC refuses: %s)",
    async (refuses) => {
      const { event, excuse } = expiredAttachment();
      const calls: string[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => {
          calls.push("delete-file");
          return new Response("{}");
        }),
      );
      mock.db.mockImplementation(async (path) => {
        if (path.startsWith("event_attendance_excuses?")) return [{ data: excuse }];
        calls.push("purge-rpc");
        return refuses ? { error: "Retention has not expired." } : { ok: true };
      });
      const operation = purgeExpiredExcuseAttachments(event.code, "synthetic-officer");
      if (refuses) await expect(operation).rejects.toThrow("Retention has not expired.");
      else await expect(operation).resolves.toEqual({ removed: 1 });
      expect(calls).toEqual(refuses ? ["purge-rpc"] : ["purge-rpc", "delete-file"]);
    },
  );
  it("never touches storage on ambiguous approval or a mismatched object key", async () => {
    const { event, excuse } = expiredAttachment();
    const fetch = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    mock.db.mockResolvedValueOnce([{ data: excuse }]).mockResolvedValueOnce({});
    await expect(purgeExpiredExcuseAttachments(event.code, "officer")).rejects.toThrow();
    excuse.attachment.key = `${event.id}/${randomUUID()}`;
    mock.db.mockResolvedValueOnce([{ data: excuse }]);
    await expect(purgeExpiredExcuseAttachments(event.code, "officer")).rejects.toThrow();
    expect(mock.db).toHaveBeenCalledTimes(3);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("does not replay a purge or delete a file after a lost authorization response", async () => {
    const { event, excuse } = expiredAttachment();
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    mock.db.mockResolvedValueOnce([{ data: excuse }]).mockRejectedValueOnce(new Error("Lost"));
    await expect(purgeExpiredExcuseAttachments(event.code, "officer")).rejects.toThrow(
      /not confirmed/,
    );
    expect(mock.db).toHaveBeenCalledTimes(2);
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each([
    [503, 200, 200, true],
    [0, 404, null, true],
    [0, 503, null, false],
    [503, 200, 503, false],
    [403, null, null, false],
  ] as const)(
    "reconciles authorized deletion once (first %s, object info %s, retry %s)",
    async (first, info, retry, success) => {
      const { event, excuse } = expiredAttachment();
      mock.db.mockResolvedValueOnce([{ data: excuse }]).mockResolvedValueOnce({ ok: true });
      const fetch = vi.fn();
      vi.stubGlobal("fetch", fetch);
      if (first) fetch.mockResolvedValueOnce(new Response(null, { status: first }));
      else fetch.mockRejectedValueOnce(new TypeError("Lost response"));
      if (info) fetch.mockResolvedValueOnce(new Response(null, { status: info }));
      if (retry) fetch.mockResolvedValueOnce(new Response(null, { status: retry }));
      const operation = purgeExpiredExcuseAttachments(event.code, "officer");
      if (success) await expect(operation).resolves.toEqual({ removed: 1 });
      else await expect(operation).rejects.toThrow(/officer review/);
      const path = `event-attendance-excuses/${excuse.attachment.key}`;
      const base = "https://synthetic-storage.invalid/storage/v1/object";
      expect(fetch.mock.calls.map(([url, init]) => [init.method, url])).toEqual([
        ["DELETE", `${base}/${path}`],
        ...(info ? [["GET", `${base}/info/${path}`]] : []),
        ...(retry ? [["DELETE", `${base}/${path}`]] : []),
      ]);
      expect(mock.db).toHaveBeenCalledTimes(2);
    },
  );
  it.each([false, true])(
    "recovers the exact committed receipt after response loss (file: %s)",
    async (withFile) => {
      const { event, input } = fixture();
      const fetch = vi.fn().mockImplementation(async () => new Response("{}"));
      vi.stubGlobal("fetch", fetch);
      const submission = { ...input, attachment: withFile ? input.attachment : undefined };
      let candidate: EventExcuse;
      mock.db.mockImplementation(async (path, _method, body) => {
        if (path === "rpc/mutate_event_excuse") {
          candidate = body.p_payload;
          throw new Error("Lost database response");
        }
        expect(path).toBe(`event_attendance_excuses?id=eq.${candidate.id}&select=data`);
        return [{ data: candidate }];
      });
      const receipt = await submitExcuse(event.code, submission);
      expect(receipt.reference).toBe(candidate!.reference);
      expect(receipt.status).toBe("Submitted");
      expect(JSON.stringify(receipt)).not.toMatch(
        /Synthetic Person|DB-01|attachment|noticeEvidence/,
      );
      expect(mock.db).toHaveBeenCalledTimes(2);
      expect(fetch.mock.calls.map((c) => c[1].method)).toEqual(withFile ? ["POST"] : []);
    },
  );
  it("preserves the original no-file failure when the exact candidate is absent", async () => {
    const { event, input } = fixture();
    const original = new Error("An excuse already covers a selected session.");
    mock.db.mockImplementation(async (path) => {
      if (path === "rpc/mutate_event_excuse") throw original;
      return [];
    });
    await expect(submitExcuse(event.code, { ...input, attachment: undefined })).rejects.toBe(
      original,
    );
    expect(mock.db).toHaveBeenCalledTimes(2);
  });
  it("reports uncertain no-file outcomes without claiming an attachment exists", async () => {
    const { event, input } = fixture();
    mock.db.mockRejectedValue(new Error("Lost database response"));
    await expect(submitExcuse(event.code, { ...input, attachment: undefined })).rejects.toThrow(
      "Submission requires officer review before retrying.",
    );
    expect(mock.db).toHaveBeenCalledTimes(2);
  });
  it("uploads only to a private generated object key and returns a masked receipt", async () => {
    const { event, input } = fixture();
    const fetch = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    mock.db.mockImplementation(async (_path, _method, body) => body.p_payload);
    const result = await submitExcuse(event.code, input);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, options] = fetch.mock.calls[0]!;
    expect(url).toMatch(
      new RegExp(
        `^https://synthetic-storage.invalid/storage/v1/object/event-attendance-excuses/${event.id}/[a-f0-9-]{36}$`,
      ),
    );
    expect(options).toMatchObject({
      method: "POST",
      redirect: "error",
      cache: "no-store",
      headers: { "Content-Type": "application/pdf" },
    });
    expect(mock.db).toHaveBeenCalledWith(
      "rpc/mutate_event_excuse",
      "POST",
      expect.objectContaining({ p_action: "submit", p_actor: null }),
    );
    expect(JSON.stringify(result)).not.toMatch(/Synthetic Person|DB-01|attachment|noticeEvidence/);
  });
  it("reconciles an uncertain RPC commit before deleting evidence", async () => {
    const { event, input } = fixture();
    const fetch = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    let candidate: EventExcuse;
    mock.db.mockImplementation(async (path, _method, body) => {
      if (path === "rpc/mutate_event_excuse") {
        candidate = body.p_payload;
        throw new Error("Attendance storage is unavailable.");
      }
      expect(path).toBe(`event_attendance_excuses?id=eq.${candidate.id}&select=data`);
      return [{ data: candidate }];
    });
    expect((await submitExcuse(event.code, input)).status).toBe("Submitted");
    expect(fetch.mock.calls.map((c) => c[1].method)).toEqual(["POST"]);
  });
  it("preserves an attachment if reconciliation is unavailable and reports the uncertainty", async () => {
    const { event, input } = fixture();
    const fetch = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    mock.db.mockRejectedValue(new Error("Attendance storage is unavailable."));
    await expect(submitExcuse(event.code, input)).rejects.toThrow(
      "require officer review before retrying",
    );
    expect(fetch.mock.calls.map((c) => c[1].method)).toEqual(["POST"]);
  });
  it("cleans an uploaded object only after confirming the failed submission was not stored", async () => {
    const { event, input } = fixture();
    const fetch = vi.fn().mockImplementation(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    mock.db.mockImplementation(async (path) =>
      path === "rpc/mutate_event_excuse"
        ? {
            error:
              "An excuse already covers a selected session. Use its reference or ask an officer.",
          }
        : [],
    );
    await expect(submitExcuse(event.code, input)).rejects.toThrow("already covers");
    expect(fetch.mock.calls.map((c) => c[1].method)).toEqual(["POST", "DELETE"]);
  });
  it("paginates beyond the PostgREST row cap", async () => {
    const { event } = fixture();
    mock.db.mockImplementation(async (path) =>
      Array.from(
        { length: path.includes("offset=0") || path.includes("offset=500") ? 500 : 2 },
        (_, i) => ({ data: { id: `${path}:${i}` } }),
      ),
    );
    expect(await listEventExcuses(event.id)).toHaveLength(1002);
    expect(mock.db).toHaveBeenCalledTimes(3);
  });
});
