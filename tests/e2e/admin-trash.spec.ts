import { expect, test, type Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { adminLogin } from "./helpers/admin-login.mjs";

const reason = "Remove this disposable trash test item.";

async function shot(page: Page, name: string) {
  const directory = process.env.TRASH_SCREENSHOTS;
  if (!directory) return;
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${directory}/${name}.png`, fullPage: true });
}

async function createProject(page: Page, name: string) {
  await page.goto("/admin/projects");
  await page.getByRole("button", { name: "New project", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New project" });
  await dialog.locator("#new-project-name").fill(name);
  await dialog.getByRole("radio", { name: "Proposed" }).check();
  await dialog.getByRole("button", { name: "Create project", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/projects\/.+\/edit/);
  return new URL(page.url()).pathname;
}

async function moveToTrash(page: Page, name: string) {
  await page
    .locator(".project-editor-toprow")
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: `Move “${name}” to Trash?`, exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("where you can restore it for 7 days");
  await dialog.getByLabel("Reason (at least 10 characters)").fill(reason);
  await dialog.getByRole("textbox", { name: /^Type .* to confirm$/ }).fill(name);
  await dialog.getByRole("button", { name: "Move to Trash", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/admin\/projects$/);
}

test("a deleted project moves to Trash, can be undone, restored and deleted forever", async ({
  page,
}) => {
  test.setTimeout(180_000);
  expect(await adminLogin(page)).toBe(true);
  const name = `Trash test project ${randomUUID().slice(0, 8)}`;

  const path = await createProject(page, name);
  await moveToTrash(page, name);
  const toast = page.locator(".admin-kit-toast", { hasText: `“${name}” moved to Trash.` });
  await expect(toast).toBeVisible();
  await shot(page, "toast-undo");
  await toast.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".admin-kit-toast", { hasText: `“${name}” restored.` })).toBeVisible();
  await page.goto(path);
  await expect(page.locator(".project-editor")).toBeVisible();

  await moveToTrash(page, name);
  await page.goto("/admin/trash");
  await expect(page.getByRole("link", { name: /^Trash \(\d+ items?\)$/ }).first()).toBeVisible();
  const row = page.getByRole("listitem").filter({ hasText: name });
  await expect(row).toBeVisible();
  await expect(row).toContainText("Project");
  await expect(row).toContainText(reason);
  await expect(row).toContainText("Deletes in 7 days");
  const search = page.getByPlaceholder("Search Trash", { exact: true });
  await search.fill(`${name} unmatched`);
  await expect(row).toHaveCount(0);
  await expect(page.getByText("Nothing in Trash matches", { exact: true })).toBeVisible();
  await search.fill(name);
  await expect(row).toBeVisible();
  await search.clear();

  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await page.evaluate(async () => {
      const finite = document
        .getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity);
      await Promise.allSettled(finite.map((animation) => animation.finished));
    });
    const results = await new AxeBuilder({ page }).include("main").analyze();
    expect(results.violations, `trash page axe in ${theme}`).toEqual([]);
    for (const [label, width] of [
      ["1440", 1440],
      ["393", 393],
      ["320", 320],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `no horizontal scroll at ${width}`).toBeLessThanOrEqual(0);
      await shot(page, `trash-${label}-${theme}`);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });

  await row.getByRole("button", { name: "Restore", exact: true }).click();
  const restore = page.getByRole("dialog", { name: `Restore “${name}”?`, exact: true });
  await expect(restore).toContainText(
    "This brings back the project, with everything deleted along with it.",
  );
  await shot(page, "restore-dialog");
  await restore.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(restore).toBeHidden();
  await expect(row).toHaveCount(0);
  await page.goto(path);
  await expect(page.locator(".project-editor")).toBeVisible();

  await moveToTrash(page, name);
  await page.goto("/admin/trash");
  await row.getByRole("button", { name: `More actions for ${name}`, exact: true }).click();
  await page.getByRole("menuitem", { name: "Delete forever…", exact: true }).click();
  const purge = page.getByRole("dialog", { name: "Delete forever?", exact: true });
  const confirm = purge.getByRole("button", { name: "Delete forever", exact: true });
  await expect(confirm).toBeDisabled();
  await purge.getByRole("textbox", { name: "Type the exact name to confirm" }).fill(name);
  await shot(page, "purge-dialog");
  await confirm.click();
  await expect(purge).toBeHidden();
  await expect(row).toHaveCount(0);
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "Page not found", exact: true })).toBeVisible();
});

test("empty Trash asks for EMPTY and leaves the empty state", async ({ page }) => {
  test.setTimeout(120_000);
  expect(await adminLogin(page)).toBe(true);
  const name = `Trash empty project ${randomUUID().slice(0, 8)}`;
  await createProject(page, name);
  await moveToTrash(page, name);
  await page.goto("/admin/trash");
  await page.getByRole("button", { name: "Empty Trash", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Empty Trash?", exact: true });
  const confirm = dialog.getByRole("button", { name: "Empty Trash", exact: true });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("textbox", { name: "Type EMPTY to confirm" }).fill("EMPTY");
  await confirm.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Trash is empty", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Trash", exact: true }).first()).toBeVisible();
  await shot(page, "trash-empty");
});
