import { expect, test } from "@playwright/test";

const term = "ay-2026-2027-first-semester";
const brandName = "FTE SSC Student Portal home";

for (const width of [390, 1440]) {
  test(`logo click scrolls to top on home at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto(`/?term=${term}`);
    const shell = page.locator("header.public-site-header");
    await expect(shell).toHaveAttribute("data-public-shell-ready", "true");
    const brand = shell.getByRole("link", { name: brandName });
    await expect(brand).toHaveAttribute("href", `/?term=${term}`);

    await page.evaluate(() => window.scrollTo({ top: 1500, behavior: "instant" }));
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);

    await brand.click();
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 8000 }).toBe(0);
    await expect(page).toHaveURL(`/?term=${term}`);
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe("main-content");
  });

  test(`logo click from another page lands home at top at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto(`/events/future-teachers-learning-day?term=${term}`);
    const shell = page.locator("header.public-site-header");
    await expect(shell).toHaveAttribute("data-public-shell-ready", "true");

    if (width === 390) {
      await page.getByRole("button", { name: "Menu", exact: true }).click();
      await expect(page.locator("#public-mobile-menu")).toBeVisible();
    }

    await shell.getByRole("link", { name: brandName }).click();
    await expect(page).toHaveURL(new RegExp(`^.*\\/\\?term=${term}$`));
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 8000 }).toBe(0);
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe("main-content");
    if (width === 390) {
      await expect(page.locator("#public-mobile-menu")).toBeHidden();
    }
  });
}
