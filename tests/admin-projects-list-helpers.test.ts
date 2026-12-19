import { describe, expect, it } from "vitest";
import type { Project } from "@/domain/fixture";
import {
  budgetAmounts,
  clampProjectPage,
  countByStatus,
  countByVisibility,
  filterProjects,
  formatPesoShort,
  pageCountFor,
  paginateProjects,
  parsePageNumber,
  parseVisibilityFilter,
  previewSlug,
  projectMetaLine,
  projectPageHref,
  projectPageSizeForWidth,
  projectsListHref,
  resultTextFor,
  shouldRewriteListPage,
  sortProjects,
  validateNewProject,
  PROJECT_PAGE_SIZE,
  PROJECT_PAGE_SIZE_DESKTOP,
} from "@/components/admin/projects/list/projects-helpers";

function project(
  overrides: Partial<Project> & { id: string; slug: string; name: string },
): Project {
  return {
    status: "Ongoing",
    published: true,
    summary: "Summary.",
    ...overrides,
  };
}

const PROJECTS: readonly Project[] = [
  project({ id: "PROJ-2026-002", slug: "garden-lab", name: "Garden Lab", status: "Ongoing" }),
  project({ id: "PROJ-2026-010", slug: "library-nook", name: "Library Nook", status: "Completed" }),
  project({
    id: "PROJ-2025-009",
    slug: "peer-tutoring",
    name: "Peer Tutoring",
    status: "Proposed",
  }),
];

describe("previewSlug", () => {
  it("mirrors the server slug generator", () => {
    expect(previewSlug("Peer Tutoring — 2nd Wave!")).toBe("peer-tutoring-2nd-wave");
  });

  it("returns an empty string when nothing slug-safe remains", () => {
    expect(previewSlug("!!!")).toBe("");
  });

  it("caps the preview at 60 characters", () => {
    expect(previewSlug("a".repeat(80))).toBe("a".repeat(60));
  });
});

describe("validateNewProject", () => {
  it("requires a name and a status", () => {
    expect(validateNewProject({ name: "", status: "", summary: "" })).toEqual({
      name: "Enter a project name",
      status: "Choose a status",
    });
  });

  it("rejects short names, bad slugs and long summaries", () => {
    expect(
      validateNewProject({
        name: "AB",
        status: "Ongoing",
        summary: "x".repeat(281),
        slug: "Bad Slug!",
        slugCustom: true,
      }),
    ).toEqual({
      name: "Use at least 3 characters.",
      slug: "Use lowercase letters, numbers and single hyphens.",
      summary: "Use no more than 280 characters.",
    });
  });

  it("accepts a valid draft", () => {
    expect(
      validateNewProject({
        name: "Library Nook Refresh",
        status: "Proposed",
        summary: "One liner.",
      }),
    ).toEqual({});
  });

  it("requires a custom web address when a name has no slug-safe characters", () => {
    expect(
      validateNewProject({ name: "東京プロジェクト", status: "Proposed", summary: "" }),
    ).toEqual({
      slug: "Add a web address using lowercase letters, numbers and hyphens.",
    });
  });
});

describe("filterProjects", () => {
  it("matches name or ID case-insensitively", () => {
    expect(
      filterProjects(PROJECTS, { q: "lab", status: "all" }).map((entry) => entry.slug),
    ).toEqual(["garden-lab"]);
    expect(
      filterProjects(PROJECTS, { q: "2025-009", status: "all" }).map((entry) => entry.slug),
    ).toEqual(["peer-tutoring"]);
  });

  it("combines status and search", () => {
    expect(filterProjects(PROJECTS, { q: "peer", status: "Proposed" })).toHaveLength(1);
    expect(filterProjects(PROJECTS, { q: "peer", status: "Ongoing" })).toHaveLength(0);
  });

  it("filters by public page visibility", () => {
    // Completed projects default to public; Ongoing and Proposed default to
    // hidden unless explicitly opted in.
    expect(
      filterProjects(PROJECTS, { q: "", status: "all", visibility: "public" }).map(
        (entry) => entry.slug,
      ),
    ).toEqual(["library-nook"]);
    expect(
      filterProjects(PROJECTS, { q: "", status: "all", visibility: "hidden" }).map(
        (entry) => entry.slug,
      ),
    ).toEqual(["garden-lab", "peer-tutoring"]);
    expect(parseVisibilityFilter("public")).toBe("public");
    expect(parseVisibilityFilter("hidden")).toBe("hidden");
    expect(parseVisibilityFilter("everyone")).toBe("any");
  });

  it("counts stay contextual to the other groups", () => {
    expect(countByStatus(PROJECTS, "", "any")).toEqual({ Proposed: 1, Ongoing: 1, Completed: 1 });
    expect(countByStatus(PROJECTS, "peer", "any")).toEqual({
      Proposed: 1,
      Ongoing: 0,
      Completed: 0,
    });
    const visibility = countByVisibility(PROJECTS, "", "all");
    expect(visibility.public + visibility.hidden).toBe(PROJECTS.length);
  });
});

describe("sortProjects", () => {
  it("sorts names A to Z", () => {
    expect(sortProjects(PROJECTS, "name").map((entry) => entry.name)).toEqual([
      "Garden Lab",
      "Library Nook",
      "Peer Tutoring",
    ]);
  });

  it("sorts newest IDs first", () => {
    expect(sortProjects(PROJECTS, "newest").map((entry) => entry.id)).toEqual([
      "PROJ-2026-010",
      "PROJ-2026-002",
      "PROJ-2025-009",
    ]);
  });
});

describe("paginateProjects", () => {
  it("takes 10 rows per page", () => {
    const rows = Array.from({ length: 12 }, (_, index) =>
      project({
        id: `PROJ-2026-${String(index + 1).padStart(3, "0")}`,
        slug: `p-${index}`,
        name: `P ${index}`,
      }),
    );
    expect(paginateProjects(rows, 1, 10)).toHaveLength(10);
    expect(paginateProjects(rows, 2, 10)).toHaveLength(2);
    expect(paginateProjects(rows, 9, 10)).toHaveLength(0);
  });
});

describe("parsePageNumber", () => {
  it("accepts positive decimal pages and defaults malformed or unsafe values", () => {
    expect(parsePageNumber("12")).toBe(12);
    for (const value of [null, "", "0", "-2", "2.5", "3abc", "9007199254740992"]) {
      expect(parsePageNumber(value)).toBe(1);
    }
  });
});

describe("budgetAmounts", () => {
  it("reports the spent share", () => {
    const used = project({
      id: "PROJ-2026-001",
      slug: "a",
      name: "A",
      details: {
        description: "",
        objectives: [],
        owner: "",
        budgetPlannedCents: 200_00,
        budgetSpentCents: 50_00,
        linkedReceipt: "",
        timeline: "",
        sdgs: "",
        currentStatus: "",
        accomplishment: [],
        photos: [],
        documents: [],
      },
    });
    expect(budgetAmounts(used)).toEqual({
      spentCents: 50_00,
      plannedCents: 200_00,
      percent: 25,
      barWidth: 25,
    });
  });

  it("stays honest when no budget is set", () => {
    expect(budgetAmounts(project({ id: "PROJ-2026-001", slug: "a", name: "A" }))).toBeNull();
  });

  it("reports negative planned budgets as unavailable", () => {
    const invalid = project({
      id: "PROJ-2026-001",
      slug: "a",
      name: "A",
      details: {
        description: "",
        objectives: [],
        owner: "",
        budgetPlannedCents: -100,
        budgetSpentCents: 0,
        linkedReceipt: "",
        timeline: "",
        sdgs: "",
        currentStatus: "",
        accomplishment: [],
        photos: [],
        documents: [],
      },
    });
    expect(budgetAmounts(invalid)).toBeNull();
  });

  it("keeps overspend visible while the bar can fill only to its end", () => {
    const used = project({
      id: "PROJ-2026-001",
      slug: "a",
      name: "A",
      details: {
        description: "",
        objectives: [],
        owner: "",
        budgetPlannedCents: 100,
        budgetSpentCents: 150,
        linkedReceipt: "",
        timeline: "",
        sdgs: "",
        currentStatus: "",
        accomplishment: [],
        photos: [],
        documents: [],
      },
    });
    expect(budgetAmounts(used)).toEqual({
      spentCents: 150,
      plannedCents: 100,
      percent: 150,
      barWidth: 100,
    });
  });

  it("does not display negative or non-finite spending as a percentage", () => {
    for (const budgetSpentCents of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const used = project({
        id: "PROJ-2026-001",
        slug: "a",
        name: "A",
        details: {
          description: "",
          objectives: [],
          owner: "",
          budgetPlannedCents: 100,
          budgetSpentCents,
          linkedReceipt: "",
          timeline: "",
          sdgs: "",
          currentStatus: "",
          accomplishment: [],
          photos: [],
          documents: [],
        },
      });
      expect(budgetAmounts(used)).toBeNull();
    }
  });
});

describe("budget presentation", () => {
  it("formats short peso amounts without centavos when whole", () => {
    expect(formatPesoShort(1_200_000)).toBe("₱12,000");
    expect(formatPesoShort(1_150_050)).toBe("₱11,500.50");
    expect(formatPesoShort(null)).toBe("—");
  });

  it("builds the mobile meta line from status and budget", () => {
    expect(projectMetaLine(PROJECTS[1])).toBe("Completed · No budget set");
  });

  it("builds list hrefs with defaults dropped", () => {
    expect(projectsListHref(new URLSearchParams(), {})).toBe("/admin/projects");
    expect(
      projectsListHref(new URLSearchParams("q=old&status=Ongoing"), { status: "all", page: 1 }),
    ).toBe("/admin/projects?q=old");
    expect(projectPageHref("project-basa")).toBe("/admin/projects/project-basa/edit");
  });

  it("uses 25 rows on desktop and 10 on phones", () => {
    expect(projectPageSizeForWidth(1440)).toBe(PROJECT_PAGE_SIZE_DESKTOP);
    expect(projectPageSizeForWidth(390)).toBe(PROJECT_PAGE_SIZE);
    expect(clampProjectPage(9, 30, 10)).toBe(3);
  });

  it("counts pages and names the editor route", () => {
    expect(pageCountFor(0)).toBe(1);
    expect(pageCountFor(25, PROJECT_PAGE_SIZE_DESKTOP)).toBe(1);
    expect(pageCountFor(26, PROJECT_PAGE_SIZE_DESKTOP)).toBe(2);
    expect(resultTextFor(1)).toBe("1 project");
    expect(resultTextFor(13)).toBe("13 projects");
  });

  it("never rewrites the address from the assumed desktop width", () => {
    expect(shouldRewriteListPage(3, 2, false)).toBe(false);
    expect(shouldRewriteListPage(3, 2, true)).toBe(true);
    expect(shouldRewriteListPage(3, 3, true)).toBe(false);
  });

  it("keeps one precision across the mobile meta line", () => {
    const withCentavos = project({
      id: "PROJ-2026-002",
      slug: "garden-lab",
      name: "Garden Lab",
      details: {
        description: "",
        objectives: [],
        owner: "",
        budgetPlannedCents: 2_000_050,
        budgetSpentCents: 1_200_000,
        linkedReceipt: "",
        timeline: "",
        sdgs: "",
        currentStatus: "",
        accomplishment: [],
        photos: [],
        documents: [],
      },
    });
    expect(projectMetaLine(withCentavos)).toBe("Ongoing · ₱12,000.00 of ₱20,000.50");
    expect(projectMetaLine(PROJECTS[0])).toBe("Ongoing · No budget set");
  });

  it("strips a hyphen left trailing by the 60-character cap", () => {
    expect(previewSlug(`${"a".repeat(59)}-b`)).toBe("a".repeat(59));
  });
});
