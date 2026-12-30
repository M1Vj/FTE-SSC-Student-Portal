"use client";
import { useOptionSettings } from "@/components/admin/settings/lists-context";
import { allOptions, optionLabel } from "@/domain/site-settings";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { AdminRecord } from "@/domain/admin-data";
import {
  Button,
  EmptyState,
  FilterMenu,
  PageToolbar,
  PaginationBar,
  ScrollTable,
  SortMenu,
  StatusChip,
  Surface,
  usePageTitle,
} from "@/components/admin/ui";
import * as guardedLink from "@/components/admin/ui/guarded-link";
import {
  clampRecordPage,
  countRecordsByStatus,
  countRecordsByType,
  filterRecords,
  formatRecordDate,
  paginateRecords,
  parseRecordPage,
  parseRecordSort,
  parseRecordStatusFilter,
  parseRecordTypes,
  recordPageSizeForWidth,
  recordStatusLabel,
  recordTypeOptions,
  statusTone,
  recordsPageHref,
  safeRecordFileHref,
  shouldRewriteRecordPage,
  sortRecords,
  type RecordStatusFilter,
  type RecordViewState,
} from "./records-helpers";
import { RecordDetailDialog } from "./record-detail-dialog";
import { RecordFormDialog } from "./record-form-dialog";
import { CorrectionSettingsNotice } from "./records-load-error";

const STATUS_OPTIONS = ["All", "Draft", "Waiting for review", "Public", "Archived"].map(
  (status) => ({
    value: status,
    label: status,
  }),
);

const SORT_OPTIONS = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "title", label: "Title A–Z" },
];

function queryFromHref(href: string): string {
  const withoutHash = href.split("#", 1)[0] ?? "";
  const queryIndex = withoutHash.indexOf("?");
  return queryIndex >= 0 ? withoutHash.slice(queryIndex + 1) : "";
}

type HistoryEntrySnapshot = { href: string; state: unknown };
type AcceptedDetailNavigation = {
  id: string;
  query: string;
  href: string;
  priorEntries: HistoryEntrySnapshot[];
};

function historyStateKey(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;
  const candidate = (value as Record<string, unknown>).key;
  return typeof candidate === "string" ? candidate : null;
}

function hasDistinctHistoryStateKey(previous: unknown, next: unknown): boolean {
  const previousKey = historyStateKey(previous);
  const nextKey = historyStateKey(next);
  return previousKey !== null && nextKey !== null && previousKey !== nextKey;
}

function appendDistinctHistoryEntry(
  entries: HistoryEntrySnapshot[],
  entry: HistoryEntrySnapshot,
): void {
  const entryKey = historyStateKey(entry.state);
  if (
    !entries.some(
      (existing) => existing.href === entry.href && historyStateKey(existing.state) === entryKey,
    )
  ) {
    entries.push(entry);
  }
}

function isMatchingCommittedRouteEntry(
  accepted: AcceptedDetailNavigation,
  searchQuery: string,
  currentHref: string,
): boolean {
  if (searchQuery === accepted.query) return currentHref === accepted.href;
  try {
    const target = new URL(accepted.href);
    const current = new URL(currentHref);
    return (
      target.origin === current.origin &&
      target.pathname === current.pathname &&
      target.hash === current.hash &&
      new URLSearchParams(current.search).toString() === searchQuery
    );
  } catch {
    return false;
  }
}

function isSameRecordCommittedEntry(
  accepted: AcceptedDetailNavigation,
  searchQuery: string,
  currentHref: string,
): boolean {
  if (searchQuery === accepted.query) return currentHref === accepted.href;
  if (new URLSearchParams(searchQuery).get("id") !== accepted.id) return false;
  return isMatchingCommittedRouteEntry(accepted, searchQuery, currentHref);
}

function syncCommittedDetailHistory(
  priorEntries: readonly HistoryEntrySnapshot[],
  targetHref: string,
): void {
  if (
    "syncUnsavedChangesCommittedHistory" in guardedLink &&
    typeof guardedLink.syncUnsavedChangesCommittedHistory === "function"
  ) {
    guardedLink.syncUnsavedChangesCommittedHistory({ priorEntries, targetHref });
  }
}

export function RecordsExplorer({
  records,
  term,
  today,
  allowCorrections = false,
  reports,
}: {
  records: readonly AdminRecord[];
  term?: { id: string; label: string };
  today: string;
  allowCorrections?: boolean | null;
  reports?: ReactNode;
}) {
  usePageTitle({ title: "Records" });
  const optionSettings = useOptionSettings();
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchQuery = searchParams.toString();
  const currentQuery = useRef(searchParams.toString());
  const committedQuery = useRef(searchQuery);
  const [queryState, setQueryState] = useState<{
    committed: string;
    pending: readonly string[];
    acknowledgedQueued: boolean;
  }>(() => ({ committed: searchQuery, pending: [], acknowledgedQueued: false }));
  let pendingQueries = queryState.pending;
  let acknowledgedQueued = queryState.acknowledgedQueued;
  if (queryState.committed !== searchQuery) {
    const pendingIndex = queryState.pending.indexOf(searchQuery);
    acknowledgedQueued = pendingIndex >= 0;
    pendingQueries = acknowledgedQueued ? queryState.pending.slice(pendingIndex + 1) : [];
    setQueryState({ committed: searchQuery, pending: pendingQueries, acknowledgedQueued });
  }
  const activeQuery = pendingQueries.at(-1) ?? searchQuery;
  const activeParams = useMemo(() => new URLSearchParams(activeQuery), [activeQuery]);

  const query = activeParams.get("q") ?? "";
  const allTypes = useMemo(
    () =>
      recordTypeOptions(
        records,
        allOptions(optionSettings, "documentTypes")
          .map((option) => option.value)
          .sort(),
      ),
    [records, optionSettings],
  );
  const selectedTypes = useMemo(
    () => parseRecordTypes(activeParams.get("type"), allTypes, activeParams.get("typeEncoding")),
    [activeParams, allTypes],
  );
  const unavailableTypes = selectedTypes.filter((type) => !allTypes.includes(type));
  const statusFilter = parseRecordStatusFilter(activeParams.get("status"));
  const sort = parseRecordSort(activeParams.get("sort"));
  const requestedPage = parseRecordPage(activeParams.get("page"));
  const selectedId = activeParams.get("id");
  const selectedRecord = records.find((record) => record.id === selectedId) ?? null;
  const selectedRecordId = selectedRecord?.id ?? null;
  const selectedRecordIdRef = useRef<string | null>(selectedRecordId);
  const listRef = useRef<HTMLDivElement>(null);
  const acceptedDetailRef = useRef<AcceptedDetailNavigation | null>(null);

  useEffect(() => {
    const onPopState = () => {
      acceptedDetailRef.current = null;
      currentQuery.current = committedQuery.current;
      setQueryState((current) =>
        current.pending.length === 0 && !current.acknowledgedQueued
          ? current
          : { committed: current.committed, pending: [], acknowledgedQueued: false },
      );
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const queuePendingQuery = useCallback((nextQuery: string) => {
    currentQuery.current = nextQuery;
    setQueryState((current) => {
      if (
        (nextQuery !== current.committed || current.pending.length > 0) &&
        current.pending.at(-1) !== nextQuery
      ) {
        return {
          committed: current.committed,
          pending: [...current.pending, nextQuery],
          acknowledgedQueued: false,
        };
      }
      return current;
    });
  }, []);

  const updateOwnedDetail = useCallback((href: string, explicitRecordId?: string) => {
    const nextQuery = queryFromHref(href);
    const nextId = new URLSearchParams(nextQuery).get("id");
    const existing = acceptedDetailRef.current;
    const ownedId = explicitRecordId ?? existing?.id ?? selectedRecordIdRef.current;
    if (nextId !== null && nextId === ownedId) {
      const priorEntries = existing?.id === nextId ? [...existing.priorEntries] : [];
      appendDistinctHistoryEntry(priorEntries, {
        href: window.location.href,
        state: window.history.state,
      });
      acceptedDetailRef.current = {
        id: nextId,
        query: nextQuery,
        href: new URL(href, window.location.href).href,
        priorEntries,
      };
    } else {
      acceptedDetailRef.current = null;
    }
    return nextQuery;
  }, []);

  const replaceView = useCallback(
    (next: Partial<RecordViewState>) => {
      // Search and filter edits replace history; explicit pagination uses
      // real links (push) via PaginationBar hrefs below. Reading from the
      // latest written query avoids dropping rapid filter/search edits before
      // useSearchParams() commits the previous transition.
      const href = recordsPageHref(new URLSearchParams(currentQuery.current), next);
      const nextQuery = updateOwnedDetail(href);
      queuePendingQuery(nextQuery);
      router.replace(href, { scroll: false });
    },
    [queuePendingQuery, router, updateOwnedDetail],
  );

  const handleRowNavigate = useCallback(
    (record: AdminRecord, href: string) => {
      const nextQuery = updateOwnedDetail(href, record.id);
      queuePendingQuery(nextQuery);
    },
    [queuePendingQuery, updateOwnedDetail],
  );

  const handlePageNavigate = useCallback(
    (_nextPage: number, href: string) => {
      const nextQuery = updateOwnedDetail(href);
      queuePendingQuery(nextQuery);
    },
    [queuePendingQuery, updateOwnedDetail],
  );

  const searchText = query;
  const setSearchText = useCallback(
    (value: string) => replaceView({ q: value, page: 1 }),
    [replaceView],
  );
  const [formOpen, setFormOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);

  const filteredRecords = useMemo(
    () =>
      sortRecords(
        filterRecords(records, {
          q: query,
          types: selectedTypes,
          status: statusFilter,
        }),
        sort,
      ),
    [query, records, sort, statusFilter, selectedTypes],
  );
  // Type counts stay contextual: search + status apply, the type group does not.
  const typeCounts = useMemo(
    () => countRecordsByType(filterRecords(records, { q: query, types: [], status: statusFilter })),
    [query, records, statusFilter],
  );
  // Status counts stay contextual: search + type apply, the status group does not.
  const statusCounts = useMemo(
    () =>
      countRecordsByStatus(
        filterRecords(records, { q: query, types: selectedTypes, status: "All" }),
      ),
    [query, records, selectedTypes],
  );
  const [viewportWidth, setViewportWidth] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setViewportWidth(window.innerWidth);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  const pageSize =
    viewportWidth === null ? recordPageSizeForWidth(1440) : recordPageSizeForWidth(viewportWidth);
  const pageCount = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  const page = clampRecordPage(requestedPage, filteredRecords.length, pageSize);
  const visibleRecords = paginateRecords(filteredRecords, page, pageSize);

  useEffect(() => {
    const previousCommitted = committedQuery.current;
    const committedChanged = previousCommitted !== searchQuery;
    committedQuery.current = searchQuery;
    currentQuery.current = activeQuery;
    selectedRecordIdRef.current = selectedRecordId;

    const accepted = acceptedDetailRef.current;
    if (!accepted) return;

    if (activeQuery !== accepted.query || selectedRecordId !== accepted.id) {
      acceptedDetailRef.current = null;
      return;
    }

    const currentEntry = { href: window.location.href, state: window.history.state };
    const acknowledgedByCoalescedSameUrlPush =
      !committedChanged &&
      searchQuery === accepted.query &&
      accepted.priorEntries[0]?.href === accepted.href &&
      currentEntry.href === accepted.href &&
      hasDistinctHistoryStateKey(accepted.priorEntries[0].state, currentEntry.state);

    if (acknowledgedByCoalescedSameUrlPush) {
      acceptedDetailRef.current = null;
      if (pendingQueries.length > 0 || acknowledgedQueued) {
        const clearPendingQueryState = () =>
          setQueryState((current) =>
            current.pending.length === 0 && !current.acknowledgedQueued
              ? current
              : { committed: searchQuery, pending: [], acknowledgedQueued: false },
          );
        clearPendingQueryState();
      }
      syncCommittedDetailHistory(accepted.priorEntries, accepted.href);
      return;
    }

    if (!committedChanged) return;

    const targetCommitted = pendingQueries.length === 0 && searchQuery === accepted.query;
    const shouldSync =
      isSameRecordCommittedEntry(accepted, searchQuery, currentEntry.href) ||
      (!targetCommitted &&
        acknowledgedQueued &&
        pendingQueries.length > 0 &&
        isMatchingCommittedRouteEntry(accepted, searchQuery, currentEntry.href));
    if (shouldSync) {
      syncCommittedDetailHistory(accepted.priorEntries, currentEntry.href);
    }

    if (targetCommitted) {
      acceptedDetailRef.current = null;
      return;
    }

    if (shouldSync) {
      appendDistinctHistoryEntry(accepted.priorEntries, currentEntry);
    }
  }, [
    acknowledgedQueued,
    activeQuery,
    pendingQueries.length,
    searchParams,
    searchQuery,
    selectedRecordId,
  ]);
  const visibleTypeOptions = allTypes
    .filter((type) => (typeCounts[type] ?? 0) > 0 || selectedTypes.includes(type))
    .map((type) => ({
      value: type,
      label: optionLabel(optionSettings, "documentTypes", type),
      count: typeCounts[type] ?? 0,
    }));

  useEffect(() => {
    // Never clamp ?page= from the pre-hydration 25-row desktop assumption:
    // a deep link or reload on ?page=2/?page=3 is valid on phones (10 rows).
    if (shouldRewriteRecordPage(requestedPage, page, viewportWidth)) replaceView({ page });
  }, [page, replaceView, requestedPage, viewportWidth]);

  // Drop a stale ?id= that matches no record so pagination and Back do not
  // keep carrying a dead detail link.
  const staleId = searchParams.has("id") && selectedRecord === null;
  useEffect(() => {
    if (staleId && activeParams.has("id")) replaceView({ id: null });
  }, [activeParams, replaceView, staleId]);

  const openAdd = useCallback(() => {
    setFormKey((key) => key + 1);
    setFormOpen(true);
  }, [setFormKey, setFormOpen]);
  const closeDetail = useCallback(() => replaceView({ id: null }), [replaceView]);
  const refreshRecords = useCallback(() => router.refresh(), [router]);
  const savedRecord = useCallback(() => {
    setFormOpen(false);
    setFormKey((key) => key + 1);
    router.refresh();
  }, [router, setFormOpen, setFormKey]);

  const [searchResetEpoch, setSearchResetEpoch] = useState(0);
  const clearAll = useCallback(() => {
    setSearchResetEpoch((current) => current + 1);
    replaceView({ q: "", types: [], status: "All", page: 1, id: null });
  }, [replaceView]);

  const activeFilters: Array<{ key: string; label: string; onRemove: () => void }> = [
    ...(statusFilter !== "All"
      ? [
          {
            key: "status",
            label: `Status: ${statusFilter}`,
            onRemove: () => replaceView({ status: "All", page: 1 }),
          },
        ]
      : []),
    ...(selectedTypes.length > 0
      ? [
          {
            key: "type",
            label: `Type: ${selectedTypes.map((type) => optionLabel(optionSettings, "documentTypes", type)).join(", ")}`,
            onRemove: () => replaceView({ types: [], page: 1 }),
          },
        ]
      : []),
    ...(query.trim() !== ""
      ? [
          {
            key: "q",
            label: `Search: “${query.trim()}”`,
            onRemove: () => {
              setSearchResetEpoch((current) => current + 1);
              replaceView({ q: "", page: 1 });
            },
          },
        ]
      : []),
  ];

  const filtersActive = statusFilter !== "All" || selectedTypes.length > 0 || query.trim() !== "";
  const resultText = `${filteredRecords.length} record${filteredRecords.length === 1 ? "" : "s"}`;

  return (
    <div className="rec-page adm-list-page" ref={listRef}>
      {allowCorrections === null && !selectedRecord ? (
        <CorrectionSettingsNotice onRetry={refreshRecords} />
      ) : null}
      <PageToolbar
        label="Records filters"
        tourTarget="records-toolbar"
        search={{
          label: "Search records",
          placeholder: "Title or record number",
          value: searchText,
          debounceMs: 300,
          resetEpoch: searchResetEpoch,
          onChange: setSearchText,
          tourTarget: "records-search",
        }}
        filter={
          <FilterMenu
            dataTour="records-filter"
            activeCount={(statusFilter !== "All" ? 1 : 0) + (selectedTypes.length > 0 ? 1 : 0)}
            onClear={() => replaceView({ status: "All", types: [], page: 1 })}
            groups={[
              {
                id: "status",
                label: "Status",
                type: "radio",
                options: STATUS_OPTIONS.map((option) => ({
                  ...option,
                  count:
                    option.value === "All"
                      ? Object.values(statusCounts).reduce((total, value) => total + value, 0)
                      : (statusCounts[option.value as Exclude<RecordStatusFilter, "All">] ?? 0),
                })),
                value: statusFilter,
                defaultValue: "All",
                helpId: "records.status-filter",
                onChange: (value) =>
                  replaceView({
                    status: (Array.isArray(value) ? value[0] : value) as RecordStatusFilter,
                    page: 1,
                  }),
              },
              {
                id: "type",
                label: "Type",
                type: "checkbox",
                options: visibleTypeOptions,
                value: selectedTypes,
                defaultValue: [],
                helpId: "records.type-filter",
                onChange: (value) => {
                  const toggled = (Array.isArray(value) ? value : [value]).filter((entry) =>
                    allTypes.includes(entry),
                  );
                  const next = [...toggled].sort(
                    (left, right) => allTypes.indexOf(left) - allTypes.indexOf(right),
                  );
                  replaceView({ types: next, page: 1 });
                },
              },
            ]}
          />
        }
        sort={
          <SortMenu
            options={SORT_OPTIONS}
            value={sort}
            helpId="records.sort"
            onChange={(value) => replaceView({ sort: parseRecordSort(value), page: 1 })}
          />
        }
        primary={
          <Button type="button" variant="primary" onClick={openAdd} data-tour="records-add">
            Add record
          </Button>
        }
        activeFilters={activeFilters}
        onClearAll={filtersActive ? clearAll : undefined}
      />
      {unavailableTypes.length > 0 ? (
        <p role="status">
          Unavailable record types: {unavailableTypes.map((type) => `“${type}”`).join(", ")}. Only
          available selections can match. Change or clear the type filter to see other records.
        </p>
      ) : null}
      <Surface variant="list" label="Records" header={{ start: resultText }}>
        <ScrollTable
          caption="Records"
          tourTarget="records-table"
          columns={[
            {
              key: "title",
              header: "Title",
              render: (record: AdminRecord) => (
                <span className="rec-primary-cell">
                  <span className="rec-primary-cell__title">{record.title}</span>
                  <small className="rec-primary-cell__number">{record.id}</small>
                </span>
              ),
            },
            {
              key: "type",
              header: "Type",
              width: "160px",
              render: (record: AdminRecord) =>
                optionLabel(optionSettings, "documentTypes", record.type),
            },
            {
              key: "date",
              header: "Document date",
              width: "120px",
              render: (record: AdminRecord) => formatRecordDate(record.docDate),
            },
            {
              key: "file",
              header: "File",
              width: "80px",
              render: (record: AdminRecord) => {
                const fileHref = safeRecordFileHref(record.filePath);
                return fileHref ? (
                  <a
                    className="rec-file-link"
                    href={fileHref}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open file ${record.title}`}
                  >
                    PDF
                  </a>
                ) : (
                  <>
                    <span aria-hidden="true">—</span>
                    <span className="admin-kit-sr-only">No file attached</span>
                  </>
                );
              },
            },
            {
              key: "status",
              header: "Status",
              width: "140px",
              render: (record: AdminRecord) => (
                <StatusChip tone={statusTone(record.status)}>
                  {recordStatusLabel(record.status)}
                </StatusChip>
              ),
            },
          ]}
          rows={visibleRecords}
          rowKey={(record) => record.id}
          rowHref={(record) => recordsPageHref(activeParams, { id: record.id })}
          onRowNavigate={handleRowNavigate}
          rowLabel={(record) => `Open details for ${record.title}`}
          mobile={{
            primary: (record: AdminRecord) => record.title,
            // Council V5: phone rows keep the muted record number from the
            // desktop primary cell so the row still identifies the record.
            meta: (record: AdminRecord) => (
              <>
                {record.id} · {optionLabel(optionSettings, "documentTypes", record.type)} ·{" "}
                <span className="rec-mobile-date">
                  {formatRecordDate(record.docDate)}
                  {safeRecordFileHref(record.filePath) && (
                    <span className="rec-mobile-file">PDF</span>
                  )}
                </span>
              </>
            ),
            trailing: (record: AdminRecord) => (
              <StatusChip tone={statusTone(record.status)}>
                {recordStatusLabel(record.status)}
              </StatusChip>
            ),
          }}
          emptyState={
            <EmptyState
              title="No records found"
              description={
                filtersActive
                  ? "Try a different search or clear the filters."
                  : "Add your first council record to get started."
              }
              variant={filtersActive ? "no-matches" : "true-empty"}
              embedded
            >
              {filtersActive ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={(event) => {
                    // Keep keyboard focus in the toolbar when the empty-state
                    // button unmounts, without opening a mobile keyboard on taps.
                    if (event.detail === 0)
                      listRef.current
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
          total={filteredRecords.length}
          pageSize={pageSize}
          hrefFor={(next) => recordsPageHref(activeParams, { page: next })}
          onPageNavigate={handlePageNavigate}
        />
      </Surface>
      {reports}
      <RecordDetailDialog
        key={selectedRecord ? `record-${term?.id}-${selectedRecord.id}` : "record-none"}
        termId={term?.id}
        record={selectedRecord}
        open={selectedRecord !== null}
        onOpenChange={(next) => {
          if (!next) closeDetail();
        }}
        onChanged={refreshRecords}
        allowCorrections={allowCorrections}
        types={allTypes}
      />
      <RecordFormDialog
        key={formKey}
        // Lesson 6 (one modal): the create form never co-opens with the
        // detail dialog. If ?id= arrives while a draft is open (Back/Forward),
        // the detail wins and the draft waits underneath instead of stacking
        // a second backdrop.
        open={formOpen && selectedRecord === null}
        onOpenChange={setFormOpen}
        record={null}
        term={term}
        types={allTypes}
        today={today}
        onSaved={savedRecord}
      />
    </div>
  );
}
