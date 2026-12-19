import { expect, test, type Page } from "@playwright/test";

const currentTerm = "ay-2026-2027-first-semester";
const historicalTerm = "ay-2025-2026-second-semester";

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

async function switchToHistoricalTerm(page: Page) {
  await page.goto(`/?term=${historicalTerm}`);
  await expect(page.locator("#hero")).toHaveAttribute("data-term", historicalTerm);
}

test("term changes reset project filters, spending selection, and document filters", async ({
  page,
}) => {
  await page.goto(`/?term=${currentTerm}`);

  const projects = page.locator("#projects");
  const ongoing = projects.getByRole("button", { name: "Ongoing", exact: true });
  await ongoing.click();
  await expect(ongoing).toHaveAttribute("aria-pressed", "true");

  const funds = page.locator("#funds");
  const support = funds.locator('.funds-category-option[data-funds-category="Student support"]');
  await support.click();
  await expect(support).toHaveAttribute("aria-pressed", "true");

  const scope = page.locator("#public-documents-scope");
  await scope.selectOption("reports");
  await expect(scope).toHaveValue("reports");

  await switchToHistoricalTerm(page);

  await expect(
    page.locator("#projects").getByRole("button", { name: "All", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.locator('#funds .funds-category-option[data-funds-category="all"]'),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#public-documents-scope")).toHaveValue("all");
  await expect(page.locator(".public-document-viewer-dialog[open]")).toHaveCount(0);
});
