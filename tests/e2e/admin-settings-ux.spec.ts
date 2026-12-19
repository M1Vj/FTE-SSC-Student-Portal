import { randomInt } from "node:crypto";
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { adminLogin } from "./helpers/admin-login.mjs";
import { selectSettingsTab } from "./helpers/settings-tabs";

test("Big headline wraps at 320px and edits wait for hydration", async ({ page }) => {
  await adminLogin(page);
  await page.setViewportSize({ width: 320, height: 800 });
  const hydration = Promise.withResolvers<void>();
  await page.route("**/_next/static/**/*.js", async (route) => {
    await hydration.promise;
    await route.fallback();
  });
  const headline = page.getByRole("textbox", { name: "Big headline", exact: true });
  const original = "Open governance. Informed students.";
  try {
    await page.goto("/admin/settings", { waitUntil: "commit" });
    await expect(headline).toBeDisabled();
    await expect(headline).toHaveValue(original);
  } finally {
    hydration.resolve();
  }
  await expect(headline).toBeEditable();
  await page.evaluate(() => document.fonts.ready);
  const overflow = await headline.evaluate((field) => ({
    horizontal: field.scrollWidth - field.clientWidth,
    vertical: field.scrollHeight - field.clientHeight,
  }));
  expect(overflow.horizontal).toBeLessThanOrEqual(1);
  expect(overflow.vertical).toBeLessThanOrEqual(1);
  await headline.fill("A replacement headline");
  await expect(headline).toHaveValue("A replacement headline");
  await expect(page.getByRole("button", { name: "Save changes", exact: true })).toBeEnabled();
  await headline.fill(original);
  await expect(headline).toHaveValue(original);
  await expect(page.locator(".admin-settings-savebar")).toHaveCount(0);
});

test("term picker changes one card, supports keyboard and keeps 3 versus 8 terms compact", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await adminLogin(page);
  await page.goto("/admin/settings#terms");
  const card = page.locator("#terms");
  const trigger = page.locator(".admin-term-picker-trigger");
  const current = await card.locator("[data-term-id]").getAttribute("data-term-id");
  await expect(card.locator("[data-term-id]")).toHaveCount(1);
  // Inbox #2: selected card shows the term name plus ONE chip (Current wins).
  await expect(card.locator("[data-term-id] h3")).toContainText("First Semester");
  await expect(card.locator("[data-term-id] .adm-status-chip")).toHaveCount(1);
  await expect(card.locator("[data-term-id] h3 .adm-status-chip")).toContainText("Current");
  // Inbox #2: meta line is AY plus human dates without repeating the name.
  await expect(card.locator("[data-term-id] p").first()).toContainText(/^AY \d{4}–\d{4} · /);
  await expect(card.locator("[data-term-id] p").first()).not.toContainText("Semester");
  await expect(card.locator("[data-term-id] p").first()).not.toContainText("2026-");
  // Inbox #3: no greyed-out actions on the current term; History stays.
  await expect(card.locator("[data-term-id] button[disabled]")).toHaveCount(0);
  await expect(
    card
      .locator('[data-term-id] [role="button"], [data-term-id] button')
      .filter({ hasText: /^Archive$/ }),
  ).toHaveCount(0);
  await expect(card.getByRole("button", { name: "Term history", exact: true })).toBeVisible();
  // Inbox #1: the open list is an overlay popover, never in-flow content.
  // Compare document-relative positions so a click-scroll cannot fake a push.
  await card.scrollIntoViewIfNeeded();
  const shutHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  const shutCardTop = await card
    .locator("[data-term-id]")
    .evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  const shutNextTop = await page
    .locator("#recent-changes")
    .evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  await trigger.click();
  await expect(page.getByRole("listbox")).toHaveCSS("position", "absolute");
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(shutHeight);
  expect(
    await card
      .locator("[data-term-id]")
      .evaluate((el) => el.getBoundingClientRect().top + window.scrollY),
  ).toBe(shutCardTop);
  expect(
    await page
      .locator("#recent-changes")
      .evaluate((el) => el.getBoundingClientRect().top + window.scrollY),
  ).toBe(shutNextTop);
  await expect(page.getByRole("listbox")).toBeVisible();
  await expect(page.getByRole("option")).toHaveCount(3);
  await expect(page.getByRole("option", { selected: true })).toContainText("Current");
  expect((await new AxeBuilder({ page }).include("#terms").analyze()).violations).toEqual([]);
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(card.locator("[data-term-id]")).not.toHaveAttribute("data-term-id", current!);
  await expect(card.getByRole("button", { name: "Set as current", exact: true })).toBeEnabled();
  // Non-current published term still offers Archive (rendered, never greyed out).
  await expect(card.getByRole("button", { name: "Archive", exact: true })).toBeEnabled();
  await expect(card.locator("[data-term-id] button[disabled]")).toHaveCount(0);
  await trigger.click();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.locator(`[data-term-option="${current}"]`).click();
  const sizes = new Map<number, number>();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    sizes.set(width, await card.evaluate((element) => element.getBoundingClientRect().height));
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const year = randomInt(6500, 7500);
  for (let i = 0; i < 5; i++) {
    await card.getByRole("button", { name: "Add term", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Term name / label").fill(`Picker height fixture ${i + 1}`);
    await dialog.getByLabel("School year").fill(`${year + i}-${year + i + 1}`);
    await dialog.getByLabel("Start date").fill(`${year + i}-08-01`);
    await dialog.getByLabel("End date").fill(`${year + i}-12-01`);
    await dialog.getByRole("button", { name: "Add term", exact: true }).click();
    await expect(dialog).toHaveCount(0);
  }
  await trigger.click();
  await expect(page.getByRole("option")).toHaveCount(8);
  await page.locator(`[data-term-option="${current}"]`).click();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await card.evaluate((element) => element.getBoundingClientRect().height)).toBe(
      sizes.get(width),
    );
    const closed = await page.evaluate(() => document.documentElement.scrollHeight);
    await trigger.click();
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(closed);
    expect(
      await page.getByRole("listbox").evaluate((element) => element.getBoundingClientRect().height),
    ).toBeLessThanOrEqual(250);
    await page.keyboard.press("Escape");
  }
});

test("settings counters appear at 80%, plain copy replaces tips and tabs select sections", async ({
  page,
}) => {
  await adminLogin(page);
  await page.goto("/admin/settings");
  await expect(page.locator(".admin-settings .adm-help-tip")).toHaveCount(0);
  await expect(page.locator(".admin-settings-counter")).toHaveCount(0);
  await expect(
    page.getByText("Add your own announcement title or message to show it.", { exact: true }),
  ).toBeVisible();
  const field = page.getByLabel("Big headline");
  const value = await field.inputValue();
  await field.fill("x".repeat(223));
  await expect(page.locator("#settings-heroHeadline-count")).toHaveCount(0);
  await field.fill("x".repeat(224));
  await expect(page.locator("#settings-heroHeadline-count")).toHaveText("224/280 characters");
  await expect(field).toHaveAttribute("aria-describedby", "settings-heroHeadline-count");
  await field.fill(value);
  await expect(page.locator("#settings-heroHeadline-count")).toHaveCount(0);
  await expect(field).not.toHaveAttribute("aria-describedby", /count/);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await selectSettingsTab(page, "Footer");
  await page
    .locator("#footer")
    .evaluate((element) => element.scrollIntoView({ block: "start", behavior: "instant" }));
  const tabs = page.getByRole("tablist", { name: "Settings sections" });
  await expect(tabs.getByRole("tab", { name: "Footer", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("tabpanel")).toHaveAccessibleName("Footer");
});
