import { expect, test } from "@playwright/test";
import { HISTORICAL_TERM_SLUG, PUBLIC_TERMS } from "../../src/domain/public-board-fixture";
import { showFeedbackLauncher } from "./helpers/feedback-launcher";

test.use({ viewport: { width: 390, height: 844 } });

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test("mobile officers are all on the page, two across, without a carousel", async ({ page }) => {
  await page.goto("/");
  const officers = page.locator("#officers");
  await officers.scrollIntoViewIfNeeded();
  const cards = officers.locator("[data-officer-card]");
  expect(await cards.count()).toBeGreaterThan(1);
  await expect(officers.getByRole("button", { name: /^(Next|Previous) officer$/ })).toHaveCount(0);
  for (const card of await cards.all()) {
    await card.scrollIntoViewIfNeeded();
    await expect(card.locator("h3")).toBeVisible();
    await expect(card.locator(".role")).toBeVisible();
    const box = (await card.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  }
  const [first, second] = [
    (await cards.nth(0).boundingBox())!,
    (await cards.nth(1).boundingBox())!,
  ];
  expect(second.y).toBeCloseTo(first.y, 0);
  expect(second.x).toBeGreaterThanOrEqual(first.x + first.width);
});

test("mobile document rows stack without desktop headings or overflow", async ({ page }) => {
  await page.goto("/");
  const documents = page.locator("#documents");
  await documents.scrollIntoViewIfNeeded();
  // Only the count stays above the list; Type, Date and File are desktop columns.
  const headings = documents.locator(".public-documents-column-headings > *");
  await expect(headings.first()).toHaveText(/^\d+ documents?$/);
  for (const column of (await headings.all()).slice(1)) await expect(column).toBeHidden();
  const row = documents.locator(".public-document-library-row").first();
  await expect(row).toBeVisible();
  const layout = await row.evaluate((element) => {
    const style = getComputedStyle(element);
    const bounds = element.getBoundingClientRect();
    return {
      display: style.display,
      tracks: style.gridTemplateColumns.split(/\s+/u).filter(Boolean),
      left: bounds.left,
      right: bounds.right,
      viewport: innerWidth,
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    };
  });
  if (layout.display === "grid") expect(layout.tracks.length).toBeLessThan(5);
  expect(layout.left).toBeGreaterThanOrEqual(0);
  expect(layout.right).toBeLessThanOrEqual(layout.viewport);
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth + 1);
});

for (const label of ["Privacy", "Terms"] as const) {
  test(`footer ${label} opens a real local information page`, async ({ page }) => {
    await page.goto("/");
    const link = page.locator("footer.public-footer").getByRole("link", {
      name: new RegExp(label, "iu"),
    });
    await expect(link).toBeVisible();
    const href = await link.getAttribute("href");
    expect(href).toBeTruthy();
    const destination = new URL(href!, page.url());
    expect(destination.origin).toBe(new URL(page.url()).origin);
    expect(destination.pathname).not.toBe("/");
    const response = await page.goto(destination.href);
    expect(response?.ok()).toBe(true);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(new RegExp(label, "iu"));
    await expect(page.locator("body")).not.toContainText("This page could not be found");
  });
}

test("feedback has a visible text trigger and opens a dismissible dialog", async ({ page }) => {
  await page.goto("/");
  const trigger = await showFeedbackLauncher(page);
  await expect(trigger).toContainText(/suggestions.*feedback/iu);
  await trigger.click();
  const dialog = page.locator("#public-feedback-dialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("historical officer profile shows the selected publication term", async ({ page }) => {
  const term = PUBLIC_TERMS.find((candidate) => candidate.slug === HISTORICAL_TERM_SLUG);
  if (!term) throw new Error("Historical fixture term is missing");
  await page.goto(`/?term=${encodeURIComponent(term.slug)}`);
  const officers = page.locator("#officers");
  await expect(officers).toHaveAttribute("data-term", term.slug);
  const trigger = officers.locator(".officer-card[data-index='0'] button.officer-name-link");
  await trigger.scrollIntoViewIfNeeded();
  await trigger.click();
  const dialog = page.locator("#profileDialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(
    `${term.name} · AY ${term.academicYear.replace(/-(\d{2})(\d{2})$/, "–$2")}`,
  );
  await expect(dialog).not.toContainText("First Semester · AY 2026–27");
});
