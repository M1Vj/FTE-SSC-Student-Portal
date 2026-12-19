import { publicPublication } from "../src/domain/amount-masking";
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PUBLIC_BOARD_FIXTURE } from "@/domain/public-board-fixture";
import {
  ReferenceProjectsCarousel,
  infiniteCarouselSlots,
  projectCardMetaPublic,
  carouselWheelDelta,
} from "@/components/public/reference-projects-carousel";

vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: vi.fn() }) }));

describe("reference projects carousel", () => {
  it("server-renders one disclosure tab stop with named, initially closed controls and separate story links", () => {
    const markup = renderToStaticMarkup(
      createElement(ReferenceProjectsCarousel, {
        publication: publicPublication(PUBLIC_BOARD_FIXTURE.publications[0]!, "off"),
        term: { ...PUBLIC_BOARD_FIXTURE.terms[0]!, isCurrent: true },
      }),
    );
    const buttons = [
      ...markup.matchAll(/<button\b[^>]*class="project-card-disclosure"[^>]*>.*?<\/button>/g),
    ].map(([button]) => button);
    expect(buttons.length).toBeGreaterThan(1);
    expect(buttons.filter((button) => button.includes('tabindex="0"'))).toHaveLength(1);
    expect(markup).not.toMatch(/<article\b[^>]*tabindex=/);
    expect(markup).not.toContain("Press Enter to show details");
    for (const button of buttons) {
      expect(button).toMatch(/aria-label="[^"]+, details"/);
      expect(button).toContain('aria-expanded="false"');
      const ids = button.match(/aria-controls="([^"]+)"/)![1].split(" ");
      for (const id of ids) expect(markup).toContain(`id="${id}"`);
      expect(button).not.toContain("<a");
    }
  });

  it("keeps a single filtered project in one bounded sequence", () => {
    expect(infiniteCarouselSlots(["a"]).map(({ item }) => item)).toEqual(["a", "a", "a"]);
  });

  it("buffers either end of long sets for seamless wrapping", () => {
    const items = ["a", "b", "c", "d", "e"];
    const slots = infiniteCarouselSlots(items);
    // Three identical copies is what the track renders, so any wrap lands on a
    // card the user already saw in the same position.
    expect(slots).toHaveLength(items.length * 3);
    expect(
      [0, 1, 2].map((copy) =>
        slots.slice(copy * items.length, (copy + 1) * items.length).map(({ item }) => item),
      ),
    ).toEqual([items, items, items]);
    expect(slots.every(({ index }) => index >= 0 && index < items.length)).toBe(true);
  });

  it("keeps the same three-copy window for a short list", () => {
    const items = ["a", "b", "c"];
    const slots = infiniteCarouselSlots(items);
    expect(slots).toHaveLength(items.length * 3);
    expect(
      [0, 1, 2].map((copy) =>
        slots.slice(copy * items.length, (copy + 1) * items.length).map(({ item }) => item),
      ),
    ).toEqual([items, items, items]);
  });

  it("only hides card meta when the non-public project opts out", () => {
    expect(projectCardMetaPublic({ detailsPublic: false, cardMetaPublic: false })).toBe(false);
    expect(projectCardMetaPublic({ detailsPublic: false })).toBe(true);
    expect(projectCardMetaPublic({ detailsPublic: true, cardMetaPublic: false })).toBe(true);
  });

  it("leaves vertical wheel gestures to page scrolling", () => {
    expect(
      carouselWheelDelta(
        { ctrlKey: false, metaKey: false, deltaX: 0, deltaY: 100, deltaMode: 0 },
        400,
      ),
    ).toBeNull();
    expect(
      carouselWheelDelta(
        { ctrlKey: false, metaKey: false, deltaX: 80, deltaY: 3, deltaMode: 0 },
        400,
      ),
    ).toBe(80);
  });
});
