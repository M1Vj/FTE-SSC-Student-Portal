import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminMeeting } from "@/domain/admin-data";
import type { AdminResult } from "@/server/admin/result";
import type { MutationCtx } from "@/server/admin/store";

vi.mock("server-only", () => ({}));
const stamp = "2026-10-01T00:00:00.000Z";
const ctx: MutationCtx = {
  actor: "test@example.invalid",
  requestId: "held-first-entry",
  expectedUpdatedAt: stamp,
};
type Request = { path: string; method: string; body?: Record<string, unknown>; ctx?: MutationCtx };

async function setup(recorded = false, date = "2020-01-01") {
  const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
  const store = new SupabaseAdminStore("https://example.invalid", "synthetic-unit-key");
  const boundary = store as unknown as {
    currentTermId: () => Promise<string>;
    request: (input: Request) => Promise<{ ok: boolean; status: number; data: unknown }>;
    refreshedMeetingResult: (id: string) => Promise<AdminResult<AdminMeeting>>;
  };
  vi.spyOn(boundary, "currentTermId").mockResolvedValue("term-test");
  const request = vi.spyOn(boundary, "request").mockImplementation(async ({ path }) => {
    const data = path.startsWith("meetings?")
      ? [
          {
            id: "meeting-test",
            title: "Held",
            label: "Held",
            meeting_date: date,
            time_label: "",
            location: "",
            meeting_type: "Regular",
            agenda: [],
            updated_at: stamp,
          },
        ]
      : path.startsWith("officers?")
        ? [
            {
              id: "officer-test",
              name: "Officer A",
              position: "President",
              committee: "",
              email: "",
              office_hours: "",
              active: true,
            },
          ]
        : path.startsWith("meeting_attendance?")
          ? recorded
            ? [{ meeting_id: "meeting-test", officer_id: "officer-test", status: "Late" }]
            : []
          : path === "rpc/admin_correct_meeting"
            ? [
                {
                  id: "meeting-test",
                  title: "Held",
                  label: "Held",
                  meeting_date: date,
                  time_label: "",
                  location: "",
                  meeting_type: "Regular",
                  agenda: [],
                  updated_at: "2026-10-01T00:00:01.000Z",
                },
              ]
            : [{ meeting_id: "meeting-test", officer_id: "officer-test", status: "Present" }];
    return { ok: true, status: 200, data };
  });
  vi.spyOn(store, "getAdminSettings").mockResolvedValue({ allowCorrections: false });
  vi.spyOn(boundary, "refreshedMeetingResult").mockResolvedValue({
    ok: true,
    mode: "live",
    data: { id: "meeting-test", updatedAt: "2026-10-01T00:00:01.000Z" } as AdminMeeting,
  });
  return { store, boundary, request };
}

describe("Supabase Held first entries", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("writes a blank officer with an atomic expected-version check and no reason", async () => {
    const { store, request } = await setup();
    expect(await store.setAttendance("meeting-test", "officer-test", "Present", ctx)).toMatchObject(
      { ok: true },
    );
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "rpc/admin_correct_meeting",
        body: {
          p_meeting_id: "meeting-test",
          p_term_id: "term-test",
          p_patch: null,
          p_attendance: [{ officer_id: "officer-test", status: "Present" }],
          p_expected_updated_at: stamp,
          p_actor: ctx.actor,
          p_request_id: ctx.requestId,
          p_reason: null,
        },
      }),
    );
    expect(request).not.toHaveBeenCalledWith(
      expect.objectContaining({ path: "rpc/admin_set_meeting_attendance" }),
    );
    expect(store.getAdminSettings).not.toHaveBeenCalled();
  });

  it("refuses a recorded status with the correction error", async () => {
    const { store, request } = await setup(true);
    expect(await store.setAttendance("meeting-test", "officer-test", "Present", ctx)).toMatchObject(
      {
        ok: false,
        error: {
          code: "invalid_input",
          message: expect.stringMatching(/correction with a reason/),
        },
      },
    );
    expect(request.mock.calls.filter(([input]) => input.method === "POST")).toHaveLength(0);
  });

  it("retains the reasoned correction route for a recorded status", async () => {
    const { store } = await setup(true);
    vi.spyOn(store, "getAdminSettings").mockResolvedValue({ allowCorrections: true });
    const correct = vi
      .spyOn(store, "correctEntity")
      .mockResolvedValue({ ok: false, error: { code: "conflict", message: "Concurrent update" } });
    const context = { ...ctx, reason: "Checked the original attendance sheet" };
    await store.setAttendance("meeting-test", "officer-test", "Present", context);
    expect(correct).toHaveBeenCalledWith(
      "meeting",
      "meeting-test",
      { attendance: [{ officerId: "officer-test", status: "Present" }] },
      context,
    );
  });

  it("returns conflict when a competing writer changes the meeting under the lock", async () => {
    const { store, request } = await setup();
    const original = request.getMockImplementation()!;
    request.mockImplementation(async (input) =>
      input.path === "rpc/admin_correct_meeting"
        ? { ok: true, status: 200, data: [] }
        : original(input),
    );
    expect(await store.setAttendance("meeting-test", "officer-test", "Excused", ctx)).toMatchObject(
      {
        ok: false,
        error: { code: "conflict", message: "Someone changed this item. Reload and review." },
      },
    );
  });

  it("fails closed when the existing-row read fails", async () => {
    const { store, request } = await setup();
    const original = request.getMockImplementation()!;
    request.mockImplementation(async (input) =>
      input.path.startsWith("meeting_attendance?")
        ? { ok: false, status: 500, data: null }
        : original(input),
    );
    expect(await store.setAttendance("meeting-test", "officer-test", "Present", ctx)).toMatchObject(
      { ok: false, error: { code: "upstream_error" } },
    );
    expect(request.mock.calls.filter(([input]) => input.method === "POST")).toHaveLength(0);
  });

  it("requires a rendered version for a Held first entry", async () => {
    const { store, request } = await setup();
    expect(
      await store.setAttendance("meeting-test", "officer-test", "Present", {
        actor: ctx.actor,
        requestId: ctx.requestId,
      }),
    ).toMatchObject({ ok: false, error: { fieldErrors: { version: expect.any(String) } } });
    expect(request.mock.calls.filter(([input]) => input.method === "POST")).toHaveLength(0);
  });

  it("asks the caller to reload when the ordinary RPC returns a conflict", async () => {
    const { store, boundary, request } = await setup(true, "2099-01-01");
    const original = request.getMockImplementation()!;
    request.mockImplementation(async (input) =>
      input.path === "rpc/admin_set_meeting_attendance"
        ? { ok: false, status: 409, data: { code: "PT409" } }
        : original(input),
    );
    expect(await store.setAttendance("meeting-test", "officer-test", "Present", ctx)).toMatchObject(
      {
        ok: false,
        error: { code: "conflict", message: expect.stringContaining("Reload and review") },
      },
    );
    expect(request.mock.calls.filter(([input]) => input.method === "POST")).toHaveLength(1);
    expect(boundary.refreshedMeetingResult).not.toHaveBeenCalled();
  });

  it("keeps upcoming attendance on its normal RPC", async () => {
    const { store, request } = await setup(true, "2099-01-01");
    expect(await store.setAttendance("meeting-test", "officer-test", "Present", ctx)).toMatchObject(
      { ok: true },
    );
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({ path: "rpc/admin_set_meeting_attendance" }),
    );
  });
});
