import { expect, test as base, type BrowserContext, type Page } from "@playwright/test";

import { paymentFixtures } from "../../src/domain/payments-fixture";
import { prepareAdmin } from "./helpers/admin";
import {
  expectEqualGaps,
  expectEqualHeights,
  expectOnGrid,
  expectSameLeft,
  expectSameTop,
} from "./helpers/geometry";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3002";
let sharedContext: BrowserContext | null = null;
let sharedPage: Page | null = null;

const test = base.extend<{ page: Page }>({
  page: async ({ browser }, runTest, testInfo) => {
    if (!sharedContext || !browser.contexts().includes(sharedContext)) {
      await sharedContext?.close().catch(() => {});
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

async function openShowcase(page: Page, width: number, height = 900) {
  await page.setViewportSize({ width, height });
  await page.goto("/admin/ui-kit");
  await expect(page.locator(".admin-kit-showcase")).toHaveCount(1);
  await expect(page.locator(".admin-shell")).toBeVisible();
  await expect(page.getByRole("search", { name: "Showcase filters" })).toBeVisible();
  await expect(page.locator(".admin-kit-error-summary")).toBeFocused();
  const toolbar = page.locator("[data-testid='kit-toolbar'] .adm-page-toolbar");
  const compact = await toolbar.evaluate(
    (el) => el.parentElement!.getBoundingClientRect().width < 720,
  );
  await expect(toolbar.locator(".adm-page-toolbar__controls")).toHaveCSS(
    "display",
    compact ? "flex" : "contents",
  );
  await page.evaluate(() => window.scrollTo(0, 0));
}

async function replayTour(page: Page) {
  await page.getByRole("button", { name: /^Account menu/ }).click();
  await page.getByRole("menuitem", { name: "Take a tour", exact: true }).click();
}

test("the filter popover replaces chips", async ({ page }) => {
  await openShowcase(page, 1440);
  const filterButton = page.getByRole("button", { name: /^Filter/ });
  await filterButton.scrollIntoViewIfNeeded();
  await filterButton.click();
  await expect(page.getByRole("group", { name: /^Status\b/ })).toBeVisible();
  await page.getByRole("checkbox", { name: /Published/ }).check();
  await page.keyboard.press("Escape");
  await expect(filterButton).toHaveAttribute("aria-label", "Filter, 1 filter active");
  await expect(filterButton.getByText("1")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Remove filter Status: 1 selected" }),
  ).toBeVisible();
  await expect(filterButton).toBeFocused();
  await page.getByRole("button", { name: "Remove filter Status: 1 selected" }).click();
  await expect(page.getByRole("button", { name: /^Remove filter Status/ })).toHaveCount(0);
  await expect(filterButton).toHaveAttribute("aria-label", "Filter");
});

test("phone filter is a centered dialog", async ({ page }) => {
  await openShowcase(page, 390);
  await page.getByRole("button", { name: /^Filter/ }).click();
  const dialog = page.getByRole("dialog", { name: "Filter" });
  await expect(dialog).toBeVisible();
  const centers = await dialog.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, viewport: window.innerWidth / 2 };
  });
  expect(Math.abs(centers.x - centers.viewport)).toBeLessThanOrEqual(2);
  await expect(dialog.getByRole("button", { name: "Reset", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Done", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeVisible();
  await expect(dialog.getByLabel("Updated after")).toHaveAttribute("type", "date");
  await expect(dialog.locator(".adm-cal")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test("the sort menu renames its button", async ({ page }) => {
  await openShowcase(page, 1440);
  const updatedDates = page.locator('[data-testid="kit-paged"] tbody td:last-child');
  const dates = async () => (await updatedDates.allTextContents()).map((date) => Date.parse(date));
  const newestFirst = await dates();
  expect(newestFirst.length).toBeGreaterThan(1);
  expect(newestFirst).toEqual([...newestFirst].sort((a, b) => b - a));
  const sortButton = page.getByRole("button", { name: "Sort: Newest" });
  await sortButton.scrollIntoViewIfNeeded();
  await sortButton.click();
  await page.getByRole("menuitemradio", { name: "Oldest" }).click();
  await expect(page.getByRole("button", { name: "Sort: Oldest" })).toBeVisible();
  const oldestFirst = await dates();
  expect(oldestFirst).toEqual([...oldestFirst].sort((a, b) => a - b));
});

test("tables scroll inside themselves", async ({ page }) => {
  await openShowcase(page, 1440, 900);
  await expect(page.locator("[data-testid='kit-geometry-table'] .adm-scroll-list")).toBeHidden();
  const scroller = page.locator("[data-testid='kit-geometry-table'] .adm-scroll-table");
  const scrollerBox = await scroller.evaluate((el) => ({
    scroll: el.scrollHeight,
    client: el.clientHeight,
  }));
  expect(scrollerBox.scroll).toBeGreaterThan(scrollerBox.client);
  await page.getByRole("button", { name: /^Filter/ }).click();
  await page.getByRole("checkbox", { name: /Published/ }).check();
  await page.keyboard.press("Escape");
  const rows = page.locator("[data-testid='kit-geometry-table'] tbody tr");
  await expect(rows).toHaveCount(23);
  await expect(page.locator("[data-testid='kit-paged'] .adm-pagination")).toHaveCount(0);
  const docFiltered = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.getByRole("button", { name: /^Filter/ }).click();
  await page.getByRole("checkbox", { name: /Published/ }).uncheck();
  await page.getByRole("checkbox", { name: /Ongoing/ }).check();
  await page.keyboard.press("Escape");
  await expect(rows).toHaveCount(34);
  const pager = page.locator("[data-testid='kit-paged'] .adm-pagination");
  await expect(pager).toBeVisible();
  const pagerHeight = await pager.evaluate((el) => el.getBoundingClientRect().height);
  const docRefiltered = await page.evaluate(() => document.documentElement.scrollHeight);
  expect(Math.abs(docRefiltered - pagerHeight - docFiltered)).toBeLessThanOrEqual(4);
  await page.getByRole("button", { name: "Remove filter Status: 1 selected" }).click();
  await expect(page.locator("[data-testid='kit-geometry-table'] tbody tr")).toHaveCount(80);
  await scroller.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  const headerTop = await page
    .locator("[data-testid='kit-geometry-table'] thead tr")
    .evaluate((el) => el.getBoundingClientRect().top);
  const scrollTop = await scroller.evaluate((el) => el.getBoundingClientRect().top);
  expect(Math.abs(headerTop - scrollTop)).toBeLessThanOrEqual(2);
});

test("phone lists are plain divided rows", async ({ page }) => {
  await openShowcase(page, 390);
  const row = page.locator("[data-testid='kit-geometry-table'] .adm-scroll-list__button").first();
  await expect(row).toBeVisible();
  const style = await row.evaluate((el) => {
    const computed = window.getComputedStyle(el);
    return { radius: computed.borderRadius, shadow: computed.boxShadow };
  });
  expect(style.radius === "0px" || style.radius === "0px 0px 0px 0px").toBe(true);
  expect(style.shadow).toBe("none");
  await expect(page.locator("[data-testid='kit-geometry-table'] table")).not.toBeVisible();
  await expect(page.locator("[data-testid='kit-geometry-table'] .adm-scroll-list")).toBeVisible();
});

test("dialogs are centered, never side panels", async ({ page }) => {
  for (const width of [1440, 390]) {
    await openShowcase(page, width);
    await page.getByTestId("kit-open-dialog").click();
    const dialog = page.getByRole("dialog", { name: "Add project" });
    await expect(dialog).toBeVisible();
    const centers = await dialog.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, viewport: window.innerWidth / 2 };
    });
    expect(Math.abs(centers.x - centers.viewport)).toBeLessThanOrEqual(2);
    await expectEqualHeights([
      dialog.getByRole("button", { name: "Cancel" }),
      dialog.getByRole("button", { name: "Save project" }),
    ]);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  }
});

test("ReasonDialog requires a reason", async ({ page }) => {
  await openShowcase(page, 1440);
  await page.getByTestId("kit-open-reason").click();
  const dialog = page.getByRole("dialog", { name: "Correct this expense" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel(/Reason/).fill("short");
  await dialog.getByRole("button", { name: "Save correction" }).click();
  await expect(dialog.getByText("Write at least 10 characters.")).toBeVisible();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
});

test("retained HelpTip explains consequences without obvious Status help", async ({ page }) => {
  const errors: string[] = [];
  const collectError = (message: import("@playwright/test").ConsoleMessage) => {
    if (message.type() === "error") errors.push(`${message.text()} ${message.location().url}`);
  };
  page.on("console", collectError);
  await openShowcase(page, 1440);
  await expect(page.getByRole("button", { name: "About Status", exact: true })).toHaveCount(0);
  await page.goto("/admin/finances");
  await expect(page.locator(".admin-shell")).toBeVisible();
  const trigger = page.getByRole("button", { name: "About Balance", exact: true }).first();
  await trigger.click();
  const pop = page.getByRole("dialog", { name: "Balance", exact: true });
  await expect(pop).toContainText("Opening funds plus inflows, minus spending and commitments.");
  await expect(pop).toContainText("Approved private expenses count too.");
  await expect(pop.getByText(/What it is|What it changes|What the public sees/)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(pop).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(pop).toBeVisible();
  await page.keyboard.press("Escape");
  page.off("console", collectError);
  expect(errors).toEqual([]);
});

test("history lists critical events with reasons", async ({ page }) => {
  await openShowcase(page, 1440);
  await page.getByTestId("kit-open-history").click();
  const dialog = page.getByRole("dialog", { name: "History" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Voided by admin")).toBeVisible();
  await expect(dialog.getByText("Duplicate charge for the same vendor.")).toBeVisible();
  await page.keyboard.press("Escape");
});

test("pagination walks the list", async ({ page }) => {
  await openShowcase(page, 1440);
  const bar = page.locator("[data-testid='kit-paged'] .adm-pagination");
  const rows = page.locator("[data-testid='kit-paged'] tbody tr");
  const allNames = await page
    .locator("[data-testid='kit-geometry-table'] tbody tr td:first-child")
    .allTextContents();
  expect(allNames).toHaveLength(80);
  const names = rows.locator("td:first-child .adm-scroll-table__name");
  const firstPageNames = await names.allTextContents();
  expect(firstPageNames).toEqual(allNames.slice(0, 25));
  await expect(page.locator("[data-testid='kit-paged'] .adm-surface__header")).toContainText(
    "80 projects",
  );
  await expect(bar.getByText(/^Showing /)).toHaveCount(0);
  await expect(bar.getByText("Page 1 of 4")).toBeVisible();
  await bar.getByRole("button", { name: "Go to next page" }).click();
  await expect(bar.getByText("Page 2 of 4")).toBeVisible();
  await expect(rows).toHaveCount(25);
  expect(await names.allTextContents()).toEqual(allNames.slice(25, 50));
  await bar.getByRole("button", { name: "Go to previous page" }).click();
  await expect(bar.getByText("Page 1 of 4")).toBeVisible();
  expect(await names.allTextContents()).toEqual(firstPageNames);
});

test("pagination footer is muted meta text on toolbar-height controls", async ({ page }) => {
  await openShowcase(page, 1440);
  const bar = page.locator("[data-testid='kit-paged'] .adm-pagination");
  const info = bar.locator(".adm-pagination__page");
  expect(await info.evaluate((el) => getComputedStyle(el).fontSize)).toBe("14px");
  expect(await info.evaluate((el) => getComputedStyle(el).lineHeight)).toBe("20px");
  expect(await bar.evaluate((el) => getComputedStyle(el).padding)).toBe("12px 20px");
  const controlHeight = await page.evaluate(() =>
    matchMedia("(hover: none), (pointer: coarse), (max-width: 767px)").matches ? "44px" : "40px",
  );
  for (const next of await bar.getByRole("button").all()) {
    expect(await next.evaluate((el) => getComputedStyle(el).minHeight)).toBe(controlHeight);
  }
});

test("current nav item anchors tours at desktop and phone widths", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/records");
  await expect(page.locator('.admin-nav-item[data-tour="nav-current"]')).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/records");
  await expect(page.locator('.admin-tabbar-item[data-tour="nav-current"]')).toHaveCount(1);
});

test("OCD geometry on the showcase toolbar", async ({ page }) => {
  for (const width of [1440, 390]) {
    await openShowcase(page, width);
    const toolbar = page.locator("[data-testid='kit-toolbar'] .adm-page-toolbar");
    const search = toolbar.getByRole("searchbox", { name: "Search projects" });
    const filter = toolbar.getByRole("button", { name: /^Filter/ });
    const sort = toolbar.getByRole("button", { name: /^Sort:/ });
    const add = toolbar.getByRole("button", { name: "Add project" });
    if (width >= 720) {
      await expectEqualHeights([search, filter, sort, add]);
      await expectSameTop([search, filter, sort, add]);
      await expectEqualGaps([search, filter, sort], "x");
    } else {
      const more = toolbar.getByRole("button", { name: "More actions" });
      await expectEqualHeights([search, filter, sort]);
      await expectSameTop([filter, sort, more]);
      const searchBox = await search.boundingBox();
      const filterBox = await filter.boundingBox();
      const addBox = await add.boundingBox();
      const barBox = await toolbar.boundingBox();
      expect(searchBox?.width ?? 0).toBeGreaterThan((barBox?.width ?? 0) - 4);
      expect(Math.abs((filterBox?.y ?? 0) - (searchBox?.y ?? 0))).toBeGreaterThan(20);
      expect(Math.abs((addBox?.y ?? 0) - (filterBox?.y ?? 0))).toBeLessThanOrEqual(2);
      expect(
        Math.abs(
          (addBox?.x ?? 0) + (addBox?.width ?? 0) - ((barBox?.x ?? 0) + (barBox?.width ?? 0)),
        ),
      ).toBeLessThanOrEqual(2);
      expect(addBox?.width ?? 0).toBeLessThan(barBox?.width ?? 0);
      await more.click();
      await expect(
        page
          .getByRole("dialog", { name: "More actions" })
          .getByRole("button", { name: "Download CSV" }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
    }
    await expectSameLeft([
      page.locator("[data-testid='kit-toolbar']"),
      page.locator("[data-testid='kit-paged']"),
    ]);
    if (width >= 768) {
      const firstCellText = page
        .locator("[data-testid='kit-paged'] tbody tr")
        .first()
        .locator("td")
        .first()
        .locator(".adm-scroll-table__name");
      const headerText = page.locator("[data-testid='kit-paged'] .adm-surface__header-start");
      await expectSameLeft([firstCellText, headerText]);
    }
    await expectOnGrid(page.locator("[data-testid='kit-toolbar']"));
    await expectOnGrid(page.locator("[data-testid='kit-paged']"));
  }
});

test("status chips share one 24px shape and key figures stack label over value", async ({
  page,
}) => {
  await openShowcase(page, 1440);
  for (const name of ["Published", "Proposed", "Voided", "Draft"]) {
    const chip = page.locator("[data-testid='kit-chips']").getByText(name, { exact: true });
    expect(Math.round(await chip.evaluate((el) => el.getBoundingClientRect().height))).toBe(24);
  }
  const figures = page.locator("[data-testid='kit-figures']");
  await expect(figures).toContainText("Balance");
  const label = figures.locator(".adm-key-figures__label").first();
  const value = figures.locator(".adm-key-figures__value").first();
  expect(await label.evaluate((el) => getComputedStyle(el).fontSize)).toBe("12px");
  expect(await value.evaluate((el) => getComputedStyle(el).fontSize)).toBe("20px");
  const stacked = await figures.evaluate(() => {
    const item = document.querySelector(".adm-key-figures__item")!;
    const lab = item.querySelector(".adm-key-figures__label")!.getBoundingClientRect();
    const val = item.querySelector(".adm-key-figures__value")!.getBoundingClientRect();
    return {
      labelBottom: lab.bottom,
      valueTop: val.top,
      labelLeft: lab.left,
      valueLeft: val.left,
    };
  });
  expect(stacked.valueTop).toBeGreaterThanOrEqual(stacked.labelBottom - 1);
  expect(Math.abs(stacked.valueLeft - stacked.labelLeft)).toBeLessThanOrEqual(2);
});

test("the leave prompt uses kit styling", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((value) => window.localStorage.setItem("fte-ssc-theme", value), theme);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/ui-kit");
    await expect(page.locator(".admin-shell")).toBeVisible();
    await page.getByTestId("kit-dirty-toggle").click();
    await page.locator(".admin-nav-item").first().click();
    const dialog = page.getByRole("dialog", { name: "Leave without saving?" });
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((el) => el.closest(".admin-shell") !== null)).toBe(true);
    const centers = await dialog.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, viewport: window.innerWidth / 2 };
    });
    expect(Math.abs(centers.x - centers.viewport)).toBeLessThanOrEqual(2);
    const ratio = await dialog.getByRole("button", { name: "Leave" }).evaluate((el) => {
      const style = window.getComputedStyle(el);
      const parse = (color: string) => {
        const match = color.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
        const [r, g, b] = [match[0] / 255, match[1] / 255, match[2] / 255];
        const channel = (c: number) =>
          c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
        return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
      };
      const l1 = parse(style.color);
      const ancestors: Element[] = [];
      for (let current: Element | null = el; current; current = current.parentElement)
        ancestors.unshift(current);
      let background = [255, 255, 255];
      for (const ancestor of ancestors) {
        const channels = getComputedStyle(ancestor)
          .backgroundColor.match(/[\d.]+/g)
          ?.map(Number);
        if (!channels) throw new Error("Expected an RGB background");
        const alpha = channels[3] ?? 1;
        background = background.map(
          (channel, index) => channels[index]! * alpha + channel * (1 - alpha),
        );
      }
      const l2 = parse(`rgb(${background.join(", ")})`);
      const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
      return (hi + 0.05) / (lo + 0.05);
    });
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    await page.keyboard.press("Escape");
  }
  await page.evaluate(() => window.localStorage.setItem("fte-ssc-theme", "light"));
});

test("tours never block tests", async ({ page }) => {
  await openShowcase(page, 1440);
  await expect(page.getByText("Step 1 of")).toHaveCount(0);
});

test("account menu replays tours with either saved automatic-tour preference", async ({ page }) => {
  await openShowcase(page, 1440);
  for (const preference of ["0", "1"]) {
    await page.evaluate((value) => localStorage.setItem("fte-admin-tours-off", value), preference);
    await page.reload();
    await expect(page.locator(".admin-kit-error-summary")).toBeFocused();
    await expect(page.getByRole("button", { name: "Help", exact: true })).toHaveCount(0);
    await replayTour(page);
    const tour = page.getByRole("dialog", { name: "Tour: ui-kit", exact: true });
    await expect(tour).toBeVisible();
    await expect(tour.getByText("Step 1 of 4", { exact: true })).toBeVisible();
    await expect(tour.getByRole("button", { name: "Close", exact: true })).toHaveCount(1);
    await tour.getByRole("button", { name: "Close", exact: true }).click();
    await expect(tour).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Account menu/ })).toBeFocused();
    expect(await page.evaluate(() => localStorage.getItem("fte-admin-tours-off"))).toBe(preference);
  }
});

test("the tour starts only on request and can be replayed after reload", async ({ browser }) => {
  const context = await browser.newContext({ baseURL });
  const tourPage = await context.newPage();
  try {
    const helperUrl = new URL("./helpers/admin-login.mjs", import.meta.url);
    const helper = (await import(helperUrl.href)) as {
      adminLogin: (target: Page, base: string, options?: { tours?: boolean }) => Promise<boolean>;
    };
    expect(await helper.adminLogin(tourPage, baseURL, { tours: true })).toBe(true);
    await tourPage.evaluate(() => {
      for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
        const key = window.localStorage.key(i) ?? "";
        if (key.startsWith("fte-admin-tour:") || key === "fte-admin-tours-off")
          window.localStorage.removeItem(key);
      }
    });
    await tourPage.setViewportSize({ width: 1440, height: 900 });
    await tourPage.goto("/admin/ui-kit");
    await expect(tourPage.getByTestId("tour-invite")).toHaveCount(0);
    await expect(tourPage.locator(".admin-kit-error-summary")).toBeFocused();
    await tourPage.clock.install();
    await tourPage.clock.runFor(2000);
    const popover = tourPage.locator(".adm-tour__pop");
    await expect(popover).toHaveCount(0);
    await replayTour(tourPage);
    await expect(popover.getByText("Step 1 of 4")).toBeVisible();
    await popover.getByRole("button", { name: "Close", exact: true }).click();
    await expect(popover).toHaveCount(0);
    await tourPage.reload();
    await expect(tourPage.locator(".adm-tour__pop")).toHaveCount(0);
    await tourPage.clock.runFor(2000);
    await expect(tourPage.locator(".adm-tour__pop")).toHaveCount(0);
    await replayTour(tourPage);
    await expect(tourPage.locator(".adm-tour__pop").getByText("Step 1 of 4")).toBeVisible();
    await tourPage.keyboard.press("Escape");
    await expect(popover).toHaveCount(0);
    await expect(tourPage.getByRole("button", { name: /^Account menu/ })).toBeFocused();
  } finally {
    await context.close();
  }
});

test("phone filter opens a centered dialog with a date input", async ({ page }) => {
  await openShowcase(page, 390);
  await page.getByRole("button", { name: /^Filter/ }).click();
  const dialog = page.getByRole("dialog", { name: "Filter" });
  await expect(dialog).toBeVisible();
  const center = await dialog.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, viewport: window.innerWidth / 2 };
  });
  expect(Math.abs(center.x - center.viewport)).toBeLessThanOrEqual(4);
  await expect(dialog.getByRole("button", { name: "Reset", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Done", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeVisible();
  await expect(dialog.locator("input[type='date']")).toBeVisible();
  await expect(dialog.locator("[role='grid']").first()).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("toolbar never hides actions at 320", async ({ page }) => {
  await openShowcase(page, 320);
  const toolbar = page.locator("[data-testid='kit-toolbar'] .adm-page-toolbar");
  const add = toolbar.getByRole("button", { name: "Add project" });
  const filter = toolbar.getByRole("button", { name: /^Filter/ });
  const sort = toolbar.getByRole("button", { name: /^Sort/ });
  const more = toolbar.getByRole("button", { name: "More actions" });
  await expect(add).toBeVisible();
  const barBox = await toolbar.boundingBox();
  const addBox = await add.boundingBox();
  const filterBox = await filter.boundingBox();
  expect(addBox).not.toBeNull();
  expect(barBox).not.toBeNull();
  expect(filterBox).not.toBeNull();
  expect(addBox!.x).toBeGreaterThanOrEqual(barBox!.x);
  expect(addBox!.x + addBox!.width).toBeLessThanOrEqual(barBox!.x + barBox!.width + 1);
  await expectSameTop([filter, sort, more]);
  // Keep the short Sort label from 90bf2963. The primary fills a second row when needed.
  if (Math.abs(addBox!.y - filterBox!.y) > 1) {
    expect(addBox!.y).toBeGreaterThanOrEqual(filterBox!.y + filterBox!.height - 1);
    expect(Math.abs(addBox!.width - barBox!.width)).toBeLessThanOrEqual(1);
  }
  await more.click();
  await expect(
    page
      .getByRole("dialog", { name: "More actions" })
      .getByRole("button", { name: "Download CSV" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
});

for (const { name, path, search, hasPrimary } of [
  {
    name: "payment-detail",
    path: `/admin/payments/${paymentFixtures().find(({ slug }) => slug === "org-shirt")!.id}`,
    search: "Search submissions",
    hasPrimary: false,
  },
  { name: "projects", path: "/admin/projects", search: "Projects filters", hasPrimary: true },
]) {
  test(`toolbar Filter at narrow and wide widths on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(path);
    const toolbar = page
      .locator(".adm-page-toolbar")
      .filter({ has: page.getByRole("search", { name: search, exact: true }) });
    const filter = toolbar.getByRole("button", { name: "Filter", exact: true });
    const label = filter.getByText("Filter", { exact: true });
    const primary = toolbar.locator(".adm-page-toolbar__primary");
    await expect(filter).toBeVisible();
    await expect(primary).toHaveCount(hasPrimary ? 1 : 0);
    if (hasPrimary) {
      await expect(label).toBeHidden();
      await expect(filter).toHaveCSS("width", "44px");
      await expectSameTop([
        filter,
        toolbar.getByRole("button", { name: "New project", exact: true }),
      ]);
    } else {
      await expect(label).toBeVisible();
      await expect
        .poll(() => filter.evaluate((element) => element.getBoundingClientRect().width))
        .toBeGreaterThan(44);
    }
    const overflowing = await toolbar.evaluate((element) => {
      const { left, right } = element.getBoundingClientRect();
      return Array.from(element.querySelectorAll("input, button, a"))
        .filter((control) => control.getClientRects().length > 0)
        .some((control) => {
          const bounds = control.getBoundingClientRect();
          return (
            bounds.left < Math.max(left, 0) - 1 || bounds.right > Math.min(right, innerWidth) + 1
          );
        });
    });
    expect(overflowing).toBe(false);

    for (const width of [393, 1440]) {
      await page.setViewportSize({ width, height: 640 });
      await expect(label, `Filter label at ${width}px`).toBeVisible();
    }
  });
}

test("dialog view stack keeps one modal through history and back", async ({ page }) => {
  await openShowcase(page, 1440);
  await page.getByRole("button", { name: "Open detail dialog" }).click();
  const dialog = page.getByRole("dialog", { name: "Correct campus library" });
  await expect(dialog).toBeVisible();
  const body = dialog.locator(".adm-dialog__body");
  const scrollBefore = await body.evaluate((el) => el.scrollTop);
  await dialog.getByRole("button", { name: "History" }).click();
  await expect(page.getByRole("dialog", { name: "History" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("dialog", { name: "Correct campus library" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  expect(await body.evaluate((el) => el.scrollTop)).toBe(scrollBefore);
});

test("correction is edit, review, reason, save", async ({ page }) => {
  await openShowcase(page, 1440);
  await page.getByRole("button", { name: "Correct a project" }).click();
  await page.locator("#kit-correct-title").fill("Campus reading corners updated");
  await page.getByRole("button", { name: "Review correction" }).click();
  await expect(page.getByText("Campus reading corners updated")).toBeVisible();
  await page.getByTestId("kit-correction-reason").fill("Fixing title");
  await page.getByTestId("kit-correction-save").click();
  await expect(page.getByTestId("kit-correction-saved")).toBeVisible();
});

test("tours never interrupt typing or open dialogs", async ({ browser }, testInfo) => {
  const context = await browser.newContext({ ...testInfo.project.use, baseURL });
  const tourPage = await context.newPage();
  try {
    await tourPage.addInitScript(() => {
      try {
        window.localStorage.setItem("fte-ssc-theme", "light");
        window.localStorage.setItem("fte-admin-tours-off", "1");
      } catch {
        /* This scenario also supports unavailable storage. */
      }
    });
    const helper = (await import("./helpers/admin-login.mjs")) as {
      adminLogin: (target: Page, base: string, options?: { tours?: boolean }) => Promise<boolean>;
    };
    expect(await helper.adminLogin(tourPage, baseURL, { tours: true })).toBe(true);
    await tourPage.evaluate(() => {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i) ?? "";
        if (key.startsWith("fte-admin-tour:")) window.localStorage.removeItem(key);
      }
    });
    await tourPage.setViewportSize({ width: 1440, height: 900 });
    await tourPage.goto("/admin/ui-kit");
    await expect(tourPage.locator(".admin-shell")).toBeVisible();
    await expect(tourPage.locator(".admin-kit-error-summary")).toBeFocused();
    // Hydrate with automatic tours off; freezing Next's hydration timers can
    // leave its server/client copies mounted. Control only the idle behavior.
    await tourPage.clock.install();
    await tourPage.clock.pauseAt(new Date());
    await tourPage.locator("#kit-empty-name").focus();
    await tourPage.keyboard.type("typing a title", { delay: 120 });
    await tourPage.evaluate(() => {
      localStorage.setItem("fte-admin-tours-off", "0");
      window.dispatchEvent(new CustomEvent("fte-admin-tours-pref", { detail: false }));
    });
    await tourPage.clock.runFor(2000);
    await expect(tourPage.locator(".adm-tour__pop")).toHaveCount(0);
    await tourPage.locator("#kit-empty-name").blur();
    await tourPage.getByRole("button", { name: "Open dialog", exact: true }).click();
    const dialog = tourPage.getByRole("dialog", { name: "Add project" });
    await expect(dialog).toBeVisible();
    // Advance beyond the idle window while the modal is open. Checking one
    // instant with toPass would return immediately and never test suppression.
    await tourPage.clock.runFor(2000);
    await expect(dialog).toBeVisible();
    await expect(tourPage.locator(".adm-tour__pop")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await tourPage.clock.runFor(2000);
    await expect(tourPage.locator(".adm-tour__pop")).toHaveCount(0);
    await replayTour(tourPage);
    await tourPage.clock.runFor(64);
    await expect(tourPage.locator(".adm-tour__pop")).toHaveCount(1);
    await tourPage.clock.runFor(32);
    await expect(tourPage.locator(".adm-tour__pop")).toBeVisible({
      timeout: 8000,
    });
    await tourPage
      .locator(".adm-tour__pop")
      .getByRole("button", { name: "Close", exact: true })
      .click();
  } finally {
    await context.close();
  }
});

test("page edges align: h1, toolbar and surface", async ({ page }) => {
  for (const width of [1440, 390]) {
    await openShowcase(page, width);
    const h1 = page.locator(".admin-topbar-title h1");
    const toolbar = page.locator("[data-testid='kit-toolbar'] .adm-page-toolbar");
    const surface = page.locator("[data-testid='kit-paged']");
    const leftEdges = await Promise.all(
      [h1, toolbar, surface].map(async (locator) => (await locator.boundingBox())?.x),
    );
    expect(leftEdges, `left edges at ${width}px: h1, toolbar, surface`).toEqual([
      leftEdges[0],
      leftEdges[0],
      leftEdges[0],
    ]);
    const surfaceBox = await surface.boundingBox();
    const toolbarBox = await toolbar.boundingBox();
    const viewport = page.viewportSize();
    const layout = await surface.evaluate((element) => {
      const measurements = [];
      for (let node: Element | null = element; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        measurements.push({
          tag: node.tagName,
          class: node.className,
          width: node.getBoundingClientRect().width,
          columns: style.gridTemplateColumns,
          minWidth: style.minWidth,
        });
      }
      return measurements;
    });
    expect(
      Math.abs((surfaceBox?.x ?? 0) + (surfaceBox?.width ?? 0) - (viewport?.width ?? 0)),
      JSON.stringify({ width, surfaceBox, toolbarBox, viewport, layout }),
    ).toBeLessThanOrEqual(26);
    expect(
      Math.abs(
        (toolbarBox?.x ?? 0) +
          (toolbarBox?.width ?? 0) -
          ((surfaceBox?.x ?? 0) + (surfaceBox?.width ?? 0)),
      ),
    ).toBeLessThanOrEqual(2);
  }
});

test("kit contrast meets 4.5:1 text and 3:1 boundaries", async ({ page }) => {
  for (const theme of ["light", "dark"]) {
    await page.evaluate((t) => window.localStorage.setItem("fte-ssc-theme", t), theme);
    await openShowcase(page, 1440);
    const ratios = await page.evaluate(() => {
      const effectiveBackground = (element: Element): string => {
        const ancestors: Element[] = [];
        for (let current: Element | null = element; current; current = current.parentElement)
          ancestors.unshift(current);
        let background = [255, 255, 255];
        for (const ancestor of ancestors) {
          const channels = getComputedStyle(ancestor)
            .backgroundColor.match(/[\d.]+/g)
            ?.map(Number) ?? [0, 0, 0, 0];
          const alpha = channels[3] ?? 1;
          background = background.map(
            (channel, index) => channels[index]! * alpha + channel * (1 - alpha),
          );
        }
        return `rgb(${background.join(", ")})`;
      };
      const luminance = (rgb: string): number => {
        const parts = rgb.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
        const [r, g, b] = parts.slice(0, 3).map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      const ratio = (a: string, b: string): number => {
        const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
      };
      const out: Array<{ kind: string; text: string; ratio: number }> = [];
      const textTargets = Array.from(
        document.querySelectorAll(
          ".adm-btn--primary, .adm-filter-button, .adm-sort-button, .adm-page-toolbar__input, .adm-status-chip",
        ),
      );
      for (const el of textTargets.slice(0, 12)) {
        const style = getComputedStyle(el as HTMLElement);
        out.push({
          kind: "text",
          text: (el as HTMLElement).className.toString().slice(0, 40),
          ratio: ratio(style.color, effectiveBackground(el)),
        });
      }
      const boundaryTargets = Array.from(
        document.querySelectorAll(".adm-btn--secondary, .adm-page-toolbar__input"),
      );
      const fieldBoundaries = document.querySelectorAll(
        "#kit-filled-name, .admin-kit-file-dropzone, .admin-kit-file-dropzone .admin-kit-button--secondary",
      );
      for (const el of [...boundaryTargets.slice(0, 6), ...fieldBoundaries]) {
        const style = getComputedStyle(el as HTMLElement);
        out.push({
          kind: "boundary",
          text: (el as HTMLElement).className.toString().slice(0, 40),
          ratio: ratio(style.borderTopColor, effectiveBackground(el)),
        });
      }
      const search = document.querySelector(".adm-page-toolbar__input")!;
      out.push({
        kind: "text",
        text: "Search placeholder",
        ratio: ratio(getComputedStyle(search, "::placeholder").color, effectiveBackground(search)),
      });
      return out;
    });
    for (const entry of ratios) {
      const message = `${theme} ${entry.kind} ${entry.text} = ${entry.ratio.toFixed(2)}`;
      if (entry.kind === "text") expect(entry.ratio, message).toBeGreaterThanOrEqual(4.5);
      else expect(entry.ratio, message).toBeGreaterThanOrEqual(3);
    }
    expect(ratios.length).toBeGreaterThan(0);
  }
  await page.evaluate(() => window.localStorage.setItem("fte-ssc-theme", "light"));
});

test("axe reports no serious or critical violations", async ({ page }) => {
  const { AxeBuilder } = (await import(
    "@axe-core/playwright"
  )) as typeof import("@axe-core/playwright");
  for (const theme of ["light", "dark"]) {
    await page.evaluate((t) => window.localStorage.setItem("fte-ssc-theme", t), theme);
    for (const width of [1440, 390]) {
      await openShowcase(page, width);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      const blocking = results.violations.filter(
        (v) => v.impact === "serious" || v.impact === "critical",
      );
      expect(
        blocking.map((v) => ({
          rule: `${v.id}@${theme}@${width}`,
          count: v.nodes.length,
          targets: v.nodes.slice(0, 2).map((node) => ({
            target: node.target,
            summary: node.failureSummary,
          })),
        })),
      ).toEqual([]);
    }
  }
  await page.evaluate(() => window.localStorage.setItem("fte-ssc-theme", "light"));
});

test("text enlargement and reflow keep every control usable", async ({ page }) => {
  await openShowcase(page, 320);
  await page.evaluate(() => document.documentElement.style.setProperty("font-size", "200%"));
  await expect(page.locator(".admin-shell")).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  for (const label of ["Search projects", "Filter", "Sort", "Add project"]) {
    const control = page
      .getByRole("button", { name: new RegExp(label) })
      .or(page.getByRole("searchbox", { name: label }));
    await expect(control.first()).toBeVisible();
  }
  await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
});

test("v3 token cascade keeps 4.5:1 text contrast in both themes", async ({ page }) => {
  await openShowcase(page, 1440);
  for (const theme of ["light", "dark"]) {
    await page.evaluate((t) => window.localStorage.setItem("fte-ssc-theme", t), theme);
    await page.goto("/admin/ui-kit");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const ratios = await page.evaluate(() => {
      const shell = document.querySelector(".admin-shell") as HTMLElement;
      const probe = document.createElement("span");
      probe.style.position = "absolute";
      probe.style.visibility = "hidden";
      probe.textContent = "Ag";
      shell.appendChild(probe);
      const channel = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      // Chromium serializes color-mix() results as oklab(); convert to
      // linear sRGB so contrast math sees the real color, not black.
      const oklabToLinear = (l: number, a: number, b: number): [number, number, number] => {
        const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
        const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
        const s_ = l - 0.0894841775 * a - 1.291485548 * b;
        const l3 = l_ ** 3;
        const m3 = m_ ** 3;
        const s3 = s_ ** 3;
        return [
          4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
          -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
          -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
        ];
      };
      const linearOf = (color: string): [number, number, number] => {
        if (color.startsWith("oklab")) {
          const [l, a, b] = color.match(/-?[\d.]+/g)!.map(Number) as [number, number, number];
          return oklabToLinear(l!, a!, b!);
        }
        const m = color.match(/[\d.]+/g)!.map(Number);
        return [channel(m[0]!), channel(m[1]!), channel(m[2]!)];
      };
      const luminance = (color: string) => {
        const [r, g, b] = linearOf(color);
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      const ratio = (fg: string, bg: string) => {
        const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
        return (hi! + 0.05) / (lo! + 0.05);
      };
      const pair = (fgVar: string, bgVar: string) => {
        probe.style.color = `var(${fgVar})`;
        probe.style.backgroundColor = `var(${bgVar})`;
        const style = getComputedStyle(probe);
        return ratio(style.color, style.backgroundColor);
      };
      const pairs: Record<string, number> = {};
      for (const ink of ["--adm-ink", "--adm-ink-2", "--adm-ink-muted"]) {
        pairs[`${ink} on bg`] = pair(ink, "--adm-bg");
        pairs[`${ink} on surface`] = pair(ink, "--adm-surface");
      }
      pairs["primary-ink on primary"] = pair("--adm-primary-ink", "--adm-primary");
      pairs["link on surface"] = pair("--adm-link", "--adm-surface");
      pairs["link on primary-soft"] = pair("--adm-link", "--adm-primary-soft");
      const tones = ["neutral", "success", "warning", "danger", "info"];
      probe.style.backgroundColor = "var(--adm-surface)";
      const surfaceRgb = getComputedStyle(probe).backgroundColor;
      const [sr, sg, sb] = surfaceRgb.match(/[\d.]+/g)!.map(Number) as [number, number, number];
      for (const tone of tones) {
        probe.style.color = `var(--adm-${tone === "neutral" ? "ink-2" : tone === "info" ? "link" : tone})`;
        probe.style.backgroundColor =
          tone === "neutral" || tone === "info" ? "var(--adm-info-bg)" : `var(--adm-${tone}-bg)`;
        const style = getComputedStyle(probe);
        // Translucent tone washes (dark info-bg) composite over the surface.
        const parts = style.backgroundColor.match(/[\d.]+/g)!.map(Number);
        const alpha = parts.length > 3 ? parts[3]! : 1;
        const flat = `rgb(${parts
          .slice(0, 3)
          .map((c, i) => c! * alpha + [sr, sg, sb][i]! * (1 - alpha))
          .join(", ")})`;
        pairs[`chip ${tone}`] = ratio(style.color, flat);
      }
      probe.remove();
      return pairs;
    });
    for (const [name, value] of Object.entries(ratios)) {
      expect(value, `${theme} ${name} = ${value.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
  }
  await page.evaluate(() => window.localStorage.setItem("fte-ssc-theme", "light"));
});

test("v3 surface header and table geometry", async ({ page }) => {
  await openShowcase(page, 1440);
  const header = page.locator("[data-testid='kit-paged'] .adm-surface__header");
  await expect(header).toBeVisible();
  expect(await header.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(
    55,
  );
  const headerCells = page.locator("[data-testid='kit-paged'] .adm-scroll-table thead th");
  await expect(headerCells.first()).toBeVisible();
  const cellBox = await headerCells.first().boundingBox();
  expect(cellBox ? cellBox.height : 0).toBeGreaterThanOrEqual(39);
  const headerBg = await headerCells.first().evaluate((el) => getComputedStyle(el).backgroundColor);
  const sunken = await page.evaluate(() => {
    const shell = document.querySelector(".admin-shell") as HTMLElement;
    const probe = document.createElement("span");
    probe.style.backgroundColor = "var(--adm-surface-sunken)";
    probe.style.display = "none";
    shell.appendChild(probe);
    const bg = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return bg;
  });
  expect(headerBg).toBe(sunken);
});

test("v3 rows, chips, buttons and overlays", async ({ page }) => {
  await openShowcase(page, 1440);
  const rows = page.locator("[data-testid='kit-paged'] .adm-scroll-table tbody tr");
  await expect(rows.first()).toBeVisible();
  const rowBox = await rows.first().boundingBox();
  expect(rowBox ? rowBox.height : 0).toBeGreaterThanOrEqual(51);
  const rowButton = page.locator("[data-testid='kit-paged'] .adm-scroll-table__open").first();
  await expect(rowButton).toBeVisible();
  expect(await rowButton.evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe("none");
  await rowButton.focus();
  await expect(rowButton).toBeFocused();
  for (const tone of ["success", "warning", "danger", "info", "neutral"]) {
    const chip = page.locator(`[data-testid='kit-chips'] [data-tone='${tone}']`).first();
    await expect(chip).toBeVisible();
    const dot = await chip.evaluate((el) => {
      const before = getComputedStyle(el, "::before");
      return { width: before.width, height: before.height };
    });
    expect(dot.width).toBe("6px");
    expect(dot.height).toBe("6px");
  }
  // Pending keeps the label as the accessible name; the spinner carries the state.
  const pending = page.locator(".admin-shell button[aria-busy='true']").filter({
    hasText: "Save project",
  });
  await expect(pending).toBeVisible();
  await expect(pending).toBeDisabled();
  expect(await pending.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  await expect(pending.locator(".adm-btn__spinner")).toBeVisible();
  // Both demos expose the label (the "Saving project…" status is a description).
  await expect(page.getByRole("button", { name: "Save project" })).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Delete", exact: true })).toBeVisible();
  const dialogTrigger = page.getByTestId("kit-open-dialog");
  await dialogTrigger.click();
  const dialog = page.getByRole("dialog", { name: "Add project" });
  await expect(dialog).toBeVisible();
  const dialogStyle = await page.evaluate(() => {
    const el = document.querySelector("dialog.adm-dialog[open]") as HTMLElement;
    const style = getComputedStyle(el);
    return { shadow: style.boxShadow, animation: style.animationName };
  });
  expect(dialogStyle.shadow).not.toBe("none");
  expect(dialogStyle.animation).toContain("adm-dialog-in");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});
