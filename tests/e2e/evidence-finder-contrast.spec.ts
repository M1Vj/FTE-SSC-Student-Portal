import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const currentTerm = "ay-2026-2027-first-semester";

test.describe("public gallery and spending contrast", () => {
  test("keeps primary gallery actions and spending categories discoverable", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`/projects?term=${currentTerm}`, { waitUntil: "networkidle" });

    const gallery = page.locator('section[aria-labelledby="all-projects-heading"]');
    const filters = gallery.getByRole("group", { name: "Filter projects by status" });
    const filterButtons = filters.getByRole("button");
    await expect(filterButtons).toHaveCount(4);
    await expect(filters.getByRole("button", { name: /^All projects/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    const completed = filters.getByRole("button", { name: /^Completed projects/ });
    await completed.click();
    await expect(completed).toHaveAttribute("aria-pressed", "true");
    await expect(filters.getByRole("button", { name: /^All projects/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(gallery.locator('.all-projects-card[data-status="completed"]')).toHaveCount(3);
    await expect(gallery.locator(".all-projects-card").first()).toBeVisible();
    await filters.getByRole("button", { name: /^All projects/ }).click();
    await expect(gallery.locator(".all-projects-card")).toHaveCount(8);
    await expect(
      gallery.getByRole("link", { name: /Read the project story/ }).first(),
    ).toBeVisible();

    const projectsContrast = await new AxeBuilder({ page })
      .include('section[aria-labelledby="all-projects-heading"]')
      .withRules(["color-contrast"])
      .analyze();
    expect(projectsContrast.violations).toEqual([]);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/?term=${currentTerm}#funds`);
    await page.locator("#funds").scrollIntoViewIfNeeded();
    const categories = page.locator(
      '#funds .funds-category-option[data-funds-category]:not([data-funds-category="all"])',
    );
    await expect(
      page.locator('#funds .funds-category-option[data-funds-category="all"]'),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(categories.first()).toHaveAttribute("aria-pressed", "false");
    expect(await categories.count()).toBeGreaterThan(2);

    const bars = page.locator("#funds .bar .seg");
    expect(await bars.count()).toBe(await categories.count());
    await categories.nth(1).click();
    await expect(categories.nth(1)).toHaveAttribute("aria-pressed", "true");
    await expect(categories.first()).toHaveAttribute("aria-pressed", "false");
    await categories.nth(2).hover();
    await expect(categories.nth(1)).toHaveAttribute("aria-pressed", "true");
    await expect(categories.nth(2)).toHaveAttribute("aria-pressed", "false");
    await categories.nth(2).focus();
    await categories.nth(2).press("Enter");
    await expect(categories.nth(2)).toHaveAttribute("aria-pressed", "true");

    const fundsContrast = await new AxeBuilder({ page })
      .include("#funds")
      .withRules(["color-contrast"])
      .analyze();
    expect(fundsContrast.violations).toEqual([]);
  });
});
