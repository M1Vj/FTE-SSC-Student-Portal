import { expect, test } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

test.use({ trace: "off", screenshot: "off", video: "off" });
test.describe.configure({ retries: 0 });

test("admin dashboard sends creation to the entity pages", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  expect(await adminLogin(page)).toBe(true);

  await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
  await expect(page.getByText("(preview)")).toHaveCount(0);
  await expect(page.getByText(/before a future .* save/i)).toHaveCount(0);
  await expect(page.getByText(/after a persistence operation/i)).toHaveCount(0);

  const finances = await page.goto("/admin/finances");
  expect(finances?.ok()).toBe(true);
  await page.getByRole("button", { name: /OR-2026-040$/ }).click();
  const detail = page.getByRole("dialog");
  await expect(detail.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
  await detail.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Edit expense", exact: true })).toBeVisible();
  await expect(page.getByText(/before a future .* save/i)).toHaveCount(0);
});
