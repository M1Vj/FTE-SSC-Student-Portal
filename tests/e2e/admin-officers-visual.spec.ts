import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

test.use({ trace: "off", screenshot: "off", video: "off" });

test("officers visual and accessibility matrix", async ({ page }, info) => {
  test.skip(
    info.project.name !== "chromium",
    "One explicit viewport matrix; interaction spec covers all projects.",
  );
  test.setTimeout(600_000);
  const base = "http://localhost:3002";
  if (process.env.PLAYWRIGHT_BASE_URL && process.env.PLAYWRIGHT_BASE_URL !== base)
    throw new Error("Sandbox only.");
  const helper = await import(new URL("./helpers/admin-login.mjs", import.meta.url).href);
  try {
    expect(await helper.adminLogin(page, base)).toBe(true);
  } catch {
    for (const selector of ['input[autocomplete="username"]', 'input[type="password"]']) {
      const field = page.locator(selector);
      if (await field.count()) await field.fill("");
    }
    throw new Error("Sandbox login blocked; no officer capture or accessibility result.");
  }
  const out = join(process.cwd(), "tmp/admin-loop/shots-OFF/v3-current");
  mkdirSync(out, { recursive: true });
  const captures: Array<{
    file: string;
    state: string;
    width: number;
    theme: string;
    overflow: number;
    violations: Array<{ id: string; impact: string | null | undefined; targets: unknown[] }>;
  }> = [];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  async function settled(page: Page) {
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document
              .getAnimations()
              .filter(
                (animation) =>
                  animation.effect?.getComputedTiming().iterations !== Infinity &&
                  (animation.playState === "running" || animation.pending),
              ).length,
        ),
      )
      .toBe(0);
  }
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    for (const width of [1440, 834, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(base + "/admin/officers");
      await expect(
        page.locator(width < 768 ? ".adm-scroll-list li" : ".adm-scroll-table tbody tr").first(),
      ).toBeVisible();
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
      }, theme);
      async function capture(state: string) {
        await settled(page);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        );
        expect(overflow, state + " " + width + " " + theme).toBeLessThanOrEqual(1);
        const file = join(out, "officers-" + state + "-" + width + "-" + theme + ".png");
        await page.screenshot({ path: file, fullPage: state === "list" });
        const result = await new AxeBuilder({ page }).analyze();
        const violations = result.violations.filter((issue) =>
          ["critical", "serious", "moderate"].includes(issue.impact ?? ""),
        );
        captures.push({
          file,
          state,
          width,
          theme,
          overflow,
          violations: violations.map((issue) => ({
            id: issue.id,
            impact: issue.impact,
            targets: issue.nodes.map((node) => node.target),
          })),
        });
        writeFileSync(
          join(out, "manifest.json"),
          JSON.stringify(
            { capturedAt: new Date().toISOString(), captures, errors, viewed: false },
            null,
            2,
          ),
        );
        expect.soft(violations, state + " axe").toEqual([]);
      }
      await capture("list");
      await page.getByRole("button", { name: /^Filter/ }).click();
      await expect(page.locator(".adm-filter-menu")).toBeVisible();
      await capture("filter");
      await page
        .locator(".adm-filter-menu")
        .getByRole("button", { name: "Done", exact: true })
        .click();
      await page.getByRole("button", { name: /^Sort/ }).click();
      await expect(page.getByRole("menu", { name: "Sort options" })).toBeVisible();
      await capture("sort");
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Add officer", exact: true }).click();
      let dialog = page.getByRole("dialog");
      await expect(dialog).toHaveAccessibleName("Add officer");
      await capture("add");
      await dialog.getByRole("textbox", { name: /^Full name/ }).fill("zz-OFF unsaved visual draft");
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toHaveAccessibleName("Discard unsaved changes?");
      await expect(dialog).toHaveCount(1);
      await capture("discard-add");
      await dialog.getByRole("button", { name: "Discard changes", exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await page.goto(base + "/admin/officers?id=A");
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
      }, theme);
      dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await capture("detail");
      await dialog.getByRole("button", { name: "History", exact: true }).click();
      await expect(dialog).toHaveAccessibleName(/ history$/);
      await expect(dialog.getByText("Loading history…", { exact: true })).toBeHidden();
      await capture("history");
      await dialog.getByRole("button", { name: "Back", exact: true }).click();
      await dialog.getByRole("button", { name: "Edit", exact: true }).click();
      await expect(dialog).toHaveAccessibleName(/^Edit /);
      await capture("edit");
      await dialog.getByLabel("Office hours", { exact: true }).fill("zz-OFF unsaved hours");
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toHaveAccessibleName("Discard unsaved changes?");
      await capture("discard-edit");
      await dialog.getByRole("button", { name: "Discard changes", exact: true }).click();
      await dialog.getByRole("button", { name: "Mark as former officer", exact: true }).click();
      await expect(dialog).toHaveAccessibleName("Mark as former officer?");
      await capture("status");
      await expect(dialog.getByRole("textbox", { name: /^Reason/ })).toBeVisible();
      await dialog
        .getByRole("textbox", { name: /^Reason/ })
        .fill("zz-OFF unsaved reason for visual verification");
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toHaveAccessibleName("Discard unsaved changes?");
      await capture("discard-status");
      await dialog.getByRole("button", { name: "Discard changes", exact: true }).click();
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await expect(dialog).toHaveCount(0);
    }
  }
  expect(errors).toEqual([]);
  writeFileSync(
    join(out, "manifest.json"),
    JSON.stringify(
      { capturedAt: new Date().toISOString(), captures, errors, viewed: false },
      null,
      2,
    ),
  );
});
