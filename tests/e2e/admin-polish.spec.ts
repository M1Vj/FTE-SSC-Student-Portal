import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { testTempPath } from "../fixtures/temporary-directory";
import { adminLogin } from "./helpers/admin-login.mjs";

const stage = "after";
const shots = testTempPath("fte-orc/perf/ADM2/shots/e2e");
const observations: unknown[] = [];

async function screenshot(page: Page, name: string, width: number, theme: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: `${shots}/${stage}-${name}-${width}-${theme}.png` });
}

test("admin polish scenarios preserve the shared kit across themes and widths", async ({
  page,
}) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(15_000);
  await adminLogin(page);
  for (const theme of ["light", "dark"]) {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
      await page.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
        localStorage.setItem("fte-ssc-theme", theme);
      }, theme);
      await page.goto("/admin");
      await page.locator(".dash-grid:visible").waitFor();
      await expect(page.locator(".dash-todo-row").first()).toBeVisible();
      await screenshot(page, "dashboard", width, theme);
      const gap = await page.locator(".dash-todo").evaluate((el) => {
        const header = el.querySelector(".adm-surface__header")!.getBoundingClientRect();
        const row = el.querySelector(".dash-todo-row")!.getBoundingClientRect();
        return row.top - header.bottom;
      });
      observations.push({ theme, width, scenario: "dashboard", gap });
      expect(gap).toBeLessThanOrEqual(24);
      await page.getByRole("button", { name: /^Account menu/ }).click();
      await screenshot(page, "account", width, theme);
      const emptyRows = await page
        .locator(".admin-menu p")
        .evaluateAll((rows) => rows.filter((row) => !row.textContent?.trim()).length);
      observations.push({ theme, width, scenario: "account", emptyRows });
      expect(emptyRows).toBe(0);
      const dividers = await page
        .locator(".admin-menu-status, .admin-menu-testmode, .admin-menu-email")
        .evaluateAll(
          (rows) =>
            rows.filter((row) => parseFloat(getComputedStyle(row).borderBottomWidth) > 0).length,
        );
      expect(dividers).toBe(1);

      for (const area of ["finances", "records", "officers"]) {
        const heights =
          area === "finances" && width === 1440 ? [1000, 700] : [width === 1440 ? 1000 : 844];
        for (const height of heights) {
          await page.setViewportSize({ width, height });
          await page.goto(`/admin/${area}`);
          await page.getByRole("button", { name: /^Filter/ }).click();
          await screenshot(page, `${area}-filter-${height}`, width, theme);
          const bounds = await page.locator(".adm-filter-menu__footer").evaluate((el) => {
            const rect = el.getBoundingClientRect();
            const panel = el.closest(".adm-popover__panel") ?? el.closest("dialog")!;
            const pr = panel.getBoundingClientRect();
            return {
              top: rect.top,
              bottom: rect.bottom,
              viewport: innerHeight,
              panelTop: pr.top,
              panelBottom: pr.bottom,
            };
          });
          observations.push({ theme, width, height, scenario: `${area}-filter`, ...bounds });
          expect(bounds.panelTop).toBeGreaterThanOrEqual(8);
          expect(bounds.panelBottom).toBeLessThanOrEqual(height - 8);
          expect(bounds.bottom).toBeLessThanOrEqual(bounds.panelBottom);
          const options = page.locator(".adm-filter-menu__options");
          const footer = await page.locator(".adm-filter-menu__footer").boundingBox();
          await options.evaluate((el) => {
            el.scrollTop = el.scrollHeight;
          });
          expect((await page.locator(".adm-filter-menu__footer").boundingBox())?.y).toBe(footer?.y);
          await page.getByRole("button", { name: "Reset", exact: true }).click();
          await page.getByRole("button", { name: "Done", exact: true }).click();
          await expect(page.locator(".adm-filter-menu:visible")).toHaveCount(0);
        }
      }
      await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
      await page.goto("/admin/projects");
      await page.getByRole("button", { name: "New project", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "New project", exact: true });
      await screenshot(page, "new-project-empty", width, theme);
      await expect(dialog.getByText("Web address:", { exact: false })).toHaveCount(0);
      await expect(dialog.getByRole("button", { name: "Change", exact: true })).toHaveCount(0);
      await dialog
        .getByRole("textbox", { name: "Project name", exact: true })
        .fill("ADM2 sample project");
      await screenshot(page, "new-project-name", width, theme);
      await expect(
        dialog.getByText("/projects/adm2-sample-project", { exact: true }),
      ).toBeVisible();
      const gaps = await dialog.locator(".admin-projects-new-form").evaluate((form) => {
        const fields = [...form.children].filter(
          (el) =>
            el.classList.contains("admin-kit-field") ||
            el.classList.contains("admin-projects-slug"),
        );
        const boxes = fields.map((el) => el.getBoundingClientRect());
        return boxes.slice(1).map((box, index) => box.top - boxes[index]!.bottom);
      });
      for (const gap of gaps) expect(Math.abs(gap - 20)).toBeLessThanOrEqual(1);
      const preview = await dialog.locator(".admin-projects-slug__preview").boundingBox();
      const change = dialog.getByRole("button", { name: "Change", exact: true });
      const button = await change.boundingBox();
      expect(
        Math.abs(preview!.y + preview!.height / 2 - button!.y - button!.height / 2),
      ).toBeLessThan(2);
      await change.click();
      await dialog
        .getByRole("textbox", { name: "Web address", exact: true })
        .fill("custom-address");
      await expect(dialog.getByText("/projects/custom-address", { exact: true })).toBeVisible();
      await dialog.getByRole("textbox", { name: "Project name", exact: true }).fill("");
      await expect(dialog.locator(".admin-projects-slug")).toHaveCount(0);
      await dialog
        .getByRole("textbox", { name: "Project name", exact: true })
        .fill("ADM2 sample project");
      await expect(dialog.getByRole("textbox", { name: "Web address", exact: true })).toHaveValue(
        "custom-address",
      );
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await page.goto("/admin/projects/project-basa/edit");
      await expect(page.locator(".project-editor-layout")).toBeVisible();
      await screenshot(page, "project-editor", width, theme);
      observations.push({
        theme,
        width,
        scenario: "project-editor",
        completenessCards: await page
          .getByRole("heading", { name: "Completeness", exact: true })
          .count(),
        previewCards: await page.getByRole("heading", { name: "Preview", exact: true }).count(),
      });
      await page.goto("/admin/events?q=ADM2-no-matching-event");
      await expect(page.locator(".admin-kit-empty-state")).toBeVisible();
      await screenshot(page, "events-empty", width, theme);
      observations.push({
        theme,
        width,
        scenario: "events-empty",
        text: await page.locator(".admin-kit-empty-state").innerText(),
      });
      await page.goto("/admin/messages?id=FB-003");
      await page.getByRole("button", { name: "History", exact: true }).click();
      await expect(page.locator("dialog[open]")).toContainText("No history yet");
      await screenshot(page, "message-history", width, theme);
      await expect(page.locator("dialog[open] .admin-kit-empty-state")).toHaveAttribute(
        "data-variant",
        "true-empty",
      );
    }
  }
  writeFileSync(
    testTempPath("fte-orc/perf/ADM2", `e2e-${stage}-scenarios.json`),
    JSON.stringify(observations, null, 2),
  );
});

test("filter choices scroll while the footer stays reachable with reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await adminLogin(page);
  for (const viewport of [
    { width: 1440, height: 700 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/admin/finances");
    await page.getByRole("button", { name: /^Filter/ }).click();
    const choices = page.locator(".adm-filter-menu__options");
    const footer = page.locator(".adm-filter-menu__footer");
    const initial = await footer.boundingBox();
    await choices.locator("input").last().focus();
    expect(await choices.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect((await footer.boundingBox())!.y).toBe(initial!.y);
    await expect(footer.getByRole("button", { name: "Done", exact: true })).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(page.locator(".adm-filter-menu:visible")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Filter/ })).toBeFocused();
  }
});

test("dashboard To do items have the same content inset as Next meetings", async ({ page }) => {
  await adminLogin(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/admin");
  await expect(page.locator(".dash-todo-row").first()).toBeVisible();
  const gaps = await page.evaluate(() =>
    [".dash-todo", ".dash-meetings"].map((selector) => {
      const card = document.querySelector(selector)!;
      return (
        card
          .querySelector(selector === ".dash-todo" ? ".dash-todo-row" : ".dash-meeting-item")!
          .getBoundingClientRect().top -
        card.querySelector(".adm-surface__header")!.getBoundingClientRect().bottom
      );
    }),
  );
  expect(gaps).toEqual([16, 16]);
});

test("account menu renders one status divider and no empty identity row", async ({ page }) => {
  await adminLogin(page);
  await page.getByRole("button", { name: /^Account menu/ }).click();
  const state = await page.locator(".admin-menu").evaluate((menu) => ({
    empty: [...menu.querySelectorAll("p")].filter((el) => !el.textContent?.trim()).length,
    dividers: [
      ...menu.querySelectorAll(".admin-menu-status, .admin-menu-testmode, .admin-menu-email"),
    ].filter((el) => parseFloat(getComputedStyle(el).borderBottomWidth) > 0).length,
  }));
  expect(state).toEqual({ empty: 0, dividers: 1 });
});

test("new project hides its web address until the name has content", async ({ page }) => {
  await adminLogin(page);
  await page.goto("/admin/projects");
  await page.getByRole("button", { name: "New project", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New project", exact: true });
  const name = dialog.getByRole("textbox", { name: "Project name", exact: true });
  await name.fill("   ");
  await expect(dialog.locator(".admin-projects-slug")).toHaveCount(0);
  await name.fill("Reading corners");
  await expect(dialog.getByText("/projects/reading-corners", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Change", exact: true })).toBeVisible();
});

test("empty message history uses the list empty-state kit", async ({ page }) => {
  await adminLogin(page);
  await page.goto("/admin/messages?id=FB-003");
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.locator("dialog[open] .admin-kit-empty-state")).toContainText("No history yet");
  await expect(page.locator("dialog[open] .admin-kit-empty-state")).toHaveAttribute(
    "data-variant",
    "true-empty",
  );
});
