import { expect, test as base, type BrowserContext, type Page } from "@playwright/test";
import { prepareAdmin } from "./helpers/admin";
import { mkdir, writeFile } from "node:fs/promises";

const baseURL = "http://localhost:3002";
let context: BrowserContext | undefined;
let sharedPage: Page | undefined;
let captureProject = false;
const test = base.extend<{ page: Page }>({
  page: async ({ browser }, runTest, testInfo) => {
    if (!context || !browser.contexts().includes(context)) {
      context = await browser.newContext({ ...testInfo.project.use, baseURL });
      captureProject = testInfo.project.name === "chromium";
      sharedPage = await context.newPage();
      await prepareAdmin(sharedPage);
      const helperUrl = new URL("./helpers/admin-login.mjs", import.meta.url);
      const { adminLogin } = await import(helperUrl.href);
      expect(await adminLogin(sharedPage, baseURL)).toBe(true);
    }
    if (!sharedPage) throw new Error("Sandbox page missing");
    await runTest(sharedPage);
  },
});
test.afterAll(async () => {
  try {
    // Capture in the existing authenticated headless context while the wrapper
    // still owns the sandbox lock; never add a concurrent login or GUI window.
    if (process.env.KIT3_CAPTURE === "1" && captureProject && sharedPage)
      await captureFix3(sharedPage);
  } finally {
    await context?.close();
    context = undefined;
    sharedPage = undefined;
  }
});
test.beforeEach(async ({ page }) => {
  await page.goto("/admin/ui-kit");
  await page.evaluate(() => localStorage.setItem("fte-ssc-theme", "light"));
});

async function showcase(page: Page, width: number, theme = "light") {
  await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
  await page.evaluate((t) => localStorage.setItem("fte-ssc-theme", t), theme);
  await page.goto("/admin/ui-kit");
  await expect(page.locator(".admin-kit-showcase")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}
async function settle(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const overlay = document.querySelector("dialog[open], .adm-popover__panel");
        return (
          !!overlay &&
          getComputedStyle(overlay).opacity === "1" &&
          overlay.getAnimations().every((a) => a.playState === "finished" || a.playState === "idle")
        );
      }),
    )
    .toBe(true);
}
async function filter(page: Page) {
  await page.getByRole("button", { name: /^Filter/ }).click();
  await expect(page.locator(".adm-filter-menu")).toBeVisible();
  await settle(page);
}
async function calendar(page: Page, value = "2026-10-05", theme = "light") {
  // Seed through the public native-date interaction; no clock or component mocks.
  await showcase(page, 390, theme);
  await filter(page);
  await page.getByLabel("Updated after", { exact: true }).fill(value);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await filter(page);
  await expect(page.locator(".adm-filter-date__title")).toContainText(
    value.startsWith("2026-01") ? "January 2026" : "October 2026",
  );
}

async function captureFix3(page: Page) {
  const out = "tmp/admin-loop/shots-KIT3/fix3";
  await mkdir(out, { recursive: true });
  const shots: Array<{ name: string; overflow: number }> = [];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const shot = async (name: string) => {
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `${out}/${name}.png` });
    shots.push({ name, overflow });
  };
  for (const theme of ["light", "dark"]) {
    for (const width of [1440, 390]) {
      await showcase(page, width, theme);
      await shot(`ui-kit-page-${width}-${theme}`);
      await page.getByRole("button", { name: "Open detail dialog", exact: true }).click();
      await settle(page);
      await shot(`ui-kit-stack-${width}-${theme}`);
      await page.keyboard.press("Escape");
      await expect(page.locator("dialog[open]")).toHaveCount(0);
      await filter(page);
      await shot(`ui-kit-date-${width}-${theme}`);
      if (width === 1440) {
        await page
          .getByRole("button", { name: "Monday, 5 October 2026, has meetings", exact: true })
          .click();
        await shot(`ui-kit-date-selected-${width}-${theme}`);
        await page.keyboard.press("ArrowDown");
        await shot(`ui-kit-date-focus-${width}-${theme}`);
      }
      await page.keyboard.press("Escape");
      await page.goto("/admin/records?id=REC-2026-001");
      await expect(page.locator("dialog[open]")).toBeVisible();
      await settle(page);
      await shot(`records-stack-${width}-${theme}`);
      await page.keyboard.press("Escape");
      await expect(page.locator("dialog[open]")).toHaveCount(0);
      await shot(`records-page-${width}-${theme}`);
      await filter(page);
      await shot(`records-filter-${width}-${theme}`);
      await page.keyboard.press("Escape");
    }
    await showcase(page, 320, theme);
    await shot(`ui-kit-page-320-${theme}`);
  }
  await writeFile(`${out}/capture-log.json`, JSON.stringify({ shots, errors }, null, 2));
  expect(errors).toEqual([]);
}

for (const theme of ["light", "dark"]) {
  for (const width of [1440, 768, 767, 390]) {
    test(`K13: stack history is inside the header before Close, with responsive label and Back (${width}, ${theme})`, async ({
      page,
    }) => {
      await showcase(page, width, theme);
      await page.getByRole("button", { name: "Open detail dialog", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Correct campus library" });
      await settle(page);
      const history = dialog.getByRole("button", { name: "History", exact: true });
      const header = dialog.locator(".adm-dialog__head");
      await expect(header.getByRole("button", { name: "History", exact: true })).toHaveCount(1);
      const h = (await header.boundingBox())!;
      const b = (await history.boundingBox())!;
      const close = (await header.getByRole("button", { name: "Close" }).boundingBox())!;
      expect(b.y).toBeGreaterThanOrEqual(h.y);
      expect(b.y + b.height).toBeLessThanOrEqual(h.y + h.height);
      expect(b.x + b.width).toBeLessThan(close.x);
      expect(await history.locator(".adm-history-button__label").isVisible()).toBe(width >= 768);
      await history.click();
      await expect(page.getByRole("dialog")).toHaveCount(1);
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(
        page.getByRole("button", { name: "Open detail dialog", exact: true }),
      ).toBeFocused();
    });
  }
}

test("K11: matching days have 4–6px primary dots with 3:1 contrast in both themes", async ({
  page,
}) => {
  for (const theme of ["light", "dark"]) {
    await calendar(page, "2026-10-05", theme);
    const day = page.getByRole("button", {
      name: "Monday, 5 October 2026, has meetings",
      exact: true,
    });
    await expect(day).toBeVisible();
    const marked = page.locator(".adm-filter-date__cell", { has: day });
    const dot = marked.locator(".adm-filter-date__dot");
    await expect(dot).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Tuesday, 6 October 2026", exact: true }),
    ).toBeVisible();
    await expect(
      page
        .locator(".adm-filter-date__cell", {
          has: page.getByRole("button", { name: "Tuesday, 6 October 2026", exact: true }),
        })
        .locator(".adm-filter-date__dot"),
    ).toHaveCount(0);
    const measured = await dot.evaluate((el) => {
      const shell = document.querySelector(".admin-shell")!;
      const probe = document.createElement("span");
      probe.style.background = "var(--adm-surface)";
      probe.style.color = "var(--adm-primary)";
      shell.appendChild(probe);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext("2d")!;
      const lum = (color: string) => {
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        const rgb = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => {
          const c = v / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
      };
      const style = getComputedStyle(el);
      const bg = getComputedStyle(probe).backgroundColor;
      const [hi, lo] = [lum(style.backgroundColor), lum(bg)].sort((a, b) => b - a);
      const box = el.getBoundingClientRect();
      const button = el.parentElement!.querySelector("button")!.getBoundingClientRect();
      const result = {
        width: box.width,
        height: box.height,
        ratio: (hi + 0.05) / (lo + 0.05),
        primary: getComputedStyle(probe).color,
        color: style.backgroundColor,
        opacity: style.opacity,
        ring: style.boxShadow,
        y: box.y,
        center: button.y + button.height / 2,
      };
      probe.remove();
      return result;
    });
    expect(measured.width).toBeGreaterThanOrEqual(4);
    expect(measured.width).toBeLessThanOrEqual(6);
    expect(measured.height).toBe(measured.width);
    expect(measured.y).toBeGreaterThan(measured.center);
    expect(measured.color).toBe(measured.primary);
    expect(measured.opacity).toBe("1");
    expect(measured.ring).not.toBe("none"); // selected day remains legible on primary fill
    expect(measured.ratio).toBeGreaterThanOrEqual(3);
    await page.keyboard.press("Escape");
  }
});

test("K12: one grid tab stop, full weekday names, day/week/month keyboard movement and Enter selects", async ({
  page,
}) => {
  await calendar(page);
  const grid = page.locator(".adm-filter-date__grid");
  await expect(page.getByRole("grid", { name: "Updated after, October 2026" })).toBeVisible();
  await expect(grid.getByRole("columnheader")).toHaveCount(7);
  await expect(grid.locator('button[tabindex="0"]')).toHaveCount(1);
  const weekdays = page.locator(".adm-filter-date__weekday abbr");
  await expect(weekdays).toHaveCount(7);
  expect(await weekdays.evaluateAll((els) => els.map((el) => el.getAttribute("title")))).toEqual([
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ]);
  await page.getByRole("button", { name: "Next month", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Monday, 5 October 2026, has meetings", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Monday, 5 October 2026, has meetings", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  for (const [key, name] of [
    ["ArrowRight", "Tuesday, 6 October 2026"],
    ["ArrowLeft", "Monday, 5 October 2026, has meetings"],
    ["ArrowDown", "Monday, 12 October 2026"],
    ["ArrowUp", "Monday, 5 October 2026, has meetings"],
    ["Home", "Sunday, 4 October 2026"],
    ["End", "Saturday, 10 October 2026"],
    ["PageDown", "Tuesday, 10 November 2026"],
    ["PageUp", "Saturday, 10 October 2026"],
  ]) {
    await page.keyboard.press(key);
    await expect(page.getByRole("button", { name, exact: true })).toBeFocused();
    await expect(grid.locator('button[tabindex="0"]')).toHaveCount(1);
  }
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Saturday, 10 October 2026", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Saturday, 10 October 2026", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Clear date", exact: true })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(
    page.getByRole("button", { name: "Saturday, 10 October 2026", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await calendar(page, "2026-01-31");
  await grid.locator('button[tabindex="0"]').focus();
  await page.keyboard.press("PageDown");
  await expect(
    page.getByRole("button", { name: "Saturday, 28 February 2026", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("button", { name: "Sunday, 1 March 2026", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(
    page.getByRole("button", { name: "Saturday, 28 February 2026", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Home"); // Already Sunday: this must not queue a deferred focus move.
  const previous = page.getByRole("button", { name: "Previous month", exact: true });
  await previous.click();
  await expect(page.locator(".adm-filter-date__title")).toHaveText("February 2026");
  await expect(previous).toBeFocused();
});
