import { expect, test } from "@playwright/test";

// The filterable gallery grid was intentionally replaced by the projects
// carousel; these specs target carousel markup (test-only change, no
// production markup restored).

test("search intersects status and clearing search restores the preview", async ({ page }) => {
  await page.goto("/?term=ay-2026-2027-first-semester#projects");
  await expect(page.locator("header.public-site-header")).toHaveAttribute(
    "data-public-shell-ready",
    "true",
  );
  const showcase = page.locator(".project-showcase");
  const liveCards = showcase.locator(".project-showcase-card:not([aria-hidden])");
  const rawTitle = await liveCards.first().locator(".card-title").textContent();
  const title = (rawTitle ?? "").replace(/↗/gu, "").trim();
  expect(title).not.toBe("");
  const status = await liveCards.first().getAttribute("data-status");
  const search = showcase.getByRole("searchbox", { name: "Search projects" });

  await search.fill(`  ${title.toUpperCase()}  `);
  await expect(liveCards).toHaveCount(1);
  await expect(liveCards.first().locator(".card-title")).toContainText(title);

  const current = (status ?? "").toLowerCase();
  const other =
    ["completed", "ongoing", "proposed"].find((value) => value !== current) ?? "ongoing";
  await showcase.locator(`button[data-filter="${other}"]`).click();
  await expect(showcase.getByText("No matching projects.")).toBeVisible();

  await search.fill("");
  await expect(showcase.getByText("No matching projects.")).toBeHidden();
  await expect(liveCards.first()).toHaveAttribute("data-status", other);
  await expect(showcase.locator("span[aria-live='polite']").first()).toHaveText(
    /Project \d+ of \d+/u,
  );

  await showcase.locator('button[data-filter="all"]').click();
  await expect(liveCards.first().locator(".card-title")).toContainText(title);
  await expect(liveCards.first()).toHaveAttribute("data-status", status ?? "");
  await expect(showcase.locator("span[aria-live='polite']").first()).toHaveText(
    /Project \d+ of \d+/u,
  );
});

test("project cards stay within the showcase at narrow and wide widths", async ({ page }) => {
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/#projects");
    const showcase = page.locator(".project-showcase");
    const rail = showcase.locator(".project-showcase-rail");
    await expect(rail).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, `page overflows horizontally at ${width}px`).toBeLessThanOrEqual(1);
    await expect(
      showcase.locator(".project-showcase-card:not([aria-hidden])").first().locator(".card-title"),
    ).toBeVisible();
  }
});
