import { expect, test } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

for (const width of [320, 390]) {
  test(`Wrapped settings tabs and payment fields fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await adminLogin(page);
    await page.goto("/admin/settings");
    const tabs = page.getByRole("tablist", { name: "Settings sections" });
    const selected = tabs.getByRole("tab", { selected: true });
    await expect(selected).toBeVisible();
    await expect(selected).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(tabs).toHaveCSS("flex-wrap", "wrap");
    expect(await tabs.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);

    await page.goto("/admin/payments/new");
    const table = page.locator(".pay-identity-table");
    const cell = table
      .locator('tr:not(:has(.pay-identity-locked)) td[data-label="Collect"]')
      .first();
    const target = cell.locator(".admin-kit-field__toggle-target");
    await expect(target).toBeVisible();
    await target.click({ trial: true });
    await expect(target).toHaveCSS("width", "44px");
    await expect(target).toHaveCSS("height", "44px");
    await expect(cell).toHaveCSS("column-gap", "8px");
    expect(await table.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  });
}
