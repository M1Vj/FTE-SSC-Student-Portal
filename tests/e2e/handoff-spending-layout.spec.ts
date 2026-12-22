import { expect, test, type Locator, type Page } from "@playwright/test";
import { CURRENT_PUBLICATION } from "../../src/domain/public-board-fixture";

const viewportCases = [
  { label: "320px narrow mobile", width: 320 },
  { label: "390px mobile", width: 390 },
  { label: "768px tablet", width: 768 },
  { label: "1440px desktop", width: 1440 },
] as const;

const expectedCategories = Array.from(
  new Set(CURRENT_PUBLICATION.expenses.map((expense) => expense.category)),
).sort();

const structuralSelectors = [
  ".funds-overview-panel",
  ".funds-explorer",
  ".spend-head",
  ".spend-actions",
  ".spending-by-category",
  ".bar",
  ".spending-list",
  ".funds-category-option",
  ".category-expenses",
  ".seg",
  ".funds-explorer-transactions",
  ".funds-explorer-transactions-header",
  ".funds-explorer-transactions-list",
  ".funds-view-all",
  ".funds-explorer-dialog",
  ".funds-explorer-dialog-content",
  ".funds-explorer-controls",
];

async function horizontalOverflow(section: Locator) {
  return section.evaluate((root, selectors) => {
    return [root, ...selectors.flatMap((selector) => Array.from(root.querySelectorAll(selector)))]
      .filter((element) => {
        const bounds = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return (
          bounds.width > 0 &&
          bounds.height > 0 &&
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          element.scrollWidth > element.clientWidth + 1
        );
      })
      .map((element) => element.id || element.className.toString());
  }, structuralSelectors);
}

/** The page has hydrated and finished moving to the section in the address. */
async function settledLanding(page: Page) {
  await page.locator('[data-public-shell-ready="true"]').first().waitFor();
  await page.waitForFunction(() => !document.documentElement.dataset.initialSectionHash);
}

for (const viewport of viewportCases) {
  test(`spending category bars and labels stay contained at ${viewport.label}`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "chromium",
      "This test explicitly sweeps four widths in the chromium project.",
    );

    await page.setViewportSize({ width: viewport.width, height: 844 });
    await page.goto("/?term=ay-2026-2027-first-semester#funds");

    const funds = page.locator("#funds");
    const spending = funds.locator(".spending-by-category");
    const bar = spending.locator(".bar");
    const barSegments = bar.locator(".seg");
    const list = spending.getByRole("list", { name: "Expense categories" });
    const categoryRows = list.locator(":scope > li:not(.spending-list-total)");
    const categoryOptions = list.locator(".funds-category-option[data-funds-category]");
    const amounts = list.locator(".funds-category-option-total");

    await expect(spending).toBeVisible();
    await expect(bar).toHaveAttribute("aria-label", /^Share of spending by category/);
    await expect(barSegments).toHaveCount(expectedCategories.length);
    await expect(categoryRows).toHaveCount(expectedCategories.length);
    await expect(categoryOptions).toHaveCount(expectedCategories.length + 1);
    await expect(amounts).toHaveCount(expectedCategories.length + 1);

    const barNames = await barSegments.evaluateAll((segments) =>
      segments.map((segment) => segment.getAttribute("data-category") ?? ""),
    );
    const rowNames = await categoryRows.evaluateAll((rows) =>
      rows.map((row) => row.querySelector(".funds-category-name")?.textContent?.trim() ?? ""),
    );
    // The bar and the list show the same categories in the same order.
    expect(barNames).toEqual(rowNames);
    expect([...rowNames].sort()).toEqual(expectedCategories);

    const phone = viewport.width < 768;
    for (let index = 0; index < expectedCategories.length; index += 1) {
      const segment = barSegments.nth(index);
      const categoryOption = categoryRows.nth(index).locator(".funds-category-option");
      const category = rowNames[index]!;

      await expect(segment).toBeVisible();
      // A phone reads the bar as one picture; the rows are its controls.
      await expect(phone ? bar : segment).toHaveAttribute(
        "aria-label",
        expect.stringContaining(category),
      );
      await expect(categoryOption).toBeVisible();
      await expect(categoryOption).toHaveAttribute("aria-label", expect.stringContaining(category));
      await expect(categoryOption.locator(".funds-category-option-total")).toBeVisible();
    }
    await expect(bar.getByRole("button")).toHaveCount(phone ? 0 : expectedCategories.length);
    for (const amount of await amounts.all()) await expect(amount).toBeVisible();

    const geometry = await spending.evaluate((root) => {
      const section = root.closest("#funds");
      const bar = root.querySelector(".bar");
      const list = root.querySelector(".spending-list");
      const segments = Array.from(root.querySelectorAll(".bar .seg"));
      const rows = Array.from(root.querySelectorAll(".spending-list .funds-category-option"));
      const box = (element: Element) => element.getBoundingClientRect();
      const withinX = (outer: Element | null, inner: Element | null, slack = 1) =>
        Boolean(outer && inner) &&
        box(inner!).left >= box(outer!).left - slack &&
        box(inner!).right <= box(outer!).right + slack;
      return {
        structureFound: Boolean(section && bar && list && rows.length),
        spendingInsideSection: withinX(section, root),
        barInsideSpending: withinX(root, bar),
        allSegmentsInsideBar: segments.every((segment) => withinX(bar, segment)),
        segmentsNeverOverlap: segments.every(
          (segment, index) =>
            index === 0 || box(segment).left >= box(segments[index - 1]!).right - 0.5,
        ),
        allCategoryRowsInsideList: rows.every((row) => withinX(list, row)),
        controlsReach44px: Array.from(root.querySelectorAll("button"))
          .filter((button) => !button.matches(".seg"))
          .every((button) => box(button).width >= 44 && box(button).height >= 44),
        onlyFullSizeTapTargets:
          !matchMedia("(hover: none), (pointer: coarse), (max-width: 767px)").matches ||
          Array.from(root.querySelectorAll("button")).every(
            (button) => box(button).width >= 44 && box(button).height >= 44,
          ),
        rowParts: rows.every((row) => {
          const parts = Array.from(row.querySelectorAll("span:not([aria-hidden])")).filter(
            (part) => part.parentElement === row,
          );
          const middle = (part: Element) => box(part).top + box(part).height / 2;
          return parts.every((part) => Math.abs(middle(part) - middle(parts[0]!)) <= 2);
        }),
      };
    });

    expect(geometry).toEqual({
      structureFound: true,
      spendingInsideSection: true,
      barInsideSpending: true,
      allSegmentsInsideBar: true,
      segmentsNeverOverlap: true,
      allCategoryRowsInsideList: true,
      controlsReach44px: true,
      onlyFullSizeTapTargets: true,
      rowParts: true,
    });
    // Category names and percentage labels may use deliberate truncation at narrow widths.
    expect(await horizontalOverflow(funds)).toEqual([]);

    if (viewport.width === 390) {
      const category = expectedCategories.includes("Student support")
        ? "Student support"
        : expectedCategories[0];
      const option = list.locator(`.funds-category-option[data-funds-category="${category}"]`);
      const matchingSegment = bar.locator(`.seg[data-category="${category}"]`);
      const filteredExpenses = CURRENT_PUBLICATION.expenses.filter(
        (expense) => expense.category === category,
      );

      await option.click();
      await expect(option).toHaveAttribute("aria-pressed", "true");
      await expect(matchingSegment).toHaveClass(/\bactive\b/u);
      const opened = list.getByRole("group", { name: `Expenses in ${category}` });
      await expect(opened).toBeVisible();
      await expect(opened.getByRole("listitem")).toHaveCount(Math.min(5, filteredExpenses.length));
      expect(await horizontalOverflow(funds)).toEqual([]);
      const explorerTrigger = funds.getByRole("button", {
        name: `All spending (${CURRENT_PUBLICATION.expenses.length})`,
      });
      await explorerTrigger.click();

      const explorer = page.getByRole("dialog", { name: "Spending explorer" });
      await expect(explorer).toBeVisible();
      const categoryFilter = explorer.getByRole("combobox", {
        name: "Filter spending by category",
      });
      await expect(categoryFilter).toHaveValue("all");
      await expect(
        explorer.locator("[data-funds-evidence-scroll] [data-funds-transaction]"),
      ).toHaveCount(CURRENT_PUBLICATION.expenses.length);
      await categoryFilter.selectOption(category);
      await expect(explorer.locator("[data-funds-transactions-count]")).toContainText(category);
      await expect(
        explorer.getByRole("combobox", { name: "Filter spending by category" }),
      ).toHaveValue(category);
      await expect(
        explorer.locator("[data-funds-evidence-scroll] [data-funds-transaction]"),
      ).toHaveCount(filteredExpenses.length);

      await explorer
        .getByRole("searchbox", { name: "Search spending records" })
        .fill(filteredExpenses[0].receipt);
      await expect(explorer.locator("[data-funds-transactions-count]")).toContainText("1 of");
      await expect(
        explorer.locator("[data-funds-evidence-scroll] [data-funds-transaction]"),
      ).toHaveCount(1);
      await page.keyboard.press("Escape");
      await expect(explorer).toBeHidden();
      await expect(explorerTrigger).toBeFocused();
      expect(await horizontalOverflow(funds)).toEqual([]);
    }
  });
}

test("Spending Explorer opens as a modal, filters published rows, and restores trigger focus", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Native dialog behavior is checked in Chromium.");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?term=ay-2026-2027-first-semester#funds");

  const trigger = page.getByRole("button", {
    name: `All spending (${CURRENT_PUBLICATION.expenses.length})`,
  });
  await trigger.click();

  const explorer = page.getByRole("dialog", { name: "Spending explorer" });
  const search = explorer.getByRole("searchbox", { name: "Search spending records" });
  const list = explorer.locator("#funds-explorer-transactions-list");
  await expect(explorer).toBeVisible();
  await expect(search).toBeFocused();
  await expect(list.locator("[data-funds-transaction]")).toHaveCount(
    CURRENT_PUBLICATION.expenses.length,
  );
  await expect(list).toHaveCSS("overflow-y", "auto");
  await expect(explorer).toHaveAttribute("data-morph-phase", "open");
  await expect(explorer).toHaveCSS("overflow-y", "hidden");
  expect(await explorer.evaluate((element) => element.scrollTop)).toBe(0);
  const listGeometry = await list.evaluate((element) => ({
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
  expect(listGeometry.scrollHeight).toBeGreaterThan(listGeometry.clientHeight);

  const close = explorer.getByRole("button", { name: "Close" });
  const lastDocumentLink = list.getByRole("link", { name: "View document" }).last();
  await lastDocumentLink.scrollIntoViewIfNeeded();
  await expect(lastDocumentLink).toBeInViewport();
  await lastDocumentLink.focus();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await close.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(lastDocumentLink).toBeFocused();

  const controls = explorer.locator(".funds-explorer-controls");
  await expect(
    controls.getByRole("combobox", { name: "Filter spending by category" }),
  ).toBeVisible();
  await search.fill(CURRENT_PUBLICATION.expenses[0].receipt);
  await expect(list.locator("[data-funds-transaction]")).toHaveCount(1);
  await expect(explorer.locator("[data-funds-transactions-count]")).toContainText("1 of");
  await page.keyboard.press("Escape");
  await expect(explorer).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("a transaction opens its exact receipt with filters cleared and no lingering selection", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium",
    "Cross-section focus and hash behavior run in Chromium.",
  );

  const expense = CURRENT_PUBLICATION.expenses[0];
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto("/?term=ay-2026-2027-first-semester#funds");
  await page
    .getByRole("button", {
      name: `All spending (${CURRENT_PUBLICATION.expenses.length})`,
    })
    .click();

  const explorer = page.getByRole("dialog", { name: "Spending explorer" });
  const search = explorer.getByRole("searchbox", { name: "Search spending records" });
  await search.fill(expense.receipt);
  const receiptRow = explorer.locator(`[data-funds-transaction="${expense.receipt}"]`);
  await expect(receiptRow).toBeVisible();
  await receiptRow.getByRole("link", { name: "View document" }).click();

  await expect(explorer).toBeHidden();
  // P9: the documents view opens with every filter cleared ; the row flashes, takes focus, and
  // the URL keeps the scope hash with no selection param.
  await expect(page).toHaveURL(/#records$/u);
  const targetDocument = page.locator(`[id="receipts-${expense.receipt}"]`);
  await expect(targetDocument).toBeVisible();
  await expect(targetDocument).toHaveClass(/public-document-flash/);
  await expect(targetDocument).toBeFocused();
  await expect(page.locator(".public-documents-context")).toHaveCount(0);
  await expect(
    page.locator(`#funds .funds-category-option[data-funds-category="${expense.category}"]`),
  ).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator('#documents input[type="search"]')).toHaveValue("");
  await expect(page.locator("#documents select")).toHaveValue("all");
});

for (const input of ["wheel", "PageDown"] as const) {
  test(`an open category leaves ${input} scrolling to the reader`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto("/?term=ay-2026-2027-first-semester#funds");
    await settledLanding(page);
    const funds = page.locator("#funds");
    const category = funds.locator(".funds-category-option[data-funds-category]").first();
    await category.scrollIntoViewIfNeeded();
    await category.click();
    await expect(funds.locator(".category-expenses")).toBeVisible();
    const start = await page.evaluate(() => window.scrollY);
    if (input === "wheel") await page.mouse.wheel(0, 200);
    else await page.keyboard.press("PageDown");
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(start);
    expect(await page.locator("[data-public-shell]").evaluate((el: HTMLElement) => el.inert)).toBe(
      false,
    );
    await expect(category).toHaveAttribute("aria-pressed", "true");
    await expect(category).toBeFocused();
  });
}

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`a category opens in place and never moves the page (${reducedMotion})`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "Scroll position is checked in Chromium.");

    await page.emulateMedia({ reducedMotion });
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto("/?term=ay-2026-2027-first-semester#funds");
    await settledLanding(page);
    const funds = page.locator("#funds");
    const category = expectedCategories.includes("Student support")
      ? "Student support"
      : expectedCategories[0];
    const option = funds.locator(`.funds-category-option[data-funds-category="${category}"]`);
    await option.evaluate((element) =>
      element.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    const startScrollY = await page.evaluate(() => window.scrollY);
    const top = (await option.boundingBox())!.y;

    await option.click();
    await expect(option).toHaveAttribute("aria-pressed", "true");
    const expenses = funds.getByRole("group", { name: `Expenses in ${category}` });
    await expect(expenses).toBeVisible();
    // The documents of this category are marked where they are, without a trip there.
    await expect(page.locator("#documents .record-row.linked")).not.toHaveCount(0);
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(startScrollY, 0);
    expect((await option.boundingBox())!.y).toBeCloseTo(top, 0);
    await expect(option).toBeFocused();
  });
}

test("pressing the open category again closes it and keeps the place and focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto("/?term=ay-2026-2027-first-semester#funds");
  await settledLanding(page);
  const funds = page.locator("#funds");
  const option = funds.locator('.funds-category-option[data-funds-category="Student support"]');
  await option.evaluate((element) =>
    element.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  const startScrollY = await page.evaluate(() => window.scrollY);

  await option.press("Enter");
  await expect(funds.locator(".category-expenses")).toBeVisible();
  await option.press("Enter");

  await expect(funds.locator(".category-expenses")).toHaveCount(0);
  await expect(option).toHaveAttribute("aria-pressed", "false");
  await expect(funds.locator('[data-funds-category="all"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(startScrollY, 0);
  await expect(option).toBeFocused();
});

test("Spending Explorer controls fit phones and transaction evidence shares a line", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?term=ay-2026-2027-first-semester#funds");
  await page.locator("#funds .funds-view-all").click();
  const explorer = page.getByRole("dialog", { name: "Spending explorer" });
  const controls = explorer.locator(".funds-explorer-controls");
  const search = controls.getByRole("searchbox", { name: "Search spending records" });
  const category = controls.getByRole("combobox", { name: "Filter spending by category" });
  const csv = controls.getByRole("button", { name: /Download.*CSV/ });
  const boxes = await Promise.all([search, category, csv].map((item) => item.boundingBox()));
  expect(boxes.every(Boolean)).toBe(true);
  expect(boxes[0]!.width).toBeGreaterThan(250);
  expect(boxes[0]!.y).toBeLessThan(boxes[1]!.y);
  expect(boxes[1]!.y).toBeLessThan(boxes[2]!.y);

  const firstRow = explorer.locator(".funds-transaction").first();
  const receipt = firstRow.locator(".funds-receipt-tag");
  const action = firstRow.getByRole("link", { name: "View document" });
  const [receiptBox, actionBox] = await Promise.all([receipt.boundingBox(), action.boundingBox()]);
  expect(receiptBox).not.toBeNull();
  expect(actionBox).not.toBeNull();
  expect(
    Math.abs(receiptBox!.y + receiptBox!.height / 2 - actionBox!.y - actionBox!.height / 2),
  ).toBeLessThan(2);
  expect(actionBox!.x).toBeGreaterThan(receiptBox!.x);

  for (const width of [768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const wideBoxes = await Promise.all([search, category, csv].map((item) => item.boundingBox()));
    expect(wideBoxes.every(Boolean)).toBe(true);
    expect(Math.abs(wideBoxes[0]!.y - wideBoxes[1]!.y)).toBeLessThan(2);
    expect(Math.abs(wideBoxes[1]!.y - wideBoxes[2]!.y)).toBeLessThan(2);
    expect(wideBoxes[0]!.x).toBeLessThan(wideBoxes[1]!.x);
    expect(wideBoxes[1]!.x).toBeLessThan(wideBoxes[2]!.x);
  }
});

test("collapsed reconciliation hides route control and restores trigger focus", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium",
    "This keyboard and inertness regression check runs in the chromium project.",
  );

  await page.goto("/?term=ay-2026-2027-first-semester#funds");

  const toggle = page.locator("#reconcileToggle");
  const body = page.locator("#reconcileBody");
  const route = page.locator("#spentRoute");
  const lastMetric = page.locator("#funds .metric-trigger").last();

  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(body).toHaveAttribute("aria-hidden", "true");
  await expect(body).toHaveAttribute("inert", "");

  await expect(lastMetric).toBeVisible();
  await lastMetric.scrollIntoViewIfNeeded();
  await expect(page.locator("header.public-site-header")).toHaveAttribute(
    "data-public-shell-ready",
    "true",
  );
  await page.keyboard.press("Tab");
  await lastMetric.focus();
  await expect(lastMetric).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(route).not.toBeFocused();
  expect(await body.evaluate((panel) => panel.contains(document.activeElement))).toBe(false);

  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(body).toHaveAttribute("aria-hidden", "false");
  await expect(body).not.toHaveAttribute("inert");

  await route.focus();
  await expect(route).toBeFocused();
  await toggle.evaluate((button: HTMLButtonElement) => button.click());

  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(body).toHaveAttribute("aria-hidden", "true");
  await expect(body).toHaveAttribute("inert", "");
  await expect(toggle).toBeFocused();
});
