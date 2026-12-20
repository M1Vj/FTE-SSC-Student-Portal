import { expect, test } from "@playwright/test";

test("mobile menu closes on outside pointer and restores focus to its trigger", async ({
  page,
}) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto("/?term=ay-2026-2027-first-semester");

  const header = page.locator("header.public-site-header:not(.public-navigation-fallback)");
  const trigger = header.locator(".public-menu-trigger");
  const menu = header.locator("[data-public-menu]");

  await trigger.click();
  await expect(menu).toBeVisible();
  await menu.getByRole("link", { name: "Finance", exact: true }).focus();
  await expect(menu.getByRole("link", { name: "Finance", exact: true })).toBeFocused();

  await page.mouse.click(12, 420);

  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
});

test("mobile menu transfers focus to the matching desktop link on desktop resize and preserves outside focus", async ({
  page,
}) => {
  const term = "ay-2026-2027-first-semester";
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto(`/?term=${term}`);

  const header = page.locator("header.public-site-header:not(.public-navigation-fallback)");
  const trigger = header.locator(".public-menu-trigger");
  const menu = header.locator("[data-public-menu]");
  const initialUrl = page.url();

  await trigger.click();
  await expect(menu).toBeVisible();
  const mobileFinance = menu.getByRole("link", { name: "Finance", exact: true });
  await mobileFinance.focus();
  await expect(mobileFinance).toBeFocused();

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(menu).toBeHidden();
  expect(page.url()).toBe(initialUrl);

  const desktopFinance = header.locator(".public-nav").getByRole("link", {
    name: "Finance",
    exact: true,
  });
  await expect(desktopFinance).toBeVisible();
  await expect(desktopFinance).toHaveAttribute("href", `/?term=${term}#funds`);
  await expect(desktopFinance).toBeFocused();

  // Repeat with focus already on the visible portal brand outside the menu: focus stays put.
  await page.setViewportSize({ width: 393, height: 852 });
  await expect(trigger).toBeVisible();
  await trigger.click();
  await expect(menu).toBeVisible();

  const brand = header.locator(".public-brand");
  await brand.focus();
  await expect(brand).toBeFocused();

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(menu).toBeHidden();
  expect(page.url()).toBe(initialUrl);
  await expect(brand).toBeFocused();
});
