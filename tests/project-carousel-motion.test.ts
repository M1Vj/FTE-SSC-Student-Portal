import { describe, it, expect } from "vitest";
import {
  projectCardCrossesViewport,
  projectDeckGeometry,
  projectSwipeStep,
  PROJECT_STEP_DURATION_MS,
  PROJECT_MOBILE_STEP_DURATION_MS,
  PROJECT_STEP_EASE,
  PROJECT_REDUCED_DURATION_MS,
} from "../src/components/public/project-carousel-motion";

it("uses the August expo-out clock for fresh and retargeted steps and a short reduced clock", () => {
  expect(PROJECT_STEP_DURATION_MS).toBe(1000);
  expect(PROJECT_MOBILE_STEP_DURATION_MS).toBe(480);
  expect(PROJECT_STEP_EASE).toBe("cubic-bezier(0.19, 1, 0.22, 1)");
  expect(PROJECT_REDUCED_DURATION_MS).toBe(180);
});

it("snaps slow drags to the nearest card and projects a flick one card", () => {
  expect(projectSwipeStep(-100, 0, 364)).toBe(0);
  expect(projectSwipeStep(-200, 0, 364)).toBe(1);
  expect(projectSwipeStep(200, 0, 364)).toBe(-1);
  expect(projectSwipeStep(-20, -0.6, 364)).toBe(1);
  expect(projectSwipeStep(20, 0.6, 364)).toBe(-1);
  expect(projectSwipeStep(-160, -0.3, 364)).toBe(1);
});

it("animates swept visible cards and their shadows, leaving distant clones static", () => {
  expect(projectCardCrossesViewport(-900, 300, -800, 300, 390)).toBe(false);
  expect(projectCardCrossesViewport(600, 300, 700, 300, 390)).toBe(false);
  expect(projectCardCrossesViewport(450, 300, -350, 300, 390)).toBe(true);
  expect(projectCardCrossesViewport(-320, 300, -320, 300, 390)).toBe(true);
  expect(projectCardCrossesViewport(410, 300, 410, 300, 390)).toBe(true);
});

describe("cached infinite deck geometry", () => {
  it("rebases by exactly one period for every selection and both neighboring copies", () => {
    for (const count of [2, 3, 8])
      for (let selected = 0; selected < count; selected++) {
        const deck = projectDeckGeometry(count, selected, 350, 714, 14);
        for (let slot = 0; slot < count * 2; slot++) {
          expect(deck.offsets[slot + count] - deck.offsets[slot]).toBe(deck.period);
          expect(deck.widths[slot + count]).toBe(deck.widths[slot]);
        }
        expect(deck.widths.slice(count, count * 2).reduce((a, b) => a + b + 14, 0)).toBe(
          deck.period,
        );
      }
  });
  it("retains the independently calculated resting positions at narrow and full widths", () => {
    const deck = projectDeckGeometry(3, 1, 300, 612, 12);
    expect(deck.widths).toEqual([300, 612, 300, 300, 612, 300, 300, 612, 300]);
    expect(deck.offsets).toEqual([0, 312, 936, 1248, 1560, 2184, 2496, 2808, 3432]);
  });

  it("degrades to an empty deck instead of NaN geometry when the deck is empty", () => {
    for (const count of [0, -3, Number.NaN]) {
      const deck = projectDeckGeometry(count, 0, 350, 714, 14);
      expect(deck.widths).toEqual([]);
      expect(deck.offsets).toEqual([]);
      expect(deck.period).toBe(0);
      expect(deck.offsets.every((offset) => Number.isFinite(offset))).toBe(true);
    }
  });
  it("keeps one deck period for a single card and for out-of-range selections", () => {
    const single = projectDeckGeometry(1, 0, 350, 714, 14);
    expect(single.widths).toHaveLength(3);
    expect(single.widths).toEqual([714, 714, 714]);
    // One period is the collapsed pitch plus the gap, so it is 728 not 714.
    expect(single.period).toBe(728);
    expect(single.offsets).toEqual([0, 728, 1456]);
    for (const selected of [-1, 5, 99]) {
      const deck = projectDeckGeometry(3, selected, 300, 612, 12);
      expect(deck.widths.filter((width) => width === 612)).toHaveLength(3);
      expect(deck.offsets[deck.offsets.length - 1]).toBeGreaterThan(0);
    }
  });
});
