import { expect, test } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

test("admin can recover from a payment collection search with no matches", async ({ page }) => {
  await adminLogin(page);
  await page.goto("/admin/payments");
  const search = page.getByRole("searchbox", { name: "Search payables" });
  const status = page.getByLabel("Payable status");
  await expect(page.getByRole("link", { name: /^Open / }).first()).toBeVisible();
  const announcement = page.getByRole("status", { name: "Payables search status" });
  await expect(announcement).toHaveText(/\d+ collections? found\./);
  const mounted = await announcement.elementHandle();

  await status.selectOption({ index: 1 });
  await search.fill("no-fte-fixture-matches-this-string");
  const result = page.getByRole("region", { name: "Council payables results" });
  await expect(result.getByRole("heading", { name: "No matching collections" })).toBeVisible();
  await expect(announcement).toHaveText("No matching collections.");
  expect(await announcement.evaluate((element, previous) => element === previous, mounted)).toBe(
    true,
  );
  await expect(result.getByRole("status")).toHaveCount(0);
  await expect(result.getByRole("link", { name: "Create your first payable" })).toHaveCount(0);
  await result.getByRole("button", { name: "Clear filters" }).press("Enter");

  await expect(search).toHaveValue("");
  await expect(status).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(announcement).toHaveText(/\d+ collections? found\./);
  await expect(page.getByRole("link", { name: /^Open / }).first()).toBeVisible();
});
