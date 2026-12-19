import { test, expect, type Page } from "@playwright/test";

test.describe.configure({ mode: "serial", retries: 0 });
const baseURL = "http://localhost:3002";
async function signIn(page: Page) {
  const helper = await import(new URL("./helpers/admin-login.mjs", import.meta.url).href);
  expect(await helper.adminLogin(page, baseURL)).toBe(true);
  await page.goto("/admin/settings#lists");
  await expect(page.locator("#lists")).toBeVisible();
}
async function save(page: Page) {
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(
    page.locator(".admin-kit-toast").filter({ hasText: "Saved in test mode" }).last(),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Save changes", exact: true })).toHaveCount(0);
}
test("Given Lists, add and save a finance category, then log an expense with it", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signIn(page);
  const category = `Scholarships ${test.info().project.name}`;
  await page.getByLabel("New category name", { exact: true }).fill(category);
  await page.getByRole("button", { name: "Add category", exact: true }).click();
  await save(page);
  await page.goto("/admin/finances");
  await page.getByRole("button", { name: "Log expense", exact: true }).click();
  await expect(
    page.locator("#fin-expense-category option").filter({ hasText: category }),
  ).toHaveCount(1);
  await page.locator("#fin-expense-category").selectOption(category);
  await page.locator("#fin-expense-description").fill("Scholarship expense from managed lists");
  await page.locator("#fin-expense-date").fill("2026-01-01");
  await page.locator("#fin-expense-amount").fill("10.00");
  await page
    .getByRole("dialog", { name: "Log expense", exact: true })
    .getByRole("button", { name: "Log expense", exact: true })
    .click();
  await expect(
    page
      .locator(".admin-kit-toast")
      .filter({ hasText: /Saved|Expense/ })
      .last(),
  ).toBeVisible();
  await page.goto("/admin/settings#lists");
  await expect(page.locator(`#lists input[value="${category}"]`)).toBeVisible();
  await page.getByRole("button", { name: `Archive ${category}`, exact: true }).click();
  await save(page);
  await page.goto("/admin/finances");
  await page.getByRole("button", { name: "Log expense", exact: true }).click();
  await expect(
    page.locator("#fin-expense-category option").filter({ hasText: category }),
  ).toHaveCount(0);
});

test("Given Lists, reject empty and duplicate labels, remove unused options and keep one active", async ({
  page,
}) => {
  await signIn(page);
  const group = page.locator("#lists");
  await group.getByRole("button", { name: "Add category", exact: true }).click();
  await expect(group.getByText("Use 1–40 plain-text characters.", { exact: true })).toBeVisible();
  await page.getByLabel("New category name", { exact: true }).fill(" student support ");
  await group.getByRole("button", { name: "Add category", exact: true }).click();
  await expect(
    group.getByText("That label is already in this list.", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("New category name", { exact: true }).fill("Unused award");
  await group.getByRole("button", { name: "Add category", exact: true }).click();
  await save(page);
  await group.getByRole("button", { name: "Remove Unused award", exact: true }).click();
  await save(page);
  await expect(page.locator('#lists input[value="Unused award"]')).toHaveCount(0);
  for (const value of ["Special", "Committee"])
    await group.getByRole("button", { name: new RegExp(`^(Remove|Archive) ${value}$`) }).click();
  await group.getByRole("button", { name: "Archive Regular", exact: true }).click();
  await expect(group.getByText("Keep at least one active option.", { exact: true })).toBeVisible();
  await expect(page.locator('#lists input[value="Regular"]')).toBeVisible();
});

test("Given two editors, a label rename changes display and a stale save conflicts", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await signIn(page);
  const other = await context.newPage();
  try {
    await other.goto("/admin/settings#lists");
    await other.locator('#lists input[value="Training"]').fill("Stale training label");
    await page.locator('#lists input[value="Training"]').fill("Trainings & workshops");
    await save(page);
    await other.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(other.locator("#settings-save-errors")).toContainText(
      "This item changed. Reload and review before saving.",
    );
    await page.goto("/admin/finances");
    await expect(page.getByRole("region", { name: "Expenses", exact: true })).toContainText(
      "Trainings & workshops",
    );
    await page.goto("/");
    await expect(
      page.locator(".funds-category-name").filter({ hasText: "Trainings & workshops" }),
    ).toHaveCount(1);
    await page.goto("/admin/settings#lists");
    await page.locator('#lists input[value="Trainings & workshops"]').fill("Training");
    await save(page);
  } finally {
    await other.close();
  }
});

test("Given managed labels, document and meeting dropdowns show renames and hide archived choices", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signIn(page);
  await page.locator('#lists input[value="Minutes"]').fill("Session notes");
  await page.locator('#lists input[value="Regular"]').fill("Council session");
  await save(page);
  await page.goto("/admin/records");
  await page.getByRole("button", { name: "Add record", exact: true }).click();
  await expect(page.locator('#record-type option[value="Minutes"]')).toHaveText("Session notes");
  await page.goto("/admin/meetings");
  await page.getByRole("button", { name: "Schedule meeting", exact: true }).click();
  await expect(page.locator('#meeting-type option[value="Regular"]')).toHaveText("Council session");
  await page.goto("/admin/settings#lists");
  await page.getByRole("button", { name: "Archive Session notes", exact: true }).click();
  await page.getByRole("button", { name: "Archive Council session", exact: true }).click();
  await save(page);
  await page.goto("/admin/records");
  await page.getByRole("button", { name: "Add record", exact: true }).click();
  await expect(page.locator('#record-type option[value="Minutes"]')).toHaveCount(0);
  await page.goto("/admin/meetings");
  await page.getByRole("button", { name: "Schedule meeting", exact: true }).click();
  await expect(page.locator('#meeting-type option[value="Regular"]')).toHaveCount(0);
  await page.goto("/admin/settings#lists");
  await page.getByRole("button", { name: "Restore Session notes", exact: true }).click();
  await page.getByRole("button", { name: "Restore Council session", exact: true }).click();
  await page.locator('#lists input[value="Session notes"]').fill("Minutes");
  await page.locator('#lists input[value="Council session"]').fill("Regular");
  await save(page);
});
