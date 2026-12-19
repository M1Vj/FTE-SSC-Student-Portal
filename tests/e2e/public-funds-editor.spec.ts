import { expect, test } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

test("edits the public funds, shows the note, and restores automatic Spent at 393px", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await adminLogin(page);
  await page.goto("/admin/settings?tab=homepage");
  await page.getByRole("radio", { name: "Show full amounts" }).check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved in test mode", { exact: true })).toBeVisible();

  const publicPage = await browser.newPage({ viewport: { width: 393, height: 800 } });
  try {
    await page.goto("/admin/finances");
    const panel = page.getByRole("region", { name: "Public funds" });
    await panel.getByRole("button", { name: "Edit public funds" }).click();
    const opening = panel.getByLabel("Opening funds");
    const inflow = panel.getByLabel("Published inflow");
    const budget = panel.getByLabel("Semestral Budget");
    const mode = panel.getByRole("combobox", { name: "Spent mode" });
    const preview = panel.getByLabel("Available balance preview");
    const save = panel.getByRole("button", { name: "Save public funds" });
    const preset = {
      opening: await opening.inputValue(),
      inflow: await inflow.inputValue(),
      budget: await budget.inputValue(),
    };
    const automatic = await panel.locator(".fin-public-funds__fields strong").innerText();
    await opening.fill("125000");
    await inflow.fill("20000");
    await budget.fill("17000");
    await mode.selectOption("manual");
    const spentAmount = panel.locator('input[name="spentOverrideCents"]');
    await spentAmount.fill("150000");
    await expect(preview).toHaveText("-₱22,000.00");
    await expect(save).toBeDisabled();
    await spentAmount.fill("105000");
    await expect(preview).toHaveText("₱23,000.00");
    await save.click();
    await expect(panel.getByText("Enter a public note", { exact: false })).toBeVisible();
    const note = "Includes reconciled late posting.";
    await panel.getByLabel("Public note").fill(note);
    await save.click();
    await expect(panel.getByText("Public funds saved.")).toBeVisible();
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 393);

    await publicPage.goto("http://localhost:3002/#funds");
    const funds = publicPage.locator("#funds");
    await expect(funds.locator(".balance-figure")).toContainText("23,000.00");
    await funds.getByRole("button", { name: /How the balance works/ }).click();
    await expect(funds.locator(".math-box.opening")).toContainText("125,000.00");
    await expect(funds.locator(".math-box.inflow")).toContainText("20,000.00");
    await expect(funds.locator(".math-box.committed")).toContainText("17,000.00");
    await expect(funds.locator(".math-box.spent")).toContainText("105,000.00");
    await expect(funds.locator(".math-box.spent")).toContainText(note);

    await mode.selectOption("automatic");
    const adjustedBalance = await preview.innerText();
    await save.click();
    await expect(panel.getByText("Public funds saved.")).toBeVisible();
    await publicPage.reload();
    await expect(funds.locator(".balance-figure")).toContainText(adjustedBalance.replace("₱", ""));
    await funds.getByRole("button", { name: /How the balance works/ }).click();
    await expect(funds.locator(".math-box.spent")).toContainText(automatic.replace("₱", ""));
    await expect(funds.getByText(note)).toHaveCount(0);

    await opening.fill(preset.opening);
    await inflow.fill(preset.inflow);
    await budget.fill(preset.budget);
    await save.click();
    await expect(panel.getByText("Public funds saved.")).toBeVisible();
  } finally {
    await publicPage.close();
  }
});

test.use({ viewport: { width: 393, height: 800 } });

test("lets an officer keep public-funds edits when a save cannot be confirmed", async ({
  page,
  baseURL,
}) => {
  if (!baseURL || !["127.0.0.1", "localhost"].includes(new URL(baseURL).hostname)) {
    throw new Error("Public funds recovery requires the local browser fixture");
  }
  await adminLogin(page);
  await page.goto("/admin/finances");

  const panel = page.getByRole("region", { name: "Public funds" });
  await panel.getByRole("button", { name: "Edit public funds" }).click();
  const field = panel.getByLabel("Published inflow");
  const save = panel.getByRole("button", { name: "Save public funds" });
  const reload = panel.getByRole("button", { name: "Reload Finances" });
  const dialog = page.getByRole("dialog", { name: "Reload and discard your edits?" });
  const keep = dialog.getByRole("button", { name: "Keep my edits", exact: true });
  const original = await field.inputValue();
  const fictionalEdit = original === "987654" ? "987655" : "987654";
  let intercepted = 0;
  await page.route("**/admin/finances", async (route) => {
    const request = route.request();
    if (request.method() === "POST" && request.headers()["next-action"]) {
      intercepted++;
      await route.abort("failed");
      return;
    }
    await route.continue();
  });

  await field.fill(fictionalEdit);
  await save.click();
  await expect(panel.getByRole("alert")).toContainText("could not be confirmed");
  await expect(save).toBeDisabled();
  await reload.click();
  await expect(dialog).toBeVisible();
  await expect(keep).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(reload).toBeFocused();
  await expect(field).toHaveValue(fictionalEdit);
  await expect(save).toBeDisabled();
  await field.press("Enter");
  expect(intercepted).toBe(1);

  await reload.click();
  const discard = dialog.getByRole("button", { name: "Reload and discard changes" });
  await Promise.all([page.waitForEvent("load"), discard.click()]);
  await panel.getByRole("button", { name: "Edit public funds" }).click();
  await expect(field).toHaveValue(original);
  expect(intercepted).toBe(1);
});
