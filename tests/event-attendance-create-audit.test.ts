import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AttendanceEventInput } from "@/domain/event-attendance";
vi.mock("server-only", () => ({}));
import { memory, saveAttendanceEvent } from "@/server/event-attendance/store";

const input = (): AttendanceEventInput => ({
  title: "Synthetic create audit",
  date: "2026-10-25",
  venue: "Hall",
  description: "",
  status: "open",
  fields: ["name"],
  sessions: [
    {
      id: randomUUID(),
      title: "AM In",
      opensAt: new Date(Date.now() - 10000).toISOString(),
      closesAt: new Date(Date.now() + 60000).toISOString(),
    },
  ],
  roster: [{ studentId: "C-01", name: "Synthetic Roster Student" }],
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("FSEC-03 event creation is actor-attributed", () => {
  it("Given an officer creates an event in the sandbox, exactly one create audit names them without the PIN secret", async () => {
    const event = await saveAttendanceEvent(input(), "officer:creator");
    const entries = memory.audit.filter((a) => a.eventId === event.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ actor: "officer:creator", action: "create" });
    const snapshot = JSON.stringify(entries[0]);
    expect(snapshot).toContain("Synthetic Roster Student");
    expect(snapshot).not.toContain("pinSecret");
    expect(snapshot).not.toContain(memory.events.get(event.id)!.pinSecret);
    await saveAttendanceEvent({ ...input(), title: "Renamed" }, "officer:editor", event);
    const after = memory.audit.filter((a) => a.eventId === event.id);
    expect(after.map((a) => a.action)).toEqual(["create", "edit"]);
  });

  it("Given SQL transport, creation goes through the service-only RPC with the actor, not a bare insert", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://synthetic.invalid");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "synthetic-anon");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service");
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({ id: body.p_id, code: body.p_code, revision: 1, data: body.p_data }),
      );
    });
    const event = await saveAttendanceEvent(input(), "officer:creator");
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toMatch(/\/rest\/v1\/rpc\/create_event_attendance$/);
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ p_id: event.id, p_code: event.code, p_actor: "officer:creator" });
    expect(event).not.toHaveProperty("pinSecret");
  });

  it("adds a new service-role-only RPC that inserts the event and its create audit together", () => {
    const sql = readFileSync(
      "supabase/migrations/20261025000102_event_attendance_create_audit.sql",
      "utf8",
    );
    expect(sql).toMatch(/create function public\.create_event_attendance\(/);
    expect(sql).toContain("security invoker set search_path = ''");
    expect(sql).toContain("'create'");
    expect(sql).toContain("- 'pinSecret'");
    expect(sql).toMatch(
      /revoke all on function public\.create_event_attendance\(uuid, ?text, ?jsonb, ?text\) from public, ?anon, ?authenticated/,
    );
    expect(sql).toMatch(
      /grant execute on function public\.create_event_attendance\(uuid, ?text, ?jsonb, ?text\) to service_role/,
    );
  });
});
