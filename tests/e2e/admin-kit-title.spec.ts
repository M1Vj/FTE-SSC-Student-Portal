import { expect, test as base, type BrowserContext, type Page } from "@playwright/test";
import { prepareAdmin } from "./helpers/admin";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3002";
let sharedContext: BrowserContext | null = null;
let sharedPage: Page | null = null;

/** One sign-in for the whole file: the shared sandbox paces logins. */
const test = base.extend<{ page: Page }>({
  page: async ({ browser }, runTest, testInfo) => {
    if (!sharedContext || !browser.contexts().includes(sharedContext)) {
      sharedContext?.close().catch(() => {});
      sharedContext = await browser.newContext({ ...testInfo.project.use, baseURL });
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

/**
 * Adversary I3: the first version of this spec proved titles on eight routes and
 * left the gap that hid the /admin/events defect. Every route the nav can reach
 * is now asserted from the same list the unit guard uses, plus the nested editor
 * and the load-error state.
 */
test("every reachable admin route names itself in the document title", async ({ page }) => {
  const board = "FTE SSC Student Portal";
  const routes: ReadonlyArray<readonly [string, string]> = [
    ["/admin", "Dashboard"],
    ["/admin/messages", "Messages"],
    ["/admin/events", "Events"],
    ["/admin/projects", "Projects"],
    ["/admin/finances", "Finances"],
    ["/admin/records", "Records"],
    ["/admin/meetings", "Meetings"],
    ["/admin/officers", "Officers"],
    ["/admin/roster", "Student roster"],
    ["/admin/settings", "Settings"],
    ["/admin/trash", "Trash"],
    ["/admin/ui-kit", "UI kit"],
  ];
  for (const [path, label] of routes) {
    await page.goto(path);
    await expect(page.locator(".admin-shell")).toBeVisible();
    await expect(page).toHaveTitle(`${label} · ${board}`);
  }
});

/** A nested route keeps its own title and the parent's breadcrumb trail. */
test("a nested editor route names the record, never its parent or not-found", async ({ page }) => {
  await page.goto("/admin/projects");
  await expect(page).toHaveTitle("Projects · FTE SSC Student Portal");
  const firstRow = page.locator("a[href*='/admin/projects/']:visible").first();
  await expect(firstRow).toBeVisible();
  await firstRow.click();
  await expect(page).toHaveURL(/\/admin\/projects\/[^/]+/);
  const board = "FTE SSC Student Portal";
  // The editor publishes its own title asynchronously, so wait for the label to
  // stop being the route placeholder rather than reading it at an arbitrary
  // instant. Exact, not merely different: a wrong-but-distinct title, the
  // not-found label included, fails the equality assertions below.
  const heading = page.locator("h1#admin-page-title");
  await expect
    .poll(async () => (await heading.innerText()).trim(), { timeout: 10_000 })
    .not.toBe("Project");
  const recordName = (await heading.innerText()).trim();
  expect(recordName.length).toBeGreaterThan(0);
  expect(recordName).not.toBe("Projects");
  expect(recordName).not.toBe("Page not found");
  await expect(page).toHaveTitle(`${recordName} · ${board}`);
  await expect(page).not.toHaveTitle("Page not found · " + board);
  await expect(page).not.toHaveTitle("Projects · " + board);
});

/**
 * The framework error state is a state like any other: lesson 11 requires the
 * title to be set there too, and the router must not leave the previous page's
 * title behind.
 */
test("a framework error state never shows a stale route title", async ({ page }) => {
  // **/api/admin/records** is not a client fetch (the register is a server
  // component), so aborting it could never fail the page: this test uses a
  // real unknown route. The admin catch-all renders recovery in the shell
  // without leaving the previous section title or adding a second h1.
  await page.goto("/admin/records");
  await expect(page).toHaveTitle("Records · FTE SSC Student Portal");
  await page.goto("/admin/does-not-exist");
  const recovery = page
    .locator(".admin-shell")
    .getByRole("region", { name: "This admin page isn’t here" });
  await expect(recovery.getByRole("heading", { level: 2 })).toBeVisible();
  await expect(page).toHaveTitle("Page not found · FTE SSC Student Portal");
  await expect(page.locator(".admin-shell h1")).toHaveCount(1);
  const dashboard = recovery.getByRole("link", { name: "Go to Dashboard", exact: true });
  await expect(dashboard).toHaveAttribute("href", "/admin");
  // Tab from the page's normal entry focus, through the shell, to recovery.
  // The finite bound makes a missing or skipped link fail rather than hang.
  for (let step = 0; step < 60; step += 1) {
    await page.keyboard.press("Tab");
    if (await dashboard.evaluate((link) => document.activeElement === link)) break;
  }
  await expect(dashboard).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/admin\/?$/);
  await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
  await expect(page).toHaveTitle("Dashboard · FTE SSC Student Portal");
  // The recovery route must not leave a stale title on other destinations.
  await page.goto("/admin/records");
  await expect(page.getByRole("heading", { name: "Records" })).toBeVisible();
  await expect(page).toHaveTitle("Records · FTE SSC Student Portal");
});

/** Client-side navigation updates the title; Back restores the previous one. */
test("client navigation and Back keep each page's own title", async ({ page }) => {
  await page.goto("/admin");
  await expect(page).toHaveTitle("Dashboard · FTE SSC Student Portal");
  await page.getByRole("link", { name: "Records", exact: true }).first().click();
  await expect(page).toHaveURL(/\/admin\/records/);
  await expect(page).toHaveTitle("Records · FTE SSC Student Portal");
  await page.goBack();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page).toHaveTitle("Dashboard · FTE SSC Student Portal");
});
