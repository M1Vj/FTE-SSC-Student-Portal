import { expect, test } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

test("R6 sign-out works when IndexedDB is blocked, without a discard prompt", async ({ page }) => {
  await adminLogin(page);
  await page.evaluate(() => {
    Object.defineProperty(window, "indexedDB", {
      configurable: true,
      value: {
        open() {
          throw new DOMException("Storage blocked", "SecurityError");
        },
      },
    });
  });
  let dialogs = 0;
  page.on("dialog", async (dialog) => {
    dialogs++;
    await dialog.dismiss();
  });
  await page.getByRole("button", { name: /^Account/ }).click();
  await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/admin"));
  expect(dialogs).toBe(0);
});
