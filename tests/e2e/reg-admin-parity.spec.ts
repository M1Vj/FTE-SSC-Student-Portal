import { expect, test } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

for (const width of [1440, 390]) {
  for (const theme of ["light", "dark"] as const) {
    test(`admin touch parity at ${width}px in ${theme}`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce", colorScheme: theme });
      await page.addInitScript((value) => localStorage.setItem("fte-ssc-theme", value), theme);
      await adminLogin(page);
      const stage = process.env.REG_SHOT_STAGE ?? "after";
      const shots = process.env.REG_SCREENSHOT_DIR ?? "tmp/admin-loop/shots-REG";
      for (const surface of ["record", "settings", "term"]) {
        await page.goto(surface === "record" ? "/admin/records" : "/admin/settings#terms");
        if (surface === "record") {
          await page.getByRole("button", { name: "Add record", exact: true }).click();
        } else if (surface === "term") {
          await page
            .locator("#terms")
            .getByRole("button", { name: "Add term", exact: true })
            .click();
        }
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({
          path: `${shots}/${stage}-admin-${surface}-${width}-${theme}.png`,
          animations: "disabled",
        });
        if (surface !== "settings") {
          const dialog = page.locator("dialog[open]");
          await expect(dialog.getByRole("button", { name: "Close", exact: true })).toHaveCount(1);
          await page.keyboard.press("Escape");
          await expect(dialog).toHaveCount(0);
        }
      }
    });
  }
}
