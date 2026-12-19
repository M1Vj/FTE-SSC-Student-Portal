/**
 * KIT4 defect queue: the dialog/popover interaction contract every admin page
 * depends on. Scenarios mirror the queue table in tmp/admin-loop/report-v3-KIT4.md.
 *
 * K17  a dialog's accessible name is its title alone, never the HelpTip
 * K16  focus returns to the opener, or to a documented fallback
 * K18  Escape closes only the top layer
 * K21  pushing a stacked view moves focus into it
 * K19  a rejected reason focuses the reason field
 */
import { expect, test as base, type BrowserContext, type Page } from "@playwright/test";
import { mountDialogHelp } from "./helpers/dialog-help";
import { prepareAdmin } from "./helpers/admin";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3002";
let sharedContext: BrowserContext | null = null;
let sharedPage: Page | null = null;

const test = base.extend<{ page: Page }>({
  page: async ({ browser }, runTest, testInfo) => {
    if (!sharedContext || !browser.contexts().includes(sharedContext)) {
      await sharedContext?.close().catch(() => {});
      const { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent } = testInfo.project.use;
      sharedContext = await browser.newContext({
        baseURL,
        viewport,
        deviceScaleFactor,
        isMobile,
        hasTouch,
        userAgent,
      });
      sharedPage = await sharedContext.newPage();
      await prepareAdmin(sharedPage);
      const helperUrl = new URL("./helpers/admin-login.mjs", import.meta.url);
      const helper = (await import(helperUrl.href)) as {
        adminLogin: (page: Page, base: string) => Promise<boolean>;
      };
      expect(await helper.adminLogin(sharedPage, baseURL)).toBe(true);
      await expect(sharedPage.locator(".admin-shell")).toBeVisible();
    }
    if (!sharedPage) throw new Error("The sandbox page did not initialize");
    await runTest(sharedPage);
  },
});

test.afterAll(async () => {
  await sharedContext?.close();
  sharedContext = null;
  sharedPage = null;
});

async function openShowcase(page: Page, width = page.viewportSize()?.width ?? 1440) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto("/admin/ui-kit");
  await expect(page.locator(".admin-kit-showcase")).toHaveCount(1);
  await expect(page.locator(".admin-shell")).toBeVisible();
}

test("dialog name excludes help", async ({ page }) => {
  await openShowcase(page);
  await page.getByTestId("kit-open-dialog").click();
  // Exact name match: the "?" button must not fold into the dialog's name.
  await expect(page.getByRole("dialog", { name: "Add project", exact: true })).toBeVisible();
  // The help entry is still reachable, as its own button.
  const dialog = page.getByRole("dialog", { name: "Add project", exact: true });
  await expect(dialog.getByRole("button", { name: "About Dialog", exact: true })).toHaveCount(0);
  const name = await dialog.evaluate((el) => el.getAttribute("aria-labelledby"));
  expect(name).toBeTruthy();
  const text = await dialog.evaluate((_el, id: string) => {
    const target = document.getElementById(id);
    return target ? target.textContent : null;
  }, name as string);
  expect(text).toBe("Add project");
});

test("focus returns to the opener", async ({ page }) => {
  await openShowcase(page);
  const trigger = page.getByTestId("kit-open-dialog");
  for (const close of ["escape", "close-button", "footer-action"] as const) {
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Add project", exact: true });
    await expect(dialog).toBeVisible();
    if (close === "escape") {
      await page.keyboard.press("Escape");
    } else if (close === "close-button") {
      await dialog.getByRole("button", { name: "Close" }).click();
    } else {
      await dialog.getByRole("button", { name: "Save project" }).click();
    }
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  }
});

test("manual tour restores the account menu trigger after its item unmounts", async ({ page }) => {
  await page.goto("/admin");
  const account = page.getByRole("button", { name: /^Account menu/ });
  await account.click();
  await page.getByRole("menuitem", { name: "Take a tour", exact: true }).click();
  const tour = page.getByRole("dialog", { name: /^Tour:/ });
  await expect(tour).toBeVisible();
  await tour.getByRole("button", { name: "Close", exact: true }).click();
  await expect(tour).toBeHidden();
  await expect(account).toBeFocused();
});

test("Escape closes only the top layer", async ({ page }) => {
  await mountDialogHelp(page);
  await page.getByTestId("kit-open-dialog").click();
  const dialog = page.getByRole("dialog", { name: "Add project", exact: true });
  await expect(dialog).toBeVisible();
  const helpButton = dialog.getByRole("button", { name: "About Balance", exact: true });
  await helpButton.click();
  await expect(page.getByText(/Opening funds plus inflows/)).toBeVisible();
  // First Escape closes the help layer only; the dialog and its focus survive.
  await page.keyboard.press("Escape");
  await expect(page.getByText(/Opening funds plus inflows/)).toBeHidden();
  await expect(dialog).toBeVisible();
  // Second Escape closes the dialog itself.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("kit-open-dialog")).toBeFocused();
});

test("a stacked view takes focus when it opens", async ({ page }) => {
  await openShowcase(page);
  await page.getByRole("button", { name: "Open detail dialog" }).click();
  const detail = page.getByRole("dialog", { name: "Correct campus library" });
  await expect(detail).toBeVisible();
  await detail.getByRole("button", { name: "History" }).click();
  const history = page.getByRole("dialog", { name: "History" });
  await expect(history).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  // Focus lands inside the new view, not on the unchanged detail dialog.
  await expect
    .poll(async () =>
      history.evaluate(
        (el) => el.contains(document.activeElement) || el === document.activeElement,
      ),
    )
    .toBe(true);
});

test("a rejected reason focuses the reason field", async ({ page }) => {
  await openShowcase(page);
  await page.getByRole("button", { name: "Correct a record", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Correct this expense" });
  await expect(dialog).toBeVisible();
  const submit = dialog.getByRole("button", { name: "Save correction", exact: true });
  await submit.click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: /Reason/ })).toBeFocused();
  await dialog.getByRole("textbox", { name: /Reason/ }).fill("Correcting the receipt total");
  await submit.click();
  await expect(dialog).toBeHidden();
});
