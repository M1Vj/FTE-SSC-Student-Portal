import { randomUUID } from "node:crypto";
import { AxeBuilder } from "@axe-core/playwright";
import {
  expect,
  test,
  type Browser,
  type Locator,
  type Page,
  type Request,
} from "@playwright/test";
import { adminLogin, sandboxOrigin } from "./helpers/admin-login.mjs";

const meetingsPath = "/admin/meetings?when=all";
const requestReason = "Remove a disposable meeting or document created for this test.";
const pdf = Buffer.from("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF");

async function recordMeeting(page: Page, title: string) {
  await page.goto(meetingsPath);
  await expect(page.locator(".meetings-view[data-ready='true']")).toBeVisible();
  await page.getByRole("button", { name: "Record past meeting", exact: true }).click();
  const recorder = page.getByRole("dialog", { name: "Record past meeting", exact: true });
  const date = recorder.locator("#meeting-date");
  const previous = new Date(`${await date.getAttribute("max")}T12:00:00Z`);
  previous.setUTCDate(previous.getUTCDate() - 1);
  await recorder.locator("#meeting-title").fill(title);
  await date.fill(previous.toISOString().slice(0, 10));
  await recorder.getByRole("button", { name: "Record past meeting", exact: true }).click();
  const detail = page.getByRole("dialog", { name: title, exact: true });
  await expect(detail).toBeVisible();
  return detail;
}

async function inviteOfficer(admin: Page, browser: Browser, width: number) {
  await admin.goto("/admin/settings?tab=accounts");
  const invitation = admin.getByRole("region", { name: "Invite an officer account" });
  const email = `approvals-${randomUUID()}@example.invalid`;
  await invitation.getByRole("textbox", { name: "Officer email" }).fill(email);
  await invitation.getByRole("checkbox", { name: "Meetings", exact: true }).check();
  await invitation.getByRole("checkbox", { name: /I confirm this invitation/ }).check();
  await invitation.getByRole("button", { name: "Create invitation", exact: true }).click();
  await expect(admin.getByText(/Setup link created\./)).toBeVisible();
  const setup = new URL(
    await admin
      .getByRole("region", { name: "One-time setup link" })
      .locator("textarea[readonly]")
      .inputValue(),
  );
  await admin.getByRole("button", { name: "Dismiss setup link", exact: true }).click();
  const context = await browser.newContext({ viewport: { width, height: 840 } });
  try {
    const officer = await context.newPage();
    await officer.addInitScript(() => {
      localStorage.setItem("fte-admin-meetings-view", "list");
      localStorage.setItem("fte-admin-tours-off", "1");
    });
    await officer.goto(`${sandboxOrigin}${setup.pathname}${setup.search}`);
    const passphrase = `fixture-passphrase-${randomUUID()}`;
    await officer.getByLabel("New password", { exact: true }).fill(passphrase);
    await officer.getByLabel("Confirm password", { exact: true }).fill(passphrase);
    await officer.getByRole("button", { name: /save password|set password/i }).click();
    await expect(officer).toHaveURL(/\/admin/);
    return { context, officer, email };
  } catch (error) {
    await context.close();
    throw error;
  }
}

async function openMeeting(page: Page, url: string, title: string) {
  await page.goto(url);
  const meeting = page.getByRole("dialog", { name: title, exact: true });
  await expect(meeting).toBeVisible({ timeout: 20_000 });
  return meeting;
}

async function attachPdf(meeting: Locator, name: string) {
  await meeting.getByRole("tab", { name: "Documents", exact: true }).click();
  const files = meeting.getByRole("region", { name: "Documents", exact: true });
  await expect(files.getByRole("button", { name: "Add documents", exact: true })).toBeEnabled();
  await files
    .locator('input[type="file"]')
    .setInputFiles({ name, mimeType: "application/pdf", buffer: pdf });
  await expect(files.getByText(name, { exact: true })).toBeVisible({ timeout: 20_000 });
  return files;
}

async function requestDeletion(page: Page, title: string) {
  const dialog = page.getByRole("dialog", { name: "Request deletion", exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Reason for deletion (required)", { exact: true }).fill(requestReason);
  const confirmation = dialog.getByLabel("Type the name to confirm", { exact: true });
  const send = dialog.getByRole("button", { name: "Submit deletion request", exact: true });
  await confirmation.fill("Different name");
  await expect(send).toBeDisabled();
  await confirmation.fill(title);
  await send.click();
  await expect(dialog).toBeHidden();
}

test("Given an officer’s requests, only a super admin can approve deletion or decline it", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(150_000);
  const key = randomUUID().slice(0, 7);
  const removeMeeting = `Remove meeting ${key}`;
  const keepMeeting = `Keep meeting ${key}`;
  const fileName = `Minutes ${key}.pdf`;
  await page.addInitScript(() => localStorage.setItem("fte-admin-meetings-view", "list"));
  expect(await adminLogin(page)).toBe(true);
  const first = await recordMeeting(page, removeMeeting);
  const removeUrl = page.url();
  const cascadeFiles = await attachPdf(first, `Agenda ${key}.pdf`);
  const download = page.waitForRequest(/\/api\/sandbox\/council-documents\/.*signature=/);
  await cascadeFiles
    .getByRole("button", { name: `Download Agenda ${key}.pdf`, exact: true })
    .click();
  const cascadeDownload = (await download).url();
  expect((await page.request.get(cascadeDownload)).status()).toBe(200);
  const second = await recordMeeting(page, keepMeeting);
  const keepUrl = page.url();
  await attachPdf(second, fileName);

  const { context, officer, email } = await inviteOfficer(
    page,
    browser,
    page.viewportSize()!.width,
  );
  try {
    await officer
      .goto(`${sandboxOrigin}/admin/approvals`, { waitUntil: "commit" })
      .catch((error: unknown) => {
        if (!(error instanceof Error) || !error.message.includes("net::ERR_ABORTED")) throw error;
      });
    await expect(officer).toHaveURL(/\/admin\/?$/);
    await expect(officer.getByRole("link", { name: "Approvals", exact: true })).toHaveCount(0);
    await expect(officer.locator('a[href="/admin/trash"]')).toHaveCount(0);

    const meeting = await openMeeting(officer, removeUrl, removeMeeting);
    await expect(meeting.getByRole("button", { name: "Delete", exact: true })).toHaveCount(0);
    await meeting.getByRole("button", { name: "Request deletion", exact: true }).click();
    await expect(
      officer.getByRole("dialog", { name: "Request deletion", exact: true }),
    ).toContainText("attached documents");
    await officer.getByRole("dialog", { name: "Request deletion", exact: true }).screenshot({
      path: testInfo.outputPath("officer-request.png"),
      animations: "disabled",
    });
    await requestDeletion(officer, removeMeeting);
    await expect(meeting).toBeVisible();

    const retained = await openMeeting(officer, keepUrl, keepMeeting);
    await retained.getByRole("button", { name: "Request deletion", exact: true }).click();
    await requestDeletion(officer, keepMeeting);
    await retained.getByRole("tab", { name: "Documents", exact: true }).click();
    const attachments = retained.getByRole("region", { name: "Documents", exact: true });
    await expect(
      attachments.getByRole("button", { name: `Delete ${fileName}`, exact: true }),
    ).toHaveCount(0);
    await attachments
      .getByRole("button", { name: `Request deletion of ${fileName}`, exact: true })
      .click();
    await requestDeletion(officer, fileName);
    await expect(attachments.getByText(fileName, { exact: true })).toBeVisible();
    expect((await page.request.get(cascadeDownload)).status()).toBe(200);

    if (page.viewportSize()!.width < 768) {
      await page
        .getByRole("navigation", { name: "Admin mobile navigation" })
        .getByRole("button", { name: "More", exact: true })
        .click();
    }
    await page.getByRole("link", { name: "Approvals", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/approvals$/);
    await expect(page.getByRole("heading", { name: "Approvals", exact: true })).toBeVisible();
    await expect(
      page.getByText(
        "Review officers’ requests to delete items. Approved items move to Trash, where super admins can restore them for up to 7 days.",
        {
          exact: true,
        },
      ),
    ).toBeVisible();
    await expect(page.getByText(email, { exact: false }).first()).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("pending-approvals.png"),
      animations: "disabled",
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(1);
    const axe = await new AxeBuilder({ page })
      .include("main")
      .withRules(["color-contrast"])
      .analyze();
    expect(axe.violations).toEqual([]);
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.screenshot({
      path: testInfo.outputPath("pending-approvals-dark.png"),
      animations: "disabled",
    });
    const darkAxe = await new AxeBuilder({ page })
      .include("main")
      .withRules(["color-contrast"])
      .analyze();
    expect(darkAxe.violations).toEqual([]);
    await page.emulateMedia({ colorScheme: "light" });

    const search = page.getByRole("searchbox", { name: "Search requests" });
    await search.fill(removeMeeting);
    await expect(page.getByRole("article", { name: keepMeeting, exact: true })).toHaveCount(0);
    await expect(page.getByRole("article", { name: removeMeeting, exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Clear filters", exact: true }).press("Enter");
    await expect(search).toBeFocused();

    for (const title of [removeMeeting, fileName]) {
      const card = page.getByRole("article", { name: title, exact: true });
      const approveButton = card.getByRole("button", { name: `Approve ${title},` });
      await expect(card.getByText("Term ID", { exact: true })).toBeVisible();
      await expect(card.getByRole("link", { name: /Open current-term list/ })).toHaveAttribute(
        "href",
        /^\/admin\/meetings(?:\?when=all)?$/,
      );
      await approveButton.click();
      const approve = page.getByRole("dialog", { name: "Approve and move to Trash", exact: true });
      await expect(approve.getByText("Term ID", { exact: true })).toBeVisible();
      await expect(approve).toContainText(
        "Super admins can restore it from Trash for up to 7 days.",
      );
      if (title === removeMeeting) {
        await expect(approve).toContainText("attached documents");
        await expect(approve).toContainText(new URL(removeUrl).searchParams.get("meeting")!);
        await approve.screenshot({
          path: testInfo.outputPath("approve-deletion.png"),
          animations: "disabled",
        });
      }
      const confirmation = approve.getByRole("textbox", { name: /Type .* to confirm/ });
      const submit = approve.getByRole("button", { name: "Move to Trash", exact: true });
      let decisionPosts = 0;
      const countDecision = (request: Request) => {
        if (
          request.method() === "POST" &&
          new URL(request.url()).pathname === "/admin/approvals" &&
          request.headers()["next-action"]
        ) {
          decisionPosts += 1;
        }
      };
      page.on("request", countDecision);
      try {
        await confirmation.fill("Wrong title");
        await expect(submit).toBeDisabled();
        await confirmation.press("Enter");
        await expect(approve).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(approve).toBeHidden();
        await expect(approveButton).toBeFocused();
        await expect(card.getByText("Pending", { exact: true })).toBeVisible();
        await approveButton.press("Enter");
        await expect(confirmation).toHaveValue("");
        expect(decisionPosts).toBe(0);
        await confirmation.fill(title);
        await submit.click();
        await expect(approve).toBeHidden();
        expect(decisionPosts).toBeGreaterThan(0);
      } finally {
        page.off("request", countDecision);
      }
      if (title === removeMeeting) {
        expect((await page.request.get(cascadeDownload)).status()).toBe(404);
      }
    }

    await page
      .getByRole("article", { name: keepMeeting, exact: true })
      .getByRole("button", {
        name: `Decline ${keepMeeting},`,
      })
      .click();
    const decline = page.getByRole("dialog", { name: "Decline deletion request", exact: true });
    await decline.screenshot({
      path: testInfo.outputPath("decline-deletion.png"),
      animations: "disabled",
    });
    await decline
      .getByRole("textbox", { name: "Decline note", exact: true })
      .fill("Keep the meeting for reference.");
    await decline.getByRole("button", { name: "Decline request", exact: true }).click();
    await expect(decline).toBeHidden();

    await page.reload();
    for (const title of [removeMeeting, fileName]) {
      const card = page.getByRole("article", { name: title, exact: true });
      await expect(card.getByText("Approved", { exact: true })).toBeVisible();
      await expect(card.getByRole("button", { name: /^Approve\b/ })).toHaveCount(0);
    }
    await expect(
      page
        .getByRole("article", { name: keepMeeting, exact: true })
        .getByText("Declined", { exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("reviewed-approvals.png"),
      animations: "disabled",
    });
    await officer.goto(`${sandboxOrigin}${meetingsPath}`);
    await expect(
      officer.getByRole("link", { name: `Open details for ${removeMeeting}`, exact: true }),
    ).toHaveCount(0);
    const survivor = await openMeeting(officer, keepUrl, keepMeeting);
    await survivor.getByRole("tab", { name: "Documents", exact: true }).click();
    await expect(survivor.getByText(fileName, { exact: true })).toHaveCount(0);

    await page.goto("/admin/trash");
    const trashRow = (name: string) =>
      page.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });
    await expect(trashRow(keepMeeting)).toHaveCount(0);
    await expect(trashRow(fileName)).toHaveCount(1);
    await expect(
      trashRow(fileName).getByRole("button", { name: "Restore", exact: true }),
    ).toBeEnabled();
    const trashedMeeting = trashRow(removeMeeting);
    await expect(trashedMeeting).toHaveCount(1);
    await expect(trashedMeeting.getByText("Deletes in 7 days", { exact: true })).toBeVisible();
    await trashedMeeting.getByRole("button", { name: "Restore", exact: true }).click();
    const restore = page.getByRole("dialog", { name: `Restore “${removeMeeting}”?`, exact: true });
    await restore.getByRole("button", { name: "Restore", exact: true }).click();
    await expect(restore).toBeHidden();
    await expect(trashedMeeting).toHaveCount(0);
    await expect(await openMeeting(officer, removeUrl, removeMeeting)).toBeVisible();
  } finally {
    await context.close();
  }
});
