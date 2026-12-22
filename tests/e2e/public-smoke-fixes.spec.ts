import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { showFeedbackLauncher } from "./helpers/feedback-launcher";

const currentTerm = "ay-2026-2027-first-semester";
const pastTerm = "ay-2025-2026-second-semester";
const stories = [
  `/projects/project-basa?term=${currentTerm}`,
  `/projects/learning-access-toolkit?term=${currentTerm}`,
  `/projects/student-accessibility-wayfinding?term=${currentTerm}`,
  `/projects/peer-tutoring-circles?term=${pastTerm}`,
  `/events/future-teachers-learning-day?term=${currentTerm}`,
  `/events/reading-corners-open-house?term=${currentTerm}`,
  `/events/peer-mentors-workshop?term=${currentTerm}`,
  `/events/practice-teaching-reflections?term=${pastTerm}`,
];

for (const width of [1440, 390, 320]) {
  for (const theme of ["light", "dark"] as const) {
    test(`feedback contrast at ${width}px in ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.addInitScript((value) => localStorage.setItem("fte-ssc-theme", value), theme);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/");
      await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
      await (await showFeedbackLauncher(page)).click();
      const submit = page.getByRole("button", { name: "Send feedback", exact: true });
      await submit.scrollIntoViewIfNeeded();
      for (const state of ["normal", "hover", "focus"] as const) {
        await page.mouse.move(0, 0);
        if (state === "hover") await submit.hover();
        if (state === "focus") await submit.focus();
        await expect
          .poll(() =>
            submit.evaluate((element) => {
              const style = getComputedStyle(element);
              const luminance = (color: string) => {
                const rgb = color
                  .match(/[\d.]+/g)!
                  .slice(0, 3)
                  .map(Number);
                const linear = rgb.map((v) => {
                  const s = v / 255;
                  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
                });
                return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
              };
              const ink = luminance(style.color);
              const bg = luminance(style.backgroundColor);
              return (Math.max(ink, bg) + 0.05) / (Math.min(ink, bg) + 0.05);
            }),
          )
          .toBeGreaterThanOrEqual(4.5);
        if (theme === "dark") {
          const matchesPrimary = await submit.evaluate((element) => {
            const style = getComputedStyle(element);
            const probe = document.createElement("span");
            probe.style.backgroundColor = style.getPropertyValue("--ds-action-primary-bg");
            element.append(probe);
            const matches = getComputedStyle(probe).backgroundColor === style.backgroundColor;
            probe.remove();
            return matches;
          });
          expect(matchesPrimary).toBe(true);
        }
        const results = await new AxeBuilder({ page })
          .include("#public-feedback-dialog .feedback-submit")
          .withRules(["color-contrast"])
          .analyze();
        expect(results.violations).toEqual([]);
      }
    });
  }
}

for (const kind of ["projects", "events"]) {
  test(`past ${kind} listing retains the term through intent and navigation`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const missing: string[] = [];
    const termless: string[] = [];
    page.on("response", (response) => {
      if (response.status() === 404) missing.push(response.url());
    });
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith(`/${kind}/`) && url.searchParams.get("term") !== pastTerm) {
        termless.push(url.pathname + url.search);
      }
    });
    await page.goto(`/${kind}?term=${pastTerm}`);
    const link = page.locator(`a[href^="/${kind}/"]`).first();
    await expect(link).toHaveAttribute("href", new RegExp(`\\?term=${pastTerm}$`));
    await link.scrollIntoViewIfNeeded();
    await link.hover();
    await link.focus();
    await link.click();
    await expect(page).toHaveURL(new RegExp(`/${kind}/[^?]+\\?term=${pastTerm}$`));
    const story = page.locator(
      kind === "projects" ? "[data-project-story-page]" : "[data-event-article]",
    );
    await expect(story).toHaveAttribute("data-term", pastTerm);
    expect(missing).toEqual([]);
    expect(termless).toEqual([]);
  });
}

test.describe("story touch breadcrumbs", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  for (const theme of ["light", "dark"] as const) {
    test(`Home has a 44px hit target on every ${theme} story`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.addInitScript((value) => localStorage.setItem("fte-ssc-theme", value), theme);
      await page.emulateMedia({ reducedMotion: "reduce" });
      for (const path of stories) {
        await page.goto(path);
        await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
        const home = page
          .locator(".public-project-story-breadcrumb")
          .getByRole("link", { name: "Home", exact: true });
        await expect(home).toBeVisible();
        const box = await home.boundingBox();
        expect(box!.width, path).toBeGreaterThanOrEqual(44);
        expect(box!.height, path).toBeGreaterThanOrEqual(44);
        await expect
          .poll(
            () =>
              home.evaluate((element) => {
                const box = element.getBoundingClientRect();
                return element.contains(
                  document.elementFromPoint(box.x + 1, box.y + box.height / 2),
                );
              }),
            { message: path },
          )
          .toBe(true);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        );
        expect(overflow, path).toBe(false);
      }
    });
  }
});
