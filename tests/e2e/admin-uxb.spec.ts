import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { testTempPath } from "../fixtures/temporary-directory";

async function login(page: Page) {
  const helper = await import(new URL("./helpers/admin-login.mjs", import.meta.url).href);
  expect(await helper.adminLogin(page, "http://localhost:3002", { tours: false })).toBe(true);
}
function shiftDate(day: string, offset: number) {
  const date = new Date(`${day}T12:00:00`);
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
/** Mid-month day monthOffset months away (always in-month; future when offset > 0). */
function midMonth(day: string, monthOffset: number) {
  const date = new Date(`${day}T12:00:00`);
  date.setDate(1);
  date.setMonth(date.getMonth() + monthOffset);
  date.setDate(15);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-15`;
}
async function meetingToday(page: Page) {
  await page.getByRole("button", { name: "Schedule meeting", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Schedule meeting" });
  await expect(dialog).toBeVisible();
  const today = await dialog.getByRole("textbox", { name: "Date", exact: true }).inputValue();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();
  return today;
}

test("message edits stay local until Save; unchanged, discard, and combined save", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await login(page);
  const topic = `UXB save ${Date.now()}`;
  const response = await page.evaluate(async (topic) => {
    const result = await fetch("/api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "UXB fixture",
        email: "",
        topic,
        message: "UXB save-model fixture",
      }),
    });
    return result.status;
  }, topic);
  expect(response).toBe(201);
  await page.goto(`/admin/messages?q=${encodeURIComponent(topic)}`);
  await page.locator('a[href*="id="]:visible').first().click();
  const dialog = page.getByRole("dialog", { name: topic, exact: true });
  await expect(dialog).toBeVisible();
  const save = dialog.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeDisabled();
  const addNote = dialog.getByRole("button", { name: "Add note", exact: true });
  await expect(addNote).toBeDisabled();
  await expect(addNote).toHaveClass(/admin-kit-inline-add/);
  await expect(dialog.getByRole("button", { name: "Help", exact: true })).toHaveCount(0);
  let posts = 0;
  const count = (request: { method(): string; url(): string }) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/admin/messages")
      posts++;
  };
  page.on("request", count);
  await dialog.getByRole("radio", { name: "In review", exact: true }).click();
  await expect(save).toBeEnabled();
  expect(posts).toBe(0);
  await dialog.getByRole("radio", { name: "New", exact: true }).click();
  await expect(save).toBeDisabled();
  await dialog.getByLabel("Add an internal note").fill("a".repeat(800));
  await expect(dialog.locator(".admin-kit-field__counter")).toBeVisible();
  await dialog.getByLabel("Add an internal note").fill("Draft note");
  await expect(dialog.locator(".admin-kit-field__counter")).toBeHidden();
  await page.keyboard.press("Escape");
  const discard = page.getByRole("dialog", { name: "Discard changes?", exact: true });
  await expect(discard).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await discard.getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(dialog.getByLabel("Add an internal note")).toHaveValue("Draft note");
  await addNote.click();
  await expect(dialog.getByLabel("Add an internal note")).toHaveValue("");
  await expect(dialog.locator(".msg-notes")).toContainText("Draft note");
  expect(posts).toBe(0);
  await dialog.getByRole("radio", { name: "In review", exact: true }).click();
  const href = page.url();
  await save.click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".admin-kit-toast--success").last()).toContainText("Saved");
  expect(posts).toBe(2);
  page.off("request", count);
  await page.goto(href);
  await expect(dialog.getByRole("radio", { name: "In review", exact: true })).toBeChecked();
  await expect(dialog.locator(".msg-notes")).toContainText("Draft note");
  await expect(save).toBeDisabled();
});

test("meeting views default by width, persist, and share search", async ({ page }) => {
  await login(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/meetings");
  await expect(page.getByRole("button", { name: "Calendar", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("grid")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Sort/ })).toHaveCount(0);
  await expect(page.getByText(/\d+ meetings?/)).toHaveCount(0);
  await page.setViewportSize({ width: 767, height: 900 });
  await expect(page.getByRole("button", { name: "List", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.setViewportSize({ width: 768, height: 900 });
  await expect(page.getByRole("button", { name: "Calendar", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "List", exact: true }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "List", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Calendar", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(page.locator(".meetings-calendar--compact")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Selected day meetings", exact: true }),
  ).toBeVisible();
  await page.getByRole("searchbox", { name: "Search meetings" }).fill("zz-no-meeting-uxb");
  await page.waitForURL(/q=zz-no-meeting-uxb/);
  await expect(page.locator(".meetings-calendar-chip")).toHaveCount(0);
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Sort/ })).toBeVisible();
  await expect(page.getByText(/\d+ meetings?/).first()).toBeVisible();
  await expect(page.getByText("No meetings match these filters", { exact: true })).toBeVisible();
});

test("calendar future day prefill, past and out-of-month days inert, arrows and Enter", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Desktop calendar keyboard navigation requires the expanded grid");
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await page.goto("/admin/meetings");
  const today = await meetingToday(page);
  // Mid-month pins: the 15th of next month is always future and in-month, the
  // 15th of last month always past, so month-boundary runs stay deterministic.
  const futureDay = midMonth(today, 1);
  const focusDay = shiftDate(futureDay, -1);
  const pastDay = midMonth(today, -1);
  await page.goto(`/admin/meetings?date=${futureDay}&q=zz-no-meeting-uxb`);
  await expect(page.getByRole("grid")).toBeVisible();
  await page.goto("/admin/meetings?date=" + today);
  await expect(page.locator(`[role="gridcell"][data-date="${today}"]`)).toHaveAttribute(
    "data-today",
    "true",
  );
  await page.goto(`/admin/meetings?date=${futureDay}&q=zz-no-meeting-uxb`);
  await expect(page.getByRole("grid")).toBeVisible();
  const future = page.locator(
    `[role="gridcell"][data-date="${futureDay}"] .meetings-calendar-date`,
  );
  await future.click();
  let dialog = page.getByRole("dialog", { name: "Schedule meeting" });
  await expect(dialog.getByRole("textbox", { name: "Date", exact: true })).toHaveValue(futureDay);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();
  // Out-of-month days are muted and inert even when they lie in the future.
  const outside = page.locator('[role="gridcell"][data-outside="true"] .meetings-calendar-date');
  await expect(outside.first()).toHaveAttribute("aria-disabled", "true");
  await outside.last().click({ force: true });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto(`/admin/meetings?date=${pastDay}&q=zz-no-meeting-uxb`);
  await expect(page.getByRole("grid")).toBeVisible();
  await page.locator(`[role="gridcell"][data-date="${pastDay}"] .meetings-calendar-date`).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto(`/admin/meetings?date=${futureDay}&q=zz-no-meeting-uxb`);
  await expect(page.getByRole("grid")).toBeVisible();
  const dayButton = page.locator(
    `[role="gridcell"][data-date="${focusDay}"] .meetings-calendar-date`,
  );
  await dayButton.focus();
  await page.keyboard.press("ArrowRight");
  await expect(future).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const weekLater = page.locator(
    `[role="gridcell"][data-date="${shiftDate(futureDay, 7)}"] .meetings-calendar-date`,
  );
  await expect(weekLater).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(future).toBeFocused();
  await page.keyboard.press("Enter");
  dialog = page.getByRole("dialog", { name: "Schedule meeting" });
  await expect(dialog.getByRole("textbox", { name: "Date", exact: true })).toHaveValue(futureDay);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();
});

test("calendar chips, overflow popover, and compact selected-day list", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The comparison starts with desktop calendar chips");
  await page.setViewportSize({ width: 1440, height: 900 });
  test.setTimeout(180_000);
  await login(page);
  await page.goto("/admin/meetings");
  const today = await meetingToday(page);
  const day = shiftDate(today, 2),
    stamp = `UXB calendar ${Date.now()}`;
  for (let index = 0; index < 3; index++) {
    await page.getByRole("button", { name: "Schedule meeting", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Schedule meeting" });
    await dialog.getByRole("textbox", { name: "Title", exact: true }).fill(`${stamp} ${index}`);
    await dialog.getByRole("textbox", { name: "Date", exact: true }).fill(day);
    await dialog.getByRole("button", { name: "Schedule meeting", exact: true }).click();
    await expect(dialog).toBeHidden();
  }
  await page.getByRole("searchbox", { name: "Search meetings" }).fill(stamp);
  await page.waitForURL((url) => url.searchParams.get("q") === stamp);
  // Pin the created day's month so the day cell is in-month (clicking its
  // date selects it in compact mode instead of staying inert out-of-month).
  await page.goto(`/admin/meetings?q=${encodeURIComponent(stamp)}&date=${day}`);
  await page.getByRole("button", { name: "Calendar", exact: true }).click();
  const cell = page.locator(`[role="gridcell"][data-date="${day}"]`);
  await expect(cell.locator(".meetings-calendar-chip")).toHaveCount(2);
  await cell.getByRole("button", { name: "+1 more", exact: true }).click();
  const popover = page.locator(".adm-popover__panel");
  await expect(popover.locator(".meetings-calendar-chip")).toHaveCount(3);
  await popover.locator(".meetings-calendar-chip").last().click();
  const detail = page.getByRole("dialog", { name: `${stamp} 2`, exact: true });
  await expect(detail).toBeVisible();
  await detail.getByRole("button", { name: /^Close(?: dialog)?$/, exact: true }).click();
  await expect(detail).toBeHidden();
  await cell.locator(".meetings-calendar-chip").first().click();
  await expect(page.getByRole("dialog", { name: `${stamp} 0`, exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 900 });
  await cell.locator(".meetings-calendar-date").click();
  await expect(
    page
      .getByRole("region", { name: "Selected day meetings", exact: true })
      .locator(".meetings-calendar-chip"),
  ).toHaveCount(3);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("meetings and message detail keep the admin kit in both themes and widths", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Mixed-width geometry describes fine-pointer controls");
  test.setTimeout(120_000);
  const shots = testTempPath("fte-orc/perf/UXB3/shots");
  await mkdir(shots, { recursive: true });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page);
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/admin/meetings");
      for (const view of ["List", "Calendar"] as const) {
        await page.getByRole("button", { name: view, exact: true }).click();
        await expect(page.locator('.meetings-view[data-ready="true"]')).toBeVisible();
        await expect(page.getByRole("button", { name: view, exact: true })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        ).toBeLessThanOrEqual(1);
        await page.screenshot({
          path: `${shots}/meetings-${view.toLowerCase()}-${width}-${theme}.png`,
        });
      }
      await page.goto("/admin/messages?id=FB-001");
      const detail = page.getByRole("dialog", { name: "Funds", exact: true });
      await expect(detail).toBeVisible();
      const close = detail.getByRole("button", { name: "Close", exact: true });
      await expect(close).toHaveCount(1);
      const box = await close.boundingBox();
      const closeSize = width < 768 ? 44 : 40;
      expect(box?.width).toBe(closeSize);
      expect(box?.height).toBe(closeSize);
      await expect(
        detail.locator(".adm-dialog__foot").getByRole("button", { name: "Close", exact: true }),
      ).toHaveCount(0);
      await expect(detail.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
      await expect(detail.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
      await expect(detail.getByRole("button", { name: "Add note", exact: true })).toHaveClass(
        /admin-kit-inline-add/,
      );
      await page.screenshot({ path: `${shots}/message-detail-${width}-${theme}.png` });
    }
  }
});
