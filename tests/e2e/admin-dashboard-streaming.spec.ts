import { expect, test } from "@playwright/test";
import { prepareAdmin } from "./helpers/admin";
import { adminLogin } from "./helpers/admin-login.mjs";

test("dashboard history restores one visible grid on a throttled CPU", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  test.setTimeout(120_000);
  await prepareAdmin(page);
  expect(await adminLogin(page, "http://localhost:3002")).toBe(true);
  await page.locator(".dash-grid").waitFor();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  await page.addInitScript(() => {
    const samples: { path: string; total: number; visible: number; hiddenParents: string[] }[] = [];
    const sample = () => {
      const nodes = [...document.querySelectorAll<HTMLElement>(".dash-grid")];
      samples.push({
        path: location.pathname,
        total: nodes.length,
        visible: nodes.filter((node) => node.getClientRects().length > 0).length,
        hiddenParents: nodes.map((node) => {
          for (let parent: HTMLElement | null = node; parent; parent = parent.parentElement) {
            if (parent.hidden || getComputedStyle(parent).display === "none")
              return `${parent.tagName}.${parent.className}`;
          }
          return "visible";
        }),
      });
    };
    const observer = new MutationObserver(sample);
    observer.observe(document, { childList: true, subtree: true });
    const timer = setInterval(sample, 50);
    Object.assign(window, {
      __dashboardSamples: samples,
      __stopDashboardSampling: () => {
        sample();
        clearInterval(timer);
        observer.disconnect();
      },
    });
  });
  await page.goto("/admin", { waitUntil: "commit" });
  await page.locator(".dash-grid").waitFor();
  for (let i = 0; i < 6; i++) {
    await page.locator('.admin-sidebar a[href="/admin/settings"]').click();
    await page.waitForURL("**/admin/settings");
    await page.goBack();
    await page.waitForURL("**/admin");
    await expect(page.locator(".dash-grid")).toHaveCount(1);
    await expect(page.locator(".dash-grid")).toBeVisible();
    await page.goForward();
    await page.waitForURL("**/admin/settings");
    await page.goBack();
    await page.waitForURL("**/admin");
    await expect(page.locator(".dash-grid")).toHaveCount(1);
    await expect(page.locator(".dash-grid")).toBeVisible();
  }
  const samples = await page.evaluate(() => {
    const state = window as unknown as {
      __dashboardSamples: {
        path: string;
        total: number;
        visible: number;
        hiddenParents: string[];
      }[];
      __stopDashboardSampling: () => void;
    };
    state.__stopDashboardSampling();
    return state.__dashboardSamples;
  });
  await test.info().attach("dashboard-dom-samples", {
    body: JSON.stringify(samples),
    contentType: "application/json",
  });
  expect(samples.length).toBeGreaterThan(20);
  console.log(
    "dashboard DOM samples",
    JSON.stringify({
      samples: samples.length,
      maxTotal: Math.max(...samples.map((sample) => sample.total)),
      maxVisible: Math.max(...samples.map((sample) => sample.visible)),
    }),
  );
  expect(samples.every((sample) => sample.total <= 1)).toBe(true);
  expect(samples.every((sample) => sample.visible <= 1)).toBe(true);
  await cdp.detach();
});
