import { expect, test } from "@playwright/test";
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
