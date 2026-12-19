import { expect, test, type Page } from "@playwright/test";
import { writeFileSync, mkdirSync } from "node:fs";
import { adminLogin } from "./helpers/admin-login.mjs";
import { PUBLIC_SETTING_FIELDS } from "../../src/components/admin/settings/public-field-map";
import { revealSettingsField, selectSettingsTab } from "./helpers/settings-tabs";

const SECTION_LABELS: Record<string, string> = {
  services: "Student services",
  projects: "Projects",
  funds: "Finances",
  documents: "Documents",
  officers: "Officers",
  announcements: "Announcements",
};

async function restoreSections(page: Page, before: string) {
  await selectSettingsTab(page, "Homepage");
  const input = page.locator('input[name="sections"]');
  const original = JSON.parse(before) as string[];
  // Only restore visibility for the switches these tests change.
  for (const key of ["projects", "funds", "documents", "officers"]) {
    const name = SECTION_LABELS[key];
    await page
      .getByRole("switch", { name: "Show " + name, exact: true })
      .setChecked(original.includes(key));
  }
  for (let index = 1; index < original.length; index++) {
    const key = original[index]!;
    for (let attempts = 0; attempts < original.length; attempts++) {
      const current = JSON.parse(await input.inputValue()) as string[];
      const position = current.indexOf(key);
      if (position === index) break;
      expect(position).toBeGreaterThan(0);
      const direction = position > index ? -1 : 1;
      const next = [...current];
      [next[position], next[position + direction]] = [next[position + direction]!, next[position]!];
      await page
        .getByRole("button", {
          name: "Move " + SECTION_LABELS[key] + (direction === -1 ? " up" : " down"),
          exact: true,
        })
        .press("Enter");
      await expect(input).toHaveValue(JSON.stringify(next));
    }
  }
  await expect(input).toHaveValue(before);
}

async function save(page: Page) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/admin/settings",
      { timeout: 15000 },
    ),
    page.getByRole("button", { name: "Save changes", exact: true }).click(),
  ]);
  expect(response.ok()).toBe(true);
  await expect(page.locator(".admin-settings-error-summary")).toHaveCount(0);
  await expect(page.locator(".admin-settings-savebar")).toHaveCount(0);
  await selectSettingsTab(page, "Homepage");
  const sections = JSON.parse(
    await page.locator('input[name="sections"]').inputValue(),
  ) as string[];
  for (const [key, name] of Object.entries({
    projects: "Projects",
    funds: "Finances",
    documents: "Documents",
    officers: "Officers",
  })) {
    await expect(page.getByRole("switch", { name: "Show " + name, exact: true })).toBeChecked({
      checked: sections.includes(key),
    });
  }
}
test("every visible Settings text field changes its promised public element and restores exactly", async ({
  page,
  context,
}, info) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => localStorage.setItem("fte-admin-tours-off", "1"));
  expect(await adminLogin(page, "http://localhost:3002")).toBe(true);
  await page.goto("/admin/settings");
  const original: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const beforeSections = await page.locator('input[name="sections"]').inputValue();
  const announcementsBefore = await page.locator('input[name="showAnnouncements"]').inputValue();
  const receipts: string[] = [];
  try {
    for (const field of PUBLIC_SETTING_FIELDS) {
      await revealSettingsField(page, field.key);
      const input = page.locator(`[name="${field.key}"]`);
      original[field.key] = await input.inputValue();
      tokens[field.key] = `zz-TERMS-${field.key}-${Date.now()}`;
      await input.fill(tokens[field.key]);
      await expect(input).toHaveValue(tokens[field.key]);
    }
    await selectSettingsTab(page, "Homepage");
    if (announcementsBefore !== "true")
      await page
        .getByRole("switch", { name: "Show the announcement on the homepage", exact: true })
        .click();
    // Expose each section for the audit; restore the exact original order below.
    for (const name of ["Projects", "Finances", "Documents", "Officers"]) {
      const control = page.getByRole("switch", { name: "Show " + name, exact: true });
      if ((await control.count()) && !(await control.isChecked())) await control.click();
    }
    await save(page);
    const publicPage = await context.newPage();
    await publicPage.emulateMedia({ reducedMotion: "reduce" });
    for (const route of ["/", "/events"]) {
      await publicPage.goto(route);
      await publicPage.reload();
      for (const field of PUBLIC_SETTING_FIELDS.filter((f) => f.route === route)) {
        if (field.attribute)
          await expect(publicPage.locator(field.selector)).toHaveAttribute(
            field.attribute,
            new RegExp(tokens[field.key]),
          );
        else await expect(publicPage.locator(field.selector)).toContainText(tokens[field.key]);
        receipts.push(
          `| ${field.label} | ${field.key} | ${route} ${field.selector}${field.attribute ? " @" + field.attribute : ""} | PASS |`,
        );
      }
    }
    await publicPage.close();
    mkdirSync("tmp/admin-loop/council/TERMS", { recursive: true });
    writeFileSync(
      `tmp/admin-loop/council/TERMS/settings-fields-${info.project.name}.md`,
      receipts.join("\n"),
    );
  } finally {
    await page.goto("/admin/settings");
    for (const [key, value] of Object.entries(original)) {
      await revealSettingsField(page, key);
      await page.locator(`[name="${key}"]`).fill(value);
    }
    await selectSettingsTab(page, "Homepage");
    const now = await page.locator('input[name="showAnnouncements"]').inputValue();
    if (now !== announcementsBefore)
      await page
        .getByRole("switch", { name: "Show the announcement on the homepage", exact: true })
        .click();
    await restoreSections(page, beforeSections);
    if (await page.locator(".admin-settings-savebar").count()) await save(page);
    expect(await page.locator('input[name="sections"]').inputValue()).toBe(beforeSections);
    for (const [key, value] of Object.entries(original))
      await expect(page.locator(`[name="${key}"]`)).toHaveValue(value);
  }
});

test("homepage section visibility and saved order match public DOM and restore exactly", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  expect(await adminLogin(page, "http://localhost:3002")).toBe(true);
  await page.clock.install();
  await page.goto("/admin/settings");
  const input = page.locator('input[name="sections"]');
  const before = await input.inputValue();
  let savedChangedOrder = false;
  // Playwright shares its clock across a context. Keep public hydration on real time.
  const preview = await browser.newPage({
    baseURL: "http://localhost:3002",
    viewport: page.viewportSize(),
  });
  try {
    const projects = page.getByRole("switch", { name: "Show Projects", exact: true });
    if (await projects.isChecked()) {
      await projects.uncheck();
      await save(page);
    }
    await preview.goto("/");
    await expect(preview.locator(".public-board-story")).toBeVisible();
    await expect(preview.locator("#projects")).toHaveCount(0);
    await projects.check();
    await expect(input).toHaveValue(/"projects"/);
    for (const name of ["Finances", "Documents", "Officers"]) {
      const control = page.getByRole("switch", { name: "Show " + name, exact: true });
      if (!(await control.isChecked())) await control.check();
    }
    const current = JSON.parse(await input.inputValue()) as string[];
    const direction = current.indexOf("documents") > 1 ? "up" : "down";
    await page
      .getByRole("button", { name: "Move Documents " + direction, exact: true })
      .press("Enter");
    const expected = JSON.parse(await input.inputValue()) as string[];
    expect(expected).not.toEqual(JSON.parse(before));
    // Freeze the browser clock before creating the toast. Checking the public DOM
    // and rebuilding the restore draft can outlast its five-second lifetime.
    await page.clock.pauseAt(new Date(Date.now() + 5000));
    await save(page);
    savedChangedOrder = true;
    await preview.reload();
    await expect(preview.locator(".public-board-story")).toBeVisible();
    const visible = expected.filter((key) =>
      ["projects", "funds", "documents", "officers"].includes(key),
    );
    const actual = await preview
      .locator("#projects, #funds, #documents, #officers")
      .evaluateAll((elements) => elements.map((e) => e.id));
    expect(actual).toEqual(visible);
  } finally {
    try {
      await restoreSections(page, before);
      if (savedChangedOrder) {
        // A prior success notification must not intercept this second pointer save.
        const notification = page
          .getByRole("region", { name: "Settings notifications" })
          .getByRole("status")
          .filter({ hasText: "Saved in test mode" })
          .last();
        await notification.hover();
        await expect(notification).toBeVisible();
        await expect(page.locator(".admin-settings-savebar")).toHaveCount(1);
        await save(page);
      } else if (await page.locator(".admin-settings-savebar").count()) {
        await save(page);
      }
      await page.clock.resume();
      await page.reload();
      await expect(input).toHaveValue(before);
      await preview.reload();
      await expect(preview.locator(".public-board-story")).toBeVisible();
      const restored = await preview
        .locator("#projects, #funds, #documents, #officers")
        .evaluateAll((elements) => elements.map((element) => element.id));
      expect(restored).toEqual(
        (JSON.parse(before) as string[]).filter((key) =>
          ["projects", "funds", "documents", "officers"].includes(key),
        ),
      );
    } finally {
      await preview.close();
    }
  }
});

test("returning from accounts opens an unsaved Attendance privacy draft", async ({ page }) => {
  expect(await adminLogin(page, "http://localhost:3002")).toBe(true);
  await page.goto("/admin/settings?tab=attendance-privacy");
  await expect(page.getByRole("tablist", { name: "Settings sections" })).toBeVisible();
  await expect(page.locator(".admin-ui-tabs__strip[inert]")).toHaveCount(0);
  const controller = page.getByLabel("Data controller", { exact: true });
  const settingsWrites: string[] = [];
  page.on("request", (request) => {
    if (
      ["POST", "PUT", "PATCH", "DELETE"].includes(request.method()) &&
      /^\/(?:api\/admin\/site-settings|admin\/settings)\/?$/.test(new URL(request.url()).pathname)
    )
      settingsWrites.push(request.method());
  });
  const original = await controller.inputValue();
  const draft = `${original} test draft`;
  await controller.fill(draft);
  await selectSettingsTab(page, "Officer accounts");
  await expect(page.getByText("You have unsaved public site settings.")).toBeVisible();
  await page.getByRole("button", { name: "Return to site settings" }).click();
  await expect(page).toHaveURL(/\?tab=attendance-privacy$/);
  await expect(
    page.getByRole("tab", { name: "Attendance privacy, unsaved changes" }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(controller).toBeVisible();
  await expect(controller).toHaveValue(draft);
  await expect(page.getByRole("button", { name: "Save changes", exact: true })).toBeVisible();
  expect(settingsWrites).toEqual([]);
});
