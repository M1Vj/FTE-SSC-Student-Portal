import { expect, test } from "@playwright/test";

test("spending action keeps its target size, focus ring and reduced-motion feedback", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?term=ay-2026-2027-first-semester#funds");
  const action = page.getByRole("button", { name: "All spending (13)", exact: true });
  // An outlined button: the section's own surface shows through.
  await expect(action).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(action).toHaveCSS("border-top-style", "solid");
  await expect(action).toHaveCSS("min-block-size", "44px");
  await action.scrollIntoViewIfNeeded();
  await page.keyboard.press("Tab");
  await action.focus();
  await expect(action).toBeFocused();
  await expect(action).toHaveCSS("outline-style", "solid");
  await action.click();
  const explorer = page.getByRole("dialog", { name: "Spending explorer" });
  await expect(explorer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(action).toBeFocused();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(action).toHaveCSS("transform", "none");
  await action.click();
  await expect(explorer).toBeVisible();
});

test("portfolio filtering keeps matching cards visible in either motion preference", async ({
  page,
}) => {
  await page.goto("/projects?term=ay-2026-2027-first-semester");
  const ongoing = page.getByRole("button", { name: "Ongoing projects (3)", exact: true });
  const cards = page.locator(".all-projects-card");
  await ongoing.click();
  await expect(ongoing).toHaveAttribute("aria-pressed", "true");
  await expect(cards).toHaveCount(3);
  for (const card of await cards.all()) {
    await card.scrollIntoViewIfNeeded();
    await expect(card).toHaveAttribute("data-status", "ongoing");
    await expect(card).toHaveCSS("opacity", "1");
    await expect(card.getByRole("heading", { level: 2 })).toBeVisible();
    if ((await card.getAttribute("data-details-public")) === "false") {
      await expect(
        card.getByText("Story published after completion", { exact: true }),
      ).toBeVisible();
      await expect(card.getByRole("link")).toHaveCount(0);
    } else {
      await expect(card.getByRole("link")).toBeVisible();
    }
  }
  await expect(page.locator(".all-projects-results")).toHaveText(
    "Showing 3 of 8 projects · ongoing.",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "All projects (8)", exact: true }).click();
  await expect(cards).toHaveCount(8);
  await ongoing.click();
  await expect(cards).toHaveCount(3);
  await expect(cards.first()).toHaveCSS("animation-name", "none");
  await expect(cards.first()).toHaveCSS("opacity", "1");
});

test("spending transaction document arrow animates on hover and respects reduced motion", async ({
  page,
}) => {
  await page.goto("/?term=ay-2026-2027-first-semester#funds");
  await page.getByRole("button", { name: "All spending (13)", exact: true }).click();
  const explorer = page.getByRole("dialog", { name: "Spending explorer" });
  const findLink = explorer.getByRole("link", { name: "View document", exact: true }).first();
  const arrow = findLink.locator(".public-document-action-arrow");
  await expect(findLink).toBeVisible();
  await expect(arrow).toHaveCSS("transform", "none");
  await findLink.hover();
  await expect(arrow).toHaveCSS("transform", "matrix(1, 0, 0, 1, 2, 0)");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect
    .poll(() =>
      arrow.evaluate(
        (element) => new DOMMatrixReadOnly(getComputedStyle(element).transform).isIdentity,
      ),
    )
    .toBe(true);
  await findLink.click();
  await expect(explorer).toBeHidden();
  await expect(page).toHaveURL(/#records$/);
  await expect(page.locator(".public-document-flash")).toBeFocused();
});

test("project story arrow has space, points toward navigation and freezes under reduced motion", async ({
  page,
}) => {
  await page.goto("/projects?term=ay-2026-2027-first-semester");
  const link = page.locator(".all-projects-link").first();
  const arrow = link.locator(".all-projects-link-arrow");
  await expect(link).toBeVisible();
  await expect(link).toHaveCSS("gap", "12px");
  await expect(arrow).toHaveAttribute("data-action-arrow", "true");
  await expect(arrow).toHaveAttribute("aria-hidden", "true");
  await expect(arrow.locator("path")).toHaveCount(1);
  await expect(link).not.toContainText("↗");
  const card = page.locator(".all-projects-card").first();
  await link.scrollIntoViewIfNeeded();
  await expect(card).toHaveCSS("opacity", "1");
  await expect
    .poll(() =>
      card.evaluate(
        (element) => new DOMMatrixReadOnly(getComputedStyle(element).transform).isIdentity,
      ),
    )
    .toBe(true);
  await link.hover();
  await expect(arrow).toHaveCSS("transform", "matrix(1, 0, 0, 1, 2, -2)");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(arrow).toHaveCSS("transition-duration", "0s");
  await expect
    .poll(() =>
      arrow.evaluate(
        (element) => new DOMMatrixReadOnly(getComputedStyle(element).transform).isIdentity,
      ),
    )
    .toBe(true);
  const href = await link.getAttribute("href");
  await link.click();
  await expect(page).toHaveURL(new URL(href!, page.url()).href);
  await expect(page.locator("main h1")).toBeVisible();
});
