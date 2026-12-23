import { expect, test } from "@playwright/test";

test("desktop scrolls a bounded catalog and mobile reveals complete rows in page flow", async ({
  page,
}) => {
  for (const width of [1280, 320, 390, 768]) {
    await page.setViewportSize({ width, height: 900 });
    // The same URL with a hash would not reload, leaving the list expanded.
    await page.goto("about:blank");
    await page.goto("/?term=ay-2026-2027-first-semester#documents");
    await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
    await expect(page.locator("html")).not.toHaveAttribute("data-initial-section-hash");

    const documents = page.locator("#documents");
    const list = documents.getByRole("region", { name: "Document list" });
    const rows = list.locator('[data-public-document="true"]');
    await expect(rows).toHaveCount(37);
    if (width <= 768) {
      await expect(list).toHaveCSS("overflow-y", "visible");
      await expect(list).toHaveCSS("max-height", "none");
      const visible = rows.filter({ visible: true });
      await expect(visible).toHaveCount(6);
      await page.emulateMedia({ media: "print" });
      await expect(visible).toHaveCount(37);
      await page.emulateMedia({ media: "screen" });
      await documents.getByRole("button", { name: "Show all 37 documents" }).click();
      await expect(visible).toHaveCount(37);
      await expect(rows.nth(6).getByRole("button")).toBeFocused();
      await expect(rows.nth(6).getByRole("button")).toBeInViewport();
      await rows.last().scrollIntoViewIfNeeded();
      await expect(rows.last()).toBeInViewport();
      expect(await list.evaluate((el) => el.scrollTop)).toBe(0);
      continue;
    }
    await expect(list).toHaveCSS("overflow-y", "auto");
    await expect
      .poll(() =>
        list.evaluate((element) => {
          const style = getComputedStyle(element);
          return element.scrollHeight > element.clientHeight && style.maxHeight !== "none";
        }),
      )
      .toBe(true);

    await list.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect
      .poll(() =>
        list.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop),
      )
      .toBeLessThan(2);
    await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    if (width === 1280) {
      const search = documents.getByRole("searchbox", { name: "Search documents" });
      await search.fill("PR-CUR-001");
      await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBe(0);
      await search.fill("");

      await list.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      const scope = documents.getByRole("combobox", { name: "Filter documents" });
      await scope.selectOption("reports");
      await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBe(0);
      await scope.selectOption("all");

      await list.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      await documents.getByRole("button", { name: /^Arrange documents:/ }).click();
      await page.getByRole("menuitemradio", { name: /Oldest first/ }).click();
      await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBe(0);
    }
  }
});

test("scrolling past the document list end continues down the page", async ({ page }) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/?term=ay-2026-2027-first-semester");
    await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
    const list = page.locator("#documents [data-documents-scroll]");
    if (width === 390) {
      await expect(page.locator(".public-documents-show-all")).toBeVisible();
      const row = list.locator(".record-row").first();
      await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await row.hover();
      const start = await page.evaluate(() => window.scrollY);
      await page.mouse.wheel(0, 240);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(start);
      expect(await list.evaluate((el) => el.scrollTop)).toBe(0);
      continue;
    }
    await list.scrollIntoViewIfNeeded();
    const bounds = await list.boundingBox();
    expect(bounds).not.toBeNull();
    await page.mouse.move(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2);
    await page.mouse.wheel(0, await list.evaluate((element) => element.scrollHeight));
    await expect
      .poll(() =>
        list.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop),
      )
      .toBeLessThan(2);
    const before = await page.evaluate(() => window.scrollY);
    const maxScroll = await page.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight,
    );
    expect(maxScroll - before).toBeGreaterThan(100);
    await expect
      .poll(async () => {
        await page.mouse.wheel(0, 480);
        return page.evaluate(() => window.scrollY);
      })
      .toBeGreaterThan(before);
  }
});
