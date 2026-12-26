"use client";

import { formatPublicDateRange } from "@/lib/public-format";

import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import Link from "./intent-link";
import { ActionArrow } from "./action-arrow";
import { ProjectImage } from "@/design-system/project-image";
import type { AcademicTerm } from "@/domain/public-board";
import type { PublicProjectCard } from "@/domain/amount-masking";
import { PublicMoney } from "./public-money";
import { usePublicCopy } from "@/components/public/public-copy";
import { parseSdgGoalNumbers, SdgGoalIcon } from "./sdg-goal-icon";
import { createProjectCarouselMotion, projectDragClickSuppressed } from "./project-carousel-motion";
import "../../../styles/reference-projects-carousel.css";

export type TermProjectPublication = PublicProjectCard & { coverSrc?: string };
type Filter = "All" | TermProjectPublication["status"];
const filters: readonly Filter[] = ["All", "Completed", "Ongoing", "Proposed"];
export function carouselProjects(
  projects: readonly TermProjectPublication[],
  filter: Filter,
  query: string,
) {
  const needle = query.trim().toLocaleLowerCase();
  return projects.filter((project) => {
    const committee =
      "committee" in project && typeof project.committee === "string"
        ? project.committee
        : undefined;
    return (
      (filter === "All" || project.status === filter) &&
      [
        project.title,
        project.name,
        project.summary,
        committee,
        project.details?.owner,
        project.status,
      ].some((value) => value?.toLocaleLowerCase().includes(needle))
    );
  });
}

export function carouselSelectionIndex(
  projects: readonly TermProjectPublication[],
  selectedProjectId: string | undefined,
) {
  if (!selectedProjectId) return 0;
  const selectedIndex = projects.findIndex((project) => project.id === selectedProjectId);
  return selectedIndex < 0 ? 0 : selectedIndex;
}

export function carouselResetState(
  projects: readonly TermProjectPublication[],
  selectedProjectId: string | undefined,
) {
  const filter: Filter = "All";
  const query = "";
  const nextVisible = carouselProjects(projects, filter, query);
  return { filter, query, activeIndex: carouselSelectionIndex(nextVisible, selectedProjectId) };
}

export function carouselWheelDelta(
  event: Pick<WheelEvent, "ctrlKey" | "metaKey" | "deltaX" | "deltaY" | "deltaMode">,
  railWidth: number,
) {
  if (event.ctrlKey || event.metaKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY))
    return null;
  let delta = event.deltaX;
  if (event.deltaMode === 1) delta *= 22;
  else if (event.deltaMode === 2) delta *= railWidth * 0.85;
  return delta;
}

type DetailsVisibilityFlag = Readonly<{ detailsPublic?: boolean }>;

/**
 * Whether the public detail page for this project may be linked.
 * Lane E owns the admin setting and data (`detailsPublic`, defaulting to
 * true only for Completed); the fallback keeps older fixtures working.
 */
export function projectDetailsPublic(project: TermProjectPublication): boolean {
  const flag = (project as TermProjectPublication & DetailsVisibilityFlag).detailsPublic;
  return flag ?? project.status === "Completed";
}

export function projectCardMetaPublic(
  project: Readonly<{ detailsPublic?: boolean; cardMetaPublic?: boolean }>,
): boolean {
  return project.detailsPublic !== false || (project.cardMetaPublic ?? true);
}

export function projectModulo(step: number, count: number) {
  return count ? ((step % count) + count) % count : 0;
}
export function clampStep(step: number, min: number, max: number) {
  return Math.min(max, Math.max(min, step));
}
export function shortestProjectDelta(from: number, to: number, count: number) {
  const forward = projectModulo(to - from, count);
  return forward > count / 2 ? forward - count : forward;
}
export function infiniteCarouselSlots<T>(items: readonly T[]) {
  return [0, 1, 2].flatMap((copy) => items.map((item, index) => ({ item, index, copy })));
}

type ProjectCarouselCardProps = {
  project: TermProjectPublication;
  index: number;
  term: Pick<AcademicTerm, "id" | "slug">;
  active: boolean;
  expanded: boolean;
  duplicate: boolean;
  sizing?: boolean;
  detailsOpen: boolean;
  selectProject: (index: number) => void;
  setDetailsOpen: (open: boolean) => void;
};
const ProjectCarouselCard = memo(function ProjectCarouselCard({
  project,
  index,
  term,
  active,
  expanded,
  duplicate,
  sizing = false,
  detailsOpen,
  selectProject,
  setDetailsOpen,
}: ProjectCarouselCardProps) {
  const descriptionId = useId();
  const title = project.title ?? project.name;
  const details = project.published ? project.details : undefined;
  const detailsPublic = projectDetailsPublic(project);
  const linkable = detailsPublic && details !== undefined;
  const hasMeta = details?.budgetSpentCents !== undefined && projectCardMetaPublic(project);
  const storyHref = `/projects/${project.slug}?term=${encodeURIComponent(term.slug)}`;
  const CardElement = sizing ? "div" : "article";

  return (
    <CardElement
      className={`project-showcase-card project-card${sizing ? " project-showcase-sizer" : ""} ${project.status.toLowerCase()}${expanded ? " is-active" : ""}${active && detailsOpen ? " details-open" : ""}`}
      data-active={active}
      data-expanded={expanded}
      data-project-index={index}
      data-project-sizer={sizing || undefined}
      data-status={project.status.toLowerCase()}
      data-details-open={active && detailsOpen}
      data-details-public={detailsPublic ? "true" : "false"}
      inert={duplicate}
      aria-hidden={duplicate || undefined}
      aria-current={active && !duplicate ? "true" : undefined}
      onClick={(event) => {
        if (
          (event.target as HTMLElement).closest("a") &&
          event.currentTarget.dataset.active === "true"
        )
          return;
        selectProject(index);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          setDetailsOpen(false);
          return;
        }
      }}
    >
      {!sizing && (
        <button
          type="button"
          className="project-card-disclosure"
          aria-label={`${title}, details`}
          aria-expanded={active && detailsOpen}
          aria-controls={`${descriptionId}-${hasMeta ? "details" : "summary"}`}
          aria-describedby={[
            `${descriptionId}-summary`,
            ...(hasMeta ? [`${descriptionId}-details`] : []),
          ].join(" ")}
          tabIndex={active && !duplicate ? 0 : -1}
        />
      )}
      {!sizing && <span className="project-card-status">{project.status}</span>}
      {!sizing && (
        <div className="project-showcase-image card-image">
          <ProjectImage
            src={project.published && project.termId === term.id ? project.coverSrc : undefined}
            title={title}
            fill
            sizes="(max-width: 620px) 84vw, (max-width: 1200px) 55vw, 700px"
          />
        </div>
      )}
      <div className="project-showcase-card-content card-title-layer">
        <div
          className="project-showcase-sdgs card-sdgs"
          role="group"
          aria-label="Sustainable Development Goals"
        >
          {details?.sdgs &&
            parseSdgGoalNumbers(details.sdgs).map((goal) => (
              <SdgGoalIcon key={goal} goal={goal} width={22} height={22} />
            ))}
        </div>
        <h3 className="card-title">
          {linkable ? (
            <Link
              href={storyHref}
              className="project-card-title-link"
              aria-label={`Read the project story for ${title}`}
              tabIndex={active && !duplicate ? undefined : -1}
            >
              <span>{title}</span> <ActionArrow className="project-card-title-arrow" />
            </Link>
          ) : (
            <span className="project-card-title-text">{title}</span>
          )}
        </h3>
        <p
          id={`${descriptionId}-summary`}
          className="project-showcase-summary card-summary"
          aria-hidden="true"
          inert
        >
          {project.summary}
        </p>
        {!linkable ? (
          <span className="project-card-soon">
            {project.status === "Completed"
              ? "Project story not available"
              : "Story published after completion"}
          </span>
        ) : null}
      </div>
      {details && hasMeta ? (
        <div
          id={`${descriptionId}-details`}
          className="project-showcase-details card-details"
          aria-hidden="true"
          inert
        >
          <p className="detail-row">
            <span className="detail-label">Amount</span>
            <strong className="detail-value">
              <PublicMoney amount={details.budgetSpentCents} />
            </strong>
          </p>
          <p className="detail-row">
            <span className="detail-label">Timeline</span>
            <strong className="detail-value">
              {formatPublicDateRange(details.timeline ?? "")}
            </strong>
          </p>
          <p className="detail-row">
            <span className="detail-label">Committee</span>
            <strong className="detail-value">{details.owner}</strong>
          </p>
        </div>
      ) : null}
    </CardElement>
  );
});

export function ReferenceProjectsCarousel({
  publication,
  term,
}: {
  publication: { projects: readonly TermProjectPublication[] };
  term: AcademicTerm;
}) {
  const settings = usePublicCopy();
  const [filter, setFilter] = useState<Filter>("All");
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const [resetSelection, setResetSelection] = useState<string | undefined>();
  const visible = useMemo(
    () => carouselProjects(publication.projects, filter, query),
    [publication.projects, filter, query],
  );
  const windowKey = JSON.stringify([term.slug, visible.map((project) => project.id)]);
  const resetIndex = carouselSelectionIndex(visible, resetSelection);
  const [step, setStep] = useState(0);
  const initialSlot = visible.length + resetIndex;
  const [previousWindow, setPreviousWindow] = useState(windowKey);
  const [previousResetIndex, setPreviousResetIndex] = useState(resetIndex);
  if (previousWindow !== windowKey || previousResetIndex !== resetIndex) {
    setPreviousWindow(windowKey);
    setPreviousResetIndex(resetIndex);
    setStep(resetIndex);
  }
  const selectedIndex = resetIndex;
  const slots = useMemo(() => infiniteCarouselSlots(visible), [visible]);
  const railRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const motionRef = useRef<ReturnType<typeof createProjectCarouselMotion> | null>(null);
  const suppressClickRef = useRef(0);
  const wheelTime = useRef(0);
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    lastX: number;
    lastTime: number;
    velocity: number;
    moved: boolean;
  } | null>(null);
  const setDetailsOpen = useCallback((open: boolean) => motionRef.current?.details(open), []);
  const move = useCallback((delta: number) => motionRef.current?.move(delta), []);

  useLayoutEffect(() => {
    const rail = railRef.current,
      track = trackRef.current;
    if (!rail || !track || !visible.length) return;
    const motion = createProjectCarouselMotion(rail, track, visible.length, resetIndex, (next) =>
      startTransition(() => setStep(next)),
    );
    motionRef.current = motion;
    return () => {
      motion.dispose();
      motionRef.current = null;
    };
  }, [windowKey, resetIndex, visible]);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const wheel = (event: WheelEvent) => {
      const delta = carouselWheelDelta(event, window.innerWidth);
      if (delta === null || visible.length < 2) return;
      event.preventDefault();
      if (performance.now() - wheelTime.current < 180) return;
      wheelTime.current = performance.now();
      move(Math.sign(delta));
    };
    rail.addEventListener("wheel", wheel, { passive: false });
    return () => rail.removeEventListener("wheel", wheel);
  }, [move, visible.length]);
  function currentProjectId() {
    return visible[projectModulo(motionRef.current?.step() ?? resetIndex, visible.length)]?.id;
  }
  function selectFilter(value: Filter) {
    if (value === filter) return;
    setResetSelection(currentProjectId());
    setFilter(value);
    setDetailsOpen(false);
  }
  function changeQuery(value: string) {
    setResetSelection(currentProjectId());
    setQuery(value);
    setDetailsOpen(false);
  }
  function resetFilters() {
    const selectedProjectId = currentProjectId();
    const resetState = carouselResetState(publication.projects, selectedProjectId);
    setResetSelection(selectedProjectId);
    setFilter(resetState.filter);
    setQuery(resetState.query);
    setDetailsOpen(false);
    searchRef.current?.focus();
  }
  const selectProject = useCallback(
    (index: number) => {
      const current = projectModulo(motionRef.current?.step() ?? 0, visible.length);
      if (index !== current) move(shortestProjectDelta(current, index, visible.length));
      else motionRef.current?.details();
    },
    [move, visible.length],
  );
  // Step announcements reuse the entire card tree, including next/image props.
  const cardsMarkup = useMemo(
    () =>
      slots.map(({ item: project, index }, slot) => {
        const active = slot === initialSlot;
        const liveSlot = initialSlot + shortestProjectDelta(selectedIndex, index, visible.length);
        return (
          <ProjectCarouselCard
            key={`${project.id}-${slot}`}
            project={project}
            index={index}
            term={term}
            active={active}
            expanded={index === selectedIndex}
            duplicate={slot !== liveSlot}
            detailsOpen={false}
            selectProject={selectProject}
            setDetailsOpen={setDetailsOpen}
          />
        );
      }),
    [slots, initialSlot, selectedIndex, visible.length, term, selectProject, setDetailsOpen],
  );
  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    const dx = event.clientX - d.x,
      dy = event.clientY - d.y;
    const elapsed = event.timeStamp - d.lastTime;
    if (elapsed > 0) d.velocity = (event.clientX - d.lastX) / elapsed;
    d.lastX = event.clientX;
    d.lastTime = event.timeStamp;
    if (!d.moved && Math.abs(dy) >= 8 && Math.abs(dy) >= Math.abs(dx)) {
      drag.current = null;
      return;
    }
    if (d.moved || (Math.abs(dx) >= 8 && Math.abs(dx) > Math.abs(dy))) {
      d.moved = true;
      motionRef.current?.drag(dx);
      if (event.currentTarget.dataset.dragging !== "true")
        event.currentTarget.dataset.dragging = "true";
      event.preventDefault();
      if (event.currentTarget.hasPointerCapture(event.pointerId) === false) {
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          /* Synthetic pointer events have no active pointer. */
        }
      }
    }
  }
  function endDrag(event: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    drag.current = null;
    if (d.moved) {
      suppressClickRef.current = performance.now() + 250;
      motionRef.current?.release(
        d.lastX - d.x,
        event.timeStamp - d.lastTime > 80 ? 0 : d.velocity,
        event.type !== "pointerup",
      );
    }
    if (event.currentTarget.dataset.dragging !== "false")
      event.currentTarget.dataset.dragging = "false";
  }
  const heading = (
    <header className="project-showcase-heading hero">
      <h2 id="projects-heading">{settings.projectsTitle}</h2>
      <p className="hero-copy">{settings.projectsSubtitle}</p>
    </header>
  );

  if (publication.projects.length === 0) {
    return (
      <section
        id="projects"
        className="project-showcase carousel"
        aria-labelledby="projects-heading"
        data-term={term.slug}
      >
        {heading}
        <div className="empty-state project-showcase-empty" id="emptyState">
          <p>No projects are listed for this semester yet.</p>
        </div>
      </section>
    );
  }

  return (
    <section
      id="projects"
      className="project-showcase carousel"
      aria-labelledby="projects-heading"
      data-term={term.slug}
      onKeyDown={(event) => {
        if (
          visible.length < 2 ||
          event.defaultPrevented ||
          event.altKey ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          (event.target as HTMLElement).closest("input, textarea, select")
        )
          return;
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          move(event.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      {heading}
      <div className="carousel-bar project-showcase-toolbar">
        <div className="carousel-filters project-showcase-filters">
          <div className="filters" role="group" aria-label="Filter projects by status">
            {filters.map((value) => (
              <button
                key={value}
                type="button"
                className={`filter-btn ${filter === value ? "active" : ""}`}
                data-filter={value.toLowerCase()}
                aria-pressed={filter === value}
                onClick={() => selectFilter(value)}
              >
                {value}
              </button>
            ))}
          </div>
        </div>
        <span className="control-divider" aria-hidden="true" />
        <div className="carousel-search project-showcase-search">
          <label className="search-box">
            <span className="sr-only">Search projects</span>
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="6.5" />
              <path d="m16 16 4 4" strokeLinecap="round" />
            </svg>
            <input
              id="searchInput"
              ref={searchRef}
              type="search"
              placeholder="Search projects"
              value={query}
              onChange={(event) => changeQuery(event.target.value)}
              autoComplete="off"
            />
          </label>
          {query ? (
            <button
              id="searchClear"
              className="search-clear visible project-showcase-clear"
              type="button"
              aria-label="Clear project search"
              onClick={() => {
                changeQuery("");
                searchRef.current?.focus();
              }}
            >
              ×
            </button>
          ) : null}
        </div>
        <span className="control-divider" aria-hidden="true" />
        <div
          className="carousel-controls project-showcase-controls"
          role="group"
          aria-label="Project carousel controls"
        >
          <button
            id="prevBtn"
            className="carousel-control"
            type="button"
            aria-label="Previous project"
            disabled={visible.length < 2}
            onClick={() => move(-1)}
          >
            <svg viewBox="0 0 20 20" width="18" fill="none" aria-hidden="true">
              <path
                d="m12.5 4.5-5.5 5.5 5.5 5.5"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <button
            id="nextBtn"
            className="carousel-control"
            type="button"
            aria-label="Next project"
            disabled={visible.length < 2}
            onClick={() => move(1)}
          >
            <svg viewBox="0 0 20 20" width="18" fill="none" aria-hidden="true">
              <path
                d="m7.5 4.5 5.5 5.5-5.5 5.5"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      </div>
      {visible.length ? (
        <div
          className="project-showcase-rail project-rail"
          id="projectRail"
          ref={railRef}
          role="region"
          aria-roledescription="carousel"
          aria-label="Projects carousel"
          aria-keyshortcuts={visible.length > 1 ? "ArrowLeft ArrowRight" : undefined}
          data-step={step}
          onPointerDown={(event) => {
            // A new pointer sequence cannot be the release click from the last drag.
            suppressClickRef.current = 0;
            if (event.button === 0 && visible.length > 1)
              drag.current = {
                id: event.pointerId,
                x: event.clientX,
                y: event.clientY,
                lastX: event.clientX,
                lastTime: event.timeStamp,
                velocity: 0,
                moved: false,
              };
          }}
          onDragStart={(event) => event.preventDefault()}
          onClickCapture={(event) => {
            if (
              projectDragClickSuppressed(event.detail, performance.now(), suppressClickRef.current)
            ) {
              suppressClickRef.current = 0;
              event.preventDefault();
              event.stopPropagation();
              return;
            }
            const card = (event.target as HTMLElement).closest<HTMLElement>(
              ".project-showcase-card",
            );
            if (card?.dataset.active !== "true" && (event.target as HTMLElement).closest("a"))
              event.preventDefault();
          }}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={(event) => {
            if (event.target === event.currentTarget) endDrag(event);
          }}
        >
          <div ref={trackRef} className="project-showcase-track is-rebasing">
            {cardsMarkup}
            {visible.length >= 5 && (
              <ProjectCarouselCard
                project={visible[resetIndex]}
                index={resetIndex}
                term={term}
                active={false}
                expanded
                duplicate
                sizing
                detailsOpen={false}
                selectProject={selectProject}
                setDetailsOpen={setDetailsOpen}
              />
            )}
          </div>
        </div>
      ) : null}
      <div
        className={visible.length ? "sr-only" : "empty-state project-showcase-empty"}
        id={visible.length ? undefined : "emptyState"}
      >
        <span aria-live="polite" aria-atomic="true" data-project-status>
          {visible.length ? (
            `Project ${projectModulo(step, visible.length) + 1} of ${visible.length}`
          ) : (
            <strong>No matching projects.</strong>
          )}
        </span>
        {visible.length === 0 ? (
          <button
            id="resetSearch"
            className="ds-button ds-button--secondary"
            type="button"
            onClick={resetFilters}
          >
            Reset filters
          </button>
        ) : null}
      </div>
    </section>
  );
}
