import { randomUUID } from "node:crypto";
import { basename, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";
import { prepareAdmin } from "./helpers/admin";
import { postAttendanceFixture } from "./helpers/attendance-fixtures";
import { withCorrections } from "./helpers/corrections.mjs";
import { attendanceNotice } from "../fixtures/attendance-privacy";
import type { AttendanceEvent } from "../../src/domain/event-attendance";

const endpoint = "/api/admin/event-attendance";
const headers = { Origin: "http://localhost:3002" };

async function shots(page: Page, state: string) {
  if (basename(process.cwd()) !== "overwrite-gaps") return;
  const original = page.viewportSize();
  const theme = await page.evaluate(() => document.documentElement.dataset.theme);
  try {
    for (const width of [1440, 393]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => {
        document.documentElement.dataset.theme = "light";
      });
      await page.screenshot({
        path: resolve("../shots/overwrite-gaps", `${state}-${width}-light.png`),
        animations: "disabled",
      });
    }
  } finally {
    if (original) await page.setViewportSize(original);
    await page.evaluate((value) => {
      if (value === undefined) delete document.documentElement.dataset.theme;
      else document.documentElement.dataset.theme = value;
    }, theme);
  }
}

test.beforeEach(async ({ page }) => {
  await prepareAdmin(page);
  expect(await adminLogin(page)).toBe(true);
});

test("draft receipt editing rejects a duplicate and opens history under the new number", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const description = `Synthetic expense ${randomUUID()}`;
  await page.goto("/admin/finances");
  await page.getByRole("button", { name: "Log expense", exact: true }).click();
  const log = page.getByRole("dialog", { name: "Log expense" });
  const receipt = await log.getByRole("textbox", { name: /Receipt number/ }).inputValue();
  await log.getByLabel(/^Description/).fill(description);
  await log.getByLabel(/^Category/).selectOption({ index: 1 });
  await log.getByLabel(/^Amount/).fill("55.00");
  await log.getByRole("button", { name: "Log expense", exact: true }).click();
  await expect(log).toBeHidden();

  await page.goto(`/admin/finances?receipt=${receipt}`);
  await page
    .getByRole("dialog", { name: `Expense ${receipt}` })
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  const editor = page.getByRole("dialog", { name: "Edit expense" });
  const number = editor.getByRole("textbox", { name: /Receipt number/ });
  await expect(number).toBeEditable();
  await shots(page, "draft-receipt-editor");
  await number.fill("OR-2026-041");
  await editor.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(
    editor.getByText("That receipt number is already in use.", { exact: true }).first(),
  ).toBeVisible();
  await expect(number).toHaveValue("OR-2026-041");
  const next = "OR-2026-995";
  await number.fill(next);
  await editor.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(editor).toBeHidden();
  await page.goto(`/admin/finances?receipt=${next}`);
  const detail = page.getByRole("dialog", { name: `Expense ${next}` });
  await expect(detail.getByText(description, { exact: true })).toBeVisible();
  await detail.getByRole("button", { name: "History", exact: true }).click();
  await expect(
    detail.getByRole("listitem").filter({ hasText: `Receipt number: ${receipt} → ${next} by ` }),
  ).toBeVisible();
  await expect(detail.getByRole("listitem").filter({ hasText: /^Created by / })).toBeVisible();
  await detail.getByRole("button", { name: "Back", exact: true }).click();
  await detail.getByRole("button", { name: "Void…", exact: true }).click();
  const voiding = page.getByRole("dialog", { name: `Void ${next}?` });
  await voiding.getByLabel(/^Reason/).fill("Synthetic receipt verification completed");
  await voiding.getByRole("button", { name: "Void expense", exact: true }).click();
  await expect(voiding).toBeHidden();
  await page.goto(`/admin/finances?receipt=${next}`);
  await expect(
    detail.getByText("Voided expenses can’t be corrected. Log a corrected expense instead."),
  ).toBeVisible();
  await shots(page, "voided-expense-detail");
});

test("correcting a decided excuse requires a reason and updates fines", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const now = Date.now();
  const id = randomUUID();
  const eventResult = await postAttendanceFixture(page.request, endpoint, {
    headers,
    data: {
      action: "save",
      event: {
        title: "Synthetic excuse correction",
        date: "2026-10-23",
        venue: "",
        description: "",
        status: "closed",
        fields: ["name"],
        sessions: [
          {
            id,
            title: "AM In",
            opensAt: new Date(now - 7200_000).toISOString(),
            closesAt: new Date(now - 3600_000).toISOString(),
          },
        ],
        roster: [{ studentId: "COR-01", name: "Synthetic Student" }],
        authorityReference: "Synthetic policy",
        finePerAbsenceCentavos: 2500,
        privacyNotice: attendanceNotice,
      },
    },
  });
  expect(eventResult.ok()).toBe(true);
  const { event }: { event: AttendanceEvent } = await eventResult.json();
  const response = await request.post(`/api/event-attendance/${event.code}/excuses`, {
    data: {
      action: "submit",
      student: { studentId: "COR-01", name: "Synthetic Student" },
      sessionIds: [id],
      reason: "Synthetic excuse evidence",
      noticeVersion: attendanceNotice.version,
      attachmentRetentionDays: 30,
      consent: true,
      website: "",
    },
  });
  expect(response.status()).toBe(201);
  await page.goto(`/admin/event-attendance/${event.code}/upgrade`);
  const dialog = page.getByRole("dialog", { name: "Excuse from Synthetic Student" });
  await page.getByRole("button", { name: "Review COR-01 · Submitted" }).click();
  await dialog.getByRole("button", { name: "Approve excuse", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("now Excused");
  await expect(dialog.getByRole("button", { name: "Correct…", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close", exact: true }).last().click();

  await withCorrections(page, async () => {
    await page.getByRole("button", { name: "Filter", exact: true }).click();
    await page.getByRole("checkbox", { name: /^Approved/ }).check();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Review COR-01 · Approved" }).click();
    await dialog.getByRole("button", { name: "Correct…", exact: true }).click();
    await dialog.getByRole("button", { name: "Save as rejected", exact: true }).click();
    await expect(dialog.getByText("Give a reason of 10 to 500 characters.")).toBeVisible();
    const reason = "The evidence is for a different session.";
    await dialog.getByLabel("Reason (the student will see this)").fill(reason);
    const desktop = page.viewportSize()!;
    await page.setViewportSize({ width: 393, height: 900 });
    await expect(dialog.getByRole("button", { name: "Save as approved" })).toBeInViewport({
      ratio: 1,
    });
    await expect(dialog.getByRole("button", { name: "Save as rejected" })).toBeInViewport({
      ratio: 1,
    });
    await page.setViewportSize(desktop);
    await shots(page, "excuse-correction");
    await dialog.getByRole("button", { name: "Save as rejected", exact: true }).click();
    await expect(dialog.getByText("Correction saved. Decision: Rejected.")).toBeVisible();
    await dialog.getByRole("button", { name: "History", exact: true }).click();
    const corrected = dialog.getByRole("listitem").filter({ hasText: /^Corrected: Rejected by / });
    await expect(corrected).toContainText(reason);
    const original = dialog.getByRole("listitem").filter({ hasText: /^Approved by / });
    await expect(original).toContainText("Approved by the reviewing officer.");
    const detail = await page.request.get(`${endpoint}?code=${event.code}`);
    expect((await detail.json()).fines.rows).toHaveLength(1);
  });
});
