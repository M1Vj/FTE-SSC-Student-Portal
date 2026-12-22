import { PublicDataUnavailable } from "@/components/public/public-data-unavailable";
import Link from "@/components/public/intent-link";
import "../../../styles/events.css";
import { EventPhoto } from "@/components/public/event-photo";
import { resolveEventBoard } from "@/components/public/event-context";
import { getRenderedSiteSettings } from "@/components/public/public-site-settings";
import { eventDateLabel, type CouncilEvent } from "@/domain/events";
import { storyTermLabel } from "@/domain/project-story-label";
import { publicRouteQuery, type PublicRouteProps } from "@/server/public/route-params";

export const revalidate = 300;
export const dynamic = "force-static";

export const metadata = { title: "Events" };

function dateParts(date: string) {
  const [day, month, year] = eventDateLabel(date).split(" ");
  return {
    day,
    month,
    year,
  };
}

function EventDate({ date }: { date: string }) {
  const { day, month, year } = dateParts(date);
  return (
    <time className="event-index-date" dateTime={date} aria-label={eventDateLabel(date)}>
      <span className="event-index-date-day">{day}</span>
      <span className="event-index-date-month">
        {month} {year}
      </span>
    </time>
  );
}

function TitleArrow() {
  return (
    <span className="event-title-arrow" aria-hidden="true">
      ↗
    </span>
  );
}

function EventRow({ event, query }: { event: CouncilEvent; query: string }) {
  return (
    <li className="event-index-row event-index-card">
      <div className="event-index-row-layout">
        <EventDate date={event.date} />
        <span className="event-index-thumb">
          <EventPhoto event={event} sizes="(max-width: 767px) 30vw, 220px" />
        </span>
        <span className="event-index-row-copy">
          <span className="event-index-location">{event.location}</span>
          <Link className="event-index-title-link" href={`/events/${event.slug}${query}`}>
            <strong>{event.title}</strong>
            <TitleArrow />
          </Link>
          <span className="event-index-summary">{event.summary}</span>
        </span>
      </div>
    </li>
  );
}

export default async function EventsPage(props: PublicRouteProps) {
  const [resolved, settings] = await Promise.all([
    publicRouteQuery(props).then(resolveEventBoard),
    getRenderedSiteSettings(),
  ]);
  const { board, notice } = resolved;
  if (board.state === "unavailable") return <PublicDataUnavailable />;
  if (board.state !== "ready")
    return (
      <div className="event-index">
        <h1 id="events-heading">{settings.eventsTitle}</h1>
        <p>The council hasn’t posted any events yet.</p>
      </div>
    );
  const events = (board.publication.events ?? []).filter((event) => event.published !== false);
  const query = `?term=${encodeURIComponent(board.term.slug)}`;
  const [featured, ...rest] = events;
  return (
    <div className="event-index" data-event-index data-term={board.term.slug}>
      <nav className="event-crumb" aria-label="Breadcrumb">
        <Link href={`/${query}`}>Home</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{settings.eventsTitle}</span>
      </nav>
      {notice ? (
        <p className="public-term-status" role="status">
          {notice}
        </p>
      ) : null}
      <header className="event-index-heading">
        <h1 id="events-heading">{settings.eventsTitle}</h1>
        <p>
          {settings.eventsSubtitle ||
            `Gatherings, workshops and assemblies the council held in ${storyTermLabel(board.term)}.`}
        </p>
      </header>
      {featured ? (
        <>
          <article className="event-index-feature event-index-card">
            <div className="event-index-feature-layout">
              <span className="event-index-feature-media">
                <EventPhoto event={featured} priority sizes="(max-width: 900px) 100vw, 60vw" />
                <span className="event-index-feature-tag">Latest</span>
              </span>
              <span className="event-index-feature-copy">
                <EventDate date={featured.date} />
                <span className="event-index-location">{featured.location}</span>
                <Link className="event-index-title-link" href={`/events/${featured.slug}${query}`}>
                  <strong>{featured.title}</strong>
                  <TitleArrow />
                </Link>
                <span className="event-index-summary">{featured.summary}</span>
              </span>
            </div>
          </article>
          {rest.length ? (
            <section className="event-index-more" aria-labelledby="event-index-more-title">
              <h2 id="event-index-more-title">Earlier this term</h2>
              <ol className="event-index-list">
                {rest.map((event) => (
                  <EventRow key={event.id} event={event} query={query} />
                ))}
              </ol>
            </section>
          ) : null}
        </>
      ) : (
        <p className="event-index-empty">
          <span role="status">No events published for this semester.</span>
          <br />
          <Link className="event-back" href={`/${query}`}>
            Back to the semester overview
          </Link>
        </p>
      )}
    </div>
  );
}
