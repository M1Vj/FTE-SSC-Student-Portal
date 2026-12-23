import { expect, test as base, type BrowserContext, type Page } from "@playwright/test";
import { prepareAdmin } from "./helpers/admin";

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
  await page.evaluate(() => window.scrollTo(0, 0));
}

/** Wait until the open filter overlay finished its own enter animation
 * (opacity reaches 1). Scoped to the overlay element so the kit's infinite
 * spinner/skeleton demos elsewhere on the page can never hang the wait. */
async function settleOverlay(page: Page) {
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const overlay = document.querySelector("dialog.adm-dialog[open], .adm-popover__panel");
          if (!overlay) return "missing";
          const running = overlay.getAnimations().filter((candidate) => {
            const timing = (candidate.effect as KeyframeEffect | null)?.getComputedTiming();
            return (
              candidate.playState !== "finished" &&
              candidate.playState !== "idle" &&
              !!timing &&
              timing.iterations !== Infinity
            );
          });
          if (running.length > 0) return `animating:${running.length}`;
          return `opacity:${getComputedStyle(overlay).opacity}`;
        }),
      { timeout: 5000 },
    )
    .toBe("opacity:1");
}

async function openFilter(page: Page, width: number) {
  await openShowcase(page, width);
  const menu = page.locator(".adm-filter-menu");
  if (await menu.isVisible()) await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Filter/ }).click();
  await expect(menu).toBeVisible();
  // The phone dialog and the desktop popover both play a short enter
  // animation (opacity 0 -> 1). Contrast and geometry assertions must read
  // the shipped end state, never a mid-flight frame. This awaits real
  // animation completion, never a fixed sleep.
  await settleOverlay(page);
}

/** Computed value of a probe element styled with kit tokens, for exact comparisons. */
async function probe(page: Page, style: string, prop: string): Promise<string> {
  return page.evaluate(
    ([cssText, property]) => {
      const host = document.querySelector(".admin-shell") ?? document.body;
      const el = document.createElement("span");
      el.setAttribute("style", cssText);
      host.appendChild(el);
      const value = getComputedStyle(el).getPropertyValue(property).trim();
      el.remove();
      return value;
    },
    [style, prop] as const,
  );
}

async function isCoarse(page: Page): Promise<boolean> {
  return page.evaluate(
    () => window.matchMedia("(hover: none), (pointer: coarse), (max-width: 767px)").matches,
  );
}

test("K7: filter option rows are styled 40px rows with kit controls and right-aligned counts", async ({
  page,
}) => {
  await openFilter(page, 1440);
  const coarse = await isCoarse(page);
  const rows = page.locator(".adm-filter-menu__row");
  await expect(rows).toHaveCount(3);

  const header = page.locator(".adm-filter-menu__title").first();
  expect(await header.evaluate((el) => getComputedStyle(el).fontSize)).toBe("14px");
  expect(await header.evaluate((el) => getComputedStyle(el).fontWeight)).toBe("600");
  expect(await header.evaluate((el) => getComputedStyle(el).marginBottom)).toBe("12px");

  const row = rows.first();
  expect(await row.evaluate((el) => getComputedStyle(el).minHeight)).toBe(coarse ? "44px" : "40px");
  const padding = await row.evaluate((el) => {
    const style = getComputedStyle(el);
    return { left: style.paddingLeft, right: style.paddingRight, radius: style.borderRadius };
  });
  expect(padding.left).toBe("12px");
  expect(padding.right).toBe("12px");
  expect(padding.radius).toBe("8px");

  const label = row.locator(".adm-filter-menu__label");
  expect(await label.evaluate((el) => getComputedStyle(el).fontSize)).toBe("14px");
  expect(await label.evaluate((el) => getComputedStyle(el).color)).toBe(
    await probe(page, "color: var(--adm-ink-2)", "color"),
  );

  const control = row.locator(".adm-filter-menu__control");
  const controlBox = (await control.boundingBox())!;
  expect(Math.round(controlBox.width)).toBe(16);
  expect(Math.round(controlBox.height)).toBe(16);
  expect(await control.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(
    await probe(page, "border: 1px solid var(--adm-control-border)", "border-top-color"),
  );

  const count = row.locator(".adm-filter-menu__count");
  expect(await count.evaluate((el) => getComputedStyle(el).fontSize)).toBe("12px");
  const layout = await row.evaluate(() => {
    const rowEl = document.querySelector(".adm-filter-menu__row")!;
    const rowBox = rowEl.getBoundingClientRect();
    const labelBox = rowEl.querySelector(".adm-filter-menu__label")!.getBoundingClientRect();
    const countBox = rowEl.querySelector(".adm-filter-menu__count")!.getBoundingClientRect();
    return {
      rowRight: rowBox.right,
      countRight: countBox.right,
      countLeft: countBox.left,
      labelRight: labelBox.right,
    };
  });
  // Right-aligned: the count hugs the row's 12px right padding; never glued to the label.
  expect(layout.rowRight - layout.countRight).toBeLessThanOrEqual(13);
  expect(layout.countLeft - layout.labelRight).toBeGreaterThan(4);

  // Hover tints the row with the primary wash, not transparent.
  await row.hover();
  expect(await row.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
    await probe(page, "background: var(--adm-primary-softer)", "background-color"),
  );

  // Checking fills the control with primary; unchecking restores the sandbox state.
  await row.click();
  await expect(control).toBeChecked();
  expect(await control.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
    await probe(page, "background: var(--adm-primary)", "background-color"),
  );
  // The kit ring lives on :focus-visible of the native input underneath.
  // Programmatic .focus() (even with focusVisible: true) does not match
  // :focus-visible in Chromium after a mouse click, so drive focus the way
  // a keyboard user does: re-open from the trigger, then Tab until an
  // option control takes focus. Without the kit rule this reads the 3px
  // global ring instead of the 2px kit ring.
  const filterMenu = page.locator(".adm-filter-menu");
  await page.keyboard.press("Escape");
  await expect(filterMenu).toBeHidden();
  await page.getByRole("button", { name: /^Filter/ }).click();
  await expect(filterMenu).toBeVisible();
  await settleOverlay(page);
  let controlFocused = false;
  for (let tab = 0; tab < 8; tab += 1) {
    await page.keyboard.press("Tab");
    const focusedClass = (await page.locator(":focus").getAttribute("class")) ?? "";
    if (focusedClass.includes("adm-filter-menu__control")) {
      controlFocused = true;
      break;
    }
  }
  expect(controlFocused).toBe(true);
  expect(
    await page.locator(":focus").evaluate((el) => {
      const style = getComputedStyle(el);
      return [style.outlineWidth, style.outlineStyle, style.outlineOffset].join(" ");
    }),
  ).toBe("2px solid 2px");
  await row.click();
  await expect(control).not.toBeChecked();

  // Legends are 12/16/500 with 8px below; groups split by a 1px divider.
  const legend = page.locator(".adm-filter-menu__heading").first();
  expect(await legend.evaluate((el) => getComputedStyle(el).fontSize)).toBe("12px");
  expect(await legend.evaluate((el) => getComputedStyle(el).fontWeight)).toBe("500");
  expect(await legend.evaluate((el) => getComputedStyle(el).marginBottom)).toBe("8px");
  // On the legend itself: a fieldset border would strike through the group name.
  const divider = page.locator(".adm-filter-menu__heading").nth(1);
  expect(await divider.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe("1px");
});

test("K8: the date group renders a ghost calendar with ring/selected states and a right-aligned clear", async ({
  page,
}) => {
  await openFilter(page, 1440);
  const coarse = await isCoarse(page);
  const menu = page.locator(".adm-filter-menu");

  const prev = menu.getByRole("button", { name: "Previous month" });
  const next = menu.getByRole("button", { name: "Next month" });
  // 32px desktop chevrons, 44px on coarse pointers (same touch rhythm as the
  // 40/44 rows and 36/40 day cells).
  const coarseNav = await isCoarse(page);
  for (const button of [prev, next]) {
    const box = (await button.boundingBox())!;
    expect(Math.round(box.width)).toBe(coarseNav ? 44 : 32);
    expect(Math.round(box.height)).toBe(coarseNav ? 44 : 32);
  }
  const centered = await menu.locator(".adm-filter-date__nav").evaluate((nav) => {
    const navBox = nav.getBoundingClientRect();
    const titleBox = nav.querySelector(".adm-filter-date__title")!.getBoundingClientRect();
    const titleStyle = getComputedStyle(nav.querySelector(".adm-filter-date__title")!);
    return {
      dx: navBox.left + navBox.width / 2 - (titleBox.left + titleBox.width / 2),
      fontSize: titleStyle.fontSize,
      fontWeight: titleStyle.fontWeight,
    };
  });
  expect(Math.abs(centered.dx)).toBeLessThanOrEqual(4);
  expect(centered.fontSize).toBe("14px");
  expect(centered.fontWeight).toBe("600");

  expect(await menu.locator(".adm-filter-date__weekday").count()).toBe(7);
  const day = menu.locator(".adm-filter-date__day").first();
  expect(Math.round((await day.boundingBox())!.height)).toBe(coarse ? 40 : 36);
  expect(await day.evaluate((el) => getComputedStyle(el).borderRadius)).toBe("8px");

  // Today carries a primary ring.
  const today = menu.locator(".adm-filter-date__day[data-today]");
  await expect(today).toHaveCount(1);
  const ring = await today.evaluate((el) => getComputedStyle(el).boxShadow);
  expect(ring).not.toBe("none");

  // Days outside the month are muted, disabled at 40% opacity, with no hover.
  const outside = menu.locator(".adm-filter-date__day[data-outside]").first();
  expect(await outside.evaluate((el) => getComputedStyle(el).opacity)).toBe("0.4");
  expect(await outside.isDisabled()).toBe(true);
  await outside.hover({ force: true });
  expect(await outside.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
    "rgba(0, 0, 0, 0)",
  );

  // Selecting fills the day with primary; Clear date (right-aligned) resets it.
  const day15 = menu.locator(".adm-filter-date__day", { hasText: "15" }).first();
  await day15.click();
  await expect(menu.locator('.adm-filter-date__day[aria-pressed="true"]')).toHaveCount(1);
  expect(await day15.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
    await probe(page, "background: var(--adm-primary)", "background-color"),
  );
  expect(await day15.evaluate((el) => getComputedStyle(el).color)).toBe(
    await probe(page, "color: var(--adm-primary-ink)", "color"),
  );
  const clearRow = await menu.locator(".adm-filter-date__clear-row").evaluate((el) => {
    const grid = document.querySelector(".adm-filter-date__grid")!.getBoundingClientRect();
    const button = el.querySelector(".adm-filter-date__clear")!.getBoundingClientRect();
    return { gridRight: grid.right, buttonRight: button.right };
  });
  expect(Math.abs(clearRow.gridRight - clearRow.buttonRight)).toBeLessThanOrEqual(4);
  await menu.getByRole("button", { name: "Clear date" }).click();
  await expect(menu.locator('.adm-filter-date__day[aria-pressed="true"]')).toHaveCount(0);

  // The popover stays 320px wide.
  const panel = page.locator(".adm-popover__panel").last();
  expect(Math.round((await panel.boundingBox())!.width)).toBe(320);
});

test("K8: phones keep the native date input", async ({ page }) => {
  await openFilter(page, 390);
  const width = page.viewportSize()?.width ?? 1440;
  if (width >= 768) {
    await expect(page.locator(".adm-filter-date__grid")).toBeVisible();
  } else {
    await expect(page.locator('input[type="date"].adm-filter-date__input')).toBeVisible();
    await expect(page.locator(".adm-filter-date__grid")).toHaveCount(0);
  }
});

test("K9: the term button renders exactly one space around the middle dot", async ({ page }) => {
  await openShowcase(page, 1440);
  const chip = page.locator(".admin-topbar .admin-term-chip");
  await expect(chip).toBeVisible();
  expect(await chip.evaluate((el) => el.textContent)).toBe("1st Sem · 2026–27");

  // The glyph gap is a single space, never a flex gap plus a literal space.
  const width = page.viewportSize()?.width ?? 1440;
  if (width >= 768) {
    const gap = await chip.evaluate(() => {
      const main = document
        .querySelector(".admin-term-chip .admin-term-main")!
        .getBoundingClientRect();
      const dot = document
        .querySelector(".admin-term-chip .admin-term-dot")!
        .getBoundingClientRect();
      return dot.left - main.right;
    });
    expect(gap).toBeLessThanOrEqual(6);
  }
});

test("K10: key figures have no floating separators and share one value line", async ({ page }) => {
  await openShowcase(page, 1440);
  const figures = page.locator("[data-testid='kit-figures'] .adm-key-figures");
  await expect(figures.locator(".adm-key-figures__sep")).toHaveCount(0);
  expect(await figures.evaluate((el) => getComputedStyle(el).columnGap)).toBe("24px");
  const tops = await figures.evaluate(() => {
    const items = [
      ...document.querySelectorAll("[data-testid='kit-figures'] .adm-key-figures__item"),
    ];
    return items.map(
      (item) => item.querySelector(".adm-key-figures__value")!.getBoundingClientRect().top,
    );
  });
  expect(tops.length).toBeGreaterThan(1);
  for (const top of tops.slice(1)) expect(Math.abs(top - tops[0])).toBeLessThanOrEqual(1);
});

for (const theme of ["light", "dark"] as const)
  for (const width of [1440, 390]) {
    test(`axe reports no serious violations with the filter open, and nothing scrolls sideways (${theme}, ${width})`, async ({
      page,
    }) => {
      const { AxeBuilder } =
        (await import("@axe-core/playwright")) as typeof import("@axe-core/playwright");
      await page.evaluate((t) => window.localStorage.setItem("fte-ssc-theme", t), theme);
      await openFilter(page, width);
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
          targets: v.nodes
            .slice(0, 2)
            .map((node) => ({ target: node.target, summary: node.failureSummary })),
        })),
      ).toEqual([]);
      const sideways = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(sideways).toBeLessThanOrEqual(1);
      await page.keyboard.press("Escape");
      await page.evaluate(() => window.localStorage.setItem("fte-ssc-theme", "light"));
    });
  }
