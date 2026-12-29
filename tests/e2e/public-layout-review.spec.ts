import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { CURRENT_PUBLICATION } from "../../src/domain/public-board-fixture";

for (const width of [320, 393, 768, 1280, 1440]) {
  test(`public sections fit and remain interactive at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/?term=ay-2026-2027-first-semester");
    await expect(page.locator("header .term-selector")).toBeVisible();
    await expect(page.locator("#projectRail")).toBeVisible();
    if (width === 320 || width === 1440) {
      const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(audit.violations).toEqual([]);
    }

    for (const section of [
      ".council-opening",
      "#projects",
      "#funds",
      "#documents",
      "#officers",
      ".public-footer",
    ]) {
      const target = page.locator(section);
      await target.scrollIntoViewIfNeeded();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
        .toBe(true);
      await expect(target).toBeVisible();
      const image = testInfo.outputPath(`${width}-${section.replace(/[.#]/g, "")}.png`);
      await target.screenshot({
        path: image,
        animations: "disabled",
        style: "header.public-site-header, .public-feedback-trigger { visibility: hidden; }",
      });
      await testInfo.attach(`${width}px ${section}`, { path: image, contentType: "image/png" });
    }

    await page.locator('[data-funds-category="Student support"]').click();
    await expect(page.locator('[data-funds-category="Student support"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator('.bar .seg[data-category="Student support"]')).toBeVisible();
    await expect(page.locator("#funds")).not.toHaveAttribute(
      "data-funds-category-journey",
      "active",
    );
    await page.getByRole("button", { name: /All spending \(\d+\)/u }).click();
    const explorer = page.getByRole("dialog", { name: "Spending explorer" });
    const categoryFilter = explorer.getByRole("combobox", { name: "Filter spending by category" });
    await expect(categoryFilter).toHaveValue("all");
    await expect(explorer.locator("[data-funds-transaction]")).toHaveCount(
      CURRENT_PUBLICATION.expenses.length,
    );
    await categoryFilter.selectOption("Student support");
    const studentSupportCount = CURRENT_PUBLICATION.expenses.filter(
      (expense) => expense.category === "Student support",
    ).length;
    await expect(explorer.locator("[data-funds-transactions-count]")).toContainText(
      `${studentSupportCount} of ${studentSupportCount}`,
    );
    await expect(explorer.locator("[data-funds-transaction]")).toHaveCount(studentSupportCount);
    await explorer.getByRole("button", { name: "Close" }).click();
    await expect(explorer).toBeHidden();
    const trainingArc = page.getByRole("button", { name: /Show Training receipts/ });
    await trainingArc.focus();
    await trainingArc.press("Enter");
    await expect(page.locator('[data-funds-category="Training"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator("#funds")).not.toHaveAttribute(
      "data-funds-category-journey",
      "active",
    );
    await page.getByRole("button", { name: /All spending \(\d+\)/u }).click();
    await expect(categoryFilter).toHaveValue("all");
    await expect(explorer.locator("[data-funds-transaction]")).toHaveCount(
      CURRENT_PUBLICATION.expenses.length,
    );
    await categoryFilter.selectOption("Training");
    const trainingCount = CURRENT_PUBLICATION.expenses.filter(
      (expense) => expense.category === "Training",
    ).length;
    await expect(explorer.locator("[data-funds-transactions-count]")).toContainText(
      `${trainingCount} of ${trainingCount}`,
    );
    await expect(explorer.locator("[data-funds-transaction]")).toHaveCount(trainingCount);
    await explorer.getByRole("button", { name: "Close" }).click();
    await expect(explorer).toBeHidden();
    await page.getByRole("checkbox", { name: /Scroll to documents and back/ }).check();
    await page.locator('[data-funds-category="Student support"]').click();
    await expect(page.locator("#funds")).toHaveAttribute("data-funds-category-journey", "active");
    await expect(page.locator("#documents .record-row.linked")).not.toHaveCount(0);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(page.locator("#funds")).not.toHaveAttribute(
      "data-funds-category-journey",
      "active",
    );
    await page.getByRole("button", { name: /All spending \(\d+\)/u }).click();
    await expect(page.getByRole("dialog", { name: "Spending explorer" })).toBeVisible();
    await page.locator('[data-funds-transaction="OR-2026-040"] a').click();
    const receipt = page.locator('[data-document-id="OR-2026-040"]');
    await expect(receipt).toHaveClass(/public-document-flash/);
    await expect(receipt).toBeFocused();
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (value: string) => {
            document.body.dataset.copiedDocument = value;
          },
        },
      });
    });
    // Sharing lives in the document's own viewer (P9), reachable from the row.
    await receipt.getByRole("button", { name: /View document for/ }).click();
    const viewer = page.getByRole("dialog", { name: /metadata/u });
    await expect(viewer).toBeVisible();
    await viewer.getByRole("button", { name: "Copy link" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Document link copied." }),
    ).toBeVisible();
    await expect(page.locator("body")).toHaveAttribute(
      "data-copied-document",
      /#receipts-OR-2026-040$/,
    );
    await expect(page.locator(".public-documents-context")).toHaveCount(0);
    await viewer.getByRole("button", { name: "Close document preview", exact: true }).click();
    const clearSelection = page.getByRole("button", {
      name: "Clear selection (1 document)",
      exact: true,
    });
    await expect(clearSelection).toBeVisible();
    await expect(page).toHaveURL(/#records$/);
    await expect(
      page.locator('[data-document-id="OR-2026-040"][data-selected="true"]'),
    ).toHaveCount(1);
    await clearSelection.click();
    await expect(receipt).not.toHaveAttribute("data-selected", "true");
    await page.reload();
    await expect(page.locator("#public-documents-scope")).toHaveValue("all");
    await expect(page.locator('[data-selected="true"]')).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      .toBe(true);
  });
}

test("missing document links arrive at a visible recovery state", async ({ page }) => {
  await page.goto("/?term=ay-2026-2027-first-semester#finance-unpublished-document");
  const unavailable = page.locator("#document-unavailable");
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.id ?? "none"), { timeout: 8000 })
    .toBe("document-unavailable");
  await expect(unavailable).toBeFocused();
  await expect(unavailable).toBeInViewport();
  await expect(unavailable).toHaveText("This document is not available for this semester.");
  await expect(page.locator("#public-documents-scope")).toHaveValue("financial-records");
});
