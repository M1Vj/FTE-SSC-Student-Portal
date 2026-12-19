"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Button } from "./buttons";
import { Sheet } from "./dialogs";
import { GuardedLink } from "./guarded-link";

export type FilterOption = { value: string; label: string; count?: number };
export type FilterChipsProps = {
  label: string;
  options: readonly FilterOption[];
  value: string;
  onChange: (value: string) => void;
  allLabel?: string;
  allValue?: string;
};

/** @deprecated v2: use FilterMenu in a PageToolbar; active filters render as tokens. */
export function FilterChips({
  label,
  options,
  value,
  onChange,
  allLabel = "All",
  allValue = "all",
}: FilterChipsProps) {
  const visibleOptions = [
    { value: allValue, label: allLabel },
    ...options.filter((option) => option.value !== allValue),
  ];

  return (
    <div className="admin-kit-filter-chips" role="group" aria-label={label}>
      {visibleOptions.map((option) => (
        <button
          className="admin-kit-filter-chip"
          type="button"
          aria-pressed={value === option.value}
          key={option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
          {option.count !== undefined ? (
            <span className="admin-kit-filter-chip__count">{option.count}</span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

export type ToolbarSearch = {
  label: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
};

export type ToolbarProps = {
  search?: ToolbarSearch;
  searchLabel?: string;
  searchPlaceholder?: string;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  /** Alias for onSearchChange when using the top-level search props. */
  onChange?: (value: string) => void;
  filters?: ReactNode;
  actions?: ReactNode;
  resultText?: ReactNode;
  activeFilterCount?: number;
  onClearFilters?: () => void;
};

const MOBILE_FILTERS_QUERY = "(max-width: 639px)";

function subscribeToMobileFilterLayout(onChange: () => void) {
  if (typeof window === "undefined") return () => undefined;
  const media = window.matchMedia(MOBILE_FILTERS_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function getMobileFilterLayout() {
  return typeof window !== "undefined" && window.matchMedia(MOBILE_FILTERS_QUERY).matches;
}

function getServerFilterLayout() {
  return false;
}

function SearchControl({ search, id }: { search: ToolbarSearch; id: string }) {
  const clear = () => search.onChange("");
  const placeholder = search.placeholder?.slice(0, 24);
  return (
    <div className="admin-kit-toolbar__search">
      <label htmlFor={id}>{search.label}</label>
      <div className="admin-kit-toolbar__search-control">
        <input
          id={id}
          type="search"
          placeholder={placeholder}
          value={search.value}
          onChange={(event) => search.onChange(event.currentTarget.value)}
        />
        <svg
          className="admin-kit-toolbar__search-icon"
          viewBox="0 0 20 20"
          aria-hidden="true"
          focusable="false"
        >
          <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
          <path
            d="m12.5 12.5 4 4"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.7"
          />
        </svg>
        {search.value ? (
          <button
            type="button"
            className="admin-kit-toolbar__clear-search"
            onClick={clear}
            aria-label="Clear search"
          >
            <span aria-hidden="true">×</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function Toolbar({
  search,
  searchLabel,
  searchPlaceholder,
  searchValue,
  onSearchChange,
  onChange,
  filters,
  actions,
  resultText,
  activeFilterCount = 0,
  onClearFilters,
}: ToolbarProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersOpenRef = useRef(filtersOpen);
  const mobileFilterLayout = useSyncExternalStore(
    subscribeToMobileFilterLayout,
    getMobileFilterLayout,
    getServerFilterLayout,
  );
  const toolbarId = useId().replaceAll(":", "");
  const toolbarRef = useRef<HTMLElement>(null);
  const updateSearch = onSearchChange ?? onChange;
  const topLevelSearch =
    searchLabel && searchValue !== undefined && updateSearch
      ? {
          label: searchLabel,
          placeholder: searchPlaceholder,
          value: searchValue,
          onChange: updateSearch,
        }
      : undefined;
  const resolvedSearch = search ?? topLevelSearch;

  useEffect(() => {
    const media = window.matchMedia(MOBILE_FILTERS_QUERY);
    function closeMobileFilters(event: MediaQueryListEvent) {
      if (event.matches || !filtersOpenRef.current) return;
      filtersOpenRef.current = false;
      setFiltersOpen(false);
      window.setTimeout(() => {
        const search = toolbarRef.current?.querySelector<HTMLInputElement>('input[type="search"]');
        const desktopFilter = toolbarRef.current?.querySelector<HTMLElement>(
          ".admin-kit-toolbar__desktop-filters button, .admin-kit-toolbar__desktop-filters input, .admin-kit-toolbar__desktop-filters select",
        );
        (search ?? desktopFilter)?.focus();
      }, 0);
    }
    media.addEventListener("change", closeMobileFilters);
    return () => media.removeEventListener("change", closeMobileFilters);
  }, []);

  return (
    <section ref={toolbarRef} className="admin-kit-toolbar" aria-label="List controls">
      <div className="admin-kit-toolbar__top">
        {resolvedSearch ? (
          <SearchControl search={resolvedSearch} id={`${toolbarId}-search`} />
        ) : null}
        {actions ? <div className="admin-kit-toolbar__actions">{actions}</div> : null}
      </div>
      {filters && !mobileFilterLayout ? (
        <div className="admin-kit-toolbar__desktop-filters">{filters}</div>
      ) : null}
      {resultText ? (
        <p className="admin-kit-toolbar__result" aria-live="polite">
          {resultText}
        </p>
      ) : null}
      {filters ? (
        <>
          <Button
            className="admin-kit-toolbar__mobile-trigger"
            variant="secondary"
            type="button"
            onClick={() => {
              filtersOpenRef.current = true;
              setFiltersOpen(true);
            }}
            aria-haspopup="dialog"
          >
            Filters
            {activeFilterCount > 0 ? (
              <span className="admin-kit-toolbar__count">{activeFilterCount}</span>
            ) : null}
          </Button>
          {mobileFilterLayout ? (
            <Sheet
              open={filtersOpen}
              onOpenChange={(open) => {
                filtersOpenRef.current = open;
                setFiltersOpen(open);
              }}
              side="bottom"
              title="Filters"
              description="Refine the results shown below."
              footer={
                onClearFilters ? (
                  <Button variant="ghost" type="button" onClick={onClearFilters}>
                    Clear filters
                  </Button>
                ) : undefined
              }
            >
              <div className="admin-kit-toolbar__mobile-filters">{filters}</div>
            </Sheet>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

function PageControl({
  page,
  currentPage,
  href,
  onPageChange,
  disabled = false,
  children,
  ariaLabel,
}: {
  page: number;
  currentPage: number;
  href: string | undefined;
  onPageChange?: (page: number) => void;
  disabled?: boolean;
  children: ReactNode;
  ariaLabel: string;
}) {
  if (page === currentPage && !disabled) {
    return (
      <span className="admin-kit-pagination__page is-current" aria-current="page">
        {children}
      </span>
    );
  }
  if (disabled) {
    return (
      <button
        className="admin-kit-pagination__page"
        type="button"
        aria-label={ariaLabel}
        aria-disabled="true"
        onClick={(event) => event.preventDefault()}
      >
        {children}
      </button>
    );
  }
  if (href) {
    function handleClick(event: MouseEvent<HTMLAnchorElement>) {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
        return;
      onPageChange?.(page);
    }
    return (
      <GuardedLink
        className="admin-kit-pagination__page"
        href={href}
        onClick={handleClick}
        aria-label={ariaLabel}
      >
        {children}
      </GuardedLink>
    );
  }
  return (
    <button
      className="admin-kit-pagination__page"
      type="button"
      onClick={() => onPageChange?.(page)}
      aria-label={ariaLabel}
      disabled={!onPageChange}
    >
      {children}
    </button>
  );
}

export type PaginationProps = {
  page: number;
  pageCount: number;
  hrefFor?: (page: number) => string | undefined;
  onPageChange?: (page: number) => void;
};

export function Pagination({ page, pageCount, hrefFor, onPageChange }: PaginationProps) {
  if (pageCount <= 1) return null;
  const safePage = Math.min(Math.max(page, 1), pageCount);
  const pageNumbers = [
    ...new Set(
      [1, pageCount, safePage - 1, safePage, safePage + 1].filter(
        (number) => number >= 1 && number <= pageCount,
      ),
    ),
  ].sort((a, b) => a - b);

  return (
    <nav className="admin-kit-pagination" aria-label="Pagination">
      <PageControl
        page={safePage - 1}
        currentPage={safePage}
        href={safePage > 1 ? hrefFor?.(safePage - 1) : undefined}
        onPageChange={onPageChange}
        disabled={safePage <= 1}
        ariaLabel="Previous page"
      >
        Previous
      </PageControl>
      <span className="admin-kit-pagination__status" aria-live="polite" aria-atomic="true">
        Page {safePage} of {pageCount}
      </span>
      {pageNumbers.map((number, index) => (
        <span className="admin-kit-pagination__slot" key={number}>
          {index > 0 && number - (pageNumbers[index - 1] ?? number) > 1 ? (
            <span className="admin-kit-pagination__ellipsis" aria-hidden="true">
              …
            </span>
          ) : null}
          <PageControl
            page={number}
            currentPage={safePage}
            href={hrefFor?.(number)}
            onPageChange={onPageChange}
            ariaLabel={`Page ${number}`}
          >
            {number}
          </PageControl>
        </span>
      ))}
      <PageControl
        page={safePage + 1}
        currentPage={safePage}
        href={safePage < pageCount ? hrefFor?.(safePage + 1) : undefined}
        onPageChange={onPageChange}
        disabled={safePage >= pageCount}
        ariaLabel="Next page"
      >
        Next
      </PageControl>
    </nav>
  );
}
