import { expect, test } from "@playwright/test";

for (const width of [390, 1440]) {
  test(`reload clears a selected section and starts at the top at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto("/#documents");
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
    await page.reload();
    await expect(page).toHaveURL("/");
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test(`a first visit to a section link settles below the header at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto("/#documents");
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
    await page.waitForTimeout(800);
    const first = await page.evaluate(() => ({
      y: window.scrollY,
      header: document.querySelector(".public-site-header")?.getBoundingClientRect().bottom ?? 0,
      target: document.getElementById("documents")?.getBoundingClientRect().top ?? 0,
    }));
    await page.waitForTimeout(600);
    const second = await page.evaluate(() => window.scrollY);
    expect(first.target).toBeGreaterThanOrEqual(first.header - 2);
    expect(second).toBe(first.y);
    await expect(page).toHaveURL(/#documents$/);
  });

  test(`idle sections stay fixed through event rotation and a theme change at ${width}px`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto("/");
    await expect(
      page.locator(".public-site-header:not(.public-navigation-fallback) .public-theme-toggle"),
    ).toBeVisible();
    await page
      .locator(".public-site-header:not(.public-navigation-fallback) .public-theme-toggle")
      .click();
    for (const id of ["hero", "projects", "funds", "documents", "officers"]) {
      await expect(page.locator(`#${id}`)).toBeVisible();
      await page.evaluate((sectionId) => {
        const target = document.getElementById(sectionId);
        if (target) window.scrollTo({ top: target.offsetTop, behavior: "instant" });
      }, id);
      await page.waitForTimeout(1500);
      const samples = await page.evaluate(
        () =>
          new Promise<number[]>((resolve) => {
            const values = [window.scrollY];
            const timer = window.setInterval(() => {
              values.push(window.scrollY);
              if (values.length === 41) {
                window.clearInterval(timer);
                resolve(values);
              }
            }, 250);
          }),
      );
      expect(new Set(samples).size, `${id} moved while idle: ${samples.join(", ")}`).toBe(1);
    }
  });
}
