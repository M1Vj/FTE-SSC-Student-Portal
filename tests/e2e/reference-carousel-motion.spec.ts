import { expect, test } from "@playwright/test";

test("the selected project remains aligned through expansion and wrapping", async ({ page }) => {
  await page.goto("/?term=ay-2026-2027-first-semester#projects");
  const carousel = page.locator(".project-showcase-rail");
  const next = page.getByRole("button", { name: "Next project" });
  const count = await carousel.locator(".project-showcase-card:not([aria-hidden])").count();
  expect(count).toBeGreaterThan(3);

  for (let index = 0; index <= count; index += 1) {
    if (index) await next.click();
    await expect
      .poll(async () =>
        carousel.evaluate((rail) => {
          const active = rail.querySelector<HTMLElement>(
            ".project-showcase-card[data-active='true']",
          );
          if (!active) return Infinity;
          const bounds = rail.getBoundingClientRect();
          const card = active.getBoundingClientRect();
          // The approved rail is left-aligned at every width.
          return Math.abs(card.left - bounds.left);
        }),
      )
      .toBeLessThan(4);
  }
});
