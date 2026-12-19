import { expect, test } from "@playwright/test";
import { prepareAdmin } from "./helpers/admin";
import { adminLogin } from "./helpers/admin-login.mjs";

for (const width of [1440, 390]) {
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    test(`calendar keeps labels and keyboard focus at ${width}px with ${reducedMotion} motion`, async ({
      page,
    }) => {
      await prepareAdmin(page);
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion });
      expect(await adminLogin(page)).toBe(true);
      await page.evaluate(() => localStorage.setItem("fte-admin-meetings-view", "calendar"));
      await page.goto("/admin/meetings");
      const calendar = page.locator(".meetings-calendar:visible").first();
      await expect(calendar).toBeVisible();
      const selected = calendar.locator('.meetings-calendar-date[tabindex="0"]');
      const current = await selected.locator("..").getAttribute("data-date");
      expect(current).toBeTruthy();
      await selected.focus();
      await page.keyboard.press("ArrowRight");
      const next = new Date(`${current}T12:00:00`);
      next.setDate(next.getDate() + 1);
      const nextDay = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`;
      const nextCell = calendar.locator(`[data-date="${nextDay}"]`);
      await expect(nextCell).toHaveAttribute("aria-selected", "true");
      await expect(nextCell.locator(".meetings-calendar-date")).toBeFocused();
      await expect(nextCell.locator(".meetings-calendar-date")).toHaveAccessibleName(
        new RegExp(
          next.toLocaleDateString("en-US", {
            weekday: "long",
            month: "long",
            day: "numeric",
            year: "numeric",
          }),
        ),
      );
      const heading = calendar.getByRole("heading", { level: 2 });
      const month = await heading.textContent();
      await calendar.getByRole("button", { name: "Next month", exact: true }).click();
      await expect(heading).not.toHaveText(month!);
      await calendar.getByRole("button", { name: "Previous month", exact: true }).click();
      await expect(heading).toHaveText(month!);
      if (reducedMotion === "reduce") {
        expect(
          await calendar.evaluate(
            (el) =>
              el
                .getAnimations({ subtree: true })
                .filter((animation) => animation.playState === "running").length,
          ),
        ).toBe(0);
      }
    });
  }
}
