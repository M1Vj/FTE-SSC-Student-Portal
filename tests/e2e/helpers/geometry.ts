import { expect, type Locator } from "@playwright/test";

async function boxes(
  locators: Locator[],
): Promise<Array<{ x: number; y: number; width: number; height: number }>> {
  const result: Array<{ x: number; y: number; width: number; height: number }> = [];
  for (const locator of locators) {
    const box = await locator.boundingBox();
    if (!box) throw new Error("Element has no bounding box; is it visible?");
    result.push(box);
  }
  return result;
}

export async function expectEqualHeights(locators: Locator[], tol = 1): Promise<void> {
  expect(locators.length).toBeGreaterThan(1);
  const measured = await boxes(locators);
  for (const box of measured.slice(1)) {
    expect(Math.abs(box.height - measured[0]!.height)).toBeLessThanOrEqual(tol);
  }
}

export async function expectSameTop(locators: Locator[], tol = 1): Promise<void> {
  expect(locators.length).toBeGreaterThan(1);
  const measured = await boxes(locators);
  for (const box of measured.slice(1)) {
    expect(Math.abs(box.y - measured[0]!.y)).toBeLessThanOrEqual(tol);
  }
}

export async function expectSameLeft(locators: Locator[], tol = 1): Promise<void> {
  expect(locators.length).toBeGreaterThan(1);
  const measured = await boxes(locators);
  for (const box of measured.slice(1)) {
    expect(Math.abs(box.x - measured[0]!.x)).toBeLessThanOrEqual(tol);
  }
}

export async function expectEqualGaps(
  locators: Locator[],
  axis: "x" | "y",
  tol = 1,
): Promise<void> {
  expect(locators.length).toBeGreaterThan(2);
  const measured = await boxes(locators);
  const sorted = [...measured].sort((a, b) => (axis === "x" ? a.x - b.x : a.y - b.y));
  const gaps = sorted
    .slice(1)
    .map((box, index) =>
      axis === "x"
        ? box.x - (sorted[index]!.x + sorted[index]!.width)
        : box.y - (sorted[index]!.y + sorted[index]!.height),
    );
  for (const gap of gaps.slice(1)) {
    expect(Math.abs(gap - gaps[0]!)).toBeLessThanOrEqual(tol);
  }
}

export async function expectOnGrid(locator: Locator, grid = 4): Promise<void> {
  const values = await locator.evaluate((element, step: number) => {
    const style = window.getComputedStyle(element);
    const picks = [
      style.paddingTop,
      style.paddingRight,
      style.paddingBottom,
      style.paddingLeft,
      style.marginTop,
      style.marginRight,
      style.marginBottom,
      style.marginLeft,
      style.gap,
      style.rowGap,
      style.columnGap,
    ];
    return picks.map((raw) => {
      const numbers = raw.split(" ").map((part) => Number.parseFloat(part));
      return {
        raw,
        numbers,
        ok: numbers.every((n) => Number.isNaN(n) || Math.abs(n % step) < 0.01),
      };
    });
  }, grid);
  for (const entry of values as Array<{ raw: string; ok: boolean }>) {
    expect(entry.ok, `expected padding/margin/gap "${entry.raw}" on the ${grid}px grid`).toBe(true);
  }
}
