import { describe, expect, it } from "vitest";
import { attendanceBreakdown } from "@/components/public/officers/attendance-breakdown";

describe("public attendance counting and largest-remainder rounding", () => {
  it("combines Present and Late while retaining excused and unexcused", () => {
    const summary = attendanceBreakdown([
      ...Array(8).fill("Present"),
      "Late",
      "Excused",
      "Unexcused",
      "Unexcused",
    ]);
    expect(summary.categories.map(({ count, percentage }) => [count, percentage])).toEqual([
      [9, 75],
      [1, 8],
      [2, 17],
      [0, 0],
    ]);
  });
  it("does not interpret unrecorded meetings as absence", () => {
    const summary = attendanceBreakdown(Array(8).fill(undefined));
    expect(summary.categories[3]).toMatchObject({
      label: "Not recorded",
      count: 8,
      percentage: 100,
    });
    expect(summary.categories[2].count).toBe(0);
  });
  it("retains aggregate-only unknown statuses", () => {
    expect(
      attendanceBreakdown([], { attendedCount: 5, heldCount: 6 }).categories.map(
        ({ count, percentage }) => [count, percentage],
      ),
    ).toEqual([
      [5, 83],
      [0, 0],
      [0, 0],
      [1, 17],
    ]);
  });
  it("uses detailed statuses with the aggregate held denominator", () => {
    expect(
      attendanceBreakdown(["Present", "Excused"], {
        attendedCount: 1,
        heldCount: 4,
      }).categories.map((c) => c.count),
    ).toEqual([1, 1, 0, 2]);
  });
  it("has no segments when no meetings were held", () => {
    const summary = attendanceBreakdown([]);
    expect(summary.total).toBe(0);
    expect(summary.categories.every((c) => c.count === 0 && c.percentage === 0)).toBe(true);
  });
  it("allocates rounding ties deterministically and sums to exactly 100", () => {
    expect(
      attendanceBreakdown(["Present", "Excused", "Unexcused"]).categories.map((c) => c.percentage),
    ).toEqual([34, 33, 33, 0]);
    for (let present = 0; present < 8; present++)
      for (let excused = 0; excused < 8; excused++)
        for (let unexcused = 0; unexcused < 8; unexcused++) {
          const statuses = [
            ...Array(present).fill("Present"),
            ...Array(excused).fill("Excused"),
            ...Array(unexcused).fill("Unexcused"),
            undefined,
          ];
          const summary = attendanceBreakdown(statuses);
          expect(summary.categories.reduce((sum, c) => sum + c.percentage, 0)).toBe(100);
        }
  });
});
