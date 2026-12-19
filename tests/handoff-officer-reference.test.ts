import { describe, expect, it } from "vitest";
import {
  deckProgressFromDrag,
  officerIndexForKey,
  snapDeckIndex,
} from "../src/components/public/officers/officers.geometry";
import { clipInsetFor } from "../src/components/public/officers/officers.engine";

describe("officer deck geometry (static section, cards move)", () => {
  it("maps horizontal drag distance to fractional deck progress", () => {
    expect(deckProgressFromDrag(1, -150, 300, 4)).toBe(1.5);
    expect(deckProgressFromDrag(1, 300, 300, 4)).toBe(0);
    expect(deckProgressFromDrag(0, 0, 300, 1)).toBe(0);
    expect(deckProgressFromDrag(0, 0, 0, 4)).toBe(0);
  });

  it("resists dragging past either end", () => {
    expect(deckProgressFromDrag(0, 300, 300, 4)).toBeCloseTo(-0.22);
    expect(deckProgressFromDrag(3, -300, 300, 4)).toBeCloseTo(3.22);
  });

  it("snaps to the nearest card and honours a fast flick", () => {
    expect(snapDeckIndex(1.3, 0, 4)).toBe(1);
    expect(snapDeckIndex(1.3, -0.9, 4)).toBe(2);
    expect(snapDeckIndex(1.7, 0.9, 4)).toBe(1);
    expect(snapDeckIndex(-0.4, 0, 4)).toBe(0);
    expect(snapDeckIndex(9, 0, 4)).toBe(3);
    expect(snapDeckIndex(2, 0, 1)).toBe(0);
  });

  it("leaves vertical keys to the page; only horizontal keys move the deck", () => {
    expect(officerIndexForKey("ArrowRight", 1, 4)).toBe(2);
    expect(officerIndexForKey("ArrowLeft", 1, 4)).toBe(0);
    expect(officerIndexForKey("Home", 2, 4)).toBe(0);
    expect(officerIndexForKey("End", 0, 4)).toBe(3);
    expect(officerIndexForKey("ArrowDown", 1, 4)).toBeNull();
    expect(officerIndexForKey("PageUp", 1, 4)).toBeNull();
    expect(officerIndexForKey("ArrowLeft", 0, 4)).toBe(0);
    expect(officerIndexForKey("ArrowRight", 3, 4)).toBe(3);
    expect(officerIndexForKey("ArrowRight", 0, 0)).toBeNull();
  });

  it("clips the profile dialog to the source card rect for the open/close morph", () => {
    const card = { left: 100, top: 200, right: 400, bottom: 700, width: 300, height: 500 };
    const dialog = { left: 50, top: 100, right: 1050, bottom: 800, width: 1000, height: 700 };
    expect(clipInsetFor(card, dialog, "28px")).toBe(
      "inset(100.0px 650.0px 100.0px 50.0px round 28px)",
    );
  });
});
