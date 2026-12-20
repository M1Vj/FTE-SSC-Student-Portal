import { expect, test } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

test("admin can recover from a payment collection search with no matches", async ({ page }) => {
  await adminLogin(page);
  await page.goto("/admin/payments");
  const search = page.getByRole("searchbox", { name: "Search payables" });
  const status = page.getByLabel("Payable status");
  await expect(page.getByRole("link", { name: /^Open / }).first()).toBeVisible();
  const announcement = page.getByRole("status", { name: "Payables search status" });
  await expect(announcement).toHaveText(/\d+ collections? found\./);
  const mounted = await announcement.elementHandle();

  await status.selectOption({ index: 1 });
  await search.fill("no-fte-fixture-matches-this-string");
  const result = page.getByRole("region", { name: "Council payables results" });
  await expect(result.getByRole("heading", { name: "No matching collections" })).toBeVisible();
  await expect(announcement).toHaveText("No matching collections.");
  expect(await announcement.evaluate((element, previous) => element === previous, mounted)).toBe(
    true,
  );
  await expect(result.getByRole("status")).toHaveCount(0);
  await expect(result.getByRole("link", { name: "Create your first payable" })).toHaveCount(0);
  await result.getByRole("button", { name: "Clear filters" }).press("Enter");

  await expect(search).toHaveValue("");
  await expect(status).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(announcement).toHaveText(/\d+ collections? found\./);
  await expect(page.getByRole("link", { name: /^Open / }).first()).toBeVisible();
});

test("admin first-use empty Payables list opens New payable from keyboard without saving", async ({
  page,
}) => {
  await adminLogin(page);
  const initial = (await (await page.request.get("/api/admin/payments")).json()) as {
    payables?: unknown[];
  };
  if (process.env.FTE_E2E_EMPTY_PAYABLES === "1") {
    expect(initial.payables).toHaveLength(0);
  } else {
    test.skip(
      (initial.payables?.length ?? 0) > 0,
      "Requires a disposable empty-payables sandbox (0 seeded payables).",
    );
  }

  const writeRequests: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname.startsWith("/api/admin/payments")
    ) {
      writeRequests.push(request.url());
    }
  });

  await page.goto("/admin/payments");
  await expect(page.getByRole("link", { name: /^Open / })).toHaveCount(0);
  const announcement = page.getByRole("status", { name: "Payables search status" });
  await expect(announcement).toHaveText("No collections yet.");
  const result = page.getByRole("region", { name: "Council payables results" });
  await expect(result.getByRole("heading", { name: "No collections yet" })).toBeVisible();
  await expect(result.getByRole("button", { name: "Clear filters" })).toHaveCount(0);

  const createFirst = result.getByRole("link", { name: "Create your first payable" });
  await expect(createFirst).toHaveAttribute("href", "/admin/payments/new");

  // Reach "Create your first payable" with Tab from the toolbar, then press Enter.
  await page.getByRole("link", { name: "New payable", exact: true }).focus();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    if (await createFirst.evaluate((element) => element === document.activeElement)) break;
  }
  await expect(createFirst).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/admin\/payments\/new$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(writeRequests).toEqual([]);
});
