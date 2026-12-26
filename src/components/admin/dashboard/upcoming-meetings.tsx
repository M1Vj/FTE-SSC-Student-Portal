import Link from "next/link";
import { meetingsPageHref } from "@/components/admin/meetings/meeting-helpers";
import { Surface } from "@/components/admin/ui/surface";
import type { AdminMeeting } from "@/domain/admin-data";
import { ScrollRegion } from "./scroll-region";
import { formatDateBlock, formatShortDate, meetingMetaLine, meetingTitle } from "./dashboard-data";

export function UpcomingMeetings({
  meetings,
  totalCount,
  unavailable = false,
}: {
  meetings: readonly AdminMeeting[];
  unavailable?: boolean;
  /** How many meetings exist in total, so a truncated list can say so. */
  totalCount?: number;
}) {
  const hidden = Math.max(0, (totalCount ?? meetings.length) - meetings.length);
  return (
    <Surface
      header={{
        title: "Next meetings",
        help: "dashboard.meetings",
        end: (
          <Link className="dash-head-link" href="/admin/meetings">
            All meetings
          </Link>
        ),
      }}
      tourTarget="dashboard-meetings"
      label="Next meetings"
    >
      {meetings.length === 0 ? (
        <p className="dash-quiet" role="status">
          {unavailable
            ? "Meetings are temporarily unavailable."
            : "No meetings scheduled from today onward."}
        </p>
      ) : (
        <ScrollRegion label="Next meetings list">
          <ul className="dash-meeting-list">
            {meetings.map((meeting) => {
              const block = formatDateBlock(meeting.date);
              const title = meetingTitle(meeting);
              const date = formatShortDate(meeting.date);
              const time = meeting.timeLabel.trim() || "No time listed";
              const place = meetingMetaLine(time, meeting.location);
              return (
                <li key={meeting.id} className="dash-meeting-item">
                  <time className="dash-date-block" dateTime={meeting.date}>
                    <span className="dash-date-block__month" aria-hidden="true">
                      {block.month}
                    </span>
                    <span className="dash-date-block__day" aria-hidden="true">
                      {block.day}
                    </span>
                    <span className="admin-kit-sr-only">{date}</span>
                  </time>
                  <span className="dash-meeting-text">
                    <Link
                      className="dash-meeting-title"
                      href={meetingsPageHref(new URLSearchParams(), { meeting: meeting.id })}
                      aria-label={[title, date, time, meeting.location.trim()]
                        .filter(Boolean)
                        .join(", ")}
                    >
                      {title}
                    </Link>
                    {place ? <span className="dash-meeting-meta">{place}</span> : null}
                  </span>
                </li>
              );
            })}
          </ul>
        </ScrollRegion>
      )}
      {meetings.length > 0 ? (
        <p className="dash-meetings-more">
          By date in Manila. Today’s meetings stay here even after they end.
        </p>
      ) : null}
      {hidden > 0 ? (
        <p className="dash-meetings-more">
          <Link className="dash-head-link" href="/admin/meetings">
            {hidden} more meeting{hidden === 1 ? "" : "s"} scheduled
          </Link>
        </p>
      ) : null}
    </Surface>
  );
}
