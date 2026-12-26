"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { AdminMeeting, AdminOfficer } from "@/domain/admin-data";
import {
  Button,
  EmptyState,
  FilterMenu,
  LoadingRegion,
  PageToolbar,
  PaginationBar,
  SortMenu,
  Surface,
  usePageTitle,
} from "@/components/admin/ui";
import {
  filterAndSortOfficers,
  officerEmptyState,
  officerPageCount,
  officerPageSizeForWidth,
  officersHref,
  OFFICER_SORT_OPTIONS,
  paginateOfficers,
  parseOfficerSort,
} from "./officers-helpers";
import { OfficerEditorDialog } from "./officer-editor-dialog";
import { OfficerOrderDialog } from "./officer-order-dialog";
import { OfficerSheet } from "./officer-sheet";
import type { OfficerStatusChange } from "./officer-status-controls";
import { OfficersTable } from "./officers-table";
import { OfficersLoading } from "./officers-page-states";

function OfficersExplorerInner({
  officers,
  meetings,
  canViewMeetings,
  expectedTermId,
}: {
  officers: readonly AdminOfficer[];
  meetings: readonly AdminMeeting[];
  canViewMeetings: boolean;
  expectedTermId: string;
}) {
  usePageTitle({ title: "Officers" });
  const router = useRouter();
  const searchParams = useSearchParams();
  const currentParams = searchParams.toString();
  const query = searchParams.get("q") ?? "";
  const committees = useMemo(
    () =>
      Array.from(new Set(officers.map((officer) => officer.committee.trim()).filter(Boolean))).sort(
        (a, b) => a.localeCompare(b),
      ),
    [officers],
  );
  const committee = useMemo(
    () =>
      new URLSearchParams(currentParams)
        .getAll("committee")
        .filter((value) => committees.includes(value)),
    [committees, currentParams],
  );
  const includeFormer = searchParams.get("former") === "1";
  const sort = parseOfficerSort(searchParams.get("sort"));
  const [lastStatusChange, setLastStatusChange] = useState<OfficerStatusChange | null>(null);
  const updateUrl = useCallback(
    (patch: Record<string, string | readonly string[] | null>, resetPage = false) => {
      router.replace(officersHref(currentParams, patch, resetPage), {
        scroll: false,
      });
    },
    [currentParams, router],
  );

  const setDraftQuery = useCallback(
    (value: string) => updateUrl({ q: value.trim() || null }, true),
    [updateUrl],
  );

  const filtered = useMemo(
    () =>
      filterAndSortOfficers(officers, meetings, {
        query,
        committee,
        includeFormer,
        sort,
      }),
    [committee, includeFormer, meetings, officers, query, sort],
  );
  const contextual = useMemo(
    () =>
      filterAndSortOfficers(officers, meetings, {
        query,
        committee: [],
        includeFormer,
        sort,
      }),
    [includeFormer, meetings, officers, query, sort],
  );
  const [viewportWidth, setViewportWidth] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setViewportWidth(window.innerWidth);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  const pageSize = officerPageSizeForWidth(viewportWidth ?? 1440);
  const pageCount = officerPageCount(filtered.length, pageSize);
  const rawPage = Number(searchParams.get("page") ?? "1");
  const page = Number.isFinite(rawPage) ? Math.min(pageCount, Math.max(1, Math.trunc(rawPage))) : 1;
  useEffect(() => {
    if (viewportWidth !== null && rawPage !== page)
      updateUrl({ page: page === 1 ? null : String(page) });
  }, [page, rawPage, updateUrl, viewportWidth]);
  const selectedOfficer = officers.find((officer) => officer.id === searchParams.get("id")) ?? null;
  const positions = Array.from(new Set(officers.map((officer) => officer.position))).sort((a, b) =>
    a.localeCompare(b),
  );
  const emptyState = officerEmptyState(officers.length, filtered.length);
  function clearFilters() {
    updateUrl({ q: null, committee: null, former: null }, true);
  }
  // Hiding former officers is not an explicit filter, so "clear filters" can
  // never bring them back; offer the one action that does. Only when nothing
  // else narrows the list, otherwise the query or committee is the dead end.
  const onlyHiddenByFormer =
    emptyState === "no-match" && !includeFormer && query.trim() === "" && committee.length === 0;
  const activeFilters = [
    ...committee.map((value) => ({
      key: value,
      label: `Committee: ${value}`,
      onRemove: () => updateUrl({ committee: committee.filter((item) => item !== value) }, true),
    })),
    ...(includeFormer
      ? [
          {
            key: "former",
            label: "Former officers included",
            onRemove: () => updateUrl({ former: null }, true),
          },
        ]
      : []),
    ...(query.trim()
      ? [
          {
            key: "q",
            label: `Search: “${query.trim()}”`,
            onRemove: () => {
              updateUrl({ q: null }, true);
            },
          },
        ]
      : []),
  ];

  return (
    <div className="admin-officers-page adm-list-page">
      <PageToolbar
        label="Officers filters"
        tourTarget="officers-toolbar"
        search={{
          label: "Search officers",
          placeholder: "Search officers",
          value: query,
          debounceMs: 300,
          onChange: setDraftQuery,
        }}
        filter={
          <FilterMenu
            helpId="officers.filters"
            activeCount={committee.length + (includeFormer ? 1 : 0)}
            onClear={() => updateUrl({ committee: null, former: null }, true)}
            groups={[
              {
                id: "committee",
                label: "Committee",
                type: "checkbox",
                options: committees.map((value) => ({
                  value,
                  label: value,
                  count: contextual.filter((officer) => officer.committee === value).length,
                })),
                value: committee,
                onChange: (value) =>
                  updateUrl({ committee: Array.isArray(value) ? value : [value] }, true),
              },
              {
                id: "former",
                label: "Include",
                type: "checkbox",
                options: [{ value: "former", label: "Former officers" }],
                value: includeFormer ? ["former"] : [],
                onChange: (value) =>
                  updateUrl(
                    {
                      former: Array.isArray(value) && value.includes("former") ? "1" : null,
                    },
                    true,
                  ),
              },
            ]}
          />
        }
        sort={
          <SortMenu
            helpId="officers.sort"
            options={OFFICER_SORT_OPTIONS}
            value={sort}
            onChange={(value) => updateUrl({ sort: value === "public-order" ? null : value }, true)}
          />
        }
        secondary={
          <span className="admin-officers-order-action">
            <OfficerOrderDialog officers={officers} />
          </span>
        }
        primary={
          <OfficerEditorDialog
            committees={committees}
            positions={positions}
            expectedTermId={expectedTermId}
          />
        }
        activeFilters={activeFilters}
        onClearAll={activeFilters.length ? clearFilters : undefined}
      />
      {/* No header count here: the shared PaginationBar already states how many
          officers match, and two numbers for the same fact read as a bug. */}
      <Surface variant="list" label="Officer directory" tourTarget="officers-table">
        {viewportWidth === null ? (
          <LoadingRegion label="Loading officers" />
        ) : (
          <>
            <OfficersTable
              officers={paginateOfficers(filtered, page, pageSize)}
              meetings={meetings}
              paramsText={currentParams}
              emptyState={
                <EmptyState
                  title={
                    emptyState === "empty" ? "No officers yet" : "No officers match these filters"
                  }
                  description={
                    emptyState === "empty"
                      ? "Add an officer to start the council list."
                      : onlyHiddenByFormer
                        ? "Every officer left is a former officer. Include them to see the full council record."
                        : "Try another search or clear the filters."
                  }
                  embedded
                  variant={emptyState === "empty" ? "true-empty" : "no-matches"}
                >
                  {emptyState === "no-match" ? (
                    onlyHiddenByFormer ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => updateUrl({ former: "1" }, true)}
                      >
                        Include former officers
                      </Button>
                    ) : (
                      <Button type="button" variant="secondary" onClick={clearFilters}>
                        Clear filters
                      </Button>
                    )
                  ) : null}
                </EmptyState>
              }
            />
            <PaginationBar
              page={page}
              pageCount={pageCount}
              total={filtered.length}
              pageSize={pageSize}
              hrefFor={(nextPage) =>
                officersHref(currentParams, {
                  page: nextPage === 1 ? null : String(nextPage),
                })
              }
            />
          </>
        )}
      </Surface>
      <OfficerSheet
        key={selectedOfficer?.id ?? "closed"}
        officer={selectedOfficer}
        meetings={meetings}
        canViewMeetings={canViewMeetings}
        committees={committees}
        positions={positions}
        lastStatusChange={lastStatusChange}
        onStatusChange={setLastStatusChange}
        onClose={() => updateUrl({ id: null })}
      />
    </div>
  );
}

export function OfficersExplorer(props: {
  officers: readonly AdminOfficer[];
  meetings: readonly AdminMeeting[];
  canViewMeetings: boolean;
  expectedTermId: string;
}) {
  return (
    <Suspense fallback={<OfficersLoading />}>
      <OfficersExplorerInner {...props} />
    </Suspense>
  );
}
