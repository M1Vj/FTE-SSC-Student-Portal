import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
vi.mock("server-only", () => ({}));
import { attendanceRate } from "@/server/event-attendance/rate";
describe("attendance security and additive boundaries", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("public limiter bounds the untrusted campus-wide fallback without accepting spoofed IP buckets", () => {
    vi.stubEnv("LOCAL_ADMIN_TRUST_PROXY", "false");
    const now = 1_900_000_000_000;
    for (let i = 0; i < 12000; i++)
      expect(
        attendanceRate(
          new Headers({ "x-forwarded-for": `192.0.2.${i % 250}` }),
          now,
          "event",
          `S-${i}`,
        ),
      ).toBe(true);
    expect(attendanceRate(new Headers(), now, "event", "NEW-STUDENT")).toBe(false);
    expect(attendanceRate(new Headers(), now + 60000, "event", "NEW-STUDENT")).toBe(true);
  });
  it("migration locks down all three tables and transaction RPCs", () => {
    const sql = readFileSync("supabase/migrations/20261024000201_event_attendance.sql", "utf8");
    for (const table of ["events", "records", "audit"])
      expect(sql).toContain(
        `alter table public.event_attendance_${table} enable row level security`,
      );
    expect(sql.match(/from public, anon, authenticated/g)).toHaveLength(3);
    expect(sql).toContain("unique(event_id, session_id, student_id)");
    expect(sql).toContain("for update");
    expect(sql).not.toContain("security definer");
  });
  it("check-in is noindex and absent from existing public registration files", () => {
    expect(readFileSync("app/(site)/attend/[code]/page.tsx", "utf8")).toContain(
      "index: false, follow: false",
    );
    expect(readFileSync("app/sitemap.ts", "utf8")).not.toContain("/attend");
  });
});
