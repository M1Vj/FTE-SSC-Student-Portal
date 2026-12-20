import { describe, expect, it } from "vitest";
import { formatRelativeTime } from "@/components/admin/dashboard/dashboard-data";

describe("dashboard recent activity date labels", () => {
  const now = Date.parse("2026-12-16T00:00:00.000Z");

  it.each([
    { occurredAt: "2026-12-01T20:00:00.000Z", expected: "2 Dec 2026" },
    { occurredAt: "2026-12-02T04:00:00+08:00", expected: "2 Dec 2026" },
    { occurredAt: "2026-12-01", expected: "1 Dec 2026" },
    { occurredAt: "2026-12-09T00:00:00Z", expected: "9 Dec 2026" },
    { occurredAt: "2026-12-09T00:00:01Z", expected: "6 days ago" },
    { occurredAt: "2026-12-15T00:00:00Z", expected: "yesterday" },
    { occurredAt: "2026-12-15T23:59:00Z", expected: "1 min ago" },
    { occurredAt: "not-a-date", expected: "recently" },
  ])("labels $occurredAt as $expected", ({ occurredAt, expected }) => {
    expect(formatRelativeTime(occurredAt, now)).toBe(expected);
  });
});
