import { expect, test, type Locator } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { showFeedbackLauncher } from "./helpers/feedback-launcher";

const currentTerm = "ay-2026-2027-first-semester";
const pastTerm = "ay-2025-2026-second-semester";
const eventSlugs = [
  "future-teachers-learning-day",
  "reading-corners-open-house",
  "peer-mentors-workshop",
];

async function expectTouchSize(target: Locator) {
  const box = await target.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
}

test.beforeEach(async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
});

for (const width of [390, 320]) {
  test(`term selector stays inside the ${width}px phone and aligns to its trigger`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
    await page.goto("/");
    const trigger = page.locator(".term-selector-trigger");
    const menu = page.getByRole("listbox", { name: "Semester" });
    await trigger.click();
    await expect(menu).toBeVisible();
    expect(
      await menu.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + 60));
      }),
    ).toBe(true);
    const box = (await menu.boundingBox())!;
    const triggerBox = (await trigger.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(12);
    expect(box.x + box.width).toBeLessThanOrEqual(width - 12);
    expect(Math.abs(box.x + box.width - triggerBox.x - triggerBox.width)).toBeLessThan(1);
    await page.setViewportSize({ width: width === 320 ? 390 : 320, height: 640 });
    await expect
      .poll(async () => {
        const resized = (await menu.boundingBox())!;
        return resized.x >= 12 && resized.x + resized.width <= page.viewportSize()!.width - 12;
      })
      .toBe(true);
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
  });
}

test("desktop term selector keeps its existing width and placement", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const trigger = page.locator(".term-selector-trigger");
  await trigger.click();
  const box = (await page.locator(".term-selector-menu").boundingBox())!;
  const anchor = (await trigger.boundingBox())!;
  expect(box.width).toBe(288);
  expect(box.y).toBe(anchor.y + anchor.height + 8);
  expect(box.x + box.width).toBe(anchor.x + anchor.width);
});

test("phone feedback button is an accessible 52px icon and opens the same dialog", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const fab = await showFeedbackLauncher(page);
  await expect(fab).toHaveAttribute("aria-label", "Suggestions & feedback");
  await expect(fab.locator(".feedback-fab-label")).toBeHidden();
  await expect(fab.locator(".feedback-fab-icon")).toBeVisible();
  const box = (await fab.boundingBox())!;
  expect(box.width).toBe(52);
  expect(box.height).toBe(52);
  await expect(fab).toHaveCSS("border-radius", "50%");
  await fab.focus();
  await expect(fab).toHaveCSS("outline-style", "solid");
  await expect(fab).toHaveCSS("outline-width", "3px");
  await fab.click();
  await expect(page.locator("#public-feedback-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#public-feedback-dialog")).toBeHidden();
  await expect(fab).toBeFocused();
  const padding = await page
    .locator("[data-public-main]")
    .evaluate((el) => Number.parseFloat(getComputedStyle(el).paddingBottom));
  expect(padding).toBeGreaterThanOrEqual(84);
  await page.locator("footer.public-footer").scrollIntoViewIfNeeded();
  await page.evaluate(() =>
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }),
  );
  await expect(fab).toBeVisible();
  await expect(fab).toHaveCSS("pointer-events", "auto");
  await fab.click();
  await expect(page.locator("#public-feedback-dialog")).toBeVisible();
});

test("desktop feedback button keeps its labelled pill", async ({ page, isMobile }) => {
  test.skip(isMobile, "The labelled feedback pill describes a desktop fine pointer");
  await page.setViewportSize({ width: 1440, height: 1000 });
  const fab = page.locator("#feedback");
  // Home shows the Feedback tile at the top, so the button stays round there.
  await page.goto("/");
  await expect(fab.locator(".feedback-fab-icon")).toBeVisible();
  await expect(fab).toHaveAccessibleName("Suggestions & feedback");
  const round = (await fab.boundingBox())!;
  expect([round.width, round.height]).toEqual([44, 44]);
  const tiles = (await page.locator(".service-tiles").boundingBox())!;
  expect(round.x).toBeGreaterThanOrEqual(tiles.x + tiles.width);
  await page.goto("/projects");
  await expect(fab.locator(".feedback-fab-label")).toBeVisible();
  await expect(fab.locator(".feedback-fab-icon")).toBeHidden();
  expect((await fab.boundingBox())!.width).toBeGreaterThan(150);
  await expect(fab).toHaveCSS("min-height", "44px");
});

for (const theme of ["light", "dark"] as const) {
  test(`event hero arrows use the existing chip surface in ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto("/");
      await page.locator(".event-hero-images").hover();
      const next = page.getByRole("button", { name: "Next event", exact: true });
      await expectTouchSize(next);
      await expect(next).toHaveCSS("border-radius", "50%");
      const surface = await page.locator(".event-hero-all-events").evaluate((el) => ({
        bg: getComputedStyle(el).backgroundColor,
        color: getComputedStyle(el).color,
      }));
      await expect(next).toHaveCSS("background-color", surface.bg);
      await expect(next).toHaveCSS("color", surface.color);
      await next.focus();
      await expect(next).toHaveCSS("outline-style", "solid");
      await expect(next).toHaveCSS("outline-width", "2px");
      await next.click();
      await expect(page.locator("#eventTitle")).toHaveText("Reading Corners Open House");
      await page.getByRole("button", { name: "Previous event", exact: true }).click();
      await expect(page.locator("#eventTitle")).toHaveText("Future Teachers’ Learning Day");
    }
  });
}

for (const slug of eventSlugs) {
  test(`${slug} has a single category eyebrow and passing article contrast`, async ({ page }) => {
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto(`/events/${slug}?term=${currentTerm}`);
      await expect(page.locator(".event-article-eyebrow")).toHaveText("Council event");
      await expect(page.locator(".event-article-heading time")).toHaveCount(0);
      await expect(page.locator(".event-article-facts time")).toHaveCount(1);
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        const scan = await new AxeBuilder({ page })
          .include(".event-article")
          .withRules(["color-contrast"])
          .analyze();
        expect(scan.violations).toEqual([]);
      }
    }
  });
}

test("related projects are public stories for the selected term and hide when empty", async ({
  page,
  request,
}) => {
  await page.goto(`/projects/peer-tutoring-circles?term=${pastTerm}`);
  await expect(page.locator(".public-project-story-related")).toHaveCount(0);
  await page.goto(`/projects/project-basa?term=${currentTerm}`);
  const links = await page
    .locator(".public-project-story-related a")
    .evaluateAll((elements) => elements.map((el) => el.getAttribute("href")!));
  expect(links.length).toBeGreaterThan(0);
  for (const href of links) {
    expect(href).toContain(`term=${currentTerm}`);
    const response = await request.get(href);
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain("project-challenge-title");
    expect(html).toContain(`data-term="${currentTerm}"`);
  }
});

test("event article contrast stays accessible after client navigation", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await page.locator(".event-hero-story").click();
  await expect(page.locator(".event-article")).toHaveAttribute(
    "data-event-article",
    "future-teachers-learning-day",
  );
  const scan = await new AxeBuilder({ page })
    .include(".event-article")
    .withRules(["color-contrast"])
    .analyze();
  expect(scan.violations).toEqual([]);
});

test("public page titles contain the brand only once", async ({ page }) => {
  for (const path of [
    "/",
    "/projects",
    "/events",
    "/contact",
    "/terms",
    "/privacy",
    "/access",
    "/feedback",
    "/this-does-not-exist",
    `/projects/project-basa?term=${currentTerm}`,
    `/events/future-teachers-learning-day?term=${currentTerm}`,
    `/publication/${pastTerm}`,
    `/publication/${pastTerm}/projects`,
    `/publication/${pastTerm}/events`,
    `/publication/${pastTerm}/contact`,
    `/publication/${pastTerm}/terms`,
    `/publication/${pastTerm}/privacy`,
  ]) {
    await page.goto(path);
    await expect
      .poll(async () => (await page.title()).split("FTE SSC Student Portal").length - 1)
      .toBe(1);
  }
});

for (const width of [390, 320]) {
  test(`public tap targets reach 44px at ${width}px without distorting the chart`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    const bars = page.locator("#funds .seg");
    expect(await bars.count()).toBeGreaterThan(0);
    // The bar is a picture at this size; the category rows are the controls.
    await expect(page.locator("#funds .bar button")).toHaveCount(0);
    const rows = page.locator("#funds .spending-list li:not(.spending-list-total) > button");
    await expect(rows).toHaveCount(await bars.count());
    await rows.first().scrollIntoViewIfNeeded();
    const shares = await bars.evaluateAll((items) => items.map((item) => item.clientWidth));
    for (const row of await rows.all()) {
      await expectTouchSize(row);
      const category = await row.getAttribute("data-funds-category");
      await row.click();
      await expect(row).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator("#funds .seg.active")).toHaveAttribute("data-category", category!);
    }
    expect(await bars.evaluateAll((items) => items.map((item) => item.clientWidth))).toEqual(
      shares,
    );
    await expectTouchSize(page.locator('#projects button[data-filter="all"]'));
    await expectTouchSize(page.locator(".public-footer-brand"));
    await expectTouchSize(page.locator('.public-footer-links a[href^="/terms"]'));
    for (const route of ["/projects", "/events"]) {
      await page.goto(route);
      await expectTouchSize(
        page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Home" }),
      );
    }
  });
}

test("home never renders an image with an empty source", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('img[src=""]')).toHaveCount(0);
  expect(
    await page
      .locator("img:not([src])")
      .evaluateAll((images) => images.filter((el) => el.getBoundingClientRect().width > 0).length),
  ).toBe(0);
});
