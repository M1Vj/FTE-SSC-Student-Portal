import type { Page } from "@playwright/test";

export async function prepareAdmin(page: Page): Promise<void> {
  await page.addInitScript(() => {
    try {
      if (window.localStorage.getItem("fte-admin-tours-off") === null)
        window.localStorage.setItem("fte-admin-tours-off", "1");
    } catch {
      // Storage can be unavailable in browser privacy scenarios.
      /* storage may be unavailable */
    }
  });
}
