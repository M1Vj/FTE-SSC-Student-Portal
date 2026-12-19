import { expect, test } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

test.beforeEach(async ({ page }) => {
  expect(await adminLogin(page)).toBe(true);
  await page.goto(
    "/admin/events?q=no-such-event&status=published&term=TERM-2026-2027-FIRST&page=1&sort=title",
  );
});

test("keyboard clearing an empty Events list returns focus to search", async ({ page }) => {
  const search = page.getByRole("searchbox", { name: "Search events" });
  const clear = page.getByRole("button", { name: "Clear filters", exact: true });
  await clear.focus();
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL(/\/admin\/events\?sort=title$/);
  await expect(clear).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Open Reading Corners Open House in the editor" }),
  ).toBeVisible();
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();

  // An ordinary debounced search must not pull focus back after the user tabs on.
  await search.fill("Reading Corners");
  await search.press("Tab");
  const filter = page.getByRole("button", { name: "Filter", exact: true });
  await expect(filter).toBeFocused();
  await expect(page).toHaveURL((url) => url.searchParams.get("q") === "Reading Corners");
  await expect(filter).toBeFocused();
});

test("pointer clearing an empty Events list does not move focus to search", async ({ page }) => {
  const search = page.getByRole("searchbox", { name: "Search events" });
  const clear = page.getByRole("button", { name: "Clear filters", exact: true });
  await clear.click();

  await expect(page).toHaveURL(/\/admin\/events\?sort=title$/);
  await expect(clear).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Open Reading Corners Open House in the editor" }),
  ).toBeVisible();
  await expect(search).toHaveValue("");
  await expect(search).not.toBeFocused();
});
