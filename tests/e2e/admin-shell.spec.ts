import { expect, test as base, type BrowserContext, type Page } from "@playwright/test";
import { prepareAdmin } from "./helpers/admin";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3002";
let sharedContext: BrowserContext | null = null;
let sharedPage: Page | null = null;

const test = base.extend<{ page: Page }>({
  page: async ({ browser }, runTest, testInfo) => {
    if (!sharedContext) {
      sharedContext = await browser.newContext({ ...testInfo.project.use, baseURL });
      sharedPage = await sharedContext.newPage();
      await prepareAdmin(sharedPage);
      const helperUrl = new URL("./helpers/admin-login.mjs", import.meta.url);
      const helper = (await import(helperUrl.href)) as {
        adminLogin: (page: Page, base: string) => Promise<boolean>;
      };
      expect(await helper.adminLogin(sharedPage, baseURL)).toBe(true);
      await expect(sharedPage.locator(".admin-shell")).toBeVisible();
    }
    if (!sharedPage) throw new Error("The sandbox page did not initialize");
    await runTest(sharedPage);
  },
});

test.afterAll(async () => {
  await sharedContext?.close();
  sharedContext = null;
  sharedPage = null;
});

// F9: shared page isolation — baseline theme, viewport, and motion before
// every test so a mid-file failure cannot cascade into later tests.
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin");
  await page.evaluate(() => {
    window.localStorage.setItem("fte-ssc-theme", "light");
    for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
      const key = window.localStorage.key(i) ?? "";
      if (key.startsWith("fte-admin-tour:")) window.localStorage.removeItem(key);
    }
  });
});

async function login(page: Page) {
  await page.goto("/admin");
  await expect(page.locator(".admin-shell")).toBeVisible();
}

test("document scrolling and top-bar title at mobile and desktop widths", async ({ page }) => {
  await login(page);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/admin");
    await expect(page.locator(".admin-shell")).toBeVisible();
    const scroll = await page.evaluate(() => ({
      document: document.documentElement.scrollHeight,
      viewport: innerHeight,
      inner: getComputedStyle(document.querySelector(".admin-content") as HTMLElement).overflowY,
      overflow: document.documentElement.scrollWidth - innerWidth,
    }));
    expect(scroll.document).toBeGreaterThanOrEqual(scroll.viewport);
    expect(scroll.inner).not.toBe("auto");
    expect(scroll.overflow).toBeLessThanOrEqual(1);
    await page.goto("/admin/projects");
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toHaveCount(0);
    await expect(
      page.locator(".admin-topbar").getByRole("heading", { level: 1, name: "Projects" }),
    ).toBeVisible();
  }
});

test("theme persists across admin navigation and the public site", async ({ page }) => {
  await login(page);
  await page.goto("/admin");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: /Switch to (light|dark) theme/ }).click();
  const selected = await page.locator("html").getAttribute("data-theme");
  expect(selected).toMatch(/^(light|dark)$/);
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("fte-ssc-theme")))
    .toBe(selected);
  await page.goto("/admin/settings");
  await expect(page.locator("html")).toHaveAttribute("data-theme", selected as string);
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", selected as string);
});

test("keyboard navigation opens and closes the More sheet and skip link", async ({ page }) => {
  test.setTimeout(60_000);
  await login(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#admin-content")).toBeFocused();
  const more = page
    .getByRole("navigation", { name: "Admin mobile navigation" })
    .getByRole("button", { name: "More", exact: true });
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "More", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "More", exact: true })).not.toBeVisible();
  await expect(more).toBeFocused();
});

test("browser history does not reopen a stale navigation sheet", async ({ page }) => {
  await login(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin");
  await page
    .getByRole("navigation", { name: "Admin mobile navigation" })
    .getByRole("link", { name: "Projects" })
    .click();
  await expect(page).toHaveURL(/\/admin\/projects$/);
  await page
    .getByRole("navigation", { name: "Admin mobile navigation" })
    .getByRole("button", { name: "More", exact: true })
    .click();
  await expect(page.getByRole("dialog", { name: "More", exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("dialog", { name: "More", exact: true })).not.toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/\/admin\/projects$/);
  await expect(page.getByRole("dialog", { name: "More", exact: true })).not.toBeVisible();
});

test("shows named sections in the mobile More menu", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/settings");

  await page
    .getByRole("navigation", { name: "Admin mobile navigation" })
    .getByRole("button", { name: "More", exact: true })
    .click();

  const sheet = page.getByRole("dialog", { name: "More", exact: true });
  for (const name of ["Overview", "Manage", "Setup", "Account"]) {
    await expect(sheet.getByRole("heading", { name, exact: true })).toBeVisible();
  }
  const setup = sheet.getByRole("list", { name: "Setup", exact: true });
  await expect(setup.getByRole("link", { name: "Settings", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(sheet.getByRole("link", { name: "Dashboard", exact: true })).toHaveCount(0);
});

test("keeps quick tabs reachable from the compact header menu", async ({ page }) => {
  await page.setViewportSize({ width: 230, height: 844 });
  await page.goto("/admin/settings");

  const menu = page.getByRole("button", { name: "Menu", exact: true });
  await menu.focus();
  await page.keyboard.press("Enter");

  const sheet = page.getByRole("dialog", { name: "More", exact: true });
  const overview = sheet.getByRole("list", { name: "Overview", exact: true });
  const dashboard = overview.getByRole("link", { name: "Dashboard", exact: true });
  await expect(dashboard).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();

  await menu.click();
  await dashboard.click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(sheet).not.toBeVisible();
});

test("keeps current links inside the compact menu at 200 percent zoom", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  for (const [route, name] of [
    ["/admin", "Dashboard"],
    ["/admin/event-attendance", "Event attendance"],
  ]) {
    await page.goto(route);
    await page.locator("html").evaluate((root) => {
      root.style.zoom = "2";
    });
    await page.getByRole("button", { name: "Menu", exact: true }).click();

    const sheet = page.getByRole("dialog", { name: "More", exact: true });
    const current = sheet.getByRole("link", { name, exact: true });
    await expect(current).toHaveAttribute("aria-current", "page");
    await expect(current.locator(".admin-more-current")).toBeVisible();
    await expect
      .poll(() =>
        current.evaluate((link) => {
          const body = link.closest(".adm-dialog__body");
          const mark = link.querySelector(".admin-more-current");
          if (!body || !mark) throw new Error("The current row has no sheet body or marker.");
          const marker = mark.getBoundingClientRect();
          const row = link.getBoundingClientRect();
          return Math.max(
            link.scrollWidth - link.clientWidth,
            body.scrollWidth - body.clientWidth,
            marker.right - Math.min(row.right, innerWidth),
          );
        }),
      )
      .toBeLessThanOrEqual(1);
  }
});

test("keeps compact menu keyboard focus through a viewport resize", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/settings");

  const sheet = page.getByRole("dialog", { name: "More", exact: true });
  const dockMenu = page
    .getByRole("navigation", { name: "Admin mobile navigation" })
    .getByRole("button", { name: "More", exact: true });
  const dashboard = sheet.getByRole("link", { name: "Dashboard", exact: true });
  await dockMenu.click();
  await expect(dashboard).toHaveCount(0);

  await page.setViewportSize({ width: 240, height: 844 });
  await expect(dashboard).toBeVisible();
  await dashboard.focus();

  await page.setViewportSize({ width: 241, height: 844 });
  await expect(page.locator(".admin-shell:not([data-compact-dock])")).toBeAttached();
  await expect(sheet).toBeVisible();
  await expect(dashboard).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dockMenu).toBeFocused();

  await dockMenu.click();
  await expect(sheet).toBeVisible();
  await expect(dashboard).toHaveCount(0);
});
