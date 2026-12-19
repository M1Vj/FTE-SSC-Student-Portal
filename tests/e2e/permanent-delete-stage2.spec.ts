import { randomBytes, randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";
import { postAttendanceFixture } from "./helpers/attendance-fixtures";
import { attendanceNotice } from "../fixtures/attendance-privacy";
import type { AttendanceEvent } from "../../src/domain/event-attendance";
import type { Payable, PaymentSubmission } from "../../src/domain/payments";

const headers = { Origin: "http://localhost:3002" };
const reason = "Remove this synthetic test item.";
const triggerName = { name: "Delete", exact: true };
const proof = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNQSGgAAAGkAQG5hcRHAAAAAElFTkSuQmCC",
  "base64",
);
const payableApi = "/api/admin/payments";
const attendanceApi = "/api/admin/event-attendance";

async function adminPay(page: Page, data: unknown) {
  const response = await page.request.post(payableApi, { headers, data });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}

async function openReview(trigger: Locator, dialog: Locator) {
  await expect(async () => {
    if (!(await dialog.isVisible())) await trigger.click({ timeout: 2500 });
    await expect(dialog).toBeVisible({ timeout: 2500 });
  }).toPass({ timeout: 15000 });
}

async function shots(page: Page, name: string, anchor: Locator) {
  const directory = process.env.PERMANENT_DELETE_STAGE2_SCREENSHOTS;
  if (!directory) return;
  for (const width of [1440, 393]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => {
      document.documentElement.dataset.theme = "light";
    });
    await expect(anchor).toBeVisible();
    await anchor.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `${directory}/${name}-${width}-light.png`,
      animations: "disabled",
    });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function remove(page: Page, header: Locator, name: string, label: string, impact?: string) {
  const trigger = header.getByRole("button", triggerName);
  const dialog = page.getByRole("dialog", { name: `Move “${label}” to Trash?`, exact: true });
  await expect(trigger).toBeVisible();
  await shots(page, `${name}-header`, trigger);
  await openReview(trigger, dialog);
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(dialog.locator("code")).toHaveText(label);
  if (impact) await expect(dialog.getByText(impact, { exact: true })).toBeVisible();
  await shots(page, `${name}-dialog`, dialog);

  const confirm = dialog.getByRole("textbox", { name: "Type the exact name to confirm" });
  const submit = dialog.getByRole("button", { name: "Move to Trash", exact: true });
  await dialog.getByLabel("Reason (at least 10 characters)").fill(reason);
  await confirm.fill("Wrong name");
  await expect(submit).toBeDisabled();
  await confirm.fill(label);
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(dialog).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  expect(await adminLogin(page)).toBe(true);
});

test("Given two submissions, deleting one refreshes the collection and deleting the payable removes public access", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const data = await (await page.request.get(payableApi)).json();
  const base = (data.payables as Payable[]).find((p) => p.slug === "org-shirt")!;
  const slug = `stage-two-${randomUUID()}`;
  const title = `Stage Two Payable ${slug.slice(-8)}`;
  const p: Payable = (
    await adminPay(page, {
      action: "save_payable",
      payable: {
        ...base,
        id: "",
        version: 0,
        title,
        slug,
        variants: base.variants.map((variant) => ({ ...variant, priceCents: 270000 })),
      },
    })
  ).payable;
  async function submitPayment(name: string) {
    const response = await page.request.post("/api/pay/submit", {
      headers,
      multipart: {
        details: JSON.stringify({
          payableId: p.id,
          payableVersion: p.version,
          identity: {
            studentId: `SYN-${randomUUID().slice(0, 8)}`,
            name,
            program: "BSIT",
            year: "3",
            section: "A",
          },
          extras: {},
          lines: [{ variantId: "L-Polo", quantity: 2 }],
          methodId: "gcash",
          transactionReference: `TEST-${randomUUID()}`,
          paidCents: 540000,
          consent: true,
          website: "",
        }),
        proof: { name: "synthetic.png", mimeType: "image/png", buffer: proof },
      },
    });
    expect(response.status(), await response.text()).toBe(201);
  }
  await submitPayment("Verified Payer");
  await submitPayment("Pending Payer");
  const list = async (): Promise<PaymentSubmission[]> =>
    (await (await page.request.get(`${payableApi}?payableId=${p.id}`)).json()).submissions;
  const initial = await list();
  const paid = initial.find((row) => row.identity.name === "Verified Payer")!;
  const pending = initial.find((row) => row.id !== paid.id)!;
  await adminPay(page, {
    action: "update",
    id: paid.id,
    change: { version: paid.version, action: "verified", historyChecked: true },
  });
  const publicPayable = `/pay/${slug}`;
  await page.goto("/pay");
  await expect(page.getByRole("link", { name: title })).toHaveAttribute("href", publicPayable);
  expect((await page.request.get(publicPayable)).status()).toBe(200);

  const editUrl = `/admin/payments/${p.id}/edit`;
  await page.goto(editUrl);
  const editorHeader = page.locator(".pay-editor-header");
  const payableDialog = page.getByRole("dialog", { name: `Move “${title}” to Trash?` });
  await openReview(editorHeader.getByRole("button", triggerName), payableDialog);
  await expect(
    payableDialog.getByText("2 submissions, ₱5,400.00 verified", { exact: true }),
  ).toBeVisible();
  await payableDialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(payableDialog).toBeHidden();

  await page.goto(`/admin/payments/${p.id}`);
  const review = page.getByRole("dialog", { name: "Review payment", exact: true });
  await openReview(
    page.getByRole("button", { name: `Review ${pending.reference}`, exact: true }),
    review,
  );
  expect((await page.request.get(`${payableApi}/proof?id=${pending.id}`)).status()).toBe(200);
  await remove(page, review.locator("header"), "payment-submission", pending.reference);
  await expect(review).toBeHidden();
  expect((await list()).map((row) => row.id)).toEqual([paid.id]);
  expect((await page.request.get(`${payableApi}/proof?id=${pending.id}`)).status()).toBe(404);
  expect((await page.request.get(`${payableApi}/proof?id=${paid.id}`)).status()).toBe(200);

  await submitPayment("Second Pending Payer");
  const replacement = (await list()).find((row) => row.id !== paid.id)!;
  await page.goto(editUrl);
  await remove(page, editorHeader, "payable", title, "2 submissions, ₱5,400.00 verified");
  await expect(page).toHaveURL(/\/admin\/payments$/);
  expect((await page.request.get(`${payableApi}/proof?id=${paid.id}`)).status()).toBe(404);
  expect((await page.request.get(`${payableApi}/proof?id=${replacement.id}`)).status()).toBe(404);
  expect((await page.request.get(publicPayable)).status()).toBe(404);
  await page.goto("/pay");
  await expect(page.getByRole("link", { name: title })).toHaveCount(0);
});

test("Given registrations, a check-in and files, deleting an excuse preserves its event and deleting the event removes public discovery", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const title = `Stage Two Attendance ${randomUUID().slice(0, 8)}`;
  const now = Date.now();
  const sessionId = randomUUID();
  const opensAt = new Date(now - 3600_000).toISOString();
  const closesAt = new Date(now + 3600_000).toISOString();
  const created = await postAttendanceFixture(page.request, attendanceApi, {
    headers,
    data: {
      action: "save",
      event: {
        title,
        date: "2026-12-01",
        venue: "Synthetic venue",
        description: "",
        status: "open",
        fields: ["name"],
        roster: [],
        sessions: [{ id: sessionId, title: "Synthetic session", opensAt, closesAt }],
        registrationOpensAt: opensAt,
        registrationClosesAt: closesAt,
        publicEventId: "EVT-2026-003",
        privacyNotice: attendanceNotice,
      },
    },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const event: AttendanceEvent = (await created.json()).event;
  const url = `/attend/${event.code}`;
  const api = `/api/event-attendance/${event.code}`;
  const students = ["S2-01", "S2-02"].map((studentId) => ({
    studentId,
    name: `Synthetic ${studentId}`,
  }));
  const register = await page.request.post(api, {
    data: {
      student: students[0],
      credential: randomBytes(32).toString("base64url"),
      noticeVersion: attendanceNotice.version,
      consent: true,
      website: "",
    },
  });
  expect(register.ok(), await register.text()).toBe(true);
  const checkIn = await postAttendanceFixture(page.request, attendanceApi, {
    headers,
    data: { action: "manual", code: event.code, sessionId, student: students[0], reason },
  });
  expect(checkIn.ok(), await checkIn.text()).toBe(true);
  for (const student of students) {
    const submitted = await page.request.post(`${api}/excuses`, {
      data: {
        action: "submit",
        noticeVersion: attendanceNotice.version,
        attachmentRetentionDays: 30,
        student,
        sessionIds: [sessionId],
        reason,
        consent: true,
        website: "",
        attachment: { base64: proof.toString("base64"), contentType: "image/png" },
      },
    });
    expect(submitted.status(), await submitted.text()).toBe(201);
  }
  const readEvent = async () =>
    await (await page.request.get(`${attendanceApi}?code=${event.code}`)).json();
  const initial = await readEvent();
  expect(initial.excuses).toHaveLength(2);
  expect(initial.records).toHaveLength(1);
  await page.goto("/attendance");
  await expect(page.locator(`a[href^="${url}"]`).first()).toBeVisible();
  expect((await page.request.get(url)).status()).toBe(200);

  await page.goto(`/admin/event-attendance/${event.code}/upgrade`);
  const excuse = page.getByRole("dialog", {
    name: `Excuse from ${students[0]!.name}`,
    exact: true,
  });
  await openReview(
    page.getByRole("button", { name: `Review ${students[0]!.studentId} · Submitted`, exact: true }),
    excuse,
  );
  await remove(page, excuse.locator("header"), "attendance-excuse", students[0]!.name);
  const after = await readEvent();
  expect(
    after.excuses.map((row: { student: { studentId: string } }) => row.student.studentId),
  ).toEqual([students[1]!.studentId]);
  expect(after.records).toHaveLength(1);
  expect((await page.request.get(url)).status()).toBe(200);

  await page.goto("/admin/event-attendance");
  await expect(async () => {
    if (!(await page.getByRole("button", triggerName).isVisible()))
      await page.getByRole("button", { name: title, exact: true }).click({ timeout: 2500 });
    await expect(page.getByRole("button", triggerName)).toBeVisible({ timeout: 2500 });
  }).toPass({ timeout: 15000 });
  await remove(
    page,
    page.locator("header").filter({ has: page.getByRole("heading", { name: new RegExp(title) }) }),
    "attendance-event",
    title,
  );
  await expect(page.getByRole("button", { name: title, exact: true })).toHaveCount(0);
  expect((await page.request.get(api)).status()).toBe(404);
  expect((await page.request.get(url)).status()).toBe(404);
  await page.goto("/attendance");
  await expect(page.locator(`a[href^="${url}"]`)).toHaveCount(0);
});
