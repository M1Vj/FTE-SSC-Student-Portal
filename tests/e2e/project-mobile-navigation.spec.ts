import { expect, test } from "@playwright/test";

const storyUrl = "/projects/project-basa?term=ay-2026-2027-first-semester";
const chapters = ["Rationale", "Objectives", "Status", "Timeline", "Budget", "Results", "Evidence"];

test.use({ hasTouch: true, isMobile: true, contextOptions: { reducedMotion: "reduce" } });

test("phone section chips jump below the floating header", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(storyUrl);
  const nav = page.getByRole("navigation", { name: "Project sections" });
  await expect(nav).toBeVisible({ timeout: 2000 });
  await expect(nav.getByRole("link")).toHaveText(chapters);
  await nav.getByRole("link", { name: "Budget", exact: true }).tap();
  await expect(page).toHaveURL(/#project-budget-title$/);
  await expect
    .poll(async () => {
      const heading = await page.locator("#project-budget-title").boundingBox();
      const header = await page.locator("header.public-site-header:visible").boundingBox();
      return heading!.y >= header!.y + header!.height;
    })
    .toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const width of [320, 390, 768, 1024, 1079, 1080, 1440]) {
  for (const theme of ["light", "dark"] as const) {
    test(`chapter controls match the rail breakpoint at ${width}px in ${theme}`, async ({
      browser,
    }) => {
      const context = await browser.newContext({
        viewport: { width, height: width === 1440 ? 900 : 844 },
        isMobile: width === 390,
        hasTouch: width < 1080,
        colorScheme: theme,
        reducedMotion: "reduce",
      });
      try {
        const page = await context.newPage();
        await page.addInitScript((t) => localStorage.setItem("fte-ssc-theme", t), theme);
        await page.goto(storyUrl);
        const nav = page.getByRole("navigation", { name: "Project sections", includeHidden: true });
        const rail = page.getByRole("navigation", { name: "Story chapters", includeHidden: true });
        const back = page.locator(".public-project-mobile-back");
        await expect(nav.getByRole("link", { includeHidden: true })).toHaveText(chapters);
        expect(
          await nav
            .locator("a")
            .evaluateAll((links) =>
              links.map((link) => [link.textContent, link.getAttribute("href")]),
            ),
        ).toEqual(
          await rail
            .locator("a")
            .evaluateAll((links) =>
              links.map((link) => [link.textContent, link.getAttribute("href")]),
            ),
        );
        if (width >= 1080) {
          await expect(nav).toBeHidden();
          await expect(back).toBeHidden();
          await expect(rail).toBeVisible();
        } else {
          await expect(nav).toBeVisible();
          await expect(rail).toBeHidden();
          await expect(nav).toHaveCSS("position", "static");
          await expect(nav).toHaveCSS("flex-wrap", "nowrap");
          await expect(nav).toHaveCSS("scroll-snap-type", "x");
          await expect(nav).toHaveCSS("scrollbar-width", "none");
          const chip = nav.getByRole("link", { name: "Rationale", exact: true });
          await chip.focus();
          await expect(chip).toHaveCSS("outline-style", "solid");
          await expect(chip).toHaveCSS("border-radius", "9999px");
          for (const link of await nav.locator("a").all()) {
            expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
            await link.press("Enter");
            const heading = page.locator((await link.getAttribute("href"))!);
            await expect
              .poll(async () => (await heading.boundingBox())!.y)
              .toBeGreaterThanOrEqual(80);
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
          }
          await expect(back).toBeVisible();
          await back.focus();
          await expect(back).toHaveCSS("outline-style", "solid");
          expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
          expect(
            await back.evaluate((node) =>
              node.previousElementSibling?.getAttribute("aria-labelledby"),
            ),
          ).toBe("related-projects-title");
        }
      } finally {
        await context.close();
      }
    });
  }
}

for (const javaScriptEnabled of [false, true]) {
  test(`native mobile links work with JavaScript ${javaScriptEnabled ? "enabled" : "disabled"}`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      javaScriptEnabled,
      reducedMotion: "reduce",
    });
    try {
      const page = await context.newPage();
      await page.goto(storyUrl);
      const nav = page.getByRole("navigation", { name: "Project sections" });
      await nav.getByRole("link", { name: "Budget", exact: true }).tap();
      await expect(page).toHaveURL(/#project-budget-title$/);
      const heading = await page.locator("#project-budget-title").boundingBox();
      const header = await page.locator("header.public-site-header:visible").boundingBox();
      expect(heading!.y).toBeGreaterThanOrEqual(header!.y + header!.height);
      await expect(nav.locator("a").first()).toHaveCSS("transition-property", "none");
      await page.getByRole("link", { name: "← All projects", exact: true }).tap();
      await expect(page).toHaveURL(/\/projects\?term=ay-2026-2027-first-semester$/);
    } finally {
      await context.close();
    }
  });
}

test("phone story ends with a term-preserving return to the project list", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(storyUrl);
  const back = page.getByRole("link", { name: "← All projects", exact: true });
  await expect(back).toHaveAttribute("href", "/projects?term=ay-2026-2027-first-semester", {
    timeout: 2000,
  });
  await back.scrollIntoViewIfNeeded();
  await expect(back).toBeVisible();
  expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await back.click();
  await expect(page).toHaveURL(/\/projects\?term=ay-2026-2027-first-semester$/);
});
