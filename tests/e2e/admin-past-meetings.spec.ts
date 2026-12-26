import { expect, test, type Page } from "@playwright/test";

async function openRecorder(page: Page) {
  await page.addInitScript(() => localStorage.setItem("fte-admin-meetings-view", "list"));
  const helper = (await import(new URL("./helpers/admin-login.mjs", import.meta.url).href)) as {
    adminLogin: (page: Page, base?: string) => Promise<boolean>;
  };
  expect(await helper.adminLogin(page, "http://localhost:3002")).toBe(true);
  await page.goto("/admin/meetings?when=upcoming&q=does-not-match&type=Special");
  await expect(page.locator(".meetings-view[data-ready='true']")).toBeVisible();
  expect(await page.pageErrors()).toEqual([]);
  const direct = page.getByRole("button", { name: "Record past meeting", exact: true });
  await expect(direct).toBeVisible();
  await expect(page.getByRole("button", { name: "More actions", exact: true })).toHaveCount(0);
  await direct.click();
  return page.getByRole("dialog", { name: "Record past meeting", exact: true });
}

for (const width of [1280, 390]) {
  test(`records a previous meeting with unknown hours at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const dialog = await openRecorder(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Start time", { exact: true })).toHaveValue("");
    await expect(dialog.getByLabel("End time", { exact: true })).toHaveValue("");
    const date = dialog.locator("#meeting-date");
    const today = await date.getAttribute("max");
    expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const previous = new Date(`${today}T12:00:00Z`);
    previous.setUTCDate(previous.getUTCDate() - 1);
    const pastDate = previous.toISOString().slice(0, 10);
    const title = `Historical session ${width} ${Date.now()}`;
    await dialog.locator("#meeting-title").fill(title);
    await date.fill(pastDate);
    await dialog.getByRole("button", { name: "Record past meeting", exact: true }).click();
    await expect(page).toHaveURL(/when=all/);
    await expect(page).toHaveURL(new RegExp(`date=${pastDate}`));
    await expect(page).not.toHaveURL(/does-not-match|type=Special/);
    await expect(page.getByRole("dialog", { name: title, exact: true })).toBeVisible();
    await expect(page.getByRole("dialog", { name: title, exact: true })).toContainText(
      /Past meetings are locked|Details stay locked/,
    );
  });
}

test("past-meeting drafts survive cancel and refused saves without changing the selected filters", async ({
  page,
}) => {
  const dialog = await openRecorder(page);
  const today = (await dialog.locator("#meeting-date").getAttribute("max"))!;
  await dialog.locator("#meeting-title").fill("ab");
  await dialog.locator("#meeting-date").fill(today);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  const discard = page.getByRole("dialog", { name: "Discard meeting draft?", exact: true });
  await expect(discard).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(discard.getByRole("button", { name: "Keep editing", exact: true })).toBeFocused();
  await discard.getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(
    dialog.getByRole("heading", { name: "Record past meeting", exact: true }),
  ).toBeFocused();
  await expect(dialog.locator("#meeting-title")).toHaveValue("ab");
  await expect(dialog.locator("#meeting-date")).toHaveValue(today);

  // The browser accepts this nonempty title; the real action rejects its length.
  const refused = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === "/admin/meetings",
  );
  await dialog.getByRole("button", { name: "Record past meeting", exact: true }).click();
  await refused;
  await expect(dialog.locator(".admin-kit-error-summary")).toBeVisible();
  await expect(dialog.locator("#meeting-title")).toHaveAttribute("aria-invalid", "true");
  await expect(dialog.locator("#meeting-title")).toBeFocused();
  await expect(dialog.locator("#meeting-title")).toHaveValue("ab");
  await expect(dialog.locator("#meeting-date")).toHaveValue(today);
  await expect(dialog.locator("#meeting-startTime")).toHaveValue("");
  await expect(page).toHaveURL(/when=upcoming&q=does-not-match&type=Special/);
  await page.keyboard.press("Escape");
  await expect(discard).toBeVisible();
  await discard.getByRole("button", { name: "Discard draft", exact: true }).click();
  await expect(discard).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Record past meeting", exact: true }),
  ).toBeFocused();
});

test("same-day recording keeps Today status and normal scheduling keeps its time defaults", async ({
  page,
}) => {
  const dialog = await openRecorder(page);
  const today = (await dialog.locator("#meeting-date").getAttribute("max"))!;
  const title = `Same-day historical session ${Date.now()}`;
  await dialog.locator("#meeting-title").fill(title);
  await dialog.locator("#meeting-date").fill(today);
  await dialog.getByRole("button", { name: "Record past meeting", exact: true }).click();
  const saved = page.getByRole("dialog", { name: title, exact: true });
  await expect(saved).toBeVisible();
  const meeting = page
    .getByRole("row")
    .or(page.getByRole("listitem"))
    .filter({ has: page.getByText(title, { exact: true }) });
  await expect(meeting).toContainText("Today");
  await expect(saved).toContainText("Not recorded");
  await saved
    .locator(".adm-dialog__head")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await expect(saved).toBeHidden();
  await page.getByRole("button", { name: "Schedule meeting", exact: true }).click();
  const schedule = page.getByRole("dialog", { name: "Schedule meeting", exact: true });
  await expect(schedule.locator("#meeting-date")).toHaveAttribute("min", today);
  await expect(schedule.locator("#meeting-date")).not.toHaveAttribute("max");
  await expect(schedule.locator("#meeting-startTime")).toHaveValue("16:00");
  await expect(schedule.locator("#meeting-endTime")).toHaveValue("18:00");
  await schedule.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(schedule).toBeHidden();
});
