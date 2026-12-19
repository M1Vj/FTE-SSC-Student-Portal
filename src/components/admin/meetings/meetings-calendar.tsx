"use client";

import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { AdminMeeting } from "@/domain/admin-data";
import { Button, IconButton, Popover, usePopoverClose } from "@/components/admin/ui";
import {
  calendarDays,
  calendarMeetingTime,
  meetingsByDay,
  moveCalendarDay,
  moveCalendarMonth,
} from "./calendar-helpers";
import { MeetingIcon } from "./meeting-icons";

const monthFormatter = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
});
const dayFormatter = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
});

function dayLabel(day: string) {
  return dayFormatter.format(new Date(`${day}T12:00:00`));
}

function MeetingChip({ meeting, onOpen }: { meeting: AdminMeeting; onOpen: (id: string) => void }) {
  const time = calendarMeetingTime(meeting.timeLabel);
  return (
    <button
      type="button"
      className="meetings-calendar-chip"
      onClick={() => onOpen(meeting.id)}
      aria-label={`${time} ${meeting.title}, ${meeting.status}`.trim()}
    >
      <span className="meetings-calendar-dot" data-status={meeting.status} aria-hidden="true" />
      <span className="meetings-calendar-chip__label">
        {time && <span className="meetings-calendar-chip__time">{time} </span>}
        <span className="meetings-calendar-chip__title">{meeting.title}</span>
      </span>
    </button>
  );
}

function DayMeetings({
  meetings,
  onOpen,
}: {
  meetings: readonly AdminMeeting[];
  onOpen: (id: string) => void;
}) {
  const close = usePopoverClose();
  return (
    <div className="meetings-calendar-day-list">
      {meetings.map((meeting) => (
        <MeetingChip
          key={meeting.id}
          meeting={meeting}
          onOpen={(id) => {
            close();
            onOpen(id);
          }}
        />
      ))}
    </div>
  );
}

export function MeetingsCalendar({
  meetings,
  today,
  initialDate = today,
  compact,
  clearNoMatches,
  onOpen,
  onSchedule,
}: {
  meetings: readonly AdminMeeting[];
  today: string;
  initialDate?: string;
  compact: boolean;
  clearNoMatches?: { label: string; onClear: () => void };
  onOpen: (id: string) => void;
  onSchedule: (date: string) => void;
}) {
  const [month, setMonth] = useState(initialDate.slice(0, 7));
  const [selected, setSelected] = useState(initialDate);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const needsFocus = useRef(false);
  const weeks = useMemo(() => calendarDays(month), [month]);
  const byDay = useMemo(() => meetingsByDay(meetings), [meetings]);
  const monthLabel = monthFormatter.format(new Date(`${month}-01T12:00:00`));
  useLayoutEffect(() => {
    if (needsFocus.current) {
      buttons.current.get(selected)?.focus();
      needsFocus.current = false;
    }
  }, [selected, month]);
  function activate(day: string, outside: boolean) {
    if (outside) return;
    setSelected(day);
    const rows = byDay.get(day) ?? [];
    if (rows.length > 0) {
      if (!compact) onOpen(rows[0].id);
    } else if (day >= today) onSchedule(day);
  }
  function navigate(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    const offsets: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };
    let offset = offsets[event.key];
    if (event.key === "Home") offset = -((new Date(`${day}T12:00:00`).getDay() + 6) % 7);
    if (event.key === "End") offset = 6 - ((new Date(`${day}T12:00:00`).getDay() + 6) % 7);
    if (offset === undefined) return;
    event.preventDefault();
    const next = moveCalendarDay(day, offset);
    needsFocus.current = true;
    setSelected(next);
    setMonth(next.slice(0, 7));
  }
  function changeMonth(offset: number) {
    const next = moveCalendarMonth(month, offset);
    setMonth(next.slice(0, 7));
    setSelected(next);
  }
  return (
    <section
      className={`meetings-calendar${compact ? " meetings-calendar--compact" : ""}`}
      aria-label="Meeting calendar"
    >
      <header className="meetings-calendar-header">
        <h2 aria-live="polite">{monthLabel}</h2>
        <div className="meetings-calendar-navigation">
          <IconButton
            label="Previous month"
            variant="ghost"
            icon={<MeetingIcon name="previous" />}
            onClick={() => changeMonth(-1)}
          />
          <Button
            variant="secondary"
            onClick={() => {
              setMonth(today.slice(0, 7));
              setSelected(today);
            }}
          >
            Today
          </Button>
          <IconButton
            label="Next month"
            variant="ghost"
            icon={<MeetingIcon name="next" />}
            onClick={() => changeMonth(1)}
          />
        </div>
      </header>
      {clearNoMatches ? (
        <div className="meetings-calendar-no-matches">
          <p role="status">No meetings match your search.</p>
          <Button variant="secondary" onClick={clearNoMatches.onClear}>
            {clearNoMatches.label}
          </Button>
        </div>
      ) : null}
      <div role="grid" aria-label={monthLabel} className="meetings-calendar-grid">
        <div role="row" className="meetings-calendar-week">
          {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map(
            (day) => (
              <div
                role="columnheader"
                aria-label={day}
                key={day}
                className="meetings-calendar-weekday"
              >
                {day.slice(0, 3)}
              </div>
            ),
          )}
        </div>
        {weeks.map((week) => (
          <div role="row" className="meetings-calendar-week" key={week[0]}>
            {week.map((day) => {
              const rows = byDay.get(day) ?? [];
              const outside = day.slice(0, 7) !== month;
              return (
                <div
                  role="gridcell"
                  aria-selected={selected === day}
                  key={day}
                  className="meetings-calendar-cell"
                  data-outside={outside}
                  data-today={day === today}
                  data-date={day}
                >
                  <button
                    type="button"
                    className="meetings-calendar-date"
                    data-past-empty={day < today && rows.length === 0}
                    ref={(element) => {
                      if (element) buttons.current.set(day, element);
                      else buttons.current.delete(day);
                    }}
                    tabIndex={outside ? -1 : selected === day ? 0 : -1}
                    aria-current={day === today ? "date" : undefined}
                    aria-disabled={outside || undefined}
                    aria-label={`${dayLabel(day)}${rows.length ? `, ${rows.length} meeting${rows.length === 1 ? "" : "s"}` : ""}`}
                    onFocus={() => {
                      if (!outside) setSelected(day);
                    }}
                    onKeyDown={(event) => navigate(event, day)}
                    onClick={() => activate(day, outside)}
                  >
                    <span className="meetings-calendar-day-number">{Number(day.slice(-2))}</span>
                    {compact && rows.length > 0 ? (
                      <span className="meetings-calendar-dots" aria-hidden="true">
                        {rows.slice(0, 3).map((meeting) => (
                          <span
                            key={meeting.id}
                            className="meetings-calendar-dot"
                            data-status={meeting.status}
                          />
                        ))}
                      </span>
                    ) : null}
                  </button>
                  {!compact ? (
                    <div className="meetings-calendar-chips">
                      {rows.slice(0, 2).map((meeting) => (
                        <MeetingChip key={meeting.id} meeting={meeting} onOpen={onOpen} />
                      ))}
                      {rows.length > 2 ? (
                        <Popover
                          label={`Meetings on ${dayLabel(day)}`}
                          trigger={
                            <button className="meetings-calendar-more" type="button">
                              +{rows.length - 2} more
                            </button>
                          }
                        >
                          <DayMeetings meetings={rows} onOpen={onOpen} />
                        </Popover>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {compact ? (
        <section className="meetings-calendar-selected" aria-label="Selected day meetings">
          <h3>{dayLabel(selected)}</h3>
          {(byDay.get(selected)?.length ?? 0) > 0 ? (
            <DayMeetings meetings={byDay.get(selected)!} onOpen={onOpen} />
          ) : (
            <p>No meetings.</p>
          )}
        </section>
      ) : null}
    </section>
  );
}
