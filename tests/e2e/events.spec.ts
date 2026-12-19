import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const term = "ay-2026-2027-first-semester";
const titleSwitchDelayMs = 7_400;

test("event slideshow loops and keeps the active article linked", async ({ page }) => {
  await page.clock.install();
  await page.goto(`/?term=${term}`);
  const hero = page.locator("[data-event-hero]");
  await expect(hero).toHaveAttribute("data-in-view", "true");
  // The no-chrome carousel contract exposes automatic rotation state without a toggle control.
  await expect(hero).toHaveAttribute("data-rotating", "true");
  await expect(hero.locator("#eventTitle")).toHaveText("Future Teachers’ Learning Day");
  await page.clock.fastForward(titleSwitchDelayMs);
  await expect(hero.locator("#eventTitle")).toHaveText("Reading Corners Open House");
  await expect(hero.locator(".event-hero-story")).toHaveAttribute(
    "href",
    `/events/reading-corners-open-house?term=${term}`,
  );
  await page.clock.fastForward(titleSwitchDelayMs);
  await expect(hero.locator("#eventTitle")).toHaveText("Peer Mentors Workshop");
  await page.clock.fastForward(titleSwitchDelayMs);
  await expect(hero.locator("#eventTitle")).toHaveText("Future Teachers’ Learning Day");
  // No pause/play chrome (residual r33): rotation stays automatic; arrows keep the active article linked.
  await expect(hero.getByRole("button", { name: "Pause slideshow" })).toHaveCount(0);
  await expect(hero.getByRole("button", { name: "Play slideshow" })).toHaveCount(0);
  await expect(hero).toHaveAttribute("data-rotating", "true");
  await hero.getByRole("button", { name: "Next event" }).click();
  await page.clock.runFor(900);
  await expect(hero.locator("#eventTitle")).toHaveText("Reading Corners Open House");
  await expect(hero.locator(".event-hero-story")).toHaveAttribute(
    "href",
    `/events/reading-corners-open-house?term=${term}`,
  );
  await hero.getByRole("button", { name: "Previous event" }).click();
  await page.clock.runFor(900);
  await expect(hero.locator("#eventTitle")).toHaveText("Future Teachers’ Learning Day");
  // No slideshow toggle chrome (owner batch 1): manual control is arrows + counter.
  await expect(hero.locator("[data-slideshow-toggle]")).toHaveCount(0);
  await expect(hero.getByRole("button", { name: "Next event" })).toBeVisible();
  // Hover/focus pause: manual navigation leaves focus inside the card, so rotation
  // rests until focus and pointer leave.
  await expect(hero).toHaveAttribute("data-rotating", "false");
  await page.mouse.move(10, 10);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await expect(hero).toHaveAttribute("data-rotating", "true");
  await page.clock.fastForward(titleSwitchDelayMs);
  await expect(hero.locator("#eventTitle")).toHaveText("Reading Corners Open House");
  // No slideshow toggle chrome (owner batch 1): position counter persists as manual context.
  await expect(hero.locator(".event-hero-position")).toContainText("/");
  await expect(hero.getByRole("button", { name: "Previous event" })).toBeVisible();
  // Hover/focus pause: focusing the story link pauses rotation; leaving restores it.
  await hero.locator(".event-hero-story").focus();
  await expect(hero).toHaveAttribute("data-rotating", "false");
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await expect(hero).toHaveAttribute("data-rotating", "true");
});

test("a canceled event swipe keeps the current story selected", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/?term=${term}`);
  const hero = page.locator("[data-event-hero]");
  const stage = hero.locator("#eventStage");
  const title = hero.locator("#eventTitle");
  const story = hero.locator(".event-hero-story");
  await expect(hero).toHaveAttribute("data-in-view", "true");
  await expect(title).toHaveText("Future Teachers’ Learning Day");
  const originalHref = await story.getAttribute("href");
  expect(originalHref).toBeTruthy();

  await stage.scrollIntoViewIfNeeded();
  const start = await stage.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return { x: Math.round(box.left + box.width * 0.55), y: Math.round(box.top + 24) };
  });

  const touch = await page.context().newCDPSession(page);
  try {
    const moveAcrossStage = async () => {
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
      await touch.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: start.x - 82, y: start.y }],
      });
      await expect(stage).toHaveAttribute("data-dragging", "true");
      await expect(stage).not.toHaveCSS("--drag-x", "0px");
    };

    await moveAcrossStage();
    await touch.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    await expect(stage).not.toHaveAttribute("data-dragging", "true");
    await expect(stage).not.toHaveClass(/\bis-dragging\b/);
    await expect(stage).toHaveCSS("--drag-x", "0px");
    await expect(stage).toHaveCSS("--card-drag-x", "0px");
    await expect(title).toHaveText("Future Teachers’ Learning Day");
    await expect(story).toHaveAttribute("href", originalHref!);

    await moveAcrossStage();
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(title).toHaveText("Reading Corners Open House");
    await expect(story).toHaveAttribute("href", `/events/reading-corners-open-house?term=${term}`);
  } finally {
    await touch.detach();
  }
});

test("event slideshow pauses on its outer keyboard surface", async ({ page }) => {
  await page.clock.install();
  await page.goto(`/?term=${term}`);
  const hero = page.locator("[data-event-hero]");
  await expect(hero).toHaveAttribute("data-rotating", "true");
  await hero.focus();
  await expect(hero).toBeFocused();
  await expect(hero).toHaveAttribute("data-rotating", "false");
  const initialTitle = await hero.locator("#eventTitle").textContent();
  await page.clock.fastForward(titleSwitchDelayMs * 2);
  await expect(hero.locator("#eventTitle")).toHaveText(initialTitle!);
  await hero.press("ArrowRight");
  await expect(hero.locator("#eventTitle")).not.toHaveText(initialTitle!);
  await expect(hero).toBeFocused();
  await expect(hero).toHaveAttribute("data-rotating", "false");
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect(hero).toHaveAttribute("data-rotating", "true");
  const manualTitle = await hero.locator("#eventTitle").textContent();
  await page.clock.fastForward(titleSwitchDelayMs);
  await expect(hero.locator("#eventTitle")).not.toHaveText(manualTitle!);
});

for (const leaveFirst of ["pointer", "focus"] as const) {
  test(`event slideshow keeps the remaining pause after ${leaveFirst} leaves`, async ({ page }) => {
    await page.clock.install();
    await page.goto(`/?term=${term}`);
    const hero = page.locator("[data-event-hero]");
    await expect(hero).toHaveAttribute("data-rotating", "true");
    await hero.locator("#eventStage").hover({ position: { x: 5, y: 5 } });
    await hero.locator(".event-hero-story").focus();
    await expect(hero).toHaveAttribute("data-rotating", "false");
    const initialTitle = await hero.locator("#eventTitle").textContent();
    const leavePointer = () => page.mouse.move(10, 10);
    const leaveFocus = () =>
      page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await (leaveFirst === "pointer" ? leavePointer() : leaveFocus());
    await expect(hero).toHaveAttribute("data-rotating", "false");
    await page.clock.fastForward(titleSwitchDelayMs * 2);
    await expect(hero.locator("#eventTitle")).toHaveText(initialTitle!);
    await (leaveFirst === "pointer" ? leaveFocus() : leavePointer());
    await expect(hero).toHaveAttribute("data-rotating", "true");
    await page.clock.fastForward(titleSwitchDelayMs);
    await expect(hero.locator("#eventTitle")).not.toHaveText(initialTitle!);
  });
}

test("event slideshow pauses offscreen and resumes when visible", async ({ page }) => {
  await page.clock.install();
  await page.goto(`/?term=${term}`);
  const hero = page.locator("[data-event-hero]");
  await expect(hero).toHaveAttribute("data-in-view", "true");
  // The no-chrome carousel contract exposes automatic rotation state without a toggle control.
  await expect(hero).toHaveAttribute("data-rotating", "true");
  await page.evaluate(() =>
    window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
  );
  await expect(hero).toHaveAttribute("data-in-view", "false");
  await expect(hero).toHaveAttribute("data-rotating", "false");
  await expect(hero).toHaveAttribute("data-motion-visible", "false");
  await page.clock.fastForward(20000);
  await expect(hero.locator("#eventTitle")).toHaveText("Future Teachers’ Learning Day");
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect(hero).toHaveAttribute("data-in-view", "true");
  await expect(hero).toHaveAttribute("data-rotating", "true");
  await page.clock.fastForward(titleSwitchDelayMs);
  await expect(hero.locator("#eventTitle")).toHaveText("Reading Corners Open House");
});

test("reduced motion keeps event imagery still without disabling navigation", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/?term=${term}`);
  const hero = page.locator("[data-event-hero]");
  await expect(hero).toHaveAttribute("data-rotating", "false");
  // Reduced motion keeps the manual arrows available without adding toggle chrome.
  await expect(hero.getByRole("button", { name: "Next event" })).toBeEnabled();
  // Round 40 ruling: no disabled slideshow-status indicator (toggle-chrome by another name; unit pin tests/events.test.ts:30) — static reduced-motion state is conveyed via data-rotating/data-motion-visible.
  await expect(hero).toHaveAttribute("data-motion-visible", "false");
  await hero.getByRole("button", { name: "Next event" }).click();
  await expect(hero.locator("#eventTitle")).toHaveText("Reading Corners Open House");
  await expect(hero.locator('.event-hero-image[data-active="true"]')).toHaveCSS(
    "animation-name",
    "none",
  );
});

test("event articles and index preserve semester boundaries", async ({
  page,
  request,
}, testInfo) => {
  await page.goto(`/?term=${term}`);
  await page.locator(".event-hero-story").click();
  await expect(page).toHaveURL(new RegExp(`/events/future-teachers-learning-day\\?term=${term}$`));
  await expect(page.locator("[data-event-article] h1")).toHaveText("Future Teachers’ Learning Day");
  await expect(page.getByRole("heading", { name: "Learning by teaching" })).toBeVisible();
  await page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("link", { name: "Events", exact: true })
    .click();
  await expect(page.locator(".event-index-card")).toHaveCount(3);
  // Let scroll-reveal entrance transitions finish before the axe audit:
  // axe blends partial opacity into fg/bg colors and flags mid-fade text.
  await page.waitForFunction(
    () => document.querySelectorAll("[data-reveal]:not([data-revealed])").length === 0,
  );
  await page.waitForTimeout(1500);
  for (const width of [1280, 393]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
    const indexAudit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(indexAudit.violations).toEqual([]);
    await page.locator("[data-event-index]").screenshot({
      caret: "initial",
      path: testInfo.outputPath(`event-index-${width}.png`),
      animations: "disabled",
      style: "header.public-site-header { visibility: hidden; }",
    });
  }
  await page.goto("/events/future-teachers-learning-day?term=ay-2025-2026-second-semester");
  await expect(
    page.getByText("This event is not published for the selected semester."),
  ).toBeVisible();
  await expect(page.locator(".event-article-body")).toHaveCount(0);
  await page.goto("/events?term=ay-2025-2026-midyear");
  await expect(page.getByText("No events published for this semester.")).toBeVisible();
  const overview = page
    .locator("[data-event-index]")
    .getByRole("link", { name: "Back to the semester overview", exact: true });
  await expect(overview).toHaveAttribute("href", "/?term=ay-2025-2026-midyear");
  await overview.press("Enter");
  await expect(page.locator("#hero")).toHaveAttribute("data-term", "ay-2025-2026-midyear");
  await page.goto("/?term=ay-2025-2026-second-semester");
  await expect(page.locator("#eventTitle")).toHaveText("Practice Teaching Reflections");
  await expect(page.locator("[data-event-hero] .event-hero-next")).toHaveCount(0);
  await page.goto("/?term=ay-2025-2026-midyear");
  await expect(page.locator("#hero")).toHaveAttribute("data-events", "off");
  await expect(page.locator("#hero .home-hero-emblem")).toBeVisible();
  // A9 (round 3 lane A): the solo hero carries the headline + emblem, no links.
  await expect(page.locator("#hero-title")).toBeVisible();
  const missing = await request.get("/events/not-an-event");
  expect(missing.status()).toBe(404);
});

for (const width of [320, 393, 768, 1440]) {
  test(`event hero and article remain readable at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/?term=${term}`);
    const hero = page.locator("[data-event-hero]");
    await expect(hero).toBeVisible();
    const audit = await new AxeBuilder({ page })
      .include("[data-event-hero]")
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(audit.violations).toEqual([]);
    await hero.screenshot({
      caret: "initial",
      path: testInfo.outputPath(`event-hero-${width}.png`),
      animations: "disabled",
      style: "header.public-site-header { visibility: hidden; }",
    });
    await hero.locator(".event-hero-story").click();
    await expect(page.locator("[data-event-article]")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
    const articleAudit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(articleAudit.violations).toEqual([]);
    await page.locator("[data-event-article]").screenshot({
      caret: "initial",
      path: testInfo.outputPath(`event-article-${width}.png`),
      animations: "disabled",
      style: "header.public-site-header { visibility: hidden; }",
    });
  });
}

test("failed event photographs retain the title and article link", async ({ page }) => {
  await page.route("**/_next/image?*", (route) => route.abort());
  await page.goto(`/?term=${term}`);
  // Next replays an image error on hydration if it happened before React
  // attached onError; a throttled CPU can take longer than the default expect.
  await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible({ timeout: 30_000 });
  await expect(
    page.locator('.event-hero-image[data-active="true"] .event-photo-fallback'),
  ).toBeVisible();
  await expect(page.locator(".event-hero-story")).toBeVisible();
});

test("event article opens with visible content and factual details", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/?term=${term}`);
  await page.locator(".event-hero-story").click();
  const article = page.locator("[data-event-article]");
  await expect(page.locator("html")).toHaveAttribute("data-scroll-behavior", "smooth");
  await expect(article.getByRole("heading", { level: 1 })).toHaveText(
    "Future Teachers’ Learning Day",
  );
  await expect(article.locator(".event-article-heading")).toHaveCSS("opacity", "1");
  await expect(article.locator(".event-article-facts")).toContainText("FTE Learning Commons");
  await expect(article.locator(".event-article-facts")).toContainText("FTE-SSC");
  await expect(article.locator(".event-article-facts")).not.toContainText("Spending");
  const backTop = await article
    .getByRole("navigation", { name: "Breadcrumb" })
    .evaluate((el) => el.getBoundingClientRect().top);
  const headerBottom = await page
    .locator(".public-site-header")
    .evaluate((el) => el.getBoundingClientRect().bottom);
  expect(backTop).toBeGreaterThan(headerBottom);
  await expect(article.locator(".event-article-cover img")).toHaveJSProperty("complete", true);
  await expect(
    article.getByRole("navigation", { name: "More events" }).getByRole("link"),
  ).toHaveCount(2);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(article.locator(".event-article-heading")).toHaveCSS("animation-name", "none");
  await expect(article.locator(".event-article-heading")).toHaveCSS("transform", "none");
});
