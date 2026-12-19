import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const activeCard = (page: Page) => page.locator('#projectRail article[data-active="true"]');
const disclosure = (page: Page) => activeCard(page).locator(".project-card-disclosure");

async function ready(page: Page) {
  await page.goto("/#projects");
  await expect(page.locator(".project-showcase-track")).toHaveAttribute(
    "data-motion-ready",
    "true",
  );
  await expect(page.locator("html")).not.toHaveAttribute("data-pending-section-hash", /.+/);
  await page.evaluate(async () => {
    await document.fonts.ready;
    document
      .querySelector("#projectRail")!
      .scrollIntoView({ behavior: "instant", block: "center" });
  });
  await expect(page.locator("#projectRail")).toHaveAttribute("data-moving", "false");
}

for (const width of [1440, 390]) {
  test(`Given ${width}px, only the visible disclosure enters the card tab sequence after every step`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await ready(page);
    for (const button of ["Next project", "Next project", "Next project", "Previous project"]) {
      await page.getByRole("button", { name: button, exact: true }).click();
      await expect(page.locator("#projectRail")).toHaveAttribute("data-moving", "false");
      await expect(page.locator('#projectRail .project-card-disclosure[tabindex="0"]')).toHaveCount(
        1,
      );
      await expect(disclosure(page)).toHaveAttribute("tabindex", "0");
      await expect(page.locator('#projectRail article[tabindex="0"]')).toHaveCount(0);
    }
    await activeCard(page).evaluate((card) =>
      card.scrollIntoView({ behavior: "instant", block: "center" }),
    );
    await page.getByRole("button", { name: "Next project", exact: true }).focus();
    await page.keyboard.press("Tab");
    await expect(disclosure(page)).toBeFocused();
    await expect
      .poll(async () => {
        const rect = await disclosure(page).boundingBox();
        return rect ? rect.y + rect.height : Infinity;
      })
      .toBeLessThanOrEqual(900);
    const rect = await disclosure(page).boundingBox();
    expect(rect!.x).toBeGreaterThanOrEqual(0);
    expect(rect!.x + rect!.width).toBeLessThanOrEqual(width);
    expect(rect!.y).toBeGreaterThanOrEqual(0);
    expect(rect!.y + rect!.height).toBeLessThanOrEqual(900);
    await page.keyboard.press("ArrowRight");
    await expect(page.locator("#projectRail")).toHaveAttribute("data-moving", "false");
    await expect(disclosure(page)).toBeFocused();
  });

  test(`Given ${width}px, disclosure has a title, state and existing controlled content; the story is a separate link`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await ready(page);
    const title = (await activeCard(page).locator(".card-title").innerText())
      .replace("↗", "")
      .trim();
    await page.locator("#nextBtn").focus();
    await page.keyboard.press("Tab");
    await expect(disclosure(page)).toBeFocused();
    await expect(disclosure(page)).toHaveRole("button");
    await expect(disclosure(page)).toHaveAccessibleName(`${title}, details`);
    await expect(disclosure(page)).toHaveAttribute("aria-expanded", "false");
    const controls = (await disclosure(page).getAttribute("aria-controls"))!.split(" ");
    expect(controls.length).toBeGreaterThan(0);
    for (const id of controls)
      expect(await page.evaluate((id) => !!document.getElementById(id), id)).toBe(true);
    await page.keyboard.press("Enter");
    await expect(activeCard(page)).toHaveAttribute("data-details-open", "true");
    await expect(disclosure(page)).toHaveAttribute("aria-expanded", "true");
    await expect(activeCard(page).locator(".card-summary")).toHaveAttribute("aria-hidden", "false");
    await page.keyboard.press("Enter");
    await expect(disclosure(page)).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Space");
    await expect(disclosure(page)).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(disclosure(page)).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Tab");
    const story = activeCard(page).locator(".project-card-title-link");
    await expect(story).toBeFocused();
    expect(await story.evaluate((link) => !!link.closest("button"))).toBe(false);
    const href = await story.getAttribute("href");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL((url) => `${url.pathname}${url.search}` === href);
  });

  test(`Given ${width}px, keyboard term selection restores the committed trigger and Escape still returns focus`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const trigger = page.locator(".term-selector-trigger");
    for (let i = 0; i < 40 && !(await trigger.evaluate((el) => el === document.activeElement)); i++)
      await page.keyboard.press("Tab");
    await expect(trigger).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listbox")).toBeFocused();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await expect(page.locator("#hero")).toHaveAttribute(
      "data-term",
      "ay-2025-2026-second-semester",
    );
    await expect(trigger).toBeFocused();
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest("header"))).toBe(true);
    await trigger.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  });
}

test("Given reduced motion, a step keeps its existing short finite clock and a working disclosure", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await ready(page);
  const durations = await page.locator("#nextBtn").evaluate((button) => {
    (button as HTMLButtonElement).click();
    return document
      .querySelector(".project-showcase-track")!
      .getAnimations()
      .map((a) => a.effect!.getTiming().duration);
  });
  expect(durations).toEqual([180]);
  await expect(page.locator("#projectRail")).toHaveAttribute("data-moving", "false");
  await disclosure(page).click({ position: { x: 80, y: 110 } });
  await expect(disclosure(page)).toHaveAttribute("aria-expanded", "true");
});

test("Given closed and open project info, home has no axe violations", async ({ page }) => {
  await ready(page);
  for (const open of [false, true]) {
    if (open) await disclosure(page).click({ position: { x: 80, y: 110 } });
    await page.evaluate(async () => {
      await Promise.all(
        document
          .getAnimations()
          .filter(
            (animation) =>
              animation.timeline === document.timeline &&
              animation.playState === "running" &&
              Number.isFinite(animation.effect?.getComputedTiming().endTime),
          )
          .map((animation) => animation.finished.catch(() => undefined)),
      );
    });
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  }
});
