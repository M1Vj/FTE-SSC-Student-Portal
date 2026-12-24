import { expect, test } from "@playwright/test";

for (const width of [390, 1440]) {
  test(`Events keeps its section and semester across selection and reload at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/events");
    await page.locator('[data-public-shell-ready="true"]').waitFor();
    const events = page.locator("[data-event-index]");
    const trigger = page.locator(".term-selector-trigger");
    const past = "ay-2025-2026-second-semester";
    await expect(events).toHaveAttribute("data-term", "ay-2026-2027-first-semester");
    await trigger.focus();
    await trigger.press("Enter");
    await page.getByRole("option", { selected: true }).click();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(page).toHaveURL(/\/events$/);
    await trigger.click();
    await page
      .getByRole("group", { name: "AY 2025–26", exact: true })
      .getByRole("option")
      .filter({ hasText: "Second Semester" })
      .click();
    await expect(events).toHaveAttribute("data-term", past);
    await page.reload();
    await expect(events).toHaveAttribute("data-term", past);
    await expect(trigger).toContainText("Second Semester");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width + 1,
    );
  });
}

test("the public selector lists published terms and changes the selected board", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator("#hero")).toHaveAttribute("data-term", "ay-2026-2027-first-semester");
  await page.locator(".term-selector-trigger").click();
  const option = page
    .getByRole("group", { name: "AY 2025–26", exact: true })
    .getByRole("option")
    .filter({ hasText: "Second Semester" });
  await expect(option).toBeVisible();
  await option.click();
  await expect(page.locator("#hero")).toHaveAttribute("data-term", "ay-2025-2026-second-semester");
  await page.reload();
  await expect(page.locator("#hero")).toHaveAttribute("data-term", "ay-2025-2026-second-semester");
});
