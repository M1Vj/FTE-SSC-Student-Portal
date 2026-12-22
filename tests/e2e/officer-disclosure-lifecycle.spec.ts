import { expect, test } from "@playwright/test";

test("collapsing the meeting log retires its queued scroll (#105)", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#officers");
  await page.locator("#officersRail .officer-card[data-index='0'] .officer-name-link").click();
  const dialog = page.locator("#profileDialog");
  await expect(dialog).toBeVisible();
  const result = await page.evaluate(() => {
    const toggle = document.querySelector<HTMLButtonElement>("#dialogMetricToggle")!;
    const panel = document.querySelector<HTMLElement>("#profileDialog .dialog-panel")!;
    const request = window.requestAnimationFrame;
    const cancel = window.cancelAnimationFrame;
    const scroll = panel.scrollTo;
    const queued: FrameRequestCallback[] = [];
    const cancelled: number[] = [];
    let scrolls = 0;
    window.requestAnimationFrame = (callback) => {
      queued.push(callback);
      return 999999;
    };
    window.cancelAnimationFrame = (id) => {
      cancelled.push(id);
    };
    panel.scrollTo = () => {
      scrolls++;
    };
    try {
      toggle.click();
      const expanded = toggle.getAttribute("aria-expanded");
      toggle.click();
      // Invoke even a cancelled callback: a stale open-state guard must also refuse it.
      queued.forEach((callback) => callback(performance.now()));
      return {
        expanded,
        collapsed: toggle.getAttribute("aria-expanded"),
        queued: queued.length,
        cancelled,
        scrolls,
      };
    } finally {
      window.requestAnimationFrame = request;
      window.cancelAnimationFrame = cancel;
      panel.scrollTo = scroll;
    }
  });
  expect(result.expanded).toBe("true");
  expect(result.collapsed).toBe("false");
  expect(result.queued).toBe(1);
  expect(result.cancelled).toContain(999999);
  expect(result.scrolls).toBe(0);
});
