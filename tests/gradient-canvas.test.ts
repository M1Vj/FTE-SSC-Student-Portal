import { describe, expect, it } from "vitest";
import {
  getGradientCanvasDpr,
  GRADIENT_FRAME_INTERVAL_MS,
  isGradientCanvasVisible,
  shouldRenderGradientCanvasFrame,
  shouldRunGradientCanvas,
  shouldRenderGradientFrame,
} from "../src/components/public/gradient-canvas";

describe("gradient canvas performance guards", () => {
  it("caps mobile backing-store density at one device pixel ratio", () => {
    expect(getGradientCanvasDpr(390, 3)).toBe(1);
  });

  it("caps desktop backing-store density at one and a half device pixels", () => {
    expect(getGradientCanvasDpr(1440, 3)).toBe(1.5);
  });

  it("allows a frame only after the target interval has elapsed", () => {
    expect(shouldRenderGradientFrame(100, null)).toBe(true);
    expect(shouldRenderGradientFrame(100 + GRADIENT_FRAME_INTERVAL_MS - 0.1, 100)).toBe(false);
    expect(shouldRenderGradientFrame(100 + GRADIENT_FRAME_INTERVAL_MS, 100)).toBe(true);
  });

  it("does not treat a zero-ratio intersection as visible", () => {
    expect(isGradientCanvasVisible({ isIntersecting: true, intersectionRatio: 0 })).toBe(false);
    expect(isGradientCanvasVisible({ isIntersecting: true, intersectionRatio: 0.01 })).toBe(true);
    expect(isGradientCanvasVisible({ isIntersecting: false, intersectionRatio: 1 })).toBe(false);
  });

  it("runs animation only while intersecting, document-visible, and motion-enabled", () => {
    expect(
      shouldRunGradientCanvas({ visible: true, documentHidden: false, reducedMotion: false }),
    ).toBe(true);
    expect(
      shouldRunGradientCanvas({ visible: false, documentHidden: false, reducedMotion: false }),
    ).toBe(false);
    expect(
      shouldRunGradientCanvas({ visible: true, documentHidden: true, reducedMotion: false }),
    ).toBe(false);
    expect(
      shouldRunGradientCanvas({ visible: true, documentHidden: false, reducedMotion: true }),
    ).toBe(false);
  });

  it("allows a reduced-motion one-frame render only when the document and canvas are visible", () => {
    expect(shouldRenderGradientCanvasFrame({ visible: true, documentHidden: false })).toBe(true);
    expect(shouldRenderGradientCanvasFrame({ visible: false, documentHidden: false })).toBe(false);
    expect(shouldRenderGradientCanvasFrame({ visible: true, documentHidden: true })).toBe(false);
  });
});
