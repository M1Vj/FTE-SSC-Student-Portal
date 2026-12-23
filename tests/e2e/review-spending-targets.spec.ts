import { expect, test } from "@playwright/test";

test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  reducedMotion: "reduce",
});

test("phone small spending targets stay 44px and centred on their fills", async ({ page }) => {
  await page.goto("/?term=ay-2026-2027-first-semester#funds");
  await expect(page.locator("#funds .bar .seg").first()).toBeVisible();
  const large = page.locator("#funds .bar-segment").first();
  const largeFill = await large.boundingBox();
  const largeTarget = await large.locator(".seg").boundingBox();
  expect(largeTarget!.height).toBeGreaterThanOrEqual(largeFill!.height - 2);
  const segments = page.locator("#funds .bar-segment");
  await segments.last().evaluate((slot) => slot.style.setProperty("--w", "0.01"));
  const geometry = await segments.evaluateAll((elements) =>
    elements.map((segment) => {
      const fill = segment.getBoundingClientRect();
      const target = segment.querySelector(".seg")!.getBoundingClientRect();
      const label = segment.querySelector(".pct")!;
      return {
        top: target.top,
        bottom: target.bottom,
        labelFits: label.scrollWidth <= label.clientWidth,
        targetWidth: target.width,
        targetHeight: target.height,
        delta: target.top + target.height / 2 - fill.top - fill.height / 2,
      };
    }),
  );
  expect(geometry.length).toBeGreaterThan(1);
  expect(geometry.at(-1)!.targetHeight).toBe(44);
  const category = page.locator("#funds .folder-name").first();
  await category.evaluate((element) => {
    element.textContent = "Student development and community engagement activities";
  });
  expect(await category.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
    true,
  );
  for (const [index, segment] of geometry.entries()) {
    if (index) expect(segment.top).toBeGreaterThanOrEqual(geometry[index - 1].bottom);
    expect(segment.labelFits).toBe(true);
    expect(segment.targetWidth).toBeGreaterThanOrEqual(44);
    expect(segment.targetHeight).toBeGreaterThanOrEqual(44);
    expect(Math.abs(segment.delta)).toBeLessThan(1);
  }
});
