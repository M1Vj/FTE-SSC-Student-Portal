import { describe, expect, it } from "vitest";
import { formatPublicDate, formatPublicDateRange } from "@/lib/public-format";
import { academicYearLabel, storyTermLabel } from "@/domain/project-story-label";

describe("public display formats", () => {
  it("uses the semester first and a compact en-dash year range", () => {
    expect(storyTermLabel({ name: "First Semester", academicYear: "2026-2027" })).toBe(
      "First Semester · AY 2026–27",
    );
    expect(storyTermLabel({ name: "Midyear", academicYear: "2025–2026" })).toBe(
      "Midyear · AY 2025–26",
    );
    expect(academicYearLabel("2099-2100")).toBe("2099–2100");
  });

  it.each(["2026-09-03", "03 Sep 2026", "3 Sept 2026", "3 September 2026"])(
    "formats %s without zero padding or Sept",
    (value) => expect(formatPublicDate(value)).toBe("3 Sep 2026"),
  );

  it("uses Manila for timestamp dates and ignores the runtime time zone", () => {
    expect(formatPublicDate("2026-09-02T16:30:00Z")).toBe("3 Sep 2026");
    expect(formatPublicDate("2026-09-03T00:30:00+08:00")).toBe("3 Sep 2026");
    expect(formatPublicDate("2026-09-03T00:30:00-07:00")).toBe("3 Sep 2026");
  });

  it.each(["", "not published", "2026-02-31", "31 Feb 2026", "2026-09-03T00:30:00"])(
    "preserves unavailable or ambiguous input %s",
    (value) => expect(formatPublicDate(value)).toBe(value),
  );

  it("normalizes both ends of date ranges without losing the end date", () => {
    expect(formatPublicDateRange("11 Aug 2026–04 Sep 2026")).toBe("11 Aug 2026–4 Sep 2026");
    expect(formatPublicDateRange("03 Sep 2026 - 05 Sep 2026")).toBe("3 Sep 2026–5 Sep 2026");
    expect(formatPublicDateRange("03 Sep 2026-05 Sep 2026")).toBe("3 Sep 2026–5 Sep 2026");
    expect(formatPublicDateRange("2026-09-03")).toBe("3 Sep 2026");
    expect(formatPublicDateRange("03 Sep 2026−05 Sep 2026")).toBe("3 Sep 2026–5 Sep 2026");
    expect(formatPublicDateRange("2026-09-03 − 2026-09-05")).toBe("3 Sep 2026–5 Sep 2026");
    expect(formatPublicDateRange("2026-09-03T00:30:00-07:00")).toBe("3 Sep 2026");
    expect(formatPublicDateRange("2026-09-03T00:30:00−07:00")).toBe("2026-09-03T00:30:00−07:00");
    expect(formatPublicDateRange("TBD − pending")).toBe("TBD − pending");
    expect(formatPublicDateRange("31 Feb 2026−05 Mar 2026")).toBe("31 Feb 2026−05 Mar 2026");
    expect(formatPublicDateRange("03 Sepjunk 2026−05 Sep 2026")).toBe(
      "03 Sepjunk 2026−05 Sep 2026",
    );
    expect(formatPublicDateRange("03 Sep 2026−05 Septx 2026")).toBe("03 Sep 2026−05 Septx 2026");
    expect(formatPublicDateRange("03 Sept 2026−05 sEpTeMbEr 2026")).toBe("3 Sep 2026–5 Sep 2026");
  });
});
