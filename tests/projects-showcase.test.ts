import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  projectHasPublishedStory,
  filterGalleryProjects,
  ProjectsShowcase,
} from "../src/components/public/projects-showcase";
import { CURRENT_PUBLICATION, PUBLIC_TERMS } from "../src/domain/public-board-fixture";

const term = { ...PUBLIC_TERMS[0], isCurrent: true };

function renderProjects(publication = CURRENT_PUBLICATION) {
  return renderToStaticMarkup(createElement(ProjectsShowcase, { publication, term }));
}

describe("project showcase story availability", () => {
  it("exposes a story for every published status when details are available", () => {
    const details = CURRENT_PUBLICATION.projects[0]?.details;
    expect(details).toBeDefined();

    for (const status of ["Completed", "Ongoing", "Proposed"] as const) {
      expect(projectHasPublishedStory({ status, published: true, details })).toBe(true);
    }

    expect(projectHasPublishedStory({ status: "Completed", published: false, details })).toBe(
      false,
    );
    expect(projectHasPublishedStory({ status: "Completed", published: true })).toBe(false);
  });
});

describe("project gallery", () => {
  it("combines trimmed case-insensitive search with the selected status", () => {
    const projects = CURRENT_PUBLICATION.projects;
    const project = projects[0]!;
    expect(filterGalleryProjects(projects, "All", `  ${project.name.toUpperCase()}  `)).toEqual([
      project,
    ]);
    expect(filterGalleryProjects(projects, project.status, project.name)).toEqual([project]);
    expect(filterGalleryProjects(projects, "All", "no-such-project-xyz")).toEqual([]);
    expect(filterGalleryProjects(projects, "All", "  ")).toEqual(projects);
    const otherStatus = project.status === "Completed" ? "Ongoing" : "Completed";
    expect(filterGalleryProjects(projects, otherStatus, project.name)).toEqual([]);
  });

  it("provides labelled search and preserves owners while withholding fixture file links", () => {
    const markup = renderProjects();
    expect(markup).toContain('aria-label="Search projects"');
    expect(markup).toContain('type="search"');
    expect(markup).toContain(CURRENT_PUBLICATION.projects[0]!.details!.owner);
    expect(markup).not.toContain("View document");
    expect(markup).toContain("Supporting document unavailable pending verification.");
  });

  it("renders a three-card image-led gallery with status counts and expansion control", () => {
    const markup = renderProjects();

    expect(markup).toContain('data-project-gallery="true"');
    expect(markup).toContain('data-term="ay-2026-2027-first-semester"');
    expect(markup).toContain('<h2 id="projects-title">Projects</h2>');
    // Round 6: approved gallery cards carry dual classes.
    // Source: src/components/public/projects-showcase.tsx:83.
    expect(markup.match(/class="[^"]*public-project-gallery-card(?!-)[^"]*"/g)).toHaveLength(3);
    expect(markup.match(/<article[^>]*data-project-id="/g)).toHaveLength(3);
    // Round 6: dual media/copy classes (media excludes -link). Source: projects-showcase.tsx:90,110.
    expect(markup.match(/class="[^"]*public-project-gallery-media(?!-)[^"]*"/g)).toHaveLength(3);
    expect(markup.match(/class="[^"]*public-project-gallery-copy(?!-)[^"]*"/g)).toHaveLength(3);
    expect(markup).toContain("All");
    expect(markup).toContain("Completed");
    expect(markup).toContain("Ongoing");
    expect(markup).toContain("Proposed");
    expect(markup).toContain(`View all ${CURRENT_PUBLICATION.projects.length} projects`);
    expect(markup).not.toContain("data-project-rail");
    expect(markup).not.toContain("public-project-showcase");
    expect(markup).not.toContain("data-project-sliver");
    expect(markup).not.toContain("public-project-showcase-card-hit");
  });

  it("keeps the image and story action term-aware without duplicate title targets", () => {
    const project = CURRENT_PUBLICATION.projects[0];
    expect(project).toBeDefined();
    const markup = renderProjects();
    const storyHref = `/projects/${project?.slug}?term=${encodeURIComponent(term.slug)}`;

    // Round 6: dual media/story-link classes. Source: projects-showcase.tsx:90-93,149-150.
    expect(markup).toContain('class="public-project-gallery-media fte-project-media"');
    expect(markup).toContain('class="public-project-gallery-media-link fte-project-media-link"');
    expect(markup).toContain(`href="${storyHref}"`);
    expect(markup).toContain(`<h3>${project?.title ?? project?.name}</h3>`);
    expect(markup.split(`href="${storyHref}"`).length - 1).toBe(2);
    // Round 6: dual story-link class. Source: projects-showcase.tsx:149-150.
    expect(markup).toContain('class="public-project-story-link fte-project-story-link"');
    expect(markup).toContain("Read full story");
  });

  it("publishes the active filter state and expressive expansion affordance", () => {
    const markup = renderProjects();

    expect(markup).toContain('data-gallery-filter="all"');
    expect(markup).toContain('id="projects-gallery-grid"');
    expect(markup).toContain('aria-controls="projects-gallery-grid"');
    // Round 6: dual more-arrow class. Source: projects-showcase.tsx:347.
    expect(markup).toContain('class="public-project-gallery-more-arrow fte-projects-more-arrow"');
    expect(markup).toContain("→");
  });

  it("uses lazy local cover images, exact statuses, and official SDG names", () => {
    const markup = renderProjects();

    expect(markup.match(/loading="lazy"/g)?.length).toBeGreaterThanOrEqual(3);
    expect(markup).not.toContain('priority="true"');
    expect(markup).toContain("Completed");
    expect(markup).toContain("Ongoing");
    expect(markup).toContain("Proposed");
    expect(markup).toContain("Sustainable Development Goal 4: Quality Education");
    expect(markup).toContain(
      "Sustainable Development Goal 9: Industry, Innovation and Infrastructure",
    );
  });

  it("does not create a story link for an unpublished project", () => {
    const project = CURRENT_PUBLICATION.projects[0];
    expect(project).toBeDefined();
    const unpublishedPublication = {
      ...CURRENT_PUBLICATION,
      projects: [{ ...project, published: false }],
    };
    const markup = renderProjects(unpublishedPublication);

    expect(markup).not.toContain("Read full story");
    expect(markup).not.toContain('class="public-project-gallery-media" href=');
    expect(markup).toContain("Details are not published for this term.");
  });

  it("renders an honest empty state without filter or expansion controls", () => {
    const markup = renderProjects({ ...CURRENT_PUBLICATION, projects: [] });

    expect(markup).toContain("No project evidence is published for this term.");
    expect(markup).not.toContain("public-project-gallery-filters");
    expect(markup).not.toContain("View all");
  });
});
