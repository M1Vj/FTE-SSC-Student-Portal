import { expect, test } from "@playwright/test";

for (const [hash, scope] of [
  ["finance", "financial-records"],
  ["receipts", "financial-records"],
  ["reports", "reports"],
  ["records", "all"],
] as const) {
  test(`initial ${hash} landing selects ${scope} without another navigation`, async ({ page }) => {
    await page.goto(`/?term=ay-2026-2027-first-semester#${hash}`);
    await expect(page.locator("#public-documents-scope")).toHaveValue(scope);
    await expect(page).toHaveURL(new RegExp(`#${hash}$`));
    await expect(page.locator("[data-public-document]:visible")).not.toHaveCount(0);
  });
}

test("closed document sort choices are skipped in keyboard tab order", async ({ page }) => {
  await page.goto("/?term=ay-2026-2027-first-semester#documents");

  const documents = page.locator("#documents");
  const sortTrigger = documents.getByRole("button", { name: /^Arrange documents:/ });
  const sortMenu = page.getByRole("menu", {
    name: "Arrange documents",
    includeHidden: true,
  });

  await expect(sortMenu).toHaveCount(1);
  await expect(sortMenu).toHaveAttribute("aria-hidden", "true");
  await expect(sortTrigger).toHaveAttribute("aria-expanded", "false");
  await sortTrigger.focus();
  await page.keyboard.press("Tab");

  await expect(sortTrigger).not.toBeFocused();
  await expect
    .poll(() => sortMenu.evaluate((menu) => menu.contains(document.activeElement)))
    .toBe(false);
  await expect.poll(() => page.evaluate(() => document.activeElement !== document.body)).toBe(true);
});

test("document sort choices open, navigate, and close with keyboard focus restored", async ({
  page,
}) => {
  await page.goto("/?term=ay-2026-2027-first-semester#documents");

  const documents = page.locator("#documents");
  const sortTrigger = documents.getByRole("button", { name: /^Arrange documents:/ });

  await expect(sortTrigger).toBeVisible();
  await sortTrigger.focus();
  await page.keyboard.press("Enter");

  const sortMenu = page.getByRole("menu", { name: "Arrange documents" });
  const options = sortMenu.getByRole("menuitemradio");
  const selectedOption = sortMenu.getByRole("menuitemradio", { checked: true });

  await expect(sortTrigger).toHaveAttribute("aria-expanded", "true");
  await expect(options).toHaveCount(5);
  await expect(selectedOption).toBeFocused();

  const selectedIndex = await options.evaluateAll((items) =>
    items.findIndex((item) => item.getAttribute("aria-checked") === "true"),
  );
  expect(selectedIndex).toBeGreaterThanOrEqual(0);

  await page.keyboard.press("ArrowDown");
  const nextIndex = (selectedIndex + 1) % 5;
  await expect(options.nth(nextIndex)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(options.nth(selectedIndex)).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(sortTrigger).toHaveAttribute("aria-expanded", "false");
  await expect(sortTrigger).toBeFocused();
});

test("Finance search with no matches uses the generic documents empty state", async ({ page }) => {
  await page.goto("/?term=ay-2026-2027-first-semester#finance");

  const documents = page.locator("#documents");
  const scope = documents.getByRole("combobox", { name: "Filter documents" });
  await expect(scope).toHaveValue("financial-records");
  await documents.getByRole("searchbox", { name: "Search documents" }).fill("no-match-xyz");

  await expect(
    documents.getByText("No matching documents. Try another search or filter.", { exact: true }),
  ).toBeVisible();
});
