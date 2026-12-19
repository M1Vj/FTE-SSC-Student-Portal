import { expect, test } from "@playwright/test";

// Given the live server and local Supabase health gate
// When visitors open each public route
// Then each route renders without a load-error state.
for (const route of [
  "/",
  "/projects",
  "/funds",
  "/records",
  "/reports",
  "/board-team",
  "/events",
  "/feedback",
  "/contact",
  "/privacy",
  "/terms",
  "/access",
]) {
  test(`public ${route} has zero error states`, async ({ page }) => {
    const response = await page.goto(route, { waitUntil: "networkidle" });
    expect(response?.status()).toBe(200);
    await expect(page.locator("main").first()).toBeVisible();
    await expect(
      page.getByText(/something went wrong|couldn.t load|could not load|application error/i),
    ).toHaveCount(0);
  });
}
