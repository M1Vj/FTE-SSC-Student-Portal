import { expect, type Page } from "@playwright/test";
import { appendFile, mkdir } from "node:fs/promises";
import { testTempPath } from "../../fixtures/temporary-directory";

const directory = process.env.SVC_FINAL_SHOTS ?? testTempPath("fte-orc/fix-paymoney/shots");
export async function moneyShots(page: Page, state: string, prepare?: () => Promise<void>) {
  await mkdir(directory, { recursive: true });
  const viewport = page.viewportSize();
  const originalTheme = await page.locator("html").getAttribute("data-theme");
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const theme of ["light", "dark"]) {
      await page.evaluate(
        (value) => document.documentElement.setAttribute("data-theme", value),
        theme,
      );
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await page.evaluate(() => document.fonts.ready);
      await prepare?.();
      const file = `${state}-${width}-${theme}.png`;
      await page.screenshot({
        path: `${directory}/${file}`,
        fullPage: true,
        animations: "disabled",
      });
      await appendFile(
        `${directory}/manifest.jsonl`,
        JSON.stringify({ file, url: page.url(), state, width, theme }) + "\n",
      );
    }
  }
  if (viewport) await page.setViewportSize(viewport);
  await page.evaluate((value) => {
    if (value === null) document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", value);
  }, originalTheme);
}
