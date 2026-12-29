import { expect, test, type Locator } from "@playwright/test";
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
  ".funds-dashboard-split",
  ".funds-explorer",
  ".spending-shell",
  ".spend-head",
  ".spend-actions",
  ".funds-explorer-layout",
  ".funds-explorer-allocation",
  ".focus-layout",
  ".bar-side",
  ".bar-wrap",
  ".bar",
  ".seg",
  ".stack-side",
  ".stack-labels",
  ".funds-explorer-categories",
  ".stack",
  ".folder",
  ".folder-toggle",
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
        const allowedWidth =
          element.matches(".bar, .bar-wrap") &&
          matchMedia("(hover: none), (pointer: coarse), (max-width: 767px)").matches
            ? Math.max(element.clientWidth, 44)
            : element.clientWidth;
        return (
          bounds.width > 0 &&
          bounds.height > 0 &&
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          element.scrollWidth > allowedWidth + 1
        );
      })
      .map((element) => element.id || element.className.toString());
  }, structuralSelectors);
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
    const allocation = funds.locator(".funds-explorer-allocation.focus-layout");
    const barSide = allocation.locator(".bar-side");
    const bar = barSide.locator(".bar");
    const barSegments = bar.locator(".seg");
    const stackSide = allocation.locator(".stack-side");
    const stackLabels = stackSide.locator(".stack-labels");
    const stack = stackSide.locator(".stack");
    const categoryRows = stack.locator(".folder:not(.total-row)");
    const categoryOptions = stack.locator(".folder-toggle[data-funds-category]");
    const amounts = stack.locator(".folder-amount strong");

    await expect(allocation).toBeVisible();
    await expect(barSide).toHaveAttribute("aria-label", "Share of spending by category");
    await expect(barSegments).toHaveCount(expectedCategories.length);
    await expect(stackLabels).toContainText("Category");
    await expect(stackLabels).toContainText("Amount");
    await expect(categoryRows).toHaveCount(expectedCategories.length);
    await expect(categoryOptions).toHaveCount(expectedCategories.length + 1);
    await expect(amounts).toHaveCount(expectedCategories.length + 1);

    const barNames = await barSegments.evaluateAll((segments) =>
      segments.map((segment) => segment.getAttribute("data-category") ?? ""),
    );
    const rowNames = await categoryRows.evaluateAll((rows) =>
      rows.map((row) => row.querySelector(".funds-category-name")?.textContent?.trim() ?? ""),
    );
    expect(barNames.sort()).toEqual(expectedCategories);
    expect(rowNames.sort()).toEqual(expectedCategories);

    for (let index = 0; index < expectedCategories.length; index += 1) {
      const segment = barSegments.nth(index);
      const categoryOption = categoryRows.nth(index).locator(".folder-toggle");
      const category = await categoryRows.nth(index).locator(".funds-category-name").innerText();

      await expect(segment).toBeVisible();
      await expect(segment).toHaveAttribute("aria-label", expect.stringContaining(category));
      await expect(categoryOption).toBeVisible();
      await expect(categoryOption).toHaveAttribute("aria-label", expect.stringContaining(category));
      await expect(categoryOption.locator(".funds-category-option-total strong")).toBeVisible();
    }
    for (const amount of await amounts.all()) await expect(amount).toBeVisible();

    const geometry = await funds.evaluate((section) => {
      const allocation = section.querySelector<HTMLElement>(
        ".funds-explorer-allocation.focus-layout",
      );
      const barSide = allocation?.querySelector<HTMLElement>(".bar-side");
      const barWrap = allocation?.querySelector<HTMLElement>(".bar-wrap");
      const stackSide = allocation?.querySelector<HTMLElement>(".stack-side");
      const labels = stackSide?.querySelector<HTMLElement>(".stack-labels");
      const rows = Array.from(stackSide?.querySelectorAll<HTMLElement>(".folder") ?? []);
      const segments = Array.from(allocation?.querySelectorAll<HTMLElement>(".bar .seg") ?? []);
      const slots = segments.map((segment) => {
        const parent = segment.parentElement;
        return parent && getComputedStyle(parent).display !== "contents" ? parent : segment;
      });

      const withinX = (outer: Element | null | undefined, inner: Element | null | undefined) => {
        if (!outer || !inner) return false;
        const outerBounds = outer.getBoundingClientRect();
        const innerBounds = inner.getBoundingClientRect();
        return (
          innerBounds.left >= outerBounds.left - 1 && innerBounds.right <= outerBounds.right + 1
        );
      };

      return {
        structureFound: Boolean(
          allocation && barSide && barWrap && stackSide && labels && rows.length,
        ),
        allocationInsideSection: withinX(section, allocation),
        barInsideAllocation: withinX(allocation, barSide),
        barWrapInsideBarSide: withinX(barSide, barWrap),
        allPaintedSlotsInsideBar: Boolean(barWrap) && slots.every((slot) => withinX(barWrap, slot)),
        allHitAreasInsideBarSide:
          Boolean(barSide) && segments.every((segment) => withinX(barSide, segment)),
        touchHitAreasReach44px:
          !matchMedia("(hover: none), (pointer: coarse), (max-width: 767px)").matches ||
          segments.every((segment) => {
            const bounds = segment.getBoundingClientRect();
            return bounds.width >= 44 && bounds.height >= 44;
          }),
        stackInsideAllocation: withinX(allocation, stackSide),
        labelsInsideStack: withinX(stackSide, labels),
        allCategoryRowsInsideStack:
          Boolean(stackSide) && rows.every((row) => withinX(stackSide, row)),
      };
    });

    expect(geometry.structureFound, `category layout at ${viewport.width}px`).toBe(true);
    expect(geometry.allocationInsideSection).toBe(true);
    expect(geometry.barInsideAllocation).toBe(true);
    expect(geometry.barWrapInsideBarSide).toBe(true);
    expect(geometry.allPaintedSlotsInsideBar).toBe(true);
    expect(geometry.allHitAreasInsideBarSide).toBe(true);
    expect(geometry.touchHitAreasReach44px).toBe(true);
    expect(geometry.stackInsideAllocation).toBe(true);
    expect(geometry.labelsInsideStack).toBe(true);
    expect(geometry.allCategoryRowsInsideStack).toBe(true);
    // Category names and percentage labels may use deliberate truncation at narrow widths.
    expect(await horizontalOverflow(funds)).toEqual([]);

    if (viewport.width === 390) {
      const category = expectedCategories.includes("Student support")
        ? "Student support"
        : expectedCategories[0];
      const option = stack.locator(`.folder-toggle[data-funds-category="${category}"]`);
      const matchingSegment = bar.locator(`.seg[data-category="${category}"]`);
      const filteredExpenses = CURRENT_PUBLICATION.expenses.filter(
        (expense) => expense.category === category,
      );

      await option.click();
      await expect(option).toHaveAttribute("aria-pressed", "true");
      await expect(matchingSegment).toHaveClass(/\bactive\b/u);
      await expect(funds).not.toHaveAttribute("data-funds-category-journey", "active");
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
  // P9: the documents view opens with every filter cleared (like choosing a
  // category resets the other selection); the row flashes, takes focus, and
  // the URL keeps the scope hash with no selection param.
  await expect(page).toHaveURL(/#records$/u);
  const targetDocument = page.locator(`[id="receipts-${expense.receipt}"]`);
  await expect(targetDocument).toBeVisible();
  await expect(targetDocument).toHaveClass(/public-document-flash/);
  await expect(targetDocument).toBeFocused();
  await expect(page.locator(".public-documents-context")).toHaveCount(0);
  await expect(
    page.locator(`#funds .folder-toggle[data-funds-category="${expense.category}"]`),
  ).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator('#documents input[type="search"]')).toHaveValue("");
  await expect(page.locator("#documents select")).toHaveValue("all");
});

for (const input of ["wheel", "PageDown"] as const) {
  test(`category preview yields to ${input} input`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto("/?term=ay-2026-2027-first-semester#funds");
    const funds = page.locator("#funds");
    const category = funds.locator(".folder-toggle[data-funds-category]").first();
    await funds.getByRole("checkbox", { name: /Scroll to documents and back/ }).check();
    await category.scrollIntoViewIfNeeded();
    await category.click();
    await expect(funds).toHaveAttribute("data-funds-category-journey", "active");
    if (input === "wheel") await page.mouse.wheel(0, 200);
    else await page.keyboard.press("PageDown");
    await expect(funds).not.toHaveAttribute("data-funds-category-journey", "active");
    await expect(page.locator(".funds-travel-lock.active")).toHaveCount(0);
    await expect(category).toHaveAttribute("aria-pressed", "true");
    await expect(category).toBeFocused();
  });
}

test("opted-in category selection previews Documents and returns to the saved scroll position", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Journey timing runs in Chromium.");

  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto("/?term=ay-2026-2027-first-semester#funds");
  const funds = page.locator("#funds");
  const allocation = funds.locator(".funds-explorer-allocation");
  await funds.getByRole("checkbox", { name: /Scroll to documents and back/ }).check();
  await allocation.scrollIntoViewIfNeeded();
  const startScrollY = await page.evaluate(() => window.scrollY);
  const category = expectedCategories.includes("Student support")
    ? "Student support"
    : expectedCategories[0];
  const option = funds.locator(`.folder-toggle[data-funds-category="${category}"]`);

  await option.click();
  await expect(funds).toHaveAttribute("data-funds-category-journey", "active");
  await expect(page.locator(".funds-travel-lock.active .funds-travel-status")).toContainText(
    "Showing category documents",
  );
  await expect
    .poll(async () =>
      page
        .locator("#documents .record-row.linked")
        .first()
        .evaluate((row) => {
          const bounds = row.getBoundingClientRect();
          const header =
            document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 74;
          return bounds.top >= header && bounds.bottom < innerHeight * 0.7;
        }),
    )
    .toBe(true);
  await expect(funds).not.toHaveAttribute("data-funds-category-journey", "active", {
    timeout: 4000,
  });

  expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(startScrollY, 0);
  await expect(option).toBeFocused();
});

test("reduced-motion category selection skips the Documents travel", async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium",
    "Reduced-motion preference is checked in Chromium.",
  );

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?term=ay-2026-2027-first-semester#funds");
  const funds = page.locator("#funds");
  const category = expectedCategories.includes("Student support")
    ? "Student support"
    : expectedCategories[0];
  const option = funds.locator(`.folder-toggle[data-funds-category="${category}"]`);

  await option.click();
  await expect(option).toHaveAttribute("aria-pressed", "true");
  await expect(funds).not.toHaveAttribute("data-funds-category-journey", "active");
  await expect(page.locator(".funds-travel-lock.active")).toHaveCount(0);
});

test("Escape cancels the category preview and returns to spending", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto("/?term=ay-2026-2027-first-semester#funds");
  const funds = page.locator("#funds");
  const option = funds.locator('.folder-toggle[data-funds-category="Student support"]');
  await funds.getByRole("checkbox", { name: /Scroll to documents and back/ }).check();
  await option.scrollIntoViewIfNeeded();
  await option.evaluate((element) => {
    element.addEventListener(
      "click",
      () => {
        element.dataset.journeyOrigin = String(window.scrollY);
      },
      { capture: true, once: true },
    );
  });

  await option.click();
  const startScrollY = Number(await option.getAttribute("data-journey-origin"));
  await expect(funds).toHaveAttribute("data-funds-category-journey", "active");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(startScrollY + 32);
  await page.keyboard.press("Escape");

  await expect(funds).not.toHaveAttribute("data-funds-category-journey", "active");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(startScrollY);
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
