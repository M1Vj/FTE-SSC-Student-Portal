import { expect, test, type Page } from "@playwright/test";

const chapters = [
  "Rationale",
  "Objectives",
  "Status",
  "Timeline",
  "Budget",
  "Reported results",
  "Evidence",
];
const storyUrl = "/projects/project-basa?term=ay-2026-2027-first-semester";
const midyearFundsUrl = "/?term=ay-2025-2026-midyear#funds";
const projectTargetSelector = [
  'section[aria-labelledby="project-budget-title"] .public-project-fact-row dd',
  'section[aria-labelledby="project-budget-title"] :is(a, button)',
  'section[aria-labelledby="project-evidence-title"] :is(a, button)',
  'section[aria-labelledby="related-projects-title"] :is(a, button)',
].join(", ");
const financeTargetSelector =
  "#funds .bar, #funds .funds-category-option, #funds .funds-category-option-total";

type FeedbackGeometry = Readonly<{
  visible: boolean;
  inViewport: boolean;
  inRightGutter: boolean;
  compact: boolean;
  checkedTargets: number;
  overlaps: readonly string[];
}>;

async function measureFeedbackGeometry(
  page: Page,
  targetSelector: string,
): Promise<FeedbackGeometry> {
  return page.evaluate((selector) => {
    const fab = document.getElementById("feedback");
    const main = document.querySelector<HTMLElement>("[data-public-main]");
    if (!fab || !main) {
      return {
        visible: false,
        inViewport: false,
        inRightGutter: false,
        compact: false,
        checkedTargets: 0,
        overlaps: [],
      };
    }
    const style = getComputedStyle(fab);
    const rect = fab.getBoundingClientRect();
    const visible =
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      style.pointerEvents !== "none" &&
      Number.parseFloat(style.opacity) > 0.05 &&
      rect.width > 0 &&
      rect.height > 0;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    let checkedTargets = 0;
    const overlaps: string[] = [];
    for (const target of document.querySelectorAll<HTMLElement>(selector)) {
      const tr = target.getBoundingClientRect();
      if (tr.width <= 0 || tr.height <= 0 || tr.bottom <= 0 || tr.top >= vh) continue;
      checkedTargets += 1;
      if (
        visible &&
        rect.left < tr.right &&
        rect.right > tr.left &&
        rect.top < tr.bottom &&
        rect.bottom > tr.top
      ) {
        overlaps.push(
          (target.textContent ?? target.tagName).replace(/\s+/g, " ").trim().slice(0, 48),
        );
      }
    }
    return {
      visible,
      inViewport:
        visible && rect.left >= 0 && rect.right <= vw && rect.top >= 0 && rect.bottom <= vh,
      inRightGutter: visible && rect.left >= main.getBoundingClientRect().right,
      compact:
        visible && rect.width >= 44 && rect.width <= 46 && rect.height >= 44 && rect.height <= 46,
      checkedTargets,
      overlaps,
    };
  }, targetSelector);
}

async function expectKeyboardFeedbackDialog(page: Page) {
  const fab = page.locator("#feedback");
  await expect(fab).toHaveAccessibleName("Suggestions & feedback");
  await fab.focus();
  await expect(fab).toBeFocused();
  await expect(fab).toHaveCSS("outline-style", "solid");
  await fab.press("Enter");
  await expect(page.locator("#public-feedback-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#public-feedback-dialog")).toBeHidden();
  await expect(fab).toBeFocused();
}

for (const width of [1440, 390]) {
  test(`header menu labels preserve section destinations at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    const header = page.locator("header.public-site-header:not(.public-navigation-fallback)");
    if (width === 390) {
      await header.getByRole("button", { name: "Menu", exact: true }).click();
      await expect(header.locator("[data-public-menu]")).toBeVisible();
    }
    const nav =
      width === 390 ? header.locator("[data-public-menu] nav") : header.locator(".public-nav");
    await expect(nav.getByRole("link")).toHaveText([
      "Projects",
      "Finance",
      "Documents",
      "Officers",
    ]);
    for (const [label, id] of [
      ["Projects", "projects"],
      ["Finance", "funds"],
      ["Documents", "documents"],
      ["Officers", "officers"],
    ]) {
      await expect(nav.getByRole("link", { name: label, exact: true })).toHaveAttribute(
        "href",
        new RegExp(`#${id}$`),
      );
    }
  });
}

for (const width of [390, 768, 1440]) {
  for (const theme of ["light", "dark"] as const) {
    test(`approved project chapters remain reachable at ${width}px in ${theme}`, async ({
      browser,
    }) => {
      const context = await browser.newContext({
        viewport: { width, height: width === 1440 ? 900 : 844 },
        isMobile: width === 390,
        hasTouch: width === 390,
        colorScheme: theme,
        reducedMotion: "reduce",
      });
      try {
        const page = await context.newPage();
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        await page.addInitScript((t) => localStorage.setItem("fte-ssc-theme", t), theme);
        await page.goto(`http://localhost:3002${storyUrl}`);
        const story = page.locator(".public-project-details");
        await expect(story.locator(":scope > section > h2")).toHaveText([
          ...chapters,
          "Record details",
          "Related projects",
        ]);
        const navigation = page.getByRole("navigation", {
          name: "Story chapters",
          includeHidden: true,
        });
        await expect(navigation.getByRole("link", { includeHidden: true })).toHaveText(
          chapters.map((chapter) => (chapter === "Reported results" ? "Results" : chapter)),
        );
        for (const chapter of width >= 1080 ? chapters : []) {
          const link = navigation.getByRole("link", {
            name: chapter === "Reported results" ? "Results" : chapter,
            exact: true,
          });
          await link.scrollIntoViewIfNeeded();
          const bounds = await link.boundingBox();
          expect(bounds!.height).toBeGreaterThanOrEqual(44);
          expect(bounds!.width).toBeGreaterThanOrEqual(44);
          await link.focus();
          await expect(link).toBeFocused();
          await expect(link).toHaveCSS("outline-style", "solid");
          await link.press("Enter");
          await expect(page).toHaveURL(new RegExp(`${await link.getAttribute("href")}$`));
          const heading = story.getByRole("heading", { name: chapter, exact: true });
          await expect(heading).toBeVisible();
          await expect(link).toHaveAttribute("data-active", "true");
          await expect(link).toHaveAttribute("aria-current", "location");
          await expect(navigation.locator('a[data-active="true"]')).toHaveCount(1);
          await expect(navigation.locator('a[aria-current="location"]')).toHaveCount(1);
        }
        if (width >= 1080) {
          await page.evaluate(() => {
            document
              .getElementById("project-implementation-title")
              ?.scrollIntoView({ behavior: "instant", block: "start" });
          });
          const statusLink = navigation.getByRole("link", { name: "Status", exact: true });
          await expect(statusLink).toHaveAttribute("data-active", "true");
          await expect(statusLink).toHaveAttribute("aria-current", "location");
          const budgetLink = navigation.getByRole("link", { name: "Budget", exact: true });
          const beforeClick = page.url();
          await budgetLink.evaluate((node) => {
            node.addEventListener("click", (event) => event.preventDefault(), { once: true });
          });
          await budgetLink.dispatchEvent("click", { ctrlKey: true });
          expect(page.url()).toBe(beforeClick);
          await expect(statusLink).toHaveAttribute("aria-current", "location");
          await page.setViewportSize({ width, height: 740 });
          await expect(statusLink).toHaveAttribute("data-active", "true");
          await expect(statusLink).toHaveAttribute("aria-current", "location");
          await page.setViewportSize({ width, height: 900 });
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        expect(errors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }
}

test("approved project chapters and links remain available without JavaScript", async ({
  browser,
}) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await context.newPage();
    await page.goto(`http://localhost:3002${storyUrl}`);
    const nav = page.getByRole("navigation", { name: "Story chapters", includeHidden: true });
    await expect(nav.getByRole("link", { includeHidden: true })).toHaveText(
      chapters.map((chapter) => (chapter === "Reported results" ? "Results" : chapter)),
    );
    const heading = page.getByRole("heading", { name: "Budget", exact: true });
    await expect(heading).toBeVisible();
    expect(await heading.evaluate((node) => getComputedStyle(node).opacity)).toBe("1");
  } finally {
    await context.close();
  }
});

for (const width of [1440, 1280, 1024]) {
  test(`desktop project details feedback stays in right gutter at ${width}px`, async ({
    browser,
  }) => {
    const height = width === 1440 ? 900 : width === 1280 ? 800 : 768;
    const context = await browser.newContext({
      viewport: { width, height },
      isMobile: false,
      hasTouch: false,
      reducedMotion: "reduce",
    });
    try {
      const page = await context.newPage();
      await page.goto(`http://localhost:3002${storyUrl}`);
      await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
      await expect(page.locator(".public-project-story[data-story-settled='true']")).toBeVisible();
      const header = page.locator("header.public-site-header:not(.public-navigation-fallback)");
      const fab = page.locator("#feedback");

      for (const anchorId of [
        "project-implementation-title",
        "project-budget-title",
        "project-evidence-title",
        "related-projects-title",
      ]) {
        await page.evaluate((id) => {
          document.getElementById(id)?.scrollIntoView({ behavior: "instant", block: "start" });
        }, anchorId);
        await expect(header).toHaveClass(/is-scrolled/);
        await expect
          .poll(async () => {
            const report = await measureFeedbackGeometry(page, projectTargetSelector);
            const footerInView =
              (await page.locator("body").getAttribute("data-footer-in-view")) === "true";
            return {
              overlaps: report.overlaps,
              clear: footerInView
                ? !report.visible
                : report.visible && report.inViewport && report.inRightGutter && report.compact,
              hasTargets: anchorId === "project-implementation-title" || report.checkedTargets > 0,
            };
          })
          .toEqual({ overlaps: [], clear: true, hasTargets: true });

        if (anchorId === "project-budget-title") {
          await expect(fab).toBeVisible();
          await expect(fab).toHaveCSS("border-radius", "50%");
          const spendShare = await page.evaluate(() => {
            const fabEl = document.getElementById("feedback");
            const rows = Array.from(document.querySelectorAll(".public-project-fact-row"));
            const value = rows
              .find((row) => /spend share/i.test(row.textContent ?? ""))
              ?.querySelector("dd");
            if (!fabEl || !value) return { found: false, overlaps: false };
            const f = fabEl.getBoundingClientRect();
            const v = value.getBoundingClientRect();
            const overlaps =
              f.left < v.right && f.right > v.left && f.top < v.bottom && f.bottom > v.top;
            return { found: true, overlaps };
          });
          expect(spendShare).toEqual({ found: true, overlaps: false });
          await expectKeyboardFeedbackDialog(page);
          expect((await fab.boundingBox())!.width).toBeLessThanOrEqual(46);
        }
      }

      await page.locator("footer.public-footer").evaluate((node) => {
        node.scrollIntoView({ block: "end", behavior: "instant" });
      });
      await expect(page.locator("body")).toHaveAttribute("data-footer-in-view", "true");
      await expect(fab).toBeHidden();
    } finally {
      await context.close();
    }
  });

  test(`desktop public finance feedback stays in right gutter at ${width}px`, async ({
    browser,
  }) => {
    const height = width === 1440 ? 900 : width === 1280 ? 800 : 768;
    const context = await browser.newContext({
      viewport: { width, height: width === 1440 ? 1000 : height },
      isMobile: false,
      hasTouch: false,
      reducedMotion: "reduce",
    });
    try {
      const page = await context.newPage();
      const header = page.locator("header.public-site-header:not(.public-navigation-fallback)");
      const fab = page.locator("#feedback");
      if (width === 1440) {
        await page.goto("http://localhost:3002/projects");
        await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
        await expect(header).not.toHaveClass(/is-scrolled/);
        await expect(fab.locator(".feedback-fab-label")).toBeVisible();
        await expect(fab.locator(".feedback-fab-icon")).toBeHidden();
        expect((await fab.boundingBox())!.width).toBeGreaterThan(150);
        await expect(fab).toHaveCSS("min-height", "44px");
        await page.setViewportSize({ width, height });
      }

      await page.goto(`http://localhost:3002${midyearFundsUrl}`);
      await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
      await expect(page).toHaveURL(/#funds$/);
      await expect(header).toHaveClass(/is-scrolled/);
      await expect(page.locator("#funds .funds-category-option-total").first()).toBeVisible();
      await expect
        .poll(async () => {
          const report = await measureFeedbackGeometry(page, financeTargetSelector);
          return {
            visible: report.visible,
            inViewport: report.inViewport,
            inRightGutter: report.inRightGutter,
            compact: report.compact,
            hasTargets: report.checkedTargets > 0,
            overlaps: report.overlaps,
          };
        })
        .toEqual({
          visible: true,
          inViewport: true,
          inRightGutter: true,
          compact: true,
          hasTargets: true,
          overlaps: [],
        });
      await expect(fab).toHaveCSS("border-radius", "50%");
      await expectKeyboardFeedbackDialog(page);
    } finally {
      await context.close();
    }
  });
}

test("mobile 390px finance and project details keep labels clear and reveal intentionally", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  try {
    const page = await context.newPage();
    const fab = page.locator("#feedback");
    await page.goto(`http://localhost:3002${midyearFundsUrl}`);
    await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
    await expect(page).toHaveURL(/#funds$/);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.dataset.initialSectionHash ?? ""))
      .toBe("");
    await expect(page.locator("#funds .spending-list")).toBeVisible();
    await expect(fab).toBeHidden();
    const landedFinance = await measureFeedbackGeometry(page, financeTargetSelector);
    expect(landedFinance.checkedTargets).toBeGreaterThan(0);
    expect(landedFinance.overlaps).toEqual([]);

    await page.evaluate(() => window.scrollBy({ top: -6, behavior: "instant" }));
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await expect(fab).toBeHidden();

    await page.evaluate(() => window.scrollBy({ top: -180, behavior: "instant" }));
    await expect(fab).toBeVisible();
    const revealedBox = (await fab.boundingBox())!;
    expect(revealedBox.width).toBe(52);
    expect(revealedBox.height).toBe(52);
    await expect(fab).toHaveCSS("border-radius", "50%");
    await expect(fab).toHaveAccessibleName("Suggestions & feedback");
    await fab.click();
    await expect(page.locator("#public-feedback-dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#public-feedback-dialog")).toBeHidden();
    await expect(fab).toBeFocused();

    await page.evaluate(() =>
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }),
    );
    await expect(fab).toBeVisible();

    await page.goto(`http://localhost:3002${storyUrl}#project-implementation-title`);
    await expect(page.locator(".public-project-story[data-story-settled='true']")).toBeVisible();
    await expect(fab).toBeHidden();
    expect((await measureFeedbackGeometry(page, projectTargetSelector)).overlaps).toEqual([]);
    await page.evaluate(() =>
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }),
    );
    await expect(fab).toBeVisible();
    expect((await fab.boundingBox())!.width).toBe(52);
    await fab.click();
    await expect(page.locator("#public-feedback-dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#public-feedback-dialog")).toBeHidden();
    await expect(fab).toBeFocused();
  } finally {
    await context.close();
  }
});
