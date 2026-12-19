import { expect, test, type Locator, type Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { adminLogin } from "./helpers/admin-login.mjs";

const actionName = "Delete";
const reason = "Remove this disposable test item.";

async function shot(page: Page, name: string) {
  const directory = process.env.PERMANENT_DELETE_SCREENSHOTS;
  if (!directory) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${directory}/${name}.png` });
}

async function remove(page: Page, header: Locator, kind: string, label: string, wrongName = false) {
  const trigger = header.getByRole("button", { name: actionName, exact: true });
  await expect(trigger).toBeVisible();
  await shot(page, `${kind}-header`);
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: `Move “${label}” to Trash?`, exact: true });
  await expect(dialog).toBeVisible();
  await shot(page, `${kind}-dialog`);
  await expect(page.getByRole("dialog")).toHaveCount(1);
  const confirmation = dialog.getByRole("textbox", { name: /^Type .* to confirm$/ });
  await dialog.getByLabel("Reason (at least 10 characters)").fill(reason);
  const submit = dialog.getByRole("button", { name: "Move to Trash", exact: true });
  await expect(dialog.locator("footer")).toContainText("Move to Trash");
  await expect(dialog.locator("code")).toHaveText(label);
  await expect(dialog.locator("h2 span")).toHaveAttribute("title", `Move “${label}” to Trash?`);
  await expect(submit).toBeDisabled();
  if (wrongName) {
    await confirmation.fill("A different name");
    await expect(submit).toBeDisabled();
  }
  await confirmation.fill(label);
  await expect(submit).toBeEnabled();
  if (kind === "project") {
    for (const theme of ["light", "dark"] as const) {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
      }, theme);
      const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
      const settledInk = await cancel.evaluate((node) => {
        const swatch = document.createElement("span");
        swatch.style.color = "var(--adm-ink)";
        node.append(swatch);
        const color = getComputedStyle(swatch).color;
        swatch.remove();
        return color;
      });
      await expect(cancel).toHaveCSS("color", settledInk);
      const results = await new AxeBuilder({ page })
        .include("dialog[open]")
        .withRules(["color-contrast"])
        .analyze();
      expect(results.violations, `confirmation contrast in ${theme}`).toEqual([]);
    }
  }
  await submit.click();
  await expect(dialog).toBeHidden();
}

test("a super admin can move a project, published expense and officer to Trash from their headers", async ({
  page,
}) => {
  test.setTimeout(120_000);
  expect(await adminLogin(page)).toBe(true);
  const unique = randomUUID().slice(0, 8);

  await page.goto("/admin/projects");
  await page.getByRole("button", { name: "New project", exact: true }).click();
  const createProject = page.getByRole("dialog", { name: "New project" });
  const project = `Delete test project ${unique}`;
  await createProject.locator("#new-project-name").fill(project);
  await createProject.getByRole("radio", { name: "Proposed" }).check();
  await createProject.getByRole("button", { name: "Create project", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/projects\/.+\/edit/);
  const projectPath = new URL(page.url()).pathname;
  await expect(
    page.locator(".project-editor-toprow").getByRole("button", { name: "More", exact: true }),
  ).toHaveCount(0);
  await remove(page, page.locator(".project-editor-toprow"), "project", project, true);
  await expect(page).toHaveURL(/\/admin\/projects$/);
  await page.goto(projectPath);
  await expect(page.getByRole("heading", { name: "Page not found", exact: true })).toBeVisible();
  await expect(page.locator(".project-editor")).toHaveCount(0);

  await page.goto("/admin/finances");
  await page.getByRole("button", { name: "Log expense", exact: true }).click();
  const expense = page.getByRole("dialog", { name: "Log expense" });
  const description = `Delete test expense ${unique}`;
  await expense.getByLabel(/^Description/).fill(description);
  await expense.getByLabel(/^Category/).selectOption({ index: 1 });
  await expense.getByLabel(/^Amount/).fill("25");
  await expense.getByLabel(/^Publish to the public ledger now/).check();
  const receipt = await expense.getByLabel(/^Receipt number/).inputValue();
  await expense
    .getByRole("button", { name: /^(Log|Save)/ })
    .first()
    .click();
  await expect(expense).toBeHidden();
  await page.goto(`/admin/finances?receipt=${encodeURIComponent(receipt)}`);
  await remove(page, page.locator("dialog[open] header"), "expense", receipt);
  await page.goto(`/admin/finances?q=${encodeURIComponent(description)}`);
  await expect(page.getByText(description, { exact: true })).toHaveCount(0);

  await page.goto("/admin/officers");
  await page.getByRole("button", { name: "Add officer", exact: true }).click();
  const createOfficer = page.getByRole("dialog", { name: "Add officer" });
  const officer = `Delete test officer ${unique}`;
  await createOfficer.getByLabel(/^Full name/).fill(officer);
  await createOfficer.getByLabel(/^Position/).fill("Coordinator");
  await createOfficer.getByLabel(/^Committee/).selectOption({ index: 1 });
  await createOfficer.getByRole("button", { name: "Add officer", exact: true }).click();
  await expect(createOfficer).toBeHidden();
  await page.goto(`/admin/officers?q=${encodeURIComponent(officer)}`);
  await page
    .getByRole("link", { name: new RegExp(officer) })
    .first()
    .click();
  await remove(page, page.locator("dialog[open] header"), "officer", officer);
  await page.reload();
  await expect(page.getByText(officer, { exact: true })).toHaveCount(0);
});

test("other content headers expose Delete and the current term does not", async ({ page }) => {
  test.setTimeout(90_000);
  expect(await adminLogin(page)).toBe(true);
  const button = { name: actionName, exact: true };
  await page.goto("/admin/events/EVT-2026-003/edit");
  await expect(page.locator(".project-editor-toprow").getByRole("button", button)).toBeVisible();
  await page.goto("/admin/records");
  await page
    .getByRole("link", { name: /^Open details for / })
    .first()
    .click();
  await expect(page.locator("dialog[open] header").getByRole("button", button)).toBeVisible();
  await page.goto("/admin/meetings?when=all&meeting=MEET-2026-001");
  await expect(page.locator("dialog[open] header").getByRole("button", button)).toBeVisible();
  await page.goto("/admin/messages");
  await page.locator('a[href*="id="]:visible').first().click();
  await expect(page.locator("dialog[open] header").getByRole("button", button)).toBeVisible();
  await page.goto("/admin/settings?tab=terms");
  const term = page.locator("#terms [data-term-id]");
  await expect(term.getByRole("button", button)).toHaveCount(0);
  await page.locator("#terms button[aria-haspopup=listbox]").click();
  await page.getByRole("option", { selected: false }).first().click();
  await expect(term.getByRole("button", button)).toBeVisible();
});

test("Given a recorded past meeting, a super admin can move it to Trash", async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => localStorage.setItem("fte-admin-meetings-view", "list"));
  expect(await adminLogin(page)).toBe(true);
  await page.goto("/admin/meetings?when=all");
  await expect(page.locator(".meetings-view[data-ready='true']")).toBeVisible();
  await page.getByRole("button", { name: "Record past meeting", exact: true }).click();
  const recorder = page.getByRole("dialog", { name: "Record past meeting", exact: true });
  const date = recorder.locator("#meeting-date");
  const previous = new Date(`${await date.getAttribute("max")}T12:00:00Z`);
  previous.setUTCDate(previous.getUTCDate() - 1);
  const title = `Disposable past meeting ${randomUUID().slice(0, 8)}`;
  await recorder.locator("#meeting-title").fill(title);
  await date.fill(previous.toISOString().slice(0, 10));
  await recorder.getByRole("button", { name: "Record past meeting", exact: true }).click();
  const meeting = page.getByRole("dialog", { name: title, exact: true });
  await expect(meeting).toBeVisible();
  const meetingTabs = meeting.getByRole("tablist", { name: "Meeting sections" });
  await expect(meetingTabs.getByRole("tab", { name: "Documents", exact: true })).toBeInViewport({
    ratio: 1,
  });
  expect(
    await meeting
      .locator(".adm-dialog__body")
      .evaluate((body) => body.scrollWidth - body.clientWidth),
  ).toBeLessThanOrEqual(1);
  await remove(page, meeting.locator("header"), "meeting", title, true);
  await page.reload();
  await expect(page.getByText(title, { exact: true })).toHaveCount(0);
});

test("an officer with Projects access does not see the Delete control", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  expect(await adminLogin(page)).toBe(true);
  await page.goto("/admin/settings?tab=accounts");
  const invitation = page.getByRole("region", { name: "Invite an officer account" });
  await invitation
    .getByRole("textbox", { name: "Officer email" })
    .fill(`delete-button-${randomUUID()}@example.invalid`);
  await invitation.getByRole("checkbox", { name: "Projects", exact: true }).check();
  await invitation.getByRole("checkbox", { name: /I confirm this invitation/ }).check();
  await invitation.getByRole("button", { name: "Create invitation", exact: true }).click();
  await expect(page.getByText(/Setup link created\./)).toBeVisible();
  const setup = await page
    .getByRole("region", { name: "One-time setup link" })
    .locator("textarea[readonly]")
    .inputValue();
  const officerContext = await browser.newContext();
  try {
    const officer = await officerContext.newPage();
    const setupUrl = new URL(setup);
    await officer.goto(`http://localhost:3002${setupUrl.pathname}${setupUrl.search}`);
    const passphrase = `fixture-passphrase-${randomUUID()}`;
    await officer.getByLabel("New password", { exact: true }).fill(passphrase);
    await officer.getByLabel("Confirm password", { exact: true }).fill(passphrase);
    await officer.getByRole("button", { name: /save password|set password/i }).click();
    await expect(officer).toHaveURL(/\/admin/);
    await officer.goto("http://localhost:3002/admin/projects/project-basa/edit");
    await expect(officer.locator(".project-editor")).toBeVisible();
    await expect(officer.getByRole("button", { name: actionName, exact: true })).toHaveCount(0);
  } finally {
    await officerContext.close();
  }
});
