import { expect, test } from "@playwright/test";
import { CURRENT_PUBLICATION } from "../../src/domain/public-board-fixture";

test("desktop Spending Explorer keeps every published row searchable and scrollable", async ({
  page,
  isMobile,
}) => {
  test.skip(
    isMobile,
    "The inner list scroller describes the desktop dialog; phones scroll the sheet",
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?term=ay-2026-2027-first-semester#funds");

  const funds = page.locator("#funds");
  const explorerTrigger = page.getByRole("button", {
    name: `All spending (${CURRENT_PUBLICATION.expenses.length})`,
  });
  await explorerTrigger.click();

  const explorer = page.getByRole("dialog", { name: "Spending explorer" });
  const list = explorer.locator("[data-funds-evidence-scroll]");
  await expect(explorer).toBeVisible();
  await expect(list.locator("[data-funds-transaction]")).toHaveCount(
    CURRENT_PUBLICATION.expenses.length,
  );

  await expect(list).toHaveCSS("overflow-y", "auto");
  expect(await list.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await list.focus();
  await page.keyboard.press("End");
  await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

  const category = "Student support";
  await explorer.getByRole("button", { name: `Close` }).click();
  await funds.locator(`.funds-category-option[data-funds-category="${category}"]`).click();
  const filtered = CURRENT_PUBLICATION.expenses.filter((expense) => expense.category === category);
  const categoryExplorerTrigger = page.getByRole("button", {
    name: `All spending (${CURRENT_PUBLICATION.expenses.length})`,
  });
  await categoryExplorerTrigger.click();
  const filteredExplorer = page.getByRole("dialog", { name: "Spending explorer" });
  const filteredList = filteredExplorer.locator("[data-funds-evidence-scroll]");

  await expect(filteredList.locator("[data-funds-transaction]")).toHaveCount(
    CURRENT_PUBLICATION.expenses.length,
  );
  const categoryFilter = filteredExplorer.getByRole("combobox", {
    name: "Filter spending by category",
  });
  await expect(categoryFilter).toHaveValue("all");
  await categoryFilter.selectOption(category);
  await expect(filteredList.locator("[data-funds-transaction]")).toHaveCount(filtered.length);
  await expect(filteredExplorer.locator("[data-funds-transactions-count]")).toContainText(category);
  await expect(
    filteredExplorer.getByRole("combobox", { name: "Filter spending by category" }),
  ).toHaveValue(category);
  await expect(
    funds
      .locator(".spend-actions")
      .getByRole("button", { name: `Download expenses in category "${category}" as CSV` }),
  ).toBeVisible();
  expect(await filteredList.evaluate((element) => element.scrollTop)).toBe(0);
  for (const expense of filtered) {
    await expect(
      filteredList.locator(`[data-funds-transaction="${expense.receipt}"] a`),
    ).toHaveAttribute("href", `#receipts-${encodeURIComponent(expense.receipt)}`);
  }

  await filteredExplorer.getByRole("button", { name: "Close" }).click();
  await funds.locator('.funds-category-option[data-funds-category="all"]').click();
  await categoryExplorerTrigger.click();
  await expect(
    page
      .getByRole("dialog", { name: "Spending explorer" })
      .locator("[data-funds-evidence-scroll] [data-funds-transaction]"),
  ).toHaveCount(CURRENT_PUBLICATION.expenses.length);
  await expect(funds).toBeVisible();
});
