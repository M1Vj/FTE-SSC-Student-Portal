"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { Project } from "@/domain/fixture";
import {
  Button,
  EmptyState,
  FilterMenu,
  LoadingRegion,
  formatMoneyDisplay,
  PageToolbar,
  PaginationBar,
  ScrollTable,
  Skeleton,
  SortMenu,
  StatusChip,
  Surface,
  usePageTitle,
} from "@/components/admin/ui";
import {
  PROJECT_SORT_OPTIONS,
  STATUS_FILTER_OPTIONS,
  VISIBILITY_FILTER_OPTIONS,
  budgetAmounts,
  clampProjectPage,
  countByStatus,
  countByVisibility,
  filterProjects,
  isPublicPageVisible,
  paginateProjects,
  parsePageNumber,
  parseProjectSort,
  parseStatusFilter,
  parseVisibilityFilter,
  projectMetaLine,
  projectPageHref,
  projectPageSizeForWidth,
  projectsListHref,
  resultTextFor,
  shouldRewriteListPage,
  sortProjects,
  type VisibilityFilter,
} from "./projects-helpers";
import { NewProjectLauncher } from "./new-project-dialog";
import { formatAdminDate } from "@/components/admin/shared/format-date";

type ProjectListItem = Project & { updatedAt?: string };
type ProjectsProps = {
  projects: readonly ProjectListItem[];
  term?: { id: string; label: string };
};

function ProjectUpdated({ updatedAt }: { updatedAt?: string }) {
  const iso = updatedAt?.split("#")[0];
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return <span>Unavailable</span>;
  return (
    <time dateTime={date.toISOString()} title={formatAdminDate(date, { time: true })}>
      {formatAdminDate(date)}
    </time>
  );
}

function projectStatusTone(status: Project["status"]): "success" | "warning" | "info" {
  if (status === "Completed") return "success";
  if (status === "Ongoing") return "warning";
  return "info";
}

function ProjectVisibility({
  project,
  showLabel = false,
}: {
  project: Project;
  showLabel?: boolean;
}) {
  const shown = isPublicPageVisible(project);
  const state = shown ? "Shown" : "Hidden";
  return (
    <span className="admin-projects-visibility">
      <StatusChip domain="project-visibility" state={state} tone={shown ? "info" : "neutral"}>
        {showLabel ? `Public page: ${state}` : state}
      </StatusChip>
    </span>
  );
}

function BudgetUsed({ project }: { project: Project }) {
  const amounts = budgetAmounts(project);
  if (amounts === null) {
    // A spend with no planned budget still shows the spend: "No budget set"
    // alone reads as no activity.
    const spent = project.details?.budgetSpentCents;
    if (typeof spent === "number" && Number.isFinite(spent) && spent > 0) {
      return (
        <span className="admin-projects-budget">
          <span className="admin-projects-budget__text">{formatMoneyDisplay(spent)}</span>
          <span className="admin-projects-budget__none">No budget set</span>
        </span>
      );
    }
    return <span className="admin-projects-budget__none">No budget set</span>;
  }
  const { spentCents, plannedCents, percent, barWidth } = amounts;
  const over = percent > 100;
  return (
    <span className="admin-projects-budget">
      <span className="admin-projects-budget__text">
        {formatMoneyDisplay(spentCents)}
        <span className="admin-projects-budget__none"> of {formatMoneyDisplay(plannedCents)}</span>
      </span>
      <span
        className="admin-projects-budget__bar"
        role="img"
        aria-label={
          over
            ? `Budget ${percent}% used of ${formatMoneyDisplay(plannedCents)}, over budget`
            : `Budget ${percent}% used of ${formatMoneyDisplay(plannedCents)}`
        }
      >
        <span
          className={`admin-projects-budget__fill${over ? " is-over" : ""}`}
          style={{ width: `${barWidth}%` }}
        />
      </span>
    </span>
  );
}

function ProjectName({ project }: { project: Project }) {
  return (
    <span className="admin-projects-name">
      <span className="admin-projects-name__title">{project.name}</span>
      <span className="admin-projects-name__slug">/projects/{project.slug}</span>
    </span>
  );
}

function ProjectsExplorerInner({ projects, term }: ProjectsProps) {
  usePageTitle({ title: "Projects" });
  const router = useRouter();
  const searchParams = useSearchParams();
  const query = searchParams.get("q") ?? "";
  const status = parseStatusFilter(searchParams.get("status"));
  const visibility = parseVisibilityFilter(searchParams.get("visibility"));
  const sort = parseProjectSort(searchParams.get("sort"));
  const requestedPage = parsePageNumber(searchParams.get("page"));

  const replaceView = useCallback(
    (next: {
      q?: string;
      status?: ReturnType<typeof parseStatusFilter>;
      visibility?: VisibilityFilter;
      sort?: ReturnType<typeof parseProjectSort>;
      page?: number;
    }) => {
      // Search and filter edits replace history; explicit pagination uses
      // real links (push) via PaginationBar hrefs below.
      router.replace(projectsListHref(searchParams, next), { scroll: false });
    },
    [router, searchParams],
  );

  const setSearchText = useCallback(
    (value: string) => replaceView({ q: value, page: 1 }),
    [replaceView],
  );
  const searchText = query;

  const filtered = useMemo(
    () => sortProjects(filterProjects(projects, { q: query, status, visibility }), sort),
    [projects, query, status, visibility, sort],
  );
  // Counts stay contextual: search plus the other group applies, the own
  // group does not.
  const statusCounts = useMemo(
    () => countByStatus(projects, query, visibility),
    [projects, query, visibility],
  );
  const visibilityCounts = useMemo(
    () => countByVisibility(projects, query, status),
    [projects, query, status],
  );

  const [viewportWidth, setViewportWidth] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setViewportWidth(window.innerWidth);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  const pageSize =
    viewportWidth === null ? projectPageSizeForWidth(1440) : projectPageSizeForWidth(viewportWidth);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = clampProjectPage(requestedPage, filtered.length, pageSize);
  const rows = paginateProjects(filtered, page, pageSize);

  useEffect(() => {
    // Never rewrite the address from the assumed desktop width: a deep link
    // like ?page=3 can be valid on a phone (10 rows) while the 25-row
    // assumption clamps it away. Rewrite only once the width is measured.
    if (viewportWidth === null) return;
    if (shouldRewriteListPage(requestedPage, page, true)) replaceView({ page });
  }, [page, replaceView, requestedPage, viewportWidth]);

  const filtersActive = status !== "all" || visibility !== "any" || query.trim() !== "";

  const clearAll = useCallback(() => {
    router.replace(
      projectsListHref(searchParams, { q: "", status: "all", visibility: "any", page: 1 }),
      {
        scroll: false,
      },
    );
  }, [router, searchParams]);

  const activeFilters = useMemo(() => {
    const tokens: Array<{ key: string; label: string; onRemove: () => void }> = [];
    if (status !== "all") {
      tokens.push({
        key: "status",
        label: `Status: ${status}`,
        onRemove: () => replaceView({ status: "all", page: 1 }),
      });
    }
    if (visibility !== "any") {
      tokens.push({
        key: "visibility",
        label: `Public page: ${visibility === "public" ? "Public" : "Hidden"}`,
        onRemove: () => replaceView({ visibility: "any", page: 1 }),
      });
    }
    if (query.trim() !== "") {
      tokens.push({
        key: "q",
        label: `Search: “${query.trim()}”`,
        onRemove: () => {
          replaceView({ q: "", page: 1 });
        },
      });
    }
    return tokens;
  }, [query, replaceView, status, visibility]);

  return (
    <div className="admin-projects-page adm-list-page" data-projects-register>
      <PageToolbar
        label="Projects filters"
        tourTarget="projects-toolbar"
        sortHelpId="projects.sort"
        search={{
          label: "Project name",
          placeholder: "Project name",
          value: searchText,
          debounceMs: 300,
          onChange: setSearchText,
          tourTarget: "projects-search",
        }}
        filter={
          <FilterMenu
            dataTour="projects-filter"
            activeCount={(status !== "all" ? 1 : 0) + (visibility !== "any" ? 1 : 0)}
            onClear={() => replaceView({ status: "all", visibility: "any", page: 1 })}
            groups={[
              {
                id: "status",
                label: "Status",
                type: "radio",
                options: STATUS_FILTER_OPTIONS.map((option) => ({
                  value: option.value,
                  label: option.label,
                  count:
                    option.value === "all"
                      ? statusCounts.Proposed + statusCounts.Ongoing + statusCounts.Completed
                      : (statusCounts[option.value as "Proposed" | "Ongoing" | "Completed"] ?? 0),
                })),
                value: status,
                defaultValue: "all",
                helpId: "projects.status-filter",
                onChange: (value) =>
                  replaceView({
                    status: parseStatusFilter(Array.isArray(value) ? (value[0] ?? null) : value),
                    page: 1,
                  }),
              },
              {
                id: "visibility",
                label: "Public page",
                type: "radio",
                options: VISIBILITY_FILTER_OPTIONS.map((option) => ({
                  value: option.value,
                  label: option.label,
                  count:
                    option.value === "any"
                      ? visibilityCounts.public + visibilityCounts.hidden
                      : (visibilityCounts[option.value as "public" | "hidden"] ?? 0),
                })),
                value: visibility,
                defaultValue: "any",
                helpId: "projects.visibility-filter",
                onChange: (value) =>
                  replaceView({
                    visibility: parseVisibilityFilter(
                      Array.isArray(value) ? (value[0] ?? null) : value,
                    ),
                    page: 1,
                  }),
              },
            ]}
          />
        }
        sort={
          <SortMenu
            options={PROJECT_SORT_OPTIONS}
            value={sort}
            helpId="projects.sort"
            onChange={(value) => replaceView({ sort: parseProjectSort(value), page: 1 })}
          />
        }
        primary={term && <NewProjectLauncher term={term} />}
        activeFilters={activeFilters}
        onClearAll={filtersActive ? clearAll : undefined}
      />
      <Surface
        variant="list"
        label="Projects"
        tourTarget="projects-table"
        header={{ start: resultTextFor(filtered.length) }}
      >
        {viewportWidth === null ? (
          <LoadingRegion label="Loading projects" />
        ) : (
          <>
            <ScrollTable<ProjectListItem>
              caption="Council projects: status, public page, budget used and updated"
              columns={[
                {
                  key: "name",
                  header: "Name",
                  render: (project) => <ProjectName project={project} />,
                },
                {
                  key: "status",
                  header: "Status",
                  width: "140px",
                  render: (project) => (
                    <StatusChip tone={projectStatusTone(project.status)}>
                      {project.status}
                    </StatusChip>
                  ),
                },
                {
                  key: "public",
                  header: "Public page",
                  width: "120px",
                  render: (project) => <ProjectVisibility project={project} />,
                },
                {
                  key: "budget",
                  header: "Budget used",
                  width: "160px",
                  align: "end",
                  render: (project) => <BudgetUsed project={project} />,
                },
                {
                  key: "updated",
                  header: "Updated",
                  width: "120px",
                  render: (project) => <ProjectUpdated updatedAt={project.updatedAt} />,
                },
              ]}
              rows={rows}
              rowKey={(project) => project.id}
              rowHref={(project) => projectPageHref(project.slug)}
              // The kit follows rowHref (a real GuardedLink, so new-tab and
              // keyboard open work); a separate onRowOpen would never fire.
              rowLabel={(project) => `Open ${project.name} in the editor`}
              mobile={{
                primary: (project) => project.name,
                meta: (project) => projectMetaLine(project, true),
                trailing: (project) => <ProjectVisibility project={project} showLabel />,
              }}
              emptyState={
                <EmptyState
                  title={filtersActive ? "No projects match these filters" : "No projects yet"}
                  description={
                    filtersActive
                      ? "Try a different search or clear the filters."
                      : "Add the first council project to get started."
                  }
                  variant={filtersActive ? "no-matches" : "true-empty"}
                  embedded
                >
                  {filtersActive ? (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={(event) => {
                        // Keep keyboard focus in the register when this button disappears.
                        if (event.detail === 0)
                          event.currentTarget
                            .closest("[data-projects-register]")
                            ?.querySelector<HTMLInputElement>('input[type="search"]')
                            ?.focus();
                        clearAll();
                      }}
                    >
                      Clear filters
                    </Button>
                  ) : null}
                </EmptyState>
              }
            />
            <PaginationBar
              page={page}
              pageCount={pageCount}
              total={filtered.length}
              pageSize={pageSize}
              hrefFor={(next) => projectsListHref(searchParams, { page: next })}
            />
          </>
        )}
      </Surface>
    </div>
  );
}

export function ProjectsExplorer({ projects, term }: ProjectsProps) {
  return (
    <Suspense fallback={<Skeleton label="Loading projects" />}>
      <ProjectsExplorerInner projects={projects} term={term} />
    </Suspense>
  );
}
