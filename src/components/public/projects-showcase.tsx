"use client";

import { useState, type KeyboardEvent } from "react";
import Link from "next/link";
import type { AcademicTerm, TermProjectPublication, TermPublication } from "@/domain/public-board";
import { StatusText } from "../ui/primitives";
import { parseSdgGoalNumbers, sdgGoalAccessibleName, SdgGoalIcon } from "./sdg-goal-icon";
import { ProjectImage } from "@/design-system/project-image";
import { normalizeDocumentOriginalUrl } from "@/domain/document-url";
import { isWithheldDocumentUrl, WITHHELD_DOCUMENT_MESSAGE } from "@/domain/withheld-documents";
import { useDocumentOrigin } from "./use-document-origin";
import "../../../styles/reference-projects.css";

type ProjectsShowcaseProps = Readonly<{
  publication: TermPublication;
  term: AcademicTerm;
}>;
type GalleryCardProps = Readonly<{
  project: TermProjectPublication;
  term: AcademicTerm;
  featured: boolean;
}>;

type ProjectFilter = "All" | TermProjectPublication["status"];

const PROJECT_FILTERS: readonly ProjectFilter[] = ["All", "Completed", "Ongoing", "Proposed"];
const INITIAL_VISIBLE_PROJECTS = 3;

const moneyFormatter = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatAmountSpent(cents: number): string {
  return moneyFormatter.format(cents / 100);
}

export function filterGalleryProjects(
  projects: readonly TermProjectPublication[],
  filter: ProjectFilter,
  query: string,
) {
  const search = query.trim().toLocaleLowerCase();
  return projects.filter(
    (project) =>
      (filter === "All" || project.status === filter) &&
      [
        project.title,
        project.name,
        project.summary,
        project.published ? project.details?.owner : "",
      ].some((value) => value?.toLocaleLowerCase().includes(search)),
  );
}

export function projectHasPublishedStory(
  project: Pick<TermProjectPublication, "status" | "published" | "details">,
): boolean {
  return project.published && Boolean(project.details);
}

function ProjectGalleryCard({ project, term, featured }: GalleryCardProps) {
  const currentOrigin = useDocumentOrigin();
  const title = project.title ?? project.name;
  const hasStory = projectHasPublishedStory(project);
  const storyHref = `/projects/${project.slug}?term=${encodeURIComponent(term.slug)}`;
  const details = project.published ? project.details : undefined;
  const sdgGoals = details?.sdgs ? parseSdgGoalNumbers(details.sdgs) : [];
  const sdgLabel = sdgGoals.map((goal) => sdgGoalAccessibleName(goal)).join("; ");
  const primaryDocument = details?.documents.find((document) => document.filePath?.trim());
  const documentUrl = normalizeDocumentOriginalUrl(primaryDocument?.filePath, currentOrigin);
  const documentWithheld = isWithheldDocumentUrl(primaryDocument?.filePath, currentOrigin);
  const image = (
    <ProjectImage
      key={project.slug}
      slug={project.slug}
      title={title}
      fill
      priority={featured}
      sizes={featured ? "(max-width: 1023px) 100vw, 56vw" : "(max-width: 1023px) 40vw, 26vw"}
    />
  );

  return (
    <article
      className="public-project-gallery-card fte-project-card"
      data-project-id={project.id}
      data-project-status={project.status}
      data-featured-project={featured || undefined}
      data-project-story={hasStory ? "published" : "unavailable"}
      role="listitem"
    >
      <div className="public-project-gallery-media fte-project-media">
        {hasStory ? (
          <Link
            className="public-project-gallery-media-link fte-project-media-link"
            href={storyHref}
            data-project-id={project.id}
            aria-label={`Read ${title} project story`}
          >
            {image}
            <span className="council-story-corner fte-project-corner" aria-hidden="true">
              ↗
            </span>
          </Link>
        ) : (
          image
        )}
        <p className="public-project-gallery-status fte-project-status">
          <StatusText status={project.status} />
        </p>
      </div>
      <div className="public-project-gallery-copy fte-project-copy">
        {sdgGoals.length ? (
          <div className="public-project-gallery-meta fte-project-meta">
            <div
              className="public-project-gallery-sdgs fte-project-sdgs"
              aria-label={`Sustainable Development Goals: ${sdgLabel}`}
            >
              {sdgGoals.map((goal) => (
                <SdgGoalIcon
                  key={goal}
                  goal={goal}
                  width={24}
                  height={24}
                  sizes="24px"
                  className="public-project-sdg-icon"
                />
              ))}
            </div>
          </div>
        ) : null}
        <h3>{title}</h3>
        {details ? (
          <dl className="public-project-gallery-facts fte-project-facts">
            <div>
              <dt>Amount spent</dt>
              <dd>{formatAmountSpent(details.budgetSpentCents)}</dd>
            </div>
            <div>
              <dt>Timeline</dt>
              <dd>{details.timeline}</dd>
            </div>
          </dl>
        ) : null}
        <p className="public-project-gallery-summary fte-project-summary">{project.summary}</p>
        {details?.owner ? (
          <p className="public-project-gallery-owner fte-project-owner">{details.owner}</p>
        ) : null}
        <div className="public-project-gallery-actions fte-project-actions">
          {hasStory ? (
            <Link
              className="public-project-story-link fte-project-story-link"
              href={storyHref}
              data-project-id={project.id}
            >
              Read full story
              <span className="sr-only">
                : {title} · {project.status}
              </span>{" "}
              <span
                className="public-project-story-link-arrow fte-project-story-arrow"
                aria-hidden="true"
              >
                →
              </span>
            </Link>
          ) : (
            <p className="public-project-gallery-unavailable fte-project-unavailable" role="status">
              Details are not published for this term.
            </p>
          )}
          {documentUrl ? (
            <a className="public-project-gallery-document fte-project-document" href={documentUrl}>
              View document
              <span className="sr-only">: {primaryDocument?.label}</span>{" "}
              <span aria-hidden="true">→</span>
            </a>
          ) : documentWithheld ? (
            <p className="public-project-gallery-unavailable fte-project-unavailable">
              {WITHHELD_DOCUMENT_MESSAGE}
            </p>
          ) : null}
        </div>
      </div>
    </article>
  );
}

function moveGalleryFocus(grid: HTMLElement, delta: -1 | 1) {
  const focusables = Array.from(
    grid.querySelectorAll<HTMLElement>("a[href], button:not([disabled])"),
  ).filter((element) => element.tabIndex !== -1);
  const activeElement = document.activeElement;
  if (!(activeElement instanceof HTMLElement)) return;
  const currentIndex = focusables.indexOf(activeElement);
  if (currentIndex === -1) return;
  const next = focusables[(currentIndex + delta + focusables.length) % focusables.length];
  next?.focus();
}

function handleGalleryKeyDown(event: KeyboardEvent<HTMLDivElement>) {
  if (
    event.key !== "ArrowLeft" &&
    event.key !== "ArrowRight" &&
    event.key !== "ArrowUp" &&
    event.key !== "ArrowDown"
  ) {
    return;
  }
  event.preventDefault();
  moveGalleryFocus(
    event.currentTarget,
    event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1,
  );
}

function ProjectGallery({ publication, term }: ProjectsShowcaseProps) {
  const projects = publication.projects;
  const [filter, setFilter] = useState<ProjectFilter>("All");
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_PROJECTS);

  const queryMatches = filterGalleryProjects(projects, "All", query);
  const counts = {
    All: queryMatches.length,
    Completed: queryMatches.filter((project) => project.status === "Completed").length,
    Ongoing: queryMatches.filter((project) => project.status === "Ongoing").length,
    Proposed: queryMatches.filter((project) => project.status === "Proposed").length,
  } satisfies Record<ProjectFilter, number>;
  const filteredProjects = filterGalleryProjects(projects, filter, query);
  const visibleProjects = filteredProjects.slice(0, visibleCount);
  const canExpand = filteredProjects.length > INITIAL_VISIBLE_PROJECTS;
  const isExpanded = canExpand && visibleCount >= filteredProjects.length;

  function selectFilter(nextFilter: ProjectFilter) {
    setFilter(nextFilter);
    setVisibleCount(INITIAL_VISIBLE_PROJECTS);
  }

  function updateQuery(nextQuery: string) {
    setQuery(nextQuery);
    setVisibleCount(INITIAL_VISIBLE_PROJECTS);
  }

  return (
    <section
      id="projects"
      className="public-section public-project-gallery fte-projects"
      data-term={term.slug}
      data-project-gallery="true"
      aria-labelledby="projects-title"
    >
      <header className="public-project-gallery-heading fte-projects-heading">
        <div className="public-project-gallery-titles fte-projects-titles">
          <span className="public-project-gallery-icon fte-projects-icon" aria-hidden="true">
            <svg
              width="26"
              height="26"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            >
              <path d="M12 2.5 21 7.5v9l-9 5-9-5v-9l9-5Z" />
              <path d="M12 12 21 7.5M12 12 3 7.5M12 12v9.5" />
            </svg>
          </span>
          <div>
            <h2 id="projects-title">Projects</h2>
            <p className="public-project-gallery-support fte-projects-support">
              Student-led initiatives for a better learning environment.
            </p>
          </div>
        </div>
        {projects.length ? (
          <div className="public-project-gallery-search fte-projects-search" role="search">
            <svg
              aria-hidden="true"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.8-3.8" />
            </svg>
            <input
              type="search"
              aria-label="Search projects"
              placeholder="Search projects, programs, or keywords…"
              value={query}
              onChange={(event) => updateQuery(event.target.value)}
            />
          </div>
        ) : null}
      </header>

      {projects.length ? (
        <div
          className="public-project-gallery-filters fte-projects-filters"
          role="group"
          aria-label="Filter projects by status"
        >
          {PROJECT_FILTERS.map((option) => (
            <button
              type="button"
              key={option}
              aria-pressed={filter === option}
              aria-label={`${option} projects (${counts[option]})`}
              onClick={() => selectFilter(option)}
            >
              <span>{option}</span>
              <span
                className="public-project-gallery-filter-count fte-projects-filter-count"
                aria-hidden="true"
              >
                {counts[option]}
              </span>
            </button>
          ))}
        </div>
      ) : null}

      <p
        className="sr-only"
        data-project-selection-announcement="true"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        Showing {visibleProjects.length} of {filteredProjects.length}{" "}
        {filter === "All" ? "projects" : `${filter.toLowerCase()} projects`}.
      </p>

      {projects.length ? (
        <>
          {filteredProjects.length ? (
            <div
              id="projects-gallery-grid"
              className="public-project-gallery-grid fte-project-grid"
              key={`${term.slug}-${filter}-${query}`}
              data-gallery-filter={filter.toLowerCase()}
              data-visible-count={visibleProjects.length}
              role="list"
              aria-label="Published projects"
              onKeyDown={handleGalleryKeyDown}
            >
              {visibleProjects.map((project, index) => (
                <ProjectGalleryCard
                  key={`${project.termId}-${project.id}`}
                  project={project}
                  term={term}
                  featured={index === 0}
                />
              ))}
            </div>
          ) : (
            <p className="public-project-gallery-empty fte-projects-empty" role="status">
              No projects match your search and status.
            </p>
          )}
          {canExpand && filteredProjects.length ? (
            <button
              className="public-project-gallery-more fte-projects-more"
              type="button"
              aria-expanded={isExpanded}
              aria-controls="projects-gallery-grid"
              onClick={() =>
                setVisibleCount(isExpanded ? INITIAL_VISIBLE_PROJECTS : filteredProjects.length)
              }
            >
              <span className="public-project-gallery-more-label fte-projects-more-label">
                {isExpanded
                  ? "Show fewer projects"
                  : `View all ${filteredProjects.length} projects`}
              </span>{" "}
              <span
                className="public-project-gallery-more-arrow fte-projects-more-arrow"
                aria-hidden="true"
              >
                {isExpanded ? "↑" : "→"}
              </span>
            </button>
          ) : null}
        </>
      ) : (
        <p className="public-project-gallery-empty fte-projects-empty" role="status">
          No project evidence is published for this term.
        </p>
      )}
    </section>
  );
}

export function ProjectsShowcase(props: ProjectsShowcaseProps) {
  return <ProjectGallery key={props.term.slug} {...props} />;
}
