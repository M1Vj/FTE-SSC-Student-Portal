import { expect, type Page } from "@playwright/test";

/**
 * Returns the floating feedback button once it is on screen. On the home page
 * it stays parked beside the service tiles on phones, so scroll past them
 * first, then a little back up, the way it returns for a reader.
 */
export async function showFeedbackLauncher(page: Page) {
  await page.locator('[data-public-shell-ready="true"]').first().waitFor();
  const launcher = page.locator("#feedback");
  await page.evaluate(async () => {
    const tiles = document.querySelector(".service-tiles");
    if (!tiles) return;
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    const past = tiles.getBoundingClientRect().bottom + window.scrollY + 160;
    window.scrollTo({ top: past, behavior: "instant" });
    await frame();
    await frame();
    window.scrollBy({ top: -60, behavior: "instant" });
    await frame();
  });
  await expect(launcher).toBeVisible();
  return launcher;
}
