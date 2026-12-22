import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AllProjects } from "../src/components/public/all-projects";
import { ReferenceProjectsCarousel } from "../src/components/public/reference-projects-carousel";
import type { PublicProjectCard } from "../src/domain/amount-masking";
import type { AcademicTerm } from "../src/domain/public-board";

vi.mock("../src/components/public/intent-link", () => ({
  default: ({ href, children }: { href: string; children?: React.ReactNode }) =>
    createElement("a", { href }, children),
}));
vi.mock("@/design-system/project-image", () => ({ ProjectImage: () => null }));
vi.mock("@/lib/public-format", () => ({ formatPublicDateRange: () => "" }));
vi.mock("@/components/public/public-copy", () => ({
  usePublicCopy: () => ({ projectsTitle: "Projects", projectsSubtitle: "Student projects" }),
}));
vi.mock("../src/components/public/public-money", () => ({ PublicMoney: () => null }));
vi.mock("../src/components/public/sdg-goal-icon", () => ({
  parseSdgGoalNumbers: () => [],
  SdgGoalIcon: () => null,
}));

const term: AcademicTerm = {
  id: "test-term",
  councilId: "test-council",
  slug: "first-semester",
  academicYear: "2026–2027",
  name: "First Semester",
  startsOn: "2026-08-01",
  endsOn: "2026-12-31",
  publicationStatus: "published",
  isCurrent: true,
};

const project: PublicProjectCard = {
  id: "library-day",
  termId: term.id,
  slug: "library-day",
  name: "Library day",
  status: "Ongoing",
  summary: "Student volunteers.",
  published: false,
  detailsPublic: false,
  cardMetaPublic: false,
};

function renderCarousel(projects: readonly PublicProjectCard[]) {
  return renderToStaticMarkup(
    createElement(ReferenceProjectsCarousel, { term, publication: { projects } }),
  );
}

describe("public project guidance", () => {
  it("explains an empty semester on the index and preserves the term in the overview link", () => {
    const html = renderToStaticMarkup(createElement(AllProjects, { term, projects: [] }));
    expect(html).toContain("No projects are listed for this semester yet.");
    expect(html).toContain('href="/?term=first-semester"');
    expect(html).not.toContain("Reset filters");
    expect(html).not.toContain('type="search"');
  });

  it("does not present an empty carousel as a failed search or announce project zero", () => {
    const html = renderCarousel([]);
    expect(html).toContain("No projects are listed for this semester yet.");
    expect(html).not.toContain("Reset filters");
    expect(html).not.toContain('type="search"');
    expect(html).not.toContain("data-project-status");
  });

  it("still lists an ongoing project without a public story", () => {
    const outputs = [
      renderToStaticMarkup(createElement(AllProjects, { term, projects: [project] })),
      renderCarousel([project]),
    ];
    for (const html of outputs) {
      expect(html).toContain("Library day");
      expect(html).toContain("Story published after completion");
      expect(html).not.toContain("Project story not available");
      expect(html).not.toContain("No projects are listed for this semester yet.");
    }
    // The full list always has search; one card on the home page needs no filters.
    expect(outputs[0]).toContain('type="search"');
    expect(outputs[1]).not.toContain('type="search"');
    expect(
      renderCarousel([1, 2, 3].map((n) => ({ ...project, id: `${project.id}-${n}` }))),
    ).toContain('type="search"');
  });

  it("says Project story not available for completed projects with public page off without linking (#436)", () => {
    const hiddenCompleted: PublicProjectCard = {
      id: "hidden-completed",
      termId: term.id,
      slug: "hidden-completed",
      name: "Hidden Completed Project",
      status: "Completed",
      summary: "Finished initiative with public story disabled.",
      published: false,
      detailsPublic: false,
      cardMetaPublic: false,
    };
    const visibleCompleted: PublicProjectCard = {
      id: "visible-completed",
      termId: term.id,
      slug: "visible-completed",
      name: "Visible Completed Project",
      status: "Completed",
      summary: "Finished initiative with public story enabled.",
      published: true,
      detailsPublic: true,
      cardMetaPublic: true,
      details: {
        owner: "Student Support Committee",
        budgetSpentCents: { masked: false, text: "₱1,000.00", accessible: "₱1,000.00" },
        timeline: "01 Aug 2026–31 Aug 2026",
        sdgs: "SDG 4",
      },
    };

    const hiddenOutputs = [
      renderToStaticMarkup(createElement(AllProjects, { term, projects: [hiddenCompleted] })),
      renderCarousel([hiddenCompleted]),
    ];
    for (const html of hiddenOutputs) {
      expect(html).toContain("Hidden Completed Project");
      expect(html).toContain("Project story not available");
      expect(html).not.toContain("Story published after completion");
      expect(html).not.toMatch(/<a\b[^>]*\bhref="\/projects\/hidden-completed(?:[?#][^"]*)?"/);
    }

    const visibleOutputs = [
      renderToStaticMarkup(createElement(AllProjects, { term, projects: [visibleCompleted] })),
      renderCarousel([visibleCompleted]),
    ];
    for (const html of visibleOutputs) {
      expect(html).toContain("Visible Completed Project");
      expect(html).toContain('href="/projects/visible-completed?term=first-semester"');
      expect(html).not.toContain("Project story not available");
      expect(html).not.toContain("Story published after completion");
    }
  });
});
