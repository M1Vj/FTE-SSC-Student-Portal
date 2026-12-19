import { expect, test } from "@playwright/test";

test("Given a coarse-pointer page after full scroll, mobile composites stay within budget", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 375, height: 667 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await context.newPage();
    await page.goto("http://localhost:3002/");
    await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
    await expect(page.locator("#fluid-bg")).toHaveCount(0);
    await page.evaluate(async () => {
      for (let top = 0; top < document.documentElement.scrollHeight; top += 500) {
        scrollTo({ top, behavior: "instant" });
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
    });
    await page.waitForTimeout(1000);
    const layers = await page.evaluate(() => {
      let area = 0;
      const forbidden: string[] = [];
      for (const element of document.querySelectorAll("*")) {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        if (!rect.width || !rect.height || style.visibility === "hidden") continue;
        if (style.backdropFilter !== "none") forbidden.push("backdrop-filter");
        if (style.mixBlendMode !== "normal") forbidden.push("blend");
        if (style.filter !== "none") forbidden.push("filter");
        if (style.willChange !== "auto") forbidden.push("will-change");
        const candidate =
          style.position === "fixed" ||
          /matrix3d/.test(style.transform) ||
          element.getAnimations().some((animation) => animation.playState === "running");
        if (candidate && rect.width * rect.height >= 2000) area += rect.width * rect.height;
      }
      return { forbidden, viewports: area / (innerWidth * innerHeight) };
    });
    expect(layers.forbidden).toEqual([]);
    expect(layers.viewports).toBeLessThanOrEqual(6);
  } finally {
    await context.close();
  }
});

test("Given mobile, the carousel wraps with constant height and the officer morph closes", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#projects");
  const rail = page.locator("#projectRail");
  await rail.scrollIntoViewIfNeeded();
  await expect(page.locator("header.public-site-header")).toHaveAttribute(
    "data-public-shell-ready",
    "true",
  );
  await expect
    .poll(() =>
      rail.evaluate((element) =>
        Math.abs(
          element.querySelector('[data-active="true"]')!.getBoundingClientRect().left -
            document.querySelector("#projects-heading")!.getBoundingClientRect().left,
        ),
      ),
    )
    .toBeLessThanOrEqual(2);
  await expect(rail).not.toHaveAttribute("data-moving", "true");
  const heights = await rail
    .locator("article")
    .evaluateAll((cards) => cards.map((card) => (card as HTMLElement).offsetHeight));
  expect(new Set(heights).size).toBe(1);
  expect(heights[0]).toBe(450);
  const first = await rail.locator('[data-active="true"]').getAttribute("data-project-index");
  const count = await rail.locator("article:not([aria-hidden])").count();
  for (let index = 0; index < count; index++) {
    await page.locator("#nextBtn").click();
    await expect(rail.locator('[data-active="true"]')).toHaveAttribute(
      "data-project-index",
      String((Number(first) + index + 1) % count),
    );
    await expect(rail).not.toHaveAttribute("data-moving", "true");
    expect(
      await rail
        .locator("article")
        .evaluateAll((cards) => cards.map((card) => (card as HTMLElement).offsetHeight)),
    ).toEqual(heights);
  }
  expect(await rail.locator('[data-active="true"]').getAttribute("data-project-index")).toBe(first);
  const card = page.locator("#officersRail .officer-card.is-active");
  await card.scrollIntoViewIfNeeded();
  await card.locator(".officer-name-link").click();
  const profile = page.locator("#profileDialog");
  await expect(profile).toHaveAttribute("data-morph-phase", "open");
  expect(
    await profile.evaluate((dialog) => getComputedStyle(dialog, "::backdrop").backdropFilter),
  ).toBe("none");
  await profile.locator("#dialogClose").click();
  await expect(profile).not.toHaveAttribute("open", "");
  await expect(card).toBeVisible();
  await page.evaluate(() => scrollBy({ top: -100, behavior: "instant" }));
  await expect(
    page.getByRole("button", { name: "Suggestions & feedback", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Suggestions & feedback", exact: true }).click();
  await expect(page.locator("dialog[open]")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});
