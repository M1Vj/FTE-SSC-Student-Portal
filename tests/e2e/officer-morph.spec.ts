import { expect, test } from "@playwright/test";

test("officer morph keeps the dark card frame and starts closing immediately", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fte-ssc-theme", "dark"));
  await page.goto("/#officers");
  const source = page.locator("#officersRail .officer-card[data-index='0']");
  await source.evaluate((card) => card.scrollIntoView({ behavior: "instant", block: "center" }));
  await expect(source.locator(".portrait-wrap")).toBeVisible();
  const identity = source.locator(".portrait-wrap img, .portrait-wrap .officer-initials");
  await expect(identity).toHaveCount(1);
  await expect(identity).toBeVisible();
  const dialog = page.locator("#profileDialog");
  const sourceFrame = await dialog.evaluate((card) => ({
    border: getComputedStyle(card).borderTopColor,
    inset: getComputedStyle(card, "::after").boxShadow,
  }));
  await source.locator(".officer-name-link").click();
  const clone = dialog.locator(".officer-morph-surface");
  await expect(clone).toBeVisible();
  await expect
    .poll(() => clone.evaluate((card) => getComputedStyle(card).borderTopColor))
    .toBe(sourceFrame.border);
  await expect
    .poll(() => clone.evaluate((card) => getComputedStyle(card, "::after").boxShadow))
    .toBe(sourceFrame.inset);

  await expect(dialog).toHaveAttribute("data-morph-phase", "opening");
  await expect(dialog).toHaveAttribute("data-morph-phase", "open", { timeout: 2000 });
  const closeStart = await page.evaluate(() => {
    document.querySelector<HTMLButtonElement>("#dialogClose")?.click();
    const card = document.querySelector<HTMLElement>("#profileDialog .officer-morph-surface");
    return {
      border: card ? getComputedStyle(card).borderTopColor : null,
      hasPositionMorph: Boolean(
        card
          ?.getAnimations()
          .some((animation) =>
            (animation.effect as KeyframeEffect | null)
              ?.getKeyframes()
              .some((frame) => "transform" in frame),
          ),
      ),
    };
  });
  expect(closeStart.border).toBe(sourceFrame.border);
  expect(closeStart.hasPositionMorph).toBe(true);
  await expect(dialog).not.toHaveAttribute("open", "", { timeout: 2000 });
  await expect(source).toBeVisible();
});

test("officer profile opens and closes without a morph under reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#officers");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  const source = page.locator("#officersRail .officer-card[data-index='0']");
  const trigger = source.locator(".officer-name-link");
  await trigger.focus();
  await trigger.press("Enter");
  const dialog = page.locator("#profileDialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".officer-morph-surface, .officer-morph-photo")).toHaveCount(0);
  await expect(dialog.locator("#dialogClose")).toBeFocused();
  await dialog.locator("#dialogClose").press("Escape");
  await expect(dialog).not.toHaveAttribute("open", "");
  await expect(source).toBeVisible();
  await expect(trigger).toBeFocused();
});
