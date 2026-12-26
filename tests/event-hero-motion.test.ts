import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: vi.fn() }) }));
import { canRotateEventHero, EventHero } from "@/components/public/event-hero";
import { CURRENT_EVENTS } from "@/domain/events-fixture";

const source = readFileSync("src/components/public/event-hero.tsx", "utf8");
const styles = readFileSync("src/design-system/events.css", "utf8");
const cardStyles = readFileSync("styles/event-hero-card.css", "utf8");

describe("event hero motion contract", () => {
  const playable = {
    count: 3,
    paused: false,
    reducedMotion: false,
    pageHidden: false,
    inView: true,
  };

  it("uses the position counter for playback alongside the manual arrows", () => {
    expect(source).toContain("event-hero-position");
    expect(source).not.toContain("event-hero-toggle");
    expect(source).not.toContain("Pause automatic event rotation");
    expect(source).toContain('aria-label="Previous event"');
    expect(source).toContain('aria-label="Next event"');
  });

  it("keeps independent hover/focus pause gates and no removed playback inputs", () => {
    expect(source).toContain("onPointerEnter={() => setPointerPaused(true)}");
    expect(source).toContain("onFocusCapture={() => setFocusPaused(true)}");
    expect(source).toContain("const paused = pointerPaused || focusPaused;");
    expect(source).not.toContain("hovered");
    expect(source).not.toContain("focused");
    expect(source).not.toContain("coarsePointer");
    expect(source).not.toContain("playRequested");
    expect(source).not.toContain("(pointer: coarse)");
    expect(canRotateEventHero(playable)).toBe(true);
  });

  it("gates rotation on count/reduced-motion/hidden/in-view only", () => {
    for (const gate of [
      { reducedMotion: true },
      { pageHidden: true },
      { inView: false },
      { paused: true },
      { count: 1 },
    ] as Partial<typeof playable>[]) {
      expect(canRotateEventHero({ ...playable, ...gate })).toBe(false);
    }
    expect(canRotateEventHero(playable)).toBe(true);
    expect(canRotateEventHero({ ...playable, count: 2 })).toBe(true);
    expect(canRotateEventHero({ ...playable, count: 0 })).toBe(false);
  });

  it("starts stationary until viewport and input preferences are known", () => {
    const markup = renderToStaticMarkup(
      createElement(EventHero, { events: CURRENT_EVENTS, termSlug: "previous term" }, "Opening"),
    );
    expect(markup).toContain('data-rotating="false"');
    expect(markup).toContain('data-in-view="false"');
    expect(markup).toContain("term=previous%20term");
    expect(markup).toContain("Opening");
  });

  it("observes viewport and reduced-motion preferences with cleanup", () => {
    expect(source).toContain("IntersectionObserver");
    expect(source).toContain("observer.disconnect()");
    expect(source).not.toContain("(pointer: coarse)");
    expect(source).toContain("prefers-reduced-motion");
    expect(source).toContain("visibilitychange");
    expect(source).toContain("!pageHidden");
    expect(source).toContain("!reducedMotion");
    expect(source).not.toContain("!focused");
    expect(source).not.toContain("!coarsePointer");
    expect(source).not.toContain("playRequested");
  });

  it("exposes navigation direction and preserves the empty state", () => {
    expect(source).toContain("data-direction={slide.direction}");
    expect(source).toContain('direction: direction < 0 ? "backward" : "forward"');
    const markup = renderToStaticMarkup(
      createElement(EventHero, { events: [], termSlug: "term" }, "Opening"),
    );
    expect(markup).toContain('href="/events?term=term"');
    expect(markup).toContain("All events");
    expect(markup).not.toContain('aria-label="Next event"');
  });

  it("keeps edge navigation and title links for multi-event sets", () => {
    const markup = renderToStaticMarkup(
      createElement(EventHero, { events: CURRENT_EVENTS, termSlug: "term" }, "Opening"),
    );
    expect(markup).toContain('aria-label="Previous event"');
    expect(markup).toContain('aria-label="Next event"');
    expect(markup).toContain("event-hero-progress");
    expect(markup).toContain("event-hero-title-arrow");
    expect(markup).toContain("All events");
  });

  it("keeps the slide count visible when motion is reduced", () => {
    expect(cardStyles).not.toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.event-hero-position\s*\{\s*display:\s*none/,
    );
  });

  it("preserves supplied copy and the photo readability wash", () => {
    const markup = renderToStaticMarkup(
      createElement(EventHero, { events: CURRENT_EVENTS, termSlug: "term" }, "Opening"),
    );
    expect(markup.indexOf("Opening")).toBeLessThan(markup.indexOf('class="event-hero-images"'));
    expect(markup).toContain('class="event-hero-wash" aria-hidden="true"');
    expect(markup).not.toContain('class="event-hero-mark"');
    expect(markup).not.toContain('class="people"');
    expect(markup).not.toContain('class="rings"');
    expect(markup).not.toContain('class="ledger-art"');
  });

  it("defines reverse transitions and pauses motion outside the visible page", () => {
    expect(styles).toContain('data-direction="backward"');
    expect(styles).toContain("event-image-enter-backward");
    expect(styles).toContain("translateY(16px) scale(1.025)");
    expect(styles).not.toContain("translateX(100%)");
    expect(styles).not.toContain("translateX(-100%)");
    expect(styles).toContain('data-motion-visible="false"');
    expect(styles).toContain("animation-play-state: paused");
    // Automatic rotation and visible decorative motion are independent.
    expect(source).not.toContain("data-paused={playbackPaused}");
    expect(source).not.toContain("data-slideshow-toggle");
    expect(source).toContain("data-rotating={rotating}");
    expect(source).toContain("data-motion-visible={inView && !pageHidden && !reducedMotion}");
    expect(source).toContain("revision: current.revision + 1");
  });
});
