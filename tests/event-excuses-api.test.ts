import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { attendanceNotice } from "./fixtures/attendance-privacy";
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn }));
const auth = vi.hoisted(() => ({ guard: vi.fn(), access: vi.fn() }));
vi.mock("@/server/admin/guard", () => ({ guardMutation: auth.guard }));
vi.mock("@/server/admin/permissions", () => ({ requireAdminSection: auth.access }));
import { POST, GET } from "../app/api/event-attendance/[code]/excuses/route";
import { POST as decide, GET as adminGet } from "../app/api/admin/event-attendance/excuses/route";
import { GET as attendanceGet } from "../app/api/admin/event-attendance/route";
import { saveAttendanceEvent } from "@/server/event-attendance/store";
import { getAdminStore } from "@/server/admin/get-store";
import { excuseMemory, listEventExcuses } from "@/server/event-attendance/excuses";
import {
  MAX_EXCUSE_BODY,
  MAX_EXCUSE_FILE,
  parseExcuseFile,
} from "@/server/event-attendance/excuse-attachments";
const request = (body: unknown) =>
  new Request("http://localhost:3002/api/event-attendance/excuses", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
async function fixture() {
  const now = Date.now();
  const event = await saveAttendanceEvent(
    {
      title: "Synthetic excuse event",
      date: "2026-10-23",
      venue: "",
      description: "",
      status: "closed",
      fields: ["name"],
      roster: [{ studentId: "E-01", name: "Private Roster Name", program: "BSEd" }],
      sessions: [
        {
          id: randomUUID(),
          title: "AM In",
          opensAt: new Date(now - 7200_000).toISOString(),
          closesAt: new Date(now - 3600_000).toISOString(),
        },
      ],
      finePerAbsenceCentavos: 2500,
      privacyNotice: attendanceNotice,
    },
    "officer-a",
  );
  const ctx = { params: Promise.resolve({ code: event.code }) };
  const body = {
    action: "submit",
    noticeVersion: attendanceNotice.version,
    attachmentRetentionDays: 30,
    student: { studentId: "E-01", name: "private   roster name" },
    sessionIds: [event.sessions[0]!.id],
    reason: "Unable to attend",
    consent: true,
    website: "",
  };
  return { event, ctx, body };
}
async function submitted(f: Awaited<ReturnType<typeof fixture>>, patch = {}) {
  const response = await POST(request({ ...f.body, ...patch }), f.ctx);
  expect(response.status).toBe(201);
  const receipt = await response.json();
  const excuse = (await listEventExcuses(f.event.id))[0]!;
  return { receipt, excuse };
}
describe("excuse HTTP privacy and decision contracts", () => {
  it("recovers only the original attempt with its event and student ID, without submitting again", async () => {
    const f = await fixture();
    const attempt = "a".repeat(43);
    const { receipt } = await submitted(f, { attempt });
    const check = (proof: string, studentId: string, ctx = f.ctx) =>
      POST(
        request({ action: "status", reference: "FTEATTEMPT1:" + proof, studentId, website: "" }),
        ctx,
      );
    const response = await check(attempt, "E-01");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(receipt);
    expect(JSON.stringify(receipt)).not.toMatch(/Private|Unable|E-01|aaaaaa/);
    for (const wrong of [
      await check("b".repeat(43), "E-01"),
      await check(attempt, "E-02"),
      await check(attempt, "E-01", (await fixture()).ctx),
    ]) {
      expect(wrong.status).toBe(400);
      expect(await wrong.text()).not.toContain(receipt.reference);
    }
    expect(await listEventExcuses(f.event.id)).toHaveLength(1);
  });
  it("requires corrections and a reason to re-decide, retaining history and recomputing attendance and fines", async () => {
    const f = await fixture();
    const { excuse } = await submitted(f);
    const store = getAdminStore();
    const ctx = { actor: "settings-admin", requestId: "excuse-correction-test" };
    const update = (revision: number, approved: boolean, reason: string) =>
      decide(
        request({
          action: "decide",
          code: f.event.code,
          excuseId: excuse.id,
          revision,
          approved,
          reason,
        }),
      );
    try {
      await store.saveAdminSettings({ allowCorrections: false }, ctx);
      expect((await update(1, true, "Original evidence accepted")).status).toBe(200);
      const off = await update(2, false, "Evidence belongs to another session");
      expect(off.status).toBe(400);
      expect(await off.json()).toMatchObject({ error: "Corrections are turned off in Settings." });
      await store.saveAdminSettings({ allowCorrections: true }, ctx);
      for (const reason of ["", "Too short", "a".repeat(501)]) {
        const refused = await update(2, false, reason);
        expect(refused.status).toBe(400);
        expect((await refused.json()).error).toMatch(/reason/i);
      }
      expect((await listEventExcuses(f.event.id))[0]).toMatchObject({
        revision: 2,
        status: "Approved",
      });
      auth.guard.mockResolvedValue({ ok: true, data: { actor: "officer-b" } });
      const corrected = await update(2, false, "Evidence belongs to another session");
      expect(corrected.status).toBe(200);
      expect(await corrected.json()).toMatchObject({ excuse: { revision: 3, status: "Rejected" } });
      expect((await update(2, true, "Stale attempt should fail")).status).toBe(400);

      const history = await adminGet(
        new Request(
          `http://localhost:3002/api/admin/event-attendance/excuses?code=${f.event.code}&history=${excuse.id}`,
        ),
      );
      expect((await history.json()).events).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            label: "Approved",
            actor: "officer-a",
            reason: "Original evidence accepted",
          }),
          expect.objectContaining({
            label: "Corrected: Rejected",
            actor: "officer-b",
            reason: "Evidence belongs to another session",
          }),
        ]),
      );
      const detail = await attendanceGet(
        new Request(`http://localhost:3002/api/admin/event-attendance?code=${f.event.code}`),
      );
      const result = await detail.json();
      expect(result.summary[0].sessions[0].status).toBe("Absent");
      expect(result.fines.rows).toHaveLength(1);
    } finally {
      await store.saveAdminSettings({ allowCorrections: false }, ctx);
    }
  });

  it.each(["consent", "approved-authority"] as const)(
    "Given %s basis, excuse submission enforces the corresponding notice evidence",
    async (basis) => {
      const f = await fixture();
      const event = await saveAttendanceEvent(
        { ...f.event, privacyNotice: { ...attendanceNotice, version: "r6-basis", basis } },
        "officer-a",
        f.event,
      );
      const response = await POST(
        request({ ...f.body, noticeVersion: "r6-basis", consent: false }),
        f.ctx,
      );
      expect(response.status).toBe(basis === "consent" ? 400 : 201);
      if (basis === "approved-authority")
        expect((await listEventExcuses(event.id))[0]!.noticeEvidence?.action).toBe(
          "notice-delivered",
        );
      else expect((await response.json()).error).toMatch(/consent/i);
    },
  );
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "test");
    auth.guard.mockResolvedValue({ ok: true, data: { actor: "officer-a" } });
    auth.access.mockResolvedValue({});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  it("Given paragraph-shaped reasons, preserves line breaks through submission, decision and appeal", async () => {
    const f = await fixture();
    const reason = "Unable to attend.\r\n\r\nSupporting explanation.";
    const { receipt, excuse } = await submitted(f, { reason });
    expect(excuse.reason).toBe(reason);
    const decisionReason = "More evidence needed.\nPlease explain the dates.";
    const rejected = await decide(
      request({
        action: "decide",
        code: f.event.code,
        excuseId: excuse.id,
        revision: 1,
        approved: false,
        reason: decisionReason,
      }),
    );
    expect(rejected.status).toBe(200);
    expect((await rejected.json()).excuse.decision.reason).toBe(decisionReason);
    const statement = "Please reconsider.\n\nHere is an added statement.";
    const appealed = await POST(
      request({
        action: "appeal",
        reference: receipt.reference,
        studentId: "E-01",
        statement,
        consent: true,
        website: "",
      }),
      f.ctx,
    );
    expect(appealed.status).toBe(200);
    expect((await appealed.json()).status).toBe("Appealed");
    expect((await listEventExcuses(f.event.id))[0]!.appeal!.statement).toBe(statement);
    const final = await decide(
      request({
        action: "decide",
        code: f.event.code,
        excuseId: excuse.id,
        revision: 3,
        approved: true,
        reason: "Evidence accepted.\nAppeal approved.",
      }),
    );
    expect(final.status).toBe(200);
    expect((await final.json()).excuse.appealDecision.reason).toBe(
      "Evidence accepted.\nAppeal approved.",
    );
  });
  it("Given multiline input, retains length, nonblank, control-character and single-line identity checks", async () => {
    const f = await fixture();
    const invalid = [
      " \r\n ",
      "a".repeat(4001),
      "Explanation\u0000hidden",
      "Explanation\u000bhidden",
    ];
    for (const reason of invalid) {
      expect((await POST(request({ ...f.body, reason }), f.ctx)).status).toBe(400);
    }
    expect(
      (
        await POST(
          request({ ...f.body, student: { ...f.body.student, name: "Private\nRoster Name" } }),
          f.ctx,
        )
      ).status,
    ).toBe(400);
    const { receipt, excuse } = await submitted(f, { reason: "a".repeat(3998) + "\nb" });
    for (const reason of invalid) {
      expect(
        (
          await decide(
            request({
              action: "decide",
              code: f.event.code,
              excuseId: excuse.id,
              revision: 1,
              approved: false,
              reason,
            }),
          )
        ).status,
      ).toBe(400);
    }
    await decide(
      request({
        action: "decide",
        code: f.event.code,
        excuseId: excuse.id,
        revision: 1,
        approved: false,
        reason: "Evidence needed",
      }),
    );
    for (const statement of invalid) {
      expect(
        (
          await POST(
            request({
              action: "appeal",
              reference: receipt.reference,
              studentId: "E-01",
              statement,
              consent: true,
              website: "",
            }),
            f.ctx,
          )
        ).status,
      ).toBe(400);
    }
  });
  it("Given an unregistered roster ID with a mismatched name, refuses generically without roster data", async () => {
    const f = await fixture();
    const mismatch = await POST(
      request({ ...f.body, student: { studentId: "E-01", name: "Wrong Name" } }),
      f.ctx,
    );
    const absent = await POST(
      request({ ...f.body, student: { studentId: "UNKNOWN", name: "Wrong Name" } }),
      f.ctx,
    );
    expect(mismatch.status).toBe(400);
    expect(absent.status).toBe(400);
    const a = await mismatch.text();
    expect(a).toBe(await absent.text());
    expect(a).not.toMatch(/Private|E-01|BSEd/);
    expect(await listEventExcuses(f.event.id)).toHaveLength(0);
  });
  it("returns an unguessable reference, masked status and never any roster/attachment fields", async () => {
    const f = await fixture();
    const { receipt } = await submitted(f);
    expect(receipt.reference).toMatch(/^FTEEX1:[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(receipt)).not.toMatch(/Private|E-01|BSEd|attachment|reason|actor/);
    const response = await POST(
      request({
        action: "status",
        reference: receipt.reference,
        studentId: "E-01",
        consent: true,
        website: "",
      }),
      f.ctx,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(receipt);
    const wrong = await POST(
      request({
        action: "status",
        reference: receipt.reference,
        studentId: "E-02",
        consent: true,
        website: "",
      }),
      f.ctx,
    );
    expect(wrong.status).toBe(400);
    expect(await wrong.text()).not.toMatch(/Private|E-01/);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
  it("Given an approved excuse, keeps it visible in Absentees without a fine or missing count", async () => {
    const f = await fixture();
    const { excuse } = await submitted(f);
    const result = await decide(
      request({
        action: "decide",
        code: f.event.code,
        excuseId: excuse.id,
        revision: 1,
        approved: true,
        reason: "Evidence accepted",
      }),
    );
    expect(result.status).toBe(200);
    expect((await result.json()).excuse.status).toBe("Approved");
    const detail = await attendanceGet(
      new Request(`http://localhost:3002/api/admin/event-attendance?code=${f.event.code}`),
    );
    const json = await detail.json();
    expect(json.summary[0].sessions[0].status).toBe("Excused");
    expect(json.fines.rows).toEqual([]);
    expect(json.absentees[f.event.sessions[0]!.id]).toEqual([]);
    const rowsUrl = `http://localhost:3002/api/admin/event-attendance?code=${f.event.code}&rows=1&sessionId=${f.event.sessions[0]!.id}`;
    const liveRows = await (await attendanceGet(new Request(rowsUrl))).json();
    expect(liveRows.rows[0].sessions[0].status).toBe("Excused");
    expect(liveRows.missing).toBe(0);
    const absentees = await (await attendanceGet(new Request(`${rowsUrl}&view=absentees`))).json();
    expect(absentees.rows).toHaveLength(1);
    expect(absentees.rows[0].sessions[0].status).toBe("Excused");
    expect(absentees.missing).toBe(0);
    expect(
      excuseMemory.audit.some(
        (a) =>
          a.eventId === f.event.id && a.action === "excuse-decision" && a.actor === "officer-a",
      ),
    ).toBe(true);
  });
  it("Given a rejection, permits one appeal, warns on the original decider and refuses a second appeal", async () => {
    const f = await fixture();
    const { receipt, excuse } = await submitted(f);
    expect(
      (
        await decide(
          request({
            action: "decide",
            code: f.event.code,
            excuseId: excuse.id,
            revision: 1,
            approved: false,
            reason: "More evidence needed",
          }),
        )
      ).status,
    ).toBe(200);
    const appeal = {
      action: "appeal",
      reference: receipt.reference,
      studentId: "E-01",
      statement: "Additional evidence statement",
      consent: true,
      website: "",
    };
    const response = await POST(request(appeal), f.ctx);
    expect((await response.json()).status).toBe("Appealed");
    const final = await decide(
      request({
        action: "decide",
        code: f.event.code,
        excuseId: excuse.id,
        revision: 3,
        approved: true,
        reason: "Appeal accepted",
      }),
    );
    expect(await final.json()).toMatchObject({
      excuse: { status: "Appeal approved", revision: 4 },
      warning: expect.stringContaining("original decider"),
    });
    const again = await POST(request(appeal), f.ctx);
    expect(again.status).toBe(400);
    expect(await again.text()).toContain("Only one appeal");
  });
  it("refuses concurrent stale decisions, blank reasons, unknown sessions and overlapping resubmissions", async () => {
    const f = await fixture();
    expect((await POST(request({ ...f.body, sessionIds: [randomUUID()] }), f.ctx)).status).toBe(
      400,
    );
    const { excuse } = await submitted(f);
    expect((await POST(request(f.body), f.ctx)).status).toBe(400);
    const body = {
      action: "decide",
      code: f.event.code,
      excuseId: excuse.id,
      revision: 1,
      approved: false,
      reason: "Decision",
    };
    expect((await decide(request({ ...body, reason: "  " }))).status).toBe(400);
    const results = await Promise.all([
      decide(request(body)),
      decide(request({ ...body, approved: true })),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  });
  it("warns about an available appeal without requiring students to file one", async () => {
    const f = await fixture();
    const { excuse } = await submitted(f);
    const url = `http://localhost:3002/api/admin/event-attendance?code=${f.event.code}&export=fines`;
    expect(await (await attendanceGet(new Request(url))).text()).toContain('"PROVISIONAL"');
    await decide(
      request({
        action: "decide",
        code: f.event.code,
        excuseId: excuse.id,
        revision: 1,
        approved: false,
        reason: "Rejected on evidence",
      }),
    );
    await saveAttendanceEvent(
      { ...f.event, excuseDeadline: new Date(Date.now() - 1000).toISOString() },
      "officer-a",
      { code: f.event.code, revision: 1 },
    );
    const csv = await (await attendanceGet(new Request(url))).text();
    expect(csv).toContain('"FINAL"');
    expect(csv).toContain("can still be appealed");
  });
  it("Given an expired configured or default deadline, refuses a new excuse clearly", async () => {
    const f = await fixture();
    await saveAttendanceEvent(
      { ...f.event, excuseDeadline: new Date(Date.now() - 1000).toISOString() },
      "officer-a",
      { code: f.event.code, revision: 1 },
    );
    const response = await POST(request(f.body), f.ctx);
    expect(response.status).toBe(400);
    expect(await response.text()).toContain("deadline has passed");
    const metadata = await GET(new Request("http://localhost:3002"), f.ctx);
    expect(await metadata.text()).not.toContain("Private");
  });
  it("guards list, preview, decisions and retention cleanup before any data access", async () => {
    auth.guard.mockResolvedValue({
      ok: false,
      error: { code: "unauthorized", message: "Login required" },
    });
    expect((await decide(request({ action: "decide" }))).status).toBe(401);
    auth.guard.mockResolvedValue({ ok: false, error: { code: "forbidden", message: "No access" } });
    expect((await decide(request({ action: "purge-expired-attachments" }))).status).toBe(403);
    auth.access.mockRejectedValue(new Error("Forbidden"));
    await expect(
      adminGet(
        new Request("http://localhost:3002/api/admin/event-attendance/excuses?code=x&attachment=x"),
      ),
    ).rejects.toThrow("Forbidden");
  });
  it("keeps attachments private, previews through admin only, and expires then purges them", async () => {
    const f = await fixture();
    const bytes = Buffer.from("%PDF-1.7\nsynthetic evidence\n%%EOF");
    const { excuse, receipt } = await submitted(f, {
      attachment: { contentType: "application/pdf", base64: bytes.toString("base64") },
    });
    expect(JSON.stringify(receipt)).not.toContain("attachment");
    const url = `http://localhost:3002/api/admin/event-attendance/excuses?code=${f.event.code}&attachment=${excuse.id}`;
    const preview = await adminGet(new Request(url));
    expect(preview.status).toBe(200);
    expect(Buffer.from(await preview.arrayBuffer())).toEqual(bytes);
    expect(preview.headers.get("content-security-policy")).toContain("sandbox");
    const stored = excuseMemory.entries.get(excuse.id)!;
    stored.createdAt = new Date(Date.now() - 31 * 86400_000).toISOString();
    expect((await adminGet(new Request(url))).status).toBe(200);
    stored.status = "Approved";
    stored.decision = {
      actor: "officer-a",
      reason: "Approved.",
      approved: true,
      at: new Date(Date.now() - 31 * 86400_000).toISOString(),
    };
    expect((await adminGet(new Request(url))).status).toBe(400);
    const purge = await decide(
      request({ action: "purge-expired-attachments", code: f.event.code }),
    );
    expect(await purge.json()).toEqual({ removed: 1 });
    expect(excuseMemory.entries.get(excuse.id)).not.toHaveProperty("attachment");
  });
  it("refuses content spoofing, malformed and oversized file and HTTP bodies", async () => {
    const f = await fixture();
    expect(() =>
      parseExcuseFile({
        contentType: "image/png",
        base64: Buffer.from("<script>bad</script>").toString("base64"),
      }),
    ).toThrow();
    expect(() => parseExcuseFile({ contentType: "image/svg+xml", base64: "AAAA" })).toThrow();
    expect(() => parseExcuseFile({ contentType: "application/pdf", base64: "YQ===" })).toThrow();
    expect(() =>
      parseExcuseFile({
        contentType: "application/pdf",
        base64: Buffer.alloc(MAX_EXCUSE_FILE + 1).toString("base64"),
      }),
    ).toThrow();
    const oversized = new Request("http://localhost:3002", {
      method: "POST",
      headers: { "Content-Length": String(MAX_EXCUSE_BODY + 1) },
      body: "{}",
    });
    expect((await POST(oversized, f.ctx)).status).toBe(400);
    expect((await POST(request({ ...f.body, consent: false }), f.ctx)).status).toBe(400);
    expect((await POST(request({ ...f.body, website: "bot" }), f.ctx)).status).toBe(400);
  });
  it("keeps sessions referenced by an excuse during event editing", async () => {
    const f = await fixture();
    await submitted(f);
    await expect(
      saveAttendanceEvent(
        { ...f.event, sessions: [{ ...f.event.sessions[0]!, id: randomUUID() }] },
        "officer-a",
        { code: f.event.code, revision: 1 },
      ),
    ).rejects.toThrow("Sessions with excuses cannot be removed");
  });
});
