"use client";

import Link, { prefetchDetailIntent } from "./intent-link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { eventDateLabel, type CouncilEvent } from "@/domain/events";
import { EventPhoto } from "./event-photo";

type EventHeroDirection = "forward" | "backward";
type EventHeroTransition = { phase: "in"; direction: EventHeroDirection };

export function canRotateEventHero({
  count,
  paused,
  reducedMotion,
  pageHidden,
  inView,
}: {
  count: number;
  paused: boolean;
  reducedMotion: boolean;
  pageHidden: boolean;
  inView: boolean;
}) {
  return count > 1 && !paused && !reducedMotion && !pageHidden && inView;
}

export function EventHero({
  events,
  termSlug,
  children,
  footer,
}: {
  events: readonly CouncilEvent[];
  termSlug: string;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const router = useRouter();
  const heroRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const [pointerPaused, setPointerPaused] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  const [rotationStopped, setRotationStopped] = useState(false);
  const paused = pointerPaused || focusPaused;
  const [edge, setEdge] = useState<"left" | "right" | null>(null);
  const [slide, setSlide] = useState({
    index: 0,
    previous: -1,
    advanced: false,
    direction: "forward",
    revision: 0,
    manual: false,
  });
  const [reducedMotion, setReducedMotion] = useState(true);
  const [pageHidden, setPageHidden] = useState(false);
  const [inView, setInView] = useState(false);
  const [transition, setTransition] = useState<EventHeroTransition | null>(null);
  const active = events.length ? slide.index % events.length : 0;
  const event = events[active];
  const activeEventHref = event
    ? `/events/${event.slug}?term=${encodeURIComponent(termSlug)}`
    : null;
  const rotating = canRotateEventHero({
    count: events.length,
    paused: paused || rotationStopped,
    reducedMotion,
    pageHidden,
    inView,
  });

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotion = () => setReducedMotion(preference.matches);
    const updateVisibility = () => setPageHidden(document.hidden);
    updateMotion();
    updateVisibility();
    preference.addEventListener("change", updateMotion);
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting));
    if (heroRef.current) observer.observe(heroRef.current);
    document.addEventListener("visibilitychange", updateVisibility);
    return () => {
      preference.removeEventListener("change", updateMotion);
      observer.disconnect();
      document.removeEventListener("visibilitychange", updateVisibility);
    };
  }, []);

  useEffect(() => {
    if (!activeEventHref) return;
    if (!window.matchMedia("(hover: none)").matches) return;
    prefetchDetailIntent(activeEventHref, (target) => router.prefetch(target));
  }, [activeEventHref, router]);

  useEffect(() => {
    if (!transition) return;
    const timeout = window.setTimeout(() => setTransition(null), 480);
    return () => window.clearTimeout(timeout);
  }, [transition]);

  useEffect(() => {
    if (!rotating) return;
    const timer = window.setInterval(() => {
      setSlide((current) => ({
        index: (current.index + 1) % events.length,
        previous: current.index,
        advanced: true,
        direction: "forward",
        revision: current.revision + 1,
        manual: false,
      }));
      setTransition({ phase: "in", direction: "forward" });
    }, 7200);
    return () => window.clearInterval(timer);
  }, [rotating, events.length]);

  function select(direction: number) {
    if (events.length < 2) return;
    setRotationStopped(true);
    const nextDirection = direction < 0 ? "backward" : "forward";
    if (reducedMotion) {
      setTransition(null);
    } else {
      setTransition({ phase: "in", direction: nextDirection });
    }

    setSlide((current) => ({
      index: (current.index + direction + events.length) % events.length,
      previous: current.index,
      advanced: true,
      direction: direction < 0 ? "backward" : "forward",
      revision: current.revision + 1,
      manual: true,
    }));
  }

  function moveHero(event: PointerEvent<HTMLDivElement>) {
    if (reducedMotion || event.pointerType === "touch") return;
    const hero = heroRef.current;
    if (!hero) return;
    const rect = hero.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    hero.style.setProperty("--px", `${x * 100}%`);
    hero.style.setProperty("--py", `${y * 100}%`);
    const opening = hero.closest<HTMLElement>(".council-opening.hero");
    opening?.style.setProperty("--px", `${x * 100}%`);
    opening?.style.setProperty("--py", `${y * 100}%`);
    hero.style.setProperty("--mx", (x - 0.5).toFixed(3));
    hero.style.setProperty("--my", (y - 0.5).toFixed(3));

    const declaration = hero.querySelector(".declaration");
    if (declaration) {
      const dRect = declaration.getBoundingClientRect();
      const insideDeclaration =
        event.clientX >= dRect.left &&
        event.clientX <= dRect.right &&
        event.clientY >= dRect.top &&
        event.clientY <= dRect.bottom;
      if (insideDeclaration) {
        const dx = Math.max(
          -1,
          Math.min(1, ((event.clientX - dRect.left) / dRect.width - 0.5) * 2),
        );
        const dy = Math.max(
          -1,
          Math.min(1, ((event.clientY - dRect.top) / dRect.height - 0.5) * 2),
        );
        hero.style.setProperty("--type-x", dx.toFixed(3));
        hero.style.setProperty("--type-y", dy.toFixed(3));
        hero.classList.add("type-active");
        hero.dataset.typeActive = "true";
      } else {
        hero.style.setProperty("--type-x", "0");
        hero.style.setProperty("--type-y", "0");
        hero.classList.remove("type-active");
        delete hero.dataset.typeActive;
      }
    }
  }

  function leaveHero() {
    const hero = heroRef.current;
    if (!hero) return;
    for (const property of ["--mx", "--my", "--type-x", "--type-y"])
      hero.style.setProperty(property, "0");
    hero.classList.remove("type-active");
    delete hero.dataset.typeActive;
  }

  function moveStage(event: PointerEvent<HTMLDivElement>) {
    const stage = stageRef.current;
    if (!stage) return;
    const drag = dragRef.current;
    if (drag?.pointerId === event.pointerId) {
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
      if (Math.abs(dy) > Math.abs(dx) * 1.15 && Math.abs(dy) > 6) {
        dragRef.current = null;
        stage.removeAttribute("data-dragging");
        stage.classList.remove("is-dragging");
        stage.style.setProperty("--drag-x", "0px");
        stage.style.setProperty("--card-drag-x", "0px");
        return;
      }
      if (reducedMotion) return;
      const limited = Math.max(-92, Math.min(92, dx));
      stage.style.setProperty("--drag-x", `${(limited * 0.34).toFixed(1)}px`);
      stage.style.setProperty("--card-drag-x", `${(limited * 0.12).toFixed(1)}px`);
      return;
    }
    if (event.pointerType === "touch") return;
    const rect = stage.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    setEdge(x <= 0.23 ? "left" : x >= 0.77 ? "right" : null);
    stage.classList.toggle("nav-left", x <= 0.23);
    stage.classList.toggle("nav-right", x >= 0.77);
    if (!reducedMotion) {
      stage.style.setProperty("--scene-x", `${((x - 0.5) * -10).toFixed(2)}px`);
      stage.style.setProperty("--scene-y", `${((y - 0.5) * -7).toFixed(2)}px`);
    }
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    const stage = stageRef.current;
    stage?.removeAttribute("data-dragging");
    stage?.classList.remove("is-dragging");
    stage?.style.setProperty("--drag-x", "0px");
    stage?.style.setProperty("--card-drag-x", "0px");
    if (event.type !== "pointerup") return;
    const dx = event.clientX - drag.x;
    if (Math.abs(dx) > 55) select(dx < 0 ? 1 : -1);
  }

  return (
    <div
      ref={heroRef}
      className="event-hero"
      data-event-hero
      data-has-events={Boolean(event)}
      data-rotating={rotating}
      data-in-view={inView}
      data-motion-visible={inView && !pageHidden && !reducedMotion}
      data-direction={slide.direction}
      data-transition-direction={transition?.direction}
      data-transition-phase={transition?.phase}
      tabIndex={events.length > 1 ? 0 : undefined}
      role={events.length > 1 ? "region" : undefined}
      aria-roledescription={events.length > 1 ? "carousel" : undefined}
      aria-label={events.length > 1 ? "Featured events" : undefined}
      aria-keyshortcuts={events.length > 1 ? "ArrowLeft ArrowRight" : undefined}
      onKeyDown={(event) => {
        if (
          events.length < 2 ||
          event.defaultPrevented ||
          event.altKey ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          (event.target !== event.currentTarget &&
            !stageRef.current?.contains(event.target as Node))
        )
          return;
        if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
          event.preventDefault();
          select(event.key === "ArrowRight" ? 1 : -1);
        }
      }}
      onFocusCapture={() => setFocusPaused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocusPaused(false);
      }}
      onPointerMove={moveHero}
      onPointerLeave={leaveHero}
    >
      <div className="orbital-lines event-hero-orbits" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <div className="hero-inner">
        <div className="declaration event-hero-content">{children}</div>
        {event ? (
          <div className="event-stage-wrap">
            <div
              ref={stageRef}
              className="event-hero-images"
              id="eventStage"
              data-edge={edge ?? undefined}
              data-has-nav={events.length > 1 ? "true" : undefined}
              onPointerMove={moveStage}
              onPointerLeave={() => {
                setEdge(null);
                stageRef.current?.classList.remove("nav-left", "nav-right");
                stageRef.current?.style.setProperty("--scene-x", "0px");
                stageRef.current?.style.setProperty("--scene-y", "0px");
                if (!dragRef.current) setPointerPaused(false);
              }}
              onPointerEnter={() => setPointerPaused(true)}
              onPointerDown={(event) => {
                if (
                  event.button !== 0 ||
                  (event.target as HTMLElement).closest("button,a,input,select,textarea")
                )
                  return;
                dragRef.current = {
                  pointerId: event.pointerId,
                  x: event.clientX,
                  y: event.clientY,
                };
                event.currentTarget.setAttribute("data-dragging", "true");
                event.currentTarget.classList.add("is-dragging");
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onLostPointerCapture={endDrag}
            >
              <div className="edge-progress event-hero-progress" aria-hidden="true">
                <span
                  className="progress-fill"
                  id="progressFill"
                  style={{ width: `${((active + 1) / events.length) * 100}%` }}
                />
              </div>
              {events.map((item, index) => {
                const previous = slide.previous;
                const next = (active + 1) % events.length;
                if (index !== active && index !== previous && index !== next) return null;
                return (
                  <div
                    key={`${item.slug}-${index}`}
                    className="scene scene-photo event-hero-image"
                    data-active={index === active}
                    data-outgoing={index === previous}
                    data-advanced={slide.advanced}
                    data-scene={index % 3}
                    aria-hidden="true"
                  >
                    <EventPhoto
                      event={item}
                      priority={index === 0}
                      sizes="(max-width: 820px) 100vw, 50vw"
                    />
                  </div>
                );
              })}
              <div className="event-hero-wash" aria-hidden="true" />
              {events.length > 1 ? (
                <button
                  type="button"
                  className="event-hero-position"
                  aria-label={`${rotationStopped ? "Resume" : "Pause"} featured events, ${active + 1} of ${events.length}`}
                  onClick={() => setRotationStopped((stopped) => !stopped)}
                >
                  <svg
                    viewBox="0 0 16 16"
                    width="16"
                    height="16"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path d={rotationStopped ? "M4 2v12l10-6z" : "M3 2h4v12H3zm6 0h4v12H9z"} />
                  </svg>
                  {active + 1} / {events.length}
                </button>
              ) : null}
              <Link
                className="all-events event-hero-all-events"
                id="allEventsButton"
                href={`/events?term=${encodeURIComponent(termSlug)}`}
              >
                All events
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M7 17 17 7M9 7h8v8"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </Link>
              {events.length > 1 ? (
                <>
                  <button
                    className="edge-nav prev event-hero-previous"
                    id="prevEvent"
                    type="button"
                    aria-label="Previous event"
                    onClick={() => select(-1)}
                  >
                    <span className="edge-arrow" aria-hidden="true">
                      <svg viewBox="0 0 20 20" fill="none">
                        <path
                          d="m12.5 5-5 5 5 5"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </span>
                  </button>
                  <button
                    className="edge-nav next event-hero-next"
                    id="nextEvent"
                    type="button"
                    aria-label="Next event"
                    onClick={() => select(1)}
                  >
                    <span className="edge-arrow" aria-hidden="true">
                      <svg viewBox="0 0 20 20" fill="none">
                        <path
                          d="m7.5 5 5 5-5 5"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </span>
                  </button>
                </>
              ) : null}
              <article
                className="event-card event-hero-footer"
                id="eventCard"
                onMouseEnter={() => stageRef.current?.classList.add("card-focus")}
                onMouseLeave={() => stageRef.current?.classList.remove("card-focus")}
              >
                <div className="event-topline">
                  <span className="pill" id="eventDate">
                    {eventDateLabel(event.date)}
                  </span>
                  <span aria-hidden="true"> · </span>
                  <span id="eventVenue">{event.location}</span>
                </div>
                <h2 className="event-title">
                  <Link
                    className="event-title-link event-hero-story"
                    id="eventTitleLink"
                    href={`/events/${event.slug}?term=${encodeURIComponent(termSlug)}`}
                    aria-label={`View event details: ${event.title}`}
                    onClick={(e) => {
                      const target = e.currentTarget;
                      target.classList.remove("is-opening");
                      void target.offsetWidth;
                      target.classList.add("is-opening");
                    }}
                  >
                    <span id="eventTitle">{event.title}</span>
                    <span className="title-arrow event-hero-title-arrow" aria-hidden="true">
                      <svg viewBox="0 0 24 24" fill="none">
                        <path
                          d="M7 17 17 7m0 0H9m8 0v8"
                          stroke="currentColor"
                          strokeWidth="1.75"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </span>
                    <span className="sr-only">Read event article</span>
                  </Link>
                </h2>
                <p className="event-brief event-hero-summary" id="eventBrief">
                  {event.summary}
                </p>
                <p role="status" className="sr-only" aria-atomic="true">
                  {slide.manual
                    ? `Showing event ${active + 1} of ${events.length}: ${event.title}`
                    : ""}
                </p>
              </article>
            </div>
          </div>
        ) : (
          <Link
            className="event-hero-empty-link"
            href={`/events?term=${encodeURIComponent(termSlug)}`}
          >
            All events
          </Link>
        )}
      </div>
      {footer}
    </div>
  );
}
