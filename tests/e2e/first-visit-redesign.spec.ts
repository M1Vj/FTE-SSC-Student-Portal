import { expect, test, type Page } from "@playwright/test";

const currentTerm = "ay-2026-2027-first-semester";
const historicalTerm = "ay-2025-2026-second-semester";

function documentsSection(page: Page) {
  return page.locator("#documents");
}

async function selectTerm(page: Page, termName: string) {
  const header = page.locator("header.public-site-header:not(.public-navigation-fallback)");
  await header
    .locator(".term-selector")
    .getByRole("button", { name: /semester/i })
    .click();
  const option = page
    .getByRole("listbox", { name: /semester/i })
    .getByRole("option")
    .filter({ hasText: termName });
  await expect(option).toHaveCount(1);
  await option.click();
}

test.describe("first-visit public redesign", () => {
  test("opens with the current term's event story and direct tasks", async ({ page }) => {
    await page.goto(`/?term=${currentTerm}`);

    await expect(page.locator("[data-overview-financial-pulse]")).toHaveCount(0);
    await expect(page.locator("[data-event-hero]")).toBeVisible();
    await expect(page.locator(".event-hero-story")).toHaveAttribute(
      "href",
      `/events/future-teachers-learning-day?term=${currentTerm}`,
    );

    const navigation = page.getByRole("navigation", { name: "Public", exact: true });
    await expect(navigation.getByRole("link", { name: "Finance", exact: true })).toHaveAttribute(
      "href",
      `/?term=${currentTerm}#funds`,
    );
    await expect(navigation.getByRole("link", { name: "Documents", exact: true })).toHaveAttribute(
      "href",
      `/?term=${currentTerm}#documents`,
    );
    await expect(page.locator("#evidence")).toHaveCount(0);
  });

  test("legacy document hashes resolve to the documents library and preserve exact rows", async ({
    page,
  }) => {
    await page.goto(`/?term=${currentTerm}#records`);
    await expect(documentsSection(page)).toBeVisible();
    await expect(page.locator("#public-documents-scope")).toHaveValue("all");

    await page.goto(`/?term=${currentTerm}#reports`);
    await expect(documentsSection(page)).toBeVisible();
    await expect(page.locator("#public-documents-scope")).toHaveValue("reports");

    await page.goto(`/?term=${currentTerm}#reports-TR-2026-27`);
    await expect(documentsSection(page)).toBeVisible();
    await expect(page.locator("#public-documents-scope")).toHaveValue("all");
    await expect(page.locator("#reports-TR-2026-27")).toBeVisible();
    await expect(page.locator("#reports-TR-2026-27")).toContainText(
      "Transparency Report AY 2026–2027",
    );
  });

  test("term changes clear document search and preserve the explicit finance route", async ({
    page,
  }) => {
    await page.goto(`/?term=${currentTerm}#documents`);
    const documents = documentsSection(page);
    const search = documents.getByRole("searchbox", { name: "Search documents" });
    const scope = documents.getByRole("combobox", { name: "Filter documents" });
    await scope.selectOption("financial-records");

    await search.fill("OR-2026-040");
    await expect(documents.locator("[data-public-document]:visible")).toHaveCount(1);
    await expect(scope).toHaveValue("financial-records");

    await selectTerm(page, "Second Semester");
    await expect(page).toHaveURL(new RegExp(`term=${historicalTerm}#finance$`));
    await expect(search).toHaveValue("");
    await expect(scope).toHaveValue("financial-records");
    await expect(
      documents.locator("[data-public-document]:visible").filter({ hasText: "OR-2026-040" }),
    ).toHaveCount(0);
  });

  test("spending receipt clears filters and stays selected until cleared", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/?term=${currentTerm}#funds`);
    const funds = page.locator("#funds");
    const category = funds.locator('.funds-category-option[data-funds-category="Student support"]');
    await category.click();
    await expect(category).toHaveAttribute("aria-pressed", "true");

    await funds.getByRole("button", { name: /All spending \(\d+\)/u }).click();
    const dialog = page.getByRole("dialog", { name: "Spending explorer" });
    await expect(dialog).toBeVisible();
    const transactions = dialog.locator("[data-funds-transaction]");
    await expect(transactions).not.toHaveCount(0);
    const receipt = dialog.locator('[data-funds-transaction="OR-2026-040"]');
    await expect(receipt).toBeVisible();
    const receiptLink = receipt.getByRole("link", { name: /View document/ });
    await expect(receiptLink).toHaveAttribute("href", "#receipts-OR-2026-040");
    await receiptLink.click();

    await expect(page).toHaveURL(/#records$/);
    const documents = documentsSection(page);
    await expect(documents.getByRole("combobox", { name: "Filter documents" })).toHaveValue("all");
    await expect(documents.getByText("Selected:")).toHaveCount(0);
    const selectedReceipt = documents.locator(
      '#receipts-OR-2026-040[data-document-reference="receipt"]',
    );
    await expect(selectedReceipt).toBeVisible();
    await expect(selectedReceipt).toHaveAttribute("data-selected", "true");
    await expect(selectedReceipt).toHaveClass(/public-document-flash/);
    await expect(selectedReceipt).toBeFocused();
    await expect(page).toHaveURL(/#records$/);
    await documents
      .getByRole("button", { name: "Clear selection (1 document)", exact: true })
      .click();
    await expect(selectedReceipt).not.toHaveAttribute("data-selected", "true");
  });

  test("metadata preview unmounts its iframe after closing", async ({ page }) => {
    await page.goto(`/?term=${currentTerm}#reports`);
    const documents = documentsSection(page);
    await expect(documents.getByRole("combobox", { name: "Filter documents" })).toHaveValue(
      "reports",
    );
    const trigger = documents
      .locator("#reports-TR-2026-27")
      .getByRole("button", { name: /View document for/ })
      .first();

    await expect(page.locator(".document-viewer-iframe")).toHaveCount(0);
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Report metadata" });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator(".document-viewer-iframe")).toHaveCount(1);

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(page.locator(".document-viewer-iframe")).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test("document scope follows keyboard selection and keeps focus", async ({ page }) => {
    await page.goto(`/?term=${currentTerm}#documents`);
    const documents = documentsSection(page);
    const scope = documents.getByRole("combobox", { name: "Filter documents" });
    await expect(scope).toBeVisible();
    await page.keyboard.press("Tab");
    await scope.focus();
    await scope.press("f");
    await expect(scope).toHaveValue("financial-records");
    await expect(scope).toBeFocused();
    await scope.press("Tab");
    await expect(scope).not.toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(scope).toBeFocused();
    await scope.press("a");
    await expect(scope).toHaveValue("all");
    await expect(scope).toBeFocused();
  });

  test("320px keeps the page within the viewport and puts its purpose before the event photo", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(`/?term=${currentTerm}`);

    const geometry = await page.evaluate(() => {
      const heading = document.querySelector<HTMLElement>("#hero-title");
      const photo = document.querySelector<HTMLElement>(".event-hero-images");
      if (!heading || !photo) return null;
      const rect = (element: HTMLElement) => element.getBoundingClientRect();
      return {
        headingBottom: rect(heading).bottom,
        photoTop: rect(photo).top,
        scrollWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
      };
    });

    expect(geometry).not.toBeNull();
    expect(geometry?.scrollWidth).toBeLessThanOrEqual((geometry?.viewportWidth ?? 0) + 1);
    expect(geometry?.headingBottom).toBeLessThanOrEqual(geometry?.photoTop ?? 0);
    await expect(
      page.getByRole("heading", {
        name: "What your council is working on",
      }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /View event details:/ })).toBeVisible();
    await expect(page.locator(".event-hero-images img").first()).toBeVisible();
  });

  test("unpublished project details stay gated and published stories keep their selected term", async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.goto(`/projects?term=${currentTerm}`);
    const gallery = page.locator('section[aria-labelledby="all-projects-heading"]');
    await expect(gallery).toBeVisible();

    for (const status of ["Ongoing", "Proposed", "Completed"]) {
      const filter = gallery.getByRole("button", { name: new RegExp(status) });
      await expect(filter).toBeVisible();
      await filter.click();
      await expect(filter).toHaveAttribute("aria-pressed", "true");

      const cards = gallery.locator(`.all-projects-card[data-status="${status.toLowerCase()}"]`);
      await expect(cards).not.toHaveCount(0);
      const gated = cards.filter({ has: page.locator(".all-projects-soon") });
      for (let index = 0; index < (await gated.count()); index += 1) {
        await expect(gated.nth(index)).toHaveAttribute("data-details-public", "false");
        await expect(gated.nth(index).getByRole("link")).toHaveCount(0);
        await expect(gated.nth(index).getByText("Story published after completion")).toBeVisible();
      }
      const storyLink = gallery
        .locator(
          `.all-projects-card[data-status="${status.toLowerCase()}"][data-details-public="true"]`,
        )
        .getByRole("link")
        .first();
      if (status !== "Completed") {
        await expect(gated).toHaveCount(await cards.count());
        await expect(storyLink).toHaveCount(0);
        continue;
      }
      await expect(storyLink).toBeVisible();
      const href = await storyLink.getAttribute("href");
      expect(href).toMatch(new RegExp(`^/projects/[^?]+\\?term=${currentTerm}$`));
      const response = await request.get(href ?? "");
      expect(response.status()).toBe(200);
      await page.goto(href ?? "");
      const storyPage = page.locator("[data-project-story-page]");
      await expect(storyPage).toHaveAttribute("data-term", currentTerm);
      const storyStatus = storyPage.locator("[data-story-status], .public-project-story-state");
      await expect(storyStatus).toHaveCount(1);
      await expect(storyStatus).toContainText(status);

      await page.goto(`/projects?term=${currentTerm}`);
      await expect(gallery).toBeVisible();
    }
  });
});
