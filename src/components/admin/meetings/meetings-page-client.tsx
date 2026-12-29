"use client";
import { useOptionSettings } from "@/components/admin/settings/lists-context";
import { allOptions, optionLabel } from "@/domain/site-settings";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { AdminAttendanceOption, AdminMeeting } from "@/domain/admin-data";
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
  type FilterMenuGroup,
} from "@/components/admin/ui";
import {
  clampMeetingPage,
  countMeetingsByType,
  filterMeetings,
  formatDateToken,
  formatMeetingDay,
  meetingAttendanceLabel,
  meetingDateKeys,
  meetingMetaLine,
  meetingPageSizeForWidth,
  meetingsHavePlace,
  meetingsHaveTime,
  meetingsPageHref,
  recordedMeetingHref,
  meetingTimeCell,
  paginateMeetings,
  parseMeetingDate,
  parseMeetingPage,
  parseMeetingSort,
  parseMeetingTypes,
  parseMeetingWhen,
  showMeetingTypeOption,
  sortMeetings,
  type MeetingSort,
  type MeetingWhen,
} from "./meeting-helpers";
import { MeetingScheduleDialog } from "./meeting-schedule-dialog";
import { MeetingDetailDialog } from "./meeting-detail-dialog";
import { MeetingsCalendar } from "./meetings-calendar";
import { useMeetingView } from "./meeting-view";
import { MeetingIcon } from "./meeting-icons";

const SORT_OPTIONS = [
  { value: "soonest", label: "Soonest" },
  { value: "latest", label: "Latest" },
];

function meetingStatusTone(
  status: AdminMeeting["status"],
): "info" | "warning" | "success" | "default" {
  if (status === "Upcoming") return "info";
  if (status === "Today") return "warning";
  return "success";
}

export function MeetingsPageClient({
  meetings,
  officers,
  today,
  expectedTermId,
  allowCorrections = false,
}: {
  meetings: readonly AdminMeeting[];
  officers: readonly AdminAttendanceOption[];
  today: string;
  expectedTermId?: string;
  allowCorrections?: boolean;
}) {
  usePageTitle({ title: "Meetings" });
  const optionSettings = useOptionSettings();
  const meetingTypes = useMemo(
    () => allOptions(optionSettings, "meetingTypes").map((option) => option.value),
    [optionSettings],
  );
  const router = useRouter();
  const searchParams = useSearchParams();
  const query = searchParams.get("q") ?? "";
  const when = parseMeetingWhen(searchParams.get("when") ?? searchParams.get("status"));
  const typeParam = searchParams.get("type");
  const selectedTypes = useMemo(
    () => parseMeetingTypes(typeParam, meetingTypes),
    [typeParam, meetingTypes],
  );
  const selectedDate = parseMeetingDate(searchParams.get("date"));
  const sort = parseMeetingSort(searchParams.get("sort"));
  const requestedPage = parseMeetingPage(searchParams.get("page"));
  const selectedId = searchParams.get("meeting");
  const searchText = query;
  const setSearchText = useCallback(
    (value: string) =>
      router.replace(meetingsPageHref(searchParams, { q: value, page: 1 }), { scroll: false }),
    [router, searchParams],
  );
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleDate, setScheduleDate] = useState(today);
  const [creationMode, setCreationMode] = useState<"schedule" | "past">("schedule");

  const activeOfficerIds = useMemo(
    () => new Set(officers.map((officer) => officer.id)),
    [officers],
  );
  const filtered = useMemo(
    () =>
      sortMeetings(
        filterMeetings(
          meetings,
          { q: query, when, types: selectedTypes, date: selectedDate },
          today,
        ),
        sort,
      ),
    [meetings, query, when, selectedTypes, selectedDate, today, sort],
  );
  const calendarFiltered = useMemo(
    () =>
      filterMeetings(meetings, { q: query, when: "all", types: selectedTypes, date: null }, today),
    [meetings, query, selectedTypes, today],
  );
  // O6: Time/Place columns hide at >=768px when no filtered row carries a
  // time/place, so fixtures never render an empty column. Judged on the full
  // filtered list (not the page slice) so the columns never jump between pages.
  // K11: calendar dots ride on every loaded meeting date (stable across
  // filters so dots never jump while filtering).
  const dateKeys = useMemo(() => meetingDateKeys(meetings), [meetings]);
  const showTimeColumn = useMemo(() => meetingsHaveTime(filtered), [filtered]);
  const showPlaceColumn = useMemo(() => meetingsHavePlace(filtered), [filtered]);

  // SSR-safe width without setState-in-effect (#8): useSyncExternalStore owns
  // the subscription; the server snapshot (null) matches first paint (25
  // rows), then the settled width applies the 10-row phone layout once.
  const viewportWidth = useSyncExternalStore(
    (notify) => {
      window.addEventListener("resize", notify);
      return () => window.removeEventListener("resize", notify);
    },
    () => window.innerWidth,
    () => null,
  );
  const compact = viewportWidth !== null && viewportWidth < 768;
  const { view: meetingView, ready: viewReady, chooseView } = useMeetingView(compact);
  const typeCounts = useMemo(
    () =>
      countMeetingsByType(
        meetings,
        {
          q: query,
          when: meetingView === "calendar" ? "all" : when,
          date: meetingView === "calendar" ? null : selectedDate,
        },
        today,
      ),
    [meetings, query, meetingView, when, selectedDate, today],
  );
  const pageSize =
    viewportWidth === null ? meetingPageSizeForWidth(1440) : meetingPageSizeForWidth(viewportWidth);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = clampMeetingPage(requestedPage, pageCount);
  const visible = paginateMeetings(filtered, page, pageSize);
  const selectedMeeting = meetings.find((meeting) => meeting.id === selectedId) ?? null;

  const replaceView = useCallback(
    (next: {
      q?: string;
      when?: MeetingWhen;
      types?: readonly string[];
      date?: string | null;
      sort?: MeetingSort;
      page?: number;
      meeting?: string | null;
    }) => {
      router.replace(meetingsPageHref(searchParams, next), { scroll: false });
    },
    [router, searchParams],
  );

  useEffect(() => {
    // Only rewrite the URL once the settled width is known; size flips alone
    // never trigger a replace (the slice adapts locally).
    if (viewportWidth === null) return;
    if (requestedPage !== page) replaceView({ page });
  }, [page, replaceView, requestedPage, viewportWidth]);

  const closeDetail = useCallback(() => {
    // The replace navigates (clearing ?meeting=) and refetches the list RSC
    // payload, so no extra refresh: a back-to-back refresh would fire a
    // second identical RSC stream and stall later POSTs behind it.
    replaceView({ meeting: null });
  }, [replaceView]);

  const clearAll = useCallback(() => {
    router.replace(
      meetingsPageHref(searchParams, {
        q: "",
        when: "upcoming",
        types: [],
        date: null,
        page: 1,
        meeting: null,
      }),
      { scroll: false },
    );
  }, [router, searchParams]);

  const activeFilters = useMemo(() => {
    const tokens: Array<{ key: string; label: string; onRemove: () => void }> = [];
    if (meetingView === "list" && when !== "upcoming") {
      tokens.push({
        key: "when",
        label: `When: ${when === "past" ? "Past" : "All"}`,
        onRemove: () => replaceView({ when: "upcoming", page: 1 }),
      });
    }
    if (selectedTypes.length > 0) {
      tokens.push({
        key: "type",
        label: `Type: ${selectedTypes.join(", ")}`,
        onRemove: () => replaceView({ types: [], page: 1 }),
      });
    }
    if (meetingView === "list" && selectedDate) {
      tokens.push({
        key: "date",
        label: `Date: ${formatDateToken(selectedDate)}`,
        onRemove: () => replaceView({ date: null, page: 1 }),
      });
    }
    if (query.trim() !== "") {
      tokens.push({
        key: "q",
        label: `Search: \u201c${query.trim()}\u201d`,
        onRemove: () => {
          replaceView({ q: "", page: 1 });
        },
      });
    }
    return tokens;
  }, [query, replaceView, selectedTypes, selectedDate, when, meetingView]);

  const filtersActive =
    (meetingView === "list" && (when !== "upcoming" || selectedDate !== null)) ||
    selectedTypes.length > 0 ||
    query.trim() !== "";
  const noUpcoming = !filtersActive && filtered.length === 0 && meetings.length > 0;
  const resultText = `${filtered.length} meeting${filtered.length === 1 ? "" : "s"}`;
  function recordPastMeeting() {
    setCreationMode("past");
    setScheduleDate("");
    setScheduleOpen(true);
  }
  // Zero-count TYPE options stay hidden until picked, so the filter never
  // advertises a guaranteed empty table (they reappear for unticking).
  const typeOptions = meetingTypes
    .map((type) => ({
      value: type,
      label: optionLabel(optionSettings, "meetingTypes", type),
      count: typeCounts[type] ?? 0,
    }))
    .filter((option) => showMeetingTypeOption(option.count, selectedTypes, option.value));

  return (
    <div className="meetings-page adm-list-page">
      <PageToolbar
        label="Meetings filters"
        tourTarget="meetings-toolbar"
        search={{
          label: "Search meetings",
          placeholder: "Title or place",
          value: searchText,
          debounceMs: 300,
          onChange: setSearchText,
        }}
        filter={
          <FilterMenu
            dataTour="meetings-filter"
            activeCount={
              (meetingView === "list" && when !== "upcoming" ? 1 : 0) +
              (selectedTypes.length > 0 ? 1 : 0) +
              (meetingView === "list" && selectedDate ? 1 : 0)
            }
            onClear={() => replaceView({ when: "upcoming", types: [], date: null, page: 1 })}
            groups={(
              [
                {
                  id: "when",
                  label: "When",
                  type: "radio",
                  options: [
                    { value: "upcoming", label: "Upcoming" },
                    { value: "past", label: "Past" },
                    { value: "all", label: "All" },
                  ],
                  value: when,
                  defaultValue: "upcoming",
                  onChange: (value) =>
                    replaceView({
                      when: (Array.isArray(value) ? value[0] : value) as MeetingWhen,
                      page: 1,
                    }),
                },
                {
                  id: "type",
                  label: "Type",
                  type: "checkbox",
                  options: typeOptions,
                  value: selectedTypes,
                  defaultValue: [],
                  onChange: (value) => {
                    const next = (Array.isArray(value) ? value : [value]).filter((entry) =>
                      meetingTypes.includes(entry),
                    );
                    replaceView({ types: next, page: 1 });
                  },
                },
                {
                  id: "date",
                  label: "Date",
                  type: "date",
                  // K11: calendar dots for days with meetings (kit renders the
                  // dot + "has meetings" name from these keys).
                  daysWithItems: dateKeys,
                  value: selectedDate,
                  defaultValue: null,
                  onChange: (value) => replaceView({ date: value, page: 1 }),
                },
              ] satisfies FilterMenuGroup[]
            ).filter(
              (group) => meetingView === "list" || (group.id !== "when" && group.id !== "date"),
            )}
          />
        }
        sort={
          meetingView === "list" ? (
            <SortMenu
              options={SORT_OPTIONS}
              value={sort}
              onChange={(value) => replaceView({ sort: value as MeetingSort, page: 1 })}
            />
          ) : undefined
        }
        secondary={
          <div className="meetings-view-toggle" role="group" aria-label="Meeting view">
            {(["calendar", "list"] as const).map((view) => (
              <Button
                key={view}
                variant="ghost"
                aria-pressed={meetingView === view}
                onClick={() => chooseView(view)}
                icon={<MeetingIcon name={view} />}
              >
                {view === "calendar" ? "Calendar" : "List"}
              </Button>
            ))}
          </div>
        }
        primary={
          <span className="meetings-toolbar-actions">
            <Button
              type="button"
              variant="primary"
              icon={<MeetingIcon name="plus" />}
              onClick={() => {
                setCreationMode("schedule");
                setScheduleDate(today);
                setScheduleOpen(true);
              }}
              data-tour="meetings-schedule"
            >
              Schedule meeting
            </Button>
            <Button type="button" variant="secondary" onClick={recordPastMeeting}>
              Record past meeting
            </Button>
          </span>
        }
        activeFilters={activeFilters}
        onClearAll={filtersActive ? clearAll : undefined}
      />
      <div className="meetings-view" data-ready={viewReady && viewportWidth !== null}>
        {meetingView === "calendar" ? (
          <Surface variant="list" label="Meetings" tourTarget="meetings-list">
            <MeetingsCalendar
              key={selectedDate ?? "current-month"}
              meetings={calendarFiltered}
              today={today}
              initialDate={selectedDate ?? today}
              compact={compact}
              clearNoMatches={
                filtersActive && calendarFiltered.length === 0
                  ? {
                      label: selectedTypes.length ? "Clear all filters" : "Clear search",
                      onClear: selectedTypes.length ? clearAll : () => setSearchText(""),
                    }
                  : undefined
              }
              onOpen={(id) => replaceView({ meeting: id })}
              onSchedule={(date) => {
                setCreationMode("schedule");
                setScheduleDate(date);
                setScheduleOpen(true);
              }}
            />
          </Surface>
        ) : (
          <Surface
            variant="list"
            label="Meetings"
            header={noUpcoming ? undefined : { start: resultText }}
            tourTarget="meetings-list"
          >
            <ScrollTable
              caption="Meetings"
              columns={[
                {
                  key: "date",
                  header: "Date",
                  width: "132px",
                  render: (meeting: AdminMeeting) => formatMeetingDay(meeting.date),
                },
                {
                  key: "title",
                  header: "Title",
                  render: (meeting: AdminMeeting) => (
                    <span className="meetings-primary-cell">
                      <span className="meetings-primary-cell__title">{meeting.title}</span>
                      <small className="meetings-primary-cell__meta">
                        {optionLabel(optionSettings, "meetingTypes", meeting.meetingType)}
                        {/* The phone card has no Attendance column, so the tally
                        rides the meta line there instead of vanishing. */}
                        <span className="meetings-primary-cell__attendance">
                          {` \u00b7 ${meetingAttendanceLabel(meeting, activeOfficerIds)}`}
                        </span>
                      </small>
                    </span>
                  ),
                },
                ...(showTimeColumn
                  ? [
                      {
                        key: "time",
                        header: "Time",
                        width: "168px",
                        render: (meeting: AdminMeeting) =>
                          meetingTimeCell(meeting.timeLabel) ? (
                            <span className="meetings-time-cell">
                              {meetingTimeCell(meeting.timeLabel)}
                            </span>
                          ) : (
                            <span>
                              <span aria-hidden="true">—</span>
                              <span className="meetings-visually-hidden">Time not set</span>
                            </span>
                          ),
                      },
                    ]
                  : []),
                ...(showPlaceColumn
                  ? [
                      {
                        key: "place",
                        header: "Place",
                        width: "160px",
                        render: (meeting: AdminMeeting) =>
                          meeting.location ? (
                            meeting.location
                          ) : (
                            <span>
                              <span aria-hidden="true">—</span>
                              <span className="meetings-visually-hidden">Place not set</span>
                            </span>
                          ),
                      },
                    ]
                  : []),
                {
                  key: "attendance",
                  header: "Attendance",
                  align: "end",
                  width: "120px",
                  render: (meeting: AdminMeeting) => {
                    const label = meetingAttendanceLabel(meeting, activeOfficerIds);
                    return (
                      <span className="meetings-attendance">
                        {label}
                        {label === "—" ? (
                          <span className="meetings-visually-hidden">Attendance not recorded</span>
                        ) : null}
                      </span>
                    );
                  },
                },
                {
                  key: "status",
                  header: "Status",
                  width: "120px",
                  render: (meeting: AdminMeeting) => (
                    <StatusChip tone={meetingStatusTone(meeting.status)}>
                      {meeting.status}
                    </StatusChip>
                  ),
                },
              ]}
              rows={visible}
              rowKey={(meeting) => meeting.id}
              rowHref={(meeting) => meetingsPageHref(searchParams, { meeting: meeting.id })}
              rowLabel={(meeting) => `Open details for ${meeting.title}`}
              mobile={{
                primary: (meeting: AdminMeeting) => meeting.title,
                meta: (meeting: AdminMeeting) => meetingMetaLine(meeting) || "—",
                trailing: (meeting: AdminMeeting) => (
                  <StatusChip tone={meetingStatusTone(meeting.status)}>{meeting.status}</StatusChip>
                ),
              }}
              emptyState={
                <EmptyState
                  title={
                    filtersActive
                      ? "No meetings match these filters"
                      : noUpcoming
                        ? "No upcoming meetings"
                        : "No meetings yet"
                  }
                  description={
                    filtersActive
                      ? "Try a different search or clear the filters."
                      : noUpcoming
                        ? "View past meetings or check the calendar."
                        : "Schedule your first council meeting to get started."
                  }
                  variant={filtersActive || noUpcoming ? "no-matches" : "true-empty"}
                  embedded
                >
                  {filtersActive ? (
                    <Button type="button" variant="secondary" onClick={clearAll}>
                      Clear filters
                    </Button>
                  ) : noUpcoming ? (
                    <div className="meetings-empty-actions">
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => replaceView({ when: "past", page: 1 })}
                      >
                        View past meetings
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => chooseView("calendar")}
                      >
                        Open calendar
                      </Button>
                    </div>
                  ) : (
                    // #6: the true-empty state offers the first-run action. Secondary,
                    // not primary: the toolbar already holds the view's one primary
                    // (v3-lessons 12 over the orc's "primary" wording).
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        setCreationMode("schedule");
                        setScheduleDate(today);
                        setScheduleOpen(true);
                      }}
                    >
                      Schedule meeting
                    </Button>
                  )}
                </EmptyState>
              }
            />
            {pageCount > 1 ? (
              <PaginationBar
                page={page}
                pageCount={pageCount}
                total={filtered.length}
                pageSize={pageSize}
                hrefFor={(next) => meetingsPageHref(searchParams, { page: next })}
              />
            ) : null}
          </Surface>
        )}
      </div>
      <MeetingScheduleDialog
        key={`${creationMode}-${scheduleOpen ? "open" : "closed"}`}
        open={scheduleOpen}
        onOpenChange={setScheduleOpen}
        today={today}
        expectedTermId={expectedTermId}
        initialDate={scheduleDate}
        mode={creationMode}
        onCreated={(meeting) => {
          setScheduleOpen(false);
          if (creationMode === "past") {
            chooseView("list");
            router.replace(recordedMeetingHref(meeting), { scroll: false });
          } else {
            router.refresh();
          }
        }}
      />
      {selectedMeeting ? (
        /* Keyed by meeting id ONLY: a save lifts the version inside the
           dialog, so keying on updatedAt would remount the dialog and reset
           the active tab on every write (F3 regression). */
        <MeetingDetailDialog
          key={`meeting-${selectedMeeting.id}`}
          meeting={selectedMeeting}
          officers={officers}
          allowCorrections={allowCorrections}
          onClose={closeDetail}
        />
      ) : null}
    </div>
  );
}
