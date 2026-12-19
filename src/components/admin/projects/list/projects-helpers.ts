import type { Project, ProjectStatus } from "@/domain/fixture";
import { resolveProjectDetailsPublic } from "@/domain/public-board";

/** Phone density: 10 rows per page on narrow viewports. */
export const PROJECT_PAGE_SIZE = 10;

/** Desktop density: 25 rows per page on roomy viewports. */
export const PROJECT_PAGE_SIZE_DESKTOP = 25;

/** Viewport widths at or below this value use the phone page size. */
export const PROJECT_PHONE_MAX_WIDTH = 767;

export function projectPageSizeForWidth(width: number): number {
  return width <= PROJECT_PHONE_MAX_WIDTH ? PROJECT_PAGE_SIZE : PROJECT_PAGE_SIZE_DESKTOP;
}

export const STATUS_FILTERS = [
  "Proposed",
  "Ongoing",
  "Completed",
] as const satisfies readonly ProjectStatus[];

export type StatusFilter = "all" | ProjectStatus;

export type VisibilityFilter = "any" | "public" | "hidden";

export type ProjectSort = "name" | "status" | "newest";

export const SORT_OPTIONS: readonly { value: ProjectSort; label: string }[] = [
  { value: "name", label: "Name A–Z" },
  { value: "newest", label: "Newest" },
  { value: "status", label: "Status" },
];

export function parseStatusFilter(value: string | null): StatusFilter {
  return value === "Ongoing" || value === "Completed" || value === "Proposed" ? value : "all";
}

export function parseVisibilityFilter(value: string | null): VisibilityFilter {
  return value === "public" || value === "hidden" ? value : "any";
}

export function parseProjectSort(value: string | null): ProjectSort {
  return value === "status" || value === "newest" ? value : "name";
}

export function parsePageNumber(value: string | null): number {
  if (!value || !/^[1-9]\d*$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) ? page : 1;
}

/** Client mirror of the server slug generator (validation.ts generatedSlug). */
export function previewSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type NewProjectErrors = {
  name?: string;
  slug?: string;
  status?: string;
  summary?: string;
};

export function validateNewProject(input: {
  name: string;
  status: string;
  summary: string;
  slug?: string;
  slugCustom?: boolean;
}): NewProjectErrors {
  const errors: NewProjectErrors = {};
  const name = input.name.trim();
  if (name.length === 0) errors.name = "Enter a project name";
  else if (Array.from(name).length < 3) errors.name = "Use at least 3 characters.";
  else if (Array.from(name).length > 120) errors.name = "Use no more than 120 characters.";
  if (input.status !== "Ongoing" && input.status !== "Completed" && input.status !== "Proposed") {
    errors.status = "Choose a status";
  }
  if (input.slugCustom) {
    const slug = (input.slug ?? "").trim();
    if (slug.length === 0) errors.slug = "Enter a web address";
    else if (slug.length > 60) errors.slug = "Use no more than 60 characters.";
    else if (!SLUG_PATTERN.test(slug))
      errors.slug = "Use lowercase letters, numbers and single hyphens.";
  } else if (name.length > 0 && previewSlug(name).length === 0) {
    errors.slug = "Add a web address using lowercase letters, numbers and hyphens.";
  }
  if (Array.from(input.summary).length > 280) errors.summary = "Use no more than 280 characters.";
  return errors;
}

export type ProjectFilters = {
  q?: string;
  status?: StatusFilter;
  visibility?: VisibilityFilter;
};

export function filterProjects(
  projects: readonly Project[],
  filters: ProjectFilters = {},
): Project[] {
  const { q = "", status = "all", visibility = "any" } = filters;
  const needle = q.trim().toLowerCase();
  return projects.filter((project) => {
    if (status !== "all" && project.status !== status) return false;
    if (visibility === "public" && !isPublicPageVisible(project)) return false;
    if (visibility === "hidden" && isPublicPageVisible(project)) return false;
    if (needle.length === 0) return true;
    return project.name.toLowerCase().includes(needle) || project.id.toLowerCase().includes(needle);
  });
}

export function countByStatus(
  projects: readonly Project[],
  query: string,
  visibility: VisibilityFilter,
): Record<ProjectStatus, number> {
  const counts: Record<ProjectStatus, number> = { Proposed: 0, Ongoing: 0, Completed: 0 };
  for (const project of filterProjects(projects, { q: query, status: "all", visibility })) {
    counts[project.status] += 1;
  }
  return counts;
}

export function countByVisibility(
  projects: readonly Project[],
  query: string,
  status: StatusFilter,
): { public: number; hidden: number } {
  let visible = 0;
  let hidden = 0;
  for (const project of filterProjects(projects, { q: query, status, visibility: "any" })) {
    if (isPublicPageVisible(project)) visible += 1;
    else hidden += 1;
  }
  return { public: visible, hidden };
}

const STATUS_ORDER: Record<ProjectStatus, number> = { Ongoing: 0, Proposed: 1, Completed: 2 };

export function projectIdYear(id: string): number {
  const match = /^PROJ-(\d{4})-\d+$/.exec(id);
  return match ? Number(match[1]) : 0;
}

export function projectIdNumber(id: string): number {
  const match = /-(\d+)$/.exec(id);
  return match ? Number(match[1]) : 0;
}

export function sortProjects(projects: readonly Project[], sort: ProjectSort): Project[] {
  const rows = [...projects];
  if (sort === "status") {
    rows.sort(
      (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.name.localeCompare(b.name),
    );
  } else if (sort === "newest") {
    rows.sort(
      (a, b) =>
        projectIdYear(b.id) - projectIdYear(a.id) ||
        projectIdNumber(b.id) - projectIdNumber(a.id) ||
        b.id.localeCompare(a.id),
    );
  } else {
    rows.sort((a, b) => a.name.localeCompare(b.name));
  }
  return rows;
}

export function paginateProjects<T>(
  rows: readonly T[],
  page: number,
  perPage = PROJECT_PAGE_SIZE,
): T[] {
  return rows.slice((page - 1) * perPage, page * perPage);
}

export function pageCountFor(total: number, perPage = PROJECT_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / perPage));
}

export function clampProjectPage(page: number, total: number, perPage: number): number {
  return Math.min(Math.max(page, 1), pageCountFor(total, perPage));
}

/**
 * A page-clamp URL rewrite is only safe once the viewport width is known.
 * The server render and the first client render assume a desktop width, so
 * rewriting then would destroy a deep-linked phone page (e.g. ?page=3 valid
 * at 10 rows but clamped at 25) before the true width is measured.
 */
export function shouldRewriteListPage(
  requested: number,
  resolved: number,
  widthKnown: boolean,
): boolean {
  return widthKnown && requested !== resolved;
}

export type ProjectsQuery = {
  q?: string;
  status?: StatusFilter;
  visibility?: VisibilityFilter;
  sort?: ProjectSort;
  page?: number;
};

/** Row destination: the full-page project editor. */
export function projectPageHref(slug: string): string {
  return `/admin/projects/${encodeURIComponent(slug)}/edit`;
}

/**
 * Merge-style list href: only the owned keys (q, status, visibility, sort,
 * page) change, every other search parameter survives. Defaults drop out so
 * the URL stays clean.
 */
export function projectsListHref(
  current: URLSearchParams | Readonly<Record<string, string>>,
  next: ProjectsQuery = {},
): string {
  const params = new URLSearchParams(
    current instanceof URLSearchParams ? current.toString() : current,
  );
  const q = next.q?.trim() ?? "";
  if (next.q !== undefined) {
    if (q) params.set("q", q);
    else params.delete("q");
  }
  if (next.status !== undefined) {
    if (next.status === "all") params.delete("status");
    else params.set("status", next.status);
  }
  if (next.visibility !== undefined) {
    if (next.visibility === "any") params.delete("visibility");
    else params.set("visibility", next.visibility);
  }
  if (next.sort !== undefined) {
    if (next.sort === "name") params.delete("sort");
    else params.set("sort", next.sort);
  }
  if (next.page !== undefined) {
    if (next.page <= 1) params.delete("page");
    else params.set("page", String(next.page));
  }
  const suffix = params.toString();
  return suffix ? `/admin/projects?${suffix}` : "/admin/projects";
}

export const STATUS_FILTER_OPTIONS: readonly { value: StatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "Proposed", label: "Proposed" },
  { value: "Ongoing", label: "Ongoing" },
  { value: "Completed", label: "Completed" },
];

export const VISIBILITY_FILTER_OPTIONS: readonly { value: VisibilityFilter; label: string }[] = [
  { value: "any", label: "Any" },
  { value: "public", label: "Public" },
  { value: "hidden", label: "Hidden" },
];

export function isPublicPageVisible(project: Project): boolean {
  return project.published && resolveProjectDetailsPublic(project.status, project.detailsPublic);
}

export type BudgetAmounts = {
  spentCents: number;
  plannedCents: number;
  percent: number;
  barWidth: number;
};

const pesoShortFormatter = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const pesoExactFormatter = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Compact pesos for tight table cells (whole amounts lose the centavos). */
export function formatPesoShort(cents: number | null | undefined): string {
  if (typeof cents !== "number" || !Number.isFinite(cents)) return "—";
  return cents % 100 === 0 ? pesoShortFormatter.format(cents / 100) : formatPesoExact(cents);
}

/** Exact pesos with centavos. */
export function formatPesoExact(cents: number | null | undefined): string {
  if (typeof cents !== "number" || !Number.isFinite(cents)) return "—";
  return pesoExactFormatter.format(cents / 100);
}

export function budgetAmounts(project: Project): BudgetAmounts | null {
  const planned = project.details?.budgetPlannedCents;
  const spent = project.details?.budgetSpentCents;
  if (typeof planned !== "number" || !Number.isFinite(planned) || planned <= 0) return null;
  if (typeof spent !== "number" || !Number.isFinite(spent) || spent < 0) return null;
  const percent = Math.round((spent / planned) * 100);
  return {
    spentCents: spent,
    plannedCents: planned,
    percent,
    barWidth: Math.min(100, Math.max(0, percent)),
  };
}

/** "Ongoing · ₱12,000 of ₱20,000" meta line for phone rows. */
export function projectMetaLine(project: Project, showBudgetLabel = false): string {
  const amounts = budgetAmounts(project);
  // One precision for the whole line: mixed "₱12,000 of ₱20,000.50" reads as
  // two different formats, so any centavos anywhere switches both to exact.
  const budget = amounts
    ? (() => {
        const exact = amounts.spentCents % 100 !== 0 || amounts.plannedCents % 100 !== 0;
        const format = exact ? formatPesoExact : formatPesoShort;
        return `${format(amounts.spentCents)} of ${format(amounts.plannedCents)}`;
      })()
    : "No budget set";
  return `${project.status} · ${showBudgetLabel ? "Budget used: " : ""}${budget}`;
}

export function resultTextFor(total: number): string {
  return `${total} ${total === 1 ? "project" : "projects"}`;
}

export const PROJECT_SORT_OPTIONS = SORT_OPTIONS;
