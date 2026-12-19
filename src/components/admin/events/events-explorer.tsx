"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { AdminEvent } from "@/domain/events";
import type { AdminTerm } from "@/domain/terms";
import { formatAdminDate } from "@/components/admin/shared/format-date";
import {
  Button,
  ButtonLink,
  EmptyState,
  FilterMenu,
  LoadingRegion,
  PageToolbar,
  PaginationBar,
  ScrollTable,
  Skeleton,
  SortMenu,
  StatusChip,
  Surface,
  usePageTitle,
} from "@/components/admin/ui";

function selected(raw: string | null, values: readonly string[]) {
  return [...new Set((raw ?? "").split(",").filter((value) => values.includes(value)))];
}
export function eventListHref(
  params: { toString(): string },
  fields: Record<string, string | null>,
) {
  const next = new URLSearchParams(params.toString());
  for (const [key, value] of Object.entries(fields)) {
    const normalized = key === "q" ? (value?.trim() ?? "") : (value ?? "");
    if (
      !normalized ||
      (key === "page" && normalized === "1") ||
      (key === "sort" && normalized === "newest")
    ) {
      next.delete(key);
    } else {
      next.set(key, normalized);
    }
  }
  return `/admin/events${next.size ? `?${next}` : ""}`;
}

export function matchesEventSearch(
  event: Pick<AdminEvent, "title" | "location" | "slug">,
  query: string,
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return `${event.title} ${event.location} ${event.slug}`.toLowerCase().includes(needle);
}

function EventsList({
  events,
  terms,
}: {
  events: readonly AdminEvent[];
  terms: readonly AdminTerm[];
}) {
  usePageTitle({ title: "Events" });
  const router = useRouter();
  const params = useSearchParams();
  const q = params.get("q") ?? "";
  const trimmedQuery = q.trim();
  const status = selected(params.get("status"), ["draft", "published"]);
  const termIds = selected(
    params.get("term"),
    terms.map((term) => term.id),
  );
  const sort = ["oldest", "title"].includes(params.get("sort") ?? "")
    ? params.get("sort")!
    : "newest";
  const listRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setWidth(window.innerWidth);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  const replace = useCallback(
    (changes: Record<string, string | null>) =>
      router.replace(eventListHref(params, { ...changes, page: null }), { scroll: false }),
    [params, router],
  );
  const onSearchChange = useCallback((value: string) => replace({ q: value }), [replace]);
  const searched = useMemo(
    () => events.filter((event) => matchesEventSearch(event, trimmedQuery)),
    [events, trimmedQuery],
  );
  const matchesStatus = (event: AdminEvent) =>
    !status.length || status.includes(event.published ? "published" : "draft");
  const matchesTerm = (event: AdminEvent) => !termIds.length || termIds.includes(event.termId);
  const filtered = searched
    .filter((event) => matchesStatus(event) && matchesTerm(event))
    .sort((a, b) =>
      sort === "title"
        ? a.title.localeCompare(b.title) || a.id.localeCompare(b.id)
        : (sort === "oldest" ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)) ||
          a.id.localeCompare(b.id),
    );
  const pageSize = width !== null && width < 768 ? 10 : 25;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const rawPage = params.get("page");
  const requested = /^\d{1,6}$/.test(rawPage ?? "") ? Math.max(1, Number(rawPage)) : 1;
  const page = Math.min(requested, pageCount);
  useEffect(() => {
    if (width !== null && requested !== page)
      router.replace(eventListHref(params, { page: String(page) }), { scroll: false });
  }, [requested, page, width, router, params]);
  const termName = (id: string) => {
    const term = terms.find((term) => term.id === id);
    return term ? `${term.semester} · ${term.academicYear}` : "Unavailable term";
  };
  const clear = () => {
    replace({ q: null, status: null, term: null });
  };
  const tokens = [
    ...status.map((value) => ({
      key: value,
      label: `Status: ${value === "draft" ? "Draft" : "Published"}`,
      onRemove: () => replace({ status: status.filter((status) => status !== value).join(",") }),
    })),
    ...termIds.map((value) => ({
      key: value,
      label: `Term: ${termName(value)}`,
      onRemove: () => replace({ term: termIds.filter((id) => id !== value).join(",") }),
    })),
    ...(trimmedQuery
      ? [
          {
            key: "q",
            label: `Search: ${trimmedQuery}`,
            onRemove: () => {
              replace({ q: null });
            },
          },
        ]
      : []),
  ];
  return (
    <div className="admin-projects-page adm-list-page" ref={listRef}>
      <PageToolbar
        label="Events filters"
        tourTarget="events-toolbar"
        search={{
          label: "Search events",
          placeholder: "Search events",
          value: trimmedQuery,
          debounceMs: 300,
          onChange: onSearchChange,
          tourTarget: "events-search",
        }}
        filter={
          <FilterMenu
            activeCount={status.length + termIds.length}
            onClear={() => replace({ status: null, term: null })}
            groups={[
              {
                id: "status",
                label: "Status",
                type: "checkbox",
                value: status,
                defaultValue: [],
                helpId: "events.status-filter",
                options: [
                  {
                    value: "draft",
                    label: "Draft",
                    count: searched.filter((event) => matchesTerm(event) && !event.published)
                      .length,
                  },
                  {
                    value: "published",
                    label: "Published",
                    count: searched.filter((event) => matchesTerm(event) && event.published).length,
                  },
                ],
                onChange: (value) =>
                  replace({ status: (Array.isArray(value) ? value : [value]).join(",") }),
              },
              {
                id: "term",
                label: "Term",
                type: "checkbox",
                value: termIds,
                defaultValue: [],
                helpId: "events.term-filter",
                options: terms.map((term) => ({
                  value: term.id,
                  label: termName(term.id),
                  count: searched.filter(
                    (event) => matchesStatus(event) && event.termId === term.id,
                  ).length,
                })),
                onChange: (value) =>
                  replace({ term: (Array.isArray(value) ? value : [value]).join(",") }),
              },
            ]}
          />
        }
        sort={
          <SortMenu
            value={sort}
            helpId="events.sort"
            options={[
              { value: "newest", label: "Newest" },
              { value: "oldest", label: "Oldest" },
              { value: "title", label: "Title" },
            ]}
            onChange={(value) => replace({ sort: value })}
          />
        }
        primary={
          <ButtonLink href="/admin/events/new" variant="primary" data-tour="events-add">
            New event
          </ButtonLink>
        }
        activeFilters={tokens}
        onClearAll={tokens.length ? clear : undefined}
      />
      <Surface
        variant="list"
        label="Events"
        tourTarget="events-table"
        header={{ start: `${filtered.length} ${filtered.length === 1 ? "event" : "events"}` }}
      >
        {width === null ? (
          <LoadingRegion label="Loading events" />
        ) : (
          <>
            <ScrollTable<AdminEvent>
              caption="Council events"
              rows={filtered.slice((page - 1) * pageSize, page * pageSize)}
              rowKey={(event) => event.id}
              rowHref={(event) => `/admin/events/${encodeURIComponent(event.id)}/edit`}
              rowLabel={(event) => `Open ${event.title} in the editor`}
              columns={[
                {
                  key: "title",
                  header: "Event",
                  render: (event) => (
                    <span className="admin-projects-name">
                      <span className="admin-projects-name__title">{event.title}</span>
                      <span className="admin-projects-name__slug">{event.location}</span>
                    </span>
                  ),
                },
                {
                  key: "date",
                  header: "Date",
                  width: "160px",
                  render: (event) => (
                    <time dateTime={event.date}>{formatAdminDate(event.date)}</time>
                  ),
                },
                { key: "term", header: "Term", render: (event) => termName(event.termId) },
                {
                  key: "status",
                  header: "Status",
                  width: "120px",
                  render: (event) => (
                    <StatusChip domain="event" state={event.published ? "published" : "draft"}>
                      {event.published ? "Published" : "Draft"}
                    </StatusChip>
                  ),
                },
              ]}
              mobile={{
                primary: (event) => event.title,
                meta: (event) =>
                  `${formatAdminDate(event.date)} · ${event.location} · ${termName(event.termId)}`,
                trailing: (event) => (
                  <StatusChip domain="event" state={event.published ? "published" : "draft"}>
                    {event.published ? "Published" : "Draft"}
                  </StatusChip>
                ),
              }}
              emptyState={
                <EmptyState
                  embedded
                  variant={tokens.length ? "no-matches" : "true-empty"}
                  title={tokens.length ? "No events match these filters" : "No events yet"}
                  description={
                    tokens.length
                      ? "Try a different search or clear the filters."
                      : "Add your first council event."
                  }
                >
                  {tokens.length ? (
                    <Button
                      variant="secondary"
                      onClick={(event) => {
                        // The empty-state button disappears after clearing. Keep keyboard focus
                        // in the list without opening the software keyboard on pointer taps.
                        if (event.detail === 0)
                          listRef.current
                            ?.querySelector<HTMLInputElement>('input[type="search"]')
                            ?.focus();
                        clear();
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
              hrefFor={(next) => eventListHref(params, { page: String(next) })}
            />
          </>
        )}
      </Surface>
    </div>
  );
}
export function EventsExplorer(props: {
  events: readonly AdminEvent[];
  terms: readonly AdminTerm[];
}) {
  return (
    <Suspense fallback={<Skeleton label="Loading events" />}>
      <EventsList {...props} />
    </Suspense>
  );
}
