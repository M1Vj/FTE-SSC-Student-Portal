import { expect, test, type Page } from "@playwright/test";

async function instrumentCanvas(page: Page) {
  test.skip(
    test.info().project.use.isMobile === true,
    "Ambient canvas runs only on fine-pointer desktop devices",
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    const state = { draws: 0, times: [] as number[] };
    Object.defineProperty(window, "ambientDraws", { value: state });
    const fill = CanvasRenderingContext2D.prototype.fillRect;
    CanvasRenderingContext2D.prototype.fillRect = function (x, y, width, height) {
      if (
        this.canvas.id === "fluid-bg" &&
        this.globalCompositeOperation === "source-over" &&
        x === 0 &&
        y === 0 &&
        width === this.canvas.width &&
        height === this.canvas.height
      ) {
        state.draws++;
        state.times.push(performance.now());
      }
      fill.call(this, x, y, width, height);
    };
  });
}

async function draws(page: Page) {
  return page.evaluate(
    () => (window as typeof window & { ambientDraws: { draws: number } }).ambientDraws.draws,
  );
}

test("Given a settled desktop page, ambient work stops and pointer input settles at 30fps", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await instrumentCanvas(page);
  await page.goto("/");
  await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
  await page.waitForTimeout(3000);
  const before = await draws(page);
  expect(before).toBeGreaterThan(0);
  await page.waitForTimeout(1000);
  expect(await draws(page)).toBe(before);
  await page.mouse.move(1200, 820);
  await page.waitForTimeout(600);
  expect(await draws(page)).toBeGreaterThan(before);
  const settled = await draws(page);
  await page.waitForTimeout(1000);
  expect(await draws(page)).toBe(settled);
  const canvas = page.locator("#fluid-bg");
  expect(
    await canvas.evaluate((el: HTMLCanvasElement) => el.width / innerWidth),
  ).toBeLessThanOrEqual(1);
  expect(await canvas.evaluate((el) => getComputedStyle(el).mixBlendMode)).toBe("normal");
  expect(await canvas.evaluate((el) => getComputedStyle(el).filter)).toBe("none");
  const intervals = await page.evaluate(() => {
    const times = (window as typeof window & { ambientDraws: { times: number[] } }).ambientDraws
      .times;
    return times.slice(1).map((time, index) => time - times[index]);
  });
  expect(Math.min(...intervals)).toBeGreaterThanOrEqual(32);
  expect(
    await page
      .locator(".brand-backdrop")
      .evaluate(
        (el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length,
      ),
  ).toBe(0);
});

test("Given reduced motion, the canvas draws one static frame and ignores pointer input", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await instrumentCanvas(page);
  await page.goto("/");
  await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
  await page.waitForTimeout(600);
  expect(await draws(page)).toBe(1);
  await page.mouse.move(1200, 820);
  await page.waitForTimeout(600);
  expect(await draws(page)).toBe(1);
  expect(
    await page.evaluate(
      () => document.getAnimations().filter((a) => a.playState === "running").length,
    ),
  ).toBe(0);
});

test("Given theme changes, each palette redraws once then stops", async ({ page }) => {
  await instrumentCanvas(page);
  await page.goto("/");
  await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
  await page.waitForTimeout(600);
  const image = () =>
    page.locator("#fluid-bg").evaluate((el: HTMLCanvasElement) => {
      const context = el.getContext("2d")!;
      return [
        [0, 0],
        [Math.floor(el.width / 2), Math.floor(el.height / 2)],
        [el.width - 1, el.height - 1],
      ].flatMap(([x, y]) => Array.from(context.getImageData(x, y, 1, 1).data));
    });
  const original = await image();
  let before = await draws(page);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await expect.poll(() => draws(page)).toBe(before + 1);
  const dark = await image();
  expect(dark).not.toEqual(original);
  await page.waitForTimeout(600);
  expect(await draws(page)).toBe(before + 1);
  before = await draws(page);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });
  await expect.poll(() => draws(page)).toBe(before + 1);
  await page.waitForTimeout(600);
  expect(await draws(page)).toBe(before + 1);
  const restored = await image();
  expect(
    Math.max(...restored.map((channel, index) => Math.abs(channel - original[index]))),
  ).toBeLessThanOrEqual(3);
});

test("Given hidden then shown, only a dirty palette repaints", async ({ page }) => {
  await instrumentCanvas(page);
  await page.goto("/");
  await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
  await page.waitForTimeout(600);
  const before = await draws(page);
  const visibility = async (hidden: boolean) =>
    page.evaluate((value) => {
      Object.defineProperty(document, "hidden", { configurable: true, value });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  await visibility(true);
  await visibility(false);
  await page.waitForTimeout(600);
  expect(await draws(page)).toBe(before);
  await visibility(true);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await page.waitForTimeout(100);
  expect(await draws(page)).toBe(before);
  await visibility(false);
  await expect.poll(() => draws(page)).toBe(before + 1);
  await page.waitForTimeout(600);
  expect(await draws(page)).toBe(before + 1);
});

test("Given scroll input, no ambient drawing resumes afterwards", async ({ page }) => {
  await instrumentCanvas(page);
  await page.goto("/");
  await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
  await page.waitForTimeout(600);
  const before = await draws(page);
  await page.mouse.wheel(0, 400);
  await page.waitForTimeout(800);
  expect(await draws(page)).toBe(before);
});

test("Given an entry reveal leaves the viewport, its transform and opacity animations stop", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Mobile memory policy disables entry animations");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    const section = document.createElement("section");
    section.style.cssText = "margin-top:2000px;height:2000px";
    const heading = document.createElement("header");
    heading.id = "ambient-reveal-test";
    heading.style.cssText = "width:800px;height:100px";
    heading.textContent = "Entry reveal fixture";
    section.append(heading);
    document.querySelector(".public-sections")!.append(section);
  });
  const heading = page.locator("#ambient-reveal-test");
  await expect
    .poll(() =>
      heading.evaluate((el) => el.getAnimations().filter((a) => a.playState === "paused").length),
    )
    .toBe(2);
  await heading.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await expect
    .poll(() =>
      heading.evaluate((el) => el.getAnimations().filter((a) => a.playState === "running").length),
    )
    .toBe(2);
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await expect.poll(() => heading.evaluate((el) => el.getAnimations().length)).toBe(0);
});

test("Given a reveal taller than the viewport, its visible content still reveals", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Mobile memory policy disables entry animations");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    const section = document.createElement("section");
    section.style.marginTop = "2000px";
    const heading = document.createElement("header");
    heading.id = "oversized-reveal-test";
    heading.style.cssText = "height:6000px;width:800px";
    heading.textContent = "Oversized entry reveal";
    section.append(heading);
    document.querySelector(".public-sections")!.append(section);
  });
  const target = page.locator("#oversized-reveal-test");
  await expect.poll(() => target.evaluate((el) => el.getAnimations().length)).toBe(2);
  await target.evaluate((el) =>
    scrollTo({ top: el.getBoundingClientRect().top + scrollY - 700, behavior: "instant" }),
  );
  await expect
    .poll(() => target.evaluate((el) => getComputedStyle(el).opacity), { timeout: 2000 })
    .toBe("1");
});

test("Given a header morph, only transform animates and hints clear at rest", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const header = page.locator("header.public-site-header");
  await expect(header).toHaveAttribute("data-public-shell-ready", "true");
  const top = await header.boundingBox();
  expect(top?.width).toBe(1440);
  const properties = await header.evaluate(async (el) => {
    scrollTo({ top: 400, behavior: "instant" });
    for (let attempt = 0; attempt < 120 && el.getAttribute("data-scrolled") !== "true"; attempt++) {
      await new Promise(requestAnimationFrame);
    }
    return el
      .getAnimations({ subtree: true })
      .filter((animation) => {
        const target = (animation.effect as KeyframeEffect).target;
        return (
          target === el ||
          (target instanceof Element &&
            target.matches(".public-brand, .public-nav, .public-header-actions"))
        );
      })
      .flatMap((animation) =>
        (animation.effect as KeyframeEffect)
          .getKeyframes()
          .flatMap((frame) =>
            Object.keys(frame).filter(
              (key) => !["offset", "computedOffset", "easing", "composite"].includes(key),
            ),
          ),
      );
  });
  await expect(header).toHaveAttribute("data-scrolled", "true");
  expect(properties.length).toBeGreaterThan(0);
  expect(
    properties.every((property) => ["transform", "opacity", "clipPath"].includes(property)),
  ).toBe(true);
  await page.waitForTimeout(400);
  const compact = await header.boundingBox();
  expect(compact).toEqual(top);
  const surface = await header.locator(".public-header-surface").boundingBox();
  expect(surface?.width).toBeCloseTo(1160, 1);
  expect(surface?.height).toBeCloseTo(64, 1);
  expect(surface?.y).toBeCloseTo(14, 1);
  expect(await header.evaluate((el) => getComputedStyle(el).willChange)).toBe("auto");
  expect(await header.evaluate((el) => getComputedStyle(el).transitionProperty)).toBe("none");
});
