"use client";

import { formatPublicDate } from "@/lib/public-format";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type {
  AcademicTerm,
  TermDocumentRecord,
  TermProjectPublication,
  TermPublication,
} from "@/domain/public-board";

type EvidenceKind = "project" | "record" | "report";
export type EvidenceFilter = "all" | EvidenceKind;

export type EvidenceItem = Readonly<{
  id: string;
  termId: string;
  kind: EvidenceKind;
  title: string;
  context: string;
  status: string;
  href: string;
  searchText: string;
}>;

type EvidenceFinderProps = Readonly<{
  publication: TermPublication;
  term: AcademicTerm;
}>;

const KIND_LABELS: Readonly<Record<EvidenceKind, string>> = {
  project: "Project",
  record: "Record",
  report: "Report",
};

const FILTER_LABELS: Readonly<Record<EvidenceFilter, string>> = {
  all: "All evidence",
  project: "Projects",
  record: "Records",
  report: "Reports",
};

function projectTitle(project: TermProjectPublication): string {
  return project.title ?? project.name;
}

function encodeTerm(term: AcademicTerm): string {
  return encodeURIComponent(term.slug);
}

function recordHref(term: AcademicTerm, kind: "record" | "report", id: string): string {
  const section = kind === "record" ? "records" : "reports";
  return `/?term=${encodeTerm(term)}#${section}-${encodeURIComponent(id)}`;
}

export function normalizeEvidenceText(value: string): string {
  return value.toLowerCase();
}

function toSearchText(item: Pick<EvidenceItem, "id" | "title" | "context" | "status">): string {
  return normalizeEvidenceText(`${item.id} ${item.title} ${item.context} ${item.status}`);
}

function documentItem(
  document: TermDocumentRecord,
  term: AcademicTerm,
  kind: "record" | "report",
): EvidenceItem {
  const context = `${document.type} · ${formatPublicDate(document.date)}`;
  const item = {
    id: document.id,
    termId: document.termId,
    kind,
    title: document.title,
    context,
    status: document.status,
    href: recordHref(term, kind, document.id),
    searchText: "",
  } satisfies Omit<EvidenceItem, "searchText"> & { searchText: string };
  return { ...item, searchText: toSearchText(item) };
}

function projectItem(project: TermProjectPublication, term: AcademicTerm): EvidenceItem {
  const title = projectTitle(project);
  const item = {
    id: project.id,
    termId: project.termId,
    kind: "project" as const,
    title,
    context: project.summary,
    status: project.status,
    href: `/projects/${encodeURIComponent(project.slug)}?term=${encodeTerm(term)}`,
    searchText: "",
  } satisfies Omit<EvidenceItem, "searchText"> & { searchText: string };
  return { ...item, searchText: toSearchText(item) };
}

export function buildEvidenceIndex(
  publication: TermPublication,
  term: AcademicTerm,
): readonly EvidenceItem[] {
  return [
    ...publication.projects.map((project) => projectItem(project, term)),
    ...publication.records.map((record) => documentItem(record, term, "record")),
    ...publication.reports.map((report) => documentItem(report, term, "report")),
  ];
}

export function filterEvidence(
  items: readonly EvidenceItem[],
  query: string,
  kind: EvidenceFilter,
): readonly EvidenceItem[] {
  const normalizedQuery = normalizeEvidenceText(query.trim());
  return items.filter((item) => {
    const matchesKind = kind === "all" || item.kind === kind;
    const matchesQuery = !normalizedQuery || item.searchText.includes(normalizedQuery);
    return matchesKind && matchesQuery;
  });
}

export function evidenceSearchIsActive(query: string, kind: EvidenceFilter): boolean {
  return query.trim().length > 0 || kind !== "all";
}

function isEvidenceFilter(value: string): value is EvidenceFilter {
  return value === "all" || value === "project" || value === "record" || value === "report";
}

function countLabel(count: number): string {
  return `${count} result${count === 1 ? "" : "s"}`;
}

function kindCount(items: readonly EvidenceItem[], kind: EvidenceFilter): number {
  return kind === "all" ? items.length : items.filter((item) => item.kind === kind).length;
}

function SearchIcon() {
  return (
    <svg
      className="public-evidence-finder-search-icon"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="8.5" cy="8.5" r="5.25" />
      <path d="m12.5 12.5 4 4" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg
      className="public-evidence-finder-result-arrow"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 8h9" />
      <path d="m8.5 4.5 3.5 3.5-3.5 3.5" />
    </svg>
  );
}

export function EvidenceFinder({ publication, term }: EvidenceFinderProps) {
  const [query, setQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState<EvidenceFilter>("all");
  const searchRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const publicationKeyRef = useRef<string | null>(null);
  const items = useMemo(() => buildEvidenceIndex(publication, term), [publication, term]);
  const isActive = evidenceSearchIsActive(query, activeFilter);
  const results = useMemo(
    () => (isActive ? filterEvidence(items, query, activeFilter) : []),
    [activeFilter, isActive, items, query],
  );

  useEffect(() => {
    const publicationKey = `${publication.id}:${publication.termId}:${term.slug}`;
    if (publicationKeyRef.current === null) {
      publicationKeyRef.current = publicationKey;
      return;
    }
    if (publicationKeyRef.current === publicationKey) return;

    publicationKeyRef.current = publicationKey;
    setQuery("");
    setActiveFilter("all");
  }, [publication.id, publication.termId, term.slug]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLocaleLowerCase() !== "k") return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest('input, textarea, select, [contenteditable="true"], dialog, [role="dialog"]')
      ) {
        return;
      }
      event.preventDefault();
      searchRef.current?.focus();
    };
    document.addEventListener("keydown", handleShortcut);
    return () => document.removeEventListener("keydown", handleShortcut);
  }, []);

  const clearSearch = () => {
    setQuery("");
    searchRef.current?.focus();
  };

  const closeSearch = () => {
    setQuery("");
    setActiveFilter("all");
    searchRef.current?.blur();
    headingRef.current?.focus({ preventScroll: true });
  };

  return (
    <section
      id="evidence"
      className="public-section public-evidence-finder-section"
      data-term={term.slug}
      data-evidence-finder="true"
      aria-labelledby="evidence-finder-title"
    >
      <div className="public-section-heading public-evidence-finder-heading">
        <h2 id="evidence-finder-title" ref={headingRef} tabIndex={-1}>
          Evidence
        </h2>
        <p>Search published projects, records, and reports.</p>
      </div>

      <div className="public-evidence-finder-panel">
        <div className="public-evidence-finder-controls">
          <div className="public-evidence-finder-search-wrap">
            <label className="sr-only" htmlFor="public-evidence-finder-search">
              Search published evidence
            </label>
            <SearchIcon />
            <input
              ref={searchRef}
              id="public-evidence-finder-search"
              className="public-evidence-finder-search"
              type="search"
              inputMode="search"
              autoComplete="off"
              spellCheck={false}
              placeholder="Search by title, ID, or type"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="Search published evidence"
              aria-keyshortcuts="Control+K Meta+K"
            />
            {query.trim() ? (
              <button
                type="button"
                className="public-evidence-finder-clear"
                onClick={clearSearch}
                aria-label="Clear evidence search"
              >
                Clear
              </button>
            ) : (
              <kbd className="public-evidence-finder-shortcut" aria-hidden="true">
                ⌘K
              </kbd>
            )}
          </div>

          <div
            className="public-evidence-finder-filter-row"
            role="group"
            aria-label="Filter evidence by type"
          >
            {Object.keys(FILTER_LABELS)
              .filter(isEvidenceFilter)
              .map((filter) => (
                <button
                  key={filter}
                  type="button"
                  className={`public-evidence-finder-filter ${activeFilter === filter ? "is-active" : ""}`}
                  aria-pressed={activeFilter === filter}
                  onClick={() => setActiveFilter(filter)}
                >
                  <span>{FILTER_LABELS[filter]}</span>
                  <span className="public-evidence-finder-filter-count">
                    {kindCount(items, filter)}
                  </span>
                </button>
              ))}
          </div>
          {isActive ? (
            <button type="button" className="public-evidence-finder-close" onClick={closeSearch}>
              Close results
            </button>
          ) : null}
        </div>

        {isActive ? (
          <p className="public-evidence-finder-result-status" role="status" aria-live="polite">
            {countLabel(results.length)}
            {query.trim() ? ` for “${query.trim()}”` : " in this publication"}
          </p>
        ) : null}

        {isActive && results.length ? (
          <ul className="public-evidence-finder-results" role="list">
            {results.map((item) => (
              <li key={`${item.kind}-${item.id}`}>
                {item.kind === "project" ? (
                  <Link
                    className="public-evidence-finder-result"
                    href={item.href}
                    aria-label={`Open ${item.kind} ${item.title}`}
                  >
                    <span className="public-evidence-finder-result-topline">
                      <span className="public-evidence-finder-result-kind">
                        {KIND_LABELS[item.kind]}
                      </span>
                      <span className="public-evidence-finder-result-status">{item.status}</span>
                    </span>
                    <span className="public-evidence-finder-result-title">{item.title}</span>
                    <span className="public-evidence-finder-result-context">{item.context}</span>
                    <span className="public-evidence-finder-result-action">
                      Read published evidence
                      <ArrowIcon />
                    </span>
                  </Link>
                ) : (
                  <a
                    className="public-evidence-finder-result"
                    href={item.href}
                    aria-label={`Open ${item.kind} ${item.title}`}
                  >
                    <span className="public-evidence-finder-result-topline">
                      <span className="public-evidence-finder-result-kind">
                        {KIND_LABELS[item.kind]}
                      </span>
                      <span className="public-evidence-finder-result-status">{item.status}</span>
                    </span>
                    <span className="public-evidence-finder-result-title">{item.title}</span>
                    <span className="public-evidence-finder-result-context">{item.context}</span>
                    <span className="public-evidence-finder-result-action">
                      Open publication
                      <ArrowIcon />
                    </span>
                  </a>
                )}
              </li>
            ))}
          </ul>
        ) : isActive ? (
          <div className="public-evidence-finder-empty" role="status">
            <strong>No published evidence matches this search.</strong>
            <p>Try a different title, ID, or type.</p>
            {query ? (
              <button
                type="button"
                className="public-evidence-finder-empty-action"
                onClick={clearSearch}
              >
                Clear search
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
