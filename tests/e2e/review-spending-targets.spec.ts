import { expect, test } from "@playwright/test";

test("phone small spending targets stay 44px and centred on their fills", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: "reduce",
  });
  try {
    const page = await context.newPage();
    await page.goto("http://localhost:3002/?term=ay-2026-2027-first-semester#funds");
    await expect(page.locator("#funds .bar .seg").first()).toBeVisible();
    const large = page.locator("#funds .bar-segment").first();
    const largeFill = await large.boundingBox();
    const largeTarget = await large.locator(".seg").boundingBox();
    expect(largeTarget!.height).toBeGreaterThanOrEqual(largeFill!.height - 2);
    const small = await page.locator("#funds .bar-segment").evaluateAll((segments) =>
      segments
        .map((segment) => {
          const fill = segment.getBoundingClientRect();
          const target = segment.querySelector(".seg")!.getBoundingClientRect();
          return {
            height: fill.height,
            targetHeight: target.height,
            delta: target.top + target.height / 2 - fill.top - fill.height / 2,
          };
        })
        .filter((segment) => segment.height < 44),
    );
    expect(small.length).toBeGreaterThan(0);
    for (const segment of small) {
      expect(segment.targetHeight).toBeGreaterThanOrEqual(44);
      expect(Math.abs(segment.delta)).toBeLessThan(1);
    }
  } finally {
    await context.close();
  }
});
