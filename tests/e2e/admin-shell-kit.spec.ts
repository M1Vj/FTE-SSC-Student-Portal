import { expect, test as base, type BrowserContext, type Page } from "@playwright/test";
import { prepareAdmin } from "./helpers/admin";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3002";
let sharedContext: BrowserContext | null = null;

const test = base.extend<{ page: Page }>({
  page: async ({ browser }, runTest, testInfo) => {
    if (!sharedContext || !browser.contexts().includes(sharedContext)) {
      await sharedContext?.close().catch(() => {});
      sharedContext = await browser.newContext({ ...testInfo.project.use, baseURL });
      const loginPage = await sharedContext.newPage();
      await prepareAdmin(loginPage);
      const helperUrl = new URL("./helpers/admin-login.mjs", import.meta.url);
      const helper = (await import(helperUrl.href)) as {
        adminLogin: (page: Page, base: string) => Promise<boolean>;
      };
      expect(await helper.adminLogin(loginPage, baseURL)).toBe(true);
      await expect(loginPage.locator(".admin-shell")).toBeVisible();
      await loginPage.close();
    }
    const page = await sharedContext.newPage();
    await prepareAdmin(page);
    try {
      await runTest(page);
    } finally {
      await page.close();
    }
  },
});

test.afterAll(async () => {
  await sharedContext?.close();
  sharedContext = null;
});

// F9: baseline theme, viewport, and motion before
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

test("one h1 in the top bar and no page hero", async ({ page }) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/admin/ui-kit");
    await expect(page.locator(".admin-shell")).toBeVisible();
    const headings = page.getByRole("heading", { level: 1 });
    await expect(headings).toHaveCount(1);
    await expect(headings.first()).toBeVisible();
    const topbar = page.locator(".admin-topbar");
    await expect(topbar.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.locator(".admin-kit-page-header")).toHaveCount(0);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/records");
  await expect(
    page.locator(".admin-topbar").getByRole("heading", { level: 1, name: "Records" }),
  ).toBeVisible();

  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto("/admin/settings?tab=accounts");
  await page.locator("html").evaluate((root) => {
    root.style.zoom = "2";
  });
  const topbar = page.locator(".admin-topbar");
  const menu = topbar.getByRole("button", { name: "Menu", exact: true });
  await expect(menu).toBeInViewport({ ratio: 1 });
  const settings = topbar.getByRole("heading", { name: "Settings", exact: true });
  await expect.poll(() => settings.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await expect(page.getByRole("tab", { name: "Officer accounts", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await menu.press("Enter");
  const sheet = page.getByRole("dialog", { name: "More", exact: true });
  await expect(sheet).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(menu).toBeFocused();
});

test("active sidebar link stays navigable and desktop rail toggle collapses and expands", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin");
  await page.evaluate(() => window.localStorage.setItem("fte-admin-rail", "expanded"));
  await page.reload();
  // Next's development badge covers the collapsed rail toggle in headless Chrome.
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await expect(page.locator(".admin-shell")).toBeVisible();
  const rail = page.locator(".admin-sidebar");
  await expect
    .poll(async () => Math.round(await rail.evaluate((el) => el.getBoundingClientRect().width)))
    .toBe(240);
  const active = page.locator(".admin-nav-item.is-active").first();
  await expect(active).toHaveAttribute("aria-current", "page");
  await expect(active).toHaveAccessibleName("Dashboard");
  await expect(active).not.toHaveAttribute("aria-expanded", /.+/);
  const toggle = page.getByRole("button", { name: "Collapse sidebar" });
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const before = page.url();
  await toggle.press("Space");
  await expect
    .poll(async () => Math.round(await rail.evaluate((el) => el.getBoundingClientRect().width)))
    .toBe(72);
  expect(page.url()).toBe(before);
  expect(await page.evaluate(() => window.localStorage.getItem("fte-admin-rail"))).toBe(
    "collapsed",
  );
  const expandToggle = page.getByRole("button", { name: "Expand sidebar" });
  await expect(expandToggle).toHaveAttribute("aria-expanded", "false");
  await expandToggle.click();
  await expect
    .poll(async () => Math.round(await rail.evaluate((el) => el.getBoundingClientRect().width)))
    .toBe(240);
  await expect(page.getByRole("button", { name: "Collapse sidebar" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Help", exact: true })).toHaveCount(0);

  await page.setViewportSize({ width: 800, height: 900 });
  await expect(page.locator(".admin-rail-toggle")).toBeHidden();
  await expect
    .poll(async () => Math.round(await rail.evaluate((el) => el.getBoundingClientRect().width)))
    .toBe(72);
});

test("no View public site button in the top bar", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/ui-kit");
  const topbar = page.locator(".admin-topbar");
  await expect(topbar.getByRole("link", { name: "View public site" })).toHaveCount(0);
  await page.locator(".admin-topbar .admin-account-button").click();
  await expect(page.getByRole("menuitem", { name: "View public site" })).toBeVisible();
  await page.keyboard.press("Escape");
});

test("account menu keeps its accessible name and keyboard focus on phones", async ({ page }) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/admin/ui-kit");
    const account = page.getByRole("button", { name: "Account menu" });
    await expect(account).toBeVisible();
    // The name carries the signed-in user (never a bare "Account menu").
    await expect(account).toHaveAccessibleName(/Account menu for .+/);
    await account.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Sign out", exact: true })).toBeVisible();
    // Safety-critical rows are menu groups, never skipped menu noise.
    await expect(page.getByRole("group", { name: "Signed in" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitem", { name: "Sign out", exact: true })).toBeHidden();
    await expect(account).toBeFocused();
  }
});

test("current nav item anchors tours at desktop and phone widths", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/records");
  await expect(page.locator('[data-tour="nav-current"]:visible')).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/records");
  await expect(page.locator('.admin-tabbar [data-tour="nav-current"]')).toHaveCount(1);
});

test("v3: no Test mode text in the top bar; account menu carries it", async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/admin/ui-kit");
    await expect(page.locator(".admin-shell")).toBeVisible();
    await expect(page.locator(".admin-topbar .admin-test-chip")).toHaveCount(0);
    const visibleTestMode = await page
      .locator(".admin-topbar")
      .getByText("Test mode", { exact: false })
      .evaluateAll((elements) =>
        elements
          .filter((element) => {
            const style = getComputedStyle(element);
            return !(
              element.classList.contains("admin-kit-sr-only") &&
              style.clipPath === "inset(50%)" &&
              style.width === "1px" &&
              style.height === "1px"
            );
          })
          .map((element) => element.textContent),
      );
    expect(visibleTestMode).toEqual([]);
    await expect(page.locator(".admin-kit-test-notice")).toHaveCount(0);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/ui-kit");
  await page.getByRole("button", { name: /Account menu/ }).click();
  const menu = page.getByRole("menu", { name: "Account" });
  await expect(page.getByRole("menu")).toHaveCount(1);
  await expect(menu.getByText("Test mode", { exact: true }).first()).toBeVisible();
  await expect(menu).toContainText("Changes stay on this computer");
  const menuBox = await menu.boundingBox();
  const firstRow = await page.locator(".admin-menu-testmode").boundingBox();
  expect(menuBox && firstRow ? firstRow.y - menuBox.y : 0).toBeLessThanOrEqual(24);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Help", exact: true })).toHaveCount(0);
  const account = page.getByRole("button", { name: /^Account menu/ });
  await account.click();
  await expect(page.getByRole("menu")).toHaveCount(1);
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Take a tour", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(account).toBeFocused();
  await expect(page.locator(".admin-account-avatar[aria-description='Test mode']")).toHaveCount(1);
});

test("v3: phone top bar is one 56px row", async ({ page }) => {
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/admin/finances");
    await expect(page.locator(".admin-shell")).toBeVisible();
    const bar = page.locator(".admin-topbar");
    const height = await bar.evaluate((element) => element.getBoundingClientRect().height);
    expect(Math.abs(height - 56)).toBeLessThanOrEqual(1);
    const centers = await bar.locator(":scope > *").evaluateAll((children) =>
      children.map((child) => {
        const box = child.getBoundingClientRect();
        return box.top + box.height / 2;
      }),
    );
    for (const center of centers.slice(1)) {
      expect(Math.abs(center - (centers[0] as number))).toBeLessThanOrEqual(1);
    }
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  }
});

test("v3: current nav item has a soft tint, no border, and an edge indicator", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/records");
  const current = page.locator(".admin-nav-item.is-active");
  await expect(current).toBeVisible();
  const style = await current.evaluate((element) => {
    const computed = getComputedStyle(element);
    return {
      borderWidth: computed.borderWidth,
      background: computed.backgroundColor,
    };
  });
  expect(style.borderWidth).toBe("0px");
  expect(style.background).not.toBe("rgba(0, 0, 0, 0)");
  async function placement() {
    const marker = await current.evaluate((element) => {
      const bar = getComputedStyle(element, "::before");
      const item = element.getBoundingClientRect();
      return {
        top: item.top,
        insetStart: bar.insetInlineStart,
        size: [bar.width, bar.height],
        height: item.height,
        margins: [parseFloat(bar.marginTop), parseFloat(bar.marginBottom)],
      };
    });
    expect(marker.size).toEqual(["3px", "20px"]);
    expect(marker.insetStart).toBe("4px");
    expect(marker.margins[0]).toBeCloseTo(marker.margins[1]);
    expect(marker.margins[0] + 20 + marker.margins[1]).toBeCloseTo(marker.height);
    return marker.top;
  }
  const recordsMarkerTop = await placement();
  await page.getByRole("link", { name: "Finances" }).first().click();
  await expect(page).toHaveURL(/\/admin\/finances/);
  await expect(current).toHaveAccessibleName("Finances");
  await expect(current).toHaveAttribute("aria-current", "page");
  expect(Math.abs((await placement()) - recordsMarkerTop)).toBeGreaterThan(4);
  expect(
    await page
      .getByRole("link", { name: "Records", exact: true })
      .evaluate((element) => getComputedStyle(element, "::before").content),
  ).toBe("none");
});

test("v3: rail fills the viewport while scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/settings");
  await expect(page.locator(".admin-shell")).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const box = await page.locator(".admin-sidebar").boundingBox();
  expect(box).not.toBeNull();
  const viewport = await page.evaluate(() => window.innerHeight);
  expect(Math.abs((box as { y: number }).y)).toBeLessThanOrEqual(1);
  expect(Math.abs((box as { height: number }).height - viewport)).toBeLessThanOrEqual(1);
});

test("v3: phone tab bar marks the active tab and clears content", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/records");
  const tabs = page.getByRole("navigation", { name: "Admin mobile navigation" });
  const active = tabs.locator(".is-active");
  await expect(active).toHaveCount(1);
  const marker = await active.evaluate((element) => {
    const computed = getComputedStyle(element, "::before");
    return { width: parseFloat(computed.width), height: parseFloat(computed.height) };
  });
  expect(marker.width).toBeGreaterThan(0);
  expect(marker.height).toBeGreaterThan(0);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const clearance = await page.evaluate(() => {
    const bar = document.querySelector(".admin-tabbar")!.getBoundingClientRect();
    const content = document.querySelector(".admin-content")!;
    const box = content.getBoundingClientRect();
    const padBottom = parseFloat(getComputedStyle(content).paddingBottom || "0");
    return { barTop: bar.top, lastElementBottom: box.bottom - padBottom };
  });
  expect(clearance.lastElementBottom).toBeLessThanOrEqual(clearance.barTop - 15);
});

test("phone tab bar with a More menu", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/ui-kit");
  const tabs = page.getByRole("navigation", { name: "Admin mobile navigation" });
  await expect(tabs.getByRole("link", { name: "Dashboard" })).toBeVisible();
  await expect(tabs.getByRole("link", { name: "Projects" })).toBeVisible();
  await expect(tabs.getByRole("link", { name: "Finances" })).toBeVisible();
  await expect(tabs.getByRole("link", { name: "Records" })).toBeVisible();
  await tabs.getByRole("button", { name: "More" }).click();
  const sheet = page.getByRole("dialog", { name: "More", exact: true });
  await expect(sheet).toBeVisible();
  for (const name of ["Meetings", "Officers", "Messages", "Settings"]) {
    await expect(sheet.getByRole("link", { name })).toBeVisible();
  }
  const setup = sheet.getByRole("list", { name: "Setup", exact: true });
  await expect(setup.getByRole("link")).toHaveText(["Officers", "Settings", /^Trash/]);
  const trash = setup.getByRole("link", { name: /^Trash(?: \(\d+ items?\))?$/ });
  await expect(trash).toHaveAttribute("href", "/admin/trash");
  const publicLink = sheet.getByRole("link", { name: "View public site", exact: true });
  await expect(publicLink).toBeVisible();
  await expect(publicLink).toHaveAttribute("href", "/");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
});
