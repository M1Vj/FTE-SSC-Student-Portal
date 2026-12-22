import { expect, test } from "@playwright/test";

for (const colorScheme of ["light", "dark"] as const) {
  test(`Given the ${colorScheme} theme, Documents uses the Finance card surface at each width`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "This test sets desktop and mobile widths.");
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
    await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();

    const finance = page.locator("#funds .finance-panel");
    const documents = page.locator("#documents .public-documents-panel");
    const cardSurface = (element: Element) => {
      const { border, borderRadius, backgroundColor, backgroundImage, boxShadow } =
        getComputedStyle(element);
      const overlay = getComputedStyle(element, "::before");
      return {
        border,
        borderRadius,
        backgroundColor,
        backgroundImage,
        boxShadow,
        overlay: overlay.content === "none" ? "none" : overlay.backgroundImage,
      };
    };
    for (const width of [1440, 393, 320]) {
      await page.setViewportSize({ width, height: 900 });
      const surface = await finance.evaluate(cardSurface);
      expect(surface.boxShadow).not.toBe("none");
      // The card is an opaque surface of its own, not the page showing through.
      expect(surface.backgroundColor).toMatch(/^rgb\(/);
      expect(surface.backgroundColor).not.toBe(
        await page.locator("body").evaluate((body) => getComputedStyle(body).backgroundColor),
      );
      await expect.poll(() => documents.evaluate(cardSurface)).toEqual(surface);
    }
  });
}

for (const width of [1440, 390]) {
  test(`Given documents offscreen at ${width}, arrivals respect visibility and the mobile memory policy`, async ({
    page,
    isMobile,
  }) => {
    test.skip(width === 1440 && isMobile, "Desktop arrivals require the desktop memory policy");
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      const original = Element.prototype.animate;
      const seen: Record<string, number> = {};
      (window as unknown as { arrivals: Record<string, number> }).arrivals = seen;
      Element.prototype.animate = function (...args) {
        if (this.matches("#docTable > .record-row")) seen[this.id] = (seen[this.id] ?? 0) + 1;
        return original.apply(this, args);
      };
    });
    await page.goto("/");
    await page.locator('[data-public-shell-ready="true"]').waitFor();
    const arrivals = () =>
      page.evaluate(() => (window as unknown as { arrivals: Record<string, number> }).arrivals);
    expect(await arrivals()).toEqual({});
    await expect(page.locator(".public-documents-panel")).toHaveCSS("backdrop-filter", "none");
    // The officers stand in a grid, so no card holds a layer of its own.
    await expect(page.locator("#officersRail .officer-card").first()).toHaveCSS(
      "will-change",
      "auto",
    );
    await page.locator("#documents").scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.querySelectorAll("*").length)).toBeLessThan(2500);
    if (width === 390) {
      await page.waitForTimeout(700);
      expect(await arrivals()).toEqual({});
      expect(
        await page
          .locator("#docTable")
          .evaluate((root) => root.getAnimations({ subtree: true }).length),
      ).toBe(0);
      return;
    }
    await expect.poll(async () => Object.keys(await arrivals()).length).toBeGreaterThan(0);
    expect(
      await page
        .locator("#docTable")
        .evaluate(
          (root) =>
            root
              .getAnimations({ subtree: true })
              .filter((animation) => animation.playState === "running").length,
        ),
    ).toBeLessThanOrEqual(4);
    await page.waitForTimeout(1400);
    await page.locator("#hero").scrollIntoViewIfNeeded();
    await page.locator("#documents").scrollIntoViewIfNeeded();
    await page.waitForTimeout(700);
    expect(Object.values(await arrivals()).every((count) => count === 1)).toBe(true);
  });
}

test("Given reduced motion, document and funds rows have no arrival animations", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#documents");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  await page.locator("#documents").scrollIntoViewIfNeeded();
  expect(
    await page
      .locator("#docTable")
      .evaluate((root) => root.getAnimations({ subtree: true }).length),
  ).toBe(0);
  await page.locator("#funds").scrollIntoViewIfNeeded();
  expect(
    await page
      .locator("#funds .spending-by-category")
      .evaluate((root) => root.getAnimations({ subtree: true }).length),
  ).toBe(0);
});

test("Given the spending explorer, dormant rows mount on open and survive the closing morph", async ({
  page,
}) => {
  await page.goto("/#funds");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  const rows = page.locator("#funds-explorer-transactions-list > article");
  await expect(rows).toHaveCount(0);
  await page.getByRole("button", { name: /^All spending \(/ }).click();
  await expect(page.locator("#funds-explorer-dialog")).toBeVisible();
  await expect.poll(() => rows.count()).toBeGreaterThan(0);
  await expect(page.locator("#funds-explorer-search")).toBeFocused();
  if (await page.evaluate(() => CSS.supports("appearance", "base-select")))
    await expect(page.locator("#funds-explorer-category")).toHaveClass(/public-motion-select/);
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.locator("#funds-explorer-dialog")).not.toBeVisible();
  await expect(rows).toHaveCount(0);
});

test("Given the home project rail below the fold, its images stay lazy and unprioritized", async ({
  page,
}) => {
  await page.goto("/");
  const images = page.locator("#projectRail img[data-project-image]");
  await expect.poll(() => images.count()).toBeGreaterThan(0);
  for (const image of await images.all()) {
    await expect(image).toHaveAttribute("loading", "lazy");
    await expect(image).not.toHaveAttribute("fetchpriority", "high");
  }
});
