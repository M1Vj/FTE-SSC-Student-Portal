import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { testTempPath } from "../fixtures/temporary-directory";

async function calendar(page: Page, query = "date=2026-09-14") {
  await page.addInitScript(() => {
    localStorage.setItem("fte-admin-meetings-view", "calendar");
    localStorage.setItem("fte-admin-tours-off", "1");
  });
  const helper = await import(new URL("./helpers/admin-login.mjs", import.meta.url).href);
  await helper.adminLogin(page);
  await page.goto(`/admin/meetings?${query}`);
  await expect(page.locator(".meetings-view")).toHaveAttribute("data-ready", "true");
}

test("calendar screenshots retain the design in both themes and widths", async ({ page }) => {
  await calendar(page);
  const shots = testTempPath("fte-orc/perf/FIX5/shots");
  await mkdir(shots, { recursive: true });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
      }, theme);
      await page.locator(".meetings-calendar").screenshot({
        path: `${shots}/${process.env.FIX5_PHASE ?? "after"}-calendar-${width}-${theme}.png`,
      });
    }
  }
});

test("calendar shows past meetings and ignores list date filters", async ({ page, isMobile }) => {
  test.skip(isMobile, "Inline calendar chips describe the desktop calendar");
  await page.setViewportSize({ width: 1440, height: 900 });
  await calendar(page);
  const day = page.locator('[data-date="2026-09-14"]');
  await expect(day.locator(".meetings-calendar-date")).toHaveAttribute("data-past-empty", "false");
  await expect(page.locator('[data-date="2026-09-07"] .meetings-calendar-chip')).toHaveCount(1);
  await day.locator(".meetings-calendar-date").click();
  await expect(page.getByRole("dialog", { name: "Council meeting", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Council meeting", exact: true })).toBeHidden();
  await page.getByRole("button", { name: /^Filter/ }).click();
  const filters = page.getByRole("dialog", { name: /Filter/ });
  await expect(filters).toBeVisible();
  await expect(filters.getByRole("radio", { name: "Upcoming", exact: true })).toHaveCount(0);
  await expect(filters.getByRole("checkbox", { name: /Regular/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "List", exact: true }).click();
  await page.getByRole("button", { name: /^Filter/ }).click();
  await expect(filters.getByRole("radio", { name: "Upcoming", exact: true })).toBeChecked();
});

test("clicking an adjacent-month date preserves one in-month tab stop", async ({ page }) => {
  await calendar(page);
  const selected = page.locator('.meetings-calendar-cell[aria-selected="true"]');
  const initial = await selected.getAttribute("data-date");
  await page
    .locator('.meetings-calendar-cell[data-outside="true"] .meetings-calendar-date')
    .first()
    .click({ force: true });
  await expect(selected).toHaveAttribute("data-date", initial!);
  const stop = page.locator(
    '.meetings-calendar-cell[data-outside="false"] .meetings-calendar-date[tabindex="0"]',
  );
  await expect(stop).toHaveCount(1);
  await page.getByRole("button", { name: "Next month", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect
    .poll(() => page.getByRole("grid").evaluate((grid) => grid.contains(document.activeElement)))
    .toBe(true);
});
