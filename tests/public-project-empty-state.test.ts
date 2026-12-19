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
      expect(html).toContain('type="search"');
      expect(html).not.toContain("No projects are listed for this semester yet.");
    }
  });
});
