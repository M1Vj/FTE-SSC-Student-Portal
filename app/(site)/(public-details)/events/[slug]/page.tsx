import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import "../../../../../styles/events.css";
import "../../../../../styles/event-gallery.css";
import { EventGallery } from "@/components/public/event-gallery";
import { resolveEventDetail } from "@/components/public/event-context";
import { CURRENT_EVENTS, HISTORICAL_EVENTS } from "@/domain/events-fixture";
import { eventDateLabel, eventImages, eventCover } from "@/domain/events";
import { EventPhoto } from "@/components/public/event-photo";
import { storyTermLabel } from "@/domain/project-story-label";
import { canUsePublicFixtures, getPublicDataMode } from "@/lib/supabase/env";
import { PublicDataUnavailable } from "@/components/public/public-data-unavailable";
import { publicRouteQuery, publishedStoryParams } from "@/server/public/route-params";
import { publicCanonical, storySocialMetadata } from "@/domain/public-metadata";
import { getRenderedSiteSettings } from "@/components/public/public-site-settings";
import { sandboxHasEvent } from "@/server/admin/sandbox-store";
import { cachedPublicAttendanceLinks } from "@/server/event-attendance/public-metadata";
import { discoverAttendanceHref } from "../../../attend/public-data";
import { canOptimizePublicImage } from "@/lib/public-image";
import IntentLink from "@/components/public/intent-link";

const eventIdentities = [...CURRENT_EVENTS, ...HISTORICAL_EVENTS].map(({ id, slug, title }) => ({
  id,
  slug,
  title,
}));
type EventPageProps = {
  params: Promise<{ slug: string; term?: string }>;
};

export const dynamicParams = true;
export const revalidate = 300;
export const dynamic = "force-static";
export function generateStaticParams() {
  if (!canUsePublicFixtures()) return publishedStoryParams("events");
  return eventIdentities.map(({ slug }) => ({ slug }));
}
export async function generateMetadata({ params }: EventPageProps): Promise<Metadata> {
  if (getPublicDataMode() === "unavailable")
    return { title: "Public records unavailable", robots: { index: false } };
  const { slug } = await params;
  const { board } = await resolveEventDetail(slug, await publicRouteQuery({ params }));
  if (board.state === "unavailable" || board.state === "article-unavailable")
    return { title: "Public records unavailable", robots: { index: false } };
  const identity = board.state === "ready" ? board.event : undefined;
  if (!identity) return { title: "Event not found" };
  const description = `Event details for ${identity.title} on the FTE SSC Student Portal.`;
  return {
    title: identity.title,
    description,
    alternates: {
      canonical: publicCanonical(
        `/events/${identity.slug}`,
        board.state === "ready" ? board.term : undefined,
      ),
    },
    ...storySocialMetadata(identity.title, description),
  };
}

export default async function EventArticlePage({ params }: EventPageProps) {
  if (getPublicDataMode() === "unavailable") return <PublicDataUnavailable />;
  const { slug } = await params;
  const queryParams = await publicRouteQuery({ params });
  const [{ board, notice }, settings] = await Promise.all([
    resolveEventDetail(slug, queryParams),
    getRenderedSiteSettings(),
  ]);
  if (board.state === "unavailable" || board.state === "article-unavailable")
    return <PublicDataUnavailable />;
  if (board.state !== "ready") notFound();
  const events = (board.publication.events ?? []).filter((event) => event.published !== false);
  const event = board.event;
  const identity = !canUsePublicFixtures()
    ? event
    : (event ??
      eventIdentities.find(
        (candidate) =>
          candidate.slug === slug &&
          (process.env.NODE_ENV !== "development" || sandboxHasEvent(candidate.id)),
      ));
  if (!identity) notFound();
  const query = `?term=${encodeURIComponent(board.term.slug)}`;
  const back = `/events${query}`;
  if (!event)
    return (
      <div className="event-index" data-term={board.term.slug}>
        <nav
          className="public-project-story-topline public-project-story-breadcrumb"
          aria-label="Breadcrumb"
        >
          <Link href={`/?term=${encodeURIComponent(board.term.slug)}`}>Home</Link>
          <span aria-hidden="true">/</span>
          <Link href={back}>Events</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page" title={identity.title}>
            {identity.title}
          </span>
        </nav>
        {notice ? (
          <p className="public-term-status" role="status">
            {notice}
          </p>
        ) : null}
        <h1>{identity.title}</h1>
        <p>This event is not published for the selected semester.</p>
      </div>
    );
  const related = events.filter((candidate) => candidate.id !== event.id).slice(0, 2);
  const attendanceHref = settings.showAttendance
    ? await cachedPublicAttendanceLinks()
        .then((links) => discoverAttendanceHref(links, event.id))
        .catch(() => null)
    : null;
  const recordsOnly = attendanceHref?.endsWith("?mode=registration");
  const images = eventImages(event);
  const cover = eventCover(images);
  return (
    <article className="event-article" data-event-article={event.slug} data-term={board.term.slug}>
      <nav
        className="public-project-story-topline public-project-story-breadcrumb"
        aria-label="Breadcrumb"
      >
        <Link href={`/?term=${encodeURIComponent(board.term.slug)}`}>Home</Link>
        <span aria-hidden="true">/</span>
        <Link href={back}>Events</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page" title={event.title}>
          {event.title}
        </span>
      </nav>
      {notice ? (
        <p className="public-term-status" role="status">
          {notice}
        </p>
      ) : null}
      <header className="event-article-heading">
        <p className="event-article-eyebrow">Council event</p>
        <h1>{event.title}</h1>
        <p className="event-article-summary">{event.summary}</p>
      </header>
      {cover.cover ? (
        <figure className="event-article-cover">
          <Image
            src={cover.cover}
            alt={cover.imageDescription}
            fill
            unoptimized={!canOptimizePublicImage(cover.cover)}
            preload
            sizes="(max-width: 1320px) 100vw, 1200px"
          />
          <figcaption>{cover.imageDescription}</figcaption>
        </figure>
      ) : null}
      <dl className="event-article-facts" aria-label="Event facts">
        <div>
          <dt>Date</dt>
          <dd>
            <time dateTime={event.date}>{eventDateLabel(event.date)}</time>
          </dd>
        </div>
        <div>
          <dt>Venue</dt>
          <dd>{event.location}</dd>
        </div>
        <div>
          <dt>Organiser</dt>
          <dd>FTE-SSC</dd>
        </div>
        <div>
          <dt>Semester</dt>
          <dd>{storyTermLabel(board.term)}</dd>
        </div>
      </dl>
      {attendanceHref ? (
        <div className="event-attendance-action">
          <IntentLink href={attendanceHref} className="ds-button ds-button--primary">
            {recordsOnly ? "Check attendance or excuse status" : "Attendance and excuses"}
          </IntentLink>
          <p>
            {recordsOnly
              ? "Use the browser where you saved your pass, or have your excuse code and student ID ready."
              : "Bring your school ID."}
          </p>
        </div>
      ) : null}
      <div className="event-article-body">
        <div className="event-article-prose">
          {event.article.map((section, sectionIndex) => (
            <section key={`${section.heading}-${sectionIndex}`}>
              <h2>{section.heading}</h2>
              <div>
                {section.paragraphs.map((paragraph, paragraphIndex) => (
                  <p key={`${sectionIndex}-${paragraphIndex}`}>{paragraph}</p>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
      <EventGallery images={images} title={event.title} />
      {related.length ? (
        <nav className="event-article-related" aria-label="More events">
          <div className="event-article-related-heading">
            <h2>Related events</h2>
            <p>More council events from this semester.</p>
          </div>
          <div className="event-article-related-grid">
            {related.map((item) => (
              <Link key={item.id} href={`/events/${item.slug}${query}`} prefetch>
                <span className="event-article-related-image">
                  <EventPhoto event={item} sizes="(max-width: 700px) 100vw, 45vw" />
                </span>
                <span className="event-article-related-copy">
                  <span className="event-article-related-date">{eventDateLabel(item.date)}</span>
                  <strong className="event-article-related-title">{item.title}</strong>
                </span>
              </Link>
            ))}
          </div>
        </nav>
      ) : null}
    </article>
  );
}
