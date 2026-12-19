import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { adminLogin } from "./helpers/admin-login.mjs";

test.describe("wide coarse-pointer controls", () => {
  test.use({ hasTouch: true, viewport: { width: 1440, height: 900 } });

  test("public dialog closes grow on touch without adding landmarks", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
    for (const trigger of [".public-access-link", "#feedback", ".officer-name-link"]) {
      await page.locator(trigger).first().click();
      const dialog = page.locator("dialog[open]");
      const close = dialog.getByRole("button", { name: "Close", exact: true });
      await expect(close).toHaveCSS("width", "44px");
      await expect(close).toHaveCSS("height", "44px");
      await expect(dialog.getByRole("banner")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    }
  });

  test("admin dialog closes grow on touch and actions stay outside page landmarks", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await adminLogin(page);
    await page.goto("/admin/records");
    await page.getByRole("button", { name: "Add record", exact: true }).click();
    const dialog = page.locator("dialog[open]");
    await expect(dialog.getByRole("button", { name: "Close", exact: true })).toHaveCSS(
      "width",
      "44px",
    );
    await expect(dialog.getByRole("banner")).toHaveCount(0);
    await expect(dialog.getByRole("contentinfo")).toHaveCount(0);
    const axe = await new AxeBuilder({ page })
      .include("dialog[open]")
      .withRules(["landmark-no-duplicate-banner", "landmark-no-duplicate-contentinfo"])
      .analyze();
    expect(axe.violations).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });
});

for (const width of [1440, 390]) {
  for (const theme of ["light", "dark"] as const) {
    test(`toggle labels preserve artwork and keyboard behavior at ${width}px in ${theme}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce", colorScheme: theme });
      await page.addInitScript((value) => localStorage.setItem("fte-ssc-theme", value), theme);
      await adminLogin(page);
      await page.goto("/admin/ui-kit");
      await page.evaluate(() => document.fonts.ready);
      const shots = process.env.REG_SCREENSHOT_DIR ?? "tmp/admin-loop/shots-REG";
      for (const id of ["kit-checkbox", "kit-switch"]) {
        const input = page.locator(`#${id}`);
        const target = page.locator(`label.admin-kit-field__toggle-target[for="${id}"]`);
        const field = target.locator("..");
        await expect(input).toHaveAccessibleName(/\S/);
        await field.scrollIntoViewIfNeeded();
        await target.evaluate((label) => (label.style.display = "contents"));
        const unwrapped = await input.boundingBox();
        await field.screenshot({
          path: `${shots}/reconstructed-before-${id}-${width}-${theme}.png`,
        });
        await target.evaluate((label) => label.style.removeProperty("display"));
        expect(await input.boundingBox()).toEqual(unwrapped);
        await field.screenshot({ path: `${shots}/after-${id}-${width}-${theme}.png` });
        const box = (await target.boundingBox())!;
        if (width === 390) {
          expect(box.width).toBeGreaterThanOrEqual(44);
          expect(box.height).toBeGreaterThanOrEqual(44);
        }
        const before = await input.isChecked();
        await target.click({ position: { x: box.width - 2, y: 2 } });
        await expect(input).toBeChecked({ checked: !before });
        await input.focus();
        await page.keyboard.press("Space");
        await expect(input).toBeChecked({ checked: before });
        const visual = (await input.boundingBox())!;
        expect(visual.height).toBe(id === "kit-checkbox" ? 18 : 24);
      }
    });
  }
}

test("document and spending dialog headers do not create page landmarks", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
  for (const name of [/^View document for/, /^All spending \(/]) {
    await page.getByRole("button", { name }).first().click();
    const dialog = page.locator("dialog[open]");
    await expect(dialog.getByRole("banner")).toHaveCount(0);
    await expect(dialog.getByRole("contentinfo")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }
});

test("dense SDG rows keep checkbox order and native disabled semantics", async ({ page }) => {
  test.setTimeout(60_000);
  await adminLogin(page);
  for (const width of [1440, 390]) {
    for (const theme of ["light", "dark"] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce", colorScheme: theme });
      await page.addInitScript((value) => localStorage.setItem("fte-ssc-theme", value), theme);
      await page.goto("/admin/projects/project-basa/edit");
      const row = page.locator(".project-editor-sdg-row").first();
      const input = row.getByRole("checkbox");
      const label = row.locator(".admin-kit-field__label");
      await row.scrollIntoViewIfNeeded();
      const inputBox = (await input.boundingBox())!;
      const labelBox = (await label.boundingBox())!;
      expect(inputBox.x + inputBox.width).toBeLessThanOrEqual(labelBox.x);
      await expect(row.locator(".admin-kit-field__toggle-target")).toHaveCSS("display", "contents");
      const checked = await input.isChecked();
      await expect(input).toBeDisabled();
      await label.evaluate((element: HTMLLabelElement) => element.click());
      await expect(input).toBeChecked({ checked });
    }
  }
});
