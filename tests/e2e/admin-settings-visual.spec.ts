import { expect, test, type Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { selectSettingsTab } from "./helpers/settings-tabs";

test.use({ trace: "off", screenshot: "off", video: "off" });

async function login(page: Page) {
  const helper = (await import(new URL("./helpers/admin-login.mjs", import.meta.url).href)) as {
    adminLogin: (page: Page, base: string) => Promise<boolean>;
  };
  expect(await helper.adminLogin(page, "http://localhost:3002")).toBe(true);
}

test("settings page and dialogs fit the complete visual matrix", async ({ page }, info) => {
  test.setTimeout(240_000);
  await login(page);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.addInitScript((value) => localStorage.setItem("fte-ssc-theme", value), theme);
    for (const width of [1440, 834, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/admin/settings");
      const screenshot = async (state: string) => {
        if (info.project.name === "chromium")
          await page.screenshot({
            path: `tmp/admin-loop/shots-SET/settings-${state}-${width}-${theme}.png`,
            fullPage: state === "page",
          });
      };
      await expect(
        page.getByRole("heading", { level: 1, name: "Settings", exact: true }),
      ).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(1);
      await screenshot("page");
      // Whole-page axe at every width, not just inside dialogs: the form,
      // summary, live preview and recent-changes list are only in view here.
      for (const id of ["homepage-hero", "footer"]) {
        await selectSettingsTab(page, id === "footer" ? "Footer" : "Homepage");
        const card = page.locator(`#${id}`);
        await card.scrollIntoViewIfNeeded();
        if (info.project.name === "chromium")
          await card.screenshot({
            path: `tmp/admin-loop/shots-SET/settings-${id}-${width}-${theme}.png`,
          });
      }
      const pageAudit = await new AxeBuilder({ page }).include(".admin-settings").analyze();
      expect(
        pageAudit.violations,
        `axe violations on the settings page at ${width}px ${theme}: ${JSON.stringify(
          pageAudit.violations.map((v) => `${v.id}(${v.impact})`),
        )}`,
      ).toEqual([]);
      await selectSettingsTab(page, "History");
      await page
        .getByRole("button", { name: "Reset public homepage & lists", exact: true })
        .click();
      const reset = page.getByRole("dialog", {
        name: "Reset public homepage & lists?",
        exact: true,
      });
      await expect(reset).toBeVisible();
      await screenshot("reset");
      expect((await new AxeBuilder({ page }).include("dialog[open]").analyze()).violations).toEqual(
        [],
      );
      await reset.getByRole("button", { name: "Cancel", exact: true }).click();
      await selectSettingsTab(page, "Footer");
      const field = page.getByLabel("Footer statement line 4");
      const original = await field.inputValue();
      await field.fill(original === "service." ? "leadership." : "service.");
      await expect(page.getByRole("status").filter({ hasText: "Unsaved changes" })).toBeVisible();
      await screenshot("dirty");
      await page.getByRole("button", { name: "Discard", exact: true }).click();
      const discard = page.getByRole("dialog", { name: "Discard unsaved changes?", exact: true });
      await expect(discard).toBeVisible();
      await screenshot("discard");
      expect((await new AxeBuilder({ page }).include("dialog[open]").analyze()).violations).toEqual(
        [],
      );
      await discard.getByRole("button", { name: "Discard", exact: true }).click();
      await expect(field).toHaveValue(original);
    }
  }
  expect(errors).toEqual([]);
});
