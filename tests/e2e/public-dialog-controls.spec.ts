import { expect, test } from "@playwright/test";
import { showFeedbackLauncher } from "./helpers/feedback-launcher";

for (const width of [1440, 390]) {
  for (const theme of ["light", "dark"] as const) {
    for (const reducedMotion of ["no-preference", "reduce"] as const) {
      test(`public close controls at ${width}px, ${theme}, ${reducedMotion}`, async ({
        page,
        isMobile,
      }) => {
        test.skip(
          width === 1440 && isMobile,
          "Desktop close-control geometry requires a fine pointer",
        );
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ reducedMotion });
        await page.addInitScript((value) => localStorage.setItem("fte-ssc-theme", value), theme);
        await page.goto("/");
        await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();

        const surfaces = [
          { trigger: ".public-access-link", dialog: "#public-admin-login-dialog" },
          { trigger: "#feedback", dialog: "#public-feedback-dialog" },
          { trigger: ".officer-name-link", dialog: "#profileDialog" },
          { trigger: "[data-funds-explorer-trigger]", dialog: ".funds-explorer-dialog" },
        ];
        for (const surface of surfaces) {
          if (surface.dialog === "#public-admin-login-dialog" && width === 390) {
            await page.getByRole("button", { name: "Menu", exact: true }).click();
            await page.locator(".public-mobile-admin-trigger").click();
          } else if (surface.dialog === ".funds-explorer-dialog") {
            await page.getByRole("button", { name: /^All spending \(/ }).click();
          } else if (surface.trigger === "#feedback") {
            await (await showFeedbackLauncher(page)).click();
          } else {
            await page.locator(surface.trigger).first().click();
          }
          const dialog = page.locator(surface.dialog);
          await expect(dialog).toBeVisible();
          const close = dialog.getByRole("button", { name: "Close", exact: true });
          await expect(dialog.getByRole("button", { name: /^Close/ })).toHaveCount(1);
          const closeSize = width === 390 ? "44px" : "40px";
          await expect(close).toHaveCSS("width", closeSize);
          await expect(close).toHaveCSS("height", closeSize);
          await expect(close.locator("svg")).toHaveCSS("width", "20px");
          await expect(close.locator("svg")).toHaveCSS("height", "20px");
          if (surface.dialog === "#public-feedback-dialog") {
            const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
            await expect(cancel).toHaveCSS("border-top-style", "solid");
            const touch = await page.evaluate(
              () => matchMedia("(hover: none), (pointer: coarse), (max-width: 767px)").matches,
            );
            await expect(cancel).toHaveCSS("height", touch ? "44px" : "40px");
            await cancel.click();
            await expect(dialog).toBeHidden();
            await (await showFeedbackLauncher(page)).click();
            await expect(dialog).toBeVisible();
          }
          if (surface.dialog === "#public-admin-login-dialog") {
            await expect(dialog).toHaveAccessibleName("Admin sign in");
            await expect(dialog).not.toHaveAttribute("aria-describedby");
            await expect(dialog.locator(".feedback-description")).toHaveCount(0);
            await expect(dialog.getByLabel("Email or username", { exact: true })).toBeVisible();
          }
          await close.click();
          await expect(dialog).toBeHidden();
          if (surface.dialog === "#public-admin-login-dialog" && width === 390) {
            await page.getByRole("button", { name: "Menu", exact: true }).click();
            await page.locator(".public-mobile-admin-trigger").click();
          } else if (surface.dialog === ".funds-explorer-dialog") {
            await page.getByRole("button", { name: /^All spending \(/ }).click();
          } else if (surface.trigger === "#feedback") {
            await (await showFeedbackLauncher(page)).click();
          } else {
            await page.locator(surface.trigger).first().click();
          }
          await expect(dialog).toBeVisible();
          await page.keyboard.press("Escape");
          await expect(dialog).toBeHidden();
        }
      });
    }
  }
}

test("access keeps only the short password recovery note", async ({ page }) => {
  await page.goto("/access");
  await expect(page.getByRole("heading", { name: "Admin sign in", exact: true })).toBeVisible();
  await expect(page.locator(".public-access-entry-panel-heading p")).toHaveCount(0);
  await expect(page.locator(".public-access-form-notice")).toHaveText(
    "Forgot your password? Ask your council's tech lead.",
  );
});

test.describe("touch actions", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 900 } });

  test("feedback actions and Close are 44px on touch", async ({ page }) => {
    await page.goto("/");
    await (await showFeedbackLauncher(page)).click();
    const dialog = page.locator("#public-feedback-dialog");
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toHaveCSS(
      "height",
      "44px",
    );
    await expect(dialog.getByRole("button", { name: "Send feedback", exact: true })).toHaveCSS(
      "height",
      "44px",
    );
    await expect(dialog.getByRole("button", { name: "Close", exact: true })).toHaveCSS(
      "height",
      "44px",
    );
  });
});
