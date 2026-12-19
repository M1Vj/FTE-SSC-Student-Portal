import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { syncAttempts } from "@/server/event-attendance/passes";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("sends 50 queued attempts in one database RPC and preserves ordered per-item acknowledgements", async () => {
  vi.stubEnv("SUPABASE_URL", "https://synthetic.supabase.co");
  vi.stubEnv("SUPABASE_ANON_KEY", "synthetic-anon");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service");
  const eventId = randomUUID();
  const attempts = Array.from({ length: 50 }, () => ({
    attemptId: randomUUID(),
    eventId,
    sessionId: randomUUID(),
    registrationId: randomUUID(),
    passHash: "a".repeat(64),
    capturedAt: new Date().toISOString(),
    preparedAt: new Date().toISOString(),
    source: "typed" as const,
  }));
  const acks = attempts.map((a) => ({ attemptId: a.attemptId, status: "accepted" as const }));
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json([{ id: eventId, code: "a".repeat(32), revision: 1, data: { status: "open" } }]),
    )
    .mockResolvedValueOnce(Response.json({ acks: [...acks].reverse() }));
  vi.stubGlobal("fetch", fetchMock);
  expect(await syncAttempts("a".repeat(32), attempts, "synthetic-officer")).toEqual(acks);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[1]![0]).toContain("rpc/sync_event_attendance_attempts");
  const body = JSON.parse(fetchMock.mock.calls[1]![1].body);
  expect(body.p_attempts).toHaveLength(50);
  expect(body.p_attempts[0].source).toBe("typed");
});
