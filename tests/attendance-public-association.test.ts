import { randomUUID } from "node:crypto";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { parseAttendanceEvent } from "@/domain/event-attendance";
import { attendanceNotice } from "./fixtures/attendance-privacy";
vi.mock("server-only", () => ({}));
beforeEach(() => {
  vi.resetModules();
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  Reflect.deleteProperty(globalThis, "__fteEventAttendance");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const config = () => ({
  title: "Same title",
  date: "2026-10-25",
  venue: "Hall",
  description: "",
  status: "open",
  fields: ["name"],
  roster: [],
  privacyNotice: attendanceNotice,
  sessions: [
    {
      id: randomUUID(),
      title: "In",
      opensAt: "2026-10-25T00:00:00Z",
      closesAt: "2026-10-25T04:00:00Z",
    },
  ],
});

it("Given an explicit public-event association, preserves it through rename and clears it on sandbox deletion", async () => {
  const { getAdminStore } = await import("@/server/admin/get-store");
  const { saveAttendanceEvent, getAttendanceEvent } = await import(
    "@/server/event-attendance/store"
  );
  const store = getAdminStore();
  const term = await store.getCurrentTerm();
  const ctx = { actor: "synthetic", requestId: "association" };
  const created = await store.createEvent(
    {
      termId: term.id,
      title: "Same title",
      slug: "association-test",
      date: "2026-10-25",
      location: "Hall",
      summary: "Synthetic event",
      article: [],
      images: [],
    },
    ctx,
  );
  if (!created.ok) throw new Error(created.error.message);
  const association = created.data.id;
  // Draft events can be associated before their public page is published.
  const linked = await saveAttendanceEvent(
    parseAttendanceEvent({ ...config(), publicEventId: association }),
    "synthetic",
  );
  expect((await getAttendanceEvent(linked.code))?.publicEventId).toBe(association);
  const renamed = await store.updateEvent(
    association,
    { title: "Renamed event" },
    { ...ctx, expectedUpdatedAt: created.data.updatedAt },
  );
  expect(renamed.ok).toBe(true);
  expect((await getAttendanceEvent(linked.code))?.publicEventId).toBe(association);
  const current = (await store.getAdminEvent(association))!;
  expect(
    (
      await store.deleteEvent(association, {
        ...ctx,
        reason: "Remove synthetic event",
        expectedUpdatedAt: current.updatedAt,
      })
    ).ok,
  ).toBe(true);
  expect((await getAttendanceEvent(linked.code))?.publicEventId).toBeNull();
});

it("Given an invalid association, rejects it instead of matching title or date", async () => {
  const { saveAttendanceEvent } = await import("@/server/event-attendance/store");
  await expect(
    saveAttendanceEvent(
      parseAttendanceEvent({ ...config(), publicEventId: "missing" }),
      "synthetic",
    ),
  ).rejects.toThrow(/public event/i);
  expect(parseAttendanceEvent({ ...config(), publicEventId: null }).publicEventId).toBeNull();
  expect(() => parseAttendanceEvent({ ...config(), publicEventId: 12 })).toThrow(/Public event/);
});

it("Given live storage, takes the canonical nullable FK and requests no roster or registration counts for public links", async () => {
  vi.stubEnv("SUPABASE_URL", "https://synthetic.supabase.co");
  vi.stubEnv("SUPABASE_ANON_KEY", "synthetic-anon");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service");
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json([
        {
          id: randomUUID(),
          code: "a".repeat(32),
          revision: 1,
          public_event_id: null,
          data: { ...config(), publicEventId: "stale", pinSecret: "private" },
        },
      ]),
    )
    .mockResolvedValueOnce(Response.json([]));
  vi.stubGlobal("fetch", fetch);
  const { getAttendanceEvent, listPublicAttendanceLinks } = await import(
    "@/server/event-attendance/store"
  );
  expect((await getAttendanceEvent("a".repeat(32)))?.publicEventId).toBeNull();
  await listPublicAttendanceLinks();
  const query = String(fetch.mock.calls[1]![0]);
  expect(query).toContain("public_event_id");
  expect(query).not.toMatch(/select=\*|roster|pinSecret|records|registrations/);
});
