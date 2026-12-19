import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
// Before-capture receipts support the owner's local visual review only.
test.skip(!!process.env.CI, "local evidence capture; not a CI gate");
test("R2 spending and header before captures", async ({ page }) => {
  test.setTimeout(120_000);
  const out = "tmp/admin-loop/shots-PUBM/round2";
  mkdirSync(out, { recursive: true });
  const metrics: unknown[] = [];
  for (const width of [320, 390, 1024, 1280, 1440])
    for (const theme of ["light", "dark"]) {
      await page.setViewportSize({ width, height: 844 });
      await page.addInitScript((t) => localStorage.setItem("fte-ssc-theme", t), theme);
      await page.goto("/", { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${out}/header-${width}-${theme}-before.png` });
      await expect(page.locator(".public-theme-toggle")).toBeVisible();
      metrics.push(
        await page.locator(".public-theme-toggle").evaluate((b) => {
          const r = b.getBoundingClientRect(),
            icon = b.querySelector("svg")!.getBoundingClientRect();
          const label = b.querySelector("span")!.getBoundingClientRect();
          return {
            width: innerWidth,
            theme: document.documentElement.dataset.theme,
            button: { x: r.x, w: r.width, h: r.height },
            icon: { x: icon.x, w: icon.width },
            label: { x: label.x, w: label.width },
            centerError: icon.x + icon.width / 2 - (r.x + r.width / 2),
          };
        }),
      );
      if (width > 640) continue;
      await page.locator(".funds-view-all").evaluate((b: HTMLButtonElement) => b.click());
      await expect(page.locator(".funds-explorer-dialog")).toBeVisible();
      await page.screenshot({ path: `${out}/spending-${width}-${theme}-before.png` });
    }
  writeFileSync(`${out}/header-before.json`, JSON.stringify(metrics, null, 2));
});
