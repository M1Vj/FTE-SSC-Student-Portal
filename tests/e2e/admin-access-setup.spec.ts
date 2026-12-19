import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { adminLogin } from "./helpers/admin-login.mjs";

test("Scenario: an officer invited for Event attendance receives Dashboard and no other sections", async ({
  page,
}) => {
  await adminLogin(page);
  const email = `scanner-${randomUUID()}@example.invalid`;
  await page.goto("/admin/settings?tab=accounts");
  const invitation = page.getByRole("region", { name: "Invite an officer account" });
  const dashboard = invitation.getByRole("checkbox", { name: "Dashboard (always included)" });
  await expect(dashboard).toBeChecked();
  await expect(dashboard).toBeDisabled();
  await expect(invitation.getByRole("checkbox", { name: "Clearance", exact: true })).toBeEnabled();
  await invitation.getByRole("textbox", { name: "Officer email" }).fill(email);
  await invitation.getByRole("checkbox", { name: "Event attendance", exact: true }).check();
  await invitation.getByRole("checkbox", { name: /I confirm this invitation/ }).check();
  await invitation.getByRole("button", { name: "Create invitation", exact: true }).click();
  await expect(page.getByText(/Setup link created\./)).toBeVisible();
  await page.reload();
  const account = page.getByRole("region", { name: email, exact: true });
  await expect(account).toContainText("Invited");
  const saved = account.getByRole("group", { name: "Sections", exact: true });
  const sections = saved.locator('input[type="checkbox"]:checked');
  await expect(sections).toHaveCount(2);
  expect(
    await sections.evaluateAll((inputs) =>
      inputs.map((input) => (input as HTMLInputElement).value),
    ),
  ).toEqual(["dashboard", "event-attendance"]);
});

test("expired setup links explain the next step with one h1 and no overflow", async ({ page }) => {
  await page.goto("/access/setup?token=bad");
  const expiredMessage = page.getByText(
    "This link has expired. Ask a council admin for a new one.",
  );
  for (const size of [
    { width: 320, height: 800 },
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(size);
    // Recheck the intended page if a navigation interrupts the layout measurement.
    await expect(async () => {
      await expect(expiredMessage).toBeVisible();
      await expect(page.locator("h1")).toHaveCount(1);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
    }).toPass({ timeout: 5000 });
  }
});
