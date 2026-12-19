import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { storyTermLabel } from "../src/domain/project-story-label";

describe("project story term labels", () => {
  it("uses the story's resolved term fields without a publication lookup", () => {
    expect(
      storyTermLabel({
        academicYear: "2025–2026",
        name: "Second Semester",
      }),
    ).toBe("Second Semester · AY 2025–26");
  });
});
