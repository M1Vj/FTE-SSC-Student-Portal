import { expect, test } from "@playwright/test";
import { prepareAdmin } from "./helpers/admin";
import { adminLogin } from "./helpers/admin-login.mjs";

const pages = ["projects", "finances", "records", "officers", "meetings", "events", "messages"];

test.beforeEach(async ({ page }) => {
  await prepareAdmin(page);
  expect(await adminLogin(page)).toBe(true);
  await page.evaluate(() => localStorage.setItem("fte-admin-meetings-view", "list"));
});

for (const [width, height] of [
  [1440, 900],
  [1024, 768],
  [768, 1024],
  [390, 844],
]) {
  test(`list pages fill their frame and own scrolling at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const name of pages) {
      await page.goto(`/admin/${name}`);
      const region = page.locator(".adm-scroll-table:visible,.adm-scroll-list:visible").first();
      await expect(region).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => document.scrollingElement!.scrollHeight))
        .toBe(height);
      const surface = page.locator(".adm-surface--list:visible").first();
      const gap = await surface.evaluate((el) => {
        const content = document.querySelector(".admin-content")!;
        const padding = parseFloat(getComputedStyle(content).paddingBottom);
        return innerHeight - padding - el.getBoundingClientRect().bottom;
      });
      expect(Math.abs(gap), `${name} fills remaining height`).toBeLessThanOrEqual(2);
      const toolbarGap = await page.evaluate(() => {
        const toolbar = document.querySelector(".adm-page-toolbar-wrap")!;
        const next = toolbar.nextElementSibling!;
        return next.getBoundingClientRect().top - toolbar.getBoundingClientRect().bottom;
      });
      expect(toolbarGap, `${name} keeps space below its toolbar`).toBeGreaterThanOrEqual(12);
      const overflow = await region.evaluate((el) => el.scrollHeight > el.clientHeight);
      if (overflow) {
        await region.hover();
        await page.mouse.wheel(0, 250);
        await expect.poll(() => region.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
        expect(await page.evaluate(() => scrollY)).toBe(0);
      }
    }
    await page.goto("/admin/meetings");
    await page.getByRole("button", { name: "Calendar", exact: true }).click();
    await expect(page.locator(".meetings-calendar")).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.scrollingElement!.scrollHeight))
      .toBe(height);
  });
}

test("finances and messages keep their original toolbar spacing", async ({ page }) => {
  for (const [width, height, finances] of [
    [1440, 900, 24],
    [390, 844, 16],
  ]) {
    await page.setViewportSize({ width, height });
    for (const [name, expected] of [
      ["finances", finances],
      ["messages", 12],
    ] as const) {
      await page.goto(`/admin/${name}`);
      await expect(page.locator(".adm-surface--list:visible").first()).toBeVisible();
      const toolbarGap = await page.evaluate(() => {
        const toolbar = document.querySelector(".adm-page-toolbar-wrap")!;
        const next = toolbar.nextElementSibling!;
        return next.getBoundingClientRect().top - toolbar.getBoundingClientRect().bottom;
      });
      expect(toolbarGap, `${name} at ${width}px`).toBe(expected);
    }
  }
});

test("few records and empty results retain the full surface", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/records?q=Memorandum");
  await expect(page.locator(".adm-scroll-table tbody tr")).toHaveCount(1);
  const surface = page.locator(".adm-surface--list");
  expect((await surface.boundingBox())!.y + (await surface.boundingBox())!.height).toBeCloseTo(
    876,
    0,
  );
  await page.getByRole("searchbox").fill("no-record-can-match-this");
  await expect(page.getByRole("heading", { name: "No records found" })).toBeVisible();
  const empty = page.locator(".adm-scroll-table--state");
  expect((await empty.boundingBox())!.height).toBeGreaterThan(400);
});

test("short viewport keeps finance controls reachable and at least 240px of rows", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 560 });
  await page.goto("/admin/finances");
  const region = page.locator(".adm-scroll-table:visible");
  await expect(region).toBeVisible();
  expect((await region.boundingBox())!.height).toBeGreaterThanOrEqual(240);
  await expect(page.getByRole("button", { name: "Log expense", exact: true })).toBeInViewport();
  await page.setViewportSize({ width: 390, height: 420 });
  await expect
    .poll(() => page.evaluate(() => document.scrollingElement!.scrollHeight))
    .toBeGreaterThan(420);
  expect(
    (await page.locator(".adm-scroll-list:visible").boundingBox())!.height,
  ).toBeGreaterThanOrEqual(240);
  await page.getByRole("searchbox").focus();
  await expect(page.getByRole("searchbox")).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.scrollingElement!.scrollHeight)).toBe(844);
});

test("the last finance row opens its actions without clipping", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/admin/finances");
  const region = page.locator(".adm-scroll-table:visible");
  await expect(region).toBeVisible();
  const action = region.locator("[data-row-opener]").last();
  await action.scrollIntoViewIfNeeded();
  await expect(action).toBeInViewport();
  await action.click();
  const dialog = page.getByRole("dialog", { name: /^Expense / });
  await expect(dialog).toBeVisible();
  const box = (await dialog.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(768);
  await expect(dialog.getByRole("button", { name: "Publish", exact: true })).toBeInViewport();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(action).toBeFocused();
});
