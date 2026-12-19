import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { adminLogin, sandboxOrigin } from "./helpers/admin-login.mjs";

// Never retain the sandbox setup link or password in test artifacts.
test.use({ trace: "off", screenshot: "off", video: "off" });

test("only shows the signed-in officer's allowed sections at high zoom", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  expect(await adminLogin(page)).toBe(true);
  await page.goto("/admin/settings?tab=accounts");

  const invitation = page.getByRole("region", { name: "Invite an officer account" });
  await invitation
    .getByRole("textbox", { name: "Officer email" })
    .fill(`menu-scanner-${randomUUID()}@example.invalid`);
  await invitation.getByRole("checkbox", { name: "Event attendance", exact: true }).check();
  await invitation.getByRole("checkbox", { name: /I confirm this invitation/ }).check();
  await invitation.getByRole("button", { name: "Create invitation", exact: true }).click();
  const setupField = page.getByRole("textbox", { name: "Setup link", exact: true });
  await expect(setupField).toBeVisible();
  const setupValue = await setupField.inputValue();
  if (!URL.canParse(setupValue)) throw new Error("The sandbox did not return a setup URL.");
  const setup = new URL(setupValue);
  expect(setup.origin).toBe(sandboxOrigin);
  expect(setup.pathname).toBe("/access/setup");

  const officerContext = await browser.newContext({
    viewport: { width: 393, height: 852 },
    extraHTTPHeaders: { "x-fte-auth-enforce": "true" },
  });
  try {
    const officer = await officerContext.newPage();
    try {
      await officer.goto(setup.href);
    } catch {
      throw new Error("Could not open the fictional officer’s setup page.");
    }
    const password = `Fixture-${randomUUID()}!`;
    await officer.getByLabel("New password", { exact: true }).fill(password);
    await officer.getByLabel("Confirm password", { exact: true }).fill(password);
    await officer.getByRole("button", { name: "Set password", exact: true }).click();
    await expect(officer).toHaveURL(`${sandboxOrigin}/admin`);
    await officer.locator("html").evaluate((root) => {
      root.style.zoom = "2";
    });

    const menu = officer.locator(".admin-topbar").getByRole("button", {
      name: "Menu",
      exact: true,
    });
    const sheet = officer.getByRole("dialog", { name: "More", exact: true });
    await menu.press("Enter");
    await expect(sheet).toBeVisible();
    const allowedLinks = sheet.locator('a[href^="/admin"]');
    await expect(allowedLinks).toHaveCount(2);
    expect(
      await allowedLinks.evaluateAll((links) => links.map((link) => link.getAttribute("href"))),
    ).toEqual(["/admin", "/admin/event-attendance"]);
    await expect(sheet.getByRole("link", { name: "Dashboard" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await officer.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(menu).toBeFocused();

    await menu.press("Enter");
    await sheet.getByRole("link", { name: "Event attendance", exact: true }).click();
    await expect(officer).toHaveURL(`${sandboxOrigin}/admin/event-attendance`);
    await expect(sheet).toBeHidden();
    await menu.press("Enter");
    await expect(sheet.getByRole("link", { name: "Event attendance" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await sheet.getByRole("link", { name: "Dashboard", exact: true }).click();
    await expect(officer).toHaveURL(`${sandboxOrigin}/admin`);
    await expect(sheet).toBeHidden();
  } finally {
    await officerContext.close();
  }
});
