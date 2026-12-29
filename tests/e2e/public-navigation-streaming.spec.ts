import { expect, test } from "@playwright/test";

for (const width of [320, 390, 767, 1440]) {
  test(`fallback keeps native navigation and one admin link without JavaScript at ${width}`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      baseURL: "http://localhost:3002",
      javaScriptEnabled: false,
      viewport: { width, height: 900 },
    });
    try {
      const page = await context.newPage();
      await page.goto("/projects");
      const fallback = page.locator(".public-navigation-fallback");
      await expect(fallback).toBeVisible();
      const nav = fallback.locator(".public-nav");
      await expect(nav.locator("a:not([data-public-service])")).toHaveCount(4);
      await expect(nav.getByRole("link", { name: "Payment", exact: true })).toHaveAttribute(
        "href",
        "/pay",
      );
      await expect(nav.getByRole("link", { name: "Attendance", exact: true })).toHaveAttribute(
        "href",
        "/attendance",
      );
      await expect(nav.locator("a")).toHaveCount(6);
      await expect(fallback.locator('.public-access-link:visible[href="/access"]')).toHaveCount(1);
      const adminLink = fallback.getByRole("link", { name: "Admin login" });
      await expect(adminLink).toBeVisible();
      const box = await adminLink.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      expect(box!.y + box!.height).toBeLessThanOrEqual(900);
      const navBox = await fallback.locator(".public-nav").boundingBox();
      expect(navBox).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(navBox!.x + navBox!.width);
      await expect(
        fallback.locator(".term-selector-trigger, .public-theme-toggle, .public-menu-trigger"),
      ).toHaveCount(0);
      await expect(fallback.locator(".public-access-placeholder")).toBeHidden();
      await expect(fallback.locator("[id], button, [tabindex]")).toHaveCount(0);
      await page.keyboard.press("Tab");
      for (
        let tab = 0;
        tab < 10 && !(await adminLink.evaluate((link) => link === document.activeElement));
        tab++
      ) {
        await page.keyboard.press("Tab");
      }
      await expect(adminLink).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/access$/);
    } finally {
      await context.close();
    }
  });
}

for (const width of [1440, 390]) {
  for (const path of ["/", "/projects", "/events"]) {
    test(`streamed navigation has unique controls and stable geometry on ${path} at ${width}`, async ({
      page,
      context,
    }) => {
      test.setTimeout(60_000);
      await page.setViewportSize({ width, height: 900 });
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
      await page.route("**/_next/static/**/*.js", async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        await route.continue();
      });
      await page.addInitScript(() => {
        const samples: { counts: number[]; duplicateIds: string[] }[] = [];
        let fallbackBoxes: number[][] | undefined;
        const boxes = (header: Element) =>
          [header, ...header.querySelectorAll(".public-brand, .public-header-actions")].map(
            (node) => {
              const r = node.getBoundingClientRect();
              return [r.x, r.y, r.width, r.height];
            },
          );
        const sample = () => {
          const ids = [...document.querySelectorAll("[id]")].map((node) => node.id);
          samples.push({
            counts: [".term-selector-trigger", ".public-theme-toggle", ".public-menu-trigger"].map(
              (selector) => document.querySelectorAll(selector).length,
            ),
            duplicateIds: ids.filter((id, i) => ids.indexOf(id) !== i),
          });
          const fallback = document.querySelector(".public-navigation-fallback");
          if (fallback?.getBoundingClientRect().height) fallbackBoxes = boxes(fallback);
          Object.assign(window, { __streamSamples: samples, __fallbackBoxes: fallbackBoxes });
        };
        const observer = new MutationObserver(sample);
        observer.observe(document, { childList: true, subtree: true });
        const timer = setInterval(sample, 50);
        setTimeout(() => {
          sample();
          clearInterval(timer);
          observer.disconnect();
        }, 5000);
      });
      await page.goto(path, { waitUntil: "commit" });
      await page.locator('[data-public-shell-ready="true"]').waitFor();
      await page.waitForTimeout(5200);
      const result = await page.evaluate(() => {
        const state = window as unknown as {
          __streamSamples: { counts: number[]; duplicateIds: string[] }[];
          __fallbackBoxes: number[][];
        };
        const header = document.querySelector('[data-public-shell-ready="true"]')!;
        return {
          samples: state.__streamSamples,
          fallback: state.__fallbackBoxes,
          real: [header, ...header.querySelectorAll(".public-brand, .public-header-actions")].map(
            (node) => {
              const r = node.getBoundingClientRect();
              return [r.x, r.y, r.width, r.height];
            },
          ),
        };
      });
      expect(result.samples.length).toBeGreaterThan(50);
      expect(result.samples.every((sample) => sample.counts.every((count) => count <= 1))).toBe(
        true,
      );
      expect(result.samples.flatMap((sample) => sample.duplicateIds)).toEqual([]);
      expect(result.fallback).toBeDefined();
      for (let i = 0; i < result.real.length; i++) {
        for (let j = 0; j < result.real[i].length; j++) {
          expect(result.fallback[i][j]).toBeCloseTo(result.real[i][j], 0);
        }
      }
      await expect(page.locator(".term-selector-trigger")).toHaveCount(1);
      await expect(page.locator(".public-theme-toggle")).toHaveCount(1);
      await cdp.detach();
    });
  }
}
