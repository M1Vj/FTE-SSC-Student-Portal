import { expect, test } from "@playwright/test";
import { prepareAdmin } from "./helpers/admin";
import { adminLogin } from "./helpers/admin-login.mjs";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3002";

test.beforeEach(async ({ page }) => {
  await test.step("sign in to the fictional officer workspace", async () => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    page.setDefaultTimeout(12_000);
    page.setDefaultNavigationTimeout(45_000);
    await prepareAdmin(page);
    expect(await adminLogin(page, baseURL)).toBe(true);
    await expect(page.locator(".admin-shell")).toBeVisible({ timeout: 15_000 });
  });
});

test("desktop sidebar distinguishes the officer workspace from the public site", async ({
  page,
}) => {
  const sidebar = page.getByRole("complementary", { name: "Admin navigation" });
  const home = sidebar.getByRole("link", {
    name: "FTE-SSC Officer workspace dashboard",
  });
  const publicSite = sidebar.getByRole("link", { name: "View public site" });

  await test.step("verify the officer dashboard and public site have different destinations", async () => {
    await expect(home).toHaveAttribute("href", "/admin");
    await expect(home.getByText("Officer workspace")).toBeVisible();
    await expect(publicSite).toHaveAttribute("href", "/");
    await expect(publicSite).toBeVisible();
    await publicSite.focus();
    await expect(publicSite).toBeFocused();
  });

  await test.step("collapse and expand the desktop sidebar using the keyboard", async () => {
    // The Next.js development indicator can sit on top of the low left rail
    // control. This part deliberately verifies its keyboard behavior.
    const railToggle = sidebar.getByRole("button", {
      name: "Collapse sidebar",
    });
    await railToggle.press("Enter");
    await expect(publicSite).toBeHidden();
    const expand = sidebar.getByRole("button", { name: "Expand sidebar" });
    await expect(expand).toBeFocused();
    await expand.press("Enter");
    await expect(publicSite).toBeVisible();
    await page.setViewportSize({ width: 900, height: 844 });
    await expect(publicSite).toBeHidden();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await expect(publicSite).toBeVisible();
  });

  await test.step("open the public site with a real pointer click in the expanded rail", async () => {
    await publicSite.click();
    await expect(page).toHaveURL(new URL("/", baseURL).toString(), {
      timeout: 20_000,
    });
  });
});

test("keyboard focus stays usable when the desktop public shortcut hides", async ({ page }) => {
  const start = page.url();
  const sidebar = page.getByRole("complementary", { name: "Admin navigation" });
  const shortcut = sidebar.getByRole("link", {
    name: "View public site",
    exact: true,
  });
  const account = page.getByRole("button", { name: /^Account menu/ });

  await page.setViewportSize({ width: 1024, height: 1000 });
  await expect(shortcut).toBeVisible();
  await expect(account).toBeEnabled();
  await sidebar.getByRole("button", { name: "Collapse sidebar" }).focus();
  await page.keyboard.press("Shift+Tab");
  await expect(shortcut).toBeFocused();

  await page.setViewportSize({ width: 1023, height: 1000 });
  await expect(shortcut).toBeHidden();
  await expect(account).toBeFocused();
  await page.keyboard.press("Enter");
  const publicMenuItem = page.getByRole("menuitem", {
    name: "View public site",
    exact: true,
  });
  await expect(publicMenuItem).toBeVisible();
  await expect(publicMenuItem).toHaveAttribute("href", "/");
  await page.keyboard.press("Escape");
  await expect(account).toBeFocused();

  await page.setViewportSize({ width: 1024, height: 1000 });
  await expect(shortcut).toBeVisible();
  await expect(account).toBeFocused();
  await expect(page).toHaveURL(start);

  await test.step("Tab continues from Account in the visible workspace", async () => {
    await page.setViewportSize({ width: 1023, height: 1000 });
    await expect(account).toBeFocused();
    await expect(account).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Tab");
    await expect(page.locator("#admin-content :focus")).toBeInViewport();
    await expect(page).toHaveURL(start);
  });

  await test.step("resizing does not steal focus from the editor", async () => {
    await page.setViewportSize({ width: 1024, height: 1000 });
    await page.goto("/admin/events/new");
    const eventTitle = page.locator("#evt-title");
    await expect(account).toBeEnabled();
    await expect(eventTitle).toBeEditable({ timeout: 25_000 });
    await shortcut.focus();
    await expect(shortcut).toBeFocused();
    await eventTitle.focus();
    await expect(eventTitle).toBeFocused();
    await page.setViewportSize({ width: 1023, height: 1000 });
    await expect(shortcut).toBeHidden();
    await expect(eventTitle).toBeFocused();
    await expect(page).toHaveURL(new URL("/admin/events/new", baseURL).toString());
  });
});

test("desktop public site shortcut protects an unsaved event draft", async ({ page }) => {
  const editorPath = "/admin/events/new";
  const editorUrl = new URL(editorPath, baseURL).toString();
  const eventTitle = page.locator("#evt-title");
  const draft = "Fictional event title for desktop navigation";
  const publicSite = page
    .getByRole("complementary", { name: "Admin navigation" })
    .getByRole("link", { name: "View public site" });
  const confirmation = page.getByRole("dialog", {
    name: "Leave without saving?",
  });
  const stay = confirmation.getByRole("button", { name: "Stay", exact: true });

  await test.step("open a new event and confirm the title is unsaved", async () => {
    await page.goto(editorPath, { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(editorUrl);
    await expect(eventTitle).toBeEditable({ timeout: 25_000 });
    await expect(eventTitle).toHaveValue("");
    await eventTitle.fill(draft);
    await expect(page.locator('.project-editor-savebar[data-dirty="true"]')).toBeVisible();
    await expect(publicSite).toBeVisible();
  });

  await test.step("activate the shortcut by keyboard and check the warning opens on Stay", async () => {
    await publicSite.press("Enter");
    await expect(confirmation).toBeVisible();
    await expect(stay).toBeFocused();
  });

  await test.step("Stay keeps the unsaved edit and returns focus to the shortcut", async () => {
    await stay.click();
    await expect(confirmation).toBeHidden();
    await expect(publicSite).toBeFocused();
    await expect(page).toHaveURL(editorUrl);
    await expect(eventTitle).toHaveValue(draft);
  });

  await test.step("Leave opens the public site only after confirmation", async () => {
    await publicSite.click();
    await expect(confirmation).toBeVisible();
    await expect(page).toHaveURL(editorUrl);
    await confirmation.getByRole("button", { name: "Leave", exact: true }).click();
    await expect(page).toHaveURL(new URL("/", baseURL).toString(), {
      timeout: 20_000,
    });
  });
});

test("unsaved event survives the sidebar breakpoint and keyboard Stay", async ({ page }) => {
  const path = "/admin/events/new";
  const editor = new URL(path, baseURL).toString();
  const field = page.locator("#evt-title");
  const draft = "Fictional event draft for responsive keyboard navigation";
  const sidebar = page.getByRole("complementary", { name: "Admin navigation" });
  const shortcut = sidebar.getByRole("link", { name: "View public site", exact: true });
  const account = page.getByRole("button", { name: /^Account menu/ });
  const warning = page.getByRole("dialog", { name: "Leave without saving?" });

  await page.setViewportSize({ width: 1024, height: 1000 });
  await page.goto(path);
  await expect(account).toBeEnabled();
  await expect(field).toBeEditable({ timeout: 25_000 });
  await expect(field).toHaveValue("");
  await field.fill(draft);
  await expect(page.locator('.project-editor-savebar[data-dirty="true"]')).toBeVisible();
  await expect(field).toBeFocused();

  await page.setViewportSize({ width: 1023, height: 1000 });
  await expect(shortcut).toBeHidden();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(draft);
  await page.setViewportSize({ width: 1024, height: 1000 });
  await expect(shortcut).toBeVisible();
  await expect(field).toBeFocused();

  await sidebar.getByRole("button", { name: "Collapse sidebar" }).focus();
  await page.keyboard.press("Shift+Tab");
  await expect(shortcut).toBeFocused();
  await page.setViewportSize({ width: 1023, height: 1000 });
  await expect(shortcut).toBeHidden();
  await expect(account).toBeFocused();
  await page.keyboard.press("Enter");

  const publicItem = page.getByRole("menuitem", { name: "View public site", exact: true });
  await expect(publicItem).toBeVisible();
  await page.keyboard.press("Home");
  const itemCount = await page.getByRole("menuitem").count();
  for (
    let index = 0;
    index < itemCount && !(await publicItem.evaluate((el) => document.activeElement === el));
    index++
  ) {
    await page.keyboard.press("ArrowDown");
  }
  await expect(publicItem).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(warning).toBeVisible();
  await expect(warning.getByRole("button", { name: "Stay", exact: true })).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(warning).toBeHidden();
  await expect(account).toBeFocused();
  await expect(account).toBeInViewport();
  await expect(page).toHaveURL(editor);
  await expect(field).toHaveValue(draft);
  await expect(page.locator('.project-editor-savebar[data-dirty="true"]')).toBeVisible();
});

test("Escape returns focus to More after widening the compact menu", async ({ page }) => {
  await page.setViewportSize({ width: 230, height: 844 });
  const compactMenu = page.getByRole("button", { name: "Menu", exact: true });
  await compactMenu.focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "More", exact: true });
  const dashboard = sheet.getByRole("link", { name: "Dashboard", exact: true });
  await dashboard.focus();

  await page.setViewportSize({ width: 393, height: 844 });
  await expect(compactMenu).toBeHidden();
  await expect(dashboard).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(
    page
      .getByRole("navigation", { name: "Admin mobile navigation" })
      .getByRole("button", { name: "More", exact: true }),
  ).toBeFocused();
});
