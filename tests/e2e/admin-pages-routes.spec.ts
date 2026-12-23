import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const routes = [
  "/admin",
  "/admin/projects",
  "/admin/projects/project-basa/edit",
  "/admin/officers",
  "/admin/finances",
  "/admin/records",
  "/admin/meetings",
  "/admin/messages",
  "/admin/roster",
  "/admin/settings",
] as const;

test("every admin route renders after sign-in without a runtime boundary error", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const helperUrl = pathToFileURL(resolve(process.cwd(), "tests/e2e/helpers/admin-login.mjs")).href;
  const { adminLogin } = (await import(helperUrl)) as unknown as {
    adminLogin: (page: Page) => Promise<boolean>;
  };

  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  expect(await adminLogin(page)).toBe(true);
  await expect(page).toHaveURL(/\/admin(?:\/|$)/);

  for (const route of routes) {
    const response = await page.goto(route, { waitUntil: "domcontentloaded" });
    expect(response?.status(), `${route} HTTP status`).toBe(200);
    await expect(page.locator("main")).toBeVisible();
    await expect(page.getByText("Council access could not load.")).toHaveCount(0);
    expect(errors, `${route} browser errors`).toEqual([]);
  }

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/admin/meetings");
    const widths = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
    }));
    expect(widths.document, `meetings must fit the ${width}px viewport`).toBeLessThanOrEqual(
      widths.viewport,
    );
  }
});
