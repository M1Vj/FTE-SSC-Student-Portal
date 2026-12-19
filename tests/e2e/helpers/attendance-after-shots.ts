import { appendFileSync, mkdirSync } from "node:fs";
import { test, type Page } from "@playwright/test";

export async function attendanceAfterShots(page: Page, state: string) {
  const directory = process.env.ATT_FIX_SHOTS;
  if (!directory || test.info().project.name !== "chromium") return;
  mkdirSync(directory, { recursive: true });
  const viewport = page.viewportSize();
  const previousTheme = await page.evaluate(() => document.documentElement.dataset.theme);
  try {
    for (const width of [390, 1280]) {
      for (const theme of ["light", "dark"]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate((value) => {
          document.documentElement.dataset.theme = value;
        }, theme);
        const file = `${state}-${width}-${theme}.png`;
        await page.screenshot({ path: `${directory}/${file}`, fullPage: true });
        appendFileSync(
          `${directory}/manifest.jsonl`,
          `${JSON.stringify({ file, url: page.url(), state, width, theme })}\n`,
        );
      }
    }
  } finally {
    await page.evaluate((value) => {
      if (value === undefined) delete document.documentElement.dataset.theme;
      else document.documentElement.dataset.theme = value;
    }, previousTheme);
    if (viewport) await page.setViewportSize(viewport);
  }
}
