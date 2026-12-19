import { expect, test } from "@playwright/test";

const historical = "ay-2025-2026-second-semester";

test("historical query URLs retain their term across public pages", async ({ page }) => {
  for (const path of ["/", "/projects", "/events", "/privacy", "/terms", "/contact"]) {
    await page.goto(`${path}?term=${historical}`);
    await expect(page).toHaveURL(new RegExp(`\\?term=${historical}$`));
    await expect(page.locator(".term-selector-trigger")).toContainText("2025–26");
    if (["/privacy", "/terms", "/contact"].includes(path)) {
      await expect(page.getByRole("link", { name: "← Student Portal" })).toHaveAttribute(
        "href",
        `/?term=${historical}`,
      );
    }
  }
});

test("unknown public terms and story slugs return HTTP 404", async ({ request }) => {
  for (const path of [
    "/?term=not-published",
    "/projects?term=not-published",
    "/events?term=not-published",
    "/privacy?term=not-published",
    "/?term=..",
    "/?term=__multiple",
    "/projects/no-such-project?term=" + historical,
    "/events/no-such-event?term=" + historical,
  ]) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
});

test("duplicate selections keep the current publication and notice", async ({ page }) => {
  await page.goto(`/?term=${historical}&term=ay-2026-2027-first-semester`);
  await expect(page.locator("#hero")).toHaveAttribute("data-term", "ay-2026-2027-first-semester");
  await expect(
    page.getByRole("status").filter({ hasText: "Multiple publication selections" }),
  ).toBeVisible();
});
