import { expect, test } from "@playwright/test";

test("document investigation survives section navigation", async ({ page }) => {
  await page.goto("/?term=ay-2026-2027-first-semester#documents");
  const documents = page.locator("#documents");
  const scope = documents.getByRole("combobox", { name: "Filter documents" });
  await scope.selectOption("reports");
  const search = documents.getByRole("searchbox", { name: "Search documents" });
  await search.fill("Transparency Report");
  await expect(documents.locator("[data-public-document]:visible")).toHaveCount(1);
  await page.evaluate(() => {
    window.location.hash = "funds";
  });
  await expect(page).toHaveURL(/#funds$/);
  await expect(scope).toHaveValue("reports");
  await expect(search).toHaveValue("Transparency Report");
  await page.evaluate(() => {
    window.location.hash = "documents";
  });
  await expect(scope).toHaveValue("reports");
  await expect(search).toHaveValue("Transparency Report");
  await expect(documents.locator("[data-public-document]:visible")).toHaveCount(1);
});
