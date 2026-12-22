import { expect, test } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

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

    const perfGuards = await page.evaluate(() => {
      const hero = document.querySelector<HTMLElement>(".home-hero .event-hero");
      const footer = document.querySelector<HTMLElement>(".public-footer");
      const headerSurface = document.querySelector<HTMLElement>(".public-header-surface");
      const officerImages = Array.from(
        document.querySelectorAll<HTMLImageElement>(
          "#officersRail .officer-card .portrait-wrap img",
        ),
      );
      const eagerPortraitCount = officerImages.filter((img) =>
        Boolean(img.getAttribute("src")),
      ).length;
      const parseMaxBlur = (shadow: string) => {
        if (!shadow || shadow === "none") return 0;
        const matches = [...shadow.matchAll(/(?:-?\d+(?:\.\d+)?px\s+){2}(\d+(?:\.\d+)?)px/g)];
        return matches.reduce((max, match) => Math.max(max, parseFloat(match[1] ?? "0")), 0);
      };
      return {
        heroAnimation: hero ? getComputedStyle(hero).animationName : null,
        heroClipPath: hero ? getComputedStyle(hero).clipPath : null,
        heroAfterShadow: hero ? getComputedStyle(hero, "::after").boxShadow : null,
        footerAnimation: footer ? getComputedStyle(footer).animationName : null,
        footerAfterShadow: footer ? getComputedStyle(footer, "::after").boxShadow : null,
        headerMaxBlur: headerSurface ? parseMaxBlur(getComputedStyle(headerSurface).boxShadow) : 0,
        officerCount: officerImages.length,
        eagerPortraitCount,
      };
    });
    expect(perfGuards.heroAnimation).toBe("none");
    expect(perfGuards.heroClipPath).toBe("none");
    expect(perfGuards.heroAfterShadow).toBe("none");
    expect(perfGuards.footerAnimation).toBe("none");
    expect(perfGuards.footerAfterShadow).toBe("none");
    expect(perfGuards.headerMaxBlur).toBeLessThanOrEqual(20);
    if (perfGuards.officerCount > 4) {
      expect(perfGuards.eagerPortraitCount).toBeLessThanOrEqual(4);
    }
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
  expect(heights[0]).toBe(432);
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
  const card = page.locator("#officersRail .officer-card[data-index='0']");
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

test("Given mobile admin, mobile nav, KPI cards, and panels drop backdrop-filter", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await context.newPage();
    expect(await adminLogin(page, "http://localhost:3002")).toBe(true);
    await page.goto("http://localhost:3002/admin");
    await expect(page.locator(".admin-shell")).toBeVisible();
    const blurs = await page.evaluate(() => {
      const shell = document.querySelector(".admin-shell");
      if (!shell) return { missingShell: true };
      const probe = document.createElement("div");
      probe.innerHTML = '<div class="admin-kpi"></div><div class="admin-panel"></div>';
      shell.append(probe);
      try {
        const nav = document.querySelector<HTMLElement>(".admin-mobile-nav");
        const kpi = probe.querySelector<HTMLElement>(".admin-kpi")!;
        const panel = probe.querySelector<HTMLElement>(".admin-panel")!;
        return {
          missingShell: false,
          nav: nav ? getComputedStyle(nav).backdropFilter : "none",
          kpi: getComputedStyle(kpi).backdropFilter,
          panel: getComputedStyle(panel).backdropFilter,
        };
      } finally {
        probe.remove();
      }
    });
    expect(blurs).toEqual({
      missingShell: false,
      nav: "none",
      kpi: "none",
      panel: "none",
    });
  } finally {
    await context.close();
  }
});
