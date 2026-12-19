import { expect, test, type Locator, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

async function center(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}

async function activateTheme(page: Page) {
  const toggle = page.locator(".public-theme-toggle");
  const point = await center(toggle);
  await page.mouse.click(point.x, point.y);
  await page.waitForFunction(() =>
    document.getAnimations().some((animation) => {
      const effect = animation.effect as KeyframeEffect | null;
      return (
        animation.playState === "running" &&
        (effect?.pseudoElement === "::view-transition-new(root)" ||
          ((effect?.target as Element | null)?.matches(".brand-backdrop") &&
            effect?.getKeyframes().some((frame) => "clipPath" in frame)))
      );
    }),
  );
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference", colorScheme: "light" });
  await page.addInitScript(() => {
    if (!localStorage.getItem("fte-ssc-theme")) localStorage.setItem("fte-ssc-theme", "light");
  });
});

test("one coordinate navigation click works during the theme reveal and preserves the term", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?term=ay-2026-2027-first-semester");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  const link = page.locator('.public-nav a[href*="#documents"]');
  const point = await center(link);
  await activateTheme(page);
  await page.mouse.click(point.x, point.y);
  await expect(page).toHaveURL(/term=ay-2026-2027-first-semester#documents$/);
  await expect(page.locator("#documents")).toHaveAttribute("aria-labelledby");
  // The click writes the hash on one frame and restores section focus on
  // the next. Observe that completion without issuing another activation.
  await expect
    .poll(() =>
      page.locator("#documents").evaluate((section) => section.contains(document.activeElement)),
    )
    .toBe(true);
});

for (const key of ["Shift+Enter", "Shift+Space"]) {
  test(`keyboard ${key} restores following the system and keeps focus`, async ({ page }) => {
    await page.goto("/");
    await page.locator('[data-public-shell-ready="true"]').waitFor();
    const toggle = page.locator(".public-theme-toggle");
    await expect(toggle).toHaveAccessibleDescription(/Shift\+Enter or Shift\+Space/);
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.keyboard.press(key);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(toggle).toBeFocused();
    expect(await page.evaluate(() => localStorage.getItem("fte-ssc-theme"))).toBe("system");
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.reload();
    await page.locator('[data-public-shell-ready="true"]').waitFor();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  });
}

test("reduced motion switches immediately without a backdrop animation", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  await page.locator(".public-theme-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).not.toHaveAttribute("data-theme-transition");
  await expect(page.locator(".brand-backdrop")).toHaveCount(1);
});

for (const width of [1440, 390]) {
  for (const initial of ["light", "dark"] as const) {
    test(`backdrop reveal keeps live controls at ${width}px from ${initial}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((theme) => localStorage.setItem("fte-ssc-theme", theme), initial);
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto("/");
      await page.locator('[data-public-shell-ready="true"]').waitFor();
      await page.evaluate(() => document.fonts.ready);
      const directory = process.env.FTE_THEME_ARTIFACT_DIR;
      if (directory) {
        await mkdir(directory, { recursive: true });
        await page.screenshot({ path: join(directory, `${width}-${initial}-before.png`) });
      }
      await activateTheme(page);
      const timing = await page.locator("[data-brand-backdrop]").evaluate((backdrop) => {
        const animation = backdrop
          .getAnimations()
          .find((animation) =>
            (animation.effect as KeyframeEffect)
              .getKeyframes()
              .some((frame) => "clipPath" in frame),
          )!;
        const duration = animation.effect?.getTiming().duration;
        // Freeze only this visual witness; coordinate interaction tests run in real time.
        animation.pause();
        animation.currentTime = 180;
        return duration;
      });
      expect(timing).toBe(520);
      if (directory)
        await page.screenshot({ path: join(directory, `${width}-${initial}-during.png`) });
      await page.locator("[data-brand-backdrop]").evaluate(async (backdrop) => {
        const animation = backdrop
          .getAnimations()
          .find((animation) =>
            (animation.effect as KeyframeEffect)
              .getKeyframes()
              .some((frame) => "clipPath" in frame),
          )!;
        animation.play();
        await animation.finished;
      });
      await expect(page.locator(".brand-backdrop")).toHaveCount(1);
      await expect(page.locator("html")).toHaveAttribute(
        "data-theme",
        initial === "light" ? "dark" : "light",
      );
      await expect(page.locator("html")).not.toHaveAttribute("data-theme-transition");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      expect(errors).toEqual([]);
      if (directory)
        await page.screenshot({ path: join(directory, `${width}-${initial}-after.png`) });
    });
  }
}

test("one coordinate mobile menu click works during the theme reveal", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  const point = await center(menu);
  await activateTheme(page);
  await page.mouse.click(point.x, point.y);
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#public-mobile-menu")).toBeVisible();
});

test("one coordinate semester click works during the theme reveal", async ({ page }) => {
  await page.goto("/");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  const trigger = page.locator(".term-selector-trigger");
  const point = await center(trigger);
  await activateTheme(page);
  await page.mouse.click(point.x, point.y);
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("listbox")).toBeVisible();
});
