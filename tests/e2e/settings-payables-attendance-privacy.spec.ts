import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { DEFAULT_ATTENDANCE_PRIVACY_NOTICE } from "@/domain/event-attendance-privacy";
import { adminLogin } from "./helpers/admin-login.mjs";
import { saveAttendanceFixture } from "./helpers/attendance-fixtures";

async function saveSettings(page: Page) {
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.locator(".admin-kit-toast").getByText("Saved in test mode")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save changes", exact: true })).toHaveCount(0);
}

test("Settings payable categories control new choices and preserve an archived saved value", async ({
  page,
}) => {
  test.setTimeout(90_000);
  expect(await adminLogin(page)).toBe(true);
  await page.goto("/admin/settings?tab=lists");
  const categories = page.getByRole("region", { name: "Payable categories" });
  await expect(page.locator("#lists h3")).toHaveText([
    "Finance categories",
    "Document types",
    "Meeting types",
    "Payable categories",
  ]);
  const token = randomUUID().slice(0, 8);
  const category = `Workshop dues ${token}`;
  await categories.getByLabel("New payable category name").fill(category);
  await categories.getByRole("button", { name: "Add payable category" }).click();
  await saveSettings(page);

  await page.goto("/admin/payments/new");
  const select = page.getByRole("combobox", { name: "Category" });
  await select.selectOption(category);
  await page.getByLabel(/^Title/).fill(category);
  await page.getByLabel(/^Payment web address/).fill(`workshop-dues-${token}`);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("h1")).toHaveText(category);
  const payablePath = new URL(page.url()).pathname;

  await page.goto("/admin/settings?tab=lists");
  const row = categories
    .locator("li")
    .filter({ hasText: "1 record" })
    .filter({
      has: page.getByRole("button", { name: `Archive ${category}`, exact: true }),
    });
  await row.getByRole("button", { name: `Archive ${category}`, exact: true }).click();
  await saveSettings(page);
  await page.goto("/admin/payments/new");
  await expect(select.locator(`option[value="${category}"]`)).toHaveCount(0);

  await page.goto(`${payablePath}/edit`);
  await expect(select).toHaveValue(category);
  await expect(select.locator("option:checked")).toHaveText(`${category} (not in list)`);
  await page.getByLabel("Description", { exact: true }).fill("Archived category preserved");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(payablePath);
  await page.goto(`${payablePath}/edit`);
  await expect(select).toHaveValue(category);
});

test("a saved Settings notice prefills new events and leaves the saved event snapshot intact", async ({
  page,
}) => {
  test.setTimeout(90_000);
  expect(await adminLogin(page)).toBe(true);
  await page.goto("/admin/event-attendance");
  const newEvent = page.getByRole("button", { name: "New attendance event", exact: true });
  const version = page.getByLabel("Notice version", { exact: true });
  const controller = page.getByLabel("Data controller", { exact: true });
  await newEvent.click();
  await expect(version).toHaveValue(DEFAULT_ATTENDANCE_PRIVACY_NOTICE.version);
  await expect(controller).toHaveValue(DEFAULT_ATTENDANCE_PRIVACY_NOTICE.controller);
  const title = `Synthetic privacy event ${randomUUID().slice(0, 8)}`;
  await page.getByRole("textbox", { name: "Title", exact: true }).fill(title);
  const response = await saveAttendanceFixture(
    page,
    page.getByRole("button", { name: "Save event", exact: true }),
  );
  expect(response.ok()).toBe(true);
  expect((await response.json()).event.privacyNotice).toEqual(DEFAULT_ATTENDANCE_PRIVACY_NOTICE);
  await expect(page.getByRole("button", { name: "Edit event", exact: true })).toBeVisible();

  await page.goto("/admin/settings?tab=attendance-privacy");
  await expect(version).toHaveValue(DEFAULT_ATTENDANCE_PRIVACY_NOTICE.version);
  await controller.fill("Line one\nLine two");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(controller).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#settings-save-errors")).toContainText("without control characters");
  const customizedController = "FTE SSC synthetic attendance desk";
  const contact = page.getByLabel("Privacy contact and rights/withdrawal desk", { exact: true });
  try {
    await controller.fill(customizedController);
    await version.fill("2026.2");
    await contact.fill("");
    await saveSettings(page);
    await page.reload();
    await expect(controller).toHaveValue(customizedController);
    await expect(version).toHaveValue("2026.2");

    await page.goto("/admin/event-attendance");
    await page.getByRole("button", { name: title, exact: true }).click();
    await page.getByRole("button", { name: "Edit event", exact: true }).click();
    await expect(controller).toHaveValue(DEFAULT_ATTENDANCE_PRIVACY_NOTICE.controller);
    await expect(version).toHaveValue(DEFAULT_ATTENDANCE_PRIVACY_NOTICE.version);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByRole("link", { name: /All attendance events/ }).click();
    await newEvent.click();
    await expect(controller).toHaveValue(customizedController);
    await expect(version).toHaveValue("2026.2");
    await expect(contact).toHaveValue("");
    await page
      .getByRole("textbox", { name: "Title", exact: true })
      .fill(`${title} with partial notice`);
    await page.getByLabel("Event status", { exact: true }).selectOption("open");
    const opened = await saveAttendanceFixture(
      page,
      page.getByRole("button", { name: "Save event", exact: true }),
    );
    expect(opened.ok()).toBe(true);
    const { event } = await opened.json();
    expect(event.privacyNotice).not.toHaveProperty("contact");
    await page.goto(`/attend/${event.code}`);
    const shown = page.getByRole("region", { name: "Attendance privacy notice" });
    await expect(shown).toContainText(customizedController);
    await expect(shown.locator("details")).toHaveJSProperty("open", false);
    await shown.getByText("Read the full privacy notice").click();
    await expect(shown.getByText("Version", { exact: true })).toBeVisible();
    await expect(shown.getByText("2026.2", { exact: true })).toBeVisible();
    await expect(shown.getByText("Your rights and contact", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Register and get my pass" })).toBeEnabled();
  } finally {
    await page.goto("/admin/settings?tab=attendance-privacy");
    await controller.fill(DEFAULT_ATTENDANCE_PRIVACY_NOTICE.controller ?? "");
    await version.fill(DEFAULT_ATTENDANCE_PRIVACY_NOTICE.version ?? "");
    await contact.fill(DEFAULT_ATTENDANCE_PRIVACY_NOTICE.contact ?? "");
    await saveSettings(page);
  }
});
