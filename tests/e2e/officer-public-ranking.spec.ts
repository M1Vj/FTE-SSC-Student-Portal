import { expect, test, type Page } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

test.describe.configure({ retries: 0 });
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

function orderDialog(page: Page) {
  return page.getByRole("dialog", { name: "Arrange public order" });
}

async function arrange(page: Page) {
  await page.getByRole("button", { name: "Arrange public order" }).click();
  const dialog = orderDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

function rows(page: Page) {
  return orderDialog(page)
    .getByRole("list", { name: "Public officer order" })
    .getByRole("listitem");
}

async function officerIds(page: Page) {
  return rows(page).evaluateAll((items) => items.map((row) => row.getAttribute("data-officer-id")));
}

function publicCards(page: Page) {
  return page.locator("#officersRail .officer-card[data-officer-id]");
}

async function publicIds(page: Page) {
  return publicCards(page).evaluateAll((items) =>
    items.map((row) => row.getAttribute("data-officer-id")),
  );
}

async function openOfficers(page: Page) {
  await page.goto("/admin/officers");
  await expect(page.getByRole("heading", { name: "Officers", exact: true })).toBeVisible();
}

test("pointer save changes the admin and public list and a stale session must reload", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  expect(await adminLogin(page, "http://localhost:3002")).toBe(true);
  await openOfficers(page);
  let dialog = await arrange(page);
  const original = await officerIds(page);
  expect(original.length).toBeGreaterThanOrEqual(3);
  const firstName = await rows(page).nth(0).locator("strong").innerText();
  const source = rows(page)
    .nth(2)
    .getByRole("button", { name: /^Reorder / });
  const sourceName = await rows(page).nth(2).locator("strong").innerText();
  const stale = await context.newPage();
  const publicPage = await context.newPage();

  await openOfficers(stale);
  const staleDialog = await arrange(stale);
  await rows(stale)
    .nth(1)
    .getByRole("button", { name: /^Move up:/ })
    .click();
  await publicPage.goto("/#officers");
  await expect(publicCards(publicPage).first()).toBeVisible();
  const activeIds = await publicIds(publicPage);
  expect(activeIds).toContain(original[2]);

  const handle = await source.boundingBox();
  const target = await rows(page).first().boundingBox();
  if (!handle || !target) throw new Error("Expected visible rows for pointer drag.");
  const x = handle.x + handle.width / 2;
  await page.mouse.move(x, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, target.y + target.height / 4, { steps: 8 });
  await expect(rows(page).first()).toHaveAttribute("data-drop", "before");
  await page.mouse.up();
  const proposed = [original[2], original[0], original[1], ...original.slice(3)];
  expect(await officerIds(page)).toEqual(proposed);
  await dialog.getByRole("button", { name: "Save order" }).click();
  await expect(dialog).toBeHidden();
  try {
    const directory = page.getByRole("region", { name: "Officer directory" });
    await expect(directory.getByRole("link", { name: `Open ${sourceName}` })).toBeVisible();
    await expect(page.locator(".adm-scroll-table tbody tr").first()).toContainText(sourceName);
    await publicPage.reload();
    const expectedPublic = proposed.filter((id) => activeIds.includes(id));
    await expect.poll(() => publicIds(publicPage)).toEqual(expectedPublic);
    await expect(publicPage.locator("#officersRail .officer-card[data-index='0']")).toHaveAttribute(
      "data-officer-id",
      original[2]!,
    );

    await staleDialog.getByRole("button", { name: "Save order" }).click();
    await expect(staleDialog.getByRole("alert")).toHaveText(
      "Another officer changed the order. Reload to see the latest order.",
    );
    await expect(staleDialog.getByRole("button", { name: "Save order" })).toBeDisabled();
    await staleDialog.getByRole("button", { name: "Reload", exact: true }).click();
    await expect(staleDialog).toBeHidden();
    await arrange(stale);
    expect(await officerIds(stale)).toEqual(proposed);
  } finally {
    dialog = await arrange(page);
    await dialog.getByRole("button", { name: `Move down: ${sourceName}`, exact: true }).click();
    await dialog.getByRole("button", { name: `Move down: ${sourceName}`, exact: true }).click();
    expect(await officerIds(page)).toEqual(original);
    await dialog.getByRole("button", { name: "Save order" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator(".adm-scroll-table tbody tr").first()).toContainText(firstName);
  }
});

test("keyboard pickup, announcements and discard work at 320px and 393px", async ({ page }) => {
  test.setTimeout(90_000);
  expect(await adminLogin(page, "http://localhost:3002")).toBe(true);
  await openOfficers(page);
  for (const width of [320, 393]) {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ colorScheme: width === 393 ? "dark" : "light" });
    const dialog = await arrange(page);
    const original = await officerIds(page);
    const secondName = await rows(page).nth(1).locator("strong").innerText();
    const handle = dialog.getByRole("button", { name: `Reorder ${secondName}`, exact: true });
    const save = dialog.getByRole("button", { name: "Save order" });
    await expect(save).toBeDisabled();
    expect(
      await dialog.evaluate((element) => {
        const list = element.querySelector(".adm-dialog__body")!;
        return Math.max(
          document.documentElement.scrollWidth - innerWidth,
          list.scrollWidth - list.clientWidth,
        );
      }),
    ).toBeLessThanOrEqual(1);
    await handle.focus();
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowUp");
    await expect(handle).toBeFocused();
    await expect(dialog.locator('[aria-live="polite"]')).toHaveText(
      `Moved ${secondName} to position 1 of ${original.length}.`,
    );
    await page.keyboard.press("Escape");
    expect(await officerIds(page)).toEqual(original);
    await expect(save).toBeDisabled();

    await handle.focus();
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Space");
    expect(await officerIds(page)).toEqual([original[1], original[0], ...original.slice(2)]);
    await expect(save).toBeEnabled();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    const discard = page.getByRole("dialog", { name: "Discard unsaved changes?" });
    await discard.getByRole("button", { name: "Discard changes", exact: true }).click();
    await expect(discard).toBeHidden();
    await arrange(page);
    expect(await officerIds(page)).toEqual(original);
    await expect(save).toBeDisabled();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toBeHidden();
  }
});

test("a former officer keeps their saved rank and is absent from the public list", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  expect(await adminLogin(page, "http://localhost:3002")).toBe(true);
  await openOfficers(page);
  const ranking = await arrange(page);
  const original = await officerIds(page);
  const id = original[1]!;
  const name = await rows(page).nth(1).locator("strong").innerText();
  await ranking.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.goto(`/admin/officers?id=${encodeURIComponent(id)}`);
  const details = page.getByRole("dialog", { name, exact: true });
  await expect(details).toBeVisible();
  const markFormer = details.getByRole("button", { name: "Mark as former officer" });
  const wasActive = await markFormer.isVisible();
  if (wasActive) {
    await markFormer.click();
    const confirmation = page.getByRole("dialog", { name: "Mark as former officer?" });
    await confirmation.getByRole("textbox", { name: /^Reason/ }).fill("Verify public ranking.");
    await confirmation.getByRole("button", { name: "Mark as former officer" }).click();
    await expect(details.getByRole("button", { name: "Undo", exact: true })).toBeVisible();
  }
  try {
    await openOfficers(page);
    await arrange(page);
    expect(await officerIds(page)).toEqual(original);
    await expect(rows(page).nth(1)).toHaveAttribute("data-former", "true");
    await expect(rows(page).nth(1).getByText("Hidden from public")).toBeVisible();
    const publicPage = await context.newPage();
    await publicPage.goto("/#officers");
    await expect(publicCards(publicPage).first()).toBeVisible();
    expect(await publicIds(publicPage)).not.toContain(id);
  } finally {
    if (wasActive) {
      await page.goto(`/admin/officers?id=${encodeURIComponent(id)}`);
      await details.getByRole("button", { name: "Restore as active" }).click();
      await expect(markFormer).toBeVisible();
    }
  }
});
