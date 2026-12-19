import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { registerPass } from "@/server/event-attendance/passes";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
describe("public receipt on the database transport", () => {
  it("never projects canonical RPC identity into the anonymous response", async () => {
    vi.stubEnv("SUPABASE_URL", "https://synthetic.supabase.co");
    vi.stubEnv("SUPABASE_ANON_KEY", "synthetic-anon");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service");
    const event = {
      id: randomUUID(),
      code: "a".repeat(32),
      revision: 1,
      fields: ["name", "program"],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(event))
      .mockImplementationOnce((_url, init) => {
        const candidate = JSON.parse(init.body).p_registration;
        return Promise.resolve(
          Response.json({
            ...candidate,
            student: {
              studentId: "S-01",
              name: "PRIVATE CANONICAL",
              program: "PRIVATE PROGRAM",
              college: "PRIVATE COLLEGE",
            },
          }),
        );
      });
    vi.stubGlobal("fetch", fetchMock);
    const receipt = await registerPass(
      event.code,
      { studentId: "S-01", name: "Submitted Name", program: "Submitted Program" },
      randomBytes(32).toString("base64url"),
    );
    expect(receipt.student).toEqual({ studentId: "••••01", name: "S•••", program: "S•••" });
    expect(JSON.stringify(receipt)).not.toContain("PRIVATE");
    expect(fetchMock.mock.calls[0]![0]).toContain("rpc/public_event_attendance");
    expect(fetchMock.mock.calls[1]![0]).toContain("rpc/register_event_pass");
  });
  it("keeps the roster-name check before uniqueness and insertion in the unapplied SQL", () => {
    const sql = readFileSync("supabase/migrations/20261024000202_event_passes.sql", "utf8");
    const check = sql.indexOf("normalize(coalesce(p_registration->'student'->>'name'");
    expect(check).toBeGreaterThan(0);
    expect(check).toBeLessThan(
      sql.indexOf("select * into r from public.event_attendance_registrations where event_id=e.id"),
    );
    expect(
      sql.slice(check, sql.indexOf("canonical:=(p_registration->'student')||canonical")),
    ).toContain("bring your physical school ID to the attendance desk.");
  });
});
