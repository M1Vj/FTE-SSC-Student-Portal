import { expect, test, type Locator, type Page } from "@playwright/test";

const currentTerm = "ay-2026-2027-first-semester";
const historicalTerm = "ay-2025-2026-second-semester";
const currentProjectCounts = { All: 8, Completed: 3, Ongoing: 3, Proposed: 2 } as const;

function filterButton(gallery: Locator, status: string): Locator {
  return gallery
    .locator(".project-showcase-filters")
    .getByRole("button", { name: new RegExp(`^${status} projects \\([0-9]+\\)$`) });
}

async function switchToHistoricalTerm(page: Page) {
  const header = page.locator("header.public-site-header:not(.public-navigation-fallback)");
  await header
    .locator(".term-selector")
    .getByRole("button", { name: /semester/i })
    .click();
  const historicalOption = page
    .getByRole("listbox", { name: /^Semester$/i })
    .getByRole("option", { name: /Second Semester/ });
  await expect(historicalOption).toHaveCount(1);
  await historicalOption.click();
  await expect(page).toHaveURL(new RegExp(`term=${historicalTerm}#projects$`));
}

test.describe("project gallery contracts", () => {
  test("status filters expose every project and keep story links term-aware", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.goto(`/projects?term=${currentTerm}`);

    const gallery = page.locator('section[aria-labelledby="all-projects-heading"]');
    const filters = gallery.locator(".project-showcase-filters");
    await expect(filters).toHaveAttribute("role", "group");

    for (const status of Object.keys(currentProjectCounts) as Array<
      keyof typeof currentProjectCounts
    >) {
      const button = filterButton(gallery, status);
      await expect(button).toHaveCount(1);
      await expect(button).toHaveAccessibleName(
        `${status} projects (${currentProjectCounts[status]})`,
      );

      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
      const visibleCards = gallery.locator(".all-projects-card");
      await expect(visibleCards.first()).toBeVisible();
      if (status !== "All") {
        await expect(visibleCards).toHaveCount(currentProjectCounts[status]);
        expect(
          await visibleCards.evaluateAll(
            (cards, expectedStatus) =>
              cards.every((card) => card.getAttribute("data-status") === expectedStatus),
            status.toLowerCase(),
          ),
        ).toBe(true);
      } else {
        await expect(visibleCards).toHaveCount(currentProjectCounts[status]);
      }

      const story = visibleCards.locator("a.all-projects-link").first();
      if (await story.count()) {
        await expect(story).toHaveAttribute(
          "href",
          new RegExp(`^/projects/[^?]+\\?term=${currentTerm}$`),
        );
      }
    }
  });

  test("phone filters expose every project and preserve control focus", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 852 });
    await page.goto(`/projects?term=${currentTerm}`);

    const gallery = page.locator('section[aria-labelledby="all-projects-heading"]');
    const allButton = filterButton(gallery, "All");
    await allButton.click();
    await expect(allButton).toHaveAccessibleName("All projects (8)");
    const total = currentProjectCounts.All;
    const cards = gallery.locator(".all-projects-card");
    await expect(cards).toHaveCount(total);
    await expect(allButton).toBeFocused();
    const ongoing = filterButton(gallery, "Ongoing");
    await ongoing.click();
    await expect(cards).toHaveCount(currentProjectCounts.Ongoing);
    await expect(ongoing).toBeFocused();
    await allButton.click();
    await expect(cards).toHaveCount(total);
    await expect(allButton).toBeFocused();
  });

  test("changing terms resets gallery filter and visible count", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.goto(`/?term=${currentTerm}#projects`);
    const gallery = page.locator("#projects");
    const ongoing = gallery.getByRole("button", { name: "Ongoing", exact: true });
    await ongoing.click();
    await expect(ongoing).toHaveAttribute("aria-pressed", "true");
    await gallery.getByRole("button", { name: "All", exact: true }).click();
    await gallery.getByRole("searchbox", { name: "Search projects" }).fill("Basa");
    await expect(gallery.locator(".project-showcase-card:not([aria-hidden])")).toHaveCount(1);

    await switchToHistoricalTerm(page);

    const historicalGallery = page.locator("#projects");
    await expect(historicalGallery).toHaveAttribute("data-term", historicalTerm);
    await expect(
      historicalGallery.getByRole("button", { name: "All", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      historicalGallery.getByRole("button", { name: "Ongoing", exact: true }),
    ).toHaveAttribute("aria-pressed", "false");
    await expect(historicalGallery.getByRole("searchbox", { name: "Search projects" })).toHaveValue(
      "",
    );
    await expect(
      historicalGallery.locator(".project-showcase-card:not([aria-hidden])"),
    ).toHaveCount(3);
  });
});
