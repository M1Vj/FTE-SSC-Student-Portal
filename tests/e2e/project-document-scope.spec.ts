import { expect, test } from "@playwright/test";

for (const width of [1280, 393]) {
  test(`Projects navigation preserves document filters at ${width}px (#99)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/?term=ay-2026-2027-first-semester#documents");
    const scope = page.locator("#public-documents-scope");
    await expect(scope).toHaveValue("all");
    const header = page.locator("header.public-site-header:not(.public-navigation-fallback)");
    const navigate = async (name: string) => {
      if (width < 600) await header.locator(".public-menu-trigger").click();
      await header.getByRole("link", { name, exact: true }).filter({ visible: true }).click();
    };
    for (const selected of ["all", "reports", "projects"]) {
      await scope.selectOption(selected);
      if (selected === "projects") await expect(page).toHaveURL(/#document-scope-projects$/);
      await navigate("Projects");
      await expect(page).toHaveURL(/#projects$/);
      await expect(scope).toHaveValue(selected);
      await navigate("Documents");
      await expect(page).toHaveURL(/#documents$/);
      await expect(scope).toHaveValue(selected);
    }
    // Scope selection deliberately replaces history. Use actual fragment visits
    // to exercise Back/Forward between distinct document-filter destinations.
    await page.goto("/?term=ay-2026-2027-first-semester#records");
    await expect(scope).toHaveValue("all");
    await page.goto("/?term=ay-2026-2027-first-semester#document-scope-projects");
    await expect(scope).toHaveValue("projects");
    await page.goBack();
    await expect(scope).toHaveValue("all");
    await page.goForward();
    await expect(scope).toHaveValue("projects");
    // Reload-to-top remains the site's existing contract.
    await page.reload();
    await expect(scope).toHaveValue("all");
  });
}
