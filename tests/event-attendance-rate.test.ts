import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/auth/local-auth", () => ({
  trustedClientThrottleKey: () => "synthetic-campus-nat",
}));
import { attendanceRate } from "@/server/event-attendance/rate";
describe("campus registration crowd limits", () => {
  it("allows 2,000 distinct students plus retries, including the required first 200, on one NAT", () => {
    const now = Date.now();
    const headers = new Headers();
    for (let i = 0; i < 2000; i++)
      expect(attendanceRate(headers, now, "event", `S-${i}`)).toBe(true);
    for (let i = 0; i < 400; i++)
      expect(attendanceRate(headers, now, "event", `S-${i}`)).toBe(true);
    for (let i = 0; i < 10; i++) expect(attendanceRate(headers, now, "event", "S-0")).toBe(true);
    expect(attendanceRate(headers, now, "event", "S-0")).toBe(false);
  });
});
