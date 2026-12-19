import { expect, test, type Page } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

async function saveMode(page: Page, label: string) {
  await page.goto("/admin/settings?tab=homepage");
  const radio = page.getByRole("radio", { name: label, exact: true });
  if (await radio.isChecked()) return;
  await radio.check();
  await expect(
    page.getByRole("tab", { name: "Homepage, unsaved changes", exact: true }),
  ).toHaveAttribute("data-unsaved", "true");
  await page.getByRole("tab", { name: "Footer", exact: true }).click();
  await page.getByRole("tab", { name: "Homepage, unsaved changes", exact: true }).click();
  await expect(radio).toBeChecked();
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.locator(".admin-settings-savebar")).toHaveCount(0);
}

test("default masking removes raw finance and project values from HTML and flight", async ({
  request,
  page,
}) => {
  for (const path of [
    "/",
    "/projects",
    "/projects/project-basa",
    "/publication/ay-2026-2027-first-semester",
  ]) {
    for (const headers of [{}, { RSC: "1" }] as Record<string, string>[]) {
      const response = await request.get(path, { headers });
      expect(response.ok()).toBe(true);
      if (headers.RSC) expect(response.headers()["content-type"]).toContain("text/x-component");
      const body = await response.text();
      expect(body).not.toMatch(
        /135,000|13500000|8,235|823520|7,735|773520|18,320|1832050|budgetPlannedCents":\d/,
      );
    }
  }
  await page.goto("/");
  await expect(page.locator('[data-metric="Starting Balance"]')).toContainText("₱1**,***.**");
  await expect(page.locator('[data-metric="Expenditure"]')).toContainText("₱1**,***.**");
  await expect(page.locator('[data-metric="Semestral Budget"]')).toContainText("₱1*,***.**");
  expect(await page.locator("#funds").innerText()).not.toMatch(
    /\b(?:Source pool|Published spend|Committed)\b/i,
  );
  await expect(page.locator(".balance-figure")).toContainText("₱8,***.**");
  await expect(page.locator(".balance-figure")).not.toHaveAttribute("data-counter");
  await expect(page.locator('.seg[data-category="Student support"]')).toContainText("29.6%");
  await page.getByRole("button", { name: /All spending \(/ }).click();
  await expect(page.locator("#funds-explorer-dialog")).toBeVisible();
  await expect(page.locator(".funds-amount-value").first()).toHaveText(/₱1\*,\*\*\*\.\*\*/);
  const download = page.waitForEvent("download");
  await page
    .locator("#funds-explorer-dialog")
    .getByRole("button", { name: /Download/ })
    .click();
  const file = await (await download).createReadStream();
  let csv = "";
  for await (const chunk of file!) csv += chunk.toString();
  expect(csv).toContain("₱1*,***.**");
  expect(csv).not.toContain("12450.00");
});

test("privacy modes save with the Homepage draft, affect CSV and projects, and leave admin amounts full", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await adminLogin(page);
  try {
    for (const [label, summary, receipt] of [
      ["Hide last three peso digits and centavos", "₱135,***.**", "₱12,***.**"],
      ["Hide all digits", "₱***,***.**", "₱**,***.**"],
      ["Show full amounts", "₱135,000.00", "₱12,450.00"],
    ]) {
      await saveMode(page, label);
      const visitor = await context.newPage();
      await visitor.goto("/");
      await expect(visitor.locator('[data-metric="Starting Balance"]')).toContainText(summary);
      const download = visitor.waitForEvent("download");
      await visitor.getByRole("button", { name: "Download all published expenses as CSV" }).click();
      const stream = await (await download).createReadStream();
      let csv = "";
      for await (const chunk of stream!) csv += chunk.toString();
      expect(csv).toContain(receipt);
      await visitor.goto("/projects/project-basa");
      const amounts = visitor.locator(".public-project-story-hero-facts");
      if (label === "Show full amounts") await expect(amounts).toContainText("₱18,320.50");
      else expect(await amounts.innerText()).not.toContain("18,320.50");
      await visitor.close();
      await page.goto("/admin/finances");
      await expect(page.locator("main")).toContainText("₱");
      expect(await page.locator("main").innerText()).not.toContain("***");
    }
  } finally {
    await saveMode(page, "Keep first digit");
  }
});
