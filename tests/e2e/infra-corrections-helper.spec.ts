import { expect, test, type Page } from "@playwright/test";
import { withCorrections } from "./helpers/corrections.mjs";

test.use({ trace: "off", screenshot: "off", video: "off" });
test.describe.configure({ retries: 0 });

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3002";
const settingsUrl = `${baseURL}/admin/settings`;
const control = (page: Page) => page.locator('[data-testid="infra-corrections-test-control"]');

test("withCorrections enables the setting for its callback and restores the prior value", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const helperUrl = new URL("./helpers/admin-login.mjs", import.meta.url);
  const helper = (await import(helperUrl.href)) as {
    adminLogin: (page: Page, base: string) => Promise<boolean>;
  };
  expect(await helper.adminLogin(page, baseURL)).toBe(true);

  await page.goto(settingsUrl);
  const prior = await control(page).getAttribute("data-allow-corrections");
  expect(prior === "true" || prior === "false").toBe(true);
  await page.goto(`${baseURL}/admin`);

  await withCorrections(page, async () => {
    await page.goto(settingsUrl);
    await expect(control(page)).toHaveAttribute("data-allow-corrections", "true");
  });

  await page.goto(settingsUrl);
  await expect(control(page)).toHaveAttribute("data-allow-corrections", prior!);
});
