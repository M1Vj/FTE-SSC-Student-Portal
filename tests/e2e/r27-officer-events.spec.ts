import { expect, test, type Page } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

test.describe.configure({ mode: "serial" });

async function expectNoHorizontalOverflow(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
}

async function moveEventToTrash(page: Page, title: string) {
  const topRow = page.locator(".project-editor-toprow");
  await topRow.getByRole("button", { name: "Delete", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: /^Move “.+” to Trash\?$/, exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("textbox", { name: /^Type .* to confirm$/ }).fill(title);
  await dialog
    .getByRole("textbox", { name: /^Reason/ })
    .fill("Cleaning up disposable R27 officer events test draft.");
  await dialog.getByRole("button", { name: "Move to Trash", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/events$/);
}

for (const viewport of [
  { width: 390, height: 844, isPhone: true },
  { width: 1440, height: 900, isPhone: false },
]) {
  test(`officer events list, edit, dirty cancel/back and reopen at ${viewport.width}px`, async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.addInitScript(() => localStorage.setItem("fte-admin-tours-off", "1"));
    expect(await adminLogin(page)).toBe(true);

    // 1. Events list + whitespace search recovery + phone navigation check
    await page.goto("/admin/events?q=%20%20");
    await expectNoHorizontalOverflow(page);
    await expect(page.locator(".adm-active-tokens")).toHaveCount(0);
    if (viewport.isPhone) {
      await expect(page.getByRole("navigation", { name: "Admin mobile navigation" })).toBeVisible();
    }

    // 2. Existing published event lock notice + Go to Publish jump
    const listScope = page.locator(viewport.isPhone ? ".adm-scroll-list" : ".adm-scroll-table");
    await listScope
      .getByRole("link", { name: "Open Future Teachers’ Learning Day in the editor", exact: true })
      .click();
    await expect(page).toHaveURL(/\/admin\/events\/EVT-2026-003\/edit$/);
    await expectNoHorizontalOverflow(page);
    const lockNotice = page.locator(".project-editor-lock-notice");
    await expect(lockNotice).toContainText("This event is published. Ordinary edits are locked.");
    await lockNotice.getByRole("link", { name: "Go to Publish", exact: true }).click();
    await expect(page.locator("#evt-section-publish")).toBeInViewport();
    await expect(page.locator("#evt-section-publish")).toBeFocused();

    // 3. Create disposable draft and verify mobile keyboard attrs, date bounds, and errors
    const stamp = Date.now();
    const slug = `zz-r27-evt-${viewport.width}-${stamp}`;
    const title = `R27 Officer Event ${viewport.width} ${stamp}`;
    const savedSummary = "Original saved summary for dirty-back recovery verification.";
    const dirtySummary = "Unsaved edit that must not persist after leaving.";
    let editUrl: string | null = null;

    try {
      await page.goto("/admin/events/new");
      await expectNoHorizontalOverflow(page);

      const slugInput = page.locator("#evt-slug");
      await expect(slugInput).toHaveAttribute("autocapitalize", "none");
      await expect(slugInput).toHaveAttribute("autocomplete", "off");
      await expect(slugInput).toHaveAttribute("spellcheck", "false");

      const dateInput = page.locator("#evt-date");
      await expect(dateInput).toHaveAttribute("min", /\d{4}-\d{2}-\d{2}/);
      await expect(dateInput).toHaveAttribute("max", /\d{4}-\d{2}-\d{2}/);

      await page.getByRole("textbox", { name: "Title", exact: true }).fill(title);
      await slugInput.fill(slug);
      await dateInput.fill("2020-01-01");
      await page.getByRole("button", { name: "Save draft", exact: true }).click();

      const errorSummary = page.locator(".admin-kit-error-summary");
      await expect(errorSummary).toBeVisible();
      await expect(errorSummary).toContainText("Date");
      await expect(errorSummary).toContainText("Location");
      await expect(errorSummary).toContainText("Summary");
      await expect(dateInput).toHaveAttribute("aria-invalid", "true");
      await expect(dateInput).toBeFocused();
      await expectNoHorizontalOverflow(page);

      await dateInput.fill("2026-10-04");
      await page.getByRole("textbox", { name: "Location", exact: true }).fill("FTE Hall");
      await page.getByRole("textbox", { name: "Summary", exact: true }).fill(savedSummary);
      await page.getByRole("button", { name: "Save draft", exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/events\/.+\/edit$/, { timeout: 30_000 });
      const savedEditUrl = page.url();
      editUrl = savedEditUrl;
      await expect(page.locator(".project-editor-savebar__status")).toHaveText("All saved");

      // 4. Return to Events list, reopen draft, verify real browser Back/Forward, section jumps, Discard & breadcrumb guards
      const breadcrumbLink = page
        .getByRole("navigation", { name: "Breadcrumb" })
        .getByRole("link", { name: viewport.isPhone ? "Back to Events" : "Events", exact: true });
      await breadcrumbLink.click();
      await expect(page).toHaveURL(/\/admin\/events$/);

      await listScope
        .getByRole("link", { name: `Open ${title} in the editor`, exact: true })
        .click();
      await expect(page).toHaveURL(savedEditUrl);

      const summaryField = page.getByRole("textbox", { name: "Summary", exact: true });
      await summaryField.fill(dirtySummary);
      await expect(page.locator(".project-editor-savebar")).toHaveAttribute("data-dirty", "true");
      await expect(page.locator(".project-editor-savebar__status")).toHaveText("Unsaved changes");

      // Real browser Back with dirty edits asks Stay / Leave; Stay keeps edits
      const leaveDialog = page.getByRole("dialog", {
        name: "Leave without saving?",
        exact: true,
      });
      const stayButton = leaveDialog.getByRole("button", { name: "Stay", exact: true });
      const leaveButton = leaveDialog.getByRole("button", { name: "Leave", exact: true });

      await page.goBack();
      await expect(leaveDialog).toBeVisible();
      await expect(stayButton).toBeFocused();
      await stayButton.click();
      await expect(leaveDialog).toBeHidden();
      await expect(page).toHaveURL(savedEditUrl);
      await expect(summaryField).toHaveValue(dirtySummary);

      // Real browser Back -> Leave returns to Events list; browser Forward reopens saved state
      await page.goBack();
      await expect(leaveDialog).toBeVisible();
      await expect(leaveButton).toBeEnabled();
      await leaveButton.click();
      await expect(page).toHaveURL(/\/admin\/events$/);

      await page.goForward();
      await expect(page).toHaveURL(savedEditUrl);
      await expect(summaryField).toHaveValue(savedSummary);
      await expect(page.locator(".project-editor-savebar__status")).toHaveText("All saved");

      // Dirty again: in-page section jumps must NOT trigger Leave dialog and must preserve edits
      await summaryField.fill(dirtySummary);
      await expect(page.locator(".project-editor-savebar")).toHaveAttribute("data-dirty", "true");
      const sectionNav = page.getByRole("navigation", { name: "Event sections" });
      for (const section of ["story", "images", "publish", "basics"]) {
        await sectionNav
          .getByRole("link")
          .and(sectionNav.locator(`a[href="#evt-section-${section}"]`))
          .click();
        await expect(leaveDialog).toBeHidden();
        await expect(page.locator(`#evt-section-${section}`)).toBeInViewport();
      }
      await expect(summaryField).toHaveValue(dirtySummary);

      // Discard dialog defaults focus to Keep editing (non-destructive)
      await page.getByRole("button", { name: "Discard", exact: true }).click();
      const discardDialog = page.getByRole("dialog", {
        name: "Discard your changes?",
        exact: true,
      });
      await expect(discardDialog).toBeVisible();
      const keepEditing = discardDialog.getByRole("button", { name: "Keep editing", exact: true });
      await expect(keepEditing).toBeFocused();
      await keepEditing.click();
      await expect(summaryField).toHaveValue(dirtySummary);

      // Breadcrumb back with dirty field asks Stay / Leave
      await breadcrumbLink.click();
      await expect(leaveDialog).toBeVisible();
      await expect(stayButton).toBeFocused();
      await stayButton.click();
      await expect(leaveDialog).toBeHidden();
      await expect(summaryField).toHaveValue(dirtySummary);

      await breadcrumbLink.click();
      await expect(leaveDialog).toBeVisible();
      await leaveButton.click();
      await expect(page).toHaveURL(/\/admin\/events$/);

      // Reopen existing draft and verify abandoned dirty edit did not persist
      await listScope
        .getByRole("link", { name: `Open ${title} in the editor`, exact: true })
        .click();
      await expect(page).toHaveURL(savedEditUrl);
      await expect(summaryField).toHaveValue(savedSummary);
      await expect(page.locator(".project-editor-savebar__status")).toHaveText("All saved");
      await expectNoHorizontalOverflow(page);
    } finally {
      if (editUrl) {
        const cleanup = await context.newPage();
        try {
          await cleanup.goto(editUrl);
          await moveEventToTrash(cleanup, title);
        } finally {
          await cleanup.close();
        }
      }
    }
  });
}
