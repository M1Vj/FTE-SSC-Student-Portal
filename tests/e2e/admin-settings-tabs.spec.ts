import { expect, test, type Page } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

async function openSettings(page: Page, suffix = "") {
  expect(await adminLogin(page)).toBe(true);
  await page.goto(`/admin/settings${suffix}`);
  const tablist = page.getByRole("tablist", { name: "Settings sections" });
  await expect(tablist).toBeVisible();
  await expect(page.locator(".admin-ui-tabs__strip[inert]")).toHaveCount(0);
}

async function select(page: Page, label: string) {
  await page.getByRole("tab", { name: new RegExp(`^${label}(, unsaved changes)?$`) }).click();
  await expect(page.getByRole("tab", { name: new RegExp(`^${label}`) })).toHaveAttribute(
    "aria-selected",
    "true",
  );
}

test("settings group every tab and keep only the public-site panels in the shared save form", async ({
  page,
}) => {
  await openSettings(page);
  await expect(page.getByRole("tab")).toHaveText([
    "Homepage",
    "Footer",
    "Terms",
    "Lists",
    "Privacy",
    "Accounts",
    "Roster",
    "Email",
    "History",
  ]);
  const tabNames = await page
    .getByRole("tab")
    .evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute("aria-label")));
  expect(tabNames).toEqual([
    "Homepage",
    "Footer",
    "Terms",
    "Lists",
    "Attendance privacy",
    "Officer accounts",
    "Student roster",
    "Email (SMTP)",
    "History",
  ]);
  const strip = page.getByRole("tablist", { name: "Settings sections" });
  expect(await strip.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(
    1,
  );
  await expect(page.getByRole("tab", { name: "Homepage", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.locator(".admin-settings-nav")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Workspace administration" })).toHaveCount(0);
  await expect(page.locator("#officer-accounts, #student-roster, #email-smtp")).toHaveCount(0);
  await expect(page.getByRole("tabpanel").getByRole("heading", { level: 2 })).toHaveText([
    "Homepage hero",
    "Announcements",
    "Homepage sections",
    "Amount privacy",
    "Section titles",
  ]);
  await expect(page.locator('.admin-settings-form [role="tabpanel"]')).toHaveCount(6);
  expect(
    await page
      .locator("#settings-footerStatementLine1")
      .evaluate(
        (el) => (el as HTMLInputElement).form === document.querySelector(".admin-settings-form"),
      ),
  ).toBe(true);
  await select(page, "Officer accounts");
  await expect(page.getByRole("tabpanel")).toContainText("Invite an officer account");
  expect(
    await page
      .locator("#officer-accounts form")
      .evaluate((form) => form.parentElement?.closest("form") === null),
  ).toBe(true);
});

test("URL selection, browser Back and server-rendered direct tabs", async ({ page, context }) => {
  await openSettings(page);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && /hydrat|server.rendered|didn.t match/i.test(message.text()))
      errors.push(message.text());
  });
  await select(page, "Lists");
  await expect(page).toHaveURL(/\?tab=lists$/);
  await expect(page.getByRole("tabpanel")).toContainText("Finance categories");
  await page.goBack();
  await expect(page.getByRole("tab", { name: "Homepage", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.addInitScript(() => {
    const recordFirstTab = () => {
      const tab = document.querySelector(
        '[role="tablist"][aria-label="Settings sections"] [aria-selected="true"]',
      );
      if (tab && !document.documentElement.hasAttribute("data-first-settings-tab"))
        document.documentElement.setAttribute("data-first-settings-tab", tab.textContent ?? "");
    };
    new MutationObserver(recordFirstTab).observe(document, { childList: true, subtree: true });
    recordFirstTab();
  });
  await page.goto("/admin/settings?tab=history");
  await expect(page.locator("html")).toHaveAttribute("data-first-settings-tab", "History");
  await expect(page.getByRole("tab", { name: "History", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const serverResponse = await context.request.get("/admin/settings?tab=history");
  expect(serverResponse.ok()).toBe(true);
  expect(await serverResponse.text()).toMatch(
    /<button[^>]*role="tab"[^>]*aria-selected="true"[^>]*>History<\/button>/,
  );
  await expect(page.getByRole("heading", { name: "Recent changes", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Homepage hero", exact: true })).toBeHidden();
  await page.goto("/admin/settings?tab=unknown");
  await expect(page.getByRole("tab", { name: "Homepage", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(errors).toEqual([]);
});

test("legacy anchors and term chip select the matching tab", async ({ page }) => {
  await openSettings(page);
  for (const [hash, label] of [
    ["terms", "Terms"],
    ["footer", "Footer"],
    ["lists", "Lists"],
    ["attendance-privacy", "Attendance privacy"],
    ["recent-changes", "History"],
    ["reset-everything", "History"],
    ["homepage-hero", "Homepage"],
    ["announcements", "Homepage"],
    ["section-titles", "Homepage"],
    ["homepage-sections", "Homepage"],
    ["officer-accounts", "Officer accounts"],
    ["student-roster", "Student roster"],
    ["email-smtp", "Email (SMTP)"],
  ]) {
    await page.goto(`/admin/settings#${hash}`);
    await expect(page.getByRole("tab", { name: label, exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.locator(`#${hash}`)).toBeVisible();
  }
  const chip = page.locator('a[href="/admin/settings?tab=terms"]');
  await expect(chip).toBeVisible();
  await chip.click();
  await expect(page.getByRole("tab", { name: "Terms", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("an unsaved Homepage draft stays marked while Officer accounts is active", async ({
  page,
}) => {
  await openSettings(page);
  const headline = page.getByLabel("Big headline");
  await headline.fill("Homepage draft while managing accounts");
  await select(page, "Officer accounts");
  await expect(page.locator(".admin-settings-savebar")).toHaveCount(0);
  await expect(page.getByText("You have unsaved public site settings.")).toBeVisible();
  const homepage = page.getByRole("tab", { name: "Homepage, unsaved changes" });
  await expect(homepage).toHaveAttribute("data-unsaved", "true");
  await page.getByRole("button", { name: "Return to site settings" }).click();
  await expect(homepage).toHaveAttribute("aria-selected", "true");
  await expect(headline).toHaveValue("Homepage draft while managing accounts");
  await expect(page.getByRole("button", { name: "Save changes", exact: true })).toBeVisible();
});

test("edits survive tab switches, show per-tab dots and save together", async ({ page }) => {
  test.setTimeout(90_000);
  await openSettings(page);
  const headline = page.getByLabel("Big headline");
  const beforeHeadline = await headline.inputValue();
  await select(page, "Lists");
  const category = page.locator("#list-financeCategories-0");
  const beforeCategory = await category.inputValue();
  try {
    await select(page, "Homepage");
    await headline.fill("Tabs preserve the shared settings draft");
    await select(page, "Lists");
    await category.fill("Shared draft category");
    for (const label of ["Homepage", "Lists"]) {
      const tab = page.getByRole("tab", { name: `${label}, unsaved changes`, exact: true });
      await expect(tab).toHaveAttribute("data-unsaved", "true");
      expect(await tab.evaluate((el) => getComputedStyle(el, "::after").width)).toBe("6px");
    }
    for (const label of ["Footer", "Terms", "History", "Homepage", "Lists"]) {
      await select(page, label);
      await expect(page.getByRole("button", { name: "Save changes", exact: true })).toBeVisible();
    }
    await expect(headline).toHaveValue("Tabs preserve the shared settings draft");
    await expect(category).toHaveValue("Shared draft category");
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(page.locator(".admin-settings-savebar")).toHaveCount(0);
    await expect(page.getByRole("tab", { name: /unsaved changes/ })).toHaveCount(0);
    await page.reload();
    await expect(category).toHaveValue("Shared draft category");
    await expect(headline).toHaveValue("Tabs preserve the shared settings draft");
  } finally {
    await select(page, "Lists");
    await category.fill(beforeCategory);
    await select(page, "Homepage");
    await headline.fill(beforeHeadline);
    if (await page.locator(".admin-settings-savebar").count()) {
      await page.getByRole("button", { name: "Save changes", exact: true }).click();
      await expect(page.locator(".admin-settings-savebar")).toHaveCount(0);
    }
  }
});

test("hidden field errors reveal their tab and summary links focus it", async ({ page }) => {
  await openSettings(page);
  await select(page, "Footer");
  const field = page.getByLabel("Footer statement line 1");
  const original = await field.inputValue();
  await field.fill("");
  await select(page, "Homepage");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "Footer, unsaved changes", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  if (page.viewportSize()!.width >= 768) {
    const row = await page.getByRole("tablist", { name: "Settings sections" }).boundingBox();
    const action = await page
      .getByRole("link", { name: "View public site", exact: true })
      .boundingBox();
    expect(Math.abs(row!.y - action!.y)).toBeLessThanOrEqual(1);
  }
  await expect(
    page.locator("#footer").getByText("Enter text for this line.", { exact: true }),
  ).toBeVisible();
  await select(page, "Homepage");
  await page
    .locator('.admin-settings-error-summary a[href="#settings-footerStatementLine1"]')
    .click();
  await expect(field).toBeFocused();
  await page
    .locator('.admin-settings-error-summary a[href="#settings-footerStatementLine1"]')
    .click();
  const secondLine = page.getByLabel("Footer statement line 2");
  const originalSecondLine = await secondLine.inputValue();
  await secondLine.fill(`${originalSecondLine} edited`);
  await expect(secondLine).toBeFocused();
  await secondLine.fill(originalSecondLine);
  await field.fill(original);
  await expect(page.locator(".admin-settings-savebar")).toHaveCount(0);
  await select(page, "Homepage");
  await page.getByLabel("Big headline").fill("Server field error routing");
  let posts = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/admin/settings")
      posts++;
  });
  await field.evaluate((input) => {
    (input as HTMLInputElement).value = "";
  });
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Footer", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  expect(posts).toBe(1);
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Discard unsaved changes?", exact: true })
    .getByRole("button", { name: "Discard", exact: true })
    .click();
});

test("keyboard moves among tabs and into the active panel", async ({ page }) => {
  await openSettings(page);
  await page.getByRole("tab", { name: "Homepage", exact: true }).focus();
  for (const [key, label] of [
    ["ArrowRight", "Footer"],
    ["End", "History"],
    ["Home", "Homepage"],
    ["ArrowLeft", "History"],
  ]) {
    await page.keyboard.press(key);
    await expect(page.getByRole("tab", { name: label, exact: true })).toBeFocused();
    await expect(page.getByRole("tab", { name: label, exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  }
  await page.keyboard.press("Tab");
  await expect(page.getByRole("tabpanel")).toBeFocused();
});

for (const width of [320, 393]) {
  test(`every phone tab is reachable at ${width}px with 44px targets and no page overflow`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 844 });
    await openSettings(page);
    const tabs = page.getByRole("tab");
    await expect(tabs).toHaveCount(9);
    await tabs.first().focus();
    for (let index = 0; index < 9; index++) {
      if (index > 0) await page.keyboard.press("ArrowRight");
      const tab = tabs.nth(index);
      await expect(tab).toBeFocused();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      const box = await tab.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(1);
    }
  });
}
