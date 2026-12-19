import { describe, expect, it } from "vitest";
import {
  computeSortPopoverPosition,
  measureSortPopoverHeight,
} from "@/components/public/documents-library-helpers";

const BORDER = 2;
const INTRINSIC = 280;

function popoverClampedTo(maxHeight: number | null) {
  const offsetHeight = maxHeight === null ? INTRINSIC : Math.min(INTRINSIC, maxHeight);
  return {
    offsetHeight,
    clientHeight: offsetHeight - BORDER,
    scrollHeight: INTRINSIC - BORDER,
  };
}

describe("sort menu remeasurement", () => {
  it("measures the intrinsic border-box height when no max-height clips the menu", () => {
    expect(measureSortPopoverHeight(popoverClampedTo(null))).toBe(INTRINSIC);
  });

  it("ignores a stale max-height when the viewport grows from 200px to 360px", () => {
    const triggerRect = { top: 90, bottom: 130, right: 300 };
    const hostOffset = { x: 0, y: 0 };
    const short = computeSortPopoverPosition({
      triggerRect,
      hostOffset,
      viewport: { width: 390, height: 200 },
      popoverHeight: measureSortPopoverHeight(popoverClampedTo(null)),
    });
    expect(short.maxHeight).toBe(176);

    const clipped = popoverClampedTo(short.maxHeight);
    expect(measureSortPopoverHeight(clipped)).toBe(INTRINSIC);

    const tall = computeSortPopoverPosition({
      triggerRect,
      hostOffset,
      viewport: { width: 390, height: 360 },
      popoverHeight: measureSortPopoverHeight(clipped),
    });
    expect(tall).toEqual({ top: 68, left: 44, maxHeight: 336 });
    expect(tall.top + Math.min(INTRINSIC, tall.maxHeight)).toBeLessThanOrEqual(360 - 12);
  });

  it("keeps the 260px fallback for an unrendered menu", () => {
    const unrendered = { offsetHeight: 0, clientHeight: 0, scrollHeight: 0 };
    expect(measureSortPopoverHeight(unrendered)).toBe(0);
    expect(
      computeSortPopoverPosition({
        triggerRect: { top: 90, bottom: 130, right: 300 },
        hostOffset: { x: 0, y: 0 },
        viewport: { width: 390, height: 640 },
        popoverHeight: measureSortPopoverHeight(unrendered),
      }).top,
    ).toBe(138);
  });
});
