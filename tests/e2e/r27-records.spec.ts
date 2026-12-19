import { expect, test, type Locator, type Page, type Request } from "@playwright/test";
import { collectReactWarnings } from "./helpers/react-warnings.mjs";

const BASE_URL = "http://localhost:3002";

function isRecordMutationRequest(request: Request): boolean {
  return (
    request.method() === "POST" &&
    new URL(request.url()).pathname === "/admin/records" &&
    request.headers()["content-type"]?.startsWith("multipart/form-data") === true
  );
}

function isPermanentDeleteRequest(request: Request): boolean {
  return (
    request.method() === "POST" &&
    new URL(request.url()).pathname === "/admin/records" &&
    Boolean(request.headers()["next-action"]) &&
    request.postData()?.startsWith('["record",') === true
  );
}

async function login(page: Page): Promise<void> {
  const helperUrl = new URL("./helpers/admin-login.mjs", import.meta.url);
  const helper = (await import(helperUrl.href)) as {
    adminLogin: (page: Page, base?: string, options?: { tours?: boolean }) => Promise<boolean>;
  };
  const signedIn = await helper.adminLogin(page, BASE_URL, { tours: false });
  expect(signedIn).toBe(true);
  await expect(page.locator(".admin-shell")).toBeVisible();
  await page.route(
    (url) => url.pathname === "/admin/records",
    async (route) => {
      if (isRecordMutationRequest(route.request()) || isPermanentDeleteRequest(route.request())) {
        await new Promise((resolve) => setTimeout(resolve, 2_200));
      }
      await route.fallback();
    },
  );
}

function registerRows(page: Page, width: number): Locator {
  return width >= 1024
    ? page.locator(".adm-scroll-table tbody tr")
    : page.locator(".adm-scroll-list > li");
}

async function expectNoHorizontalOverflow(page: Page, width: number): Promise<void> {
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(width + 1);
}

test.describe.serial("r27 officer records navigation, edit/cancel, filters and reload", () => {
  test.use({ navigationTimeout: 30_000, actionTimeout: 15_000 });
  const ownedTitles = new Set<string>();

  test.afterEach(async ({ page }) => {
    if (ownedTitles.size === 0) return;
    const width = page.viewportSize()?.width ?? 1440;
    for (const title of ownedTitles) {
      await page.goto(`/admin/records?q=${encodeURIComponent(title)}`);
      const row = registerRows(page, width).filter({ hasText: title }).first();
      if ((await row.count()) === 0) continue;
      await row.getByRole("link", { name: `Open details for ${title}` }).click();
      const detail = page.getByRole("dialog", { name: "Record details", exact: true });
      await expect(detail).toBeVisible();
      await detail.getByRole("button", { name: "Delete", exact: true }).click();
      const deletion = page.getByRole("dialog", { name: /^Move “.+” to Trash\?$/, exact: true });
      await deletion.getByRole("textbox", { name: /^Type .* to confirm$/ }).fill(title);
      await deletion
        .getByLabel(/^Reason/)
        .fill("Removed synthetic r27 records navigation fixture after check");
      const deleted = page.waitForResponse(
        (response) =>
          isPermanentDeleteRequest(response.request()) &&
          response.request().postData()?.includes("r27 records navigation fixture") === true,
        { timeout: 60_000 },
      );
      await deletion.getByRole("button", { name: "Move to Trash", exact: true }).click();
      expect((await deleted).ok()).toBe(true);
      await expect(deletion).toBeHidden();
    }
    ownedTitles.clear();
  });

  for (const width of [1440, 390] as const) {
    test(`journey at ${width}px: search, detail, edit/cancel, filter clear and reload`, async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== "chromium",
        "Runs explicit 1440px and 390px viewports in one browser context.",
      );
      test.setTimeout(180_000);
      const warnings = collectReactWarnings(page);
      try {
        await login(page);
        await page.setViewportSize({ width, height: 900 });
        await page.goto("/admin/records");
        await expect(page.locator("h1")).toHaveText("Records");
        await expectNoHorizontalOverflow(page, width);

        // Create one owned Draft record so Edit details is available and total rows >= 11
        // (2 pages at 390px, 1 page at 1440px).
        const title = `zz-R27-nav-${width}-${Date.now().toString(36)}`;
        await page.getByRole("button", { name: "Add record", exact: true }).click();
        const addDialog = page.getByRole("dialog", { name: "Add record", exact: true });
        await expect(addDialog).toBeVisible();
        await expect(page.locator("dialog[open]")).toHaveCount(1);
        await addDialog.locator("#record-title").fill(title);
        const created = page.waitForResponse(
          (response) => isRecordMutationRequest(response.request()),
          { timeout: 60_000 },
        );
        await addDialog.getByRole("button", { name: "Save record", exact: true }).click();
        expect((await created).ok()).toBe(true);
        await expect(addDialog).toBeHidden();
        ownedTitles.add(title);

        // 1. Search narrows the list and commits ?q=.
        const search = page.getByRole("searchbox", { name: "Search records" });
        await search.fill(title);
        await page.waitForURL((url) => url.searchParams.get("q") === title);
        const matchingRow = registerRows(page, width).filter({ hasText: title }).first();
        await expect(matchingRow).toBeVisible();
        await expectNoHorizontalOverflow(page, width);

        // 2. Open detail dialog from the real row link.
        const opener = matchingRow.getByRole("link", { name: `Open details for ${title}` });
        await opener.focus();
        await opener.press("Enter");
        const detail = page.getByRole("dialog", { name: "Record details", exact: true });
        await expect(detail).toBeVisible();
        await expect(page.locator("dialog[open]")).toHaveCount(1);
        await expect(detail.getByText(title, { exact: true })).toBeVisible();

        // 3a. Enter Edit details without changes, Cancel returns cleanly and restores focus.
        const editTrigger = detail.getByRole("button", { name: "Edit details", exact: true });
        await editTrigger.click();
        const editDialog = page.getByRole("dialog", { name: "Edit record details", exact: true });
        await expect(editDialog).toBeVisible();
        await expect(page.locator("dialog[open]")).toHaveCount(1);
        await editDialog.getByRole("button", { name: "Cancel", exact: true }).click();
        await expect(detail).toBeVisible();
        await expect(editTrigger).toBeFocused();

        // 3b. Enter Edit details, modify title, Cancel keeps draft, Close prompts Discard safely.
        await editTrigger.press("Enter");
        await expect(editDialog.locator("#record-edit-title")).toHaveValue(title);
        await editDialog.locator("#record-edit-title").fill(`${title} unsaved`);
        await editDialog.getByRole("button", { name: "Cancel", exact: true }).click();
        await expect(detail).toBeVisible();
        await expect(editTrigger).toBeFocused();
        await expect(
          detail.getByRole("button", { name: "Resume editing", exact: true }),
        ).toBeVisible();
        await expect(
          detail.getByRole("button", { name: "Discard draft", exact: true }),
        ).toBeVisible();
        await expect(
          detail.getByRole("button", { name: "Make public", exact: true }),
        ).toBeDisabled();
        await expect(detail.getByRole("button", { name: "Archive", exact: true })).toBeDisabled();
        await detail.getByRole("button", { name: "Close", exact: true }).click();
        const discard = page.getByRole("dialog", { name: "Discard changes?", exact: true });
        await expect(discard).toBeVisible();
        await expect(page.locator("dialog[open]")).toHaveCount(1);
        await expect(discard.getByRole("button", { name: "Back", exact: true })).toHaveCount(0);
        const keepEditing = discard.getByRole("button", { name: "Keep editing", exact: true });
        await expect(keepEditing).toBeFocused();
        await keepEditing.click();
        await expect(detail).toBeVisible();

        // Discard closes detail, clears overlay, and returns focus to the list row opener.
        await detail.getByRole("button", { name: "Close", exact: true }).click();
        await expect(discard).toBeVisible();
        await discard.getByRole("button", { name: "Discard", exact: true }).click();
        await expect(page.locator("dialog[open]")).toHaveCount(0);
        await expect(page).not.toHaveURL(/[?&]id=/);

        // 4. Filter selection (Status: Draft + Type: Minutes) + clear all + keyboard empty-state recovery.
        await page.getByRole("button", { name: /^Filter/ }).click();
        const filterScope =
          width < 768 ? page.getByRole("dialog", { name: "Filter" }) : page.locator("body");
        await filterScope
          .getByRole("group", { name: "Status" })
          .locator("label", { hasText: /^Draft/ })
          .click();
        await filterScope
          .getByRole("group", { name: "Type" })
          .locator("label", { hasText: /^Minutes/ })
          .click();
        await page.waitForURL(
          (url) =>
            url.searchParams.get("status") === "Draft" &&
            url.searchParams.get("type") === "Minutes",
        );
        if (width < 768) {
          await filterScope.getByRole("button", { name: "Done", exact: true }).click();
          await expect(page.locator("dialog[open]")).toHaveCount(0);
        } else {
          await page.keyboard.press("Escape");
        }
        await expect(
          page.getByRole("button", { name: "Remove filter Status: Draft" }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Remove filter Type: Minutes" }),
        ).toBeVisible();

        // Clear all filters returns to full list and survives reload cleanly.
        await page.getByRole("button", { name: "Clear all", exact: true }).click();
        await page.waitForURL(
          (url) =>
            !url.searchParams.has("q") &&
            !url.searchParams.has("status") &&
            !url.searchParams.has("type"),
        );
        await page.reload();
        await expect(page.getByRole("searchbox", { name: "Search records" })).toHaveValue("");
        await expect(page.locator("dialog[open]")).toHaveCount(0);
        await expectNoHorizontalOverflow(page, width);

        // Empty-state keyboard Clear filters returns focus to search box.
        await page.getByRole("searchbox", { name: "Search records" }).fill("zz-r27-no-match-ever");
        await page.waitForURL((url) => url.searchParams.get("q") === "zz-r27-no-match-ever");
        const clearEmpty = page.getByRole("button", { name: "Clear filters", exact: true });
        await expect(clearEmpty).toBeVisible();
        await clearEmpty.focus();
        await clearEmpty.press("Enter");
        await page.waitForURL((url) => !url.searchParams.has("q"));
        await expect(page.getByRole("searchbox", { name: "Search records" })).toBeFocused();

        // 5. On 390px phone, reloading ?page=2 preserves page 2 instead of clamping to desktop page 1.
        if (width === 390) {
          await page.goto("/admin/records?page=2");
          await expect(page.getByText(/^Page 2 of /)).toBeVisible();
          await expect(page).toHaveURL(/[?&]page=2/);
          await page.reload();
          await expect(page.getByText(/^Page 2 of /)).toBeVisible();
          await expect(page).toHaveURL(/[?&]page=2/);
          await expectNoHorizontalOverflow(page, width);
        }

        await warnings.expectNone(`r27 records journey at ${width}px`);
      } finally {
        warnings.stop();
      }
    });
  }
});
