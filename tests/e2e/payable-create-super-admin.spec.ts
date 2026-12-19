import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { adminLogin } from "./helpers/admin-login.mjs";

async function openNewPayable(page: Page) {
  await adminLogin(page);
  await page.goto("/admin/payments");
  await page.getByRole("link", { name: "New payable" }).click();
  await expect(page).toHaveURL(/\/admin\/payments\/new$/);
  return page.locator("form.pay-editor");
}

test("Scenario: a super admin saves and reopens a minimal unassigned payable", async ({ page }) => {
  const editor = await openNewPayable(page);
  const slug = `parity-${randomUUID()}`;
  const title = `Payable ${slug}`;
  await editor.getByRole("textbox", { name: "Title", exact: true }).fill(title);
  await editor.getByRole("textbox", { name: "Payment web address" }).fill(slug);
  await expect(editor.getByLabel("Academic term for clearance")).toHaveValue("");
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/admin/payments") && response.request().method() === "POST",
  );
  await editor.getByRole("button", { name: "Save draft" }).click();
  const response = await saved;
  expect(response.ok(), await response.text()).toBe(true);
  const { payable } = await response.json();
  expect(payable.termId ?? null).toBeNull();
  await expect(page).toHaveURL(`/admin/payments/${payable.id}`);
  await page.goto("/admin/payments");
  const payableLink = page.getByRole("link", { name: `Open ${title}` });
  await expect(payableLink).toBeVisible();
  await payableLink.click();
  await expect(page).toHaveURL(`/admin/payments/${payable.id}`);
});

test("Scenario: missing required details have a visible, focused error", async ({ page }) => {
  const editor = await openNewPayable(page);
  await editor.getByRole("button", { name: "Save draft" }).click();
  const error = editor.getByRole("alert");
  await expect(error).toHaveText(/Title.*fill out this field/i);
  await expect(error).toBeVisible();
  await expect(error).toBeFocused();
});

test("Scenario: a changed clearance term must be confirmed next to the term", async ({ page }) => {
  const editor = await openNewPayable(page);
  await editor
    .getByRole("textbox", { name: "Title", exact: true })
    .fill("Synthetic associated payable");
  await editor
    .getByRole("textbox", { name: "Payment web address" })
    .fill(`parity-term-${randomUUID()}`);
  const term = editor.getByLabel("Academic term for clearance");
  const selected = await term.locator("option").nth(1).getAttribute("value");
  expect(selected).toBeTruthy();
  await term.selectOption(selected!);
  const section = editor.locator("#pay-clearance");
  const confirmation = section.getByRole("checkbox", { name: /I confirm/ });
  await expect(confirmation).toBeVisible();
  await editor.getByRole("button", { name: "Save draft" }).click();
  const error = section.getByRole("alert");
  await expect(error).toHaveText("Confirm the clearance term association before saving.");
  await expect(error).toBeVisible();
  await expect(error).toBeFocused();
  await expect(confirmation).toHaveAttribute("aria-invalid", "true");
  await confirmation.check();
  await expect(error).toHaveCount(0);
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(/\/admin\/payments\/[0-9a-f-]{36}$/);
  const detailUrl = page.url();
  await page.getByRole("link", { name: "Edit payable" }).click();
  await expect(term).toHaveValue(selected!);
  await term.selectOption("");
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect(error).toBeFocused();
  await expect(confirmation).toHaveAttribute("aria-invalid", "true");
  await confirmation.check();
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(detailUrl);
});

test("Scenario: the Save button stays pending until a specific rejection is shown", async ({
  page,
}) => {
  const editor = await openNewPayable(page);
  await editor
    .getByRole("textbox", { name: "Title", exact: true })
    .fill("Synthetic rejected payable");
  await editor.getByRole("textbox", { name: "Payment web address" }).fill("org-shirt");
  const handled = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.route("**/api/admin/payments", async (route) => {
    handled.resolve();
    await release.promise;
    await route.continue();
  });
  const save = editor.getByRole("button", { name: "Save draft" });
  try {
    await save.click();
    await handled.promise;
    await expect(save).toBeDisabled();
    await expect(save).toHaveAttribute("aria-busy", "true");
    await expect(editor.getByText("Saving…", { exact: true })).toBeVisible();
  } finally {
    release.resolve();
  }
  const error = editor.getByRole("alert");
  await expect(error).toHaveText("That slug is already in use.");
  await expect(error).toBeVisible();
  await expect(error).toBeFocused();
  await expect(save).toBeEnabled();
  await expect(editor.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(
    "Synthetic rejected payable",
  );
});

test("Scenario: an unexpected save response has a visible, focused error", async ({ page }) => {
  const editor = await openNewPayable(page);
  await editor.getByRole("textbox", { name: "Title", exact: true }).fill("Synthetic payable");
  await editor.getByRole("textbox", { name: "Payment web address" }).fill("unconfirmed-payable");
  await page.route("**/api/admin/payments", (route) =>
    route.fulfill({ status: 502, contentType: "text/html", body: "<h1>Bad gateway</h1>" }),
  );
  const save = editor.getByRole("button", { name: "Save draft" });
  await save.click();
  const error = editor.getByRole("alert");
  await expect(error).toHaveText(/unexpected response \(HTTP 502\)/);
  await expect(error).toBeVisible();
  await expect(error).toBeFocused();
  await expect(save).toBeEnabled();
  await expect(page).toHaveURL(/\/admin\/payments\/new$/);
});
