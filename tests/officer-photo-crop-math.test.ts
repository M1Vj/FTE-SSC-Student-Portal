import { describe, expect, it } from "vitest";
import { adjustCrop, initialCrop, sourceRect } from "@/components/admin/officers/photo-crop-math";

describe("officer photo crop math", () => {
  it("centers the largest possible square at the minimum zoom", () => {
    const image = { width: 3000, height: 2000 };
    expect(sourceRect(image, initialCrop(image))).toEqual({
      x: 500,
      y: 0,
      width: 2000,
      height: 2000,
    });
  });

  it.each([
    { x: Infinity, y: -Infinity, zoom: Infinity },
    { x: NaN, y: NaN, zoom: NaN },
    { x: -1e50, y: 1e50, zoom: -1e50 },
    { x: 1e50, y: -1e50, zoom: 37 },
  ])("clamps extreme and invalid inputs (%j)", (view) => {
    for (const image of [
      { width: 3000, height: 2000 },
      { width: 233, height: 401 },
      { width: 800, height: 800 },
    ]) {
      const rect = sourceRect(image, view);
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(image.width);
      expect(rect.y + rect.height).toBeLessThanOrEqual(image.height);
      expect(rect.width).toBe(rect.height);
      expect(rect.width).toBeGreaterThanOrEqual(Math.min(image.width, image.height) / 4);
    }
  });

  it("keeps the source pixel under the zoom anchor, including a moving pinch center", () => {
    const image = { width: 3000, height: 2000 };
    const initial = initialCrop(image);
    const next = adjustCrop(image, initial, 2, { x: 0.2, y: -0.1 }, { x: 0.1, y: 0 });
    expect(next).toEqual({ x: 1800, y: 800, zoom: 2 });
    expect(sourceRect(image, next)).toEqual({ x: 1300, y: 300, width: 1000, height: 1000 });
  });
});
