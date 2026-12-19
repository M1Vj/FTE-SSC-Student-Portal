import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseAttendanceEvent, type AttendanceEventInput } from "@/domain/event-attendance";
import { isRequiredStudent, requiredRoster } from "@/domain/event-excuses";
import {
  groupValueCounts,
  visibleGroupValues,
} from "@/components/admin/event-attendance/required-attendees";

const roster = [
  { studentId: "A", name: "A", program: "BSEd", year: "1" },
  { studentId: "B", name: "B", program: "BEEd", year: "2" },
  { studentId: "C", name: "C", program: "BSCS", year: "1" },
  { studentId: "D", name: "D", program: "BSEd", year: "3" },
  { studentId: "E", name: "E", program: "bsed ", year: "2" },
];
const event = (requiredAttendees: unknown) =>
  parseAttendanceEvent({
    title: "Synthetic groups",
    date: "2026-10-25",
    venue: "",
    description: "",
    status: "closed",
    fields: ["name"],
    sessions: [
      {
        id: randomUUID(),
        title: "AM In",
        opensAt: "2026-10-24T00:00:00Z",
        closesAt: "2026-10-24T01:00:00Z",
      },
    ],
    roster,
    requiredAttendees,
  });

describe("F-14 required attendees: OR within a group, AND across groups", () => {
  it("Given BSEd or BEEd and years 1 or 2, requires exactly A, B and E", () => {
    const parsed = event({ mode: "filter", program: ["BSEd", "BEEd"], year: ["1", "2"] });
    expect(parsed.requiredAttendees).toEqual({
      mode: "filter",
      program: ["BSEd", "BEEd"],
      year: ["1", "2"],
    });
    expect(requiredRoster(parsed).map((s) => s.studentId)).toEqual(["A", "B", "E"]);
  });
  it("normalizes a legacy single value, drops blanks and duplicate spellings", () => {
    expect(event({ mode: "filter", program: "BSEd" }).requiredAttendees).toEqual({
      mode: "filter",
      program: ["BSEd"],
    });
    expect(
      event({ mode: "filter", program: ["BSEd", " bsed ", ""], year: [] }).requiredAttendees,
    ).toEqual({ mode: "filter", program: ["BSEd"] });
  });
  it("rejects empty filters, non-string values, oversized lists and control characters", () => {
    for (const bad of [
      { mode: "filter" },
      { mode: "filter", program: [] },
      { mode: "filter", program: [""] },
      { mode: "filter", program: [1] },
      { mode: "filter", program: Array.from({ length: 201 }, (_, i) => `P${i}`) },
      { mode: "filter", program: ["BS\u0007Ed"] },
      { mode: "filter", program: { a: "BSEd" } },
    ])
      expect(() => event(bad), JSON.stringify(bad)).toThrow();
  });
  it("still matches stored legacy scalar rules", () => {
    const legacy = {
      ...event({ mode: "all" }),
      requiredAttendees: { mode: "filter", program: "BSEd" },
    } as unknown as AttendanceEventInput;
    expect(requiredRoster(legacy).map((s) => s.studentId)).toEqual(["A", "D", "E"]);
    expect(isRequiredStudent(legacy, { studentId: "B" })).toBe(false);
  });
});

describe("F-14 checkbox list helpers", () => {
  it("counts distinct values case-insensitively", () => {
    expect(groupValueCounts(roster, "program")).toEqual([
      { label: "BEEd", count: 1 },
      { label: "BSCS", count: 1 },
      { label: "BSEd", count: 3 },
    ]);
  });
  it("filters only the visible values; checked values hidden by the search stay selected", () => {
    const values = Array.from({ length: 14 }, (_, i) => ({ label: `Section ${i + 1}`, count: 1 }));
    expect(visibleGroupValues(values, "")).toHaveLength(14);
    expect(visibleGroupValues(values, "section 1").map((v) => v.label)).toEqual([
      "Section 1",
      "Section 10",
      "Section 11",
      "Section 12",
      "Section 13",
      "Section 14",
    ]);
  });
  it("renders checkbox lists with counts, a find box above 12 values and an N selected count", () => {
    const source = readFileSync(
      "src/components/admin/event-attendance/required-attendees.tsx",
      "utf8",
    );
    expect(source).toContain("<CheckboxField");
    expect(source).not.toContain("<SelectField");
    expect(source).toContain("values.length > 12");
    expect(source).toContain("`Find a ${group.noun}`");
    expect(source).toContain("selected`");
    expect(source).toContain(
      "Leave a group empty to include everyone in it. Students must match every group you fill in.",
    );
  });
});
