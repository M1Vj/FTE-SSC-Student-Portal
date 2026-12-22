import { test, expect } from "@playwright/test";
import { showFeedbackLauncher } from "./helpers/feedback-launcher";

test("R2 mobile sheet headings and close controls retain contrast", async ({ page }) => {
  test.setTimeout(90_000);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ["light", "dark"]) {
      await page.goto("/", { waitUntil: "networkidle" });
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t;
        localStorage.setItem("fte-ssc-theme", t);
      }, theme);
      for (const kind of ["feedback", "admin"]) {
        if (kind === "feedback") await (await showFeedbackLauncher(page)).click();
        else {
          await page.locator(".public-menu-trigger").click();
          await page.locator(".public-admin-login-trigger:visible").click();
        }
        const dialog = page.locator(
          kind === "feedback" ? "#public-feedback-dialog" : ".public-admin-login-dialog[open]",
        );
        await expect(dialog).toHaveAttribute("data-morph-phase", "open");
        const contrasts = await dialog.evaluate((d) => {
          const head = d.querySelector<HTMLElement>(".feedback-head")!;
          const lum = (color: string) => {
            const rgb = color
              .match(/[\d.]+/g)!
              .slice(0, 3)
              .map(Number)
              .map((v) => v / 255)
              .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
            return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
          };
          return Array.from(head.querySelectorAll<HTMLElement>("h2,.feedback-close")).map((el) => {
            const a = lum(getComputedStyle(el).color),
              b = lum(getComputedStyle(head).backgroundColor);
            return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          });
        });
        expect(contrasts.length).toBe(2);
        contrasts.forEach((ratio) =>
          expect(ratio, `${width}/${theme}/${kind}`).toBeGreaterThanOrEqual(4.5),
        );
        await dialog.locator(".feedback-close").click();
        await expect(dialog).not.toBeVisible();
        if (kind === "admin") await page.keyboard.press("Escape");
      }
    }
  }
});
