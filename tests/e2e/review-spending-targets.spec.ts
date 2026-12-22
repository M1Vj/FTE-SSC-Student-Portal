import { expect, test } from "@playwright/test";

test("phone spending controls are all 44px and small shares are not tap targets", async ({
  browser,
}) => {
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
    const bar = page.locator("#funds .bar");
    // Small shares are narrower than a finger, so the bar is a labelled picture…
    const widths = await bar
      .locator(".seg")
      .evaluateAll((segments) => segments.map((segment) => segment.getBoundingClientRect().width));
    expect(widths.some((width) => width < 44)).toBe(true);
    await expect(bar).toHaveAttribute("role", "img");
    await expect(bar).toHaveAccessibleName(/^Share of spending by category: .+ percent/);
    await expect(bar.locator("button, a, [tabindex]")).toHaveCount(0);
    // …and every category has a full-size row that selects it.
    const rows = page.locator("#funds .spending-list li:not(.spending-list-total) > button");
    await expect(rows).toHaveCount(widths.length);
    for (const row of await rows.all()) {
      const box = (await row.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }
    const last = rows.last();
    const category = await last.getAttribute("data-funds-category");
    await last.tap();
    await expect(last).toHaveAttribute("aria-pressed", "true");
    await expect(bar.locator(".seg.active")).toHaveAttribute("data-category", category!);
  } finally {
    await context.close();
  }
});
