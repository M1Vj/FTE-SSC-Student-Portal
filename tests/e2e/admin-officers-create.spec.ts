import { expect, test } from "@playwright/test";

test("valid Add saves exactly once, survives reload and retires its owned fixture", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const helper = await import(new URL("./helpers/admin-login.mjs", import.meta.url).href);
  try {
    expect(await helper.adminLogin(page, "http://localhost:3002")).toBe(true);
  } catch {
    for (const selector of ['input[autocomplete="username"]', 'input[type="password"]']) {
      const field = page.locator(selector);
      if (await field.count()) await field.fill("");
    }
    throw new Error("Sandbox login blocked before create verification.");
  }
  const name = `zz-OFF-create-${info.project.name}-${Date.now()}`;
  let id: string | null = null;
  let posts = 0;
  await page.goto("/admin/officers");
  await page.getByRole("button", { name: "Add officer", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("#officer-name").fill(name);
  await dialog.locator("#officer-position").fill("Member");
  await dialog.locator("#officer-committee").selectOption("__new__");
  await dialog.locator("#officer-new-committee").fill("OFF create verification");
  await dialog.locator("#officer-email").fill("off-create@example.invalid");
  await dialog.locator("#officer-office-hours").fill("Thu 1–3 PM");
  await page.route("**/admin/officers*", async (route) => {
    if (route.request().method() === "POST") posts++;
    await route.continue();
  });
  try {
    await page.evaluate(() => {
      const form = document.querySelector<HTMLFormElement>("#officer-editor-form");
      form?.requestSubmit();
      form?.requestSubmit();
    });
    await expect(dialog).toHaveCount(0);
    expect(posts).toBe(1);
    await page.unroute("**/admin/officers*");
    await page.getByLabel("Search officers").fill(name);
    const link = page.getByRole("link", { name: "Open " + name, exact: true });
    await expect(link).toBeVisible();
    id = new URL((await link.getAttribute("href"))!, "http://localhost:3002").searchParams.get(
      "id",
    );
    await page.reload();
    await expect(link).toBeVisible();
    await link.click();
    await expect(dialog).toHaveAccessibleName(name);
    await expect(dialog.locator('a[href="mailto:off-create@example.invalid"]')).toBeVisible();
    await expect(dialog).toContainText("Thu 1–3 PM");
  } finally {
    await page.unroute("**/admin/officers*");
    if (id) {
      await page.goto("/admin/officers?id=" + encodeURIComponent(id));
      await dialog.getByRole("button", { name: "Mark as former officer", exact: true }).click();
      await dialog
        .getByRole("textbox", { name: /^Reason/ })
        .fill("OFF-owned create verification finished.");
      await dialog.getByRole("button", { name: "Mark as former officer", exact: true }).click();
      await expect(dialog.getByRole("button", { name: "Undo", exact: true })).toBeVisible();
      await page.goto("/admin/officers?q=" + encodeURIComponent(name));
      await expect(page.getByRole("link", { name: "Open " + name, exact: true })).toHaveCount(0);
    }
  }
});
