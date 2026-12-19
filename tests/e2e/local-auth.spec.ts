import { expect, test } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

test.use({
  trace: "off",
  screenshot: "off",
  video: "off",
  extraHTTPHeaders: { "x-fte-auth-enforce": "true" },
});

test("anonymous requests cannot open any admin page", async ({ page }) => {
  for (const path of [
    "/admin",
    "/admin/finances",
    "/admin/projects",
    "/admin/officers",
    "/admin/records",
    "/admin/messages",
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator(".admin-shell")).toHaveCount(0);
  }
});

test("a tampered session cannot open admin", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "fte-local-admin", value: "invalid.token", url: baseURL! }]);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator(".admin-shell")).toHaveCount(0);
});

test("disposable local credentials open admin and sign out", async ({ page, context }) => {
  expect(await adminLogin(page)).toBe(true);
  await expect(page).toHaveURL(/\/admin$/);
  const cookie = (await context.cookies()).find((item) => item.name === "fte-local-admin");
  expect(Boolean(cookie?.httpOnly && cookie.sameSite === "Strict")).toBe(true);
  await page.locator(".admin-account-button").click();
  await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/admin/messages");
  await expect(page).toHaveURL(/\/$/);
});
