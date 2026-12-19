import { publicPublication } from "../src/domain/amount-masking";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { CURRENT_PUBLICATION as RAW_CURRENT_PUBLICATION } from "@/domain/public-board-fixture";
import type { PublicProjectCard as TermProjectPublication } from "@/domain/amount-masking";
import {
  carouselProjects,
  carouselResetState,
  carouselSelectionIndex,
  carouselWheelDelta,
} from "@/components/public/reference-projects-carousel";

const CURRENT_PUBLICATION = publicPublication(RAW_CURRENT_PUBLICATION, "off");

const sourceProject = CURRENT_PUBLICATION.projects[0]!;
const searchableProject: TermProjectPublication & { committee: string } = {
  ...sourceProject,
  id: "handoff-search-project",
  title: "Lakeside Study Hub",
  name: "Learning Lounge",
  summary: "Quiet spaces for peer learning",
  status: "Ongoing",
  details: {
    ...sourceProject.details!,
    owner: "Teacher Education",
  },
  committee: "Learning Resources Committee",
};

describe("carouselProjects search parity", () => {
  it.each([
    ["title", "lakeside study"],
    ["name", "learning lounge"],
    ["summary", "peer learning"],
    ["owner", "teacher education"],
    ["committee", "learning resources"],
    ["status label", "ongoing"],
  ])("searches %s case-insensitively", (_field, query) => {
    expect(carouselProjects([searchableProject], "All", query)).toEqual([searchableProject]);
  });

  // Round-9 review: a project may omit committee, summary or owner entirely.
  // The optional chain short-circuits the WHOLE expression, so a nullish field
  // yields undefined (falsy, no match) instead of throwing; this pins it.
  it("tolerates a project with every optional field missing", () => {
    const sparse = {
      id: "sparse-project",
      title: "Reading Corners",
      name: "reading-corners",
      status: "Ongoing",
    } as unknown as Parameters<typeof carouselProjects>[0][number];

    expect(() => carouselProjects([sparse], "All", "committee-owner")).not.toThrow();
    expect(carouselProjects([sparse], "All", "committee-owner")).toEqual([]);
    expect(carouselProjects([sparse], "All", "reading")).toEqual([sparse]);
  });

  it("keeps status filtering active while searching the status label", () => {
    expect(carouselProjects([searchableProject], "Completed", "ongoing")).toEqual([]);
  });

  it("preserves the selected project when it remains in the filtered results", () => {
    const results = [{ ...searchableProject, id: "another-project" }, searchableProject];

    expect(carouselSelectionIndex(results, searchableProject.id)).toBe(1);
  });

  it("selects the first result when filtering removes the selected project", () => {
    const results = [{ ...searchableProject, id: "another-project" }];

    expect(carouselSelectionIndex(results, searchableProject.id)).toBe(0);
  });

  it("resolves Reset filters against the final all-project list", () => {
    const projects = [
      { ...searchableProject, id: "reset-completed", status: "Completed" as const },
      { ...searchableProject, id: "reset-first-ongoing" },
      searchableProject,
    ];

    expect(carouselResetState(projects, searchableProject.id)).toEqual({
      filter: "All",
      query: "",
      activeIndex: 2,
    });
  });

  it("selects the first all-project result when reset has no surviving selection", () => {
    expect(carouselResetState([searchableProject], "missing-project")).toEqual({
      filter: "All",
      query: "",
      activeIndex: 0,
    });
  });

  it("uses the larger horizontal delta for trackpad gestures", () => {
    expect(
      carouselWheelDelta(
        { ctrlKey: false, metaKey: false, deltaX: 32, deltaY: -8, deltaMode: 0 },
        100,
      ),
    ).toBe(32);
  });

  it("leaves vertical wheel deltas to page scrolling (B4)", () => {
    expect(
      carouselWheelDelta(
        { ctrlKey: false, metaKey: false, deltaX: 6, deltaY: -42, deltaMode: 0 },
        100,
      ),
    ).toBeNull();
  });

  it("normalizes line and page wheel modes for horizontal deltas", () => {
    expect(
      carouselWheelDelta(
        { ctrlKey: false, metaKey: false, deltaX: 2, deltaY: 0, deltaMode: 1 },
        100,
      ),
    ).toBe(44);
    expect(
      carouselWheelDelta(
        { ctrlKey: false, metaKey: false, deltaX: -1, deltaY: 0, deltaMode: 2 },
        100,
      ),
    ).toBe(-85);
    expect(
      carouselWheelDelta(
        { ctrlKey: false, metaKey: false, deltaX: 0, deltaY: 2, deltaMode: 1 },
        100,
      ),
    ).toBeNull();
  });

  it.each([
    ["Ctrl", true, false],
    ["Command", false, true],
  ])("leaves %s wheel zoom gestures available to the browser", (_key, ctrlKey, metaKey) => {
    expect(
      carouselWheelDelta({ ctrlKey, metaKey, deltaX: 0, deltaY: 60, deltaMode: 0 }, 100),
    ).toBeNull();
  });
});

describe("projects section footer (owner 2026-09-26)", () => {
  const source = readFileSync(
    path.join(process.cwd(), "src/components/public/reference-projects-carousel.tsx"),
    "utf8",
  );

  it("drops the All Projects button and progress line", () => {
    expect(source).not.toContain("allProjectsBtn");
    expect(source).not.toContain("project-showcase-progress");
  });

  it("keeps the empty-state reset and term-aware project links", () => {
    expect(source).toContain("function resetFilters()");
    expect(source).toContain("carouselResetState(publication.projects, selectedProjectId)");
    expect(source).toContain("/projects/${project.slug}?term=${encodeURIComponent(term.slug)}");
    expect(
      carouselResetState(
        [
          { ...searchableProject, id: "footer-reset-completed", status: "Completed" as const },
          searchableProject,
        ],
        searchableProject.id,
      ),
    ).toEqual({ filter: "All", query: "", activeIndex: 1 });
  });
});
