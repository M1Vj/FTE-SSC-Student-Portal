import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pendingPaymentForTerm } from "@/server/payments/store";
import { pendingExcuseEventCode } from "@/server/event-attendance/excuses";
import { parseSubmissionFilters } from "@/domain/payments";

const backend = vi.hoisted(() => ({ live: false }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/event-attendance/excuse-attachments", () => ({}));
vi.mock("@/server/event-attendance/passes", () => ({}));
vi.mock("@/lib/supabase/env", () => ({
  getSupabaseEnv: () => (backend.live ? { url: "https://fixture.invalid" } : null),
  hasAnySupabaseConfiguration: () => backend.live,
}));
vi.mock("@/lib/supabase/service-role", () => ({
  readServiceRoleKey: () => (backend.live ? "synthetic" : null),
}));

const term = { id: "term-1", startsOn: "2032-06-01", endsOn: "2032-07-31" };
const id = "00000000-0000-4000-8000-000000000001";
const code = "a".repeat(32);
const transport = vi.fn<(url: string) => Promise<Response>>();

beforeEach(() => {
  backend.live = false;
  vi.stubEnv("NODE_ENV", "development");
  vi.stubGlobal("fetch", transport.mockReset());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("dashboard payment reviews", () => {
  it("requires a pending submission and an existing payable in scope", async () => {
    const payable = { id, termId: term.id, councilId: "fte-ssc" };
    const submission = {
      payableId: id,
      paymentStatus: "pending",
      createdAt: "2032-06-30T00:00:00Z",
      proofPath: "PRIVATE",
    };
    const state = { payables: [payable], submissions: [submission] };
    vi.stubGlobal("__ftePaymentsSandbox", state);
    expect(await pendingPaymentForTerm(term)).toEqual({ payableId: id, unassigned: false });
    submission.paymentStatus = "verified";
    expect(await pendingPaymentForTerm(term)).toBeNull();
    submission.paymentStatus = "pending";
    payable.termId = "other";
    expect(await pendingPaymentForTerm(term)).toBeNull();
    payable.termId = term.id;
    payable.councilId = "other";
    expect(await pendingPaymentForTerm(term)).toBeNull();
    state.payables = [];
    expect(await pendingPaymentForTerm(term)).toBeNull();
    expect(transport).not.toHaveBeenCalled();
  });

  it.each([
    ["2032-05-31T15:59:59.999Z", false],
    ["2032-05-31T16:00:00.000Z", true],
    ["2032-07-31T15:59:59.999Z", true],
    ["2032-07-31T16:00:00.000Z", false],
  ] as const)(
    "distinguishes unassigned payments submitted in the Manila term at %s",
    async (createdAt, inside) => {
      vi.stubGlobal("__ftePaymentsSandbox", {
        payables: [{ id }],
        submissions: [{ payableId: id, paymentStatus: "pending", createdAt }],
      });
      expect(await pendingPaymentForTerm(term)).toEqual(
        inside ? { payableId: id, unassigned: true } : null,
      );
    },
  );

  it("prefers the mapped payable and stops before the fallback read", async () => {
    backend.live = true;
    transport.mockResolvedValueOnce(Response.json([{ id }]));
    expect(await pendingPaymentForTerm(term)).toEqual({ payableId: id, unassigned: false });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("requests one payable ID and only falls back to the bounded unassigned window when empty", async () => {
    backend.live = true;
    transport
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json([{ id }]));
    expect(await pendingPaymentForTerm(term)).toEqual({ payableId: id, unassigned: true });
    const queries = transport.mock.calls.map(([url]) => new URL(url).searchParams);
    expect(queries).toHaveLength(2);
    for (const query of queries) {
      expect(query.get("select")).toBe("id,council_payment_submissions!inner()");
      expect(query.get("council_payment_submissions.payment_status")).toBe("eq.pending");
      expect(query.get("limit")).toBe("1");
    }
    expect(queries[0].get("config->>termId")).toBe("eq.term-1");
    expect(queries[0].get("config->>councilId")).toBe("eq.fte-ssc");
    expect(queries[1].get("config->>termId")).toBe("is.null");
    expect(queries[1].get("config->>councilId")).toBe("is.null");
    expect(queries[1].getAll("council_payment_submissions.created_at")).toEqual([
      "gte.2032-05-31T16:00:00.000Z",
      "lt.2032-07-31T16:00:00.000Z",
    ]);
    expect(parseSubmissionFilters(new URLSearchParams("status=pending")).status).toBe("pending");
  });
});

describe("dashboard excuse reviews", () => {
  it.each([
    ["Submitted", term.startsOn, true],
    ["Appealed", term.endsOn, true],
    ["Approved", term.startsOn, false],
    ["Rejected", term.startsOn, false],
    ["Appeal approved", term.startsOn, false],
    ["Submitted", "2032-05-31", false],
    ["Appealed", "2032-08-01", false],
    ["Submitted", null, false],
  ] as const)(
    "checks %s against the event date %s and skips orphaned requests",
    async (status, date, waiting) => {
      vi.resetModules();
      const events = new Map();
      if (date) events.set(id, { id, code, date, roster: ["PRIVATE"] });
      vi.stubGlobal("__fteEventAttendance", { events });
      vi.stubGlobal("__fteExcuses", {
        entries: new Map([["request", { eventId: id, status, reason: "PRIVATE" }]]),
      });
      const store = await import("@/server/event-attendance/excuses");
      expect(await store.pendingExcuseEventCode(term)).toBe(waiting ? code : null);
      expect(transport).not.toHaveBeenCalled();
    },
  );

  it("does not construct a link from an invalid event code", async () => {
    backend.live = true;
    transport.mockResolvedValueOnce(Response.json([{ code: "PRIVATE" }]));
    await expect(pendingExcuseEventCode(term)).rejects.toThrow("Invalid attendance event code");
  });

  it("projects one event code with the default review statuses and both date bounds", async () => {
    backend.live = true;
    transport.mockResolvedValueOnce(Response.json([{ code }]));
    expect(await pendingExcuseEventCode(term)).toBe(code);
    expect(transport).toHaveBeenCalledTimes(1);
    const query = new URL(transport.mock.calls[0][0]).searchParams;
    expect(query.get("select")).toBe("code,event_attendance_excuses!inner()");
    expect(query.get("event_attendance_excuses.data->>status")).toBe("in.(Submitted,Appealed)");
    expect(query.getAll("data->>date")).toEqual(["gte.2032-06-01", "lte.2032-07-31"]);
    expect(query.get("limit")).toBe("1");
  });
});

it("treats malformed destinations and storage errors as unavailable", async () => {
  backend.live = true;
  transport
    .mockResolvedValueOnce(Response.json([{}]))
    .mockResolvedValueOnce(Response.json({ error: "PRIVATE" }, { status: 503 }));
  await expect(pendingPaymentForTerm(term)).rejects.toThrow("Invalid payable ID");
  await expect(pendingExcuseEventCode(term)).rejects.toThrow("Attendance storage is unavailable");
  expect(transport).toHaveBeenCalledTimes(2);
});
