import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { testTempPath } from "../fixtures/temporary-directory";
import { adminLogin } from "./helpers/admin-login.mjs";
import { selectSettingsTab } from "./helpers/settings-tabs";

test("Back within settings preserves the draft on Stay and discards it on Leave", async ({
  page,
}) => {
  expect(await adminLogin(page)).toBe(true);
  await page.goto("/admin/settings?tab=homepage");
  const headline = page.locator("#settings-heroHeadline");
  await expect(headline).toBeEnabled();
  const initial = await headline.inputValue();
  await headline.fill("Unsaved draft for the Back test");
  await selectSettingsTab(page, "Footer");
  const dialog = page.getByRole("dialog", { name: "Leave without saving?" });
  await page.goBack();
  await expect(dialog.getByRole("button", { name: "Leave" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Stay" }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\?tab=footer$/);
  await expect(headline).toHaveValue("Unsaved draft for the Back test");
  await page.goBack();
  await dialog.getByRole("button", { name: "Leave" }).click();
  await expect(page).toHaveURL(/\?tab=homepage$/);
  await expect(headline).toBeVisible();
  await expect(headline).toHaveValue(initial);
  await expect(page.locator(".admin-settings-savebar")).toHaveCount(0);
});

test("confirmed reset stays exclusive until Save or Discard (#79)", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fte-admin-tours-off", "1"));
  expect(await adminLogin(page, "http://localhost:3002")).toBe(true);
  await page.goto("/admin/settings");
  const before = await page.locator('[name="boardTitle"]').inputValue();
  await selectSettingsTab(page, "History");
  const reset = "Reset public homepage & lists";
  await page.getByRole("button", { name: reset, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: reset + "?", exact: true });
  await expect(dialog).toContainText(
    "Saved list options and the attendance privacy notice stay unchanged",
  );
  await dialog.getByRole("button", { name: reset, exact: true }).click();
  await expect(dialog).toBeHidden();
  const shots = testTempPath("fte-orc/reviews");
  await mkdir(shots, { recursive: true });
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const status = page.locator(".admin-settings-savebar > [role=status]");
      await status.scrollIntoViewIfNeeded();
      const geometry = await status.evaluate((node) => {
        const bar = node.parentElement!;
        const style = getComputedStyle(node);
        const barBox = bar.getBoundingClientRect();
        return {
          leftInset:
            node.getBoundingClientRect().left + parseFloat(style.paddingLeft) - barBox.left,
          fontSize: style.fontSize,
          lineHeight: style.lineHeight,
          overflow: bar.scrollWidth - bar.clientWidth,
        };
      });
      expect(geometry.leftInset).toBe(20);
      expect(geometry.fontSize).toBe("13px");
      expect(geometry.lineHeight).toBe("18px");
      expect(geometry.overflow).toBeLessThanOrEqual(1);
      const path = `${shots}/main-r5-settings-reset-${width}-${theme}.png`;
      await page.locator(".admin-settings-savebar").screenshot({ path });
    }
  }
  await expect(page.locator('[name="resetAll"]')).toHaveValue("true");
  await expect(
    page.getByRole("group", { name: "Public site settings", includeHidden: true }),
  ).toHaveJSProperty("inert", true);
  expect(
    await page
      .locator("form:has([name=boardTitle])")
      .evaluate((form) => new FormData(form as HTMLFormElement).get("boardTitle")),
  ).toBeTruthy();
  await expect(page.getByRole("button", { name: "Save changes", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Discard unsaved changes?" })
    .getByRole("button", { name: "Discard", exact: true })
    .click();
  await selectSettingsTab(page, "Footer");
  await expect(page.locator('[name="boardTitle"]')).toBeEnabled();
  await expect(
    page.getByRole("group", { name: "Public site settings", includeHidden: true }),
  ).toHaveJSProperty("inert", false);
  await expect(page.locator('[name="boardTitle"]')).toHaveValue(before);
  await expect(page.locator('[name="resetAll"]')).toHaveValue("false");
});
