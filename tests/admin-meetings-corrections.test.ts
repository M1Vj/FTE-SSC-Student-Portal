import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminMeeting } from "@/domain/admin-data";
import type { AdminResult } from "@/server/admin/result";
import { runAttendanceBatches } from "@/components/admin/meetings/attendance-saves";

const actionMocks = vi.hoisted(() => ({
  guardMutation: vi.fn<() => Promise<AdminResult<{ actor: string; requestId: string }>>>(
    async () => ({
      ok: true as const,
      mode: "sandbox" as const,
      data: { actor: "admin@example.test", requestId: "request-action" },
    }),
  ),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: actionMocks.guardMutation }));
vi.mock("@/server/admin/permissions", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/server/admin/permissions")>();
  return {
    ...mod,
    // Reads (history pages) go through getAdminAccess, not the mutation guard.
    getAdminAccess: vi.fn(async () => ({
      isSuperAdmin: true,
      sections: [
        "dashboard",
        "messages",
        "projects",
        "finances",
        "records",
        "meetings",
        "officers",
        "settings",
      ],
      email: "admin@example.test",
      displayName: "admin",
    })),
    requireSuperAdmin: vi.fn(async () => ({
      isSuperAdmin: true,
      sections: [
        "dashboard",
        "messages",
        "projects",
        "finances",
        "records",
        "meetings",
        "officers",
        "settings",
      ],
      email: "admin@example.test",
      displayName: "admin",
    })),
  };
});

const ctx = { actor: "admin@example.test", requestId: "request-test" };
const REASON = "Correcting the attendance log after the sign-in sheet recount";

describe("attendance batch settlement", () => {
  const entries = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      officerId: `officer-${index}`,
      status: "Present" as const,
    }));
  const success = (stamp: string) => ({
    ok: true as const,
    mode: "sandbox" as const,
    data: { updatedAt: stamp } as AdminMeeting,
  });

  it("preserves errors without fieldErrors and stops before another chunk", async () => {
    const rejection = {
      ok: false as const,
      error: { code: "forbidden" as const, message: "Access refused." },
    };
    const submit = vi.fn().mockResolvedValueOnce(rejection).mockResolvedValueOnce(success("fresh"));
    expect(await runAttendanceBatches(entries(101), "loaded", submit)).toEqual(rejection);
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("keeps a later rejection a failure after an earlier chunk saved", async () => {
    const submit = vi
      .fn()
      .mockResolvedValueOnce(success("first"))
      .mockResolvedValueOnce({
        ok: false,
        error: { code: "conflict", message: "This item changed." },
      })
      .mockResolvedValueOnce(success("third"));
    const result = await runAttendanceBatches(entries(201), "loaded", submit);
    expect(result).toMatchObject({ ok: false, error: { code: "conflict", mutationApplied: true } });
    expect(submit).toHaveBeenCalledTimes(2);
    expect(submit.mock.calls[1][1]).toBe("first");
  });

  it("preserves a partial first-chunk failure and every rejected row", async () => {
    const submit = vi.fn().mockResolvedValue({
      ok: false,
      error: {
        code: "invalid_input",
        message: "Officer is inactive.",
        mutationApplied: true,
        fieldErrors: { "officer-9": "Officer is inactive." },
      },
    });
    expect(await runAttendanceBatches(entries(101), "loaded", submit)).toMatchObject({
      ok: false,
      error: { mutationApplied: true, fieldErrors: { "officer-9": "Officer is inactive." } },
    });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("chains real reader versions and caps chunks at 100", async () => {
    const submit = vi
      .fn()
      .mockResolvedValueOnce(success("one"))
      .mockResolvedValueOnce(success("two"))
      .mockResolvedValueOnce(success("three"));
    expect(await runAttendanceBatches(entries(201), "loaded", submit)).toEqual(success("three"));
    expect(submit.mock.calls.map(([chunk, stamp]) => [chunk.length, stamp])).toEqual([
      [100, "loaded"],
      [100, "one"],
      [1, "two"],
    ]);
  });

  it("fails closed without a loaded version or a returned version", async () => {
    const submit = vi.fn().mockResolvedValue(success(""));
    expect(await runAttendanceBatches(entries(1), "", submit)).toMatchObject({ ok: false });
    expect(submit).not.toHaveBeenCalled();
    expect(await runAttendanceBatches(entries(101), "loaded", submit)).toMatchObject({
      ok: false,
      error: { code: "upstream_error", mutationApplied: true },
    });
    expect(submit).toHaveBeenCalledTimes(1);
  });
});

function resetSandbox(): void {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
}

function manilaKey(offsetDays: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(Date.now() + offsetDays * 86_400_000));
}

async function getStore() {
  const { getAdminStore } = await import("@/server/admin/get-store");
  return getAdminStore();
}

async function versionedCtx(id: string) {
  const { readEntityVersion } = await import("@/server/admin/sandbox-store");
  const version = readEntityVersion("meeting", id);
  if (!version) throw new Error(`Expected a version for meeting:${id}.`);
  return { ...ctx, expectedUpdatedAt: version };
}

async function createMeeting(date: string, title: string): Promise<string> {
  const store = await getStore();
  const created = await store.createMeeting(
    { title, date, timeLabel: "", location: "", meetingType: "Regular" },
    ctx,
  );
  if (!created.ok) throw new Error(`Could not seed a meeting: ${created.error.message}`);
  return created.data.id;
}

async function officerIds(count: number): Promise<string[]> {
  const store = await getStore();
  const options = await store.listAttendanceOptions();
  const ids = options.slice(0, count).map((option) => option.id);
  if (ids.length < count) throw new Error("Not enough officers to seed attendance.");
  return ids;
}

function singleForm(
  meetingId: string,
  officerId: string,
  status: string,
  extra?: Record<string, string>,
) {
  const form = new FormData();
  form.set("meetingId", meetingId);
  form.set("officerId", officerId);
  form.set("status", status);
  for (const [key, value] of Object.entries(extra ?? {})) form.set(key, value);
  return form;
}

describe("past-meeting attendance lock (server, no UI)", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_ANON_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    resetSandbox();
    actionMocks.guardMutation.mockReset();
    actionMocks.guardMutation.mockResolvedValue({
      ok: true,
      mode: "sandbox",
      data: { actor: "admin@example.test", requestId: "request-action" },
    });
  });

  it("refuses a Held attendance write with corrections off, even with a reason", async () => {
    const { setAttendanceAction } = await import("@/server/admin/actions/meetings");
    const meetingId = await createMeeting(manilaKey(-30), "Held lock-off meeting");
    const [officerId] = await officerIds(1);
    const store = await getStore();
    expect(await store.getAdminSettings()).toEqual({ allowCorrections: false });

    expect(
      (await store.setAttendance(meetingId, officerId!, "Late", await versionedCtx(meetingId))).ok,
    ).toBe(true);

    const versioned = await versionedCtx(meetingId);
    const result = await setAttendanceAction(
      null,
      singleForm(meetingId, officerId as string, "Present", {
        reason: REASON,
        version: versioned.expectedUpdatedAt,
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
    expect(result.error.fieldErrors?.corrections).toMatch(/corrections/i);

    const meetings = await store.listMeetings();
    const target = meetings.find((meeting) => meeting.id === meetingId);
    const row = target?.attendance.find((entry) => entry.officerId === officerId);
    expect(row?.status).toBe("Late");
  });

  it("records first attendance on Held meetings without corrections or a reason and updates totals", async () => {
    const store = await getStore();
    const meetingId = await createMeeting(manilaKey(-30), "Late first entry");
    const [officerId] = await officerIds(1);
    const before = (await store.listOfficers()).find((officer) => officer.id === officerId)!;
    const result = await store.setAttendance(
      meetingId,
      officerId!,
      "Present",
      await versionedCtx(meetingId),
    );
    expect(result).toMatchObject({ ok: true });
    const reloaded = (await store.listMeetings()).find((meeting) => meeting.id === meetingId)!;
    expect(reloaded.attendance.find((entry) => entry.officerId === officerId)?.status).toBe(
      "Present",
    );
    const after = (await store.listOfficers()).find((officer) => officer.id === officerId)!;
    expect(after.present).toBe(before.present + 1);
    expect(after.total).toBe(before.total + 1);
    expect(
      (await store.listAudit(25)).find((entry) => entry.entityId === `${meetingId}:${officerId}`),
    ).toMatchObject({ action: "attendance.set", before: null });
  });

  it("rejects a concurrent first entry using the stale version and preserves the winner", async () => {
    const store = await getStore();
    const meetingId = await createMeeting(manilaKey(-30), "Concurrent first entry");
    const [officerId] = await officerIds(1);
    const loaded = await versionedCtx(meetingId);
    expect((await store.setAttendance(meetingId, officerId!, "Present", loaded)).ok).toBe(true);
    expect(await store.setAttendance(meetingId, officerId!, "Excused", loaded)).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    const current = (await store.listMeetings()).find((meeting) => meeting.id === meetingId)!;
    expect(current.attendance.find((entry) => entry.officerId === officerId)?.status).toBe(
      "Present",
    );
    expect(
      await store.setAttendance(meetingId, officerId!, "Excused", await versionedCtx(meetingId)),
    ).toMatchObject({
      ok: false,
      error: { message: expect.stringMatching(/correction with a reason/) },
    });
  });

  it("rejects an entire direct Held bulk payload containing a recorded officer", async () => {
    const { setAttendanceBulkAction } = await import("@/server/admin/actions/meetings");
    const store = await getStore();
    const meetingId = await createMeeting(manilaKey(-30), "Mixed first entries");
    const [blank, recorded] = await officerIds(2);
    expect(
      (await store.setAttendance(meetingId, recorded!, "Late", await versionedCtx(meetingId))).ok,
    ).toBe(true);
    const form = new FormData();
    form.set("meetingId", meetingId);
    form.set("version", (await versionedCtx(meetingId)).expectedUpdatedAt);
    form.set(
      "entries",
      JSON.stringify([
        { officerId: blank, status: "Present" },
        { officerId: recorded, status: "Present" },
      ]),
    );
    expect(await setAttendanceBulkAction(null, form)).toMatchObject({
      ok: false,
      error: { message: expect.stringMatching(/correction with a reason/) },
    });
    const current = (await store.listMeetings()).find((meeting) => meeting.id === meetingId)!;
    expect(current.attendance.find((entry) => entry.officerId === blank)?.status).toBe(
      "Not recorded",
    );
    expect(current.attendance.find((entry) => entry.officerId === recorded)?.status).toBe("Late");
  });

  it("fills only blank Held officers in bulk, chaining versions without a reason", async () => {
    const { setAttendanceBulkAction } = await import("@/server/admin/actions/meetings");
    const meetingId = await createMeeting(manilaKey(-30), "Bulk first entries");
    const ids = await officerIds(2);
    const form = new FormData();
    form.set("meetingId", meetingId);
    form.set("version", (await versionedCtx(meetingId)).expectedUpdatedAt);
    form.set("entries", JSON.stringify(ids.map((officerId) => ({ officerId, status: "Present" }))));
    const result = await setAttendanceBulkAction(null, form);
    expect(result).toMatchObject({ ok: true });
    if (result.ok)
      expect(result.data.attendance.filter((entry) => entry.status === "Present")).toHaveLength(2);
  });

  it("refuses a restricted officer before single or bulk attendance reaches the store", async () => {
    const { setAttendanceAction, setAttendanceBulkAction } = await import(
      "@/server/admin/actions/meetings"
    );
    const store = await getStore();
    const write = vi.spyOn(store, "setAttendance");
    actionMocks.guardMutation.mockResolvedValueOnce({
      ok: false,
      error: { code: "forbidden", message: "This section is not available to your account." },
    });
    expect(
      await setAttendanceAction(null, singleForm("MEET-2026-001", "OFF-001", "Present")),
    ).toMatchObject({ ok: false, error: { code: "forbidden" } });
    actionMocks.guardMutation.mockResolvedValueOnce({
      ok: false,
      error: { code: "forbidden", message: "This section is not available to your account." },
    });
    const form = new FormData();
    form.set("meetingId", "MEET-2026-001");
    form.set("entries", JSON.stringify([{ officerId: "OFF-001", status: "Present" }]));
    expect(await setAttendanceBulkAction(null, form)).toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
    expect(write).not.toHaveBeenCalled();
  });

  it("accepts a Held attendance write with corrections on, a valid reason and the version", async () => {
    const { setAttendanceAction } = await import("@/server/admin/actions/meetings");
    const store = await getStore();
    const saved = await store.saveAdminSettings({ allowCorrections: true }, ctx);
    expect(saved.ok).toBe(true);
    const meetingId = await createMeeting(manilaKey(-30), "Held lock-on meeting");
    const [officerId] = await officerIds(1);
    expect(
      (await store.setAttendance(meetingId, officerId!, "Present", await versionedCtx(meetingId)))
        .ok,
    ).toBe(true);
    const versioned = await versionedCtx(meetingId);

    const result = await setAttendanceAction(
      null,
      singleForm(meetingId, officerId as string, "Late", {
        reason: REASON,
        version: versioned.expectedUpdatedAt,
      }),
    );
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.data.attendance.find((entry) => entry.officerId === officerId)?.status).toBe(
      "Late",
    );

    const audit = await store.listAudit(25);
    const entry = audit.find(
      (item) => item.action === "attendance.set" && item.entityId === `${meetingId}:${officerId}`,
    );
    expect(entry?.reason).toBe(REASON);
  });

  it("rejects a Held attendance write with a short reason or a missing version", async () => {
    const { setAttendanceAction } = await import("@/server/admin/actions/meetings");
    const store = await getStore();
    await store.saveAdminSettings({ allowCorrections: true }, ctx);
    const meetingId = await createMeeting(manilaKey(-30), "Held reason-gate meeting");
    const [officerId] = await officerIds(1);
    expect(
      (await store.setAttendance(meetingId, officerId!, "Late", await versionedCtx(meetingId))).ok,
    ).toBe(true);
    const versioned = await versionedCtx(meetingId);

    const shortReason = await setAttendanceAction(
      null,
      singleForm(meetingId, officerId as string, "Present", {
        reason: "too short",
        version: versioned.expectedUpdatedAt,
      }),
    );
    expect(shortReason.ok).toBe(false);
    if (shortReason.ok) return;
    expect(shortReason.error.fieldErrors?.reason).toMatch(/10 characters/);

    const missingVersion = await setAttendanceAction(
      null,
      singleForm(meetingId, officerId as string, "Present", { reason: REASON }),
    );
    expect(missingVersion.ok).toBe(false);
    if (missingVersion.ok) return;
    expect(missingVersion.error.fieldErrors?.version).toBeDefined();
  });

  it("returns conflict for a Held attendance write with a stale version", async () => {
    const { setAttendanceAction, updateMeetingAction } = await import(
      "@/server/admin/actions/meetings"
    );
    const store = await getStore();
    await store.saveAdminSettings({ allowCorrections: true }, ctx);
    const meetingId = await createMeeting(manilaKey(-30), "Held stale-version meeting");
    const [officerId] = await officerIds(1);
    const stale = await versionedCtx(meetingId);

    const details = new FormData();
    details.set("id", meetingId);
    details.set("title", "Held stale-version meeting (edited)");
    details.set("date", manilaKey(-30));
    details.set("timeLabel", "");
    details.set("location", "");
    details.set("meetingType", "Regular");
    details.set("reason", REASON);
    details.set("version", stale.expectedUpdatedAt);
    const edited = await updateMeetingAction(null, details);
    expect(edited.ok).toBe(true);

    const result = await setAttendanceAction(
      null,
      singleForm(meetingId, officerId as string, "Present", {
        reason: REASON,
        version: stale.expectedUpdatedAt,
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("conflict");
  });

  it("locks on the DATE, not on a stored status label", async () => {
    // The DTO derives status from the date, so a past-dated meeting arrives
    // as Held. Pin that: if the lock ever keyed on a stored flag, this write
    // would silently succeed with corrections off.
    const { setAttendanceAction } = await import("@/server/admin/actions/meetings");
    const meetingId = await createMeeting(manilaKey(-1), "Yesterday meeting");
    const [officerId] = await officerIds(1);
    const store = await getStore();
    const before = (await store.listMeetings()).find((meeting) => meeting.id === meetingId);
    expect(before?.status).toBe("Held");
    expect(
      (await store.setAttendance(meetingId, officerId!, "Late", await versionedCtx(meetingId))).ok,
    ).toBe(true);

    const versioned = await versionedCtx(meetingId);
    const result = await setAttendanceAction(
      null,
      singleForm(meetingId, officerId as string, "Present", {
        reason: REASON,
        version: versioned.expectedUpdatedAt,
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
  });

  it.each([0, 30])(
    "keeps today/upcoming attendance writes working without a reason or version (offset %s)",
    async (offset) => {
      const { setAttendanceAction } = await import("@/server/admin/actions/meetings");
      const meetingId = await createMeeting(manilaKey(offset), "Open meeting");
      const [officerId] = await officerIds(1);
      const result = await setAttendanceAction(
        null,
        singleForm(meetingId, officerId as string, "Present"),
      );
      expect(result).toMatchObject({ ok: true });
    },
  );

  it("saves a Held correction for every officer in one bulk call", async () => {
    const { setAttendanceBulkAction } = await import("@/server/admin/actions/meetings");
    const store = await getStore();
    await store.saveAdminSettings({ allowCorrections: true }, ctx);
    const meetingId = await createMeeting(manilaKey(-30), "Held bulk meeting");
    const ids = await officerIds(2);
    const versioned = await versionedCtx(meetingId);

    const form = new FormData();
    form.set("meetingId", meetingId);
    form.set("entries", JSON.stringify(ids.map((officerId) => ({ officerId, status: "Present" }))));
    form.set("reason", REASON);
    form.set("version", versioned.expectedUpdatedAt);
    const result = await setAttendanceBulkAction(null, form);
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    for (const officerId of ids) {
      expect(result.data.attendance.find((entry) => entry.officerId === officerId)?.status).toBe(
        "Present",
      );
    }
    const audit = await store.listAudit(50);
    const reasons = audit
      .filter((item) => item.entityId?.startsWith(`${meetingId}:`))
      .map((item) => item.reason);
    expect(reasons.length).toBe(ids.length);
    expect(new Set(reasons)).toEqual(new Set([REASON]));
  });

  it("preserves a first-row mutation-applied failure instead of promising a safe retry", async () => {
    const { setAttendanceBulkAction } = await import("@/server/admin/actions/meetings");
    const store = await getStore();
    const rejection = {
      ok: false as const,
      error: {
        code: "upstream_error" as const,
        message: "Saved but reader unavailable.",
        mutationApplied: true as const,
      },
    };
    const write = vi.spyOn(store, "setAttendance").mockResolvedValue(rejection);
    vi.spyOn(store, "listMeetings").mockResolvedValue([]);
    const form = new FormData();
    form.set("meetingId", "MEET-2026-001");
    form.set("version", "2026-10-01T00:00:00Z");
    form.set("entries", JSON.stringify([{ officerId: "OFF-001", status: "Present" }]));
    expect(await setAttendanceBulkAction(null, form)).toMatchObject(rejection);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("stops a bulk save when an accepted row lacks its next version", async () => {
    const { setAttendanceBulkAction } = await import("@/server/admin/actions/meetings");
    const store = await getStore();
    vi.spyOn(store, "listMeetings").mockResolvedValue([]);
    const write = vi.spyOn(store, "setAttendance").mockResolvedValue({
      ok: true,
      mode: "sandbox",
      data: { id: "MEET-2026-001", updatedAt: "" } as AdminMeeting,
    });
    const form = new FormData();
    form.set("meetingId", "MEET-2026-001");
    form.set("version", "2026-10-01T00:00:00Z");
    form.set(
      "entries",
      JSON.stringify([
        { officerId: "OFF-001", status: "Present" },
        { officerId: "OFF-002", status: "Late" },
      ]),
    );
    expect(await setAttendanceBulkAction(null, form)).toMatchObject({
      ok: false,
      error: { code: "upstream_error", mutationApplied: true },
    });
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("refuses a Held bulk correction with a stale version before writing anything", async () => {
    const { setAttendanceBulkAction, updateMeetingAction } = await import(
      "@/server/admin/actions/meetings"
    );
    const store = await getStore();
    await store.saveAdminSettings({ allowCorrections: true }, ctx);
    const meetingId = await createMeeting(manilaKey(-30), "Held bulk-stale meeting");
    const ids = await officerIds(2);
    const stale = await versionedCtx(meetingId);

    const details = new FormData();
    details.set("id", meetingId);
    details.set("title", "Held bulk-stale meeting (edited)");
    details.set("date", manilaKey(-30));
    details.set("timeLabel", "");
    details.set("location", "");
    details.set("meetingType", "Regular");
    details.set("version", stale.expectedUpdatedAt);
    // ADV-C1: a Held metadata write is itself a correction, so it carries the
    // reason too. This advances the version so the bulk write below conflicts.
    details.set("reason", REASON);
    expect((await updateMeetingAction(null, details)).ok).toBe(true);

    const form = new FormData();
    form.set("meetingId", meetingId);
    form.set("entries", JSON.stringify(ids.map((officerId) => ({ officerId, status: "Present" }))));
    form.set("reason", REASON);
    form.set("version", stale.expectedUpdatedAt);
    const result = await setAttendanceBulkAction(null, form);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("conflict");

    const meetings = await store.listMeetings();
    const target = meetings.find((meeting) => meeting.id === meetingId);
    expect(target?.attendance.filter((entry) => entry.status !== "Not recorded")).toHaveLength(0);
  });

  it("ignores versions on upcoming attendance writes (live tally last-writer-wins, I3)", async () => {
    const { setAttendanceAction } = await import("@/server/admin/actions/meetings");
    const meetingId = await createMeeting(manilaKey(30), "Upcoming version-ignored meeting");
    const [officerId] = await officerIds(1);
    const versioned = await versionedCtx(meetingId);

    const first = await setAttendanceAction(
      null,
      singleForm(meetingId, officerId as string, "Present", {
        version: versioned.expectedUpdatedAt,
      }),
    );
    expect(first.ok).toBe(true);

    // A stale version on an upcoming meeting still writes: versioning guards
    // the Held correction path, not the live tally.
    const stale = await setAttendanceAction(
      null,
      singleForm(meetingId, officerId as string, "Late", {
        version: versioned.expectedUpdatedAt,
      }),
    );
    expect(stale.ok).toBe(true);
    if (!stale.ok) return;
    expect(stale.data.attendance.find((entry) => entry.officerId === officerId)?.status).toBe(
      "Late",
    );
  });

  it("refuses a Held metadata write without corrections, reason, or version (C1)", async () => {
    const { updateMeetingAction } = await import("@/server/admin/actions/meetings");
    const store = await getStore();
    const meetingId = await createMeeting(manilaKey(-30), "Held metadata lock meeting");
    const stamp = await versionedCtx(meetingId);

    const base = () => {
      const form = new FormData();
      form.set("id", meetingId);
      form.set("title", "Held metadata lock meeting (edited)");
      form.set("date", manilaKey(-30));
      form.set("timeLabel", "");
      form.set("location", "");
      form.set("meetingType", "Regular");
      return form;
    };

    // Corrections off: refused even with reason + version.
    const off = base();
    off.set("reason", REASON);
    off.set("version", stamp.expectedUpdatedAt);
    expect((await updateMeetingAction(null, off)).ok).toBe(false);

    // Corrections on but no reason: refused.
    await store.saveAdminSettings({ allowCorrections: true }, ctx);
    const silent = base();
    silent.set("version", stamp.expectedUpdatedAt);
    const refused = await updateMeetingAction(null, silent);
    expect(refused.ok).toBe(false);
    if (refused.ok) return;
    expect(refused.error.message).toMatch(/reason/i);

    // Corrections on with reason + version: accepted.
    const reasoned = base();
    reasoned.set("reason", REASON);
    reasoned.set("version", stamp.expectedUpdatedAt);
    expect((await updateMeetingAction(null, reasoned)).ok).toBe(true);
  });

  it("routes a live Held attendance write through atomic meeting correction", async () => {
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.invalid", "synthetic-unit-key");
    const boundary = store as unknown as {
      currentTermId: () => Promise<string>;
      request: (input: { path: string }) => Promise<{ ok: true; data: unknown[] }>;
    };
    vi.spyOn(boundary, "currentTermId").mockResolvedValue("term-test");
    vi.spyOn(boundary, "request").mockImplementation(async ({ path }) => ({
      ok: true,
      data: path.startsWith("meetings?")
        ? [
            {
              id: "meeting-test",
              title: "Held meeting",
              label: "Held meeting",
              meeting_date: "2020-01-01",
              time_label: "",
              location: "",
              meeting_type: "Regular",
              agenda: [],
              updated_at: "2026-10-01T00:00:00.000Z",
            },
          ]
        : [
            {
              id: "officer-test",
              name: "Unit officer",
              position: "President",
              committee: "",
              email: "",
              office_hours: "",
              active: true,
            },
          ],
    }));
    vi.spyOn(store, "getAdminSettings").mockResolvedValue({ allowCorrections: true });
    const corrected = vi.spyOn(store, "correctEntity").mockResolvedValue({
      ok: false,
      error: { code: "conflict", message: "A concurrent writer won." },
    });
    const context = { ...ctx, reason: REASON, expectedUpdatedAt: "2026-10-01T00:00:00.000Z" };
    const result = await store.setAttendance("meeting-test", "officer-test", "Present", context);
    expect(corrected).toHaveBeenCalledWith(
      "meeting",
      "meeting-test",
      {
        attendance: [{ officerId: "officer-test", status: "Present" }],
      },
      context,
    );
    expect(result).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(boundary.request).not.toHaveBeenCalledWith(
      expect.objectContaining({ path: "rpc/admin_set_meeting_attendance" }),
    );
  });
});

describe("meeting history pages with a real cursor (11 reasoned writes, no UI)", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_ANON_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    resetSandbox();
    actionMocks.guardMutation.mockReset();
    actionMocks.guardMutation.mockResolvedValue({
      ok: true,
      mode: "sandbox",
      data: { actor: "admin@example.test", requestId: "request-action" },
    });
  });

  // The dialog loader used to hard-null nextCursor, so a meeting with more
  // than one page of history could never be read past page one (v3-lessons
  // 11: "Older events must actually page"). Only reasoned attendance writes
  // become history events (history.ts describeAuditEntry), so the fixture
  // uses eleven corrections of a HELD meeting.
  it("returns a cursor for the second page and disjoint event ids", async () => {
    const { setAttendanceAction } = await import("@/server/admin/actions/meetings");
    const { loadEntityHistoryPageAction } = await import("@/server/admin/actions/history");
    const meetingId = await createMeeting(manilaKey(-30), "History paging meeting");
    const [officerId] = await officerIds(1);
    const store = await getStore();
    await store.saveAdminSettings({ allowCorrections: true }, ctx);
    for (let index = 0; index < 11; index += 1) {
      const versioned = await versionedCtx(meetingId);
      const result = await setAttendanceAction(
        null,
        singleForm(meetingId, officerId as string, index % 2 === 0 ? "Present" : "Late", {
          reason: `Recount ${index + 1} of the sign-in sheet`,
          version: versioned.expectedUpdatedAt,
        }),
      );
      expect(result.ok, `correction ${index + 1} saves`).toBe(true);
    }

    const first = await loadEntityHistoryPageAction("meeting", meetingId, 10);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.data.events).toHaveLength(10);
    expect(first.data.hasOlder, "eleven events span two pages").toBe(true);
    expect(first.data.cursor, "a second page needs a cursor").toBeTruthy();

    const second = await loadEntityHistoryPageAction(
      "meeting",
      meetingId,
      10,
      first.data.cursor ?? undefined,
    );
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.data.events.length).toBeGreaterThan(0);
    const ids = [...first.data.events, ...second.data.events].map((event) => event.id);
    expect(new Set(ids).size, "the cursor never repeats an event").toBe(ids.length);
  });
});

describe("agenda payload integrity (DAL4 round 2, D6)", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_ANON_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    resetSandbox();
    actionMocks.guardMutation.mockReset();
    actionMocks.guardMutation.mockResolvedValue({
      ok: true,
      mode: "sandbox",
      data: { actor: "admin@example.test", requestId: "request-action" },
    });
  });

  it("refuses unreadable agenda JSON instead of silently clearing the topics", async () => {
    const { updateMeetingAction } = await import("@/server/admin/actions/meetings");
    const meetingId = await createMeeting(manilaKey(5), "Agenda integrity meeting");
    const store = await getStore();
    const seeded = await store.updateMeeting(
      meetingId,
      { agenda: [{ time: "9:00 AM", label: "Call to order" }] },
      { ...ctx, expectedUpdatedAt: (await versionedCtx(meetingId)).expectedUpdatedAt },
    );
    expect(seeded.ok).toBe(true);
    if (!seeded.ok) throw new Error("Agenda seed failed.");
    const stamped = await versionedCtx(meetingId);
    const before = (await store.listMeetings()).find((meeting) => meeting.id === meetingId);
    expect(before?.agenda).toHaveLength(1);

    const unreadable = new FormData();
    unreadable.set("id", meetingId);
    unreadable.set("agenda", "{not json");
    unreadable.set("version", stamped.expectedUpdatedAt as string);
    const refused = await updateMeetingAction(null, unreadable);
    expect(refused.ok, "malformed agenda JSON is rejected").toBe(false);
    if (refused.ok) return;
    expect(refused.error.code).toBe("invalid_input");
    expect(refused.error.fieldErrors?.agenda).toBeTruthy();

    // The topics survive the refused write: a parse error must never read as
    // "clear the agenda".
    const after = (await store.listMeetings()).find((meeting) => meeting.id === meetingId);
    expect(after?.agenda, "topics survive a refused write").toHaveLength(1);

    // A deliberate empty array still clears the agenda.
    const clearedForm = new FormData();
    clearedForm.set("id", meetingId);
    clearedForm.set("agenda", "[]");
    clearedForm.set("version", (await versionedCtx(meetingId)).expectedUpdatedAt as string);
    const cleared = await updateMeetingAction(null, clearedForm);
    expect(cleared.ok, "an explicit empty array clears").toBe(true);
    const emptied = (await store.listMeetings()).find((meeting) => meeting.id === meetingId);
    expect(emptied?.agenda).toEqual([]);
  });
});
