import { expect, test as base, type BrowserContext, type Page } from "@playwright/test";
import { prepareAdmin } from "./helpers/admin";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3002";
let sharedContext: BrowserContext | null = null;
let sharedPage: Page | null = null;

const test = base.extend<{ page: Page }>({
  page: async ({ browser }, runTest, testInfo) => {
    if (!sharedContext || !browser.contexts().includes(sharedContext)) {
      await sharedContext?.close().catch(() => {});
      const { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent } = testInfo.project.use;
      sharedContext = await browser.newContext({
        baseURL,
        viewport,
        deviceScaleFactor,
        isMobile,
        hasTouch,
        userAgent,
      });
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

type Measured = {
  phoneWidth: boolean;
  coarse: boolean;
  minHeight: number;
  close: { width: number; height: number } | null;
  help: { width: number; height: number } | null;
  back: { width: number; height: number } | null;
};

async function measureHeadControls(scope: Page, dialogName: string): Promise<Measured> {
  return await scope.getByRole("dialog", { name: dialogName }).evaluate((element) => {
    const box = (selector: string) => {
      const target = element.querySelector<HTMLElement>(selector);
      if (!target) return null;
      const rect = target.getBoundingClientRect();
      return { width: Math.round(rect.width), height: Math.round(rect.height) };
    };
    const close = element.querySelector<HTMLElement>(".adm-dialog__close");
    return {
      phoneWidth: window.matchMedia("(max-width: 767px)").matches,
      coarse: window.matchMedia("(pointer: coarse)").matches,
      minHeight: close ? Number.parseFloat(window.getComputedStyle(close).minHeight) : 0,
      close: box(".adm-dialog__close"),
      help: box(".adm-dialog__head .adm-help-tip"),
      back: box("[data-dialog-cancel]"),
    };
  });
}

/**
 * A-06 (AUDUI) plus adversary I3: every dialog head control on a phone must
 * offer a 44px touch target, and the target must come from the CSS, not from a
 * pointer assumption the narrow projects do not make.
 *
 * The original guard read one dialog's close button and carried an unasserted
 * `coarse` flag, so a head control that lost its minimum could hide behind an
 * unexercised branch. This version asserts the applied minimum and covers the
 * DialogStack Back control and the toolbar actions as well.
 */
test("every dialog head control keeps a 44px touch target at phone widths", async ({ page }) => {
  test.setTimeout(120_000);
  // The enter keyframe scales the dialog from .98, so a rect read mid-animation
  // is smaller than the resting target. Settle the animations first.
  await page.emulateMedia({ reducedMotion: "reduce" });
  // The narrowest supported phone is the tightest layout, so the whole
  // assertion runs at 320px: a control that only fits at 390 fails here.
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/admin/records");
  await page.getByRole("button", { name: "Add record", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add record" });
  await expect(dialog).toBeVisible();
  await dialog.evaluate((element) =>
    Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)),
  );
  const add: Measured = await measureHeadControls(page, "Add record");
  expect(add.phoneWidth).toBe(true);
  // Which mechanism supplies the target depends on the device (a phone with a
  // touch digitiser reports `pointer: coarse`, a narrow desktop window does
  // not), so the contract asserted here is the computed one: the CSS minimum
  // and the rendered box are both at least 44px at a phone width.
  expect(add.minHeight).toBeGreaterThanOrEqual(44);
  expect(add.close).not.toBeNull();
  expect(add.close?.height).toBeGreaterThanOrEqual(44);
  expect(add.close?.width).toBeGreaterThanOrEqual(44);
  if (add.help) expect(add.help.height).toBeGreaterThanOrEqual(44);

  await page.goto("/admin/finances");
  const download = page.getByRole("button", { name: "Download CSV", exact: true });
  await expect(download).toBeVisible();
  expect((await download.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);

  await page.goto("/admin/ui-kit");
  const more = page.getByTestId("kit-toolbar").getByRole("button", { name: "More actions" });
  await expect(more).toBeVisible();
  expect((await more.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await more.click();
  const actions = page.getByRole("dialog", { name: "More actions" });
  await expect(actions).toBeVisible();
  const menuDownload = actions.getByRole("button", { name: "Download CSV", exact: true });
  await expect(menuDownload).toBeVisible();
  expect((await menuDownload.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  // The trigger also closes the popover.
  await expect(more).toHaveAttribute("aria-expanded", "true");
  const closeBox = await more.boundingBox();
  expect(closeBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(closeBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  await more.click();
  await expect(actions).toBeHidden();
  await more.click();
  await expect(actions).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(actions).toBeHidden();

  // A pushed DialogStack view adds the Back control to the same head; it is
  // the control an officer uses to leave a destructive stage.
  await page.goto("/admin/records");
  await page.getByRole("button", { name: "Add record", exact: true }).click();
  const addDialog = page.getByRole("dialog", { name: "Add record" });
  // Dirty the draft so leaving it always raises the Discard stage: the Back
  // control below is then asserted unconditionally, never skipped.
  await addDialog.locator("#record-title").fill("zz-kit4-touch");
  await addDialog.getByRole("button", { name: "Cancel" }).click();
  const discard = page.getByRole("dialog", { name: "Discard changes?" });
  await expect(discard).toBeVisible();
  await discard.evaluate((element) =>
    Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)),
  );
  const back = discard.getByRole("button", { name: "Back" });
  const backBox = await back.boundingBox();
  expect(backBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(backBox?.width ?? 0).toBeGreaterThanOrEqual(44);
});
/**
 * M3 (adversary): the round-2 changes own two new surfaces, so they carry
 * their own axe run: an open dialog head with its Close/Help/Back controls,
 * and the framework not-found error state. Serious or critical findings fail.
 */
/**
 * The nested-page trail is the one place the top bar shows a parent, so the
 * separator and the single-row geometry are asserted here rather than left to
 * a visual review: a parent and a current page on separate lines is a layout
 * regression, not a style choice.
 */
test("a nested page shows one breadcrumb row with a desktop separator or phone Back link", async ({
  page,
}) => {
  for (const width of [1440, 834, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/admin/projects");
    const row = page.locator("a[href*='/admin/projects/']:visible").first();
    await expect(row).toBeVisible();
    await row.click();
    await expect(page).toHaveURL(/\/admin\/projects\/[^/]+/);
    // Wait for the editor to publish its own heading: measuring during the
    // handoff would read the previous page's geometry.
    await expect(page.locator("h1#admin-page-title")).not.toHaveText("Project");
    const trail = page.locator(".admin-topbar-title");
    await expect(trail).toBeVisible();
    await expect(trail.locator("li")).toHaveCount(2);
    // The separator is decorative: it is painted by CSS on the current item,
    // so it never enters the accessible name of either link or heading.
    const separator = await trail
      .locator("li")
      .nth(1)
      .evaluate((element) => window.getComputedStyle(element, "::before").content);
    if (width >= 768) {
      expect(separator).toContain("/");
      await expect(trail.locator(".admin-topbar-parent")).toBeVisible();
    } else {
      expect(separator).toBe("none");
      const back = trail.getByRole("link", { name: "Back to Projects", exact: true });
      await expect(back).toBeVisible();
      await expect(back).toHaveAttribute("href", "/admin/projects");
      const box = (await back.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      await expect(trail.locator(".admin-topbar-parent")).not.toBeVisible();
    }
    const geometry = await trail.evaluate((element) => {
      const items = Array.from(element.querySelectorAll("li")).map((item) => {
        const box = item.getBoundingClientRect();
        return { top: Math.round(box.top), height: Math.round(box.height) };
      });
      return { items, rowHeight: Math.round(element.getBoundingClientRect().height) };
    });
    // The trail is one row: both items start within one line box of each
    // other. At desktop and tablet widths the row is exactly the title's
    // single line. At phone widths the record's own name may use the second
    // line the top bar already gives a long title, so the bound is derived
    // from the rendered title lines rather than a fixed pixel count.
    expect(geometry.items).toHaveLength(2);
    expect(Math.abs(geometry.items[0].top - geometry.items[1].top)).toBeLessThanOrEqual(28);
    const titleLine = await page.locator(".admin-topbar-title h1").evaluate((element) => {
      const style = window.getComputedStyle(element);
      return parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2;
    });
    // At 360px and above the title is one line by contract (white-space:
    // nowrap), so the trail must be one line too. Below 360px the kit
    // deliberately lets a long title wrap, so the row may grow with it; the
    // assertion there is only that the trail never stacks into a list.
    if (width >= 360) expect(geometry.rowHeight).toBeLessThanOrEqual(titleLine * 2);
    else expect(geometry.rowHeight).toBeLessThanOrEqual(titleLine * 6);
    expect(
      await page
        .locator(".admin-topbar-title h1")
        .evaluate((element) => element.textContent?.trim() ?? ""),
    ).not.toBe("");
  }
});

test("the active rail row and all five dock items fit narrow layouts", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium", "This test sets its own viewport widths.");

  for (const width of [1440, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/admin/records");
    const active = page.locator('.admin-nav-item[aria-current="page"]');
    await expect(active).toHaveAccessibleName("Records");
    const marker = await active.evaluate((row) => {
      const before = getComputedStyle(row, "::before");
      return {
        position: before.position,
        height: parseFloat(before.height),
        top: parseFloat(before.top) + parseFloat(before.marginTop),
        rowHeight: row.getBoundingClientRect().height,
      };
    });
    expect(marker.position).toBe("absolute");
    expect(marker.top).toBeGreaterThan(0);
    expect(marker.top + marker.height).toBeLessThan(marker.rowHeight);
    expect(marker.top * 2 + marker.height).toBeCloseTo(marker.rowHeight, 0);

    const items = page.locator(".admin-nav-item");
    const iconShapes = await items
      .locator("svg")
      .evaluateAll((icons) => icons.map((i) => i.innerHTML));
    expect(new Set(iconShapes).size).toBe(iconShapes.length);
  }

  for (const width of [320, 393, 640]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/admin/projects");
    const dock = page.getByRole("navigation", { name: "Admin mobile navigation" });
    await expect(dock.getByRole("button", { name: "More", exact: true })).toBeInViewport();
    const items = await dock.locator(".admin-tabbar-item").evaluateAll((nodes) =>
      nodes.map((node) => {
        const { left, right, width } = node.getBoundingClientRect();
        return { left, right, width };
      }),
    );
    expect(items).toHaveLength(5);
    for (const item of items) {
      expect(item.left).toBeGreaterThanOrEqual(0);
      expect(item.right).toBeLessThanOrEqual(width);
      expect(item.width).toBeCloseTo(width / 5, 0);
    }
    const newProject = page.getByRole("button", { name: "New project", exact: true });
    await expect(newProject.getByText("New project", { exact: true })).toBeInViewport();
    await expect(page.locator(".adm-sort-button__short")).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  }
});

test("overflow controls reveal the last Settings tab", async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 800 });
  await page.goto("/admin/settings");
  const tabs = page.getByRole("tablist", { name: "Settings sections" });
  await expect(tabs).toBeVisible();
  const history = tabs.getByRole("tab", { name: "History", exact: true });
  const next = page.getByRole("button", { name: "Scroll to later tabs" });
  const clippedRight = () =>
    history.evaluate((tab) => {
      const strip = tab.closest('[role="tablist"]')!;
      return tab.getBoundingClientRect().right - strip.getBoundingClientRect().right;
    });
  const scrollLeft = () => tabs.evaluate((strip) => strip.scrollLeft);

  await expect.poll(clippedRight).toBeGreaterThan(1);
  const tabCount = await tabs.getByRole("tab").count();
  for (let step = 0; step < tabCount && (await clippedRight()) > 1; step++) {
    const before = await scrollLeft();
    await next.click();
    await expect.poll(scrollLeft).toBeGreaterThan(before);
  }
  await expect.poll(clippedRight).toBeLessThanOrEqual(1);
  await history.click();
  await expect(history).toHaveAttribute("aria-selected", "true");
});

test("dialog and error states have no serious axe violations", async ({ page }) => {
  test.setTimeout(180_000);
  const { AxeBuilder } = (await import(
    "@axe-core/playwright"
  )) as typeof import("@axe-core/playwright");
  for (const theme of ["light", "dark"]) {
    await page.evaluate((t) => window.localStorage.setItem("fte-ssc-theme", t), theme);
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/admin/records");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await page.getByRole("button", { name: "Add record", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Add record" });
    await expect(dialog).toBeVisible();
    await dialog.evaluate((element) =>
      Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)),
    );
    // axe blends element opacity into its contrast math, so analyse only at
    // the resting opacity; a mid-fade read reports a blended pair that the
    // officer never sees. This polls state, never a fixed sleep.
    await expect
      .poll(() => dialog.evaluate((element) => window.getComputedStyle(element).opacity === "1"))
      .toBe(true);
    const dialogResults = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .include("dialog[open]")
      .analyze();
    expect(
      dialogResults.violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .map((v) => `${v.id}@${theme}`),
    ).toEqual([]);
    await page.keyboard.press("Escape");
    // Scan the authenticated recovery panel, not the unauthenticated public 404.
    await page.goto("/admin/does-not-exist");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const recovery = page
      .locator(".admin-shell")
      .getByRole("region", { name: "This admin page isn’t here" });
    await expect(recovery.getByRole("heading", { level: 2 })).toBeVisible();
    await expect(recovery.getByRole("link", { name: "Go to Dashboard" })).toBeVisible();
    const recoveryResults = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .include(".admin-shell .admin-error-state")
      .analyze();
    expect(
      recoveryResults.violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .map((v) => `${v.id}@${theme}`),
      `admin recovery panel in ${theme} theme`,
    ).toEqual([]);
  }
  await page.evaluate(() => window.localStorage.setItem("fte-ssc-theme", "light"));
});
