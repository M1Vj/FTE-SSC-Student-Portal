import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: vi.fn() }) }));
import { existsSync } from "node:fs";
import { CURRENT_EVENTS, HISTORICAL_EVENTS } from "../src/domain/events-fixture";
import { eventDateLabel, validateEvent } from "../src/domain/events";
import { PUBLIC_BOARD_FIXTURE, CURRENT_PUBLICATION } from "../src/domain/public-board-fixture";
import { validatePublicBoardDataset } from "../src/domain/public-board";
import { EventHero } from "../src/components/public/event-hero";

describe("published events", () => {
  it("has complete sample articles and existing local photographs", () => {
    for (const event of [...CURRENT_EVENTS, ...HISTORICAL_EVENTS]) {
      expect(() => validateEvent(event)).not.toThrow();
      expect(existsSync(`public${event.cover}`)).toBe(true);
    }
    expect(eventDateLabel("2026-09-03")).toBe("3 Sep 2026");
  });
  it.each([0, 1, 3, 12])("renders the correct controls for %i events", (count) => {
    const events = Array.from({ length: count }, (_, index) => ({
      ...CURRENT_EVENTS[0],
      id: `event-${index}`,
    }));
    const markup = renderToStaticMarkup(
      createElement(EventHero, { events, termSlug: "selected-term" }, "Opening"),
    );
    expect(markup).toContain("Opening");
    expect(markup.includes('aria-label="Next event"')).toBe(count > 1);
    // No slideshow chrome (residual r33): arrows + counter only, never a status toggle.
    expect(markup.includes('aria-label="Automatic slideshow disabled"')).toBe(false);
    expect(markup.includes("Read event article")).toBe(count > 0);
    if (count > 0) expect(markup).toContain("?term=selected-term");
  });
  it("rejects cross-term events and dates", () => {
    const withEvent = (event: (typeof CURRENT_EVENTS)[number]) => ({
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((publication) =>
        publication.id === CURRENT_PUBLICATION.id
          ? { ...publication, events: [event] }
          : publication,
      ),
    });
    expect(() =>
      validatePublicBoardDataset(withEvent({ ...CURRENT_EVENTS[0], termId: "wrong-term" })),
    ).toThrow(/term/);
    expect(() =>
      validatePublicBoardDataset(withEvent({ ...CURRENT_EVENTS[0], date: "2026-01-01" })),
    ).toThrow(/term/);
    expect(() => validateEvent({ ...CURRENT_EVENTS[0], cover: "javascript:alert(1)" })).toThrow(
      /valid image/,
    );
    expect(() =>
      validateEvent({
        ...CURRENT_EVENTS[0],
        cover: "https://example.com/photo.jpg",
        images: [{ src: "https://example.com/photo.jpg", alt: "Learning workshop", isCover: true }],
      }),
    ).not.toThrow();
  });
  it.each(["2026-99-01", "2026-02-30", "not-a-date"])("rejects malformed date %s", (date) => {
    expect(() => validateEvent({ ...CURRENT_EVENTS[0], date })).toThrow("Event date is invalid");
  });
});
