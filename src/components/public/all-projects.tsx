"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import Link from "./intent-link";
import { ActionArrow } from "./action-arrow";
import { ProjectImage } from "@/design-system/project-image";
import type { AcademicTerm } from "@/domain/public-board";
import { storyTermLabel } from "@/domain/project-story-label";
import {
  carouselProjects,
  projectDetailsPublic,
  type TermProjectPublication,
} from "./reference-projects-carousel";
import { parseSdgGoalNumbers, SdgGoalIcon } from "./sdg-goal-icon";

const filters = ["All", "Completed", "Ongoing", "Proposed"] as const;
type ProjectSearch = { termId: string; filter: (typeof filters)[number]; query: string };

// Keep search text on this history entry, out of shared links and other semesters.
function previousSearch(): ProjectSearch | null {
  const saved = window.history.state?.fteProjectSearch;
  return saved && filters.includes(saved.filter) && typeof saved.query === "string" ? saved : null;
}

function subscribeToHistory(restore: () => void) {
  window.addEventListener("popstate", restore);
  return () => window.removeEventListener("popstate", restore);
}

function rememberSearch(search: ProjectSearch | null) {
  try {
    window.history.replaceState({ ...window.history.state, fteProjectSearch: search }, "");
  } catch {
    // Navigation and the search controls still work when history writes are unavailable.
  }
}

export function AllProjects({
  projects,
  term,
}: {
  projects: readonly TermProjectPublication[];
  term: AcademicTerm;
}) {
  const saved = useSyncExternalStore(subscribeToHistory, previousSearch, () => null);
  const [edited, setEdited] = useState<ProjectSearch | null>(null);
  const search = edited ?? (saved?.termId === term.id ? saved : null);
  const { filter, query } = search ?? { filter: "All" as const, query: "" };
  const searchRef = useRef<HTMLInputElement>(null);
  const visible = carouselProjects(projects, filter, query);
  const counts = Object.fromEntries(
    filters.map((value) => [
      value,
      value === "All"
        ? projects.length
        : projects.filter((project) => project.status === value).length,
    ]),
  );

  const heading = (
    <div className="all-projects-heading">
      <h1 id="all-projects-heading">Projects</h1>
      <p>Follow each project from its plan to its reported results and evidence.</p>
      <span>{storyTermLabel(term)}</span>
    </div>
  );

  if (projects.length === 0) {
    return (
      <section aria-labelledby="all-projects-heading">
        {heading}
        <div className="all-projects-empty">
          <p>No projects are listed for this semester yet.</p>
          <Link className="all-projects-link" href={`/?term=${encodeURIComponent(term.slug)}`}>
            Back to the semester overview
            <ActionArrow className="all-projects-link-arrow" />
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="all-projects-heading">
      {heading}
      <div className="project-showcase-toolbar">
        <div
          className="project-showcase-filters"
          role="group"
          aria-label="Filter projects by status"
        >
          {filters.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              aria-label={`${value} projects (${counts[value]})`}
              onClick={() => setEdited({ termId: term.id, filter: value, query })}
            >
              {value}
              <span className="all-projects-filter-count" aria-hidden="true">
                {counts[value]}
              </span>
            </button>
          ))}
        </div>
        <label className="project-showcase-search">
          <span className="sr-only">Search all projects</span>
          <input
            ref={searchRef}
            type="search"
            placeholder="Search projects…"
            value={query}
            onChange={(event) => setEdited({ termId: term.id, filter, query: event.target.value })}
          />
        </label>
      </div>
      <div className={visible.length ? "all-projects-results" : "all-projects-empty"}>
        <span role="status" data-project-results>
          {visible.length === 0 ? (
            "No projects match these filters."
          ) : (
            <>
              Showing {visible.length} of {projects.length} projects
              {filter !== "All" ? ` · ${filter.toLowerCase()}` : ""}
              {query.trim() ? ` · “${query.trim()}”` : ""}.
            </>
          )}
        </span>
        {visible.length === 0 ? (
          <button
            className="ds-button ds-button--secondary"
            type="button"
            onClick={() => {
              rememberSearch(null);
              setEdited({ termId: term.id, filter: "All", query: "" });
              searchRef.current?.focus({ preventScroll: true });
            }}
          >
            Reset filters
          </button>
        ) : null}
      </div>
      {visible.length ? (
        <div className="all-projects-grid" data-gallery-filter={`${filter}-${query}`}>
          {visible.map((project, index) => {
            const title = project.title ?? project.name;
            const details = project.published ? project.details : undefined;
            const href = `/projects/${project.slug}?term=${encodeURIComponent(term.slug)}`;
            const detailsPublic = projectDetailsPublic(project);
            const viewable = detailsPublic && details !== undefined;
            return (
              <article
                key={project.id}
                className="all-projects-card"
                data-featured={index === 0}
                data-status={project.status.toLowerCase()}
                data-details-public={detailsPublic}
              >
                <div className="all-projects-image">
                  <ProjectImage
                    src={
                      project.published && project.termId === term.id ? project.coverSrc : undefined
                    }
                    title={title}
                    fill
                    priority={index === 0}
                    sizes={
                      index === 0
                        ? "(max-width: 899px) 100vw, 60vw"
                        : "(max-width: 767px) 35vw, 220px"
                    }
                  />
                  {index === 0 ? (
                    <span className="all-projects-feature-label">From this term</span>
                  ) : null}
                </div>
                <div className="all-projects-card-body">
                  <span className="all-projects-status">
                    <span aria-hidden="true" />
                    {project.status}
                  </span>
                  <div
                    className="all-projects-sdgs"
                    role="group"
                    aria-label="Sustainable Development Goals"
                  >
                    {details?.sdgs &&
                      parseSdgGoalNumbers(details.sdgs).map((goal) => (
                        <SdgGoalIcon key={goal} goal={goal} width={24} height={24} sizes="24px" />
                      ))}
                  </div>
                  <h2>{title}</h2>
                  <p className="all-projects-summary">{project.summary}</p>
                  {viewable ? (
                    <Link
                      className="all-projects-link"
                      href={href}
                      onNavigate={() => rememberSearch(search)}
                    >
                      Read the project story <span className="sr-only"> for {title}</span>{" "}
                      <ActionArrow className="all-projects-link-arrow" />
                    </Link>
                  ) : (
                    <span className="all-projects-soon">
                      {project.status === "Completed"
                        ? "Project story not available"
                        : "Story published after completion"}
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
