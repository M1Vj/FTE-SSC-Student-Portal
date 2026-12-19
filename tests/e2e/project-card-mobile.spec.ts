import { expect, test, type Locator, type Page } from "@playwright/test";

const activeSelector = '.project-showcase-track > article[data-active="true"]:not([inert])';

async function settle(card: Locator) {
  await card.evaluate(async (node) => {
    await Promise.all(
      node.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => {})),
    );
  });
}

async function ready(page: Page) {
  await page.goto("/");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  await page.evaluate(() => document.fonts.ready);
  const card = page.locator(activeSelector);
  await card.scrollIntoViewIfNeeded();
  await settle(card);
  return card;
}

async function geometry(card: Locator) {
  return card.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const title = node.querySelector(".card-title")!.getBoundingClientRect();
    const summary = node.querySelector(".card-summary")!;
    return {
      x: title.x,
      y: title.y,
      bottom: box.bottom - title.bottom,
      summaryHeight: summary.getBoundingClientRect().height,
      gap: parseFloat(getComputedStyle(summary).marginTop),
      opacity: getComputedStyle(summary).opacity,
    };
  });
}

for (const theme of ["light", "dark"] as const) {
  for (const width of [390, 621, 767]) {
    test(`mobile title anchors and rises vertically at ${width} in ${theme}`, async ({
      browser,
      baseURL,
    }) => {
      const context = await browser.newContext({
        baseURL,
        viewport: { width, height: 844 },
        hasTouch: true,
        isMobile: true,
        colorScheme: theme,
      });
      try {
        const page = await context.newPage();
        await page.addInitScript((value) => localStorage.setItem("fte-ssc-theme", value), theme);
        const card = await ready(page);
        const closed = await geometry(card);
        expect(closed.bottom).toBeGreaterThanOrEqual(19);
        expect(closed.bottom).toBeLessThanOrEqual(23);
        expect(closed.summaryHeight).toBe(0);
        expect(closed.gap).toBe(0);
        await card.locator(".project-card-disclosure").tap();
        const frames = await card.evaluate(async (node) => {
          const points: { x: number; y: number }[] = [];
          for (let frame = 0; frame < 8; frame++) {
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
            const title = node.querySelector(".card-title")!.getBoundingClientRect();
            points.push({ x: title.x, y: title.y });
          }
          return points;
        });
        for (const point of frames) expect(Math.abs(point.x - closed.x)).toBeLessThanOrEqual(0.5);
        await settle(card);
        const open = await geometry(card);
        expect(open.opacity).toBe("1");
        expect(open.summaryHeight).toBeGreaterThan(0);
        expect(Math.abs(closed.y - open.y - open.summaryHeight - open.gap)).toBeLessThan(1);
        await card.locator(".project-card-disclosure").tap();
        await settle(card);
        expect(await geometry(card)).toEqual(closed);
      } finally {
        await context.close();
      }
    });
  }
}

for (const width of [360, 390]) {
  test(`longest fixture title fits open at ${width}`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      baseURL,
      viewport: { width, height: width === 360 ? 740 : 844 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
    });
    try {
      const page = await context.newPage();
      await ready(page);
      const longest = await page
        .locator(".project-showcase-track > article .card-title")
        .evaluateAll(
          (nodes) =>
            nodes
              .map((node) => node.textContent!.replace("↗", "").trim())
              .sort((a, b) => b.length - a.length)[0],
        );
      await page.locator(".project-showcase-search input").fill(longest);
      const card = page.locator(activeSelector);
      await expect(card.locator(".card-title")).toContainText(longest);
      await card.locator(".project-card-disclosure").tap();
      await settle(card);
      const fits = await card.evaluate((node) => {
        const box = node.getBoundingClientRect();
        const elements = [".card-sdgs", ".card-title", ".card-summary", ".card-details"].map(
          (selector) => node.querySelector(selector)!,
        );
        const rects = elements.map((element) => element.getBoundingClientRect());
        return {
          contained: rects.every(
            (rect) =>
              rect.left >= box.left &&
              rect.right <= box.right &&
              rect.top >= box.top &&
              rect.bottom <= box.bottom,
          ),
          noOverlap: rects.slice(0, 3).every((rect) => rect.top >= rects[3].bottom),
          unclipped: elements.every((element) => {
            const style = getComputedStyle(element);
            return (
              (!["hidden", "clip"].includes(style.overflowY) ||
                element.scrollHeight <= element.clientHeight + 1) &&
              (!["hidden", "clip"].includes(style.overflowX) ||
                element.scrollWidth <= element.clientWidth + 1)
            );
          }),
        };
      });
      expect(fits).toEqual({ contained: true, noOverlap: true, unclipped: true });
    } finally {
      await context.close();
    }
  });
}

for (const width of [768, 1024, 1440]) {
  test(`desktop title retains its anchors at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const card = await ready(page);
    const closed = await geometry(card);
    expect(closed.bottom).toBe(width === 768 ? 17 : 25);
    expect(closed.summaryHeight).toBe(0);
    await card.locator(".project-card-disclosure").click();
    await settle(card);
    const open = await geometry(card);
    expect(open.x - closed.x).toBe(width === 768 ? 2 : 0);
    expect(open.opacity).toBe("1");
  });
}
