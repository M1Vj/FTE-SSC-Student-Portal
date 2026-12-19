import { expect, test as base, type BrowserContext, type Page } from "@playwright/test";
import { prepareAdmin } from "./helpers/admin";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3002";
let sharedContext: BrowserContext | null = null;
let sharedPage: Page | null = null;

const test = base.extend<{ page: Page }>({
  page: async ({ browser }, runTest) => {
    if (!sharedContext || !browser.contexts().includes(sharedContext)) {
      await sharedContext?.close().catch(() => {});
      sharedContext = await browser.newContext({ baseURL });
      sharedPage = await sharedContext.newPage();
      await prepareAdmin(sharedPage);
      const helperUrl = new URL("./helpers/admin-login.mjs", import.meta.url);
      const helper = (await import(helperUrl.href)) as {
        adminLogin: (page: Page, base: string) => Promise<boolean>;
      };
      expect(await helper.adminLogin(sharedPage, baseURL)).toBe(true);
      await expect(sharedPage.locator(".admin-shell")).toBeVisible();
    }
    if (!sharedPage) throw new Error("The sandbox page did not initialize");
    await runTest(sharedPage);
  },
});

test.afterAll(async () => {
  await sharedContext?.close();
  sharedContext = null;
  sharedPage = null;
});

test("probe dark contrast nodes", async ({ page }) => {
  const { AxeBuilder } = (await import(
    "@axe-core/playwright"
  )) as typeof import("@axe-core/playwright");
  await page.evaluate(() => window.localStorage.setItem("fte-ssc-theme", "dark"));
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/admin/records");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Add record", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add record" });
  await expect(dialog).toBeVisible();
  const dialogResults = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .include("dialog[open]")
    .analyze();
  console.log(
    "DIALOG",
    JSON.stringify(
      dialogResults.violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .map((v) => ({
          id: v.id,
          nodes: v.nodes
            .slice(0, 6)
            .map((n) => ({ target: n.target, summary: n.failureSummary?.slice(0, 400) })),
        })),
      null,
      1,
    ),
  );
  await page.keyboard.press("Escape");
  await page.goto("/admin/does-not-exist");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const recovery = page
    .locator(".admin-shell")
    .getByRole("region", { name: "This admin page isn’t here" });
  await expect(recovery.getByRole("heading", { level: 2 })).toBeVisible();
  await expect(recovery.getByRole("link", { name: "Go to Dashboard" })).toBeVisible();
  // Keep whole-page shell and document diagnostics alongside the panel gate.
  const documentResults = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  console.log(
    "ERRORPAGE",
    JSON.stringify(
      documentResults.violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .map((v) => ({
          id: v.id,
          nodes: v.nodes
            .slice(0, 6)
            .map((n) => ({ target: n.target, summary: n.failureSummary?.slice(0, 400) })),
        })),
      null,
      1,
    ),
  );
  const recoveryResults = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .include(".admin-shell .admin-error-state")
    .analyze();
  expect(
    recoveryResults.violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary })),
      })),
    "authenticated admin recovery panel in dark theme",
  ).toEqual([]);
});
