import { expect, test } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

test.describe("admin common UX", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test.setTimeout(180_000);

  test("non-link cells open each item and dialogs have one 40px close control", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "The 40px close control describes a desktop fine pointer");
    await adminLogin(page);
    for (const area of ["projects", "events", "finances", "records", "officers"]) {
      await page.goto(`/admin/${area}`);
      const row = page.locator(".adm-scroll-table tbody tr").first();
      await expect(row).toBeVisible();
      await expect(row).not.toHaveAttribute("tabindex", /./);
      await expect(row).toHaveCSS("cursor", "pointer");
      const href = await row.locator("[data-row-opener]").getAttribute("href");
      await row.locator("td").nth(1).click();
      if (area === "projects" || area === "events") {
        await expect(page).toHaveURL(new RegExp(href!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
      } else {
        const dialog = page.locator("dialog[open]");
        await expect(dialog).toHaveCount(1);
        const close = dialog.getByRole("button", { name: "Close", exact: true });
        await expect(close).toHaveCount(1);
        await expect(close).toHaveCSS("width", "40px");
        await expect(close).toHaveCSS("height", "40px");
        await expect(close.locator("svg")).toHaveAttribute("width", "20");
        await expect(
          dialog.locator(".adm-dialog__foot").getByRole("button", { name: "Close", exact: true }),
        ).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
      }
    }
  });

  test("a File link does not activate its record row", async ({ page, context }) => {
    await adminLogin(page);
    await page.goto("/admin/records");
    const file = page
      .locator(".adm-scroll-table tbody a")
      .filter({ hasText: /File|Open file|PDF/ })
      .first();
    await expect(file).toBeVisible();
    const originalUrl = page.url();
    await context.route("**/*.pdf", (route) =>
      route.fulfill({ status: 200, contentType: "application/pdf", body: "%PDF-1.4\n" }),
    );
    const popupPromise = page.waitForEvent("popup");
    await file.click();
    const popup = await popupPromise;
    await expect(page).toHaveURL(originalUrl);
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await popup.close();
  });

  test("row links keep keyboard and new-tab behavior, and selected text does not open a row", async ({
    page,
  }) => {
    await adminLogin(page);
    await page.goto("/admin/projects");
    const row = page.locator(".adm-scroll-table tbody tr").first();
    const link = row.locator("[data-row-opener]");
    const href = await link.getAttribute("href");
    for (const options of [
      { modifiers: ["ControlOrMeta" as const] },
      { button: "middle" as const },
    ]) {
      const opened = page.context().waitForEvent("page", { timeout: 15_000 });
      await link.click(options);
      const popup = await opened;
      await popup.waitForURL(`**${href}`);
      await expect(page).toHaveURL(/\/admin\/projects$/);
      await popup.close();
    }
    const cell = row.locator("td").nth(1);
    await cell.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    });
    await cell.dispatchEvent("click", { button: 0 });
    await expect(page).toHaveURL(/\/admin\/projects$/);
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await link.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new URL(href!, page.url()).href);
  });

  test("finance category and project cells ellipsize without overlapping", async ({ page }) => {
    await adminLogin(page);
    await page.goto("/admin/finances");
    for (const width of [1440, 1100, 834]) {
      await page.setViewportSize({ width, height: 900 });
      const rows = page.locator(".adm-scroll-table tbody tr");
      await expect(rows.first()).toBeVisible();
      for (const column of [3, 4]) {
        const values = rows.locator(`td:nth-child(${column}) .fin-desc__text`);
        for (const value of await values.all()) {
          if (!(await value.isVisible())) continue;
          await expect(value).toHaveCSS("white-space", "nowrap");
          await expect(value).toHaveCSS("text-overflow", "ellipsis");
          await expect(value).toHaveAttribute("title", /\S/);
          expect(
            await value.evaluate((element) => {
              const cell = element.closest("td")!.getBoundingClientRect();
              const text = element.getBoundingClientRect();
              return text.left >= cell.left && text.right <= cell.right;
            }),
          ).toBe(true);
        }
      }
    }
  });

  test("touch editing keeps one 44px close control and 44px action buttons", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await adminLogin(page);
    await page.goto("/admin/records");
    await page.getByRole("button", { name: "Add record", exact: true }).click();
    const dialog = page.locator("dialog[open]");
    const close = dialog.getByRole("button", { name: "Close", exact: true });
    await expect(close).toHaveCount(1);
    await expect(close).toHaveCSS("width", "44px");
    await expect(close).toHaveCSS("height", "44px");
    for (const name of ["Cancel", "Save record"]) {
      const action = dialog.getByRole("button", { name, exact: true });
      expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await expect(action).toHaveCSS("border-radius", "8px");
    }
    await expect(
      page.getByRole("button", { name: "Add record", exact: true }).locator("svg"),
    ).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add record", exact: true })).toBeFocused();
  });

  test("event reason dialogs use the footer and retain the reason when saving fails", async ({
    page,
  }) => {
    await adminLogin(page);
    await page.goto("/admin/events");
    await page
      .locator(".adm-scroll-table tbody tr")
      .filter({ hasText: "Published" })
      .first()
      .locator("[data-row-opener]")
      .click();
    await page.getByRole("button", { name: "Unpublish event", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Unpublish this event", exact: true });
    const footer = dialog.locator(".adm-dialog__foot");
    const cancel = footer.getByRole("button", { name: "Cancel", exact: true });
    const save = footer.getByRole("button", { name: "Unpublish event", exact: true });
    await expect(footer.getByRole("button")).toHaveCount(2);
    await expect(
      dialog
        .locator(".adm-dialog__body")
        .getByRole("button", { name: "Unpublish event", exact: true }),
    ).toHaveCount(0);
    await expect(save).toBeDisabled();
    const reason = "Checking the event details before publishing again.";
    await dialog.getByLabel("Reason", { exact: false }).fill(reason);
    await expect(save).toBeEnabled();
    let release!: () => void;
    let seen!: () => void;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const intercepted = new Promise<void>((resolve) => {
      seen = resolve;
    });
    await page.route("**/admin/events/**", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      seen();
      await released;
      await route.abort("failed");
    });
    try {
      await save.click();
      await intercepted;
      await expect(cancel).toBeDisabled();
      await expect(save).toBeDisabled();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeVisible();
    } finally {
      release();
    }
    await expect(cancel).toBeEnabled();
    await expect(dialog.getByRole("alert")).toBeVisible();
    await expect(dialog.getByLabel("Reason", { exact: false })).toHaveValue(reason);
    await cancel.click();
    await expect(dialog).toBeHidden();
  });

  test("one-page lists hide pagination, tours are manual, unsupported controls are absent", async ({
    page,
  }) => {
    await adminLogin(page, undefined, { tours: true });
    await page.goto("/admin/officers?q=nonexistent-officer");
    await expect(page.getByRole("navigation", { name: "List pages" })).toHaveCount(0);
    await page.goto("/admin");
    await page.waitForTimeout(1600);
    await expect(page.locator(".adm-tour")).toHaveCount(0);
    await page.getByRole("button", { name: /^Account menu/ }).click();
    await page.getByRole("menuitem", { name: "Take a tour", exact: true }).click();
    await expect(page.locator(".adm-tour__pop")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.goto("/admin/records");
    await page.getByRole("button", { name: "Add record", exact: true }).click();
    await expect(page.getByLabel(/Attach file/)).toHaveCount(0);
    await expect(
      page.locator("dialog[open]").getByRole("button", { name: "Close", exact: true }),
    ).toHaveCount(1);
  });
});
