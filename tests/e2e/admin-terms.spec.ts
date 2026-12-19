import { randomInt } from "node:crypto";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";
import { withCorrections } from "./helpers/corrections.mjs";
import AxeBuilder from "@axe-core/playwright";
import { academicYearLabel } from "../../src/domain/project-story-label";

test.describe.configure({ mode: "default" });
test.setTimeout(180_000);
const shots = "tmp/admin-loop/shots-TERMS";
const widths = [1440, 834, 390, 320];
async function matrix(page: Page, state: string) {
  mkdirSync(shots, { recursive: true });
  const viewport = page.viewportSize();
  const previousTheme = await page.evaluate(() => document.documentElement.dataset.theme);
  try {
    for (const theme of ["light", "dark"])
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate((theme) => {
          document.documentElement.dataset.theme = theme;
          localStorage.setItem("fte-ssc-theme", theme);
        }, theme);
        const target = state === "terms" ? page.locator("#terms") : page.getByRole("dialog").last();
        await expect(target).toBeVisible();
        if (state === "terms") {
          const height = await target.evaluate((element) => element.getBoundingClientRect().height);
          // Keep the whole card inside the viewport so fixed shell chrome cannot
          // cover rows during the element capture. The requested width is retained.
          await page.setViewportSize({ width, height: Math.ceil(height) + 240 });
        }
        await target.screenshot({
          path: `${shots}/${state}-${width}-${theme}.png`,
          animations: "disabled",
        });
      }
  } finally {
    if (viewport) await page.setViewportSize(viewport);
    await page.evaluate((theme) => {
      if (theme) {
        document.documentElement.dataset.theme = theme;
        localStorage.setItem("fte-ssc-theme", theme);
      }
    }, previousTheme);
  }
}
async function save(page: Page, label: string) {
  const dialog = page.getByRole("dialog");
  const response = page.waitForResponse(
    (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/admin/settings",
  );
  await dialog.getByRole("button", { name: label, exact: true }).click();
  expect((await response).ok()).toBe(true);
  await expect(dialog).toHaveCount(0);
}
async function pickTerm(page: Page, id: string) {
  await page.locator(".admin-term-picker-trigger").click();
  await page.locator(`[data-term-option="${id}"]`).click();
  await expect(page.locator("#terms [data-term-id]")).toHaveAttribute("data-term-id", id);
}
test("draft → publish → current → archive → restore, stale edits, current-term protection and all Terms dialogs", async ({
  page,
  context,
}, info) => {
  await page.addInitScript(() => localStorage.setItem("fte-admin-tours-off", "1"));
  page.setDefaultTimeout(15000);
  page.on("dialog", (d) => d.accept());
  expect(await adminLogin(page, "http://localhost:3002")).toBe(true);
  await page.goto("/admin/settings#terms");
  const original = await page
    .locator("#terms [data-term-id]")
    .filter({ has: page.getByText("Current", { exact: true }) })
    .getAttribute("data-term-id");
  expect(original).toBeTruthy();
  let year = randomInt(3500, 6000);
  while (
    await page
      .locator("#terms")
      .getByText(`AY ${year}-${year + 1} · First Semester`, { exact: false })
      .count()
  )
    year++;
  const label = `zz-TERMS-${info.project.name}-${Date.now()}`;
  const id = `TERM-${year}-${year + 1}-FIRST`;
  const row = page.locator(`[data-term-id="${id}"]`);
  const originalRow = page.locator(`[data-term-id="${original}"]`);
  const screenshot = info.project.name === "chromium";
  let created = false;
  try {
    if (screenshot) await matrix(page, "terms");
    await page.locator("#terms").getByRole("button", { name: "Add term", exact: true }).click();
    await page.getByLabel("Term name / label", { exact: false }).fill(label + " unsaved");
    await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
    await expect(
      page
        .getByRole("dialog")
        .getByRole("heading", { name: "Discard unsaved term changes?", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(1);
    if (screenshot) await matrix(page, "discard-close");
    const dialog = page.getByRole("dialog");
    const discardTitle = dialog.getByRole("heading", {
      name: "Discard unsaved term changes?",
      exact: true,
    });
    const keepEditing = dialog.getByRole("button", { name: "Keep editing", exact: true });
    const discardChanges = dialog.getByRole("button", { name: "Discard changes", exact: true });
    await expect(keepEditing).toBeFocused();
    await keepEditing.click();
    await expect(page.getByLabel("Term name / label", { exact: false })).toHaveValue(
      label + " unsaved",
    );
    await page.keyboard.press("Escape");
    await expect(discardTitle).toBeVisible();
    await expect(keepEditing).toBeFocused();
    await expect(discardChanges).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByLabel("Term name / label", { exact: false })).toHaveValue(
      label + " unsaved",
    );
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(discardTitle).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await expect(keepEditing).toBeFocused();
    if (screenshot) await matrix(page, "discard-cancel");
    await keepEditing.click();
    await expect(page.getByLabel("Term name / label", { exact: false })).toHaveValue(
      label + " unsaved",
    );
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await discardChanges.click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.locator("#terms").getByRole("button", { name: "Add term", exact: true }).click();
    await page.getByLabel("Term name / label", { exact: false }).fill(label);
    await page.getByLabel("School year", { exact: false }).fill(`${year}-${year + 1}`);
    await page.getByLabel("Start date", { exact: false }).fill(`${year}-08-01`);
    await page.getByLabel("End date", { exact: false }).fill(`${year}-12-01`);
    if (screenshot) await matrix(page, "add");
    await save(page, "Add term");
    created = true;
    await expect(row).toContainText("Draft");
    await expect(row.getByRole("button", { name: "Set as current", exact: true })).toHaveCount(0);
    const publicPage = await context.newPage();
    await publicPage.goto("/");
    await publicPage.locator(".term-selector-trigger").click();
    await expect(
      publicPage
        .getByRole("group", { name: `AY ${academicYearLabel(`${year}-${year + 1}`)}`, exact: true })
        .getByRole("option"),
    ).toHaveCount(0);
    await publicPage.close();
    // Two independently authorized reads: the second must retain its stale draft.
    const stale = await context.newPage();
    stale.on("dialog", (d) => d.accept());
    await stale.goto("/admin/settings#terms");
    await pickTerm(stale, id);
    await stale
      .locator(`[data-term-id="${id}"]`)
      .getByRole("button", { name: "Edit", exact: true })
      .click();
    await stale.getByLabel("Term name / label", { exact: false }).fill(label + " stale");
    await row.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByLabel("Term name / label", { exact: false }).fill(label + " edited");
    if (screenshot) await matrix(page, "edit");
    await save(page, "Save changes");
    await expect(row).toContainText(label + " edited");
    await stale
      .getByRole("dialog")
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await expect(stale.getByRole("dialog")).toContainText(
      "This term changed. Reload and review before saving.",
    );
    await expect(stale.getByLabel("Term name / label", { exact: false })).toHaveValue(
      label + " stale",
    );
    await stale.close();
    await row.getByRole("button", { name: "Publish", exact: true }).click();
    if (screenshot) await matrix(page, "publish");
    await save(page, "Publish");
    await expect(row).toContainText("Published");
    await row.getByRole("button", { name: "Set as current", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText(
      "The public site will default to this term.",
    );
    if (screenshot) await matrix(page, "current");
    await save(page, "Set as current");
    await expect(row.getByText("Current", { exact: true })).toBeVisible();
    await page.locator(".admin-term-picker-trigger").click();
    await expect(page.locator(`[data-term-option="${original}"]`)).not.toContainText("Current");
    await page.keyboard.press("Escape");
    await expect(row.getByRole("button", { name: "Delete", exact: true })).toHaveCount(0);
    // Current term offers no Archive action at all (no greyed-out buttons).
    await expect(row.getByRole("button", { name: "Archive", exact: true })).toHaveCount(0);
    await expect(row.locator("button[disabled]")).toHaveCount(0);
    const preview = await context.newPage();
    await preview.goto("/");
    await expect(preview.locator("#hero")).toHaveAttribute(
      "data-term",
      `ay-${year}-${year + 1}-first-semester`,
    );
    await preview.close();
    await pickTerm(page, original!);
    await originalRow.getByRole("button", { name: "Set as current", exact: true }).click();
    await save(page, "Set as current");
    await expect(originalRow.getByText("Current", { exact: true })).toBeVisible();
    await pickTerm(page, id);
    const archiveControl = row.getByRole("button", { name: "Archive", exact: true });
    await expect(archiveControl).toBeEnabled();
    // Hovering a stacked save notice pauses its expiry. Leave the notice region
    // and let it clear before trying to click the next row action.
    await page.mouse.move(0, 0);
    await expect(page.locator(".admin-kit-toast-region .admin-kit-toast")).toHaveCount(0, {
      timeout: 20000,
    });
    // Wait for refreshed badges and center the row after the dialog restores focus.
    await archiveControl.evaluate((element) =>
      element.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    await expect
      .poll(() =>
        archiveControl.evaluate((element) => {
          const r = element.getBoundingClientRect();
          return element.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }),
      )
      .toBe(true);
    await archiveControl.click();
    await page
      .getByLabel("Archive reason", { exact: false })
      .fill("Term workflow regression fixture");
    if (screenshot) await matrix(page, "archive");
    await save(page, "Archive");
    await expect(row).toContainText("Archived");
    const hidden = await context.newPage();
    await hidden.goto("/");
    await hidden.locator(".term-selector-trigger").click();
    await expect(
      hidden
        .getByRole("group", { name: `AY ${academicYearLabel(`${year}-${year + 1}`)}`, exact: true })
        .getByRole("option"),
    ).toHaveCount(0);
    await hidden.close();
    await row.getByRole("button", { name: "Restore", exact: true }).click();
    if (screenshot) await matrix(page, "restore");
    await save(page, "Restore");
    const restored = await context.newPage();
    await restored.goto("/");
    await restored.locator(".term-selector-trigger").click();
    await expect(
      restored
        .getByRole("group", { name: `AY ${academicYearLabel(`${year}-${year + 1}`)}`, exact: true })
        .getByRole("option"),
    ).toBeVisible();
    await restored.close();
    await row.getByRole("button", { name: "Term history", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText("Term added");
    await expect(page.getByRole("dialog")).toContainText("Archived");
    if (screenshot) await matrix(page, "history");
    await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
    await expect(row.getByRole("button", { name: "Delete", exact: true })).toBeVisible();
    await withCorrections(page, async () => {
      await pickTerm(page, id);
      await row.getByRole("button", { name: "Correct", exact: true }).click();
      const nameField = page.getByLabel("Term name / label", { exact: false });
      await nameField.fill(`  ${label} edited  `);
      await page.getByRole("button", { name: "Review correction", exact: true }).click();
      await expect(page.getByText("No term fields changed.", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Back to editing", exact: true }).click();
      await nameField.fill(label + " corrected");
      if (screenshot) await matrix(page, "correct");
      await page.getByRole("button", { name: "Review correction", exact: true }).click();
      const changes = page.getByRole("list", { name: "Changed term fields", exact: true });
      const changedField = changes.getByRole("listitem");
      await expect(changedField).toHaveCount(1);
      await expect(changedField).toContainText("Term name / label:");
      await expect(changedField.locator("del")).toHaveText(label + " edited");
      await expect(changedField.locator("ins")).toHaveText(label + " corrected");
      await page.getByRole("button", { name: "Back to editing", exact: true }).click();
      await expect(page.getByLabel("Term name / label")).toHaveValue(label + " corrected");
      await page.getByRole("button", { name: "Review correction", exact: true }).click();
      await page
        .getByLabel("Correction reason", { exact: false })
        .fill("Term label correction regression");
      if (screenshot) await matrix(page, "review-correction");
      await expect(
        page.getByRole("button", { name: "Save correction", exact: true }),
      ).toBeEnabled();
      await page.locator("dialog[open]").evaluate(async (dialog) => {
        await Promise.all(
          dialog
            .getAnimations({ subtree: true })
            .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime))
            .map((animation) => animation.finished.catch(() => undefined)),
        );
      });
      const axe = await new AxeBuilder({ page }).include("dialog[open]").analyze();
      expect(axe.violations).toEqual([]);
      await save(page, "Save correction");
    });
  } catch (error) {
    console.error(
      "Terms lifecycle assertion failed before cleanup:",
      error instanceof Error ? error.message : String(error),
    );
    throw error;
  } finally {
    // Cleanup owns a fresh page so a failed, dirty editor cannot hide the original failure.
    const cleanup = await context.newPage();
    cleanup.on("dialog", (d) => d.accept());
    await cleanup.setViewportSize({ width: 1440, height: 900 });
    try {
      await cleanup.goto("/admin/settings?tab=terms");
      const oldRow = cleanup.locator(`[data-term-id="${original}"]`);
      const ownedRow = cleanup.locator(`[data-term-id="${id}"]`);
      await pickTerm(cleanup, original!);
      if (await oldRow.getByRole("button", { name: "Set as current", exact: true }).count()) {
        await oldRow.getByRole("button", { name: "Set as current", exact: true }).press("Enter");
        await save(cleanup, "Set as current");
        await expect(oldRow.getByText("Current", { exact: true })).toBeVisible();
      }
      if (created) await pickTerm(cleanup, id);
      const archive = ownedRow.getByRole("button", { name: "Archive", exact: true });
      if (created && (await archive.count())) {
        await expect(archive).toBeEnabled();
        await archive.press("Enter");
        await cleanup
          .getByLabel("Archive reason", { exact: false })
          .fill("Finished owned Terms test fixture");
        await save(cleanup, "Archive");
        await expect(ownedRow).toContainText("Archived");
      }
    } finally {
      await cleanup.close();
    }
  }
});

test("admin route pending uses the shared public logo classes, animation and reduced motion", async ({
  page,
}, info) => {
  await page.addInitScript(() => localStorage.setItem("fte-admin-tours-off", "1"));
  expect(await adminLogin(page, "http://localhost:3002")).toBe(true);
  for (const theme of ["light", "dark"])
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "no-preference" });
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const pattern = "**/admin/projects*";
      await page.route(pattern, async (route) => {
        await held;
        await route.continue();
      });
      try {
        // Exercise a real Next navigation; a native anchor leaves the current document.
        await page.goto("/admin");
        await expect(
          page.locator(':is(.admin-nav-item, .admin-tabbar-item)[aria-current="page"]:visible'),
        ).toHaveCount(1);
        await page.evaluate((theme) => {
          document.documentElement.dataset.theme = theme;
          localStorage.setItem("fte-ssc-theme", theme);
        }, theme);
        await page
          .locator('a[href="/admin/projects"]:visible')
          .first()
          .click({ noWaitAfter: true });
        const loader = page.locator(".public-loader--portal");
        await expect(loader).toBeVisible();
        await expect(loader.locator(".fte-brand-mark--animated")).toBeVisible();
        expect(
          await loader
            .locator(".public-loader-progress")
            .evaluate((e) => getComputedStyle(e, "::after").animationName),
        ).toBe("public-loader-sweep");
        if (info.project.name === "chromium") {
          mkdirSync(shots, { recursive: true });
          // The shared logo draws over time: capture its completed first draw, not frame zero.
          await page.waitForTimeout(2400);
          await page.screenshot({
            path: `${shots}/loader-${width}-${theme}.png`,
            caret: "initial",
          });
        }
        await page.emulateMedia({ reducedMotion: "reduce" });
        expect(
          await loader
            .locator(".public-loader-progress")
            .evaluate((e) => getComputedStyle(e, "::after").animationName),
        ).toBe("none");
      } finally {
        release();
        await page.unroute(pattern);
      }
      await page.waitForURL(/\/admin\/projects/);
    }
});
