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
