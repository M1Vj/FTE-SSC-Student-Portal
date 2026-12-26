import Link from "@/components/public/intent-link";
import { PublicServiceFrame } from "@/components/public/public-service-frame";
import { resolveEventBoard } from "@/components/public/event-context";
import { getRenderedSiteSettings } from "@/components/public/public-site-settings";
import type { CouncilEvent } from "@/domain/events";
import { publicCanonical } from "@/domain/public-metadata";
import { cachedPublicAttendanceLinks } from "@/server/event-attendance/public-metadata";
import { discoverAttendanceHref } from "../../attend/public-data";
import "../../../../styles/event-attendance.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Attendance" };

type AttendanceIndex = {
  homeHref: string;
  events: { event: CouncilEvent; href: string }[];
  notice?: string;
  unavailable: boolean;
};

type AttendancePageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

async function attendanceIndex({ searchParams }: AttendancePageProps): Promise<AttendanceIndex> {
  let homeHref = "/";
  try {
    const [settings, { board, notice }] = await Promise.all([
      getRenderedSiteSettings(),
      searchParams ? searchParams.then((query) => resolveEventBoard(query)) : resolveEventBoard({}),
    ]);
    if (board.state === "ready" && board.requestedTermFound && !notice) {
      homeHref = publicCanonical("/", board.term);
    }
    if (!settings.showAttendance || board.state !== "ready") {
      return { events: [], homeHref, unavailable: true };
    } else {
      const links = await cachedPublicAttendanceLinks();
      const results = await Promise.all(
        (board.publication.events ?? [])
          .filter((event) => event.published !== false)
          .map(async (event) => {
            const href = await discoverAttendanceHref(links, event.id);
            return href ? { event, href } : null;
          }),
      );
      const events = results.filter((result) => result !== null);
      return { events, homeHref, notice, unavailable: false };
    }
  } catch {
    return { events: [], homeHref, unavailable: true };
  }
}

export default async function AttendancePage(props: AttendancePageProps) {
  const { events, homeHref, notice, unavailable } = await attendanceIndex(props);
  const recordsOnly =
    events.length > 0 && events.every(({ href }) => href.endsWith("?mode=registration"));
  return (
    <PublicServiceFrame service="attendance" homeHref={homeHref}>
      <header className="event-index-heading">
        <h1>Attendance</h1>
        {recordsOnly ? (
          <>
            <h2>No attendance or excuse forms open</h2>
            <p>Choose a past event to check your attendance or an excuse decision.</p>
          </>
        ) : (
          <p>Get your event pass, check in with a PIN or submit an excuse. No account needed.</p>
        )}
      </header>
      {notice ? (
        <p className="public-term-status" role="status">
          {notice}
        </p>
      ) : null}
      {unavailable ? (
        <p role="status">
          Attendance is unavailable. Please try again later or ask the council for help.
        </p>
      ) : events.length ? (
        <ul className="public-service-list">
          {events.map(({ event, href }) => (
            <li key={event.id}>
              <h2>
                <Link className="ea-discovery-title" href={href}>
                  {event.title}
                  <span aria-hidden="true"> ↗</span>
                </Link>
              </h2>
              <p>{event.summary}</p>
              <Link className="ds-button ds-button--primary" href={href}>
                {href.endsWith("?mode=registration")
                  ? "Check attendance or excuse status"
                  : "Attendance and excuses"}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <section className="public-service-empty" role="status">
          <h2>No attendance or excuse forms open</h2>
          <p>Check back when your event opens, or ask the council for help.</p>
          <p>
            Already registered or sent an excuse? Reopen the original event link in the browser you
            used. Have your excuse code and student ID ready to check a decision.
          </p>
        </section>
      )}
    </PublicServiceFrame>
  );
}
