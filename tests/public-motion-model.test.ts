import { describe, expect, it } from "vitest";
import {
  projectModulo,
  shortestProjectDelta,
  infiniteCarouselSlots,
} from "../src/components/public/reference-projects-carousel";
import {
  shouldRunFluidBackground,
  FLUID_FRAME_INTERVAL_MS,
} from "../src/components/public/fluid-background";
import {
  dialogOriginTransform,
  PUBLIC_MORPH_DURATION_MS,
  PUBLIC_CROSSFADE_DURATION_MS,
} from "../src/components/public/morph-dialog";

describe("public motion geometry and lifecycle", () => {
  it("retains an unbounded signed step with a valid logical index", () => {
    expect([-16, -1, 0, 5, 17].map((s) => projectModulo(s, 5))).toEqual([4, 4, 0, 0, 2]);
    expect(projectModulo(12, 0)).toBe(0);
    expect(shortestProjectDelta(4, 0, 5)).toBe(1);
    expect(shortestProjectDelta(0, 4, 5)).toBe(-1);
    expect(shortestProjectDelta(1, 3, 5)).toBe(2);
  });
  it("has complete before/live/after copies even for two or three projects", () => {
    for (const items of [["a"], ["a", "b"], ["a", "b", "c"], ["a", "b", "c", "d", "e"]]) {
      const slots = infiniteCarouselSlots(items);
      expect(slots).toHaveLength(items.length * 3);
      expect(slots.filter((s) => s.copy === 1).map((s) => s.item)).toEqual(items);
      expect(slots.slice(0, items.length).map((s) => s.item)).toEqual(items);
      expect(slots.slice(items.length * 2).map((s) => s.item)).toEqual(items);
    }
  });
  it("does no ambient work while offscreen, hidden or motion-reduced", () => {
    expect(shouldRunFluidBackground(true, false, false)).toBe(false);
    expect(shouldRunFluidBackground(true, false, false, false, true)).toBe(true);
    expect(shouldRunFluidBackground(false, false, false)).toBe(false);
    expect(shouldRunFluidBackground(true, true, false)).toBe(false);
    expect(shouldRunFluidBackground(true, false, true)).toBe(false);
    expect(shouldRunFluidBackground(true, false, false, true)).toBe(false);
    expect(shouldRunFluidBackground(true, false, false, true, true)).toBe(false);
    expect(shouldRunFluidBackground(true, true, false, false, true)).toBe(false);
    expect(shouldRunFluidBackground(true, false, true, false, true)).toBe(false);
    expect(FLUID_FRAME_INTERVAL_MS).toBeCloseTo(33.333, 2);
  });
  it("maps the final modal rectangle exactly to the trigger at time zero", () => {
    expect(
      dialogOriginTransform(
        { left: 20, top: 40, width: 80, height: 40 },
        { left: 100, top: 120, width: 400, height: 200 },
      ),
    ).toBe("translate(-80px, -80px) scale(0.2, 0.2)");
    expect(dialogOriginTransform(null, { left: 100, top: 120, width: 400, height: 200 })).toBe(
      "translate(2%, 2%) scale(0.96)",
    );
    expect(PUBLIC_MORPH_DURATION_MS).toBe(340);
    expect(PUBLIC_CROSSFADE_DURATION_MS).toBe(150);
  });
});
